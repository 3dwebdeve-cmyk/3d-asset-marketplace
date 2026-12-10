from __future__ import annotations

from urllib.parse import urlsplit

from django.core.cache import cache
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import serializers, status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsAdministrator
from accounts.throttles import ClientErrorRateThrottle
from monitoring.alerts import clear_bell
from monitoring.capture import capture
from monitoring.checks import HEARTBEAT_KEY, LABELS, run_checks, uptime_percent
from monitoring.models import ErrorGroup, Incident
from monitoring.reference import REFERENCE_PATTERN, normalize_reference

MAX_REPORT_BYTES = 16 * 1024


class ClientErrorSerializer(serializers.Serializer):
    message = serializers.CharField(max_length=1000)
    stack = serializers.CharField(max_length=8000, required=False, allow_blank=True, default="")
    url = serializers.CharField(max_length=500, required=False, allow_blank=True, default="")
    # The code the page showed the visitor (frontend/src/lib/errorReference.ts).
    # A malformed code is dropped, not refused: the crash itself is still worth recording.
    reference = serializers.CharField(max_length=16, required=False, allow_blank=True, default="")

    def validate_reference(self, value: str) -> str:
        return value if REFERENCE_PATTERN.match(value) else ""


class ClientErrorView(APIView):
    """A visitor's browser reports a crash. Open to anyone, so small and rate limited."""

    authentication_classes = []
    permission_classes = [AllowAny]
    throttle_classes = [ClientErrorRateThrottle]

    def post(self, request) -> Response:
        try:
            declared = int(request.META.get("CONTENT_LENGTH") or 0)
        except ValueError:
            declared = 0
        if declared > MAX_REPORT_BYTES:
            return Response(status=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE)
        serializer = ClientErrorSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        page = urlsplit(data["url"]).path  # no query string: it can carry tokens
        capture("browser", data["message"], location=page, details=f"Page: {page}\n\n{data['stack']}",
                reference=data["reference"])
        return Response(status=status.HTTP_204_NO_CONTENT)


class ErrorGroupSerializer(serializers.ModelSerializer):
    class Meta:
        model = ErrorGroup
        fields = ("id", "source", "title", "location", "count", "first_seen", "last_seen", "resolved_at")


class ErrorGroupDetailSerializer(ErrorGroupSerializer):
    class Meta(ErrorGroupSerializer.Meta):
        fields = ErrorGroupSerializer.Meta.fields + ("sample",)


class AdminErrorListView(APIView):
    permission_classes = [IsAuthenticated, IsAdministrator]

    def get(self, request) -> Response:
        reference = normalize_reference(request.query_params.get("reference", ""))
        if reference:
            # A code a visitor sent: its errors, open or fixed.
            groups = ErrorGroup.objects.filter(references__reference=reference).distinct()[:100]
            return Response({"results": ErrorGroupSerializer(groups, many=True).data})
        fixed = request.query_params.get("status") == "fixed"
        groups = ErrorGroup.objects.filter(resolved_at__isnull=not fixed)[:100]
        return Response({"results": ErrorGroupSerializer(groups, many=True).data})


class AdminErrorDetailView(APIView):
    """GET the details; POST {"action": "resolve" | "reopen"}."""

    permission_classes = [IsAuthenticated, IsAdministrator]

    def get(self, request, pk: int) -> Response:
        return Response(ErrorGroupDetailSerializer(get_object_or_404(ErrorGroup, pk=pk)).data)

    def post(self, request, pk: int) -> Response:
        group = get_object_or_404(ErrorGroup, pk=pk)
        action = request.data.get("action")
        if action == "resolve":
            group.resolved_at = timezone.now()
            group.pending_alert = False
            clear_bell(group)
        elif action == "reopen":
            group.resolved_at = None
        else:
            return Response({"detail": "Use action resolve or reopen."}, status=status.HTTP_400_BAD_REQUEST)
        group.save(update_fields=["resolved_at", "pending_alert"])
        return Response(ErrorGroupDetailSerializer(group).data)


class AdminStatusView(APIView):
    """Live check results, uptime and recent incidents for the admin Status page."""

    permission_classes = [IsAuthenticated, IsAdministrator]

    def get(self, request) -> Response:
        checks = [
            {"check": name, "label": LABELS[name], "problem": problem}
            for name, problem in run_checks().items()
        ]
        incidents = [
            {"id": row.pk, "check": row.kind, "label": LABELS.get(row.kind, row.kind),
             "started_at": row.started_at, "ended_at": row.ended_at, "detail": row.detail}
            for row in Incident.objects.all()[:20]
        ]
        return Response({
            "checks": checks,
            "uptime": {"day": uptime_percent(1), "week": uptime_percent(7), "month": uptime_percent(30)},
            "last_heartbeat": cache.get(HEARTBEAT_KEY),
            "incidents": incidents,
        })
