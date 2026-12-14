"""End-to-end through the HTTP API with the network stubbed out."""

from datetime import datetime, timedelta, timezone

import pytest
from rest_framework.test import APIClient

from routing import planner
from routing.models import Route
from routing.providers import stops
from routing.risk import Weather

CHEYENNE = (-104.82, 41.14)
LARAMIE = (-105.59, 41.31)


def fake_route(name: str, bend: float, hours: float) -> Route:
    mid = ((CHEYENNE[0] + LARAMIE[0]) / 2, (CHEYENNE[1] + LARAMIE[1]) / 2 + bend)
    coords = [CHEYENNE, mid, LARAMIE]
    return Route(name=name, coords=coords, profile_miles=[0, 1], profile_drive_s=[0, hours * 3600], source="test")


class FakeWeather:
    """Calm everywhere except gale-force wind north of 41.3 deg on route C."""

    def __init__(self, start, hours):
        self.start, self.hours = start, hours

    def fetch(self, points):
        return {p: [Weather(60 if p[1] > 41.45 else 5, 10, 0, 0)] * self.hours for p in points}


@pytest.fixture
def api(monkeypatch):
    routes = [fake_route("Route A", 0.0, 1.0), fake_route("Route B", -0.2, 1.3), fake_route("Route C", 0.5, 1.6)]
    monkeypatch.setattr(planner, "three_routes", lambda *a: routes)
    monkeypatch.setattr(planner, "OpenMeteo", FakeWeather)
    return APIClient()


def body(**over):
    b = {
        "origin": {"label": "Cheyenne, WY", "lon": CHEYENNE[0], "lat": CHEYENNE[1]},
        "destination": {"label": "Laramie, WY", "lon": LARAMIE[0], "lat": LARAMIE[1]},
        "departure": (datetime.now(timezone.utc) + timedelta(minutes=5)).isoformat(),
        "load_lb": 42000,
        "interval_mi": 10,
    }
    b.update(over)
    return b


def test_plan_returns_three_routes_with_checkpoints_and_a_recommendation(api):
    res = api.post("/api/plan", body(), format="json")
    assert res.status_code == 200
    data = res.json()
    assert len(data["routes"]) == 3
    assert data["recommendation"]["route"] == 0  # calm and fastest
    for r in data["routes"]:
        assert r["checkpoints"][0]["mile"] == 0
        assert r["checkpoints"][-1]["mile"] == r["distance_mi"]
        assert sum(r["summary"]["miles_by_risk"]) == pytest.approx(r["distance_mi"], abs=0.2)
    assert len(data["heatmap"]["frames"]) == 49


def test_route_through_no_travel_weather_is_never_recommended(api):
    data = api.post("/api/plan", body(), format="json").json()
    c = data["routes"][2]
    assert c["summary"]["miles_by_risk"][4] > 0
    assert data["ranking"][-1] == 2


@pytest.mark.parametrize(
    "override,field",
    [
        ({"load_lb": -1}, "load_lb"),
        ({"load_lb": 90000}, "load_lb"),
        ({"interval_mi": 15}, "interval_mi"),
        ({"departure": "2020-01-01T00:00:00Z"}, "departure"),
    ],
)
def test_bad_input_is_rejected_with_a_field_error(api, override, field):
    res = api.post("/api/plan", body(**override), format="json")
    assert res.status_code == 400
    assert field in res.json()


def test_same_origin_and_destination_is_rejected(api):
    b = body()
    b["destination"] = b["origin"]
    assert api.post("/api/plan", b, format="json").status_code == 400


def test_drive_status_reports_what_is_ahead(api):
    data = api.post("/api/plan", body(), format="json").json()
    route = data["routes"][2]
    res = api.post(
        "/api/drive/status",
        {
            "checkpoints": [{k: c[k] for k in ("mile", "drive_h", "risk_by_hour")} for c in route["checkpoints"]],
            "stops": [],
            "window_start": data["window"]["start"],
            "mile": 0,
            "now": data["request"]["departure"],
        },
        format="json",
    )
    assert res.status_code == 200
    s = res.json()
    assert s["hazard"]["risk"] == 4
    assert s["action"]["kind"] == "stop"
    assert s["alerts"][0]["level"] == "danger"


def test_federal_truck_parking_is_found_along_i80_in_wyoming():
    # Cheyenne -> Laramie on I-80 passes the Summit Rest Area (I-80 exit 323).
    i80 = [(-104.82, 41.14), (-105.12, 41.10), (-105.43, 41.24), (-105.59, 41.31)]
    found = stops.along_route(i80, 45)
    assert any("Summit" in s["name"] for s in found)
    assert all(s["spots"] > 0 for s in found)
