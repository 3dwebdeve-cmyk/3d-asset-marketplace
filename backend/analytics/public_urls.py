from django.urls import path

from analytics.views import FunnelEventView

app_name = "analytics_public"

urlpatterns = [
    path("events/", FunnelEventView.as_view(), name="funnel-event"),
]
