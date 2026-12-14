"""Place search for the origin/destination boxes (Photon, keyless, OSM data).
Results are limited to the United States, where the trucking rules apply."""

from __future__ import annotations

from django.core.cache import cache

from .http import UpstreamError, get_json

URL = "https://photon.komoot.io/api/"
# Backup for when Photon refuses or drops requests (it has done this from cloud hosts).
# Nominatim's usage policy: identify the app and stay under one request a second;
# results are cached for a day, so a demo stays well inside that.
NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"
US_BBOX = "-125.0,24.0,-66.5,49.6"  # contiguous US
STATES = {
    "Alabama": "AL", "Arizona": "AZ", "Arkansas": "AR", "California": "CA", "Colorado": "CO",
    "Connecticut": "CT", "Delaware": "DE", "District of Columbia": "DC", "Florida": "FL",
    "Georgia": "GA", "Idaho": "ID", "Illinois": "IL", "Indiana": "IN", "Iowa": "IA", "Kansas": "KS",
    "Kentucky": "KY", "Louisiana": "LA", "Maine": "ME", "Maryland": "MD", "Massachusetts": "MA",
    "Michigan": "MI", "Minnesota": "MN", "Mississippi": "MS", "Missouri": "MO", "Montana": "MT",
    "Nebraska": "NE", "Nevada": "NV", "New Hampshire": "NH", "New Jersey": "NJ", "New Mexico": "NM",
    "New York": "NY", "North Carolina": "NC", "North Dakota": "ND", "Ohio": "OH", "Oklahoma": "OK",
    "Oregon": "OR", "Pennsylvania": "PA", "Rhode Island": "RI", "South Carolina": "SC",
    "South Dakota": "SD", "Tennessee": "TN", "Texas": "TX", "Utah": "UT", "Vermont": "VT",
    "Virginia": "VA", "Washington": "WA", "West Virginia": "WV", "Wisconsin": "WI", "Wyoming": "WY",
}


def search(query: str, limit: int = 6) -> list[dict]:
    query = query.strip()
    if len(query) < 2:
        return []
    key = f"geo:{query.lower()}:{limit}"
    if (hit := cache.get(key)) is not None:
        return hit
    try:
        out = _photon(query, limit)
    except UpstreamError:
        out = _nominatim(query, limit)  # raises UpstreamError if both are down
    cache.set(key, out, 24 * 3600)
    return out


def _photon(query: str, limit: int) -> list[dict]:
    data = get_json("Photon", URL, params={"q": query, "limit": limit * 2, "lang": "en", "bbox": US_BBOX})
    out, seen = [], set()
    for f in data.get("features", []):
        p = f.get("properties", {})
        if p.get("countrycode") not in (None, "US"):
            continue
        label = _label(p)
        if not label or label in seen:
            continue
        seen.add(label)
        lon, lat = f["geometry"]["coordinates"]
        out.append({"label": label, "lon": round(lon, 6), "lat": round(lat, 6)})
        if len(out) == limit:
            break
    return out


def _nominatim(query: str, limit: int) -> list[dict]:
    rows = get_json(
        "Place search",
        NOMINATIM_URL,
        params={"q": query, "format": "jsonv2", "addressdetails": 1, "limit": limit * 2, "countrycodes": "us"},
    )
    out, seen = [], set()
    for r in rows:
        addr = r.get("address", {})
        p = {
            "name": r.get("name") or addr.get("road"),
            "city": addr.get("city") or addr.get("town") or addr.get("village") or addr.get("hamlet"),
            "state": addr.get("state"),
        }
        label = _label(p)
        if not label or label in seen:
            continue
        seen.add(label)
        out.append({"label": label, "lon": round(float(r["lon"]), 6), "lat": round(float(r["lat"]), 6)})
        if len(out) == limit:
            break
    return out


def _label(p: dict) -> str:
    state = STATES.get(p.get("state", ""), p.get("state", ""))
    name = p.get("name") or " ".join(x for x in (p.get("housenumber"), p.get("street")) if x)
    city = p.get("city") if p.get("city") != name else None
    return ", ".join(x for x in (name, city, state) if x)
