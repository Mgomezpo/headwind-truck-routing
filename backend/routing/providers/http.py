"""One shared HTTP session with retries and a clear error for upstream failures."""

from __future__ import annotations

import logging

import requests
from django.conf import settings
from requests.adapters import HTTPAdapter
from urllib3.util.retry import Retry

log = logging.getLogger("routing")


class UpstreamError(Exception):
    """A third-party API failed or answered with something unusable."""

    def __init__(self, service: str, detail: str):
        super().__init__(f"{service}: {detail}")
        self.service = service
        self.detail = detail


def _session() -> requests.Session:
    s = requests.Session()
    retry = Retry(total=2, backoff_factor=0.6, status_forcelist=(429, 502, 503, 504), allowed_methods=("GET", "POST"))
    s.mount("https://", HTTPAdapter(max_retries=retry, pool_maxsize=16))
    s.headers["User-Agent"] = settings.USER_AGENT
    return s


SESSION = _session()


def get_json(service: str, url: str, **kwargs):
    return _request(service, "GET", url, **kwargs)


def post_json(service: str, url: str, **kwargs):
    return _request(service, "POST", url, **kwargs)


def _request(service: str, method: str, url: str, **kwargs):
    kwargs.setdefault("timeout", settings.HTTP_TIMEOUT_S)
    try:
        resp = SESSION.request(method, url, **kwargs)
    except requests.RequestException as exc:
        # The exception text holds the full URL, and some URLs carry an API key.
        log.warning("%s request failed: %s", service, type(exc).__name__)
        raise UpstreamError(service, "service unreachable") from exc
    if resp.status_code >= 400:
        log.warning("%s HTTP %s: %s", service, resp.status_code, resp.text[:300])
        raise UpstreamError(service, f"HTTP {resp.status_code}")
    try:
        return resp.json()
    except ValueError as exc:
        raise UpstreamError(service, "invalid JSON") from exc
