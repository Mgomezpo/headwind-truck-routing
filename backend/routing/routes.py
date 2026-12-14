"""Get three genuinely different routes.

Routing APIs return 0-2 alternatives depending on the road network. When
they return fewer than three, we ask again through a via point pushed
sideways from the middle of the main route, and keep the result only if it
is a real alternative: different roads, no out-and-back spur, not absurdly long.
"""

from __future__ import annotations

import logging
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime

from django.conf import settings

from .geo import Coord, bearing_deg, cumulative_miles, haversine_mi, offset_point, overlap_ratio, point_at_mile, resample
from .models import Route
from .providers import routing_osrm, routing_tomtom
from .providers.http import UpstreamError

log = logging.getLogger("routing")

WANTED = 3
MAX_OVERLAP = 0.8
MAX_DETOUR = 1.4  # x the main route's length
LETTERS = "ABC"


def provider_name() -> str:
    return "tomtom" if settings.TOMTOM_API_KEY else "osrm"


def _fetch(points: list[Coord], alternatives: bool, load_lb: float, departure: datetime) -> list[Route]:
    if settings.TOMTOM_API_KEY:
        return routing_tomtom.fetch_routes(points, alternatives, load_lb, departure)
    return routing_osrm.fetch_routes(points, alternatives, load_lb)


def three_routes(origin: Coord, destination: Coord, load_lb: float, departure: datetime) -> list[Route]:
    routes = _distinct(_fetch([origin, destination], True, load_lb, departure))
    if len(routes) < WANTED:
        for candidate in _forced(routes[0], origin, destination, load_lb, departure):
            if len(routes) == WANTED:
                break
            if _acceptable(candidate, routes):
                routes.append(candidate)
    routes.sort(key=lambda r: r.drive_h)
    for letter, r in zip(LETTERS, routes):
        r.name = f"Route {letter} · {r.name}" if r.name and r.name != "Route" else f"Route {letter}"
    return routes


def _distinct(routes: list[Route]) -> list[Route]:
    kept: list[Route] = []
    for r in routes:
        if all(overlap_ratio(r.coords, k.coords) < 0.97 for k in kept):
            kept.append(r)
    return kept[:WANTED]


def _forced(main: Route, origin: Coord, destination: Coord, load_lb: float, departure: datetime) -> list[Route]:
    """Candidates through via points left/right of the main route, nearest first."""
    total = main.distance_mi
    vias = []
    for frac in (0.5, 0.35, 0.65):
        mid = point_at_mile(main.coords, main.cum_miles, total * frac)
        a = point_at_mile(main.coords, main.cum_miles, total * max(0.0, frac - 0.05))
        b = point_at_mile(main.coords, main.cum_miles, total * min(1.0, frac + 0.05))
        heading = bearing_deg(a, b)
        side_mi = min(120.0, max(12.0, total * 0.12))
        for turn in (90, -90):
            vias.append(offset_point(mid, heading + turn, side_mi))

    def ask(via: Coord) -> Route | None:
        try:
            found = _fetch([origin, via, destination], False, load_lb, departure)
            return found[0] if found else None
        except UpstreamError as exc:
            log.info("forced alternative via %s failed: %s", via, exc.detail)
            return None

    with ThreadPoolExecutor(max_workers=2) as pool:
        return [r for r in pool.map(ask, vias) if r is not None]


def _acceptable(candidate: Route, kept: list[Route]) -> bool:
    if candidate.distance_mi > kept[0].distance_mi * MAX_DETOUR:
        return False
    if has_spur(candidate.coords):
        return False
    return all(overlap_ratio(candidate.coords, k.coords) < MAX_OVERLAP for k in kept)


def has_spur(coords: list[Coord], tolerance_mi: float = 0.15) -> bool:
    """True if the route drives out and back on the same road (a via point
    that landed on a dead end): it comes back within `tolerance_mi` of a
    point it passed more than 2 miles earlier."""
    cum = cumulative_miles(coords)
    pts = resample(coords, cum, 0.5)
    cell = 0.01
    seen: dict[tuple[int, int], list[int]] = {}
    for i, p in enumerate(pts):
        key = (int(p[0] // cell), int(p[1] // cell))
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for j in seen.get((key[0] + dx, key[1] + dy), ()):
                    if i - j > 4 and haversine_mi(p, pts[j]) <= tolerance_mi:
                        return True
        seen.setdefault(key, []).append(i)
    return False
