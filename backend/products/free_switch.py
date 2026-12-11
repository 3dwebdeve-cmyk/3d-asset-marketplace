"""Make a live paid model free, and make it paid again (docs/PRICING_PIPELINE.md, "Made free").

An administrator makes a published paid model free, at once or from a later time. From then on
``Product.is_free`` is True: the store shows it as free, the cart refuses it, and anyone can
download its zip from the product page without signing in (``ProductFreeDownloadView`` signs a
short private link: the zip stays in the private bucket). It stays free until an administrator
makes it paid again. Its prices stay stored throughout, so making it paid again restores them.

Making a model free takes it off its sale at once; making it paid again does not put it back.
Both actions write a price history row (sources ``made_free`` and ``made_paid``).
"""

from __future__ import annotations

from datetime import datetime, timedelta
from decimal import Decimal
from typing import Any
from uuid import UUID

from django.db import transaction
from django.utils import timezone

from products.errors import ProductError
from products.models import Product, ProductPriceChange
from products.pricing import MAX_MODELS_PER_ACTION, package_rows
from products.services import UPLOAD_KIND_FREE, ProductService

# A model can be made free from at most this far ahead.
MAX_SCHEDULE_AHEAD = timedelta(days=366)
# A start this close to now (or a little in the past, from a slow click) means now.
NOW_TOLERANCE = timedelta(minutes=5)
ZERO = Decimal("0.00")


def _check_ids(product_ids: list[UUID]) -> list[UUID]:
    ids = list(dict.fromkeys(product_ids))
    if not ids:
        raise ProductError("Select at least one model.", field="product_ids")
    if len(ids) > MAX_MODELS_PER_ACTION:
        raise ProductError(
            f"Select at most {MAX_MODELS_PER_ACTION} models at a time.", field="product_ids"
        )
    return ids


def _lock(ids: list[UUID]) -> list[Product]:
    products = list(
        Product.objects.select_for_update(of=("self",))
        .filter(pk__in=ids)
        .prefetch_related("files")
        .order_by("pk")
    )
    if len(products) != len(ids):
        raise ProductError("Some selected models no longer exist. Reload the page.", field="product_ids")
    return products


def clean_free_from(value: datetime | None, now: datetime) -> datetime:
    """When the models become free: now for no time (or a time within a few minutes of now),
    else a later time up to a year ahead."""
    if value is None or abs(value - now) <= NOW_TOLERANCE:
        return now
    if value < now:
        raise ProductError("Pick a time that has not passed, or make it free now.", field="free_from")
    if value > now + MAX_SCHEDULE_AHEAD:
        raise ProductError("Pick a time within a year.", field="free_from")
    return value


def _refusal(product: Product, now: datetime) -> str | None:
    if product.status != Product.Status.PUBLISHED:
        return "Only live models can be made free."
    if ProductService.upload_kind(product) == UPLOAD_KIND_FREE:
        return "This model is a free upload already."
    if product.is_made_free(now):
        return "This model is free already."
    if not any(row.price for row in package_rows(product)):
        return "This model has no price."
    return None


def _record(product: Product, *, source: str, old: Decimal | None, new: Decimal | None,
            actor, batch_id: str, takes_effect_at: datetime | None) -> None:
    ProductPriceChange.objects.create(
        product=product,
        changed_by=actor,
        source=source,
        batch_id=batch_id,
        currency=product.currency,
        old_price=old,
        new_price=new,
        takes_effect_at=takes_effect_at,
    )


def _summary(product: Product) -> dict[str, Any]:
    return {"id": str(product.pk), "name": product.name, "sku": product.sku}


@transaction.atomic
def make_free(product_ids: list[UUID], free_from: datetime | None, *, actor) -> dict[str, Any]:
    """Make live paid models free, now or from ``free_from``. All or nothing: one model that
    cannot be made free refuses the request, naming it. A model already scheduled gets the new
    time."""
    # Imported here: products.sales imports products.pricing, which this module also uses.
    from products.sales import take_off_sale

    now = timezone.now()
    start = clean_free_from(free_from, now)
    products = _lock(_check_ids(product_ids))
    for product in products:
        reason = _refusal(product, now)
        if reason is not None:
            raise ProductError(f"{product.name}: {reason}", field="product_ids")

    batch_id = f"free-{now:%Y%m%d%H%M%S}"
    left_sales: list[str] = []
    for product in products:
        sale = take_off_sale(product, actor=actor, now=now)
        if sale is not None:
            left_sales.append(product.name)
            product.refresh_from_db(fields=["price", "sale"])
        product.free_from = start
        product.save(update_fields=["free_from", "updated_at"])
        _record(
            product,
            source=ProductPriceChange.Source.MADE_FREE,
            old=product.price,
            new=ZERO,
            actor=actor,
            batch_id=batch_id,
            takes_effect_at=start if start > now else None,
        )
    return {
        "free_from": start.isoformat(),
        "models": [_summary(product) for product in products],
        "left_sale": left_sales,
    }


@transaction.atomic
def make_paid(product_ids: list[UUID], *, actor) -> dict[str, Any]:
    """Make models that were made free (or scheduled to be) paid again at their stored prices.
    All or nothing, like ``make_free``."""
    now = timezone.now()
    products = _lock(_check_ids(product_ids))
    for product in products:
        if product.free_from is None:
            raise ProductError(f"{product.name}: this model was not made free.", field="product_ids")

    batch_id = f"paid-{now:%Y%m%d%H%M%S}"
    for product in products:
        was_free = product.is_made_free(now)
        product.free_from = None
        product.save(update_fields=["free_from", "updated_at"])
        _record(
            product,
            source=ProductPriceChange.Source.MADE_PAID,
            # A model only scheduled to be free never stopped costing its price.
            old=ZERO if was_free else product.price,
            new=product.price,
            actor=actor,
            batch_id=batch_id,
            takes_effect_at=None,
        )
    return {"models": [_summary(product) for product in products]}
