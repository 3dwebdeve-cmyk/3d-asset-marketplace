"""Sale campaigns (docs/SALES_PIPELINE.md): whole-dollar sale prices written on the packages with
the sale's start and end, one open sale per model, the percent and start locked once running."""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal
from io import StringIO

from django.core.cache import cache
from django.core.management import call_command
from django.db import connection
from django.test import SimpleTestCase
from django.test.utils import CaptureQueriesContext
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import ActivityLog, Role, User
from categories.models import Category
from products.errors import ProductError
from products.models import Product, ProductFile, ProductPriceChange, Sale, SaleItem
from products.packages import sync_summary_price
from products.sales import clean_percent, sale_price

PASSWORD = "Sales-Strong-Pass-2026!"


class SalePriceTests(SimpleTestCase):
    def test_sale_prices_round_to_whole_dollars(self) -> None:
        self.assertEqual(sale_price(Decimal("18.00"), 20), Decimal("14.00"))  # 14.40
        self.assertEqual(sale_price(Decimal("45.00"), 25), Decimal("34.00"))  # 33.75
        self.assertEqual(sale_price(Decimal("10.00"), 90), Decimal("1.00"))

    def test_no_discount_after_rounding_means_no_sale_price(self) -> None:
        self.assertIsNone(sale_price(Decimal("5.00"), 5))  # 4.75 -> 5
        self.assertIsNone(sale_price(Decimal("1.00"), 50))  # 0.50 -> 1
        self.assertIsNone(sale_price(None, 20))

    def test_the_percent_is_whole_from_1_to_90_and_over_50_is_typed_again(self) -> None:
        for bad in (0, 91, "abc", "12.5", None):
            with self.subTest(percent=bad), self.assertRaises(ProductError):
                clean_percent(bad)
        self.assertEqual(clean_percent(50), 50)
        with self.assertRaises(ProductError):
            clean_percent(60)
        with self.assertRaises(ProductError):
            clean_percent(60, "61")
        self.assertEqual(clean_percent(60, "60"), 60)


class SalesApiTests(APITestCase):
    def setUp(self) -> None:
        cache.clear()
        self.admin = User.objects.create_user(
            email="sales-admin@example.com",
            full_name="Sales Admin",
            password=PASSWORD,
            role=Role.objects.get(role_name="Administrator"),
            email_verified=True,
        )
        self.customer = User.objects.create_user(
            email="sales-customer@example.com",
            full_name="Customer",
            password=PASSWORD,
            role=Role.objects.get(role_name="Customer"),
            email_verified=True,
        )
        self.chairs = Category.objects.create(name="Chairs", slug="chairs")
        self._sku = 0
        self._login(self.admin)

    # -- helpers -----------------------------------------------------------------------------

    def _login(self, user: User) -> None:
        from accounts.services import AuthenticationService

        access = AuthenticationService.build_tokens(user, mfa=True)["access"]
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")

    def _model(
        self,
        name: str,
        prices: dict[str, str] | None = None,
        *,
        status_value: str = Product.Status.PUBLISHED,
        free: bool = False,
    ) -> Product:
        prices = prices or {"with_light_rig": "18.00", "glb_only": "45.00"}
        self._sku += 1
        sku = f"SAL-{self._sku:06d}"
        product = Product.objects.create(
            category=self.chairs,
            name=name,
            slug=f"{name.lower().replace(' ', '-')}-{self._sku}",
            sku=sku,
            price=Decimal("0.00"),
            preview_model="https://cdn.example.com/preview.glb",
            status=status_value,
        )
        folder = "free-models" if free else "models"
        for kind, price in prices.items():
            ProductFile.objects.create(
                product=product,
                file_name=f"{sku}_{kind}.zip",
                file_format="zip",
                file_size=100,
                storage_path=f"{folder}/{sku}/{sku}_{kind}.zip",
                package_kind=kind,
                price=Decimal(price),
            )
        sync_summary_price(product)
        return product

    def _sales(self, products: list[Product]) -> dict[str, tuple]:
        """Each package's (sale price, starts, ends) by product name and kind."""
        return {
            f"{row.product.name}/{row.package_kind}": (
                row.discount_price,
                row.discount_starts_at,
                row.discount_ends_at,
            )
            for row in ProductFile.objects.filter(product__in=products, is_preview=False).select_related("product")
        }

    def _preview(self, products, percent=20):
        return self.client.post(
            reverse("products_admin:admin-sales-preview"),
            {"product_ids": [str(p.pk) for p in products], "percent": percent},
            format="json",
        )

    def _create(
        self,
        products,
        *,
        percent=20,
        name="Christmas Sale",
        starts=None,
        ends=None,
        token=None,
        **extra,
    ):
        now = timezone.now()
        starts = starts or now - timedelta(minutes=1)
        ends = ends or now + timedelta(days=7)
        if token is None:
            token = self._preview(products, percent).data["preview_token"]
        body = {
            "name": name,
            "percent": percent,
            "starts_at": starts.isoformat(),
            "ends_at": ends.isoformat(),
            "product_ids": [str(p.pk) for p in products],
            "preview_token": token,
            **extra,
        }
        return self.client.post(reverse("products_admin:admin-sales"), body, format="json")

    def _url(self, name: str, sale_id: str) -> str:
        return reverse(f"products_admin:{name}", args=[sale_id])

    # -- access ------------------------------------------------------------------------------

    def test_customers_are_refused(self) -> None:
        model = self._model("Chair")
        self._login(self.customer)
        self.assertEqual(self._preview([model]).status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(
            self.client.get(reverse("products_admin:admin-sales")).status_code,
            status.HTTP_403_FORBIDDEN,
        )

    # -- preview -----------------------------------------------------------------------------

    def test_the_preview_shows_each_sale_price_and_why_a_model_cannot_join(self) -> None:
        chair = self._model("Chair")
        cheap = self._model("Cheap Lamp", {"glb_only": "5.00"})
        free = self._model("Free Lamp", {"glb_only": "0.00"}, free=True)
        waiting = self._model("Waiting Desk", status_value=Product.Status.AWAITING_PRICE)

        response = self._preview([chair, cheap, free, waiting], percent=5)

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        rows = {row["name"]: row for row in response.data["rows"]}
        self.assertEqual(
            [(p["kind"], p["price"], p["sale_price"]) for p in rows["Chair"]["packages"]],
            [("with_light_rig", "18.00", "17.00"), ("glb_only", "45.00", "43.00")],
        )
        self.assertIn("No price gets a discount", rows["Cheap Lamp"]["error"])
        self.assertIn("Free models", rows["Free Lamp"]["error"])
        self.assertIn("Only live models", rows["Waiting Desk"]["error"])
        self.assertEqual(response.data["summary"]["ok"], 1)
        self.assertFalse(Sale.objects.exists())

    # -- create ------------------------------------------------------------------------------

    def test_a_running_sale_puts_the_sale_prices_on_the_store(self) -> None:
        chair = self._model("Chair")

        response = self._create([chair])

        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        sale = Sale.objects.get()
        self.assertEqual((sale.name, sale.percent, sale.status()), ("Christmas Sale", 20, "running"))
        self.assertEqual(response.data["added"], [str(chair.pk)])
        packages = {row.package_kind: row for row in chair.files.filter(is_preview=False)}
        self.assertEqual(packages["with_light_rig"].active_discount_price(), Decimal("14.00"))
        self.assertEqual(packages["glb_only"].active_discount_price(), Decimal("36.00"))
        self.assertEqual(packages["glb_only"].discount_ends_at, sale.ends_at)
        chair.refresh_from_db()
        self.assertEqual(chair.sale, sale)
        self.assertEqual(chair.active_discount_price(), Decimal("14.00"))  # the "From" summary
        changes = ProductPriceChange.objects.filter(product=chair, batch_id=f"sale-{sale.pk}")
        self.assertEqual(changes.count(), 2)
        self.assertTrue(all(c.source == "sale" and c.changed_by == self.admin for c in changes))
        self.assertTrue(ActivityLog.objects.filter(action="sale_create", target_id=str(sale.pk)).exists())

        self.client.credentials()
        shop = self.client.get(reverse("products:product-detail", kwargs={"slug": chair.slug}))
        self.assertEqual(shop.data["discount_price"], "14.00")

    def test_a_scheduled_sale_is_not_charged_before_its_start(self) -> None:
        chair = self._model("Chair")
        start = timezone.now() + timedelta(days=2)

        response = self._create([chair], starts=start, ends=start + timedelta(days=5))

        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.assertEqual(response.data["sale"]["status"], "scheduled")
        package = chair.files.get(package_kind="glb_only")
        self.assertEqual(package.discount_price, Decimal("36.00"))
        self.assertIsNone(package.active_discount_price())
        self.assertEqual(package.active_discount_price(start + timedelta(seconds=1)), Decimal("36.00"))
        self.assertIsNone(package.active_discount_price(start + timedelta(days=5)))
        self.client.credentials()
        shop = self.client.get(reverse("products:product-detail", kwargs={"slug": chair.slug}))
        self.assertIsNone(shop.data["discount_price"])

    def test_only_the_packages_that_get_a_discount_are_on_sale(self) -> None:
        mixed = self._model("Mixed", {"with_light_rig": "5.00", "glb_only": "45.00"})
        self.assertEqual(self._create([mixed], percent=5).status_code, status.HTTP_201_CREATED)
        sales = self._sales([mixed])
        self.assertIsNone(sales["Mixed/with_light_rig"][0])  # 4.75 rounds back to 5
        self.assertEqual(sales["Mixed/glb_only"][0], Decimal("43.00"))

    def test_a_stale_preview_is_refused_and_creates_nothing(self) -> None:
        chair = self._model("Chair")
        token = self._preview([chair]).data["preview_token"]
        ProductFile.objects.filter(product=chair, package_kind="glb_only").update(price=Decimal("50.00"))

        response = self._create([chair], token=token)

        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT, response.data)
        self.assertFalse(Sale.objects.exists())

    def test_over_50_percent_needs_the_percent_typed_again(self) -> None:
        chair = self._model("Chair")
        self.assertEqual(self._create([chair], percent=60).status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(
            self._create([chair], percent=60, confirm_percent="60").status_code,
            status.HTTP_201_CREATED,
        )

    def test_bad_times_are_refused(self) -> None:
        chair = self._model("Chair")
        now = timezone.now()
        cases = {
            "end before start": {"starts": now + timedelta(days=2), "ends": now + timedelta(days=1)},
            "longer than a year": {"ends": now + timedelta(days=400)},
        }
        for label, times in cases.items():
            with self.subTest(label):
                self.assertEqual(self._create([chair], **times).status_code, status.HTTP_400_BAD_REQUEST)
        naive = self.client.post(
            reverse("products_admin:admin-sales"),
            {
                "name": "Sale",
                "percent": 20,
                "starts_at": "2026-12-20T00:00:00",
                "ends_at": "2026-12-25T00:00:00",
                "product_ids": [str(chair.pk)],
                "preview_token": "a" * 64,
            },
            format="json",
        )
        self.assertEqual(naive.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("starts_at", naive.data)
        self.assertFalse(Sale.objects.exists())

    def test_a_model_is_in_one_open_sale_at_a_time(self) -> None:
        chair, desk = self._model("Chair"), self._model("Desk")
        self._create([chair], name="Annual Sale")

        response = self._create([chair, desk], name="Christmas Sale", percent=30)

        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.assertEqual(response.data["added"], [str(desk.pk)])
        self.assertIn("Annual Sale", response.data["skipped"][0]["reason"])
        alone = self._create([chair], name="Another Sale")
        self.assertEqual(alone.status_code, status.HTTP_400_BAD_REQUEST)

    # -- edit --------------------------------------------------------------------------------

    def test_a_running_sale_can_change_its_name_and_end_but_not_its_percent_or_start(self) -> None:
        chair = self._model("Chair")
        sale_id = self._create([chair]).data["sale"]["id"]
        url = self._url("admin-sale-detail", sale_id)
        new_end = timezone.now() + timedelta(days=10)

        response = self.client.patch(
            url, {"name": "Big Christmas Sale", "ends_at": new_end.isoformat()}, format="json"
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual(response.data["name"], "Big Christmas Sale")
        self.assertEqual(chair.files.get(package_kind="glb_only").discount_ends_at, new_end)
        self.assertEqual(
            self.client.patch(url, {"percent": 30}, format="json").status_code,
            status.HTTP_400_BAD_REQUEST,
        )
        later = (timezone.now() + timedelta(days=1)).isoformat()
        self.assertEqual(
            self.client.patch(url, {"starts_at": later}, format="json").status_code,
            status.HTTP_400_BAD_REQUEST,
        )
        past = (timezone.now() - timedelta(minutes=1)).isoformat()
        self.assertEqual(
            self.client.patch(url, {"ends_at": past}, format="json").status_code,
            status.HTTP_400_BAD_REQUEST,
        )

    def test_a_scheduled_sale_can_change_its_percent_and_the_prices_follow(self) -> None:
        chair = self._model("Chair")
        start = timezone.now() + timedelta(days=1)
        sale_id = self._create([chair], starts=start, ends=start + timedelta(days=3)).data["sale"]["id"]

        response = self.client.patch(
            self._url("admin-sale-detail", sale_id), {"percent": 50}, format="json"
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual(chair.files.get(package_kind="glb_only").discount_price, Decimal("23.00"))  # 22.5

    def test_models_can_be_added_and_removed_while_the_sale_runs(self) -> None:
        chair, desk = self._model("Chair"), self._model("Desk")
        sale_id = self._create([chair]).data["sale"]["id"]

        added = self.client.post(
            self._url("admin-sale-add-models", sale_id), {"product_ids": [str(desk.pk)]}, format="json"
        )
        self.assertEqual(added.status_code, status.HTTP_200_OK, added.data)
        self.assertEqual(desk.files.get(package_kind="glb_only").active_discount_price(), Decimal("36.00"))

        removed = self.client.post(
            self._url("admin-sale-remove-models", sale_id), {"product_ids": [str(chair.pk)]}, format="json"
        )
        self.assertEqual(removed.status_code, status.HTTP_200_OK, removed.data)
        self.assertEqual(
            self._sales([chair]), {"Chair/with_light_rig": (None, None, None), "Chair/glb_only": (None, None, None)}
        )
        self.assertIsNotNone(SaleItem.objects.get(product=chair).removed_at)
        # Removed: free to join another sale.
        self.assertEqual(self._create([chair], name="Other Sale").status_code, status.HTTP_201_CREATED)

        detail = self.client.get(self._url("admin-sale-detail", sale_id))
        self.assertEqual([row["name"] for row in detail.data["items"]], ["Desk"])
        self.assertEqual(detail.data["models"], 1)

    def test_end_now_stops_a_running_sale_and_it_cannot_change_after(self) -> None:
        chair = self._model("Chair")
        sale_id = self._create([chair]).data["sale"]["id"]

        self.assertEqual(
            self.client.post(self._url("admin-sale-cancel", sale_id)).status_code,
            status.HTTP_400_BAD_REQUEST,
        )
        response = self.client.post(self._url("admin-sale-end", sale_id))

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual(response.data["status"], "ended")
        self.assertIsNone(chair.files.get(package_kind="glb_only").active_discount_price())
        chair.refresh_from_db()
        self.assertIsNone(chair.sale)
        self.assertEqual(
            self.client.patch(self._url("admin-sale-detail", sale_id), {"name": "X Sale"}, format="json").status_code,
            status.HTTP_400_BAD_REQUEST,
        )
        # The ended sale still lists its models as history.
        self.assertEqual(self.client.get(self._url("admin-sale-detail", sale_id)).data["models"], 1)

    def test_cancel_drops_a_scheduled_sale(self) -> None:
        chair = self._model("Chair")
        start = timezone.now() + timedelta(days=1)
        sale_id = self._create([chair], starts=start, ends=start + timedelta(days=1)).data["sale"]["id"]

        self.assertEqual(
            self.client.post(self._url("admin-sale-end", sale_id)).status_code,
            status.HTTP_400_BAD_REQUEST,
        )
        response = self.client.post(self._url("admin-sale-cancel", sale_id))

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual(response.data["status"], "cancelled")
        self.assertEqual(chair.files.get(package_kind="glb_only").discount_price, None)

    def test_the_list_shows_every_sale_with_its_status_and_model_count(self) -> None:
        chair, desk = self._model("Chair"), self._model("Desk")
        self._create([chair, desk], name="Annual Sale")
        start = timezone.now() + timedelta(days=20)
        self._create([self._model("Lamp")], name="Christmas Sale", starts=start, ends=start + timedelta(days=5))

        response = self.client.get(reverse("products_admin:admin-sales"))

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        rows = {row["name"]: row for row in response.data["results"]}
        self.assertEqual((rows["Annual Sale"]["status"], rows["Annual Sale"]["models"]), ("running", 2))
        self.assertEqual(rows["Christmas Sale"]["status"], "scheduled")

    # -- with the rest of the store ----------------------------------------------------------

    def test_the_pricing_list_shows_the_sale_a_model_is_in(self) -> None:
        chair = self._model("Chair")
        self._create([chair], name="Annual Sale")
        response = self.client.get(reverse("products_admin:admin-pricing"), {"tab": "live"})
        row = response.data["results"][0]
        self.assertEqual((row["sale"]["name"], row["sale"]["percent"]), ("Annual Sale", 20))

    def test_a_live_price_edit_during_a_sale_keeps_the_sale_percent(self) -> None:
        chair = self._model("Chair")
        self._create([chair])

        response = self.client.post(
            reverse("products_admin:admin-pricing-live-edit"),
            {"product_id": str(chair.pk), "prices": {"glb_only": "50"}, "expected": {"glb_only": "45.00"}},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual(response.data["changed"][0]["sale_price"], "40.00")
        self.assertEqual(chair.files.get(package_kind="glb_only").active_discount_price(), Decimal("40.00"))

    def test_the_maintenance_loop_clears_an_ended_sale(self) -> None:
        chair = self._model("Chair")
        sale_id = self._create([chair]).data["sale"]["id"]
        past = timezone.now() - timedelta(seconds=1)
        Sale.objects.filter(pk=sale_id).update(ends_at=past)
        ProductFile.objects.filter(product=chair).update(discount_ends_at=past)
        Product.objects.filter(pk=chair.pk).update(discount_ends_at=past)

        call_command("end_expired_discounts", stdout=StringIO())

        self.assertEqual(
            self._sales([chair]), {"Chair/with_light_rig": (None, None, None), "Chair/glb_only": (None, None, None)}
        )
        chair.refresh_from_db()
        self.assertIsNone(chair.sale)

    # -- public ------------------------------------------------------------------------------

    def test_buyers_see_the_running_sale_name_on_the_product(self) -> None:
        chair = self._model("Chair")
        start = timezone.now() + timedelta(days=1)
        lamp = self._model("Lamp")
        self._create([chair], name="Annual Sale")
        self._create([lamp], name="Christmas Sale", starts=start, ends=start + timedelta(days=2))
        self.client.credentials()

        detail = self.client.get(reverse("products:product-detail", kwargs={"slug": chair.slug}))
        self.assertEqual((detail.data["sale"]["name"], detail.data["sale"]["percent"]), ("Annual Sale", 20))
        listing = self.client.get(reverse("products:product-list"))
        sales = {row["name"]: row["sale"] for row in listing.data["results"]}
        self.assertEqual(sales["Chair"]["name"], "Annual Sale")
        self.assertIsNone(sales["Lamp"])  # scheduled: not shown before it starts

    def test_the_product_list_does_not_query_each_sale(self) -> None:
        self._create([self._model("Chair")], name="Annual Sale")
        self.client.credentials()
        url = reverse("products:product-list")
        with CaptureQueriesContext(connection) as one:
            self.client.get(url)
        self._login(self.admin)
        self._create([self._model("Desk"), self._model("Bench")], name="Other Sale")
        self.client.credentials()
        with CaptureQueriesContext(connection) as three:
            response = self.client.get(url)
        self.assertEqual(len(response.data["results"]), 3)
        self.assertEqual(len(three), len(one))

    def test_the_public_sale_list_shows_running_sales_with_models_only(self) -> None:
        chair, desk = self._model("Chair"), self._model("Desk")
        self._create([chair, desk], name="Annual Sale")
        start = timezone.now() + timedelta(days=1)
        self._create([self._model("Lamp")], name="Christmas Sale", starts=start, ends=start + timedelta(days=2))
        empty_id = self._create([self._model("Stool")], name="Empty Sale").data["sale"]["id"]
        self.client.post(
            self._url("admin-sale-remove-models", empty_id),
            {"product_ids": [str(Product.objects.get(name="Stool").pk)]},
            format="json",
        )
        self.client.credentials()

        response = self.client.get(reverse("sales:sale-list"))

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(
            [(row["name"], row["percent"], row["models"]) for row in response.data["results"]],
            [("Annual Sale", 20, 2)],
        )

    def test_a_running_sale_lists_its_models_as_product_cards(self) -> None:
        chair, desk = self._model("Chair"), self._model("Desk")
        sale_id = self._create([chair, desk], name="Annual Sale").data["sale"]["id"]
        start = timezone.now() + timedelta(days=1)
        later_id = self._create([self._model("Lamp")], starts=start, ends=start + timedelta(days=2)).data["sale"]["id"]
        self.client.credentials()

        response = self.client.get(reverse("sales:sale-models", args=[sale_id]))

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(sorted(row["name"] for row in response.data["results"]), ["Chair", "Desk"])
        self.assertEqual(response.data["results"][0]["discount_price"], "14.00")
        self.assertEqual(
            self.client.get(reverse("sales:sale-models", args=[later_id])).status_code,
            status.HTTP_404_NOT_FOUND,
        )

    def test_the_public_sale_lists_are_never_served_stale(self) -> None:
        """A cached empty list would hide a sale that just started (banner and /sales)."""
        sale_id = self._create([self._model("Chair")], name="Annual Sale").data["sale"]["id"]
        self.client.credentials()
        for url in (reverse("sales:sale-list"), reverse("sales:sale-models", args=[sale_id])):
            with self.subTest(url=url):
                response = self.client.get(url)
                self.assertEqual(response["Cache-Control"], "public, no-cache")
                self.assertTrue(response.has_header("ETag"))
        # Product pages keep the short catalog cache.
        listing = self.client.get(reverse("products:product-list"))
        self.assertIn("max-age=30", listing["Cache-Control"])
