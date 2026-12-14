from datetime import datetime, timedelta, timezone

from routing.drive import CP, DriveState, Stop, Trip, forecast_change, status
from routing.risk import Risk

T0 = datetime(2026, 12, 14, 12, 0, tzinfo=timezone.utc)
HOURS = 40


def trip(risk_at_mile=lambda mile, hour: 0, stops=(), miles=200, mph=50) -> Trip:
    """Checkpoints every 10 mi on a straight 50 mph road; risk is a function
    of (mile, forecast hour)."""
    cps = [
        CP(mile=m, drive_h=m / mph, risk_by_hour="".join(str(risk_at_mile(m, h)) for h in range(HOURS)))
        for m in range(0, miles + 1, 10)
    ]
    return Trip(cps, list(stops), T0)


def storm(start_mi, end_mi, level, until_hour):
    return lambda m, h: level if start_mi <= m <= end_mi and h < until_hour else 0


LOVES = Stop("Love's", "truck_stop", 80, 0, 0)
REST = Stop("Rest area", "rest_area", 40, 0, 0)


def test_clear_road_says_keep_rolling():
    s = status(trip(), DriveState(mile=0, now=T0))
    assert s.action["kind"] == "continue"
    assert s.hazard is None
    assert s.alerts == []


def test_high_risk_ahead_is_a_caution_not_a_stop():
    s = status(trip(storm(100, 120, Risk.HIGH, 10)), DriveState(mile=0, now=T0))
    assert s.action["kind"] == "caution"
    assert s.hazard["start_mile"] == 100
    assert s.hazard["end_mile"] == 120
    assert s.alerts[0].level == "caution"


def test_severe_ahead_sends_the_driver_to_the_last_stop_before_it():
    t = trip(storm(100, 120, Risk.SEVERE, 6), stops=[REST, LOVES])
    s = status(t, DriveState(mile=0, now=T0))
    assert s.action["kind"] == "stop"
    assert s.action["stop"]["name"] == "Love's"
    # Reaches Love's at 1.6 h; the storm ends at hour 6 and the stretch is
    # 0.4 h further on, so waiting 4 h gets the truck there at hour 6.
    assert s.action["wait_h"] == 4


def test_stops_after_the_hazard_are_never_suggested():
    beyond = Stop("Pilot", "truck_stop", 150, 0, 0)
    s = status(trip(storm(100, 120, Risk.NO_TRAVEL, 6), stops=[beyond]), DriveState(mile=0, now=T0))
    assert s.action["stop"] is None
    assert "no truck stop before it" in s.action["text"]


def test_hazards_beyond_three_hours_are_not_alerted_yet():
    s = status(trip(storm(180, 200, Risk.SEVERE, 30)), DriveState(mile=0, now=T0))
    assert s.hazard is None


def test_hazard_timing_follows_the_trucks_real_position_and_clock():
    # The storm only exists at hours 2-3. Planned at departure it is missed,
    # but a truck running 2 hours late drives straight into it.
    t = trip(lambda m, h: Risk.SEVERE if m == 50 and 2 <= h <= 3 else 0)
    on_time = status(t, DriveState(mile=0, now=T0))
    late = status(t, DriveState(mile=0, now=T0 + timedelta(hours=2)))
    assert on_time.hazard is None
    assert late.hazard is not None


def test_required_break_is_announced_an_hour_ahead():
    s = status(trip(stops=[LOVES]), DriveState(mile=0, now=T0, driven_today_h=7.5, since_break_h=7.5))
    assert s.next_rest["kind"] == "break"
    assert s.action["kind"] == "rest"
    assert any(a.id.startswith("rest:break") for a in s.alerts)


def test_alert_ids_are_stable_between_updates():
    t = trip(storm(100, 120, Risk.SEVERE, 10))
    a = status(t, DriveState(mile=0, now=T0)).alerts[0].id
    b = status(t, DriveState(mile=5, now=T0 + timedelta(minutes=6))).alerts[0].id
    assert a == b


def test_worse_forecast_triggers_an_alert():
    planned = trip()
    fresh = trip(storm(60, 70, Risk.SEVERE, 10))
    alert = forecast_change(planned, fresh, DriveState(mile=0, now=T0))
    assert alert is not None
    assert alert.title.startswith("Forecast changed")


def test_better_forecast_is_silent():
    planned = trip(storm(60, 70, Risk.SEVERE, 10))
    assert forecast_change(planned, trip(), DriveState(mile=0, now=T0)) is None
