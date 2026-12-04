from __future__ import annotations

from collections.abc import Iterable
from datetime import datetime, timedelta
from uuid import UUID

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db.models import Q, QuerySet
from django.utils import timezone

from orders.models import Order, OrderItem
from products.packages import BUNDLE_KIND, PACKAGE_KINDS, PackageKind

User = get_user_model()

# What a Whole File line gives, and a line bought before packages existed: every package, plus
# "" for the files added before packages, which have no kind (D7). No buyer loses a file.
EVERY_PACKAGE: frozenset[str] = PACKAGE_KINDS | {""}


def paid_order_lines() -> QuerySet[OrderItem]:
    """Order lines that entitle their buyer: a paid order whose payment is not disputed."""
    return OrderItem.objects.filter(
        order__order_status=Order.OrderStatus.PAID,
        order__payment_status=Order.PaymentStatus.PAID,
    ).exclude(order__payment__status="disputed")


def downloads_per_purchase() -> int:
    """Download links one paid purchase line gives (``DOWNLOADS_PER_PURCHASE``)."""
    return max(1, int(getattr(settings, "DOWNLOADS_PER_PURCHASE", 5)))


def download_window_days() -> int:
    """Days a line's downloads last from its first download (``DOWNLOAD_WINDOW_DAYS``; 0 = no
    time limit)."""
    return max(0, int(getattr(settings, "DOWNLOAD_WINDOW_DAYS", 7)))


def download_window_ends_at(line: OrderItem) -> datetime | None:
    """When this line's downloads end: None before its first download or with no time limit."""
    days = download_window_days()
    if not days or line.download_window_started_at is None:
        return None
    return line.download_window_started_at + timedelta(days=days)


def download_window_expired(line: OrderItem, now: datetime | None = None) -> bool:
    ends_at = download_window_ends_at(line)
    return ends_at is not None and (now or timezone.now()) >= ends_at


def downloads_left(line: OrderItem) -> int:
    """Links this line still gives: 0 once its count is used or its download window ended."""
    if download_window_expired(line):
        return 0
    return max(0, downloads_per_purchase() - line.downloads_used)


def active_order_lines() -> QuerySet[OrderItem]:
    """Paid lines with downloads left, inside their download window. A used-up or expired line
    no longer counts as owned: no download, and the buyer may buy the item again. Reviews still
    use every paid line."""
    lines = paid_order_lines().filter(downloads_used__lt=downloads_per_purchase())
    days = download_window_days()
    if days:
        lines = lines.filter(
            Q(download_window_started_at__isnull=True)
            | Q(download_window_started_at__gt=timezone.now() - timedelta(days=days))
        )
    return lines


def kinds_of_line(kind: str) -> frozenset[str]:
    """The package kinds one product order line owns: its own, or every one for All variations,
    Whole File and a line from before packages (blank kind)."""
    return EVERY_PACKAGE if kind in ("", PackageKind.WHOLE, BUNDLE_KIND) else frozenset({kind})


def download_kinds_of_line(kind: str) -> frozenset[str]:
    """The files one product order line lets the buyer download. All variations gives only the
    Whole File zip; a line from before packages and an old Whole File line give every file."""
    if kind == BUNDLE_KIND:
        return frozenset({PackageKind.WHOLE})
    return kinds_of_line(kind)


def download_kinds_by_product(user: User, product_ids: Iterable[UUID]) -> dict[UUID, frozenset[str]]:
    """For each product, the file kinds the user may download now: the union over their paid
    lines with downloads left."""
    product_ids = set(product_ids)
    if not product_ids:
        return {}
    downloads: dict[UUID, frozenset[str]] = {}
    rows = active_order_lines().filter(
        order__user=user,
        product_type=OrderItem.ProductType.PRODUCT,
        product_id__in=product_ids,
    ).values_list("product_id", "package_kind")
    for product_id, kind in rows:
        downloads[product_id] = downloads.get(product_id, frozenset()) | download_kinds_of_line(kind)
    return downloads


def owned_package_kinds(user: User, product_ids: Iterable[UUID]) -> dict[UUID, frozenset[str]]:
    """For each product, the package kinds the user owns ("" = the files without a kind), in
    one query: lines with downloads left, so a used-up package can be bought again. A product
    the user owns nothing of is left out. Free models are not here: anyone downloads them from
    the product page."""
    product_ids = set(product_ids)
    if not product_ids:
        return {}
    owned: dict[UUID, frozenset[str]] = {}
    rows = active_order_lines().filter(
        order__user=user,
        product_type=OrderItem.ProductType.PRODUCT,
        product_id__in=product_ids,
    ).values_list("product_id", "package_kind")
    for product_id, kind in rows:
        owned[product_id] = owned.get(product_id, frozenset()) | kinds_of_line(kind)
    return owned


def user_owns_catalog_item(
    user: User,
    product_type: str,
    product_id: UUID,
) -> bool:
    """The user bought the plugin, or at least one package of the model (enough to review it),
    even if its downloads are used up. The cart and downloads check each package with
    ``owned_package_kinds`` / ``active_order_lines``."""
    return paid_order_lines().filter(
        order__user=user,
        product_type=product_type,
        product_id=product_id,
    ).exists()


def owned_line_keys(user: User, keys: Iterable[tuple[str, UUID, str]]) -> set[tuple[str, UUID, str]]:
    """Which of these cart lines, (product_type, product_id, package_kind), the user already
    owns with downloads left: a package by ``owned_package_kinds``, a plugin by an active
    line. Two queries."""
    keys = set(keys)
    product_ids = {pk for kind, pk, _ in keys if kind == OrderItem.ProductType.PRODUCT}
    plugin_ids = {pk for kind, pk, _ in keys if kind == OrderItem.ProductType.PLUGIN}
    packages = owned_package_kinds(user, product_ids)
    plugins = set(
        active_order_lines()
        .filter(order__user=user, product_type=OrderItem.ProductType.PLUGIN, product_id__in=plugin_ids)
        .values_list("product_id", flat=True)
    ) if plugin_ids else set()
    return {
        key
        for key in keys
        if (key[0] == OrderItem.ProductType.PRODUCT and key[2] in packages.get(key[1], ()))
        or (key[0] == OrderItem.ProductType.PLUGIN and key[1] in plugins)
    }


def bought_package_kinds(product_id: UUID) -> set[str]:
    """The package kinds of a product that someone bought. A blank kind (a line bought before
    packages existed) means every package; the caller decides what that covers."""
    return set(
        paid_order_lines()
        .filter(product_type=OrderItem.ProductType.PRODUCT, product_id=product_id)
        .values_list("package_kind", flat=True)
        .distinct()
    )


def order_allows_download(order: Order) -> bool:
    return (
        order.order_status == Order.OrderStatus.PAID
        and order.payment_status == Order.PaymentStatus.PAID
        and getattr(getattr(order, "payment", None), "status", None) != "disputed"
    )
