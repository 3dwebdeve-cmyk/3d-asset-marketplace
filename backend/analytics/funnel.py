"""Cookie-free shopping funnel: product view -> add to cart -> checkout -> paid.

Each step adds one to a per-day counter. Nothing identifies the shopper. Counting never breaks
the action it measures: it runs in its own savepoint and only logs a failure.
"""

from __future__ import annotations

import logging
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from typing import Any

from django.db import IntegrityError, transaction
from django.db.models import F, Sum
from django.utils import timezone

from analytics.models import FunnelDailyCount

logger = logging.getLogger("analytics.funnel")

Event = FunnelDailyCount.Event
FUNNEL_STEPS: tuple[str, ...] = (
    Event.PRODUCT_VIEW,
    Event.ADD_TO_CART,
    Event.CHECKOUT_START,
    Event.PURCHASE,
)


def record_funnel_event(event: str) -> None:
    if event not in Event.values:
        raise ValueError(f"Unknown funnel event: {event}")
    day = timezone.localdate()
    try:
        with transaction.atomic():
            rows = FunnelDailyCount.objects.filter(day=day, event=event)
            if rows.update(count=F("count") + 1):
                return
            try:
                with transaction.atomic():
                    FunnelDailyCount.objects.create(day=day, event=event, count=1)
            except IntegrityError:
                # Another request created today's row first.
                rows.update(count=F("count") + 1)
    except Exception:
        logger.warning("funnel_count_failed event=%s", event, exc_info=True)


def _percent(part: int, whole: int) -> Decimal | None:
    if whole <= 0:
        return None
    return (Decimal(part) * 100 / Decimal(whole)).quantize(Decimal("0.1"), ROUND_HALF_UP)


def funnel_summary(*, start: date, end: date) -> list[dict[str, Any]]:
    """Each step's total for the date range, and the share that reached it from the step before."""
    totals = dict(
        FunnelDailyCount.objects.filter(day__gte=start, day__lte=end)
        .values("event")
        .annotate(total=Sum("count"))
        .values_list("event", "total")
    )
    steps: list[dict[str, Any]] = []
    previous: int | None = None
    for event in FUNNEL_STEPS:
        count = int(totals.get(event) or 0)
        steps.append(
            {
                "event": event,
                "label": Event(event).label,
                "count": count,
                "percent_of_previous": None if previous is None else _percent(count, previous),
            }
        )
        previous = count
    return steps
