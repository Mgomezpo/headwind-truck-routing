"""Clearly-labelled simulated storm, so the evaluator can see No Travel,
alerts and the "wait it out" advice on a calm day. Real forecasts are the
default; the UI tags every demo plan as SIMULATED.

The storm sits across the corridor near the middle of the trip, peaks when
the truck would get there, and drifts east at 25 mph.
"""

from __future__ import annotations

import math
from dataclasses import replace
from datetime import datetime

from ..geo import Coord, haversine_mi, offset_point
from ..risk import Weather
from ..weather_window import hour_index

PEAK_WIND_MPH = 62
PEAK_SNOW_IN_HR = 2.6
DURATION_H = 7
DRIFT_MPH = 25


class DemoStorm:
    def __init__(self, base, center: Coord, peak_at: datetime, radius_mi: float):
        self.base = base
        self.start = base.start
        self.hours = base.hours
        self.center = center
        self.radius_mi = radius_mi
        self.peak_at = peak_at
        self.peak_index = hour_index(base.start, peak_at)

    def fetch(self, points):
        real = self.base.fetch(points)
        return {p: [self._storm(p, h, w) for h, w in enumerate(series)] for p, series in real.items()}

    def _storm(self, p: Coord, hour: int, w: Weather) -> Weather:
        dt = hour - self.peak_index
        if abs(dt) > DURATION_H / 2:
            return w
        center = offset_point(self.center, 90, DRIFT_MPH * dt)
        d = haversine_mi(p, center)
        if d > self.radius_mi:
            return w
        k = math.cos((d / self.radius_mi) * math.pi / 2) * math.cos((dt / DURATION_H) * math.pi)
        k = max(0.0, k)
        return replace(
            w,
            wind_mph=max(w.wind_mph, PEAK_WIND_MPH * k),
            gust_mph=max(w.gust_mph, PEAK_WIND_MPH * 1.3 * k),
            snow_in_hr=max(w.snow_in_hr, PEAK_SNOW_IN_HR * k),
        )
