import logging
from dataclasses import asdict

from django.conf import settings
from rest_framework import status as http
from rest_framework.decorators import api_view
from rest_framework.response import Response

from . import copilot, drive
from .planner import TripRequest, plan_trip
from .providers import geocode
from .providers.http import UpstreamError
from .providers.weather import OpenMeteo, choose_step, snap
from .risk import assess
from .routes import provider_name
from .serializers import CopilotSerializer, DriveStatusSerializer, PlanSerializer

log = logging.getLogger("routing")


def _upstream(exc: UpstreamError) -> Response:
    return Response(
        {"error": f"{exc.service} is not answering right now. Try again in a minute.", "service": exc.service},
        status=http.HTTP_502_BAD_GATEWAY,
    )


@api_view(["GET"])
def health(request):
    return Response(
        {
            "ok": True,
            "routing": provider_name(),
            "truck_speed_cap_mph": settings.TRUCK_MAX_MPH,
            # The page hides the co-driver button when this is false.
            "copilot": copilot.configured(),
        }
    )


@api_view(["GET"])
def places(request):
    try:
        return Response({"results": geocode.search(request.query_params.get("q", ""))})
    except UpstreamError as exc:
        return _upstream(exc)


@api_view(["POST"])
def plan(request):
    s = PlanSerializer(data=request.data)
    s.is_valid(raise_exception=True)
    d = s.validated_data
    req = TripRequest(
        origin=(d["origin"]["lon"], d["origin"]["lat"]),
        destination=(d["destination"]["lon"], d["destination"]["lat"]),
        origin_label=d["origin"]["label"],
        destination_label=d["destination"]["label"],
        departure=d["departure"],
        load_lb=d["load_lb"],
        interval_mi=d["interval_mi"],
        driven_today_h=d["driven_today_h"],
        include_rests=d["include_rests"],
        scenario=d["scenario"],
    )
    try:
        return Response(plan_trip(req))
    except UpstreamError as exc:
        return _upstream(exc)


@api_view(["POST"])
def drive_status(request):
    s = DriveStatusSerializer(data=request.data)
    s.is_valid(raise_exception=True)
    d = s.validated_data
    cps = [drive.CP(c["mile"], c["drive_h"], c["risk_by_hour"]) for c in d["checkpoints"]]
    trip = drive.Trip(cps, [drive.Stop(**st) for st in d["stops"]], d["window_start"])
    state = drive.DriveState(d["mile"], d["now"], d["driven_today_h"], d["since_break_h"])
    result = drive.status(trip, state)

    if d["refresh"] and "load_lb" in d and all("coord" in c for c in d["checkpoints"]):
        try:
            fresh = _fresh_trip(d, trip)
            change = drive.forecast_change(trip, fresh, state)
            result = drive.status(fresh, state)
            if change:
                result.alerts.insert(0, change)
        except UpstreamError as exc:
            log.info("forecast refresh skipped: %s", exc.detail)

    body = asdict(result)
    body["refreshed"] = d["refresh"]
    return Response(body)


@api_view(["POST"])
def copilot_session(request):
    if not copilot.configured():
        return Response(
            {"error": "The voice co-driver isn't available right now.", "configured": False},
            status=http.HTTP_503_SERVICE_UNAVAILABLE,
        )
    s = CopilotSerializer(data=request.data)
    s.is_valid(raise_exception=True)
    # Render's proxy appends the real client address last. A caller can add
    # entries before it, so the last one is the only one to trust.
    forwarded = request.META.get("HTTP_X_FORWARDED_FOR", "")
    visitor = (forwarded.split(",")[-1] if forwarded else request.META.get("REMOTE_ADDR", "")).strip()
    reason = copilot.allow(visitor)
    if reason:
        return Response({"error": copilot.REASONS[reason]}, status=http.HTTP_429_TOO_MANY_REQUESTS)
    try:
        return Response(copilot.create_session(copilot.RouteContext(**s.validated_data)))
    except UpstreamError as exc:
        return _upstream(exc)


def _fresh_trip(d: dict, planned: drive.Trip) -> drive.Trip:
    """Same checkpoints, newest forecast. Only the road still ahead is asked for."""
    ahead = [c for c in d["checkpoints"] if c["mile"] >= d["mile"] - 1e-6]
    hours = max(len(c["risk_by_hour"]) for c in d["checkpoints"])
    coords = [tuple(c["coord"]) for c in ahead]
    step = choose_step(coords, budget=150)
    series = OpenMeteo(d["window_start"], hours).fetch([snap(c, step) for c in coords])
    fresh_by_mile = {
        c["mile"]: "".join(str(int(assess(w, d["load_lb"]).risk)) for w in series[snap(tuple(c["coord"]), step)])
        for c in ahead
    }
    cps = [drive.CP(c.mile, c.drive_h, fresh_by_mile.get(c.mile, c.risk_by_hour)) for c in planned.cps]
    return drive.Trip(cps, planned.stops, planned.window_start)
