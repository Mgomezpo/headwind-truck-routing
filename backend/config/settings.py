"""Django settings. No database: every request is computed from live APIs."""

import os
import tempfile
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent


def _load_dotenv() -> None:
    """Read KEY=VALUE lines from the repo-root .env for local runs.
    On the host the variables come from the platform instead."""
    for path in (BASE_DIR / ".env", BASE_DIR.parent / ".env"):
        if not path.exists():
            continue
        for line in path.read_text(encoding="utf-8").splitlines():
            key, sep, value = line.strip().partition("=")
            if sep and not key.startswith("#"):
                os.environ.setdefault(key.strip(), value.strip().strip('"'))


_load_dotenv()

SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY", "dev-only-not-secret")
# Debug is on for local runs and off on a host (Render, Vercel) unless asked for.
_ON_HOST = bool(os.environ.get("RENDER") or os.environ.get("VERCEL"))
DEBUG = os.environ.get("DJANGO_DEBUG", "0" if _ON_HOST else "1") == "1"
ALLOWED_HOSTS = os.environ.get("DJANGO_ALLOWED_HOSTS", "*").split(",")

INSTALLED_APPS = [
    "corsheaders",
    "rest_framework",
    "routing",
]

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.common.CommonMiddleware",
]

# One-server deploys (Render, Docker): Django also serves the built React app.
# WhiteNoise serves frontend/dist at the site root; config.urls sends any
# other non-API path to index.html. Locally, Vite serves the page instead.
FRONTEND_DIST = Path(os.environ.get("FRONTEND_DIST", BASE_DIR.parent / "frontend" / "dist"))
STATIC_URL = "/static/"
if (FRONTEND_DIST / "index.html").exists():
    MIDDLEWARE.insert(0, "whitenoise.middleware.WhiteNoiseMiddleware")
    WHITENOISE_ROOT = FRONTEND_DIST
    WHITENOISE_INDEX_FILE = True
    # Vite fingerprints everything in assets/, so those can be cached for good;
    # index.html and sw.js must always be fresh.
    WHITENOISE_MAX_AGE = 0
    WHITENOISE_IMMUTABLE_FILE_TEST = lambda path, url: url.startswith("/assets/")  # noqa: E731
    WHITENOISE_MIMETYPES = {".webmanifest": "application/manifest+json"}

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"
DATABASES: dict = {}

CORS_ALLOWED_ORIGINS = [o for o in os.environ.get("CORS_ALLOWED_ORIGINS", "").split(",") if o]
CORS_ALLOW_ALL_ORIGINS = DEBUG and not CORS_ALLOWED_ORIGINS

REST_FRAMEWORK = {
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
    "DEFAULT_PARSER_CLASSES": ["rest_framework.parsers.JSONParser"],
    "DEFAULT_AUTHENTICATION_CLASSES": [],
    "DEFAULT_PERMISSION_CLASSES": [],
    "UNAUTHENTICATED_USER": None,
}

# A file cache, not memory: Gunicorn runs several workers, and the co-driver's
# spending limits must count across all of them.
CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.filebased.FileBasedCache",
        "LOCATION": os.environ.get("CACHE_DIR", os.path.join(tempfile.gettempdir(), "headwind-cache")),
        "TIMEOUT": 15 * 60,
        "OPTIONS": {"MAX_ENTRIES": 5000},
    }
}

# Providers. TomTom (truck routing) is used when a key is present; otherwise
# the app falls back to keyless OSRM with a truck speed cap.
TOMTOM_API_KEY = os.environ.get("TOMTOM_API_KEY", "")
# Voice co-driver. Without a key the app keeps the device's own voice.
OPENAI_API_KEY = os.environ.get("OPENAI_API_KEY", "")
OPENAI_REALTIME_MODEL = os.environ.get("OPENAI_REALTIME_MODEL", "gpt-realtime")
OPENAI_REALTIME_VOICE = os.environ.get("OPENAI_REALTIME_VOICE", "marin")
# Spending limits for the public demo. Calls are counted per UTC day.
COPILOT_DAILY_TOTAL = int(os.environ.get("COPILOT_DAILY_TOTAL", "10"))
COPILOT_PER_VISITOR_DAY = int(os.environ.get("COPILOT_PER_VISITOR_DAY", "2"))
COPILOT_MAX_CALL_S = int(os.environ.get("COPILOT_MAX_CALL_S", "180"))
TRUCK_MAX_MPH = float(os.environ.get("TRUCK_MAX_MPH", "65"))
HTTP_TIMEOUT_S = float(os.environ.get("HTTP_TIMEOUT_S", "20"))
USER_AGENT = "weather-aware-truck-routing/1.0 (assessment demo)"

USE_TZ = True
TIME_ZONE = "UTC"

LOGGING = {
    "version": 1,
    "handlers": {"console": {"class": "logging.StreamHandler"}},
    "loggers": {"routing": {"handlers": ["console"], "level": "INFO"}},
}
