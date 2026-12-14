"""Route summaries, the recommendation, and the "when should I leave" advisor.

Ranking (the spec's order, with one addition the spec leaves open):
  0. fewest No Travel miles   <- not in the PDF; a route through No Travel
                                 weather must never win on "fewest Severe"
  1. fewest Severe miles
  2. fewest High miles
  3. lowest average risk (mile-weighted, Low=0 ... No Travel=4)
  4. shortest travel time (rests included)
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from .models import Checkpoint
from .risk import Risk
from .sampling import coverage_miles
from .weather_window import hour_index


@dataclass(frozen=True)
class Summary:
    miles_by_risk: tuple[float, float, float, float, float]
    avg_risk: float
    travel_h: float
    worst: int  # index of the worst checkpoint (earliest one on ties)

    @property
    def no_travel_mi(self) -> float:
        return self.miles_by_risk[Risk.NO_TRAVEL]

    @property
    def severe_mi(self) -> float:
        return self.miles_by_risk[Risk.SEVERE]

    @property
    def high_mi(self) -> float:
        return self.miles_by_risk[Risk.HIGH]

    def sort_key(self) -> tuple[float, float, float, float, float]:
        # Rounded so that float noise never decides a tie.
        return (
            round(self.no_travel_mi, 1),
            round(self.severe_mi, 1),
            round(self.high_mi, 1),
            round(self.avg_risk, 3),
            round(self.travel_h, 3),
        )


def summarize(levels: list[int], coverage: list[float], travel_h: float) -> Summary:
    miles = [0.0] * 5
    for level, mi in zip(levels, coverage):
        miles[level] += mi
    total = sum(coverage) or 1.0
    avg = sum(level * mi for level, mi in zip(levels, coverage)) / total
    worst = max(range(len(levels)), key=lambda i: (levels[i], -i))
    return Summary(tuple(miles), avg, travel_h, worst)  # type: ignore[arg-type]


def rank(summaries: list[Summary]) -> list[int]:
    """Route indices, best first."""
    return sorted(range(len(summaries)), key=lambda i: summaries[i].sort_key())


_CRITERIA = (
    ("no_travel_mi", "No Travel miles"),
    ("severe_mi", "Severe miles"),
    ("high_mi", "High-risk miles"),
)


def explain(best: Summary, runner_up: Summary | None, best_name: str, other_name: str) -> str:
    """One plain sentence: why the winner won, on the first criterion that split them."""
    if runner_up is None:
        return f"{best_name} is the only route found."
    for attr, label in _CRITERIA:
        a, b = round(getattr(best, attr)), round(getattr(runner_up, attr))
        if a != b:
            return f"{a} {label} vs {b} on {other_name}."
    if round(best.avg_risk, 3) != round(runner_up.avg_risk, 3):
        return f"Calmer weather overall than {other_name} (avg risk {best.avg_risk:.2f} vs {runner_up.avg_risk:.2f})."
    diff_min = round((runner_up.travel_h - best.travel_h) * 60)
    if diff_min > 0:
        return f"Same weather risk as {other_name}, {_duration(diff_min)} faster."
    return f"Tied with {other_name} on every criterion."


def _duration(minutes: int) -> str:
    h, m = divmod(minutes, 60)
    return f"{h} h {m:02d} min" if h else f"{m} min"


def levels_at_shift(checkpoints: list[Checkpoint], window_start: datetime, shift_h: int) -> list[int] | None:
    """Risk levels if the truck left `shift_h` hours later. None when the
    forecast window does not reach that far."""
    out = []
    for c in checkpoints:
        idx = hour_index(window_start, c.eta) + shift_h
        if idx >= len(c.risk_by_hour):
            return None
        out.append(c.risk_by_hour[idx])
    return out


@dataclass(frozen=True)
class DepartureAdvice:
    shift_h: int  # 0 = leave as planned
    route_index: int
    summary: Summary
    reason: str


def advise_departure(
    routes_checkpoints: list[list[Checkpoint]],
    travel_hs: list[float],
    window_start: datetime,
    max_shift_h: int = 24,
) -> DepartureAdvice | None:
    """If every route has No Travel or Severe miles at the planned departure,
    find the earliest later departure (same day-ish) that avoids them, or at
    least cuts them the most. Returns None when leaving as planned is fine."""

    def best_at(shift: int) -> tuple[int, Summary] | None:
        options = []
        for i, cps in enumerate(routes_checkpoints):
            levels = levels_at_shift(cps, window_start, shift)
            if levels is None:
                return None
            options.append(summarize(levels, coverage_miles(cps), travel_hs[i]))
        winner = rank(options)[0]
        return winner, options[winner]

    now = best_at(0)
    if now is None:
        return None
    _, now_summary = now
    if now_summary.no_travel_mi == 0 and now_summary.severe_mi == 0:
        return None

    best_shift, best = 0, now
    for shift in range(1, max_shift_h + 1):
        cand = best_at(shift)
        if cand is None:
            break
        if cand[1].sort_key()[:3] < best[1].sort_key()[:3]:
            best_shift, best = shift, cand
        if cand[1].no_travel_mi == 0 and cand[1].severe_mi == 0:
            break

    if best_shift == 0:
        return None
    idx, summary = best
    if summary.no_travel_mi == 0 and summary.severe_mi == 0:
        reason = "Leaving later avoids all Severe and No Travel weather."
    else:
        saved = round(now_summary.severe_mi + now_summary.no_travel_mi - summary.severe_mi - summary.no_travel_mi)
        reason = f"Leaving later cuts {saved} miles of Severe or No Travel weather."
    return DepartureAdvice(best_shift, idx, summary, reason)
