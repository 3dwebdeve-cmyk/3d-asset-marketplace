"""Request shapes for the Sales admin API (docs/SALES_PIPELINE.md). The service checks the rules."""

from __future__ import annotations

from django.utils import timezone
from django.utils.dateparse import parse_datetime
from rest_framework import serializers

from products.pricing import MAX_MODELS_PER_ACTION


class AwareDateTimeField(serializers.Field):
    """An ISO time with its zone ("2026-12-20T00:00:00+05:30"). A time without one is refused,
    so a date picked in IST is never read in another zone."""

    default_error_messages = {
        "invalid": "Enter a date and time.",
        "naive": "Send the time with its time zone.",
    }

    def to_internal_value(self, data):
        value = parse_datetime(data) if isinstance(data, str) else None
        if value is None:
            self.fail("invalid")
        if timezone.is_naive(value):
            self.fail("naive")
        return value

    def to_representation(self, value):
        return value.isoformat()


def _ids() -> serializers.ListField:
    return serializers.ListField(
        child=serializers.UUIDField(), allow_empty=False, max_length=MAX_MODELS_PER_ACTION
    )


class SalePreviewSerializer(serializers.Serializer):
    product_ids = _ids()
    percent = serializers.IntegerField()


class SaleCreateSerializer(SalePreviewSerializer):
    name = serializers.CharField(max_length=200)
    starts_at = AwareDateTimeField()
    ends_at = AwareDateTimeField()
    preview_token = serializers.RegexField(r"^[0-9a-f]{64}$")
    confirm_percent = serializers.CharField(required=False, allow_blank=True, max_length=8)


class SaleUpdateSerializer(serializers.Serializer):
    name = serializers.CharField(required=False, max_length=200)
    percent = serializers.IntegerField(required=False)
    confirm_percent = serializers.CharField(required=False, allow_blank=True, max_length=8)
    starts_at = AwareDateTimeField(required=False)
    ends_at = AwareDateTimeField(required=False)


class SaleModelsSerializer(serializers.Serializer):
    product_ids = _ids()
