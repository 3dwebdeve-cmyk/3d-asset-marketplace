"""Pricing page service (docs/PRICING_PIPELINE.md).

The admin works in one of two sections. Variations: a model with variations is priced with one
rate and one percent per single package (Whole File is not priced there: All variations sells it
at a discount of its packages). Single zip: a model whose only zip is the Whole File zip is priced
with one box, the multiplier, and no percents. Every price is calculated by the server:

    base price    = hours spent x rate (the multiplier, for a single zip)
    package price = round(base price x percent / 100)     (whole dollars, half up; 100% for a
                                                           single zip, so its price is the base)

A model gets a price only for the packages it has. ``calculate`` shows the result and changes
nothing. ``publish`` recalculates, saves each model's package prices and puts the model on the
store, one model at a time: a model that fails stays waiting and its reason is returned.
``edit_live_prices`` sets prices typed by hand (whole dollars) on one live model's packages.
"""

from __future__ import annotations

import hashlib
import json
import uuid
from dataclasses import dataclass, field
from datetime import datetime
from datetime import timezone as dt_timezone
from decimal import ROUND_HALF_UP, ROUND_UP, Decimal
from typing import Any
from uuid import UUID

from django.db import transaction
from django.db.models import Exists, OuterRef, Q, QuerySet
from django.utils import timezone

from config.currency import MINIMUM_CHECKOUT_AMOUNTS
from products.errors import ProductError
from products.models import Product, ProductFile, ProductPriceChange
from products.packages import (
    BUNDLE_DISCOUNT_PERCENT,
    MAX_BUNDLE_DISCOUNT_PERCENT,
    PACKAGE_KINDS,
    PACKAGE_LABELS,
    PACKAGE_ORDER,
    SINGLE_KINDS,
    PackageKind,
    is_single_zip,
    sold_package_rows,
    sync_summary_price,
)
from products.price_history import PriceState, record_price_change
from products.services import UPLOAD_KIND_FREE, ProductService

TAB_WAITING = "waiting"
TAB_LIVE = "live"
TABS = frozenset({TAB_WAITING, TAB_LIVE})

# The list filter (?kind=): models with variations, or single-zip models (Whole File only).
KIND_VARIATIONS = "variations"
KIND_SINGLE_ZIP = "single_zip"
KINDS = frozenset({KIND_VARIATIONS, KIND_SINGLE_ZIP})
SINGLE_ZIP_PERCENT = Decimal("100")

MAX_MODELS_PER_ACTION = 200
CURRENCY = "USD"
MINIMUM_PRICE = MINIMUM_CHECKOUT_AMOUNTS[CURRENCY]
CENT = Decimal("0.01")
WHOLE_DOLLAR = Decimal("1")
MAX_RATE = Decimal("100000")
MAX_PERCENT = Decimal("200")
MAX_HOURS = Decimal("99999.99")
# The highest price typed by hand on a live model.
MAX_LIVE_PRICE = Decimal("100000")

LIST_ORDERINGS = frozenset(
    {
        "name",
        "-name",
        "price",
        "-price",
        "polygon_count",
        "-polygon_count",
        "hours_spent",
        "-hours_spent",
        "created_at",
        "-created_at",
    }
)


class PricingConflict(ProductError):
    """The prices changed since the calculation; the page must calculate again (HTTP 409)."""


# ─── Listing ────────────────────────────────────────────────────────────────


def list_models(
    *,
    tab: str,
    category_id: UUID | None = None,
    subcategory_id: UUID | None = None,
    search: str | None = None,
    import_batch_id: str | None = None,
    ordering: str | None = None,
    kind: str | None = None,
) -> QuerySet[Product]:
    """Models on the Pricing page. Waiting: paid models that passed QA. Live: paid models on
    the store (free models never have a price). ``kind`` keeps one section: single-zip models
    (their only zip is Whole File) or the models with variations."""
    queryset = (
        Product.objects.select_related("category", "sale")
        .prefetch_related("files")
        .annotate(free_upload=ProductService.free_upload_exists())
    )
    if tab == TAB_WAITING:
        queryset = queryset.filter(status=Product.Status.AWAITING_PRICE)
    elif tab == TAB_LIVE:
        queryset = queryset.filter(status=Product.Status.PUBLISHED)
    else:
        raise ProductError("Tab must be 'waiting' or 'live'.", field="tab")
    queryset = queryset.filter(free_upload=False)

    if kind is not None:
        if kind not in KINDS:
            raise ProductError("Kind must be variations or single_zip.", field="kind")
        packages = ProductFile.objects.filter(product=OuterRef("pk"), is_preview=False)
        queryset = queryset.annotate(
            has_whole_zip=Exists(packages.filter(package_kind=PackageKind.WHOLE)),
            has_variations=Exists(packages.filter(package_kind__in=SINGLE_KINDS)),
        )
        single_zip = Q(has_whole_zip=True, has_variations=False)
        queryset = queryset.filter(single_zip) if kind == KIND_SINGLE_ZIP else queryset.exclude(single_zip)

    if category_id is not None:
        # A main category includes its subcategories.
        queryset = queryset.filter(Q(category_id=category_id) | Q(category__parent_id=category_id))
    if subcategory_id is not None:
        queryset = queryset.filter(category_id=subcategory_id)
    query = (search or "").strip()
    if query:
        queryset = queryset.filter(Q(name__icontains=query) | Q(sku__icontains=query.upper()))
    if import_batch_id and import_batch_id.strip():
        queryset = queryset.filter(import_batch_id=import_batch_id.strip())
    order = ordering if ordering in LIST_ORDERINGS else "name"
    return queryset.order_by(order, "pk")


def list_batches(tab: str) -> list[str]:
    """Upload batch IDs of the models in a tab, newest first (for the batch filter)."""
    queryset = list_models(tab=tab).exclude(import_batch_id="")
    batches: list[str] = []
    for batch in queryset.order_by("-created_at").values_list("import_batch_id", flat=True):
        if batch not in batches:
            batches.append(batch)
        if len(batches) == 50:
            break
    return batches


def _text(value: Decimal | None) -> str | None:
    """Money as a string with two decimals, like the rest of the API ("12.00")."""
    return None if value is None else str(value.quantize(CENT, rounding=ROUND_HALF_UP))


def _time_text(value: datetime | None) -> str | None:
    return None if value is None else value.astimezone(dt_timezone.utc).isoformat()


def package_rows(product: Product) -> list[ProductFile]:
    """A model's priced packages in PACKAGE_ORDER: its variations, plus Whole File when it has at
    most one variation (for a single-zip model, that zip alone). Reads ``product.files.all()``
    (prefetched)."""
    return sold_package_rows(product.files.all())


def package_summaries(product: Product, now: datetime) -> list[dict[str, Any]]:
    """Every package of a model with its price and sale (what a buyer pays now)."""
    summaries = []
    for row in package_rows(product):
        price = row.price
        sale = row.active_discount_price(now)
        effective = sale if sale is not None else price
        summaries.append(
            {
                "kind": row.package_kind,
                "label": PACKAGE_LABELS[row.package_kind],
                "price": _text(price),
                "sale_price": _text(sale),
                "sale_ends_at": _time_text(row.discount_ends_at if sale is not None else None),
                "buyer_pays": _text(effective),
            }
        )
    return summaries


# ─── The rate and the percents ──────────────────────────────────────────────


@dataclass(frozen=True)
class PricingInput:
    """The rate per hour and the percents of the base price, plus the All variations discount
    saved on each model. One input prices any mix of models, each by its own rule:

    - a single-zip model (Whole File is its only zip): the base price (100%), no percents;
    - a model with variations: each variation is the base x its percent (the five variation
      percents come together, or not at all);
    - Whole File beside one variation: the base x the Whole File percent.

    A model whose percent was not sent cannot be priced: its row says which percent is missing.
    """

    rate: Decimal
    percents: dict[str, Decimal]
    bundle_discount: Decimal = BUNDLE_DISCOUNT_PERCENT

    @classmethod
    def clean(cls, rate: Any, percents: Any, bundle_discount: Any = None) -> PricingInput:
        try:
            clean_rate = Decimal(str(rate)).quantize(CENT, rounding=ROUND_HALF_UP)
        except ArithmeticError:
            raise ProductError("Enter the rate per hour.", field="rate") from None
        if not clean_rate.is_finite() or not Decimal("0") < clean_rate <= MAX_RATE:
            raise ProductError(
                f"The rate must be above 0 and at most {MAX_RATE:.0f}.", field="rate"
            )
        percents = percents or {}
        if not isinstance(percents, dict) or not set(percents) <= set(PACKAGE_KINDS):
            raise ProductError("Unknown package in the percents.", field="percents")
        variation_kinds = set(percents) & set(SINGLE_KINDS)
        if variation_kinds and variation_kinds != set(SINGLE_KINDS):
            raise ProductError("Enter a percent for every variation.", field="percents")
        clean_percents: dict[str, Decimal] = {}
        for package_kind in PACKAGE_ORDER:
            if package_kind not in percents:
                continue
            try:
                value = Decimal(str(percents[package_kind])).quantize(CENT, rounding=ROUND_HALF_UP)
            except ArithmeticError:
                raise ProductError(
                    f"Enter the {PACKAGE_LABELS[package_kind]} percent.", field="percents"
                ) from None
            if not value.is_finite() or not Decimal("0") < value <= MAX_PERCENT:
                raise ProductError(
                    f"A percent must be above 0 and at most {MAX_PERCENT:.0f}.", field="percents"
                )
            clean_percents[package_kind] = value
        return cls(clean_rate, clean_percents, cls._clean_bundle_discount(bundle_discount))

    @staticmethod
    def _clean_bundle_discount(value: Any) -> Decimal:
        """The All variations discount; left out, a model gets the default (25%)."""
        if value is None:
            return BUNDLE_DISCOUNT_PERCENT
        message = (
            f"The All variations discount must be from 0 to {MAX_BUNDLE_DISCOUNT_PERCENT:.0f} percent."
        )
        try:
            clean = Decimal(str(value)).quantize(CENT, rounding=ROUND_HALF_UP)
        except ArithmeticError:
            raise ProductError(message, field="bundle_discount_percent") from None
        # NaN passes quantize, and comparing it raises, so refuse it before the range check.
        if not clean.is_finite() or not Decimal("0") <= clean <= MAX_BUNDLE_DISCOUNT_PERCENT:
            raise ProductError(message, field="bundle_discount_percent")
        return clean

    def canonical(self) -> dict[str, Any]:
        return {
            "rate": _text(self.rate),
            "percents": {kind: _text(value) for kind, value in self.percents.items()},
            "bundle_discount": _text(self.bundle_discount),
        }


# ─── Calculation ────────────────────────────────────────────────────────────


@dataclass
class PricedPackage:
    package: ProductFile
    old_price: Decimal | None
    new_price: Decimal | None


@dataclass
class PricingRow:
    product: Product
    packages: list[PricedPackage] = field(default_factory=list)
    error: str = ""

    def fingerprint(self) -> list[Any]:
        return [
            str(self.product.pk),
            self.product.status,
            _text(self.product.hours_spent),
            [[str(item.package.pk), _text(item.old_price), _text(item.new_price)] for item in self.packages],
            self.error,
        ]

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": str(self.product.pk),
            "name": self.product.name,
            "sku": self.product.sku,
            "hours_spent": _text(self.product.hours_spent),
            "error": self.error,
            "packages": [
                {
                    "kind": item.package.package_kind,
                    "label": PACKAGE_LABELS[item.package.package_kind],
                    "old_price": _text(item.old_price),
                    "price": _text(item.new_price),
                }
                for item in self.packages
            ],
        }


def calculate_row(product: Product, pricing_input: PricingInput) -> PricingRow:
    """One model's package prices, or the reason it cannot be priced."""
    row = PricingRow(product=product)
    if product.status != Product.Status.AWAITING_PRICE:
        row.error = "Only models waiting for a price can be priced here."
        return row
    if product.currency != CURRENCY:
        row.error = f"Only {CURRENCY} prices are supported."
        return row
    if ProductService.upload_kind(product) == UPLOAD_KIND_FREE:
        row.error = "Free models have no price."
        return row
    hours = product.hours_spent
    if hours is None or hours <= 0:
        row.error = "Enter the hours spent first."
        return row
    single_zip = is_single_zip(product.files.all())
    packages = package_rows(product)
    if not packages:
        row.error = "This model has no packages."
        return row
    if not single_zip:
        # The percent each package needs: a model priced without it gets no price at all.
        for package in packages:
            if package.package_kind not in pricing_input.percents:
                row.error = f"Enter the {PACKAGE_LABELS[package.package_kind]} percent."
                return row
    base = hours * pricing_input.rate
    for package in packages:
        # A single zip sells its one zip at the base price; any other package is the base x
        # its percent (Whole File too, when it is sold beside one variation).
        percent = SINGLE_ZIP_PERCENT if single_zip else pricing_input.percents[package.package_kind]
        price = (base * percent / Decimal("100")).quantize(WHOLE_DOLLAR, rounding=ROUND_HALF_UP)
        if price < MINIMUM_PRICE:
            row.error = (
                f"{PACKAGE_LABELS[package.package_kind]} would cost {price:.2f}; "
                f"the lowest allowed is {MINIMUM_PRICE}."
            )
            row.packages = []
            return row
        row.packages.append(PricedPackage(package, package.price, price))
    return row


@dataclass
class PricingPlan:
    rows: list[PricingRow]
    pricing_input: PricingInput

    @property
    def token(self) -> str:
        payload = {
            "input": self.pricing_input.canonical(),
            "rows": [row.fingerprint() for row in self.rows],
        }
        return hashlib.sha256(
            json.dumps(payload, sort_keys=True, separators=(",", ":")).encode("utf-8")
        ).hexdigest()

    def to_dict(self) -> dict[str, Any]:
        ok = [row for row in self.rows if not row.error]
        return {
            "rows": [row.to_dict() for row in self.rows],
            "summary": {
                "models": len(self.rows),
                "priced": len(ok),
                "errors": len(self.rows) - len(ok),
                "currency": CURRENCY,
            },
            "preview_token": self.token,
        }


def _check_ids(product_ids: list[UUID]) -> list[UUID]:
    ids = list(dict.fromkeys(product_ids))
    if not ids:
        raise ProductError("Select at least one model.", field="product_ids")
    if len(ids) > MAX_MODELS_PER_ACTION:
        raise ProductError(
            f"Select at most {MAX_MODELS_PER_ACTION} models at a time.", field="product_ids"
        )
    return ids


def _load(ids: list[UUID]) -> list[Product]:
    products = list(Product.objects.filter(pk__in=ids).prefetch_related("files").order_by("pk"))
    if len(products) != len(ids):
        raise ProductError("Some selected models no longer exist. Reload the page.", field="product_ids")
    return products


def calculate(product_ids: list[UUID], pricing_input: PricingInput) -> PricingPlan:
    """The prices the selection would get. Changes nothing."""
    products = _load(_check_ids(product_ids))
    return PricingPlan([calculate_row(product, pricing_input) for product in products], pricing_input)


# ─── Hours ──────────────────────────────────────────────────────────────────


@transaction.atomic
def save_hours(items: list[dict[str, Any]]) -> int:
    """Set (or clear, with None) each model's hours spent. Returns how many models changed."""
    ids = _check_ids([item["id"] for item in items])
    products = {
        product.pk: product
        for product in Product.objects.filter(pk__in=ids).order_by("pk").select_for_update()
    }
    if len(products) != len(ids):
        raise ProductError("Some selected models no longer exist. Reload the page.", field="product_ids")
    changed = 0
    for item in items:
        product = products[item["id"]]
        hours = item["hours_spent"]
        if hours is not None and not Decimal("0") < hours <= MAX_HOURS:
            raise ProductError("Hours must be above 0.", field="hours_spent")
        if product.hours_spent != hours:
            product.hours_spent = hours
            product.save(update_fields=["hours_spent", "updated_at"])
            changed += 1
    return changed


# ─── Live price edit ────────────────────────────────────────────────────────


def _expected_price(value: Any) -> Decimal | None:
    if value is None:
        return None
    try:
        return Decimal(str(value)).quantize(CENT, rounding=ROUND_HALF_UP)
    except ArithmeticError:
        raise ProductError("The price you saw is not a number.", field="expected") from None


@transaction.atomic
def edit_live_prices(
    product_id: UUID,
    prices: dict[str, Any],
    expected: dict[str, Any],
    *,
    actor,
) -> dict[str, Any]:
    """Set prices typed by hand on one live model's packages. The model stays published.

    ``prices`` maps a package kind to its new price in whole dollars; ``expected`` maps the same
    kinds to the price the admin saw (``"9.00"``, or None for no price). If a stored price no
    longer matches, nothing is saved and ``PricingConflict`` asks for a reload. While the model
    is in an open sale, a changed package gets the sale's percent off its new price (no sale
    when that rounds to no discount); otherwise it loses any stored sale, as on publish. Unchanged packages are skipped; a request
    that changes nothing is refused.
    """
    product = (
        Product.objects.select_for_update(of=("self",))
        .prefetch_related("files")
        .filter(pk=product_id)
        .first()
    )
    if product is None:
        raise ProductError("This model no longer exists. Reload the page.", field="product_id")
    if product.status != Product.Status.PUBLISHED:
        raise ProductError("Only live models can be edited here.", field="product_id")
    if product.currency != CURRENCY:
        raise ProductError(f"Only {CURRENCY} prices are supported.", field="product_id")
    if ProductService.upload_kind(product) == UPLOAD_KIND_FREE:
        raise ProductError("Free models have no price.", field="product_id")
    if not prices:
        raise ProductError("Enter at least one price.", field="prices")
    if set(prices) != set(expected):
        raise ProductError("Send the price you saw for every package you change.", field="expected")

    packages = {row.package_kind: row for row in package_rows(product)}
    new_prices: dict[str, Decimal] = {}
    for kind, value in prices.items():
        package = packages.get(kind)
        if package is None:
            raise ProductError("This model has no such package.", field="prices")
        label = PACKAGE_LABELS[kind]
        try:
            price = Decimal(str(value))
        except ArithmeticError:
            raise ProductError(f"Enter a price for {label}.", field="prices") from None
        if not price.is_finite() or price != price.to_integral_value():
            raise ProductError(f"{label}: prices are whole dollars.", field="prices")
        if not MINIMUM_PRICE <= price <= MAX_LIVE_PRICE:
            raise ProductError(
                f"{label}: the price must be from {MINIMUM_PRICE.to_integral_value(ROUND_UP)} "
                f"to {MAX_LIVE_PRICE:.0f} dollars.",
                field="prices",
            )
        if package.price != _expected_price(expected[kind]):
            raise PricingConflict(
                "Prices changed since the page loaded. Reload and try again.", field="expected"
            )
        new_prices[kind] = price.quantize(CENT)

    # Imported here: products.sales imports this module.
    from products.sales import live_sale_values

    now = timezone.now()
    batch_id = f"live-{uuid.uuid4().hex[:16]}"
    changed = []
    for kind, price in new_prices.items():
        package = packages[kind]
        if package.price == price:
            continue
        before = PriceState.of(package)
        package.price = price
        # In an open sale the new price gets the sale's percent off; otherwise no sale.
        package.discount_price, package.discount_starts_at, package.discount_ends_at = (
            live_sale_values(product, price, now)
        )
        package.save(
            update_fields=[
                "price",
                "discount_price",
                "discount_starts_at",
                "discount_ends_at",
                "updated_at",
            ]
        )
        record_price_change(
            package,
            before,
            source=ProductPriceChange.Source.LIVE_EDIT,
            actor=actor,
            batch_id=batch_id,
        )
        changed.append(
            {
                "kind": kind,
                "label": PACKAGE_LABELS[kind],
                "old_price": _text(before.price),
                "price": _text(price),
                "sale_price": _text(package.discount_price),
            }
        )
    if not changed:
        raise ProductError("No price changed.", field="prices")
    sync_summary_price(product)
    return {"id": str(product.pk), "batch_id": batch_id, "changed": changed}


# ─── Publish ────────────────────────────────────────────────────────────────


class _NotPublished(Exception):
    """Raised inside a model's transaction to undo its price writes."""


def publish(
    product_ids: list[UUID],
    pricing_input: PricingInput,
    *,
    preview_token: str,
    confirm_count: int | None,
    actor,
) -> dict[str, Any]:
    """Save the calculated package prices and put the models on the store.

    The calculation is repeated and refused with a conflict if it differs from what the admin
    saw (``preview_token``). Each model is then saved and published on its own: one that fails
    keeps its old prices, stays waiting, and its reason is returned.
    """
    ids = _check_ids(product_ids)
    if confirm_count != len(ids):
        raise ProductError(
            f"Confirm the publish: send the number of selected models ({len(ids)}).",
            field="confirm_count",
        )
    if calculate(ids, pricing_input).token != preview_token:
        raise PricingConflict(
            "Prices or hours changed since the calculation. Calculate again before publishing.",
            field="preview_token",
        )
    batch_id = f"pricing-{uuid.uuid4().hex[:16]}"
    results = [
        _publish_one(product_id, pricing_input, batch_id=batch_id, actor=actor)
        for product_id in sorted(ids)
    ]
    published = [row for row in results if row["published"]]
    return {
        "batch_id": batch_id,
        "models": len(ids),
        "published": len(published),
        "failed": len(ids) - len(published),
        "results": results,
    }


def _publish_one(
    product_id: UUID, pricing_input: PricingInput, *, batch_id: str, actor
) -> dict[str, Any]:
    reason = ""
    product: Product | None = None
    try:
        with transaction.atomic():
            product = (
                Product.objects.select_for_update(of=("self",))
                .prefetch_related("files")
                .filter(pk=product_id)
                .first()
            )
            if product is None:
                return _result(product_id, None, "This model no longer exists.")
            row = calculate_row(product, pricing_input)
            if row.error:
                raise _NotPublished(row.error)
            for item in row.packages:
                package = item.package
                before = PriceState.of(package)
                package.price = item.new_price
                # A fresh price replaces any sale: a sale price could be above the new price.
                package.discount_price = None
                package.discount_starts_at = None
                package.discount_ends_at = None
                package.save(
                    update_fields=[
                        "price",
                        "discount_price",
                        "discount_starts_at",
                        "discount_ends_at",
                        "updated_at",
                    ]
                )
                record_price_change(
                    package,
                    before,
                    source=ProductPriceChange.Source.PRICING_PAGE,
                    actor=actor,
                    batch_id=batch_id,
                )
            sync_summary_price(product)
            publish_error = _publish_error(product)
            if publish_error:
                raise _NotPublished(publish_error)
            product.status = Product.Status.PUBLISHED
            product.pending_update = False
            update_fields = ["status", "pending_update", "updated_at"]
            # A single zip has no All variations line, so it keeps its discount as it is.
            if not is_single_zip(product.files.all()):
                product.bundle_discount_percent = pricing_input.bundle_discount
                update_fields.append("bundle_discount_percent")
            product.save(update_fields=update_fields)
    except _NotPublished as exc:
        reason = str(exc)
    return _result(product_id, product, reason)


def _publish_error(product: Product) -> str:
    # Every package's price and running sale are checked by _validate_publish_ready.
    try:
        ProductService._validate_publish_ready(product, require_sku=True)
    except ProductError as exc:
        details = [f"{key}: {' '.join(values)}" for key, values in (exc.errors or {}).items()]
        return "; ".join(details) or exc.message
    return ""


def _result(product_id: UUID, product: Product | None, reason: str) -> dict[str, Any]:
    return {
        "id": str(product_id),
        "name": product.name if product else "",
        "sku": product.sku if product else None,
        "published": not reason,
        "reason": reason,
    }
