"""Builds a full trip plan: routes -> timed checkpoints -> weather -> risk ->
recommendation -> heatmap. Pure orchestration; the rules live in their modules."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta, timezone

from . import corridor
from .geo import Coord, haversine_mi, point_at_mile, resample
from .hos import Clock, plan_rests
from .models import Checkpoint, Route
from .providers import stops as truck_parking
from .providers.demo_storm import DemoStorm
from .providers.weather import MAX_POINTS, OpenMeteo, choose_step, snap
from .recommend import advise_departure, explain, rank, summarize
from .risk import Risk, assess, continuous_score
from .routes import provider_name, three_routes
from .sampling import build_checkpoints, coverage_miles
from .weather_window import HEATMAP_HOURS, hour_index, window

MAP_POINTS = 900  # per route geometry sent to the browser


@dataclass(frozen=True)
class TripRequest:
    origin: Coord
    destination: Coord
    origin_label: str
    destination_label: str
    departure: datetime
    load_lb: float
    interval_mi: int
    driven_today_h: float = 0.0
    since_break_h: float | None = None
    include_rests: bool = True
    scenario: str = "live"  # "live" | "demo-storm"


def plan_trip(req: TripRequest) -> dict:
    routes = three_routes(req.origin, req.destination, req.load_lb, req.departure)

    clocks, checkpoints = [], []
    for r in routes:
        rests = plan_rests(r.drive_h, req.driven_today_h, req.since_break_h) if req.include_rests else []
        clock = Clock(rests)
        clocks.append(clock)
        checkpoints.append(build_checkpoints(r, req.interval_mi, req.departure, clock))
    travel_hs = [clock.elapsed_h(r.drive_h) for r, clock in zip(routes, clocks)]

    start, hours = window(req.departure, max(travel_hs))
    weather = OpenMeteo(start, hours)
    if req.scenario == "demo-storm":
        weather = _demo_storm(weather, routes, clocks, req.departure)

    lattice = corridor.build([r.coords for r in routes])
    cells = lattice.cells()
    cp_coords = [c.coord for cps in checkpoints for c in cps]
    step = choose_step(cp_coords, budget=MAX_POINTS - len(cells))
    series = weather.fetch([snap(c, step) for c in cp_coords] + cells)

    for cps in checkpoints:
        for c in cps:
            s = series[snap(c.coord, step)]
            c.risk_by_hour = [int(assess(w, req.load_lb).risk) for w in s]
            idx = min(hour_index(start, c.eta), len(s) - 1)
            c.weather = s[idx]
            c.assessment = assess(c.weather, req.load_lb)

    summaries = [
        summarize([int(c.assessment.risk) for c in cps], coverage_miles(cps), travel_hs[i])  # type: ignore[union-attr]
        for i, cps in enumerate(checkpoints)
    ]
    order = rank(summaries)
    best = order[0]
    runner = order[1] if len(order) > 1 else None
    advice = advise_departure(checkpoints, travel_hs, start)

    return {
        "provider": provider_name(),
        "scenario": req.scenario,
        "request": {
            "origin": {"label": req.origin_label, "lon": req.origin[0], "lat": req.origin[1]},
            "destination": {"label": req.destination_label, "lon": req.destination[0], "lat": req.destination[1]},
            "departure": req.departure.isoformat(),
            "load_lb": req.load_lb,
            "interval_mi": req.interval_mi,
            "driven_today_h": req.driven_today_h,
            "include_rests": req.include_rests,
        },
        "window": {"start": start.isoformat(), "hours": hours},
        "weather_grid_deg": step,
        "routes": [
            _route_json(i, r, clocks[i], checkpoints[i], summaries[i], req)
            for i, r in enumerate(routes)
        ],
        "ranking": order,
        "recommendation": {
            "route": best,
            "reason": explain(
                summaries[best],
                summaries[runner] if runner is not None else None,
                routes[best].name,
                routes[runner].name if runner is not None else "",
            ),
            "go": summaries[best].no_travel_mi == 0,
        },
        "departure_advice": None
        if advice is None
        else {
            "shift_h": advice.shift_h,
            "leave_at": (req.departure + timedelta(hours=advice.shift_h)).isoformat(),
            "route": advice.route_index,
            "reason": advice.reason,
            "severe_mi": round(advice.summary.severe_mi, 1),
            "no_travel_mi": round(advice.summary.no_travel_mi, 1),
        },
        "heatmap": _heatmap_json(lattice, series, start, req),
    }


def _demo_storm(
    weather: OpenMeteo, routes: list[Route], clocks: list[Clock], departure: datetime, now: datetime | None = None
) -> DemoStorm:
    """Storm centred between the routes' 55 % points, wide enough to cross all
    of them, peaking when a truck leaving this hour would get there.

    The peak is pinned to the clock, not to the departure: replanning for a
    later start must find the storm gone, or "wait 5 h" would repeat forever.
    """
    mids = [point_at_mile(r.coords, r.cum_miles, r.distance_mi * 0.55) for r in routes]
    center = (sum(p[0] for p in mids) / len(mids), sum(p[1] for p in mids) / len(mids))
    radius = max(120.0, max(haversine_mi(center, p) for p in mids) + 90)
    main = routes[0]
    anchor = (now or datetime.now(timezone.utc)).replace(minute=0, second=0, microsecond=0)
    if departure < anchor:
        anchor = departure
    peak = anchor + timedelta(hours=clocks[0].elapsed_h(main.drive_h_at(main.distance_mi * 0.55)))
    return DemoStorm(weather, center, peak, radius)


def _route_json(i: int, r: Route, clock: Clock, cps: list[Checkpoint], s, req: TripRequest) -> dict:
    step = max(0.25, r.distance_mi / MAP_POINTS)
    geometry = resample(r.coords, r.cum_miles, step)
    return {
        "id": i,
        "name": r.name,
        "source": r.source,
        "distance_mi": round(r.distance_mi, 1),
        "drive_h": round(r.drive_h, 3),
        "travel_h": round(s.travel_h, 3),
        "arrival": (req.departure + timedelta(hours=s.travel_h)).isoformat(),
        "geometry": [[round(x, 5), round(y, 5)] for x, y in geometry],
        "summary": {
            "miles_by_risk": [round(m, 1) for m in s.miles_by_risk],
            "avg_risk": round(s.avg_risk, 3),
            "worst_checkpoint": s.worst,
        },
        "rests": [
            {
                "kind": rest.kind,
                "duration_h": rest.duration_h,
                "mile": round(r.mile_at_drive_h(rest.at_drive_h), 1),
                "at": (req.departure + timedelta(hours=clock.elapsed_h(rest.at_drive_h))).isoformat(),
                "coord": _round(point_at_mile(r.coords, r.cum_miles, r.mile_at_drive_h(rest.at_drive_h))),
            }
            for rest in clock.rests
        ],
        "checkpoints": [_checkpoint_json(c) for c in cps],
        "stops": truck_parking.along_route(r.coords, r.distance_mi),
    }


def _checkpoint_json(c: Checkpoint) -> dict:
    a, w = c.assessment, c.weather
    assert a is not None and w is not None
    return {
        "mile": round(c.mile, 1),
        "coord": _round(c.coord),
        "drive_h": round(c.drive_h, 4),
        "eta": c.eta.isoformat(),
        "risk": int(a.risk),
        "driver": a.driver,
        "load_adjusted": a.load_adjusted,
        "by_condition": {"wind": int(a.wind), "rain": int(a.rain), "snow": int(a.snow)},
        "weather": {
            "wind_mph": round(w.wind_mph, 1),
            "gust_mph": round(w.gust_mph, 1),
            "rain_in_hr": round(w.rain_in_hr, 3),
            "snow_in_hr": round(w.snow_in_hr, 2),
        },
        # One digit per forecast hour (0 = Low ... 4 = No Travel): compact
        # enough to ship for every checkpoint.
        "risk_by_hour": "".join(str(x) for x in c.risk_by_hour),
    }


def _heatmap_json(lattice: corridor.Lattice, series, start: datetime, req: TripRequest) -> dict:
    first = hour_index(start, req.departure)
    hours = range(first, first + HEATMAP_HOURS + 1)
    cells = [lattice.center(i) if inside else None for i, inside in enumerate(lattice.inside)]
    frames = []
    for h in hours:
        risk, wind, precip = [], [], []
        for c in cells:
            if c is None:
                risk.append(None)
                wind.append(None)
                precip.append(None)
                continue
            s = series[c]
            w = s[min(h, len(s) - 1)]
            risk.append(round(continuous_score(w, req.load_lb) * 10))
            wind.append(round(w.wind_mph))
            # rain in hundredths of an inch; snow counts as its water equivalent (~10:1)
            precip.append(round((w.rain_in_hr + w.snow_in_hr / 10) * 100))
        frames.append({"risk": risk, "wind": wind, "precip": precip})
    return {
        "bounds": [round(b, 4) for b in lattice.bounds],
        "nx": lattice.nx,
        "ny": lattice.ny,
        "step_deg": lattice.step,
        "buffer_mi": lattice.buffer_mi,
        "start": (start + timedelta(hours=first)).isoformat(),
        "frames": frames,
        "risk_levels": [r.label for r in Risk],
    }


def _round(c: Coord) -> list[float]:
    return [round(c[0], 5), round(c[1], 5)]
