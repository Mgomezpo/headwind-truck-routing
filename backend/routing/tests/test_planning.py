from datetime import datetime, timedelta, timezone

import pytest

from routing.hos import Clock, plan_rests
from routing.models import Checkpoint, Route
from routing.recommend import advise_departure, explain, rank, summarize
from routing.sampling import build_checkpoints, checkpoint_miles, coverage_miles
from routing.weather_window import hour_index

T0 = datetime(2026, 12, 14, 12, 0, tzinfo=timezone.utc)


def straight_route(miles: float = 100, mph: float = 50) -> Route:
    # ~69 miles per degree of latitude: walk north along a meridian
    deg = miles / 69.17
    coords = [(-100.0, 40.0 + deg * k / 10) for k in range(11)]
    return Route(
        name="Test",
        coords=coords,
        profile_miles=[0, miles],
        profile_drive_s=[0, miles / mph * 3600],
        source="test",
    )


class TestCheckpoints:
    def test_every_interval_plus_the_destination(self):
        assert checkpoint_miles(52, 25) == [0, 25, 50, 52]

    def test_destination_is_not_duplicated_on_an_exact_multiple(self):
        assert checkpoint_miles(50, 25) == [0, 25, 50]

    @pytest.mark.parametrize("interval", [10, 25, 50])
    def test_coverage_adds_up_to_the_route_length(self, interval):
        route = straight_route(237)
        cps = build_checkpoints(route, interval, T0, Clock([]))
        assert sum(coverage_miles(cps)) == pytest.approx(route.distance_mi)

    def test_eta_follows_the_driving_profile(self):
        route = straight_route(100, mph=50)
        cps = build_checkpoints(route, 25, T0, Clock([]))
        mid = next(c for c in cps if c.mile == 50)
        assert mid.eta == pytest.approx(T0 + timedelta(hours=1), abs=timedelta(minutes=1))

    def test_eta_includes_required_rests(self):
        route = straight_route(600, mph=50)  # 12 h of driving
        clock = Clock(plan_rests(route.drive_h))
        cps = build_checkpoints(route, 50, T0, clock)
        last = cps[-1]
        # 8 h drive + 30 min break + 3 h drive -> 11 h limit + 10 h reset + 1 h
        assert (last.eta - T0).total_seconds() / 3600 == pytest.approx(12 + 0.5 + 10, abs=0.05)


class TestHoursOfService:
    def test_short_trip_needs_no_rest(self):
        assert plan_rests(7.5) == []

    def test_break_after_eight_hours_of_driving(self):
        rests = plan_rests(10)
        assert [(r.kind, r.at_drive_h) for r in rests] == [("break", 8.0)]

    def test_reset_after_eleven_hours(self):
        rests = plan_rests(20)
        assert [(r.kind, r.at_drive_h) for r in rests] == [("break", 8.0), ("reset", 11.0), ("break", 19.0)]

    def test_hours_already_driven_bring_rests_forward(self):
        rests = plan_rests(6, driven_today_h=9, since_break_h=3)
        assert [(r.kind, r.at_drive_h) for r in rests] == [("reset", 2.0)]

    def test_rest_due_at_the_very_start(self):
        rests = plan_rests(2, driven_today_h=11)
        assert [(r.kind, r.at_drive_h) for r in rests] == [("reset", 0.0)]

    def test_point_reached_exactly_when_a_rest_is_due_is_reached_before_it(self):
        clock = Clock(plan_rests(10))
        assert clock.elapsed_h(8) == 8
        assert clock.elapsed_h(9) == 9.5


class TestRecommendation:
    COVER = [50.0, 50.0]

    def test_fewest_severe_miles_beats_a_faster_route(self):
        fast = summarize([0, 3], self.COVER, travel_h=5)
        slow = summarize([0, 2], self.COVER, travel_h=9)
        assert rank([fast, slow]) == [1, 0]

    def test_no_travel_miles_rank_before_severe_miles(self):
        no_travel = summarize([4, 0], self.COVER, travel_h=5)
        severe = summarize([3, 3], self.COVER, travel_h=5)
        assert rank([no_travel, severe]) == [1, 0]

    def test_then_fewest_high_miles(self):
        a = summarize([2, 2], self.COVER, travel_h=5)
        b = summarize([2, 1], self.COVER, travel_h=5)
        assert rank([a, b]) == [1, 0]

    def test_then_lowest_average_risk(self):
        a = summarize([1, 1], self.COVER, travel_h=5)
        b = summarize([0, 1], self.COVER, travel_h=6)
        assert rank([a, b]) == [1, 0]

    def test_then_shortest_travel_time(self):
        a = summarize([0, 0], self.COVER, travel_h=6)
        b = summarize([0, 0], self.COVER, travel_h=5)
        assert rank([a, b]) == [1, 0]

    def test_explanation_names_the_deciding_criterion(self):
        best = summarize([0, 2], self.COVER, travel_h=9)
        other = summarize([0, 3], self.COVER, travel_h=5)
        assert explain(best, other, "Route B", "Route A") == "0 Severe miles vs 50 on Route A."

    def test_explanation_on_a_pure_time_tie_break(self):
        best = summarize([0, 0], self.COVER, travel_h=5)
        other = summarize([0, 0], self.COVER, travel_h=5.5)
        assert explain(best, other, "Route B", "Route A") == "Same weather risk as Route A, 30 min faster."


def checkpoints_with(timelines: list[list[int]]) -> list[Checkpoint]:
    return [
        Checkpoint(mile=i * 50.0, coord=(0, 0), drive_h=i, eta=T0 + timedelta(hours=i), risk_by_hour=tl)
        for i, tl in enumerate(timelines)
    ]


class TestDepartureAdvisor:
    def test_quiet_weather_needs_no_advice(self):
        cps = checkpoints_with([[0] * 30, [0] * 30])
        assert advise_departure([cps], [1.0], T0) is None

    def test_suggests_waiting_out_a_storm(self):
        storm = [4, 4, 4, 0, 0, 0] + [0] * 30  # No Travel for the next 3 hours
        cps = checkpoints_with([storm, storm])
        advice = advise_departure([cps], [1.0], T0)
        assert advice is not None
        assert advice.shift_h == 3
        assert advice.summary.no_travel_mi == 0


def test_hour_index_uses_the_hour_that_contains_the_arrival():
    assert hour_index(T0, T0) == 0
    assert hour_index(T0, T0 + timedelta(minutes=20)) == 1
    assert hour_index(T0, T0 + timedelta(hours=1)) == 1


def test_demo_storm_stays_put_when_you_leave_later():
    """Replanning for the advised later start must not drag the storm along."""
    from routing.planner import _demo_storm

    route = straight_route(300, 60)
    clocks = [Clock(plan_rests(route.drive_h))]
    now = T0
    base = type("Base", (), {"start": now, "hours": 49})()
    leave_now = _demo_storm(base, [route], clocks, now, now=now)
    leave_later = _demo_storm(base, [route], clocks, now + timedelta(hours=5), now=now)
    assert leave_now.peak_at == leave_later.peak_at
