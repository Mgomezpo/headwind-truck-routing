"""Vercel entry point: the Django API as one Python function.

vercel.json rewrites /api/* here; Django sees the original path, so the
same urls.py serves local runs and the hosted app.
"""

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "backend"))
os.environ.setdefault("DJANGO_SETTINGS_MODULE", "config.settings")

from config.wsgi import application as app  # noqa: E402

__all__ = ["app"]
