from django.urls import path

from . import views

urlpatterns = [
    path("health", views.health),
    path("places", views.places),
    path("plan", views.plan),
    path("drive/status", views.drive_status),
    path("copilot/session", views.copilot_session),
]
