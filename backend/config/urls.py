from django.conf import settings
from django.http import FileResponse, Http404
from django.urls import include, path, re_path


def spa_index(request, *args, **kwargs):
    """Any non-API path gets the React app, which reads its state from the URL."""
    index = settings.FRONTEND_DIST / "index.html"
    if not index.exists():
        raise Http404("Frontend not built")
    response = FileResponse(index.open("rb"), content_type="text/html")
    response["Cache-Control"] = "no-cache"
    return response


urlpatterns = [
    path("api/", include("routing.urls")),
    re_path(r"^(?!api/).*$", spa_index),
]
