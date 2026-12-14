"""The co-driver endpoint: off without a key, capped per visitor, key never sent to the browser."""

import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from routing import copilot

TRIP = {"origin": "Denver, CO", "destination": "Salt Lake City, UT", "route": "Route B, I-70"}


@pytest.fixture(autouse=True)
def _clear_cache():
    cache.clear()


def test_off_without_a_key(settings):
    settings.OPENAI_API_KEY = ""
    res = APIClient().post("/api/copilot/session", TRIP, format="json")
    assert res.status_code == 503
    assert res.json()["configured"] is False


def test_health_says_whether_the_co_driver_is_on(settings):
    settings.OPENAI_API_KEY = ""
    assert APIClient().get("/api/health").json()["copilot"] is False
    settings.OPENAI_API_KEY = "sk-test-not-real"
    assert APIClient().get("/api/health").json()["copilot"] is True


def test_returns_only_the_short_lived_secret(settings, monkeypatch):
    settings.OPENAI_API_KEY = "sk-test-not-real"
    sent = {}

    def fake_post(service, url, json, headers, timeout):
        sent.update(url=url, body=json, auth=headers["Authorization"])
        return {"value": "ek_123", "expires_at": 1_900_000_000, "session": {}}

    monkeypatch.setattr(copilot, "post_json", fake_post)
    res = APIClient().post("/api/copilot/session", {**TRIP, "coming_up": "Severe weather in 102 mi."}, format="json")

    assert res.status_code == 200
    assert res.json()["value"] == "ek_123"
    assert "sk-test-not-real" not in res.content.decode()
    assert sent["url"] == copilot.CLIENT_SECRETS_URL
    assert sent["auth"] == "Bearer sk-test-not-real"
    assert "Severe weather in 102 mi." in sent["body"]["session"]["instructions"]
    assert sent["body"]["session"]["audio"]["output"]["voice"] == settings.OPENAI_REALTIME_VOICE


def _ok(monkeypatch):
    monkeypatch.setattr(copilot, "post_json", lambda *a, **k: {"value": "ek", "expires_at": 0})


def test_caps_sessions_per_visitor_per_day(settings, monkeypatch):
    settings.OPENAI_API_KEY = "sk-test-not-real"
    settings.COPILOT_PER_VISITOR_DAY = 2
    settings.COPILOT_DAILY_TOTAL = 50
    _ok(monkeypatch)
    client = APIClient(REMOTE_ADDR="203.0.113.7")
    codes = [client.post("/api/copilot/session", TRIP, format="json").status_code for _ in range(3)]
    assert codes == [200, 200, 429]
    assert "today" in client.post("/api/copilot/session", TRIP, format="json").json()["error"]


def test_daily_total_caps_every_visitor(settings, monkeypatch):
    settings.OPENAI_API_KEY = "sk-test-not-real"
    settings.COPILOT_PER_VISITOR_DAY = 5
    settings.COPILOT_DAILY_TOTAL = 3
    _ok(monkeypatch)
    codes = [APIClient(REMOTE_ADDR=f"198.51.100.{i}").post("/api/copilot/session", TRIP, format="json").status_code for i in range(4)]
    assert codes == [200, 200, 200, 429]


def test_spoofed_forwarded_header_does_not_buy_calls(settings, monkeypatch):
    # Render appends the real client last; a caller can prepend anything.
    settings.OPENAI_API_KEY = "sk-test-not-real"
    settings.COPILOT_PER_VISITOR_DAY = 1
    settings.COPILOT_DAILY_TOTAL = 50
    _ok(monkeypatch)
    client = APIClient()
    first = client.post("/api/copilot/session", TRIP, format="json", HTTP_X_FORWARDED_FOR="10.0.0.1, 192.0.2.9")
    again = client.post("/api/copilot/session", TRIP, format="json", HTTP_X_FORWARDED_FOR="10.0.0.2, 192.0.2.9")
    assert first.status_code == 200
    assert again.status_code == 429


def test_session_reports_the_call_length_limit(settings, monkeypatch):
    settings.OPENAI_API_KEY = "sk-test-not-real"
    settings.COPILOT_MAX_CALL_S = 150
    _ok(monkeypatch)
    res = APIClient().post("/api/copilot/session", TRIP, format="json")
    assert res.json()["max_call_s"] == 150


def test_instructions_skip_unknown_facts():
    text = copilot.instructions(copilot.RouteContext(**TRIP))
    assert "Denver, CO to Salt Lake City, UT" in text
    assert "None" not in text
    assert "Coming up" not in text
