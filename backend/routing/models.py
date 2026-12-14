"""Plain data passed between providers and the planning logic."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime

from .geo import Coord, cumulative_miles, interpolate
from .risk import Assessment, Weather


@dataclass
class Route:
    """A drivable route plus its driving-time profile.

    `profile_miles` / `profile_drive_s` are matching ascending arrays: the
    truck has driven `profile_drive_s[i]` seconds (no rests) when it reaches
    `profile_miles[i]`. Routing providers fill them from per-segment timing.
    """

    name: str
    coords: list[Coord]
    profile_miles: list[float]
    profile_drive_s: list[float]
    source: str
    via: Coord | None = None
    cum_miles: list[float] = field(init=False)

    def __post_init__(self) -> None:
        self.cum_miles = cumulative_miles(self.coords)
        # Providers measure distance slightly differently from haversine:
        # rescale the time profile onto this polyline's own mileage.
        if self.profile_miles and self.profile_miles[-1] > 0:
            k = self.cum_miles[-1] / self.profile_miles[-1]
            self.profile_miles = [m * k for m in self.profile_miles]

    @property
    def distance_mi(self) -> float:
        return self.cum_miles[-1]

    @property
    def drive_h(self) -> float:
        return self.profile_drive_s[-1] / 3600

    def drive_h_at(self, mile: float) -> float:
        return interpolate(self.profile_miles, self.profile_drive_s, mile) / 3600

    def mile_at_drive_h(self, drive_h: float) -> float:
        return interpolate(self.profile_drive_s, self.profile_miles, drive_h * 3600)


@dataclass
class Checkpoint:
    mile: float
    coord: Coord
    drive_h: float  # driving hours from departure, rests excluded
    eta: datetime
    weather: Weather | None = None
    assessment: Assessment | None = None
    # Risk level at each forecast hour of the plan window (index 0 = window
    # start). Lets the UI and the advisor ask "what if I arrive later?".
    risk_by_hour: list[int] = field(default_factory=list)
