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


def test_caps_sessions_per_visitor(settings, monkeypatch):
    settings.OPENAI_API_KEY = "sk-test-not-real"
    monkeypatch.setattr(copilot, "post_json", lambda *a, **k: {"value": "ek", "expires_at": 0})
    client = APIClient()
    codes = [client.post("/api/copilot/session", TRIP, format="json").status_code for _ in range(copilot.SESSIONS_PER_HOUR + 1)]
    assert codes[:-1] == [200] * copilot.SESSIONS_PER_HOUR
    assert codes[-1] == 429


def test_instructions_skip_unknown_facts():
    text = copilot.instructions(copilot.RouteContext(**TRIP))
    assert "Denver, CO to Salt Lake City, UT" in text
    assert "None" not in text
    assert "Coming up" not in text
