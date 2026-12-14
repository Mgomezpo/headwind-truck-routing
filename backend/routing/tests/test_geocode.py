"""Place search: Photon first, Nominatim when Photon is down, a clear error when both are."""

import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from routing.providers import geocode
from routing.providers.http import UpstreamError


@pytest.fixture(autouse=True)
def _clear_cache(settings):
    cache.clear()
    settings.TOMTOM_API_KEY = ""  # tests choose the key explicitly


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


TOMTOM_DENVER = {
    "results": [
        {
            "type": "Geography",
            "position": {"lat": 39.73915, "lon": -104.98470},
            "address": {"municipality": "Denver", "countrySubdivision": "CO", "countryCode": "US"},
        },
        {
            "type": "POI",
            "poi": {"name": "Denver Union Station"},
            "position": {"lat": 39.75302, "lon": -104.99980},
            "address": {"municipality": "Denver", "countrySubdivision": "CO", "countryCode": "US"},
        },
    ]
}


def test_tomtom_first_when_key_is_set(settings, monkeypatch):
    settings.TOMTOM_API_KEY = "tt-test-not-real"
    calls = []

    def fake_get(service, url, **kwargs):
        calls.append((service, kwargs["params"]["key"]))
        return TOMTOM_DENVER

    monkeypatch.setattr(geocode, "get_json", fake_get)
    out = geocode.search("denver")
    assert calls == [("TomTom", "tt-test-not-real")]
    assert out[0] == {"label": "Denver, CO", "lon": -104.9847, "lat": 39.73915}
    assert out[1]["label"] == "Denver Union Station, Denver, CO"


def test_tomtom_not_called_without_key(monkeypatch):
    calls = []

    def fake_get(service, url, **kwargs):
        calls.append(service)
        return PHOTON_DENVER

    monkeypatch.setattr(geocode, "get_json", fake_get)
    geocode.search("denver")
    assert calls == ["Photon"]


def test_tomtom_failure_falls_back_to_photon(settings, monkeypatch):
    settings.TOMTOM_API_KEY = "tt-test-not-real"

    def fake_get(service, url, **kwargs):
        if service == "TomTom":
            raise UpstreamError("TomTom", "HTTP 403")
        return PHOTON_DENVER

    monkeypatch.setattr(geocode, "get_json", fake_get)
    assert geocode.search("denver")[0]["label"] == "Denver, CO"
