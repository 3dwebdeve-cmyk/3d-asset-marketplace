from datetime import timedelta
from decimal import Decimal
from io import StringIO
from uuid import uuid4

from django.core.management import CommandError, call_command
from django.test import TestCase, override_settings
from django.utils import timezone

from accounts.models import AdminNotification, Role, User
from categories.models import Category
from downloads.models import DownloadHistory
from orders.models import Order, OrderItem
from payments.models import CheckoutAttempt, IdempotencyRecord, Payment, StripeWebhookEvent
from products.models import Product
from reviews.models import Review


@override_settings(STRIPE_PAYMENT_MODE="test")
class PurgeTestOrdersTests(TestCase):
    def setUp(self) -> None:
        self.buyer = User.objects.create_user(
            email="purge-buyer@example.com",
            full_name="Purge Buyer",
            password="StrongPass123!",
            role=Role.objects.get(role_name="Customer"),
            email_verified=True,
        )
        category = Category.objects.create(name="Purge Props", slug="purge-props")
        self.product = Product.objects.create(
            category=category, name="Purge Chair", slug="purge-chair", price=Decimal("10.00"),
            status=Product.Status.ARCHIVED,
        )
        paid = Order.objects.create(
            user=self.buyer, invoice_number="INV-PURGE-1", total_amount=Decimal("10.00"),
            order_status=Order.OrderStatus.PAID, payment_status=Order.PaymentStatus.PAID,
        )
        line = OrderItem.objects.create(
            order=paid, product_type=OrderItem.ProductType.PRODUCT, product_id=self.product.pk,
            quantity=1, purchase_price=Decimal("10.00"),
        )
        Payment.objects.create(
            order=paid, stripe_checkout_session_id="cs_test_purge_1", amount=Decimal("10.00"),
            status=Payment.Status.SUCCEEDED,
        )
        pending = Order.objects.create(
            user=self.buyer, invoice_number="INV-PURGE-2", total_amount=Decimal("10.00"),
        )
        CheckoutAttempt.objects.create(order=pending)
        # A download of the purchase, and a free download that is not part of any order.
        DownloadHistory.objects.create(
            user=self.buyer, product_type="product", product_id=self.product.pk, file_id=uuid4(),
            file_name="chair.zip", order=paid, order_item=line,
        )
        self.free_download = DownloadHistory.objects.create(
            user=self.buyer, product_type="product", product_id=uuid4(), file_id=uuid4(),
            file_name="free.zip",
        )
        # Saving a paid order already raised its "New paid order" notification (notification_signals).
        assert AdminNotification.objects.filter(kind="paid_order").exists()
        self.other_notification = AdminNotification.objects.create(
            event_key="other:1", kind="model_review", title="Model waits for QA", path="/console/products",
        )
        StripeWebhookEvent.objects.create(stripe_event_id="evt_test_purge", event_type="checkout.session.completed")
        IdempotencyRecord.objects.create(
            key="purge-key", body={}, status_code=201, expires_at=timezone.now() + timedelta(days=1),
        )

    def run_command(self, *args: str) -> str:
        out = StringIO()
        call_command("purge_test_orders", *args, stdout=out)
        return out.getvalue()

    def test_dry_run_counts_and_changes_nothing(self) -> None:
        output = self.run_command()
        self.assertIn("Orders: 2", output)
        self.assertIn("Payments: 1", output)
        self.assertIn("Nothing was changed", output)
        self.assertEqual(Order.objects.count(), 2)
        self.assertEqual(Payment.objects.count(), 1)

    def test_execute_deletes_orders_and_payments_and_keeps_the_rest(self) -> None:
        output = self.run_command("--execute")
        self.assertIn("No orders or payments are left", output)
        for model in (Order, OrderItem, Payment, CheckoutAttempt, StripeWebhookEvent, IdempotencyRecord):
            self.assertFalse(model.objects.exists(), model.__name__)
        self.assertFalse(AdminNotification.objects.filter(kind="paid_order").exists())
        # Not part of an order: kept.
        self.assertEqual(list(DownloadHistory.objects.all()), [self.free_download])
        self.assertTrue(AdminNotification.objects.filter(pk=self.other_notification.pk).exists())
        self.assertTrue(User.objects.filter(pk=self.buyer.pk).exists())
        self.assertTrue(Product.objects.filter(pk=self.product.pk).exists())

    def test_archived_model_can_be_deleted_for_good_afterwards(self) -> None:
        from products.purge import purge_archived_product

        self.run_command("--execute")
        purge_archived_product(self.product.pk)
        self.assertFalse(Product.objects.filter(pk=self.product.pk).exists())

    @override_settings(STRIPE_PAYMENT_MODE="live")
    def test_refuses_in_live_mode(self) -> None:
        with self.assertRaisesMessage(CommandError, "only runs before launch"):
            self.run_command("--execute")
        self.assertEqual(Order.objects.count(), 2)
        self.assertEqual(Payment.objects.count(), 1)

    def test_second_run_finds_nothing(self) -> None:
        self.run_command("--execute")
        self.assertIn("Nothing to delete", self.run_command("--execute"))
