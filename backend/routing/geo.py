"""Small geometry helpers on (lon, lat) polylines. Distances are in miles."""

from __future__ import annotations

import math
from bisect import bisect_right
from collections.abc import Sequence

EARTH_RADIUS_MI = 3958.7613
METERS_PER_MILE = 1609.344

Coord = tuple[float, float]  # (lon, lat), GeoJSON order


def haversine_mi(a: Coord, b: Coord) -> float:
    lon1, lat1, lon2, lat2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 2 * EARTH_RADIUS_MI * math.asin(min(1.0, math.sqrt(h)))


def cumulative_miles(coords: Sequence[Coord]) -> list[float]:
    out = [0.0]
    for a, b in zip(coords, coords[1:]):
        out.append(out[-1] + haversine_mi(a, b))
    return out


def point_at_mile(coords: Sequence[Coord], cum: Sequence[float], mile: float) -> Coord:
    """Linear interpolation of the point `mile` miles along the polyline."""
    if mile <= 0:
        return coords[0]
    if mile >= cum[-1]:
        return coords[-1]
    i = bisect_right(cum, mile) - 1
    seg = cum[i + 1] - cum[i]
    t = 0.0 if seg == 0 else (mile - cum[i]) / seg
    (x1, y1), (x2, y2) = coords[i], coords[i + 1]
    return (x1 + (x2 - x1) * t, y1 + (y2 - y1) * t)


def interpolate(xs: Sequence[float], ys: Sequence[float], x: float) -> float:
    """Piecewise-linear y(x); xs must be ascending. Clamps at both ends."""
    if x <= xs[0]:
        return ys[0]
    if x >= xs[-1]:
        return ys[-1]
    i = bisect_right(xs, x) - 1
    span = xs[i + 1] - xs[i]
    t = 0.0 if span == 0 else (x - xs[i]) / span
    return ys[i] + (ys[i + 1] - ys[i]) * t


def offset_point(origin: Coord, bearing_deg: float, miles: float) -> Coord:
    lon, lat = map(math.radians, origin)
    brng = math.radians(bearing_deg)
    d = miles / EARTH_RADIUS_MI
    lat2 = math.asin(math.sin(lat) * math.cos(d) + math.cos(lat) * math.sin(d) * math.cos(brng))
    lon2 = lon + math.atan2(math.sin(brng) * math.sin(d) * math.cos(lat), math.cos(d) - math.sin(lat) * math.sin(lat2))
    return (math.degrees(lon2), math.degrees(lat2))


def bearing_deg(a: Coord, b: Coord) -> float:
    lon1, lat1, lon2, lat2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    y = math.sin(lon2 - lon1) * math.cos(lat2)
    x = math.cos(lat1) * math.sin(lat2) - math.sin(lat1) * math.cos(lat2) * math.cos(lon2 - lon1)
    return (math.degrees(math.atan2(y, x)) + 360) % 360


def resample(coords: Sequence[Coord], cum: Sequence[float], step_mi: float) -> list[Coord]:
    """Evenly spaced points every `step_mi` miles, endpoints included."""
    total = cum[-1]
    n = max(1, math.ceil(total / step_mi))
    return [point_at_mile(coords, cum, total * k / n) for k in range(n + 1)]


def overlap_ratio(a: Sequence[Coord], b: Sequence[Coord], tolerance_mi: float = 2.0) -> float:
    """Share of a's resampled points that lie within `tolerance_mi` of b.
    Used to throw away a forced alternative that is really the same road."""
    a_pts = resample(a, cumulative_miles(a), 5.0)
    b_pts = resample(b, cumulative_miles(b), 1.0)
    cell = 0.1  # degrees (~7 mi), bigger than the tolerance, so 3x3 neighbours suffice
    buckets: dict[tuple[int, int], list[Coord]] = {}
    for q in b_pts:
        buckets.setdefault((int(q[0] // cell), int(q[1] // cell)), []).append(q)

    def is_near(p: Coord) -> bool:
        cx, cy = int(p[0] // cell), int(p[1] // cell)
        return any(
            haversine_mi(p, q) <= tolerance_mi
            for dx in (-1, 0, 1)
            for dy in (-1, 0, 1)
            for q in buckets.get((cx + dx, cy + dy), ())
        )

    return sum(1 for p in a_pts if is_near(p)) / len(a_pts)


def bbox(coords: Sequence[Coord]) -> tuple[float, float, float, float]:
    lons = [c[0] for c in coords]
    lats = [c[1] for c in coords]
    return (min(lons), min(lats), max(lons), max(lats))
