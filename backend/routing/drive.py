"""Driver mode: given where the truck is right now, what is ahead and what
should the driver do? Answers the three in-cab questions:

  * What's coming?   -> next stretch of High-or-worse weather, re-timed from
                        the truck's real position and the clock.
  * Do I need to stop? -> Severe / No Travel ahead, or a required rest due.
  * Where?           -> the last usable truck stop *before* the hazard, and
                        how long to wait there for it to clear.

Stateless: the browser sends the chosen route's checkpoints and stops with
each request, so any server instance can answer.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timedelta

from .geo import interpolate
from .hos import Clock, plan_rests
from .risk import Risk
from .weather_window import hour_index

ALERT_HORIZON_H = 3.0  # warn about hazards up to 3 h of driving ahead
BREAK_HEADS_UP_H = 1.0  # mention a required rest an hour before it is due
MIN_STOP_GAP_MI = 2.0  # a stop must be at least this far before the hazard
MAX_WAIT_H = 24


@dataclass
class CP:
    mile: float
    drive_h: float
    risk_by_hour: str  # one digit per forecast hour from the window start


@dataclass
class Stop:
    name: str
    kind: str
    mile: float
    lon: float
    lat: float


@dataclass
class DriveState:
    mile: float
    now: datetime
    driven_today_h: float = 0.0
    since_break_h: float = 0.0


@dataclass
class Alert:
    id: str  # stable, so the client speaks each alert once
    level: str  # "info" | "caution" | "warning" | "danger"
    title: str
    detail: str
    speak: str


@dataclass
class Status:
    mile: float
    miles_left: float
    risk_now: int
    hazard: dict | None
    action: dict
    alerts: list[Alert] = field(default_factory=list)
    next_rest: dict | None = None
    ahead: list[dict] = field(default_factory=list)


class Trip:
    def __init__(self, cps: list[CP], stops: list[Stop], window_start: datetime):
        self.cps = cps
        self.stops = sorted(stops, key=lambda s: s.mile)
        self.window_start = window_start
        self.total_mi = cps[-1].mile
        self._miles = [c.mile for c in cps]
        self._drive = [c.drive_h for c in cps]

    def drive_h_at(self, mile: float) -> float:
        return interpolate(self._miles, self._drive, mile)

    def risk_at(self, cp: CP, when: datetime) -> int:
        idx = hour_index(self.window_start, when)
        series = cp.risk_by_hour
        return int(series[min(idx, len(series) - 1)]) if series else 0

    def arrivals(self, state: DriveState, delay_h: float = 0.0) -> list[tuple[CP, datetime]]:
        """Re-timed arrival at every checkpoint still ahead, with the rests
        the driver's own hours-of-service clock will require."""
        here = self.drive_h_at(state.mile)
        remaining = self._drive[-1] - here
        clock = Clock(plan_rests(remaining, state.driven_today_h, state.since_break_h))
        start = state.now + timedelta(hours=delay_h)
        return [
            (c, start + timedelta(hours=clock.elapsed_h(c.drive_h - here)))
            for c in self.cps
            if c.mile >= state.mile - 1e-6
        ]


def status(trip: Trip, state: DriveState) -> Status:
    ahead = trip.arrivals(state)
    risk_now = trip.risk_at(ahead[0][0], state.now) if ahead else 0
    hazard = _next_hazard(trip, ahead, state)
    rest = _next_rest(trip, state)

    alerts: list[Alert] = []
    action = {"kind": "continue", "text": "Keep rolling. Weather is clear ahead.", "stop": None, "wait_h": None}

    if hazard:
        alerts.append(_hazard_alert(hazard))
        if hazard["risk"] >= Risk.SEVERE:
            action = _stop_action(trip, state, hazard)
        else:
            action = {
                "kind": "caution",
                "text": f"{hazard['what']} in {round(hazard['miles_away'])} mi. Slow down and keep extra distance.",
                "stop": None,
                "wait_h": None,
            }
    elif ahead:
        clear_mi = min(trip.total_mi, state.mile + _clear_miles(trip, ahead)) - state.mile
        action["text"] = f"Clear for the next {round(clear_mi)} mi. Keep rolling."

    if rest and rest["in_h"] <= BREAK_HEADS_UP_H:
        alerts.append(_rest_alert(rest))
        if action["kind"] == "continue":
            action = {
                "kind": "rest",
                "text": rest["text"],
                "stop": rest.get("stop"),
                "wait_h": rest["duration_h"],
            }

    return Status(
        mile=round(state.mile, 1),
        miles_left=round(max(0.0, trip.total_mi - state.mile), 1),
        risk_now=risk_now,
        hazard=hazard,
        action=action,
        alerts=alerts,
        next_rest=rest,
        ahead=[
            {"mile": c.mile, "eta": when.isoformat(), "risk": trip.risk_at(c, when)}
            for c, when in ahead
        ],
    )


_WHAT = {Risk.HIGH: "High-risk weather", Risk.SEVERE: "Severe weather", Risk.NO_TRAVEL: "No Travel weather"}


def _next_hazard(trip: Trip, ahead: list[tuple[CP, datetime]], state: DriveState) -> dict | None:
    here_h = trip.drive_h_at(state.mile)
    for i, (c, when) in enumerate(ahead):
        if c.drive_h - here_h > ALERT_HORIZON_H:
            return None
        risk = trip.risk_at(c, when)
        if risk < Risk.HIGH:
            continue
        # The stretch: consecutive checkpoints that stay High-or-worse.
        end, worst = c.mile, risk
        for c2, when2 in ahead[i + 1 :]:
            r2 = trip.risk_at(c2, when2)
            if r2 < Risk.HIGH:
                break
            end, worst = c2.mile, max(worst, r2)
        minutes = max(0, round((when - state.now).total_seconds() / 60))
        return {
            "start_mile": c.mile,
            "end_mile": end,
            "miles_away": round(max(0.0, c.mile - state.mile), 1),
            "minutes_away": minutes,
            "eta": when.isoformat(),
            "risk": int(worst),
            "what": _WHAT[Risk(worst)],
        }
    return None


def _clear_miles(trip: Trip, ahead: list[tuple[CP, datetime]]) -> float:
    for c, when in ahead:
        if trip.risk_at(c, when) >= Risk.HIGH:
            return c.mile - ahead[0][0].mile
    return trip.total_mi


def _wait_to_clear(trip: Trip, state_at_stop: DriveState, hazard: dict) -> int | None:
    """Fewest whole hours to wait at the stop so the hazard stretch is at
    worst High by the time the truck gets there."""
    for wait in range(0, MAX_WAIT_H + 1):
        stretch = [
            trip.risk_at(c, when)
            for c, when in trip.arrivals(state_at_stop, delay_h=wait)
            if hazard["start_mile"] <= c.mile <= hazard["end_mile"]
        ]
        if stretch and max(stretch) < Risk.SEVERE:
            return wait
    return None


def _stop_action(trip: Trip, state: DriveState, hazard: dict) -> dict:
    usable = [
        s for s in trip.stops if state.mile <= s.mile <= hazard["start_mile"] - MIN_STOP_GAP_MI
    ]
    usable.sort(key=lambda s: (s.mile, s.kind != "rest_area"))
    stop = usable[-1] if usable else None
    if stop is None:
        return {
            "kind": "stop",
            "text": f"{hazard['what']} in {round(hazard['miles_away'])} mi and no truck stop before it. "
            "Take the next safe exit and wait it out.",
            "stop": None,
            "wait_h": None,
        }

    # Time and hours-of-service at the moment the truck reaches the stop.
    drive_to_stop = trip.drive_h_at(stop.mile) - trip.drive_h_at(state.mile)
    at_stop = DriveState(
        mile=stop.mile,
        now=state.now + timedelta(hours=drive_to_stop),
        driven_today_h=state.driven_today_h + drive_to_stop,
        since_break_h=state.since_break_h + drive_to_stop,
    )
    wait = _wait_to_clear(trip, at_stop, hazard)
    miles_to_stop = round(stop.mile - state.mile)
    if wait is None:
        wait_text = "The forecast doesn't clear within 24 h: plan to stay."
    elif wait == 0:
        wait_text = "It should ease by the time you get back on the road."
    else:
        wait_text = f"Wait about {wait} h for it to clear."
    return {
        "kind": "stop",
        "text": f"Stop at {stop.name}, mile {round(stop.mile)} ({miles_to_stop} mi ahead). {wait_text}",
        "stop": {"name": stop.name, "kind": stop.kind, "mile": stop.mile, "lon": stop.lon, "lat": stop.lat},
        "wait_h": wait,
    }


def _next_rest(trip: Trip, state: DriveState) -> dict | None:
    here = trip.drive_h_at(state.mile)
    remaining = trip._drive[-1] - here
    rests = plan_rests(remaining, state.driven_today_h, state.since_break_h)
    if not rests:
        return None
    r = rests[0]
    due_mile = interpolate(trip._drive, trip._miles, here + r.at_drive_h)
    near = [s for s in trip.stops if state.mile <= s.mile <= due_mile]
    stop = near[-1] if near else None
    label = "30-min break" if r.kind == "break" else "10-hour reset"
    if stop:
        text = f"{label} due in {_hm(r.at_drive_h)}. {stop.name} at mile {round(stop.mile)} is your last stop before it."
    else:
        text = f"{label} due in {_hm(r.at_drive_h)}, around mile {round(due_mile)}."
    return {
        "kind": r.kind,
        "duration_h": r.duration_h,
        "in_h": round(r.at_drive_h, 2),
        "due_mile": round(due_mile, 1),
        "stop": None if stop is None else {"name": stop.name, "kind": stop.kind, "mile": stop.mile, "lon": stop.lon, "lat": stop.lat},
        "text": text,
    }


def forecast_change(planned: Trip, fresh: Trip, state: DriveState) -> Alert | None:
    """Alert when a newer forecast makes the road ahead worse than planned
    (reaching High or above), within the alert horizon."""
    here_h = planned.drive_h_at(state.mile)
    for (old_cp, when), (new_cp, _) in zip(planned.arrivals(state), fresh.arrivals(state)):
        if old_cp.drive_h - here_h > ALERT_HORIZON_H:
            return None
        before, now = planned.risk_at(old_cp, when), fresh.risk_at(new_cp, when)
        if now >= Risk.HIGH and now > before:
            what = _WHAT[Risk(now)]
            miles = round(old_cp.mile - state.mile)
            return Alert(
                id=f"worse:{round(old_cp.mile)}:{now}",
                level="danger" if now == Risk.NO_TRAVEL else "warning",
                title=f"Forecast changed: {what.lower()} in {miles} mi",
                detail=f"Was {Risk(before).label} when you left; now {Risk(now).label} at mile {round(old_cp.mile)}.",
                speak=f"Forecast update. {what} now expected in {miles} miles.",
            )
    return None


def _hazard_alert(h: dict) -> Alert:
    level = {Risk.HIGH: "caution", Risk.SEVERE: "warning", Risk.NO_TRAVEL: "danger"}[Risk(h["risk"])]
    miles, mins = round(h["miles_away"]), h["minutes_away"]
    return Alert(
        id=f"hazard:{round(h['start_mile'])}:{h['risk']}",
        level=level,
        title=f"{h['what']} in {miles} mi",
        detail=f"Miles {round(h['start_mile'])}–{round(h['end_mile'])}, about {_hm(mins / 60)} away.",
        speak=f"Heads up. {h['what']} in {miles} miles, about {_hm(mins / 60, spoken=True)} away.",
    )


def _rest_alert(rest: dict) -> Alert:
    return Alert(
        id=f"rest:{rest['kind']}:{round(rest['due_mile'])}",
        level="info",
        title=rest["text"].split(".")[0],
        detail=rest["text"],
        speak=rest["text"],
    )


def _hm(hours: float, spoken: bool = False) -> str:
    total = max(0, round(hours * 60))
    h, m = divmod(total, 60)
    if spoken:
        parts = ([f"{h} hour{'s' if h != 1 else ''}"] if h else []) + ([f"{m} minutes"] if m or not h else [])
        return " ".join(parts)
    return f"{h} h {m:02d} min" if h else f"{m} min"
