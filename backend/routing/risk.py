"""Weather risk classification, exactly as specified in the assessment.

Band edges: every band includes its lower bound and excludes its upper bound,
except the top band, which the spec writes as a strict ">" for rain and snow
(so 1.00 in/hr of rain is Severe and 1.01 is No Travel) and as ">=" for wind.

A checkpoint's risk is the worst of its wind (after load rules), rain and snow.
"""

from __future__ import annotations

from dataclasses import dataclass
from enum import IntEnum


class Risk(IntEnum):
    LOW = 0
    MODERATE = 1
    HIGH = 2
    SEVERE = 3
    NO_TRAVEL = 4

    @property
    def label(self) -> str:
        return _LABELS[self]


_LABELS = {
    Risk.LOW: "Low",
    Risk.MODERATE: "Moderate",
    Risk.HIGH: "High",
    Risk.SEVERE: "Severe",
    Risk.NO_TRAVEL: "No Travel",
}

# Lower bounds of Moderate, High and Severe. The No Travel edge is handled
# separately because its comparison differs between wind and precipitation.
WIND_BANDS_MPH = (25.0, 35.0, 45.0)
WIND_NO_TRAVEL_MPH = 55.0  # >= 55 mph
RAIN_BANDS_IN_HR = (0.10, 0.25, 0.50)
RAIN_NO_TRAVEL_IN_HR = 1.00  # > 1.00 in/hr
SNOW_BANDS_IN_HR = (0.5, 1.0, 2.0)
SNOW_NO_TRAVEL_IN_HR = 3.0  # > 3.0 in/hr

LOAD_NO_TRAVEL_LB = 30_000  # 45-54 mph and > 30,000 lb -> No Travel
LOAD_SEVERE_LB = 40_000  # 35-44 mph and > 40,000 lb -> Severe


def _band(value: float, lower_bounds: tuple[float, float, float]) -> Risk:
    moderate, high, severe = lower_bounds
    if value >= severe:
        return Risk.SEVERE
    if value >= high:
        return Risk.HIGH
    if value >= moderate:
        return Risk.MODERATE
    return Risk.LOW


def wind_risk(wind_mph: float, load_lb: float) -> Risk:
    if wind_mph >= WIND_NO_TRAVEL_MPH:
        return Risk.NO_TRAVEL
    base = _band(wind_mph, WIND_BANDS_MPH)
    if base == Risk.SEVERE and load_lb > LOAD_NO_TRAVEL_LB:
        return Risk.NO_TRAVEL
    if base == Risk.HIGH and load_lb > LOAD_SEVERE_LB:
        return Risk.SEVERE
    return base


def rain_risk(rain_in_hr: float) -> Risk:
    if rain_in_hr > RAIN_NO_TRAVEL_IN_HR:
        return Risk.NO_TRAVEL
    return _band(rain_in_hr, RAIN_BANDS_IN_HR)


def snow_risk(snow_in_hr: float) -> Risk:
    if snow_in_hr > SNOW_NO_TRAVEL_IN_HR:
        return Risk.NO_TRAVEL
    return _band(snow_in_hr, SNOW_BANDS_IN_HR)


@dataclass(frozen=True)
class Weather:
    wind_mph: float
    gust_mph: float
    rain_in_hr: float
    snow_in_hr: float


@dataclass(frozen=True)
class Assessment:
    risk: Risk
    wind: Risk
    rain: Risk
    snow: Risk
    load_adjusted: bool  # True when the load rules raised the wind risk

    @property
    def driver(self) -> str:
        """Which condition sets the overall risk (wind wins ties: it is the
        one the load rules make worse, so it is the actionable one)."""
        for name, level in (("wind", self.wind), ("snow", self.snow), ("rain", self.rain)):
            if level == self.risk:
                return name
        return "wind"


def assess(weather: Weather, load_lb: float) -> Assessment:
    unloaded = _band(weather.wind_mph, WIND_BANDS_MPH)
    wind = wind_risk(weather.wind_mph, load_lb)
    rain = rain_risk(weather.rain_in_hr)
    snow = snow_risk(weather.snow_in_hr)
    load_adjusted = weather.wind_mph < WIND_NO_TRAVEL_MPH and wind > unloaded
    return Assessment(
        risk=max(wind, rain, snow),
        wind=wind,
        rain=rain,
        snow=snow,
        load_adjusted=load_adjusted,
    )


def _position(value: float, lower_bounds: tuple[float, float, float], top: float) -> float:
    """Continuous risk position (0..4.99) used only to draw a smooth heatmap.
    The integer part is the same band classify() returns for an unloaded truck."""
    edges = (0.0, *lower_bounds, top, top * 1.5)
    for level in range(4, -1, -1):
        if value >= edges[level]:
            span = edges[level + 1] - edges[level]
            return min(level + (value - edges[level]) / span, level + 0.99)
    return 0.0


def continuous_score(weather: Weather, load_lb: float) -> float:
    """Smooth score for the corridor heatmap. Integer part always equals the
    official risk level, so colours never disagree with the checkpoint labels."""
    level = assess(weather, load_lb).risk
    frac = max(
        _position(weather.wind_mph, WIND_BANDS_MPH, WIND_NO_TRAVEL_MPH),
        _position(weather.rain_in_hr, RAIN_BANDS_IN_HR, RAIN_NO_TRAVEL_IN_HR),
        _position(weather.snow_in_hr, SNOW_BANDS_IN_HR, SNOW_NO_TRAVEL_IN_HR),
    ) % 1
    return int(level) + frac
