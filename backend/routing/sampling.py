"""Checkpoints every N miles, timed with the truck's real arrival estimate."""

from __future__ import annotations

import math
from datetime import datetime, timedelta

from .geo import point_at_mile
from .hos import Clock
from .models import Checkpoint, Route

ALLOWED_INTERVALS_MI = (10, 25, 50)


def checkpoint_miles(total_mi: float, interval_mi: float) -> list[float]:
    """0, interval, 2*interval, ... and always the destination itself."""
    n = math.floor(total_mi / interval_mi + 1e-9)
    miles = [k * interval_mi for k in range(n + 1)]
    if total_mi - miles[-1] > 0.05:
        miles.append(total_mi)
    else:
        miles[-1] = total_mi
    return miles


def build_checkpoints(route: Route, interval_mi: float, departure: datetime, clock: Clock) -> list[Checkpoint]:
    out = []
    for mile in checkpoint_miles(route.distance_mi, interval_mi):
        drive_h = route.drive_h_at(mile)
        out.append(
            Checkpoint(
                mile=mile,
                coord=point_at_mile(route.coords, route.cum_miles, mile),
                drive_h=drive_h,
                eta=departure + timedelta(hours=clock.elapsed_h(drive_h)),
            )
        )
    return out


def coverage_miles(checkpoints: list[Checkpoint]) -> list[float]:
    """Miles each checkpoint stands for: half the gap to each neighbour.
    The values add up exactly to the route length."""
    miles = [c.mile for c in checkpoints]
    out = []
    for i, m in enumerate(miles):
        left = (m - miles[i - 1]) / 2 if i > 0 else 0.0
        right = (miles[i + 1] - m) / 2 if i < len(miles) - 1 else 0.0
        out.append(left + right)
    return out
