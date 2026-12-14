"""Keyless fallback: OSRM public server (car profile) with a truck speed cap.

OSRM has no truck profile, so every segment is slowed to at most
TRUCK_MAX_MPH. Used only when no TomTom key is configured.
"""

from __future__ import annotations

from django.conf import settings

from ..geo import METERS_PER_MILE, Coord
from ..models import Route
from .http import UpstreamError, get_json

BASE = "https://router.project-osrm.org/route/v1/driving"


def fetch_routes(points: list[Coord], alternatives: bool, load_lb: float) -> list[Route]:
    path = ";".join(f"{lon:.6f},{lat:.6f}" for lon, lat in points)
    data = get_json(
        "OSRM",
        f"{BASE}/{path}",
        params={
            "alternatives": "3" if alternatives else "false",
            "overview": "full",
            "geometries": "geojson",
            "annotations": "distance,duration",
            "steps": "true",  # only used to name the route after its main highways
        },
    )
    if data.get("code") != "Ok":
        raise UpstreamError("OSRM", data.get("message") or data.get("code", "no route"))
    via = points[1] if len(points) == 3 else None
    return [_to_route(r, via) for r in data["routes"]]


def _to_route(r: dict, via: Coord | None) -> Route:
    coords = [tuple(c) for c in r["geometry"]["coordinates"]]
    cap_mps = settings.TRUCK_MAX_MPH * METERS_PER_MILE / 3600
    miles, secs = [0.0], [0.0]
    for leg in r["legs"]:
        ann = leg.get("annotation") or {}
        for d, t in zip(ann.get("distance", []), ann.get("duration", [])):
            miles.append(miles[-1] + d / METERS_PER_MILE)
            secs.append(secs[-1] + max(t, d / cap_mps))
    if len(miles) < 2:  # no annotations: spread the total evenly
        miles = [0.0, r["distance"] / METERS_PER_MILE]
        secs = [0.0, max(r["duration"], r["distance"] / cap_mps)]
    return Route(
        name=_main_roads(r),
        coords=coords,  # type: ignore[arg-type]
        profile_miles=miles,
        profile_drive_s=secs,
        source="osrm",
        via=via,
    )


def _main_roads(r: dict) -> str:
    """The two route numbers driven longest, e.g. "I-80, I-25"."""
    lengths: dict[str, float] = {}
    for leg in r["legs"]:
        for step in leg.get("steps", []):
            ref = (step.get("ref") or "").split(";")[0].strip()
            if ref:
                lengths[ref] = lengths.get(ref, 0.0) + step.get("distance", 0.0)
    top = sorted(lengths, key=lengths.get, reverse=True)[:2]  # type: ignore[arg-type]
    return ", ".join(t.replace("I ", "I-").replace("US ", "US-") for t in top) or "Route"
