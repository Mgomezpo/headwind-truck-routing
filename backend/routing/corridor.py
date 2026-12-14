"""Regular lat/lon lattice around the routes, used for the weather heatmap.

Cells outside the corridor are left empty (None) so the map only paints
weather the truck could actually drive through.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

from .geo import Coord, bbox, cumulative_miles, haversine_mi, resample

MAX_CELLS = 170
MILES_PER_DEG_LAT = 69.0


@dataclass(frozen=True)
class Lattice:
    west: float
    south: float
    step: float  # degrees, same in lat and lon
    nx: int
    ny: int
    buffer_mi: float
    inside: tuple[bool, ...]  # row-major, row 0 = south

    def cells(self) -> list[Coord]:
        return [self.center(i) for i in range(self.nx * self.ny) if self.inside[i]]

    def center(self, i: int) -> Coord:
        row, col = divmod(i, self.nx)
        return (round(self.west + col * self.step, 4), round(self.south + row * self.step, 4))

    @property
    def bounds(self) -> tuple[float, float, float, float]:
        """Outer edges (W, S, E, N) of the image whose pixels are the cells."""
        h = self.step / 2
        return (
            self.west - h,
            self.south - h,
            self.west + (self.nx - 1) * self.step + h,
            self.south + (self.ny - 1) * self.step + h,
        )


def build(routes: list[list[Coord]]) -> Lattice:
    longest = max(cumulative_miles(r)[-1] for r in routes)
    buffer_mi = min(80.0, max(25.0, longest * 0.07))
    spine = [p for r in routes for p in resample(r, cumulative_miles(r), 5.0)]
    w, s, e, n = bbox(spine)
    pad_lat = buffer_mi / MILES_PER_DEG_LAT
    pad_lon = pad_lat / max(0.2, math.cos(math.radians((s + n) / 2)))
    w, s, e, n = w - pad_lon, s - pad_lat, e + pad_lon, n + pad_lat

    # First guess from the corridor's area (length x width), then refine.
    step = max(0.15, round(math.sqrt(longest * 2 * buffer_mi / MAX_CELLS) / MILES_PER_DEG_LAT * 0.85, 3))
    while True:
        lattice = _lattice(spine, w, s, e, n, step, buffer_mi)
        if sum(lattice.inside) <= MAX_CELLS:
            return lattice
        step = round(step * 1.2, 4)


def _lattice(spine: list[Coord], w: float, s: float, e: float, n: float, step: float, buffer_mi: float) -> Lattice:
    west = math.floor(w / step) * step
    south = math.floor(s / step) * step
    nx = int(math.ceil((e - west) / step)) + 1
    ny = int(math.ceil((n - south) / step)) + 1
    reach = buffer_mi + step * MILES_PER_DEG_LAT * 0.5
    bucket_deg = max(step, reach / MILES_PER_DEG_LAT)
    buckets: dict[tuple[int, int], list[Coord]] = {}
    for p in spine:
        buckets.setdefault((int(p[0] // bucket_deg), int(p[1] // bucket_deg)), []).append(p)
    span = int(math.ceil(2 / max(0.2, math.cos(math.radians((s + n) / 2))))) + 1

    inside = []
    for row in range(ny):
        for col in range(nx):
            c = (west + col * step, south + row * step)
            bx, by = int(c[0] // bucket_deg), int(c[1] // bucket_deg)
            inside.append(
                any(
                    haversine_mi(c, q) <= reach
                    for dx in range(-span, span + 1)
                    for dy in (-1, 0, 1)
                    for q in buckets.get((bx + dx, by + dy), ())
                )
            )
    return Lattice(round(west, 4), round(south, 4), step, nx, ny, buffer_mi, tuple(inside))
