import pytest

from routing.risk import Risk, Weather, assess, continuous_score, rain_risk, snow_risk, wind_risk

LIGHT = 10_000
HEAVY = 45_000  # above both load thresholds


@pytest.mark.parametrize(
    "mph,expected",
    [
        (0, Risk.LOW),
        (24.9, Risk.LOW),
        (25, Risk.MODERATE),
        (34.9, Risk.MODERATE),
        (35, Risk.HIGH),
        (44.9, Risk.HIGH),
        (45, Risk.SEVERE),
        (54.9, Risk.SEVERE),
        (55, Risk.NO_TRAVEL),
        (80, Risk.NO_TRAVEL),
    ],
)
def test_wind_bands_for_a_light_load(mph, expected):
    assert wind_risk(mph, LIGHT) == expected


@pytest.mark.parametrize(
    "inches,expected",
    [
        (0, Risk.LOW),
        (0.09, Risk.LOW),
        (0.10, Risk.MODERATE),
        (0.24, Risk.MODERATE),
        (0.25, Risk.HIGH),
        (0.49, Risk.HIGH),
        (0.50, Risk.SEVERE),
        (1.00, Risk.SEVERE),  # spec: Severe is 0.50-1.00, No Travel is > 1.00
        (1.01, Risk.NO_TRAVEL),
    ],
)
def test_rain_bands(inches, expected):
    assert rain_risk(inches) == expected


@pytest.mark.parametrize(
    "inches,expected",
    [
        (0.4, Risk.LOW),
        (0.5, Risk.MODERATE),
        (1.0, Risk.HIGH),
        (2.0, Risk.SEVERE),
        (3.0, Risk.SEVERE),  # > 3.0 is No Travel
        (3.1, Risk.NO_TRAVEL),
    ],
)
def test_snow_bands(inches, expected):
    assert snow_risk(inches) == expected


class TestLoadRules:
    def test_55_mph_is_no_travel_for_any_load(self):
        assert wind_risk(55, 0) == Risk.NO_TRAVEL

    def test_45_to_54_mph_over_30000_lb_is_no_travel(self):
        assert wind_risk(45, 30_001) == Risk.NO_TRAVEL
        assert wind_risk(54.9, 40_000) == Risk.NO_TRAVEL

    def test_45_to_54_mph_at_exactly_30000_lb_stays_severe(self):
        assert wind_risk(50, 30_000) == Risk.SEVERE

    def test_35_to_44_mph_over_40000_lb_is_severe(self):
        assert wind_risk(35, 40_001) == Risk.SEVERE
        assert wind_risk(44.9, HEAVY) == Risk.SEVERE

    def test_35_to_44_mph_at_exactly_40000_lb_stays_high(self):
        assert wind_risk(40, 40_000) == Risk.HIGH

    def test_35_to_44_mph_between_30000_and_40000_lb_stays_high(self):
        assert wind_risk(40, 35_000) == Risk.HIGH

    def test_load_rules_never_touch_moderate_wind(self):
        assert wind_risk(30, 80_000) == Risk.MODERATE


class TestAssess:
    def test_overall_risk_is_the_worst_condition(self):
        a = assess(Weather(wind_mph=10, gust_mph=15, rain_in_hr=0.3, snow_in_hr=2.5), LIGHT)
        assert a.risk == Risk.SEVERE
        assert a.driver == "snow"

    def test_flags_when_the_load_raised_the_risk(self):
        a = assess(Weather(wind_mph=40, gust_mph=50, rain_in_hr=0, snow_in_hr=0), HEAVY)
        assert a.risk == Risk.SEVERE
        assert a.load_adjusted

    def test_no_load_flag_when_wind_alone_is_no_travel(self):
        a = assess(Weather(wind_mph=60, gust_mph=70, rain_in_hr=0, snow_in_hr=0), HEAVY)
        assert a.risk == Risk.NO_TRAVEL
        assert not a.load_adjusted

    def test_gusts_are_shown_but_do_not_set_the_level(self):
        a = assess(Weather(wind_mph=20, gust_mph=60, rain_in_hr=0, snow_in_hr=0), LIGHT)
        assert a.risk == Risk.LOW


@pytest.mark.parametrize(
    "weather,load",
    [
        (Weather(0, 0, 0, 0), LIGHT),
        (Weather(30, 40, 0, 0), LIGHT),
        (Weather(40, 40, 0, 0), HEAVY),
        (Weather(10, 10, 0.6, 0), LIGHT),
        (Weather(10, 10, 0, 4), LIGHT),
    ],
)
def test_heatmap_score_never_disagrees_with_the_label(weather, load):
    assert int(continuous_score(weather, load)) == assess(weather, load).risk
