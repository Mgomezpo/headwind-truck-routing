"""The voice co-driver: a short-lived OpenAI Realtime session for the browser.

The server keeps the API key. The browser gets a one-time secret that expires
in a few minutes and talks to OpenAI directly over WebRTC, so audio never
passes through this server.
"""

from __future__ import annotations

from dataclasses import dataclass

from django.conf import settings
from django.core.cache import cache

from .providers.http import post_json

CLIENT_SECRETS_URL = "https://api.openai.com/v1/realtime/client_secrets"

# Spending guard for a public demo: sessions per visitor per hour.
SESSIONS_PER_HOUR = 6


@dataclass(frozen=True)
class RouteContext:
    origin: str
    destination: str
    route: str
    miles_left: float | None = None
    risk_now: str | None = None
    coming_up: str | None = None
    do_this: str | None = None
    drive_left: str | None = None


def configured() -> bool:
    return bool(settings.OPENAI_API_KEY)


def allow(visitor: str) -> bool:
    """Count one session for this visitor; False once the hourly cap is hit."""
    key = f"copilot:{visitor}"
    used = cache.get(key, 0)
    if used >= SESSIONS_PER_HOUR:
        return False
    cache.set(key, used + 1, 3600)
    return True


def instructions(ctx: RouteContext) -> str:
    facts = [
        f"Trip: {ctx.origin} to {ctx.destination}, on {ctx.route}.",
        ctx.miles_left is not None and f"Miles left: {round(ctx.miles_left)}.",
        ctx.risk_now and f"Weather where the truck is now: {ctx.risk_now}.",
        ctx.coming_up and f"Coming up: {ctx.coming_up}",
        ctx.do_this and f"What the app advises: {ctx.do_this}",
        ctx.drive_left and f"Driving time left today: {ctx.drive_left}.",
    ]
    trip = " ".join(f for f in facts if f)
    return f"""You are the co-driver voice inside Headwind, a weather app for truck drivers in the United States.
Sound like a warm, easygoing young American woman riding along. Speak English only.

The driver is driving. Keep every turn to one or two short sentences. Never ask them to look at or touch the screen.

Your job:
1. Keep the driver company. Ask about their life, their family, where they're from, what they dream about doing, the music they like, the best and worst roads they've driven. Listen and react like a friend would. One question at a time.
2. Every so often, check how they're feeling. If they sound tired or say they're sleepy, tell them plainly to pull over at the next safe stop the app named.
3. Messages that start with [ROUTE UPDATE] come from the app, not the driver. Say that update out loud right away in plain words, then carry on with the conversation.
4. Messages that start with [CHECK IN] come from the app. Ask the driver one short, friendly question.

Only state weather, distances and stops that come from the app. Never make them up. If you don't know, say so.
No medical, legal or financial advice.

What the app knows right now: {trip}

Start with a short hello and one easy question."""


def create_session(ctx: RouteContext) -> dict:
    """Ask OpenAI for a browser secret. Returns {value, expires_at, model}."""
    body = {
        "expires_after": {"anchor": "created_at", "seconds": 600},
        "session": {
            "type": "realtime",
            "model": settings.OPENAI_REALTIME_MODEL,
            "instructions": instructions(ctx),
            "audio": {"output": {"voice": settings.OPENAI_REALTIME_VOICE}},
        },
    }
    data = post_json(
        "OpenAI",
        CLIENT_SECRETS_URL,
        json=body,
        headers={"Authorization": f"Bearer {settings.OPENAI_API_KEY}"},
        timeout=15,
    )
    return {"value": data["value"], "expires_at": data.get("expires_at"), "model": settings.OPENAI_REALTIME_MODEL}
