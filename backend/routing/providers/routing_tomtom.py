"""TomTom Routing API in truck mode: weight-aware, commercial-vehicle roads,
departure-time traffic. Used whenever TOMTOM_API_KEY is set."""

from __future__ import annotations

from datetime import datetime, timezone

from django.conf import settings

from ..geo import METERS_PER_MILE, Coord
from ..models import Route
from .http import UpstreamError, get_json

BASE = "https://api.tomtom.com/routing/1/calculateRoute"
LB_TO_KG = 0.45359237


def fetch_routes(points: list[Coord], alternatives: bool, load_lb: float, departure: datetime) -> list[Route]:
    path = ":".join(f"{lat:.6f},{lon:.6f}" for lon, lat in points)
    params = {
        "key": settings.TOMTOM_API_KEY,
        "travelMode": "truck",
        "vehicleCommercial": "true",
        "vehicleWeight": str(round(_gross_weight_lb(load_lb) * LB_TO_KG)),
        "routeRepresentation": "polyline",
        "instructionsType": "coded",
        "computeTravelTimeFor": "all",
        "traffic": "true",
    }
    if departure > datetime.now(timezone.utc):
        params["departAt"] = departure.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    if alternatives:
        params["maxAlternatives"] = "2"
        params["alternativeType"] = "anyRoute"
    data = get_json("TomTom", f"{BASE}/{path}/json", params=params)
    routes = data.get("routes") or []
    if not routes:
        raise UpstreamError("TomTom", "no route")
    via = points[1] if len(points) == 3 else None
    return [_to_route(r, via) for r in routes]


def _gross_weight_lb(load_lb: float) -> float:
    """TomTom wants the vehicle's gross weight; the user enters the load.
    A typical empty tractor-trailer weighs ~35,000 lb."""
    return 35_000 + max(0.0, load_lb)


def _to_route(r: dict, via: Coord | None) -> Route:
    coords: list[Coord] = []
    for leg in r["legs"]:
        pts = [(p["longitude"], p["latitude"]) for p in leg["points"]]
        coords.extend(pts if not coords else pts[1:])
    summary = r["summary"]
    miles, secs = [0.0], [0.0]
    for ins in (r.get("guidance") or {}).get("instructions", []):
        m = ins.get("routeOffsetInMeters", 0) / METERS_PER_MILE
        s = ins.get("travelTimeInSeconds", 0)
        if m > miles[-1] and s >= secs[-1]:
            miles.append(m)
            secs.append(s)
    total_mi = summary["lengthInMeters"] / METERS_PER_MILE
    if miles[-1] < total_mi:
        miles.append(total_mi)
        secs.append(summary["travelTimeInSeconds"])
    roads = _main_roads(r)
    return Route(
        name=roads or "Route",
        coords=coords,
        profile_miles=miles,
        profile_drive_s=secs,
        source="tomtom",
        via=via,
    )


def _main_roads(r: dict) -> str:
    """Two longest named roads, e.g. "I-80, US-40"."""
    lengths: dict[str, float] = {}
    prev_offset, prev_name = 0.0, None
    for ins in (r.get("guidance") or {}).get("instructions", []):
        offset = ins.get("routeOffsetInMeters", 0)
        if prev_name:
            lengths[prev_name] = lengths.get(prev_name, 0) + offset - prev_offset
        numbers = ins.get("roadNumbers") or []
        prev_name = numbers[0] if numbers else ins.get("street")
        prev_offset = offset
    top = sorted(lengths, key=lengths.get, reverse=True)[:2]  # type: ignore[arg-type]
    return ", ".join(top)
