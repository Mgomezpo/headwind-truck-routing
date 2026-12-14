"""FMCSA hours-of-service clock (49 CFR 395.3), property-carrying drivers.

Modelled rules:
  * 30-minute break once 8 hours of driving pile up without one.
  * 11 hours of driving, then 10 consecutive hours off before driving again.

Simplification (documented in the README): the trip is all driving, so the
14-hour on-duty window never binds before the 11-hour limit does
(11 h driving + 0.5 h break = 11.5 h < 14 h). Sleeper-berth splits and the
adverse-conditions extension are not modelled.
"""

from __future__ import annotations

from bisect import bisect_right
from dataclasses import dataclass

BREAK_AFTER_H = 8.0
BREAK_H = 0.5
DRIVE_LIMIT_H = 11.0
RESET_H = 10.0


@dataclass(frozen=True)
class Rest:
    at_drive_h: float  # hours of driving into this trip when the rest starts
    duration_h: float
    kind: str  # "break" (30 min) or "reset" (10 h off)


def plan_rests(trip_drive_h: float, driven_today_h: float = 0.0, since_break_h: float | None = None) -> list[Rest]:
    """Rests the law requires during a trip of `trip_drive_h` hours of driving.

    `driven_today_h`: driving already done since the last 10-hour reset.
    `since_break_h`: driving since the last 30-minute break (defaults to
    `driven_today_h`, i.e. no break taken yet today).
    """
    driven = max(0.0, driven_today_h)
    since_break = driven if since_break_h is None else max(0.0, min(since_break_h, driven))
    rests: list[Rest] = []
    t = 0.0
    while True:
        to_reset = max(0.0, DRIVE_LIMIT_H - driven)
        to_break = max(0.0, BREAK_AFTER_H - since_break)
        if to_reset <= to_break:
            at = t + to_reset
            if at >= trip_drive_h:
                return rests
            rests.append(Rest(at, RESET_H, "reset"))
            driven = since_break = 0.0
        else:
            at = t + to_break
            if at >= trip_drive_h:
                return rests
            rests.append(Rest(at, BREAK_H, "break"))
            driven += to_break
            since_break = 0.0
        t = at


class Clock:
    """Maps hours of driving to hours elapsed on the wall clock."""

    def __init__(self, rests: list[Rest]):
        self.rests = rests
        self._starts = [r.at_drive_h for r in rests]
        self._cum_rest = [0.0]
        for r in rests:
            self._cum_rest.append(self._cum_rest[-1] + r.duration_h)

    def elapsed_h(self, drive_h: float) -> float:
        """A point reached exactly when a rest is due is reached before the rest."""
        taken = bisect_right(self._starts, drive_h - 1e-9)
        return drive_h + self._cum_rest[taken]
