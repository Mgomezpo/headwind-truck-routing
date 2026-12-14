"""Place search: Photon first, Nominatim when Photon is down, a clear error when both are."""

import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from routing.providers import geocode
from routing.providers.http import UpstreamError


@pytest.fixture(autouse=True)
def _clear_cache():
    cache.clear()


PHOTON_DENVER = {
    "features": [
        {
            "geometry": {"coordinates": [-104.9903, 39.7392]},
            "properties": {"name": "Denver", "state": "Colorado", "countrycode": "US"},
        }
    ]
}

NOMINATIM_DENVER = [
    {
        "name": "Denver",
        "lat": "39.7392138",
        "lon": "-104.9902510",
        "address": {"city": "Denver", "state": "Colorado", "country_code": "us"},
    },
    {
        "name": "Denver",
        "lat": "39.7392138",
        "lon": "-104.9902510",
        "address": {"city": "Denver", "state": "Colorado", "country_code": "us"},
    },
]


def test_photon_answers_and_nominatim_is_not_called(monkeypatch):
    calls = []

    def fake_get(service, url, **kwargs):
        calls.append(service)
        return PHOTON_DENVER

    monkeypatch.setattr(geocode, "get_json", fake_get)
    out = geocode.search("denver")
    assert calls == ["Photon"]
    assert out == [{"label": "Denver, CO", "lon": -104.9903, "lat": 39.7392}]


def test_falls_back_to_nominatim_when_photon_fails(monkeypatch):
    def fake_get(service, url, **kwargs):
        if service == "Photon":
            raise UpstreamError("Photon", "HTTP 502")
        assert kwargs["params"]["countrycodes"] == "us"
        return NOMINATIM_DENVER

    monkeypatch.setattr(geocode, "get_json", fake_get)
    out = geocode.search("denver")
    assert out == [{"label": "Denver, CO", "lon": -104.990251, "lat": 39.739214}]


def test_both_down_gives_a_clear_502(monkeypatch):
    def fake_get(service, url, **kwargs):
        raise UpstreamError(service, "service unreachable")

    monkeypatch.setattr(geocode, "get_json", fake_get)
    res = APIClient().get("/api/places", {"q": "denver"})
    assert res.status_code == 502
    assert "not answering" in res.json()["error"]


def test_results_are_cached(monkeypatch):
    calls = []

    def fake_get(service, url, **kwargs):
        calls.append(service)
        return PHOTON_DENVER

    monkeypatch.setattr(geocode, "get_json", fake_get)
    geocode.search("denver")
    geocode.search("denver")
    assert calls == ["Photon"]
