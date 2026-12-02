"""Delete every order and payment made before launch, while Stripe is still in test mode.

Before the site takes real money, all orders are test purchases (Stripe test cards, abandoned
test checkouts). This clears them so the admin console starts at zero:

- orders and their lines, payments, checkout attempts;
- downloads counted against those orders (free downloads are kept);
- "New paid order" admin notifications;
- stored Stripe webhook event ids and checkout idempotency records.

Products, customers, reviews, carts, wishlists and logs are not touched. Once the orders are
gone, archived models that were blocked by them can be deleted for good from the console.

Safety:
- refuses to run unless STRIPE_PAYMENT_MODE is "test", so it can never touch real sales;
- without --execute it only prints what it would delete;
- everything is deleted in one transaction: all of it or nothing.

Take a database backup first. Usage (Render shell):
    python manage.py purge_test_orders            # dry run, counts only
    python manage.py purge_test_orders --execute  # delete
"""

from __future__ import annotations

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from accounts.models import AdminNotification
from downloads.models import DownloadHistory
from orders.models import Order, OrderItem
from payments.models import CheckoutAttempt, IdempotencyRecord, Payment, StripeWebhookEvent

PAID_ORDER_NOTIFICATION_KIND = "paid_order"


def _targets() -> list[tuple[str, object]]:
    """(label, queryset) in delete order: payments protect their order, so they go first."""
    return [
        ("Downloads counted against an order", DownloadHistory.objects.filter(order__isnull=False)),
        ("Payments", Payment.objects.all()),
        ("Checkout attempts", CheckoutAttempt.objects.all()),
        ("Order lines", OrderItem.objects.all()),
        ("Orders", Order.objects.all()),
        ('"New paid order" notifications', AdminNotification.objects.filter(kind=PAID_ORDER_NOTIFICATION_KIND)),
        ("Stripe webhook event records", StripeWebhookEvent.objects.all()),
        ("Checkout idempotency records", IdempotencyRecord.objects.all()),
    ]


class Command(BaseCommand):
    help = "Delete all test orders and payments (only while STRIPE_PAYMENT_MODE=test). Dry run unless --execute."

    def add_arguments(self, parser):
        parser.add_argument(
            "--execute",
            action="store_true",
            help="Really delete. Without it the command only prints what it would delete.",
        )

    def handle(self, *args, **options):
        mode = getattr(settings, "STRIPE_PAYMENT_MODE", "")
        if mode != "test":
            raise CommandError(
                f'STRIPE_PAYMENT_MODE is "{mode}". This command only runs before launch, in test '
                "mode, so it can never delete real sales."
            )

        execute = options["execute"]
        self.stdout.write("Deleting:" if execute else "Dry run. Would delete:")
        total = 0
        for label, queryset in _targets():
            count = queryset.count()
            total += count
            self.stdout.write(f"  {label}: {count}")

        if not execute:
            self.stdout.write(f"Total rows: {total}. Nothing was changed. Run again with --execute to delete.")
            return
        if total == 0:
            self.stdout.write("Nothing to delete.")
            return

        with transaction.atomic():
            for _label, queryset in _targets():
                queryset.delete()

        left = Order.objects.count() + Payment.objects.count()
        if left:
            raise CommandError(f"{left} orders or payments are still there; check the database.")
        self.stdout.write(self.style.SUCCESS(f"Deleted {total} rows. No orders or payments are left."))
