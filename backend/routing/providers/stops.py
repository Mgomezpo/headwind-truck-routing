"""Truck parking along a route.

Source: USDOT BTS / FHWA "Truck Stop Parking" (NTAD), public domain: 1,915
public rest areas and truck parking lots with their number of truck spots.
Bundled with the app (130 KB), so finding a place to stop never depends on a
third-party service being up. Private truck stops (Love's, Pilot...) are not
in this dataset.
"""

from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

from ..geo import Coord, cumulative_miles, haversine_mi, resample

DATA = Path(__file__).resolve().parent.parent / "data" / "truck_parking.json"
MAX_OFF_ROUTE_MI = 1.5  # rest areas sit on the highway; farther means another road
CELL_DEG = 0.05


@lru_cache(maxsize=1)
def _dataset() -> list[dict]:
    raw = json.loads(DATA.read_text(encoding="utf-8"))
    keys = raw["fields"]
    return [dict(zip(keys, row)) for row in raw["rows"]]


@lru_cache(maxsize=1)
def _index() -> dict[tuple[int, int], list[dict]]:
    buckets: dict[tuple[int, int], list[dict]] = {}
    for s in _dataset():
        buckets.setdefault((int(s["lon"] // CELL_DEG), int(s["lat"] // CELL_DEG)), []).append(s)
    return buckets


def along_route(coords: list[Coord], total_mi: float) -> list[dict]:
    line = resample(coords, cumulative_miles(coords), 0.5)
    step = total_mi / (len(line) - 1) if len(line) > 1 else 0.0
    best: dict[int, tuple[float, int]] = {}  # stop id -> (distance off route, line index)
    index = _index()
    for i, p in enumerate(line):
        cx, cy = int(p[0] // CELL_DEG), int(p[1] // CELL_DEG)
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for s in index.get((cx + dx, cy + dy), ()):
                    d = haversine_mi(p, (s["lon"], s["lat"]))
                    if d <= MAX_OFF_ROUTE_MI and (id(s) not in best or d < best[id(s)][0]):
                        best[id(s)] = (d, i)
    by_id = {id(s): s for s in _dataset()}
    stops = [
        {
            "name": _name(by_id[sid]),
            "kind": "rest_area" if "rest" in by_id[sid]["name"].lower() else "truck_parking",
            "mile": round(i * step, 1),
            "lon": by_id[sid]["lon"],
            "lat": by_id[sid]["lat"],
            "spots": by_id[sid]["spots"],
            "where": " ".join(x for x in (by_id[sid]["route"], by_id[sid]["mile_post"]) if x),
        }
        for sid, (_, i) in best.items()
    ]
    return sorted(stops, key=lambda s: s["mile"])


def _name(s: dict) -> str:
    name = s["name"].strip()
    if name.lower() in ("truck parking area", "truck parking", "rest area"):
        return f"{name} ({s['route']} {s['mile_post']})".replace(" ()", "")
    return name
