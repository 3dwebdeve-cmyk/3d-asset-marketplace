from rest_framework import status
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsAdministrator
from accounts.throttles import FunnelEventRateThrottle
from analytics.funnel import Event, record_funnel_event
from analytics.serializers import (
    AdminAnalyticsSerializer,
    AdminDashboardStatsSerializer,
)
from analytics.services import AnalyticsError, AnalyticsService, DashboardStatsService

# Only the browser can see a product page view (the page's API data may come from a cache).
# The other steps are counted on the server, so they cannot be inflated from outside.
BROWSER_REPORTED_EVENTS = frozenset({Event.PRODUCT_VIEW})


class FunnelEventView(APIView):
    """POST {"event": "product_view"}: add one to today's count. Stores nothing about the
    visitor, and needs no sign-in (a stale token must not turn a page view into a 401)."""

    authentication_classes: list = []
    permission_classes = [AllowAny]
    throttle_classes = [FunnelEventRateThrottle]

    def post(self, request: Request) -> Response:
        event = request.data.get("event") if hasattr(request.data, "get") else None
        if event not in BROWSER_REPORTED_EVENTS:
            raise ValidationError({"event": ["Unknown event."]})
        record_funnel_event(event)
        return Response(status=status.HTTP_204_NO_CONTENT)


class AdminDashboardStatsView(APIView):
    permission_classes = [IsAuthenticated, IsAdministrator]

    def get(self, request: Request) -> Response:
        stats = DashboardStatsService.get_admin_stats()
        serializer = AdminDashboardStatsSerializer.from_service(stats)
        return Response(serializer.data)


class AdminAnalyticsView(APIView):
    permission_classes = [IsAuthenticated, IsAdministrator]

    def get(self, request: Request) -> Response:
        try:
            payload = AnalyticsService.get_order_analytics(
                start_date=request.query_params.get("start_date") or None,
                end_date=request.query_params.get("end_date") or None,
            )
        except AnalyticsError as exc:
            if exc.field:
                raise ValidationError({exc.field: [exc.message]}) from exc
            raise ValidationError({"detail": [exc.message]}) from exc

        serializer = AdminAnalyticsSerializer.from_service(payload)
        return Response(serializer.data)
