"""Sale campaigns (docs/SALES_PIPELINE.md).

An administrator picks live paid models, a name, a whole percent off (1 to 90) and a start and
an end. Every priced package of each model gets

    sale price = round(price x (100 - percent) / 100)      (whole dollars, half up)

written on the package with the sale's start and end, so every price read
(``PricedMixin.active_discount_price``) switches the sale on and off at those times by itself.
A package whose sale price would not be below its price, or would be under 1 dollar, keeps its
normal price; a model where no package gets a discount cannot join.

A model is in at most one open sale (scheduled or running). Once a sale runs, its percent and
start are locked; its name, its end and its models can still change. End now stops a running
sale at once; Cancel removes a scheduled one. Every package change is in the price history
(source ``sale``, batch ``sale-<id>``).
"""

from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal
from typing import Any
from uuid import UUID

from django.db import transaction
from django.db.models import Count, Q, QuerySet
from django.utils import timezone

from products.errors import ProductError
from products.models import Product, ProductFile, ProductPriceChange, Sale, SaleItem
from products.packages import PACKAGE_LABELS, sync_summary_price
from products.price_history import PriceState, record_price_change
from products.pricing import (
    CURRENCY,
    MAX_MODELS_PER_ACTION,
    PricingConflict,
    package_rows,
)
from products.services import UPLOAD_KIND_FREE, ProductService

MAX_PERCENT = 90
# A sale above this percent needs the percent typed again (confirm_percent).
CONFIRM_ABOVE_PERCENT = 50
MAX_NAME_LENGTH = 80
MAX_DURATION = timedelta(days=366)
MINIMUM_SALE_PRICE = Decimal(1)
WHOLE_DOLLAR = Decimal(1)
CENT = Decimal("0.01")

_SALE_FIELDS = ["discount_price", "discount_starts_at", "discount_ends_at", "updated_at"]


class SaleConflict(PricingConflict):
    """The models or prices changed since the preview: preview again (HTTP 409)."""


def _text(value: Decimal | None) -> str | None:
    return None if value is None else str(value.quantize(CENT, rounding=ROUND_HALF_UP))


def sale_price(price: Decimal | None, percent: int) -> Decimal | None:
    """The package's sale price at ``percent`` off, or None when it gets no discount."""
    if price is None:
        return None
    value = (price * (Decimal(100) - Decimal(percent)) / Decimal(100)).quantize(
        WHOLE_DOLLAR, rounding=ROUND_HALF_UP
    )
    if value < MINIMUM_SALE_PRICE or value >= price:
        return None
    return value.quantize(CENT)


# ─── Checks ─────────────────────────────────────────────────────────────────


def clean_name(name: Any) -> str:
    text = " ".join(str(name or "").split())
    if len(text) < 2:
        raise ProductError("Enter the sale name.", field="name")
    if len(text) > MAX_NAME_LENGTH:
        raise ProductError(f"The name is at most {MAX_NAME_LENGTH} characters.", field="name")
    return text


def clean_percent(percent: Any, confirm_percent: Any = None) -> int:
    try:
        value = int(percent)
    except (TypeError, ValueError):
        raise ProductError("Enter the percent off as a whole number.", field="percent") from None
    if str(percent).strip() not in (str(value), f"{value}.0", f"{value}.00"):
        raise ProductError("Enter the percent off as a whole number.", field="percent")
    if not 1 <= value <= MAX_PERCENT:
        raise ProductError(f"The percent off is from 1 to {MAX_PERCENT}.", field="percent")
    if value > CONFIRM_ABOVE_PERCENT and str(confirm_percent).strip() != str(value):
        raise ProductError(
            f"Over {CONFIRM_ABOVE_PERCENT}% off: type the percent again to confirm.",
            field="confirm_percent",
        )
    return value


def clean_times(starts_at: datetime, ends_at: datetime, now: datetime) -> tuple[datetime, datetime]:
    """A start in the past means "now". The end is after the start and in the future."""
    for value, name in ((starts_at, "starts_at"), (ends_at, "ends_at")):
        if timezone.is_naive(value):
            raise ProductError("Send the time with its time zone.", field=name)
    starts_at = max(starts_at, now)
    if ends_at <= starts_at:
        raise ProductError("The end must be after the start.", field="ends_at")
    if ends_at - starts_at > MAX_DURATION:
        raise ProductError("A sale runs at most one year.", field="ends_at")
    return starts_at, ends_at


def open_item(product: Product, now: datetime) -> SaleItem | None:
    """The product's place in a scheduled or running sale, if any."""
    return (
        SaleItem.objects.select_related("sale")
        .filter(
            product=product,
            removed_at__isnull=True,
            sale__cancelled_at__isnull=True,
            sale__ended_early_at__isnull=True,
            sale__ends_at__gt=now,
        )
        .first()
    )


# ─── Preview ────────────────────────────────────────────────────────────────


@dataclass
class SalePackage:
    package: ProductFile
    sale_price: Decimal | None


@dataclass
class SaleRow:
    product: Product
    packages: list[SalePackage] = field(default_factory=list)
    error: str = ""

    def fingerprint(self) -> list[Any]:
        return [
            str(self.product.pk),
            self.product.status,
            [
                [item.package.package_kind, _text(item.package.price), _text(item.sale_price)]
                for item in self.packages
            ],
            self.error,
        ]

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": str(self.product.pk),
            "name": self.product.name,
            "sku": self.product.sku,
            "error": self.error,
            "packages": [
                {
                    "kind": item.package.package_kind,
                    "label": PACKAGE_LABELS[item.package.package_kind],
                    "price": _text(item.package.price),
                    "sale_price": _text(item.sale_price),
                }
                for item in self.packages
            ],
        }


def plan_row(
    product: Product,
    percent: int,
    now: datetime,
    *,
    sale: Sale | None = None,
    member: bool = False,
) -> SaleRow:
    """One model's sale prices at ``percent``, or why it cannot join (``sale``: the sale it
    would join, when that sale exists already). ``member``: it is in ``sale`` already and is
    priced again (a new percent or new times)."""
    row = SaleRow(product=product)
    if product.status != Product.Status.PUBLISHED:
        row.error = "Only live models can be put on sale."
        return row
    if product.currency != CURRENCY:
        row.error = f"Only {CURRENCY} prices are supported."
        return row
    if ProductService.upload_kind(product) == UPLOAD_KIND_FREE:
        row.error = "Free models cannot be put on sale."
        return row
    if product.free_from is not None:
        row.error = "This model was made free. Make it paid again first."
        return row
    current = None if member else open_item(product, now)
    if current is not None:
        if sale is not None and current.sale_id == sale.pk:
            row.error = "Already in this sale."
        else:
            row.error = f"Already in the sale “{current.sale.name}”."
        return row
    priced = [package for package in package_rows(product) if package.price is not None]
    if not priced:
        row.error = "This model has no prices."
        return row
    row.packages = [SalePackage(package, sale_price(package.price, percent)) for package in priced]
    if all(item.sale_price is None for item in row.packages):
        row.error = f"No price gets a discount at {percent}% after rounding to whole dollars."
    return row


@dataclass
class SalePreview:
    rows: list[SaleRow]
    percent: int

    @property
    def token(self) -> str:
        payload = {"percent": self.percent, "rows": [row.fingerprint() for row in self.rows]}
        return hashlib.sha256(
            json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
        ).hexdigest()

    def to_dict(self) -> dict[str, Any]:
        ok = [row for row in self.rows if not row.error]
        return {
            "rows": [row.to_dict() for row in self.rows],
            "summary": {
                "models": len(self.rows),
                "ok": len(ok),
                "errors": len(self.rows) - len(ok),
                "percent": self.percent,
                "currency": CURRENCY,
            },
            "preview_token": self.token,
        }


def _check_ids(product_ids: list[UUID]) -> list[UUID]:
    ids = sorted(dict.fromkeys(product_ids))
    if not ids:
        raise ProductError("Select at least one model.", field="product_ids")
    if len(ids) > MAX_MODELS_PER_ACTION:
        raise ProductError(
            f"Select at most {MAX_MODELS_PER_ACTION} models at a time.", field="product_ids"
        )
    return ids


def _load(ids: list[UUID], *, lock: bool = False) -> list[Product]:
    queryset = Product.objects.filter(pk__in=ids).prefetch_related("files").order_by("pk")
    if lock:
        queryset = queryset.select_for_update(of=("self",))
    products = list(queryset)
    if len(products) != len(ids):
        raise ProductError("Some selected models no longer exist. Reload the page.", field="product_ids")
    return products


def preview(product_ids: list[UUID], percent: int) -> SalePreview:
    """The sale prices the selection would get. Changes nothing."""
    now = timezone.now()
    products = _load(_check_ids(product_ids))
    return SalePreview([plan_row(product, percent, now) for product in products], percent)


# ─── Writing the sale prices ────────────────────────────────────────────────


def _batch(sale: Sale) -> str:
    return f"sale-{sale.pk}"


def _write(package: ProductFile, values: tuple, sale: Sale, actor) -> None:
    before = PriceState.of(package)
    package.discount_price, package.discount_starts_at, package.discount_ends_at = values
    package.save(update_fields=_SALE_FIELDS)
    record_price_change(
        package, before, source=ProductPriceChange.Source.SALE, actor=actor, batch_id=_batch(sale)
    )


def _apply(row: SaleRow, sale: Sale, actor) -> None:
    """Write the row's sale prices with the sale's times and point the model at the sale."""
    product = row.product
    for item in row.packages:
        values = (
            (item.sale_price, sale.starts_at, sale.effective_ends_at)
            if item.sale_price is not None
            else (None, None, None)
        )
        _write(item.package, values, sale, actor)
    if product.sale_id != sale.pk:
        product.sale = sale
        product.save(update_fields=["sale", "updated_at"])
    sync_summary_price(product)


def _clear(product: Product, sale: Sale, actor) -> None:
    """Take the sale prices off the model's packages."""
    for package in package_rows(product):
        if (package.discount_price, package.discount_starts_at, package.discount_ends_at) != (
            None,
            None,
            None,
        ):
            _write(package, (None, None, None), sale, actor)
    if product.sale_id == sale.pk:
        product.sale = None
        product.save(update_fields=["sale", "updated_at"])
    sync_summary_price(product)


def _skipped(rows: list[SaleRow]) -> list[dict[str, Any]]:
    return [
        {"id": str(row.product.pk), "name": row.product.name, "sku": row.product.sku, "reason": row.error}
        for row in rows
        if row.error
    ]


def _join(rows: list[SaleRow], sale: Sale, actor) -> list[str]:
    added = []
    for row in rows:
        if row.error:
            continue
        _apply(row, sale, actor)
        SaleItem.objects.update_or_create(
            sale=sale, product=row.product, defaults={"removed_at": None}
        )
        added.append(str(row.product.pk))
    return added


# ─── Actions ────────────────────────────────────────────────────────────────


@transaction.atomic
def create_sale(
    *,
    name: Any,
    percent: Any,
    starts_at: datetime,
    ends_at: datetime,
    product_ids: list[UUID],
    preview_token: str,
    confirm_percent: Any = None,
    actor,
) -> dict[str, Any]:
    """Create a sale and put the models that can join on it. The preview is repeated under the
    model locks and refused with 409 when it differs from what the admin saw."""
    now = timezone.now()
    clean = clean_name(name)
    value = clean_percent(percent, confirm_percent)
    starts_at, ends_at = clean_times(starts_at, ends_at, now)
    products = _load(_check_ids(product_ids), lock=True)
    plan = SalePreview([plan_row(product, value, now) for product in products], value)
    if plan.token != preview_token:
        raise SaleConflict(
            "Prices or sales changed since the preview. Preview again.", field="preview_token"
        )
    if all(row.error for row in plan.rows):
        raise ProductError("None of the selected models can join this sale.", field="product_ids")
    sale = Sale.objects.create(
        name=clean, percent=value, starts_at=starts_at, ends_at=ends_at, created_by=actor
    )
    added = _join(plan.rows, sale, actor)
    return {"sale": sale_summary(sale, now), "added": added, "skipped": _skipped(plan.rows)}


def _lock_open_sale(sale_id: UUID, now: datetime) -> Sale:
    sale = Sale.objects.select_for_update().filter(pk=sale_id).first()
    if sale is None:
        raise ProductError("This sale no longer exists.", field="sale")
    if not sale.is_open(now):
        raise ProductError("This sale has ended and cannot change.", field="sale")
    return sale


def _members(sale: Sale) -> list[Product]:
    ids = list(
        SaleItem.objects.filter(sale=sale, removed_at__isnull=True)
        .order_by("product_id")
        .values_list("product_id", flat=True)
    )
    return _load(ids, lock=True) if ids else []


@transaction.atomic
def update_sale(
    sale_id: UUID,
    *,
    name: Any = None,
    percent: Any = None,
    confirm_percent: Any = None,
    starts_at: datetime | None = None,
    ends_at: datetime | None = None,
    actor,
) -> dict[str, Any]:
    """Change a sale. Running: the name and the end. Scheduled: also the percent and the start.
    New times or a new percent are written on every model in the sale."""
    now = timezone.now()
    sale = _lock_open_sale(sale_id, now)
    running = sale.status(now) == Sale.Status.RUNNING
    fields: list[str] = []

    if name is not None:
        sale.name = clean_name(name)
        fields.append("name")

    new_percent = sale.percent
    if percent is not None and str(percent).strip() != str(sale.percent):
        if running:
            raise ProductError("The percent cannot change once the sale has started.", field="percent")
        new_percent = clean_percent(percent, confirm_percent)

    new_start, new_end = sale.starts_at, sale.ends_at
    if starts_at is not None and starts_at != sale.starts_at:
        if running:
            raise ProductError("The start cannot change once the sale has started.", field="starts_at")
        new_start = starts_at
    if ends_at is not None:
        new_end = ends_at
    if (new_start, new_end) != (sale.starts_at, sale.ends_at):
        if running:
            # The start is in the past: only the end is checked.
            if timezone.is_naive(new_end):
                raise ProductError("Send the time with its time zone.", field="ends_at")
            if new_end <= now:
                raise ProductError("The end must be in the future. Use End now to stop the sale.", field="ends_at")
            if new_end - sale.starts_at > MAX_DURATION:
                raise ProductError("A sale runs at most one year.", field="ends_at")
        else:
            new_start, new_end = clean_times(new_start, new_end, now)

    reprice = new_percent != sale.percent or (new_start, new_end) != (sale.starts_at, sale.ends_at)
    sale.percent, sale.starts_at, sale.ends_at = new_percent, new_start, new_end
    fields += ["percent", "starts_at", "ends_at"] if reprice else []
    if fields:
        sale.save(update_fields=[*fields, "updated_at"])
    if reprice:
        lost = []
        for product in _members(sale):
            row = plan_row(product, sale.percent, now, sale=sale, member=True)
            if row.error:
                lost.append(product.name)
                continue
            _apply(row, sale, actor)
        if lost:
            raise ProductError(
                f"At {sale.percent}% these models would get no discount: {', '.join(lost)}. "
                "Remove them first or choose another percent.",
                field="percent",
            )
    return sale_summary(sale, now)


@transaction.atomic
def add_models(sale_id: UUID, product_ids: list[UUID], *, actor) -> dict[str, Any]:
    """Put more models on an open sale. Models that cannot join are returned with the reason."""
    now = timezone.now()
    sale = _lock_open_sale(sale_id, now)
    products = _load(_check_ids(product_ids), lock=True)
    rows = [plan_row(product, sale.percent, now, sale=sale) for product in products]
    added = _join(rows, sale, actor)
    return {"sale": sale_summary(sale, now), "added": added, "skipped": _skipped(rows)}


@transaction.atomic
def remove_models(sale_id: UUID, product_ids: list[UUID], *, actor) -> dict[str, Any]:
    """Take models off an open sale: back to their normal prices at once."""
    now = timezone.now()
    sale = _lock_open_sale(sale_id, now)
    ids = _check_ids(product_ids)
    items = {
        item.product_id: item
        for item in SaleItem.objects.filter(sale=sale, product_id__in=ids, removed_at__isnull=True)
    }
    if not items:
        raise ProductError("None of these models are in this sale.", field="product_ids")
    for product in _load(sorted(items), lock=True):
        _clear(product, sale, actor)
        item = items[product.pk]
        item.removed_at = now
        item.save(update_fields=["removed_at"])
    return {"sale": sale_summary(sale, now), "removed": [str(pk) for pk in sorted(items)]}


def take_off_sale(product: Product, *, actor, now: datetime) -> Sale | None:
    """Take one model off its open sale, if it is in one (back to its normal prices at once).
    Call inside a transaction with the model locked. Returns the sale it left."""
    item = open_item(product, now)
    if item is None:
        return None
    _clear(product, item.sale, actor)
    item.removed_at = now
    item.save(update_fields=["removed_at"])
    return item.sale


def _close(sale_id: UUID, *, status: str, actor) -> dict[str, Any]:
    now = timezone.now()
    sale = _lock_open_sale(sale_id, now)
    if sale.status(now) != status:
        message = (
            "Only a running sale can be ended. Cancel a scheduled sale instead."
            if status == Sale.Status.RUNNING
            else "Only a scheduled sale can be cancelled. End a running sale instead."
        )
        raise ProductError(message, field="sale")
    for product in _members(sale):
        _clear(product, sale, actor)
    if status == Sale.Status.RUNNING:
        sale.ended_early_at = now
        sale.save(update_fields=["ended_early_at", "updated_at"])
    else:
        sale.cancelled_at = now
        sale.save(update_fields=["cancelled_at", "updated_at"])
    return sale_summary(sale, now)


@transaction.atomic
def end_sale(sale_id: UUID, *, actor) -> dict[str, Any]:
    """Stop a running sale now. Its models stay listed in it as history."""
    return _close(sale_id, status=Sale.Status.RUNNING, actor=actor)


@transaction.atomic
def cancel_sale(sale_id: UUID, *, actor) -> dict[str, Any]:
    """Drop a scheduled sale before it starts."""
    return _close(sale_id, status=Sale.Status.SCHEDULED, actor=actor)


# ─── Live price edit during a sale ──────────────────────────────────────────


def live_sale_values(product: Product, new_price: Decimal, now: datetime) -> tuple:
    """The sale fields a package gets when its price is typed by hand: the same percent of the
    new price while the model's sale is open, else no sale."""
    sale = product.sale
    if sale is None or not sale.is_open(now):
        return (None, None, None)
    value = sale_price(new_price, sale.percent)
    if value is None:
        return (None, None, None)
    return (value, sale.starts_at, sale.effective_ends_at)


# ─── Reading ────────────────────────────────────────────────────────────────


def list_sales() -> QuerySet[Sale]:
    return Sale.objects.annotate(
        model_count=Count("items", filter=Q(items__removed_at__isnull=True))
    ).order_by("-starts_at", "-created_at")


def sale_summary(sale: Sale, now: datetime | None = None) -> dict[str, Any]:
    now = now or timezone.now()
    count = getattr(sale, "model_count", None)
    if count is None:
        count = sale.items.filter(removed_at__isnull=True).count()
    return {
        "id": str(sale.pk),
        "name": sale.name,
        "percent": sale.percent,
        "starts_at": sale.starts_at.isoformat(),
        "ends_at": sale.ends_at.isoformat(),
        "ended_early_at": sale.ended_early_at.isoformat() if sale.ended_early_at else None,
        "cancelled_at": sale.cancelled_at.isoformat() if sale.cancelled_at else None,
        "status": sale.status(now),
        "models": count,
        "created_at": sale.created_at.isoformat(),
    }


def sale_detail(sale_id: UUID) -> dict[str, Any]:
    now = timezone.now()
    sale = Sale.objects.filter(pk=sale_id).first()
    if sale is None:
        raise ProductError("This sale no longer exists.", field="sale")
    items = (
        SaleItem.objects.filter(sale=sale, removed_at__isnull=True)
        .select_related("product", "product__category")
        .prefetch_related("product__files")
        .order_by("product__name")
    )
    models = []
    for item in items:
        product = item.product
        models.append(
            {
                "id": str(product.pk),
                "name": product.name,
                "sku": product.sku,
                "category": product.category.name if product.category_id else "",
                "packages": [
                    {
                        "kind": package.package_kind,
                        "label": PACKAGE_LABELS[package.package_kind],
                        "price": _text(package.price),
                        # The stored sale price (it may not have started yet).
                        "sale_price": _text(package.discount_price)
                        if product.sale_id == sale.pk
                        else None,
                    }
                    for package in package_rows(product)
                ],
                "added_at": item.added_at.isoformat(),
            }
        )
    return {**sale_summary(sale, now), "items": models}
