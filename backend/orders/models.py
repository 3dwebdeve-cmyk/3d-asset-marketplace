import uuid
from decimal import Decimal

from django.conf import settings
from django.core.validators import MinValueValidator
from django.db import models

from products.packages import LINE_KIND_CHOICES


class Order(models.Model):
    class OrderStatus(models.TextChoices):
        PENDING = "pending", "Pending"
        PAID = "paid", "Paid"
        CANCELLED = "cancelled", "Cancelled"
        REFUNDED = "refunded", "Refunded"

    class PaymentStatus(models.TextChoices):
        PENDING = "pending", "Pending"
        PAID = "paid", "Paid"
        CANCELLED = "cancelled", "Cancelled"
        REFUNDED = "refunded", "Refunded"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="orders",
    )
    invoice_number = models.CharField(max_length=64, unique=True)
    total_amount = models.DecimalField(
        max_digits=12,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    currency = models.CharField(max_length=3, default="USD")
    order_status = models.CharField(
        max_length=32,
        choices=OrderStatus.choices,
        default=OrderStatus.PENDING,
        db_index=True,
    )
    payment_status = models.CharField(
        max_length=32,
        choices=PaymentStatus.choices,
        default=PaymentStatus.PENDING,
        db_index=True,
    )
    # Proof for refund requests and chargebacks: when the buyer ticked "give me the files now and
    # I lose the 14-day right to cancel" (EU/UK digital content rules), and which Refund Policy
    # version they agreed to. Set by the checkout API; blank on orders made another way.
    withdrawal_waiver_at = models.DateTimeField(null=True, blank=True)
    refund_policy_version = models.CharField(max_length=64, blank=True)
    # The buyer's email when the order was placed, printed on the invoice. Kept as a tax record
    # after the buyer deletes their account, when user.email is anonymised.
    customer_email = models.EmailField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "orders"
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["order_status"]),
            models.Index(fields=["payment_status"]),
            models.Index(fields=["created_at"]),
            models.Index(fields=["user", "created_at"]),
        ]

    def __str__(self) -> str:
        return self.invoice_number


class OrderItem(models.Model):
    class ProductType(models.TextChoices):
        PRODUCT = "product", "Product"
        PLUGIN = "plugin", "Plugin"
        CUSTOM_PROJECT = "custom_project", "Custom project"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order = models.ForeignKey(
        Order,
        on_delete=models.CASCADE,
        related_name="items",
    )
    product_type = models.CharField(max_length=16, choices=ProductType.choices)
    product_id = models.UUIDField()
    # The package bought. Blank for a plugin or a custom project, and for a product line
    # bought before packages existed: that line entitles the buyer to every package.
    package_kind = models.CharField(
        max_length=32, choices=LINE_KIND_CHOICES, blank=True, default=""
    )
    title = models.CharField(max_length=255, blank=True, null=True)
    slug = models.SlugField(max_length=255, blank=True, null=True)
    quantity = models.PositiveIntegerField(
        validators=[MinValueValidator(1)],
    )
    purchase_price = models.DecimalField(
        max_digits=10,
        decimal_places=2,
        validators=[MinValueValidator(Decimal("0.00"))],
    )
    # License certificate, issued on first request (orders.license). The code is
    # random and stored, so verification survives SECRET_KEY rotation.
    license_code = models.CharField(
        max_length=24, unique=True, null=True, blank=True, editable=False
    )
    license_type = models.CharField(max_length=32, blank=True, default="", editable=False)
    license_issued_at = models.DateTimeField(null=True, blank=True, editable=False)
    # Download links this purchase line has handed out. At DOWNLOADS_PER_PURCHASE it is used
    # up: no more links, and the buyer can buy the item again (orders.entitlements).
    downloads_used = models.PositiveIntegerField(default=0, editable=False)
    # Set by the line's first download: its downloads end DOWNLOAD_WINDOW_DAYS later, and the
    # buyer can buy the item again (orders.entitlements). Blank = never downloaded, no deadline.
    download_window_started_at = models.DateTimeField(null=True, blank=True, editable=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "order_items"
        ordering = ["created_at"]
        indexes = [
            models.Index(fields=["product_type", "product_id"]),
            models.Index(fields=["order", "created_at"]),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=["order", "product_type", "product_id", "package_kind"],
                name="unique_order_line_item",
            ),
            models.CheckConstraint(
                condition=models.Q(quantity__gte=1),
                name="order_item_quantity_positive",
            ),
            models.CheckConstraint(
                condition=models.Q(purchase_price__gte=Decimal("0.00")),
                name="order_item_price_nonnegative",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.product_type}:{self.product_id} x{self.quantity}"

    @property
    def line_total(self) -> Decimal:
        return self.purchase_price * self.quantity
