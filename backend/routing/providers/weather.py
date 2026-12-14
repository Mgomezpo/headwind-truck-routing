"""Open-Meteo hourly forecast (keyless), batched, deduplicated and cached.

Points are snapped to a grid before asking, so nearby checkpoints of the
three routes share one forecast. The grid starts at 0.1 deg (~7 mi, about the
resolution of the global models Open-Meteo blends) and coarsens only when a
very long trip would otherwise exceed the per-plan budget.
"""

from __future__ import annotations

import math
from collections.abc import Iterable
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone

from django.core.cache import cache

from ..geo import Coord
from ..risk import Weather
from .http import UpstreamError, get_json

URL = "https://api.open-meteo.com/v1/forecast"
BATCH = 80  # locations per request (keeps the URL short)
MAX_POINTS = 360  # per plan; Open-Meteo's free tier allows 600 calls/min
SNAP_STEPS = (0.1, 0.15, 0.2, 0.25, 0.35, 0.5)
HOURLY = "wind_speed_10m,wind_gusts_10m,rain,snowfall"

Series = list[Weather]


def snap(coord: Coord, step: float) -> Coord:
    return (round(round(coord[0] / step) * step, 4), round(round(coord[1] / step) * step, 4))


def choose_step(coords: Iterable[Coord], budget: int = MAX_POINTS) -> float:
    pts = list(coords)
    for step in SNAP_STEPS:
        if len({snap(c, step) for c in pts}) <= budget:
            return step
    return SNAP_STEPS[-1]


class OpenMeteo:
    def __init__(self, start: datetime, hours: int):
        self.start = start.astimezone(timezone.utc)
        self.hours = hours

    def fetch(self, points: Iterable[Coord]) -> dict[Coord, Series]:
        """Hourly series for each (already snapped) point, index 0 = window start."""
        wanted = list(dict.fromkeys(points))
        out: dict[Coord, Series] = {}
        missing = []
        for p in wanted:
            hit = cache.get(self._key(p))
            if hit is None:
                missing.append(p)
            else:
                out[p] = hit
        batches = [missing[i : i + BATCH] for i in range(0, len(missing), BATCH)]
        with ThreadPoolExecutor(max_workers=4) as pool:
            for result in pool.map(self._fetch_batch, batches):
                for p, series in result.items():
                    cache.set(self._key(p), series)
                    out[p] = series
        return out

    def _key(self, p: Coord) -> str:
        return f"om:{p[0]}:{p[1]}:{self.start:%Y%m%d%H}:{self.hours}"

    def _fetch_batch(self, batch: list[Coord]) -> dict[Coord, Series]:
        end = self.start + timedelta(hours=self.hours - 1)
        data = get_json(
            "Open-Meteo",
            URL,
            params={
                "latitude": ",".join(f"{lat:.4f}" for _, lat in batch),
                "longitude": ",".join(f"{lon:.4f}" for lon, _ in batch),
                "hourly": HOURLY,
                "wind_speed_unit": "mph",
                "precipitation_unit": "inch",
                "timezone": "GMT",
                "start_hour": self.start.strftime("%Y-%m-%dT%H:%M"),
                "end_hour": end.strftime("%Y-%m-%dT%H:%M"),
            },
        )
        items = data if isinstance(data, list) else [data]
        if len(items) != len(batch):
            raise UpstreamError("Open-Meteo", "unexpected response size")
        return {p: self._series(item) for p, item in zip(batch, items)}

    def _series(self, item: dict) -> Series:
        h = item["hourly"]
        series = [
            Weather(
                wind_mph=_num(h["wind_speed_10m"][i]),
                gust_mph=_num(h["wind_gusts_10m"][i]),
                rain_in_hr=_num(h["rain"][i]),
                snow_in_hr=_num(h["snowfall"][i]),
            )
            for i in range(len(h["time"]))
        ]
        if not series:
            raise UpstreamError("Open-Meteo", "empty forecast")
        while len(series) < self.hours:  # pad past the forecast horizon
            series.append(series[-1])
        return series[: self.hours]


def _num(v) -> float:
    return 0.0 if v is None or (isinstance(v, float) and math.isnan(v)) else float(v)
