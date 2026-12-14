from datetime import datetime, timedelta, timezone

from rest_framework import serializers

from .sampling import ALLOWED_INTERVALS_MI

MAX_LOAD_LB = 80_000  # US federal gross limit; a load can't exceed it


class PlaceSerializer(serializers.Serializer):
    label = serializers.CharField(max_length=200)
    lon = serializers.FloatField(min_value=-180, max_value=180)
    lat = serializers.FloatField(min_value=-90, max_value=90)


class PlanSerializer(serializers.Serializer):
    origin = PlaceSerializer()
    destination = PlaceSerializer()
    departure = serializers.DateTimeField()
    load_lb = serializers.FloatField(min_value=0, max_value=MAX_LOAD_LB)
    interval_mi = serializers.ChoiceField(choices=ALLOWED_INTERVALS_MI, default=25)
    driven_today_h = serializers.FloatField(min_value=0, max_value=11, default=0)
    include_rests = serializers.BooleanField(default=True)
    scenario = serializers.ChoiceField(choices=("live", "demo-storm"), default="live")

    def validate_departure(self, value: datetime) -> datetime:
        now = datetime.now(timezone.utc)
        if value < now - timedelta(hours=1):
            raise serializers.ValidationError("Departure can't be in the past.")
        if value > now + timedelta(days=7):
            raise serializers.ValidationError("Forecasts are only reliable up to 7 days ahead.")
        return max(value, now)

    def validate(self, data):
        o, d = data["origin"], data["destination"]
        if abs(o["lon"] - d["lon"]) < 1e-4 and abs(o["lat"] - d["lat"]) < 1e-4:
            raise serializers.ValidationError("Origin and destination are the same place.")
        return data


class DriveCheckpointSerializer(serializers.Serializer):
    mile = serializers.FloatField(min_value=0)
    drive_h = serializers.FloatField(min_value=0)
    risk_by_hour = serializers.RegexField(r"^[0-4]*$", allow_blank=True, max_length=600)
    coord = serializers.ListField(child=serializers.FloatField(), min_length=2, max_length=2, required=False)


class DriveStopSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=200)
    kind = serializers.CharField(max_length=40)
    mile = serializers.FloatField(min_value=0)
    lon = serializers.FloatField()
    lat = serializers.FloatField()


class CopilotSerializer(serializers.Serializer):
    """Plain words about the trip, so the co-driver never invents weather."""

    origin = serializers.CharField(max_length=120)
    destination = serializers.CharField(max_length=120)
    route = serializers.CharField(max_length=160)
    miles_left = serializers.FloatField(min_value=0, max_value=6000, required=False, allow_null=True)
    risk_now = serializers.CharField(max_length=40, required=False, allow_blank=True)
    coming_up = serializers.CharField(max_length=300, required=False, allow_blank=True)
    do_this = serializers.CharField(max_length=300, required=False, allow_blank=True)
    drive_left = serializers.CharField(max_length=40, required=False, allow_blank=True)


class DriveStatusSerializer(serializers.Serializer):
    checkpoints = DriveCheckpointSerializer(many=True, min_length=2, max_length=1200)
    stops = DriveStopSerializer(many=True, required=False, default=list, max_length=2000)
    window_start = serializers.DateTimeField()
    mile = serializers.FloatField(min_value=0)
    now = serializers.DateTimeField()
    driven_today_h = serializers.FloatField(min_value=0, max_value=24, default=0)
    since_break_h = serializers.FloatField(min_value=0, max_value=24, default=0)
    load_lb = serializers.FloatField(min_value=0, max_value=MAX_LOAD_LB, required=False)
    refresh = serializers.BooleanField(default=False)
