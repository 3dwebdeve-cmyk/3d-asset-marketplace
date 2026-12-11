"""Request and response shapes for the Pricing page API (docs/PRICING_PIPELINE.md)."""

from __future__ import annotations

from decimal import Decimal

from django.utils import timezone
from rest_framework import serializers

from products.models import Product
from products.packages import is_single_zip
from products.sales_serializers import AwareDateTimeField
from products.pricing import (
    MAX_MODELS_PER_ACTION,
    PricingInput,
    package_summaries,
)

_MONEY = {"max_digits": 10, "decimal_places": 2}


class PricingRowSerializer(serializers.ModelSerializer):
    """One model on the Pricing page list."""

    category = serializers.SerializerMethodField()
    discount_active = serializers.SerializerMethodField()
    buyer_pays = serializers.SerializerMethodField()
    # Every package with its price and sale (a package with no price is not sold yet).
    packages = serializers.SerializerMethodField()
    # Its only zip is the Whole File zip: it is priced in the Single zip section.
    single_zip = serializers.SerializerMethodField()
    # The scheduled or running sale the model is in, else null (products.sales).
    sale = serializers.SerializerMethodField()
    # Made free by an administrator (products.free_switch): free now, or from free_from.
    made_free = serializers.SerializerMethodField()

    class Meta:
        model = Product
        fields = (
            "id",
            "name",
            "sku",
            "slug",
            "thumbnail",
            "status",
            "pending_update",
            "category",
            "polygon_count",
            "hours_spent",
            "price",
            "currency",
            "discount_price",
            "discount_ends_at",
            "discount_active",
            "buyer_pays",
            "packages",
            "single_zip",
            "sale",
            "free_from",
            "made_free",
            "import_batch_id",
            "created_at",
        )
        read_only_fields = fields

    def get_category(self, obj: Product) -> dict:
        category = obj.category
        return {
            "id": str(category.pk),
            "name": category.name,
            "parent_id": category.parent_id and str(category.parent_id),
        }

    def get_discount_active(self, obj: Product) -> bool:
        return obj.active_discount_price(self.context.get("now")) is not None

    def get_buyer_pays(self, obj: Product) -> str:
        return f"{obj.effective_price(self.context.get('now')):.2f}"

    def _packages(self, obj: Product) -> list[dict]:
        return package_summaries(obj, self.context.get("now") or timezone.now())

    def get_packages(self, obj: Product) -> list[dict]:
        return self._packages(obj)

    def get_sale(self, obj: Product) -> dict | None:
        sale = obj.sale
        now = self.context.get("now") or timezone.now()
        if sale is None or not sale.is_open(now):
            return None
        return {"id": str(sale.pk), "name": sale.name, "percent": sale.percent, "status": sale.status(now)}

    def get_made_free(self, obj: Product) -> bool:
        """Free now (False while only scheduled: see free_from)."""
        return obj.is_made_free(self.context.get("now"))

    def get_single_zip(self, obj: Product) -> bool:
        return is_single_zip(obj.files.all())


class PricingListQuerySerializer(serializers.Serializer):
    tab = serializers.ChoiceField(choices=("waiting", "live"))
    category_id = serializers.UUIDField(required=False)
    subcategory_id = serializers.UUIDField(required=False)
    search = serializers.CharField(required=False, allow_blank=True, max_length=100)
    import_batch_id = serializers.CharField(required=False, allow_blank=True, max_length=64)
    ordering = serializers.CharField(required=False, allow_blank=True, max_length=32)
    # The section: models with variations, or single-zip models (Whole File is their only zip).
    kind = serializers.ChoiceField(choices=("variations", "single_zip"), required=False)
    # Only the models made free (now or scheduled).
    made_free = serializers.BooleanField(required=False, default=False)


class PricingCalculateSerializer(serializers.Serializer):
    """The selection and the multiplier (base price = hours x rate; every package costs the base
    price). An out-of-range multiplier is refused by ``PricingInput.clean``, which names the
    field."""

    product_ids = serializers.ListField(
        child=serializers.UUIDField(), allow_empty=False, max_length=MAX_MODELS_PER_ACTION
    )
    rate = serializers.DecimalField(min_value=Decimal("0.01"), **_MONEY)

    def pricing_input(self) -> PricingInput:
        return PricingInput.clean(self.validated_data["rate"])


class PricingPublishSerializer(PricingCalculateSerializer):
    preview_token = serializers.RegexField(r"^[0-9a-f]{64}$")
    confirm_count = serializers.IntegerField(min_value=1)


class PricingHoursItemSerializer(serializers.Serializer):
    id = serializers.UUIDField()
    # null clears the hours.
    hours_spent = serializers.DecimalField(
        allow_null=True, max_digits=7, decimal_places=2, min_value=Decimal("0.01")
    )


class PricingHoursSerializer(serializers.Serializer):
    items = PricingHoursItemSerializer(many=True, allow_empty=False, max_length=MAX_MODELS_PER_ACTION)

    def validate_items(self, items: list[dict]) -> list[dict]:
        ids = [item["id"] for item in items]
        if len(set(ids)) != len(ids):
            raise serializers.ValidationError("Each model may appear once.")
        return items


class PricingMakeFreeSerializer(serializers.Serializer):
    """Make live paid models free: now (no free_from) or from a later time with its zone."""

    product_ids = serializers.ListField(
        child=serializers.UUIDField(), allow_empty=False, max_length=MAX_MODELS_PER_ACTION
    )
    free_from = AwareDateTimeField(required=False, allow_null=True)


class PricingMakePaidSerializer(serializers.Serializer):
    product_ids = serializers.ListField(
        child=serializers.UUIDField(), allow_empty=False, max_length=MAX_MODELS_PER_ACTION
    )


class PricingLiveEditSerializer(serializers.Serializer):
    """Prices typed by hand for one live model. The service checks the kinds and the amounts."""

    product_id = serializers.UUIDField()
    # Package kind -> new price in whole dollars.
    prices = serializers.DictField(
        child=serializers.DecimalField(max_digits=10, decimal_places=2), allow_empty=False
    )
    # Package kind -> the price the admin saw ("9.00", or null when it had none).
    expected = serializers.DictField(
        child=serializers.CharField(allow_null=True, max_length=16), allow_empty=False
    )
