"""Hourly forecast window shared by checkpoints, the advisor and the heatmap.

Open-Meteo reports precipitation at hour T as the total of the hour *ending*
at T. So a truck arriving at 14:20 is matched to the 15:00 value: the forecast
hour that contains the arrival. Wind uses the same hour, so every number on a
checkpoint comes from one forecast hour and the advisor's "leave now" case
matches the checkpoint labels exactly.
"""

from __future__ import annotations

import math
from datetime import datetime, timedelta, timezone

MAX_FORECAST_DAYS = 15  # Open-Meteo serves 16 days; keep one in reserve
HEATMAP_HOURS = 48  # slider covers departure + 0..48 h


def floor_hour(t: datetime) -> datetime:
    t = t.astimezone(timezone.utc)
    return t.replace(minute=0, second=0, microsecond=0)


def hour_index(window_start: datetime, t: datetime) -> int:
    """Index of the forecast hour (ending at or after `t`) in a window whose
    first value is `window_start` (an exact hour)."""
    return max(0, math.ceil((t - window_start).total_seconds() / 3600 - 1e-9))


def window(departure: datetime, trip_h: float, advisor_h: int = 24) -> tuple[datetime, int]:
    """(start, hours) covering the trip, the advisor's later departures and the
    48 h heatmap slider, capped at what the forecast can reach."""
    start = floor_hour(departure)
    wanted = max(HEATMAP_HOURS, math.ceil(trip_h) + advisor_h + 1) + 1
    limit = floor_hour(datetime.now(timezone.utc)) + timedelta(days=MAX_FORECAST_DAYS)
    available = int((limit - start).total_seconds() // 3600)
    return start, max(1, min(wanted, available))
