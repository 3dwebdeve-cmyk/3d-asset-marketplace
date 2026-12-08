"""Pricing page API (docs/PRICING_PIPELINE.md).

The server calculates every price (hours x rate x the package's percent, whole dollars); a model
only gets a price for the packages it has; publish saves the calculated prices and puts each model
on the store on its own.
"""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.core.cache import cache
from django.test import SimpleTestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import ActivityLog, Role, User
from categories.models import Category
from products.errors import ProductError
from products.models import Product, ProductFile, ProductPriceChange
from products.packages import PACKAGE_ORDER, SINGLE_KINDS
from products.pricing import PricingInput
from products.testing import SINGLE_ZIP_KIND

PASSWORD = "Pricing-Strong-Pass-2026!"

# One rate and one percent per package, as the admin types them.
RATE = "20"
PERCENTS = {
    "with_light_rig": "60",
    "without_light_rig": "50",
    "glb_only": "25",
    "3ds_max": "40",
    "environment": "30",
}


@patch("products.services.package_object_exists", return_value=True)
class PricingApiTests(APITestCase):
    def setUp(self) -> None:
        cache.clear()
        self.admin = User.objects.create_user(
            email="pricing-admin@example.com",
            full_name="Pricing Admin",
            password=PASSWORD,
            role=Role.objects.get(role_name="Administrator"),
            email_verified=True,
        )
        self.customer = User.objects.create_user(
            email="pricing-customer@example.com",
            full_name="Customer",
            password=PASSWORD,
            role=Role.objects.get(role_name="Customer"),
            email_verified=True,
        )
        self.furniture = Category.objects.create(name="Furniture", slug="furniture")
        self.chairs = Category.objects.create(name="Chairs", slug="chairs", parent=self.furniture)
        self.lighting = Category.objects.create(name="Lighting", slug="lighting")
        self._sku = 0
        self._login(self.admin)

    # -- helpers -----------------------------------------------------------------------------

    def _login(self, user: User, *, mfa: bool = True) -> None:
        from accounts.services import AuthenticationService

        access = AuthenticationService.build_tokens(user, mfa=mfa)["access"]
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")

    def _model(
        self,
        name: str,
        *,
        status_value: str = Product.Status.AWAITING_PRICE,
        hours: str | None = "10",
        kinds: tuple[str, ...] = ("glb_only",),
        polygons: int | None = 50_000,
        category: Category | None = None,
        free: bool = False,
        batch: str = "batch-a",
        price: str | None = None,
    ) -> Product:
        """A model with one package row per kind in ``kinds`` (unpriced unless ``price``)."""
        self._sku += 1
        sku = f"MDL-{self._sku:06d}"
        product = Product.objects.create(
            category=category or self.chairs,
            name=name,
            slug=f"{name.lower().replace(' ', '-')}-{self._sku}",
            sku=sku,
            import_batch_id=batch,
            price=Decimal(price or "0.00"),
            preview_model="https://cdn.example.com/preview.glb",
            polygon_count=polygons,
            preview_triangle_count=(polygons // 4) if polygons else None,
            hours_spent=Decimal(hours) if hours is not None else None,
            status=status_value,
        )
        folder = "free-models" if free else "models"
        for kind in kinds:
            ProductFile.objects.create(
                product=product,
                file_name=f"{sku}_{kind}.zip",
                file_format="zip",
                file_size=100,
                storage_path=f"{folder}/{sku}/{sku}_{kind}.zip",
                package_kind=kind,
                price=Decimal(price) if price else None,
            )
        return product

    def _list(self, **params):
        return self.client.get(reverse("products_admin:admin-pricing"), params)

    def _body(self, products, **extra) -> dict:
        return {
            "product_ids": [str(p.pk) for p in products],
            "rate": RATE,
            "percents": PERCENTS,
            **extra,
        }

    def _calculate(self, products, **extra):
        return self.client.post(
            reverse("products_admin:admin-pricing-calculate"), self._body(products, **extra), format="json"
        )

    def _publish(self, products, *, confirm_count=None, token=None, **extra):
        if token is None:
            token = self._calculate(products, **extra).data["preview_token"]
        body = self._body(
            products,
            preview_token=token,
            confirm_count=len(products) if confirm_count is None else confirm_count,
            **extra,
        )
        return self.client.post(reverse("products_admin:admin-pricing-publish"), body, format="json")

    def _prices(self, product: Product) -> dict[str, Decimal | None]:
        return {row.package_kind: row.price for row in product.files.filter(is_preview=False)}

    # -- access -----------------------------------------------------------------------------

    def test_customers_and_anonymous_visitors_are_refused(self, _exists) -> None:
        model = self._model("Chair")
        self._login(self.customer)
        self.assertEqual(self._list(tab="waiting").status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(self._calculate([model]).status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(
            self.client.post(
                reverse("products_admin:admin-pricing-hours"),
                {"items": [{"id": str(model.pk), "hours_spent": "5"}]},
                format="json",
            ).status_code,
            status.HTTP_403_FORBIDDEN,
        )
        self.client.credentials()
        self.assertEqual(self._list(tab="waiting").status_code, status.HTTP_401_UNAUTHORIZED)
        publish = self.client.post(
            reverse("products_admin:admin-pricing-publish"), self._body([model]), format="json"
        )
        self.assertEqual(publish.status_code, status.HTTP_401_UNAUTHORIZED)

    @override_settings(ADMIN_MFA_REQUIRED=True)
    def test_an_admin_without_the_authenticator_mark_is_refused(self, _exists) -> None:
        self._login(self.admin, mfa=False)
        refused = (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN)
        self.assertIn(self._list(tab="waiting").status_code, refused)
        model = self._model("Chair")
        self.assertIn(self._calculate([model]).status_code, refused)
        self.assertIn(
            self.client.post(
                reverse("products_admin:admin-pricing-publish"), self._body([model]), format="json"
            ).status_code,
            refused,
        )
        model.refresh_from_db()
        self.assertEqual(model.status, Product.Status.AWAITING_PRICE)

    # -- list and filters --------------------------------------------------------------------

    def test_tabs_list_waiting_and_live_paid_models_only(self, _exists) -> None:
        waiting = self._model("Waiting Chair")
        live = self._model("Live Chair", status_value=Product.Status.PUBLISHED, price="20.00")
        self._model("Free Chair", status_value=Product.Status.PUBLISHED, free=True, price="0")
        self._model("Free Waiting", free=True)
        self._model("In QA", status_value=Product.Status.PENDING_REVIEW)

        waiting_ids = {row["id"] for row in self._list(tab="waiting").data["results"]}
        live_ids = {row["id"] for row in self._list(tab="live").data["results"]}

        self.assertEqual(waiting_ids, {str(waiting.pk)})
        self.assertEqual(live_ids, {str(live.pk)})
        self.assertEqual(self._list(tab="other").status_code, status.HTTP_400_BAD_REQUEST)

    def test_filters_category_subcategory_search_and_batch(self, _exists) -> None:
        stool = self._model("Low Stool", batch="batch-1")
        chair = self._model("Mid Chair")
        sofa = self._model("High Sofa", category=self.furniture)
        lamp = self._model("Lamp", category=self.lighting, batch="batch-1")

        def ids(**params):
            response = self._list(tab="waiting", **params)
            self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
            return {row["id"] for row in response.data["results"]}

        # A main category includes its subcategories.
        self.assertEqual(ids(category_id=self.furniture.pk), {str(stool.pk), str(chair.pk), str(sofa.pk)})
        self.assertEqual(ids(subcategory_id=self.chairs.pk), {str(stool.pk), str(chair.pk)})
        self.assertEqual(ids(search="sofa"), {str(sofa.pk)})
        self.assertEqual(ids(search=sofa.sku.lower()), {str(sofa.pk)})
        self.assertEqual(ids(import_batch_id="batch-1"), {str(stool.pk), str(lamp.pk)})

    def test_the_list_shows_hours_polygons_and_each_package(self, _exists) -> None:
        self._model("Oak Chair", hours="12.5", kinds=("glb_only", "with_light_rig"), polygons=12_480)

        row = self._list(tab="waiting").data["results"][0]

        self.assertEqual((row["hours_spent"], row["polygon_count"]), ("12.50", 12_480))
        self.assertEqual([item["kind"] for item in row["packages"]], ["with_light_rig", "glb_only"])
        self.assertEqual({item["price"] for item in row["packages"]}, {None})

    def test_batches_lists_the_tab_upload_batches(self, _exists) -> None:
        self._model("A", batch="batch-old")
        self._model("B", batch="batch-new")
        self._model("Live", status_value=Product.Status.PUBLISHED, batch="batch-live", price="20.00")

        response = self.client.get(reverse("products_admin:admin-pricing-batches"), {"tab": "waiting"})

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["results"], ["batch-new", "batch-old"])

    # -- calculate ---------------------------------------------------------------------------

    def test_a_model_with_every_package_gets_five_prices_and_whole_file_none(self, _exists) -> None:
        # Whole File is the zip All variations delivers: nobody prices it.
        model = self._model("Chair", hours="10", kinds=PACKAGE_ORDER)  # base 10 x 20 = 200

        response = self._calculate([model])

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        row = response.data["rows"][0]
        self.assertEqual(
            {item["kind"]: item["price"] for item in row["packages"]},
            {
                "with_light_rig": "120.00",
                "without_light_rig": "100.00",
                "glb_only": "50.00",
                "3ds_max": "80.00",
                "environment": "60.00",
            },
        )
        self.assertEqual([item["kind"] for item in row["packages"]], list(SINGLE_KINDS))
        self.assertIsNone(ProductFile.objects.get(product=model, package_kind="whole").price)
        self.assertEqual(response.data["summary"], {"models": 1, "priced": 1, "errors": 0, "currency": "USD"})

    # -- Whole File beside one variation ------------------------------------------------------
    # A model with one variation and the Whole File zip (say 3ds Max + Whole File) has no All
    # variations line: its Whole File is sold on its own, at the base x the Whole File percent.

    def test_whole_file_beside_one_variation_is_the_base_times_its_percent(self, _exists) -> None:
        model = self._model("Max Chair", hours="10", kinds=("3ds_max", "whole"))  # base 10 x 20 = 200

        row = self._calculate([model], percents={**PERCENTS, "whole": "75"}).data["rows"][0]
        self.assertEqual(row["error"], "")
        self.assertEqual(
            [(item["kind"], item["price"]) for item in row["packages"]],
            [("3ds_max", "80.00"), ("whole", "150.00")],  # 200 x 40%; 200 x 75%
        )
        # The All variations discount plays no part in it.
        other = self._calculate([model], percents={**PERCENTS, "whole": "75"}, bundle_discount_percent="0")
        self.assertEqual({item["kind"]: item["price"] for item in other.data["rows"][0]["packages"]}["whole"], "150.00")

    def test_whole_file_beside_one_variation_needs_the_whole_file_percent(self, _exists) -> None:
        model = self._model("Max Chair", hours="10", kinds=("3ds_max", "whole"))
        full = self._model("Full Chair", hours="10", kinds=("with_light_rig", "glb_only", "whole"))

        rows = {row["id"]: row for row in self._calculate([model, full]).data["rows"]}

        self.assertEqual(rows[str(model.pk)]["error"], "Enter the Whole File percent.")
        self.assertEqual(rows[str(model.pk)]["packages"], [])
        # A model with two variations never prices its Whole File: All variations sells it.
        self.assertEqual(rows[str(full.pk)]["error"], "")

    def test_publishing_whole_file_beside_one_variation_prices_both(self, _exists) -> None:
        model = self._model("Max Chair", hours="10", kinds=("3ds_max", "whole"))

        response = self._publish([model], percents={**PERCENTS, "whole": "80"})

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual(response.data["published"], 1, response.data)
        model.refresh_from_db()
        self.assertEqual(model.status, Product.Status.PUBLISHED)
        self.assertEqual(self._prices(model), {"3ds_max": Decimal("80.00"), "whole": Decimal("160.00")})
        self.assertEqual(model.price, Decimal("80.00"))  # "From": the cheaper package

    def test_a_live_model_with_an_unpriced_whole_file_beside_one_variation_stays_valid(self, _exists) -> None:
        """Published before Whole File was sold beside one variation: until the admin prices it,
        its Whole File is simply not sold, and the model can still be saved."""
        from products.services import ProductService

        model = self._model("Max Chair", status_value=Product.Status.PUBLISHED, kinds=("3ds_max", "whole"))
        ProductFile.objects.filter(product=model, package_kind="3ds_max").update(price=Decimal("20.00"))

        ProductService._validate_publish_ready(model, require_sku=True)  # no error

        ProductFile.objects.filter(product=model, package_kind="3ds_max").update(price=None)
        with self.assertRaises(ProductError) as raised:
            ProductService._validate_publish_ready(model, require_sku=True)
        self.assertIn("price", raised.exception.errors)

    def test_a_model_is_priced_only_for_the_packages_it_has(self, _exists) -> None:
        full = self._model("Full", hours="10", kinds=PACKAGE_ORDER)
        partial = self._model("Partial", hours="5", kinds=("glb_only", "with_light_rig"))

        rows = {row["id"]: row for row in self._calculate([full, partial]).data["rows"]}

        self.assertEqual(len(rows[str(full.pk)]["packages"]), 5)
        self.assertEqual(
            {item["kind"]: item["price"] for item in rows[str(partial.pk)]["packages"]},
            {"glb_only": "25.00", "with_light_rig": "60.00"},  # base 5 x 20 = 100
        )

    def test_calculating_changes_nothing(self, _exists) -> None:
        model = self._model("Chair")

        self._calculate([model])

        self.assertEqual(self._prices(model), {"glb_only": None})
        self.assertFalse(ProductPriceChange.objects.exists())

    def test_prices_round_to_whole_dollars(self, _exists) -> None:
        model = self._model("Chair", hours="1.5", kinds=("glb_only", "with_light_rig"))
        body = self._body([model], rate="7")  # base 10.5; GLB 25% = 2.625; rig 60% = 6.3

        response = self.client.post(reverse("products_admin:admin-pricing-calculate"), body, format="json")

        prices = {item["kind"]: item["price"] for item in response.data["rows"][0]["packages"]}
        self.assertEqual(prices, {"glb_only": "3.00", "with_light_rig": "6.00"})

    def test_a_model_without_hours_has_an_error_and_the_others_are_priced(self, _exists) -> None:
        ready = self._model("Ready")
        no_hours = self._model("No Hours", hours=None)

        response = self._calculate([ready, no_hours])

        rows = {row["id"]: row for row in response.data["rows"]}
        self.assertEqual(rows[str(ready.pk)]["error"], "")
        self.assertIn("hours", rows[str(no_hours.pk)]["error"])
        self.assertEqual(rows[str(no_hours.pk)]["packages"], [])
        self.assertEqual(response.data["summary"]["errors"], 1)

    def test_a_package_that_rounds_below_the_minimum_is_an_error(self, _exists) -> None:
        model = self._model("Cheap", hours="1", kinds=("glb_only", "with_light_rig"))

        response = self.client.post(
            reverse("products_admin:admin-pricing-calculate"),
            self._body([model], rate="1"),  # base 1; GLB 25% = 0.25 -> 0
            format="json",
        )

        row = response.data["rows"][0]
        self.assertIn("GLB Only", row["error"])
        self.assertEqual(row["packages"], [])

    def test_only_waiting_paid_models_are_priced(self, _exists) -> None:
        live = self._model("Live", status_value=Product.Status.PUBLISHED, price="20.00")
        free = self._model("Free", free=True)

        rows = {row["id"]: row for row in self._calculate([live, free]).data["rows"]}

        self.assertIn("waiting for a price", rows[str(live.pk)]["error"])
        self.assertIn("Free", rows[str(free.pk)]["error"])

    def test_the_rate_and_percents_are_validated(self, _exists) -> None:
        model = self._model("Chair")
        url = reverse("products_admin:admin-pricing-calculate")
        bad_bodies = [
            self._body([model], rate="0"),
            self._body([model], rate="100001"),
            self._body([model], percents={**PERCENTS, "environment": "0"}),
            self._body([model], percents={**PERCENTS, "environment": "201"}),
            self._body([model], percents={key: value for key, value in PERCENTS.items() if key != "environment"}),
            self._body([model], percents={**PERCENTS, "whole": "0"}),
            self._body([model], percents={**PERCENTS, "bogus": "10"}),
            {**self._body([model]), "product_ids": []},
            {**self._body([model]), "product_ids": ["not-an-id"]},
        ]
        for body in bad_bodies:
            self.assertEqual(
                self.client.post(url, body, format="json").status_code, status.HTTP_400_BAD_REQUEST, body
            )

    def test_at_most_200_models_per_action(self, _exists) -> None:
        models = [self._model(f"M{index}") for index in range(3)]
        with patch("products.pricing.MAX_MODELS_PER_ACTION", 2), patch(
            "products.pricing_serializers.MAX_MODELS_PER_ACTION", 2
        ):
            response = self._calculate(models)
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    # -- hours -------------------------------------------------------------------------------

    def test_hours_can_be_set_and_cleared(self, _exists) -> None:
        model = self._model("Chair", hours=None)
        url = reverse("products_admin:admin-pricing-hours")

        response = self.client.post(
            url, {"items": [{"id": str(model.pk), "hours_spent": "7.5"}]}, format="json"
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual(response.data, {"models": 1, "changed": 1})
        model.refresh_from_db()
        self.assertEqual(model.hours_spent, Decimal("7.50"))

        again = self.client.post(
            url, {"items": [{"id": str(model.pk), "hours_spent": "7.5"}]}, format="json"
        )
        self.assertEqual(again.data["changed"], 0)
        cleared = self.client.post(
            url, {"items": [{"id": str(model.pk), "hours_spent": None}]}, format="json"
        )
        self.assertEqual(cleared.data["changed"], 1)
        model.refresh_from_db()
        self.assertIsNone(model.hours_spent)

    def test_bad_hours_are_refused(self, _exists) -> None:
        model = self._model("Chair")
        url = reverse("products_admin:admin-pricing-hours")
        for item in ({"hours_spent": "0"}, {"hours_spent": "-3"}, {"hours_spent": "abc"}):
            response = self.client.post(url, {"items": [{"id": str(model.pk), **item}]}, format="json")
            self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST, item)
        duplicate = self.client.post(
            url, {"items": [{"id": str(model.pk), "hours_spent": "1"}] * 2}, format="json"
        )
        self.assertEqual(duplicate.status_code, status.HTTP_400_BAD_REQUEST)

    # -- publish -----------------------------------------------------------------------------

    def test_publish_saves_the_prices_with_history_and_puts_the_model_on_the_store(self, _exists) -> None:
        full = self._model("Full", hours="10", kinds=PACKAGE_ORDER)
        partial = self._model("Partial", hours="5", kinds=("glb_only", "with_light_rig"))

        response = self._publish([full, partial])

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual((response.data["published"], response.data["failed"]), (2, 0))
        full.refresh_from_db()
        partial.refresh_from_db()
        self.assertEqual(full.status, Product.Status.PUBLISHED)
        self.assertEqual(self._prices(full)["with_light_rig"], Decimal("120.00"))
        self.assertEqual(self._prices(partial), {"glb_only": Decimal("25.00"), "with_light_rig": Decimal("60.00")})
        self.assertIsNone(self._prices(full)["whole"])
        # The model's own price is its cheapest package.
        self.assertEqual((full.price, partial.price), (Decimal("50.00"), Decimal("25.00")))
        changes = ProductPriceChange.objects.filter(batch_id=response.data["batch_id"])
        self.assertEqual(changes.count(), 7)  # five for Full, two for Partial
        self.assertTrue(all(c.source == "pricing_page" and c.changed_by == self.admin for c in changes))
        self.assertTrue(
            ActivityLog.objects.filter(
                action="pricing_publish", target_id=response.data["batch_id"]
            ).exists()
        )

    def test_a_model_that_cannot_be_priced_stays_waiting_and_the_others_go_live(self, _exists) -> None:
        ready = self._model("Ready")
        no_hours = self._model("No Hours", hours=None)

        response = self._publish([ready, no_hours])

        results = {row["id"]: row for row in response.data["results"]}
        self.assertTrue(results[str(ready.pk)]["published"])
        self.assertFalse(results[str(no_hours.pk)]["published"])
        self.assertIn("hours", results[str(no_hours.pk)]["reason"])
        no_hours.refresh_from_db()
        self.assertEqual(no_hours.status, Product.Status.AWAITING_PRICE)
        self.assertEqual(self._prices(no_hours), {"glb_only": None})

    def test_publish_is_refused_when_the_calculation_is_stale(self, _exists) -> None:
        model = self._model("Chair", hours="10")
        token = self._calculate([model]).data["preview_token"]
        Product.objects.filter(pk=model.pk).update(hours_spent=Decimal("11"))

        response = self._publish([model], token=token)

        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT)
        model.refresh_from_db()
        self.assertEqual(model.status, Product.Status.AWAITING_PRICE)
        self.assertEqual(self._prices(model), {"glb_only": None})

    def test_a_token_for_other_percents_is_refused(self, _exists) -> None:
        model = self._model("Chair")
        token = self._calculate([model]).data["preview_token"]

        response = self._publish(
            [model], token=token, percents={**PERCENTS, "environment": "90"}
        )

        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT)

    # -- All variations discount ------------------------------------------------------------

    def test_publish_saves_the_all_variations_discount_on_each_model(self, _exists) -> None:
        model = self._model("Chair", kinds=PACKAGE_ORDER)

        response = self._publish([model], bundle_discount_percent="40")

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        model.refresh_from_db()
        self.assertEqual(model.bundle_discount_percent, Decimal("40.00"))
        # The shop prices All variations with it: 120 + 100 + 50 + 80 + 60 = 410; 40% off = 246.
        self.client.credentials()
        bundle = self.client.get(
            reverse("products:product-detail", kwargs={"slug": model.slug})
        ).data["bundle"]
        self.assertEqual((bundle["discount_percent"], bundle["price"]), ("40", "246.00"))

    def test_publish_without_a_discount_keeps_the_default(self, _exists) -> None:
        model = self._model("Chair", kinds=PACKAGE_ORDER)

        self._publish([model])

        model.refresh_from_db()
        self.assertEqual(model.bundle_discount_percent, Decimal("25.00"))

    def test_a_zero_discount_turns_all_variations_off(self, _exists) -> None:
        model = self._model("Chair", kinds=PACKAGE_ORDER)

        self._publish([model], bundle_discount_percent="0")

        self.client.credentials()
        bundle = self.client.get(
            reverse("products:product-detail", kwargs={"slug": model.slug})
        ).data["bundle"]
        self.assertFalse(bundle["eligible"])

    def test_a_discount_out_of_range_is_refused(self, _exists) -> None:
        model = self._model("Chair")
        for value in ("-1", "90.01", "abc"):
            with self.subTest(value=value):
                response = self._calculate([model], bundle_discount_percent=value)
                self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST, response.data)

    def test_a_token_for_another_discount_is_refused(self, _exists) -> None:
        model = self._model("Chair")
        token = self._calculate([model], bundle_discount_percent="25").data["preview_token"]

        response = self._publish([model], token=token, bundle_discount_percent="30")

        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT)
        model.refresh_from_db()
        self.assertEqual(model.status, Product.Status.AWAITING_PRICE)

    def test_publish_needs_the_summary_confirmation(self, _exists) -> None:
        model = self._model("Chair")

        response = self._publish([model], confirm_count=2)

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        model.refresh_from_db()
        self.assertEqual(model.status, Product.Status.AWAITING_PRICE)

    def test_publish_replaces_a_stored_sale_with_the_new_price(self, _exists) -> None:
        model = self._model("Chair", hours="10")
        ProductFile.objects.filter(product=model).update(
            price=Decimal("500.00"),
            discount_price=Decimal("400.00"),
            discount_ends_at=timezone.now() + timedelta(days=3),
        )

        self._publish([model])

        package = model.files.get(is_preview=False)
        self.assertEqual(
            (package.price, package.discount_price, package.discount_ends_at),
            (Decimal("50.00"), None, None),  # 10 hours x 20 = 200; GLB Only 25%
        )

    def test_a_publish_check_that_fails_undoes_the_prices(self, _exists) -> None:
        model = self._model("Chair")

        with patch("products.pricing._publish_error", return_value="files: Package file missing."):
            response = self._publish([model])

        row = response.data["results"][0]
        self.assertFalse(row["published"])
        self.assertIn("Package file missing", row["reason"])
        model.refresh_from_db()
        self.assertEqual(model.status, Product.Status.AWAITING_PRICE)
        self.assertEqual(self._prices(model), {"glb_only": None})
        self.assertFalse(ProductPriceChange.objects.exists())

    def test_a_model_with_no_preview_and_no_360_can_be_published(self, _exists) -> None:
        model = self._model("No Preview")
        Product.objects.filter(pk=model.pk).update(preview_model="", spin_images=[])

        row = self._publish([model]).data["results"][0]

        self.assertTrue(row["published"], row)

    def test_a_published_model_appears_in_the_shop_at_its_price(self, _exists) -> None:
        model = self._model("Shop Chair", hours="1")  # base 20; GLB 25% = 5
        self._publish([model])
        self.client.credentials()

        response = self.client.get(reverse("products:product-detail", kwargs={"slug": model.slug}))

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["price"], "5.00")

    # -- single-zip models ---------------------------------------------------------------------
    # A model whose only zip is the Whole File zip is priced at the base price: hours x the rate,
    # with no percent. It is priced in the same calculation as the models with variations.

    def _single_body(self, products, rate: str = "12.5", **extra) -> dict:
        """Only the rate: what the page sends when every ticked model is a single zip."""
        return {
            "product_ids": [str(p.pk) for p in products],
            "rate": rate,
            **extra,
        }

    def _calculate_single(self, products, **kwargs):
        return self.client.post(
            reverse("products_admin:admin-pricing-calculate"), self._single_body(products, **kwargs), format="json"
        )

    def test_the_list_splits_single_zip_models_from_models_with_variations(self, _exists) -> None:
        lone = self._model("Lone Lamp", kinds=(SINGLE_ZIP_KIND,))
        full = self._model("Full Chair", kinds=("with_light_rig", "glb_only", SINGLE_ZIP_KIND))
        variation = self._model("Rig Chair", kinds=("with_light_rig",))

        def ids(**params):
            return {row["id"] for row in self._list(tab="waiting", **params).data["results"]}

        self.assertEqual(ids(kind="single_zip"), {str(lone.pk)})
        self.assertEqual(ids(kind="variations"), {str(full.pk), str(variation.pk)})
        self.assertEqual(ids(), {str(lone.pk), str(full.pk), str(variation.pk)})
        flags = {row["id"]: row["single_zip"] for row in self._list(tab="waiting").data["results"]}
        self.assertEqual(flags, {str(lone.pk): True, str(full.pk): False, str(variation.pk): False})

    def test_an_unknown_kind_is_refused(self, _exists) -> None:
        self.assertEqual(self._list(tab="waiting", kind="bogus").status_code, status.HTTP_400_BAD_REQUEST)

    def test_a_single_zip_is_priced_by_hours_times_the_multiplier(self, _exists) -> None:
        lone = self._model("Lone Lamp", hours="5", kinds=(SINGLE_ZIP_KIND,))  # 5 x 12.5 = 62.5

        response = self._calculate_single([lone])

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        row = response.data["rows"][0]
        self.assertEqual(row["error"], "")
        # Whole dollars, half up: 62.50 -> 63. No percent is involved.
        self.assertEqual([(item["kind"], item["price"]) for item in row["packages"]], [("whole", "63.00")])
        self.assertEqual(self._prices(lone), {"whole": None})  # calculating saves nothing

    def test_a_single_zip_ignores_the_percents(self, _exists) -> None:
        lone = self._model("Lone Lamp", hours="5", kinds=(SINGLE_ZIP_KIND,))  # 5 x 20 = 100
        row = self._calculate([lone], percents={**PERCENTS, "whole": "50"}).data["rows"][0]
        self.assertEqual(row["error"], "")
        self.assertEqual([(item["kind"], item["price"]) for item in row["packages"]], [("whole", "100.00")])

    def test_one_calculation_prices_every_kind_of_model(self, _exists) -> None:
        lone = self._model("Lone Lamp", hours="5", kinds=(SINGLE_ZIP_KIND,))  # base 100
        full = self._model("Full Chair", hours="5", kinds=("with_light_rig", "glb_only", SINGLE_ZIP_KIND))
        max_chair = self._model("Max Chair", hours="5", kinds=("3ds_max", SINGLE_ZIP_KIND))

        response = self._calculate([lone, full, max_chair], percents={**PERCENTS, "whole": "75"})

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        prices = {
            row["id"]: {item["kind"]: item["price"] for item in row["packages"]}
            for row in response.data["rows"]
        }
        self.assertEqual(response.data["summary"]["errors"], 0, response.data)
        self.assertEqual(prices[str(lone.pk)], {"whole": "100.00"})
        self.assertEqual(prices[str(full.pk)], {"with_light_rig": "60.00", "glb_only": "25.00"})
        self.assertEqual(prices[str(max_chair.pk)], {"3ds_max": "40.00", "whole": "75.00"})

    def test_a_model_with_variations_needs_the_percents(self, _exists) -> None:
        lone = self._model("Lone Lamp", kinds=(SINGLE_ZIP_KIND,))
        full = self._model("Full Chair", kinds=("with_light_rig", SINGLE_ZIP_KIND, "glb_only"))

        rows = {r["id"]: r for r in self._calculate_single([lone, full]).data["rows"]}

        self.assertEqual(rows[str(lone.pk)]["error"], "")
        self.assertIn("percent", rows[str(full.pk)]["error"])

    def test_publishing_a_single_zip_prices_its_zip_and_the_model_goes_live(self, _exists) -> None:
        lone = self._model("Lone Lamp", hours="4", kinds=(SINGLE_ZIP_KIND,))  # 4 x 20 = 80
        body = self._single_body([lone], rate="20", bundle_discount_percent="10")
        token = self.client.post(reverse("products_admin:admin-pricing-calculate"), body, format="json").data["preview_token"]

        response = self.client.post(
            reverse("products_admin:admin-pricing-publish"),
            {**body, "preview_token": token, "confirm_count": 1},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertTrue(response.data["results"][0]["published"], response.data)
        lone.refresh_from_db()
        self.assertEqual(self._prices(lone), {"whole": Decimal("80.00")})
        self.assertEqual((lone.status, lone.price), (Product.Status.PUBLISHED, Decimal("80.00")))
        change = ProductPriceChange.objects.get(product=lone)
        self.assertEqual((change.package_kind, change.new_price), ("whole", Decimal("80.00")))
        # A single zip has no All variations line: its discount is left as it was.
        self.assertEqual(lone.bundle_discount_percent, Decimal("25.00"))

    def test_a_calculation_without_percents_cannot_publish_with_them(self, _exists) -> None:
        lone = self._model("Lone Lamp", kinds=(SINGLE_ZIP_KIND,))
        token = self._calculate_single([lone]).data["preview_token"]
        body = {**self._body([lone]), "preview_token": token, "confirm_count": 1}  # now with percents
        response = self.client.post(reverse("products_admin:admin-pricing-publish"), body, format="json")
        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT)

    def test_a_single_zip_with_no_price_cannot_be_published_without_one(self, _exists) -> None:
        """A single-zip model's zip is its package: unlike Whole File with variations, it needs
        a price to go live."""
        from products.services import ProductService

        lone = self._model("Lone Lamp", kinds=(SINGLE_ZIP_KIND,))
        with self.assertRaises(ProductError) as raised:
            ProductService._validate_publish_ready(lone, require_sku=True)
        self.assertIn("price", raised.exception.errors)

    # -- live price edit ----------------------------------------------------------------------
    # On the Live models tab the admin types new prices for one model, in whole dollars. The
    # model stays on the store; each change is in the price history as a live price edit.

    def _live(self, name: str = "Live Chair", **kwargs) -> Product:
        kwargs.setdefault("kinds", ("with_light_rig", "glb_only"))
        kwargs.setdefault("price", "10.00")
        model = self._model(name, status_value=Product.Status.PUBLISHED, **kwargs)
        from products.packages import sync_summary_price

        sync_summary_price(model)
        return model

    def _edit(self, model: Product, prices: dict, expected: dict | None = None):
        if expected is None:
            current = self._prices(model)
            expected = {
                kind: (None if current.get(kind) is None else str(current[kind])) for kind in prices
            }
        return self.client.post(
            reverse("products_admin:admin-pricing-live-edit"),
            {"product_id": str(model.pk), "prices": prices, "expected": expected},
            format="json",
        )

    def test_a_live_price_edit_saves_the_price_and_the_model_stays_live(self, _exists) -> None:
        model = self._live()

        response = self._edit(model, {"glb_only": "7", "with_light_rig": "10"})

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        # The unchanged package is not reported or recorded.
        self.assertEqual(
            response.data["changed"],
            [
                {
                    "kind": "glb_only",
                    "label": "GLB Only",
                    "old_price": "10.00",
                    "price": "7.00",
                    "sale_price": None,
                }
            ],
        )
        model.refresh_from_db()
        self.assertEqual(
            self._prices(model), {"with_light_rig": Decimal("10.00"), "glb_only": Decimal("7.00")}
        )
        self.assertEqual(model.status, Product.Status.PUBLISHED)
        self.assertEqual(model.price, Decimal("7.00"))  # the "From" summary follows
        change = ProductPriceChange.objects.get(product=model, batch_id=response.data["batch_id"])
        self.assertEqual(
            (change.source, change.changed_by, change.package_kind, change.old_price, change.new_price),
            ("live_edit", self.admin, "glb_only", Decimal("10.00"), Decimal("7.00")),
        )
        self.assertTrue(
            ActivityLog.objects.filter(action="pricing_live_edit", target_id=str(model.pk)).exists()
        )

    def test_a_live_edit_that_changes_nothing_is_refused(self, _exists) -> None:
        model = self._live()
        response = self._edit(model, {"glb_only": "10"})
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(ProductPriceChange.objects.filter(product=model).exists())

    def test_live_prices_are_whole_dollars_from_1_to_the_maximum(self, _exists) -> None:
        model = self._live()
        for bad in ("7.50", "0.50", "0", "-3", "100001"):
            with self.subTest(price=bad):
                response = self._edit(model, {"glb_only": bad})
                self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST, response.data)
        self.assertEqual(self._edit(model, {"glb_only": "1"}).status_code, status.HTTP_200_OK)
        model.refresh_from_db()
        self.assertEqual(self._prices(model)["glb_only"], Decimal("1.00"))

    def test_only_live_paid_models_can_be_edited(self, _exists) -> None:
        waiting = self._model("Waiting Chair", price="10.00")
        free = self._model("Free Chair", status_value=Product.Status.PUBLISHED, free=True)
        for model in (waiting, free):
            with self.subTest(model=model.name):
                response = self._edit(model, {"glb_only": "20"}, {"glb_only": "10.00"})
                self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST, response.data)
        waiting.refresh_from_db()
        self.assertEqual(waiting.status, Product.Status.AWAITING_PRICE)
        self.assertEqual(self._prices(waiting)["glb_only"], Decimal("10.00"))

    def test_only_the_packages_the_model_sells_can_be_edited(self, _exists) -> None:
        # Two variations: All variations sells the Whole File zip, so it has no price of its own.
        model = self._live(kinds=("glb_only", "with_light_rig", SINGLE_ZIP_KIND))
        for kind in ("environment", SINGLE_ZIP_KIND, "nonsense"):
            with self.subTest(kind=kind):
                response = self._edit(model, {kind: "20"}, {kind: "10.00"})
                self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST, response.data)

    def test_whole_file_beside_one_variation_gets_its_first_price_here(self, _exists) -> None:
        # Published before Whole File was sold beside one variation: its Whole File has no price.
        model = self._live("Max Chair", kinds=("3ds_max", SINGLE_ZIP_KIND))
        ProductFile.objects.filter(product=model, package_kind=SINGLE_ZIP_KIND).update(price=None)
        response = self._edit(model, {SINGLE_ZIP_KIND: "30"}, {SINGLE_ZIP_KIND: None})
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        model.refresh_from_db()
        self.assertEqual(model.status, Product.Status.PUBLISHED)
        self.assertEqual(self._prices(model)[SINGLE_ZIP_KIND], Decimal("30.00"))

    def test_a_single_zip_model_edits_its_one_zip(self, _exists) -> None:
        lone = self._live("Lone Lamp", kinds=(SINGLE_ZIP_KIND,))
        response = self._edit(lone, {SINGLE_ZIP_KIND: "25"})
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        lone.refresh_from_db()
        self.assertEqual((lone.price, lone.status), (Decimal("25.00"), Product.Status.PUBLISHED))

    def test_a_stale_live_edit_is_refused_and_saves_nothing(self, _exists) -> None:
        model = self._live()
        response = self._edit(
            model, {"glb_only": "20", "with_light_rig": "30"}, {"glb_only": "10.00", "with_light_rig": "9.00"}
        )
        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT, response.data)
        self.assertEqual(
            self._prices(model), {"with_light_rig": Decimal("10.00"), "glb_only": Decimal("10.00")}
        )
        # "10" and "10.00" are the same price.
        self.assertEqual(
            self._edit(model, {"glb_only": "20"}, {"glb_only": "10"}).status_code, status.HTTP_200_OK
        )

    def test_the_seen_prices_must_match_the_edited_packages(self, _exists) -> None:
        model = self._live()
        response = self._edit(model, {"glb_only": "20"}, {"with_light_rig": "10.00"})
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST, response.data)

    def test_a_live_edit_replaces_a_stored_sale(self, _exists) -> None:
        model = self._live(kinds=("glb_only",))
        ProductFile.objects.filter(product=model).update(
            discount_price=Decimal("8.00"), discount_ends_at=timezone.now() + timedelta(days=3)
        )
        self.assertEqual(self._edit(model, {"glb_only": "12"}).status_code, status.HTTP_200_OK)
        package = model.files.get(is_preview=False)
        self.assertEqual(
            (package.price, package.discount_price, package.discount_ends_at),
            (Decimal("12.00"), None, None),
        )

    def test_a_model_with_an_update_in_qa_can_be_edited(self, _exists) -> None:
        model = self._live()
        Product.objects.filter(pk=model.pk).update(pending_update=True)
        self.assertEqual(self._edit(model, {"glb_only": "15"}).status_code, status.HTTP_200_OK)
        model.refresh_from_db()
        self.assertTrue(model.pending_update)

    def test_customers_cannot_edit_live_prices(self, _exists) -> None:
        model = self._live()
        self._login(self.customer)
        response = self._edit(model, {"glb_only": "20"}, {"glb_only": "10.00"})
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_the_shop_shows_the_edited_price(self, _exists) -> None:
        model = self._live(kinds=("glb_only",))
        self._edit(model, {"glb_only": "14"})
        self.client.credentials()
        response = self.client.get(reverse("products:product-detail", kwargs={"slug": model.slug}))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["price"], "14.00")


class PricingInputTests(SimpleTestCase):
    """The variation percents come all together or not at all; Whole File has its own."""

    def test_the_percents_sent_are_the_percents_kept(self) -> None:
        self.assertEqual(PricingInput.clean("20", {}).percents, {})
        self.assertEqual(set(PricingInput.clean("20", PERCENTS).percents), set(SINGLE_KINDS))
        self.assertEqual(
            set(PricingInput.clean("20", {**PERCENTS, "whole": "75"}).percents), {*SINGLE_KINDS, "whole"}
        )
        self.assertEqual(PricingInput.clean("20", {"whole": "75"}).percents, {"whole": Decimal("75.00")})

    def test_the_whole_file_percent_is_part_of_the_token(self) -> None:
        self.assertNotEqual(
            PricingInput.clean("20", {**PERCENTS, "whole": "75"}).canonical(),
            PricingInput.clean("20", {**PERCENTS, "whole": "80"}).canonical(),
        )
        self.assertNotEqual(PricingInput.clean("20", PERCENTS).canonical(), PricingInput.clean("20", {}).canonical())

    def test_some_variation_percents_or_an_unknown_package_are_refused(self) -> None:
        with self.assertRaises(ProductError):
            PricingInput.clean("20", {"glb_only": "25"})
        with self.assertRaises(ProductError):
            PricingInput.clean("20", {**PERCENTS, "bogus": "10"})
        with self.assertRaises(ProductError):
            PricingInput.clean("20", {**PERCENTS, "whole": "201"})

    def test_a_discount_that_is_not_a_number_is_refused_not_a_crash(self) -> None:
        for value in ("NaN", "-NaN", "sNaN", "Infinity", "-Infinity"):
            with self.subTest(value=value):
                with self.assertRaises(ProductError) as caught:
                    PricingInput.clean("20", PERCENTS, bundle_discount=value)
                self.assertEqual(caught.exception.field, "bundle_discount_percent")
