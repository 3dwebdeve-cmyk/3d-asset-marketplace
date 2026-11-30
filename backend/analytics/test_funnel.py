from datetime import date, timedelta
from decimal import Decimal
from unittest import mock

from django.core.cache import cache
from django.test import TestCase
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from analytics.funnel import Event, funnel_summary, record_funnel_event
from analytics.models import FunnelDailyCount


class RecordFunnelEventTests(TestCase):
    def test_counts_add_up_per_day_and_event(self) -> None:
        record_funnel_event(Event.PRODUCT_VIEW)
        record_funnel_event(Event.PRODUCT_VIEW)
        record_funnel_event(Event.PURCHASE)

        today = timezone.localdate()
        self.assertEqual(FunnelDailyCount.objects.get(day=today, event="product_view").count, 2)
        self.assertEqual(FunnelDailyCount.objects.get(day=today, event="purchase").count, 1)

    def test_unknown_event_is_a_programming_error(self) -> None:
        with self.assertRaises(ValueError):
            record_funnel_event("page_view")

    def test_a_counter_failure_never_raises(self) -> None:
        with mock.patch.object(
            FunnelDailyCount.objects, "filter", side_effect=RuntimeError("database down")
        ):
            record_funnel_event(Event.ADD_TO_CART)  # Must not raise.
        self.assertFalse(FunnelDailyCount.objects.exists())

    def test_nothing_about_the_visitor_is_stored(self) -> None:
        fields = {field.name for field in FunnelDailyCount._meta.get_fields()}
        self.assertEqual(fields, {"id", "day", "event", "count"})


class FunnelSummaryTests(TestCase):
    def test_steps_and_percentages_for_the_range(self) -> None:
        day = date(2026, 11, 10)
        for event, count in (
            ("product_view", 200), ("add_to_cart", 40), ("checkout_start", 10), ("purchase", 3),
        ):
            FunnelDailyCount.objects.create(day=day, event=event, count=count)
        # Outside the range: ignored.
        FunnelDailyCount.objects.create(day=day - timedelta(days=30), event="purchase", count=99)

        steps = funnel_summary(start=day, end=day)

        self.assertEqual([s["count"] for s in steps], [200, 40, 10, 3])
        self.assertEqual(
            [s["percent_of_previous"] for s in steps],
            [None, Decimal("20.0"), Decimal("25.0"), Decimal("30.0")],
        )

    def test_no_data_gives_zero_counts_and_no_percentages(self) -> None:
        steps = funnel_summary(start=date(2026, 1, 1), end=date(2026, 1, 31))
        self.assertEqual([s["count"] for s in steps], [0, 0, 0, 0])
        self.assertEqual([s["percent_of_previous"] for s in steps], [None] * 4)


class FunnelEventEndpointTests(APITestCase):
    def setUp(self) -> None:
        cache.clear()
        self.url = reverse("analytics_public:funnel-event")

    def test_product_view_is_counted_without_sign_in(self) -> None:
        response = self.client.post(self.url, {"event": "product_view"}, format="json")

        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)
        self.assertEqual(FunnelDailyCount.objects.get(event="product_view").count, 1)
        self.assertNotIn("Set-Cookie", response)

    def test_a_stale_token_does_not_block_counting(self) -> None:
        self.client.credentials(HTTP_AUTHORIZATION="Bearer not-a-real-token")
        response = self.client.post(self.url, {"event": "product_view"}, format="json")
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)

    def test_server_counted_steps_cannot_be_sent_from_outside(self) -> None:
        for event in ("add_to_cart", "checkout_start", "purchase", "anything"):
            response = self.client.post(self.url, {"event": event}, format="json")
            self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST, event)
        self.assertFalse(FunnelDailyCount.objects.exists())

    def test_one_client_is_rate_limited(self) -> None:
        codes = [
            self.client.post(self.url, {"event": "product_view"}, format="json").status_code
            for _ in range(61)
        ]
        self.assertEqual(codes[-1], status.HTTP_429_TOO_MANY_REQUESTS)
        self.assertEqual(FunnelDailyCount.objects.get(event="product_view").count, 60)
