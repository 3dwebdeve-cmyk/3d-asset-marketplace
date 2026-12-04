from decimal import Decimal

from rest_framework import serializers

from downloads.serializers import OrderItemDownloadFileSerializer
from downloads.services import DownloadService
from orders.entitlements import (
    download_window_days,
    download_window_ends_at,
    download_window_expired,
    downloads_left,
    downloads_per_purchase,
    order_allows_download,
)
from orders.models import Order, OrderItem
from products.packages import PACKAGE_LABELS


class OrderCustomerBriefSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    email = serializers.EmailField()
    full_name = serializers.CharField()


class OrderListSerializer(serializers.ModelSerializer):
    customer = OrderCustomerBriefSerializer(source="user", read_only=True)
    item_count = serializers.IntegerField(read_only=True)

    class Meta:
        model = Order
        fields = (
            "id",
            "invoice_number",
            "total_amount",
            "currency",
            "order_status",
            "payment_status",
            "customer",
            "item_count",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class OrderItemDetailSerializer(serializers.ModelSerializer):
    title = serializers.SerializerMethodField()
    slug = serializers.SerializerMethodField()
    line_total = serializers.SerializerMethodField()
    package_label = serializers.SerializerMethodField()

    class Meta:
        model = OrderItem
        fields = (
            "id",
            "product_type",
            "product_id",
            "package_kind",
            "package_label",
            "title",
            "slug",
            "quantity",
            "purchase_price",
            "line_total",
            "license_code",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    def get_title(self, obj: OrderItem) -> str | None:
        if obj.title:
            return obj.title
        titles = self.context.get("catalog_titles", {})
        return titles.get((obj.product_type, obj.product_id))

    def get_slug(self, obj: OrderItem) -> str | None:
        if obj.slug:
            return obj.slug
        slugs = self.context.get("catalog_slugs", {})
        return slugs.get((obj.product_type, obj.product_id))

    def get_line_total(self, obj: OrderItem) -> str:
        return f"{obj.line_total:.2f}"

    def get_package_label(self, obj: OrderItem) -> str:
        """The package bought; a model line from before packages gave every package."""
        if obj.product_type != OrderItem.ProductType.PRODUCT:
            return ""
        return PACKAGE_LABELS.get(obj.package_kind) or "All packages"


class CustomerOrderItemDetailSerializer(OrderItemDetailSerializer):
    can_download = serializers.SerializerMethodField()
    downloads_left = serializers.SerializerMethodField()
    downloads_limit = serializers.SerializerMethodField()
    downloads_used_up = serializers.SerializerMethodField()
    downloads_expire_at = serializers.SerializerMethodField()
    downloads_expired = serializers.SerializerMethodField()
    download_window_days = serializers.SerializerMethodField()
    files = serializers.SerializerMethodField()

    class Meta(OrderItemDetailSerializer.Meta):
        fields = OrderItemDetailSerializer.Meta.fields + (
            "can_download",
            "downloads_left",
            "downloads_limit",
            "downloads_used_up",
            "downloads_expire_at",
            "downloads_expired",
            "download_window_days",
            "files",
        )

    def _order_gives_downloads(self, obj: OrderItem) -> bool:
        if obj.product_type == OrderItem.ProductType.CUSTOM_PROJECT:
            return False
        order = self.context.get("order")
        return order is not None and order_allows_download(order)

    def get_can_download(self, obj: OrderItem) -> bool:
        """Paid, and this line still has downloads left."""
        return self._order_gives_downloads(obj) and downloads_left(obj) > 0

    def get_downloads_left(self, obj: OrderItem) -> int:
        return downloads_left(obj) if self._order_gives_downloads(obj) else 0

    def get_downloads_limit(self, obj: OrderItem) -> int:
        return downloads_per_purchase()

    def get_downloads_used_up(self, obj: OrderItem) -> bool:
        """Paid, but every download is used or the download window ended: buy it again."""
        return self._order_gives_downloads(obj) and downloads_left(obj) == 0

    def get_downloads_expire_at(self, obj: OrderItem):
        """When this purchase's downloads end; None before its first download."""
        if not self._order_gives_downloads(obj):
            return None
        ends_at = download_window_ends_at(obj)
        return serializers.DateTimeField().to_representation(ends_at) if ends_at else None

    def get_downloads_expired(self, obj: OrderItem) -> bool:
        """Paid, but the download window ended (downloads_used_up is also True)."""
        return self._order_gives_downloads(obj) and download_window_expired(obj)

    def get_download_window_days(self, obj: OrderItem) -> int:
        return download_window_days()

    def get_files(self, obj: OrderItem) -> list:
        if not self.get_can_download(obj):
            return []

        downloadable_files = self.context.get("downloadable_files")
        key = (obj.product_type, obj.product_id, obj.package_kind)
        if isinstance(downloadable_files, dict):
            file_rows = downloadable_files.get(key, [])
        else:
            file_rows = DownloadService.list_downloadable_files_for_items([key]).get(key, [])
        request = self.context.get("request")
        return OrderItemDownloadFileSerializer(
            [
                {
                    "id": file_row.file_id,
                    "file_name": file_row.file_name,
                    "file_format": file_row.file_format,
                    "file_size": file_row.file_size,
                    "version": file_row.version,
                    "product_type": file_row.product_type,
                    "product_id": file_row.product_id,
                    "line_id": obj.pk,
                }
                for file_row in file_rows
            ],
            many=True,
            context={"request": request},
        ).data


class OrderDetailSerializer(serializers.ModelSerializer):
    customer = OrderCustomerBriefSerializer(source="user", read_only=True)
    items = OrderItemDetailSerializer(many=True, read_only=True)
    items_total = serializers.SerializerMethodField()

    class Meta:
        model = Order
        fields = (
            "id",
            "invoice_number",
            "total_amount",
            "currency",
            "order_status",
            "payment_status",
            "customer",
            "items",
            "items_total",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    def get_items_total(self, obj: Order) -> str:
        total = sum((item.line_total for item in obj.items.all()), start=Decimal("0.00"))
        return f"{total:.2f}"



class CustomerOrderListSerializer(serializers.ModelSerializer):
    item_count = serializers.IntegerField(read_only=True)

    class Meta:
        model = Order
        fields = (
            "id",
            "invoice_number",
            "total_amount",
            "currency",
            "order_status",
            "payment_status",
            "item_count",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields


class CustomerOrderDetailSerializer(serializers.ModelSerializer):
    item_count = serializers.SerializerMethodField()
    items = CustomerOrderItemDetailSerializer(many=True, read_only=True)
    items_total = serializers.SerializerMethodField()

    class Meta:
        model = Order
        fields = (
            "id",
            "invoice_number",
            "total_amount",
            "currency",
            "order_status",
            "payment_status",
            "item_count",
            "items",
            "items_total",
            "created_at",
            "updated_at",
        )
        read_only_fields = fields

    def get_item_count(self, obj: Order) -> int:
        return obj.items.count()

    def get_items_total(self, obj: Order) -> str:
        total = sum((item.line_total for item in obj.items.all()), start=Decimal("0.00"))
        return f"{total:.2f}"


class AdminOrderItemCreateSerializer(serializers.Serializer):
    product_type = serializers.ChoiceField(choices=OrderItem.ProductType.choices)
    product_id = serializers.UUIDField()
    # Required for a model; blank for a plugin.
    package_kind = serializers.ChoiceField(
        choices=list(PACKAGE_LABELS), required=False, allow_blank=True, default=""
    )
    quantity = serializers.IntegerField(min_value=1)


class AdminOrderCreateSerializer(serializers.Serializer):
    customer_id = serializers.UUIDField()
    currency = serializers.RegexField(
        regex=r"^[A-Za-z]{3}$",
        required=False,
        default="USD",
        error_messages={"invalid": "Currency must be a 3-letter code."},
    )
    items = AdminOrderItemCreateSerializer(many=True, min_length=1)

    def validate_currency(self, value: str) -> str:
        return value.strip().upper()


class AdminOrderStatusUpdateSerializer(serializers.Serializer):
    order_status = serializers.ChoiceField(
        choices=Order.OrderStatus.choices,
        required=False,
    )
    payment_status = serializers.ChoiceField(
        choices=Order.PaymentStatus.choices,
        required=False,
    )

    def validate(self, attrs: dict) -> dict:
        if not attrs.get("order_status") and not attrs.get("payment_status"):
            raise serializers.ValidationError(
                "Provide order_status and/or payment_status."
            )
        # Paid and refunded states move money or unlock downloads, so only a
        # verified Stripe event may set them. Admins may still cancel pending orders.
        if attrs.get("order_status") in {
            Order.OrderStatus.PAID,
            Order.OrderStatus.REFUNDED,
        }:
            raise serializers.ValidationError(
                {"order_status": ["Paid and refunded states are set by verified Stripe events only."]}
            )
        if attrs.get("payment_status") in {
            Order.PaymentStatus.PAID,
            Order.PaymentStatus.REFUNDED,
        }:
            raise serializers.ValidationError(
                {"payment_status": ["Paid and refunded states are set by verified Stripe events only."]}
            )
        return attrs
