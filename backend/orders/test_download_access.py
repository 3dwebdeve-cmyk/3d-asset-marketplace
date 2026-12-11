"""Download hours: a paid line downloads as often as needed for DOWNLOAD_ACCESS_HOURS, counted
from its payment; afterwards the buyer pays again. Free items never go through an order."""

import importlib
from datetime import datetime, timedelta
from datetime import timezone as dt_timezone
from decimal import Decimal
from unittest.mock import patch

from django.apps import apps
from django.core import mail
from django.test import override_settings
from django.urls import reverse
from django.utils import timezone
from rest_framework import status

from cart.models import CartItem
from downloads.models import DownloadHistory
from orders.entitlements import owned_package_kinds, user_owns_catalog_item
from orders.models import Order, OrderItem
from orders.notifications import deliver_payment_receipt
from orders.services import OrderError, OrderService
from plugins.models import Plugin, PluginCategory, PluginFile
from products.models import Product, ProductFile
from products.packages import sync_summary_price
from products.testing import sell_package

from orders.test_package_selling import SIGNED, PackageSellingTestBase


def age(line: OrderItem, hours: float) -> None:
    """Move the line's payment (its download hours' start) this many hours into the past."""
    line.refresh_from_db()
    started = line.download_window_started_at or line.order.created_at
    OrderItem.objects.filter(pk=line.pk).update(
        download_window_started_at=started - timedelta(hours=hours)
    )


@override_settings(DOWNLOAD_ACCESS_HOURS=10)
@patch("downloads.services.resolve_private_download", return_value=SIGNED)
class DownloadAccessTests(PackageSellingTestBase):
    def download(self, file_row: ProductFile, line: OrderItem | None = None):
        url = reverse(
            "downloads:product-file-download",
            kwargs={"product_id": self.chair.pk, "file_id": file_row.pk},
        )
        return self.client.get(url, {"line": str(line.pk)} if line else {})

    def entitlement(self) -> dict:
        response = self.client.get(reverse("downloads:download-entitlements"))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        return next(row for row in response.data if row["product_id"] == str(self.chair.pk))

    def test_downloads_are_not_limited_in_number_inside_the_hours(self, resolve) -> None:
        line = self.buy("with_light_rig").items.get()

        for _ in range(12):
            self.assertEqual(self.download(self.rig).status_code, status.HTTP_200_OK)

        self.assertEqual(resolve.call_count, 12)
        line.refresh_from_db()
        # Still counted, for statistics and the download spike alert.
        self.assertEqual(line.downloads_used, 12)
        self.assertEqual(DownloadHistory.objects.filter(order_item=line).count(), 12)

    def test_downloads_still_work_in_the_last_minutes(self, _resolve) -> None:
        line = self.buy("with_light_rig").items.get()
        age(line, 9.95)

        self.assertEqual(self.download(self.rig).status_code, status.HTTP_200_OK)
        self.assertTrue(self.entitlement()["can_download"])

    def test_after_the_hours_the_download_is_refused_and_counts_nothing(self, resolve) -> None:
        line = self.buy("with_light_rig").items.get()
        self.download(self.rig)
        age(line, 10)

        refused = self.download(self.rig)

        self.assertEqual(refused.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(refused.data["detail"].code, "downloads_expired")
        self.assertIn("10 hours", str(refused.data["detail"]))
        self.assertIn("Buy it again", str(refused.data["detail"]))
        self.assertEqual(resolve.call_count, 1)
        line.refresh_from_db()
        self.assertEqual(line.downloads_used, 1)

    @override_settings(DOWNLOAD_ACCESS_HOURS=2)
    def test_the_hours_come_from_the_setting(self, _resolve) -> None:
        line = self.buy("with_light_rig").items.get()
        age(line, 2)

        refused = self.download(self.rig)

        self.assertEqual(refused.status_code, status.HTTP_403_FORBIDDEN)
        self.assertIn("2 hours", str(refused.data["detail"]))

    def test_paying_the_order_starts_the_hours(self, _resolve) -> None:
        order = self.buy("with_light_rig", paid=False)
        # Checkout opened long ago: the clock starts at the payment, not the order.
        Order.objects.filter(pk=order.pk).update(created_at=timezone.now() - timedelta(days=2))
        before = timezone.now()

        OrderService.update_order_status(order, Order.OrderStatus.PAID)
        OrderService.update_payment_status(order, Order.PaymentStatus.PAID)

        line = order.items.get()
        self.assertGreaterEqual(line.download_window_started_at, before)
        self.assertEqual(self.download(self.rig).status_code, status.HTTP_200_OK)

    def test_a_line_without_a_start_counts_from_its_order(self, _resolve) -> None:
        order = self.buy("with_light_rig")
        Order.objects.filter(pk=order.pk).update(created_at=timezone.now() - timedelta(hours=11))

        self.assertEqual(self.download(self.rig).status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(owned_package_kinds(self.buyer, [self.chair.pk]), {})

    def test_an_expired_purchase_is_not_owned_and_can_be_bought_again(self, _resolve) -> None:
        old = self.buy("with_light_rig").items.get()
        self.download(self.rig)
        age(old, 11)

        entry = self.entitlement()
        self.assertFalse(entry["can_download"])
        self.assertFalse(entry["files"][0]["can_download"])
        self.assertEqual(entry["package_kinds"], [])
        self.assertEqual(owned_package_kinds(self.buyer, [self.chair.pk]), {})
        # The buyer can still review what they bought.
        self.assertTrue(user_owns_catalog_item(self.buyer, "product", self.chair.pk))
        self.assertEqual(self.add("with_light_rig").status_code, status.HTTP_201_CREATED)

        new = self.buy("with_light_rig").items.get()
        self.assertEqual(self.download(self.rig).status_code, status.HTTP_200_OK)
        old.refresh_from_db()
        new.refresh_from_db()
        self.assertEqual((old.downloads_used, new.downloads_used), (1, 1))
        self.assertTrue(self.entitlement()["files"][0]["can_download"])

    def test_a_purchase_inside_its_hours_cannot_be_added_to_the_cart(self, _resolve) -> None:
        self.buy("with_light_rig")

        refused = self.add("with_light_rig")

        self.assertEqual(refused.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("can still download", str(refused.data))

    def test_the_library_shows_when_the_hours_end(self, _resolve) -> None:
        line = self.buy("with_light_rig").items.get()
        line.refresh_from_db()
        started = line.download_window_started_at or line.order.created_at

        file_entry = self.entitlement()["files"][0]

        self.assertTrue(file_entry["can_download"])
        self.assertEqual(
            file_entry["downloads_expire_at"],
            (started + timedelta(hours=10)).isoformat().replace("+00:00", "Z"),
        )

    def test_the_order_page_link_counts_against_its_own_line(self, _resolve) -> None:
        first = self.buy("with_light_rig").items.get()
        age(first, 11)
        second = self.buy("with_light_rig").items.get()

        # The expired line's own link is refused even though another purchase is running.
        self.assertEqual(self.download(self.rig, line=first).status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(self.download(self.rig, line=second).status_code, status.HTTP_200_OK)

        first.refresh_from_db()
        second.refresh_from_db()
        self.assertEqual((first.downloads_used, second.downloads_used), (0, 1))

    def test_a_line_of_another_package_is_not_found(self, _resolve) -> None:
        glb_line = self.buy("glb_only").items.get()
        self.buy("with_light_rig")

        # The GLB Only line does not give the light rig zip.
        self.assertEqual(self.download(self.rig, line=glb_line).status_code, status.HTTP_404_NOT_FOUND)
        glb_line.refresh_from_db()
        self.assertEqual(glb_line.downloads_used, 0)

    def test_all_variations_downloads_its_whole_file_for_the_same_hours(self, _resolve) -> None:
        line = self.buy("bundle").items.get()

        self.assertEqual(self.download(self.whole).status_code, status.HTTP_200_OK)
        age(line, 10)
        self.assertEqual(self.download(self.whole).status_code, status.HTTP_403_FORBIDDEN)

    def test_a_missing_file_counts_nothing(self, resolve) -> None:
        from config.media import PrivateFileNotFound

        line = self.buy("with_light_rig").items.get()
        resolve.side_effect = PrivateFileNotFound("gone")

        self.assertEqual(self.download(self.rig).status_code, status.HTTP_404_NOT_FOUND)
        line.refresh_from_db()
        self.assertEqual(line.downloads_used, 0)
        self.assertFalse(DownloadHistory.objects.exists())

    def test_the_order_page_shows_the_end_and_the_expiry(self, _resolve) -> None:
        order = self.buy("with_light_rig")
        line = order.items.get()
        detail_url = reverse("orders:order-detail", kwargs={"order_id": order.pk})

        item = self.client.get(detail_url).data["items"][0]
        self.assertTrue(item["can_download"])
        self.assertFalse(item["downloads_expired"])
        self.assertIsNotNone(item["downloads_expire_at"])
        self.assertEqual(item["download_access_hours"], 10)
        self.assertIn(f"?line={item['id']}", item["files"][0]["download_url"])
        for gone in ("downloads_left", "downloads_limit", "downloads_used_up", "download_window_days"):
            self.assertNotIn(gone, item)

        age(line, 10)
        item = self.client.get(detail_url).data["items"][0]
        self.assertTrue(item["downloads_expired"])
        self.assertFalse(item["can_download"])
        self.assertEqual(item["files"], [])

    def test_an_unpaid_order_is_not_expired(self, _resolve) -> None:
        order = self.buy("with_light_rig", paid=False)
        item = self.client.get(reverse("orders:order-detail", kwargs={"order_id": order.pk})).data["items"][0]

        self.assertFalse(item["can_download"])
        self.assertFalse(item["downloads_expired"])
        self.assertIsNone(item["downloads_expire_at"])

    def test_a_plugin_purchase_has_the_same_hours(self, _resolve) -> None:
        plugin = Plugin.objects.create(
            category=PluginCategory.objects.create(name="Tools", slug="tools", is_active=True),
            name="UV Tool",
            slug="uv-tool",
            price=Decimal("9.00"),
            status=Plugin.Status.PUBLISHED,
        )
        plugin_file = PluginFile.objects.create(
            plugin=plugin,
            file_name="uv-tool.zip",
            file_format="zip",
            file_size=10,
            storage_path="plugins/files/uv-tool.zip",
            version="1.0",
            is_primary=True,
        )
        order = Order.objects.create(
            user=self.buyer,
            invoice_number="INV-PLUGIN-HOURS",
            total_amount=Decimal("9.00"),
            order_status=Order.OrderStatus.PAID,
            payment_status=Order.PaymentStatus.PAID,
        )
        line = OrderItem.objects.create(
            order=order,
            product_type=OrderItem.ProductType.PLUGIN,
            product_id=plugin.pk,
            quantity=1,
            purchase_price=Decimal("9.00"),
        )
        url = reverse("downloads:plugin-file-download", kwargs={"plugin_id": plugin.pk, "file_id": plugin_file.pk})

        for _ in range(3):
            self.assertEqual(self.client.get(url).status_code, status.HTTP_200_OK)
        age(line, 10)
        self.assertEqual(self.client.get(url).status_code, status.HTTP_403_FORBIDDEN)

        cart = self.client.post(
            self.cart_url, {"product_type": "plugin", "product_id": str(plugin.pk)}, format="json"
        )
        self.assertEqual(cart.status_code, status.HTTP_201_CREATED, cart.data)


@override_settings(DOWNLOAD_ACCESS_HOURS=10)
class DownloadHoursAtDeployTests(PackageSellingTestBase):
    """The migration gives every existing paid purchase its hours from the deploy."""

    def test_existing_paid_lines_start_their_hours_now(self) -> None:
        paid = self.buy("with_light_rig").items.get()
        age(paid, 24 * 30)
        unpaid = self.buy("glb_only", paid=False).items.get()
        migration = importlib.import_module("orders.migrations.0012_download_access_hours")
        before = timezone.now()

        migration.start_hours_at_deploy(apps, None)

        paid.refresh_from_db()
        unpaid.refresh_from_db()
        self.assertGreaterEqual(paid.download_window_started_at, before)
        self.assertIsNone(unpaid.download_window_started_at)
        self.assertEqual(owned_package_kinds(self.buyer, [self.chair.pk]), {self.chair.pk: frozenset({"with_light_rig"})})


@override_settings(
    DOWNLOAD_ACCESS_HOURS=10,
    EMAIL_BACKEND="django.core.mail.backends.locmem.EmailBackend",
)
class ReceiptDownloadHoursTests(PackageSellingTestBase):
    @patch("orders.notifications.build_invoice_pdf", return_value=b"%PDF-1.4")
    def test_the_receipt_states_the_hours_and_their_end(self, _pdf) -> None:
        order = self.buy("with_light_rig")
        OrderItem.objects.filter(order=order).update(
            download_window_started_at=datetime(2026, 12, 11, 4, 30, tzinfo=dt_timezone.utc)
        )

        deliver_payment_receipt(order)

        body = mail.outbox[-1].body
        self.assertIn("as often as you need for 10 hours, until 11 Dec 2026, 14:30 UTC", body)
        self.assertIn("licence to use the files never expires", body)


class OneModelPerCheckoutTests(PackageSellingTestBase):
    def setUp(self) -> None:
        super().setUp()
        self.lamp = Product.objects.create(
            category=self.category,
            name="Desk Lamp",
            slug="desk-lamp",
            price=Decimal("0.00"),
            status=Product.Status.PUBLISHED,
        )
        sell_package(self.lamp, "glb_only", "8.00")
        sync_summary_price(self.lamp)

    def add_ok(self, kind: str, product: Product | None = None) -> None:
        response = self.add(kind, product=product)
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)

    def test_two_models_in_one_checkout_are_refused(self) -> None:
        self.add_ok("with_light_rig")
        self.add_ok("glb_only", product=self.lamp)

        with self.assertRaises(OrderError) as raised:
            OrderService.create_from_cart(self.buyer)
        self.assertIn("one model", raised.exception.message)
        self.assertFalse(Order.objects.exists())

    def test_the_variations_of_one_model_check_out_together(self) -> None:
        self.add_ok("with_light_rig")
        self.add_ok("glb_only")
        self.add_ok("glb_only", product=self.lamp)

        order = OrderService.create_from_cart(
            self.buyer,
            selected={("product", self.chair.pk, "with_light_rig"), ("product", self.chair.pk, "glb_only")},
        )

        self.assertEqual(
            sorted(item.package_kind for item in order.items.all()), ["glb_only", "with_light_rig"]
        )
        # The other model waits in the cart.
        self.assertTrue(CartItem.objects.filter(product_id=self.lamp.pk).exists())

