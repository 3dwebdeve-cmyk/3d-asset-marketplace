"""Made free (products.free_switch): an administrator makes a live paid model free, now or from a
later time, and it stays free until made paid again. Its zip stays in the private bucket and is
handed out through a short signed link, with no sign-in."""

from __future__ import annotations

from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.core.cache import cache
from django.http import FileResponse
from django.test import override_settings
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import Role, User
from categories.models import Category
from products import sales
from products.models import Product, ProductFile, ProductPriceChange, SaleItem
from products.packages import sync_summary_price
from products.testing import SINGLE_ZIP_KIND

PASSWORD = "Made-Free-Strong-Pass-2026!"
SIGNED = {"download_url": "https://r2.example.com/signed?sig=abc", "expires_in": 120, "file_name": "x.zip"}


class MadeFreeTestBase(APITestCase):
    def setUp(self) -> None:
        cache.clear()
        self.admin = User.objects.create_user(
            email="free-admin@example.com",
            full_name="Free Admin",
            password=PASSWORD,
            role=Role.objects.get(role_name="Administrator"),
            email_verified=True,
        )
        self.customer = User.objects.create_user(
            email="free-customer@example.com",
            full_name="Customer",
            password=PASSWORD,
            role=Role.objects.get(role_name="Customer"),
            email_verified=True,
        )
        self.category = Category.objects.create(name="Chairs", slug="chairs", is_active=True)
        self._sku = 0

    def login(self, user: User, *, mfa: bool = True) -> None:
        from accounts.services import AuthenticationService

        access = AuthenticationService.build_tokens(user, mfa=mfa)["access"]
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")

    def model(
        self,
        name: str = "Oak Chair",
        *,
        price: str = "12.00",
        free_upload: bool = False,
        status_value: str = Product.Status.PUBLISHED,
    ) -> Product:
        self._sku += 1
        sku = f"MDL-{self._sku:06d}"
        product = Product.objects.create(
            category=self.category,
            name=name,
            slug=f"{name.lower().replace(' ', '-')}-{self._sku}",
            sku=sku,
            price=Decimal("0.00"),
            status=status_value,
        )
        folder = "free-models" if free_upload else "models"
        ProductFile.objects.create(
            product=product,
            file_name=f"{sku}_whole.zip",
            file_format="zip",
            file_size=100,
            storage_path=f"{folder}/{sku}/{sku}_whole.zip",
            package_kind=SINGLE_ZIP_KIND,
            price=Decimal("0.00") if free_upload else Decimal(price),
        )
        sync_summary_price(product)
        product.refresh_from_db()
        return product

    def make_free(self, *products: Product, free_from: str | None = None):
        body: dict = {"product_ids": [str(product.pk) for product in products]}
        if free_from is not None:
            body["free_from"] = free_from
        return self.client.post(reverse("products_admin:admin-pricing-make-free"), body, format="json")

    def make_paid(self, *products: Product):
        return self.client.post(
            reverse("products_admin:admin-pricing-make-paid"),
            {"product_ids": [str(product.pk) for product in products]},
            format="json",
        )

    def public(self, product: Product) -> dict:
        response = self.client.get(reverse("products:product-detail", kwargs={"slug": product.slug}))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        return response.data

    def free_download(self, product: Product, **params):
        return self.client.get(
            reverse("products:product-free-download", kwargs={"slug": product.slug}), params
        )


class MakeFreeApiTests(MadeFreeTestBase):
    def setUp(self) -> None:
        super().setUp()
        self.login(self.admin)

    def test_making_a_model_free_keeps_its_price_and_shows_it_free(self) -> None:
        chair = self.model()

        response = self.make_free(chair)

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        chair.refresh_from_db()
        self.assertIsNotNone(chair.free_from)
        self.assertTrue(chair.is_free)
        # The stored price stays for when it is made paid again.
        self.assertEqual(chair.price, Decimal("12.00"))
        self.client.credentials()
        self.assertTrue(self.public(chair)["is_free"])

    def test_the_price_history_records_both_changes(self) -> None:
        chair = self.model()

        self.make_free(chair)
        self.make_paid(chair)

        rows = list(ProductPriceChange.objects.filter(product=chair).order_by("created_at"))
        self.assertEqual(
            [(row.source, row.old_price, row.new_price, row.changed_by_id) for row in rows],
            [
                ("made_free", Decimal("12.00"), Decimal("0.00"), self.admin.pk),
                ("made_paid", Decimal("0.00"), Decimal("12.00"), self.admin.pk),
            ],
        )
        self.assertIsNone(rows[0].takes_effect_at)

    def test_making_it_paid_again_restores_the_price(self) -> None:
        chair = self.model()
        self.make_free(chair)

        response = self.make_paid(chair)

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        chair.refresh_from_db()
        self.assertIsNone(chair.free_from)
        self.assertFalse(chair.is_free)
        self.assertEqual(chair.effective_price(), Decimal("12.00"))

    def test_a_later_time_makes_it_free_only_from_then(self) -> None:
        chair = self.model()
        later = timezone.now() + timedelta(days=2)

        response = self.make_free(chair, free_from=later.isoformat())

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        chair.refresh_from_db()
        self.assertFalse(chair.is_free)
        self.assertTrue(chair.is_made_free(later + timedelta(seconds=1)))
        row = ProductPriceChange.objects.get(product=chair)
        self.assertEqual(row.takes_effect_at, chair.free_from)
        # Scheduled again: the new time replaces the old one.
        sooner = timezone.now() + timedelta(days=1)
        self.assertEqual(self.make_free(chair, free_from=sooner.isoformat()).status_code, 200)
        chair.refresh_from_db()
        self.assertEqual(chair.free_from, sooner)

    def test_making_a_scheduled_model_paid_cancels_it(self) -> None:
        chair = self.model()
        self.make_free(chair, free_from=(timezone.now() + timedelta(days=2)).isoformat())

        self.assertEqual(self.make_paid(chair).status_code, status.HTTP_200_OK)

        chair.refresh_from_db()
        self.assertIsNone(chair.free_from)
        row = ProductPriceChange.objects.filter(product=chair, source="made_paid").get()
        # It never stopped costing its price.
        self.assertEqual((row.old_price, row.new_price), (Decimal("12.00"), Decimal("12.00")))

    def test_bad_times_are_refused(self) -> None:
        chair = self.model()
        cases = {
            (timezone.now() - timedelta(hours=2)).isoformat(): "has not passed",
            (timezone.now() + timedelta(days=400)).isoformat(): "within a year",
            "2026-12-20T00:00:00": "time zone",
        }
        for value, message in cases.items():
            response = self.make_free(chair, free_from=value)
            self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST, value)
            self.assertIn(message, str(response.data))
        chair.refresh_from_db()
        self.assertIsNone(chair.free_from)

    def test_models_that_cannot_be_made_free_are_refused_and_nothing_changes(self) -> None:
        chair = self.model("Oak Chair")
        cases = [
            (self.model("Free Lamp", free_upload=True), "free upload already"),
            (self.model("Waiting Desk", status_value=Product.Status.AWAITING_PRICE), "Only live models"),
        ]
        for other, message in cases:
            response = self.make_free(chair, other)
            self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
            self.assertIn(message, str(response.data))
            self.assertIn(other.name, str(response.data))
        chair.refresh_from_db()
        self.assertIsNone(chair.free_from)

        self.make_free(chair)
        again = self.make_free(chair)
        self.assertEqual(again.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("free already", str(again.data))

    def test_a_model_that_was_not_made_free_cannot_be_made_paid(self) -> None:
        response = self.make_paid(self.model())

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("was not made free", str(response.data))

    def test_making_free_takes_the_model_off_its_sale(self) -> None:
        chair = self.model()
        now = timezone.now()
        token = sales.preview([chair.pk], 20).token
        sales.create_sale(
            name="Winter",
            percent=20,
            starts_at=now,
            ends_at=now + timedelta(days=5),
            product_ids=[chair.pk],
            preview_token=token,
            actor=self.admin,
        )
        self.assertIsNotNone(ProductFile.objects.get(product=chair).discount_price)

        response = self.make_free(chair)

        self.assertEqual(response.data["left_sale"], ["Oak Chair"])
        package = ProductFile.objects.get(product=chair)
        self.assertIsNone(package.discount_price)
        self.assertIsNotNone(SaleItem.objects.get(product=chair).removed_at)
        # And it cannot join a sale while it was made free.
        row = sales.plan_row(Product.objects.prefetch_related("files").get(pk=chair.pk), 20, timezone.now())
        self.assertIn("made free", row.error)

    def test_a_customer_cannot_switch(self) -> None:
        chair = self.model()
        self.login(self.customer)

        self.assertEqual(self.make_free(chair).status_code, status.HTTP_403_FORBIDDEN)
        Product.objects.filter(pk=chair.pk).update(free_from=timezone.now())
        self.assertEqual(self.make_paid(chair).status_code, status.HTTP_403_FORBIDDEN)

    @override_settings(ADMIN_MFA_REQUIRED=True, ADMIN_STEP_UP_REQUIRED=True)
    def test_both_switches_ask_for_a_fresh_authenticator_code(self) -> None:
        chair = self.model()

        refused = self.make_free(chair)

        self.assertEqual(refused.status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(refused.data["detail"].code, "step_up_required")
        Product.objects.filter(pk=chair.pk).update(free_from=timezone.now())
        self.assertEqual(self.make_paid(chair).data["detail"].code, "step_up_required")

    def test_the_pricing_list_shows_and_filters_made_free_models(self) -> None:
        chair = self.model("Oak Chair")
        self.model("Pine Table")
        self.make_free(chair)

        response = self.client.get(
            reverse("products_admin:admin-pricing"), {"tab": "live", "made_free": "true"}
        )

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual([row["name"] for row in response.data["results"]], ["Oak Chair"])
        self.assertTrue(response.data["results"][0]["made_free"])
        self.assertIsNotNone(response.data["results"][0]["free_from"])


@patch("products.views.resolve_private_download", return_value=SIGNED)
class MadeFreeStoreTests(MadeFreeTestBase):
    def test_anyone_downloads_a_made_free_model_through_a_signed_link(self, resolve) -> None:
        chair = self.model()
        Product.objects.filter(pk=chair.pk).update(free_from=timezone.now())

        response = self.free_download(chair)

        self.assertEqual(response.status_code, status.HTTP_302_FOUND)
        self.assertEqual(response["Location"], SIGNED["download_url"])
        self.assertEqual(response["Cache-Control"], "no-store")
        resolve.assert_called_once_with(
            f"models/{chair.sku}/{chair.sku}_whole.zip", file_name=f"{chair.sku}_whole.zip"
        )
        chair.refresh_from_db()
        self.assertEqual(chair.total_downloads, 1)

    def test_a_paid_or_only_scheduled_model_is_not_a_free_download(self, resolve) -> None:
        chair = self.model()
        self.assertEqual(self.free_download(chair).status_code, status.HTTP_404_NOT_FOUND)

        Product.objects.filter(pk=chair.pk).update(free_from=timezone.now() + timedelta(hours=1))
        self.assertEqual(self.free_download(chair).status_code, status.HTTP_404_NOT_FOUND)
        resolve.assert_not_called()

    def test_an_unknown_package_or_missing_file_is_not_found(self, resolve) -> None:
        from config.media import PrivateFileNotFound

        chair = self.model()
        Product.objects.filter(pk=chair.pk).update(free_from=timezone.now())
        self.assertEqual(self.free_download(chair, package="glb_only").status_code, 404)

        resolve.side_effect = PrivateFileNotFound()
        self.assertEqual(self.free_download(chair).status_code, 404)
        chair.refresh_from_db()
        self.assertEqual(chair.total_downloads, 0)

    def test_without_r2_the_file_is_streamed(self, resolve) -> None:
        chair = self.model()
        Product.objects.filter(pk=chair.pk).update(free_from=timezone.now())
        resolve.return_value = FileResponse(iter([b"zip"]), filename="x.zip")

        response = self.free_download(chair)

        self.assertEqual(response.status_code, status.HTTP_200_OK)

    def test_the_cart_refuses_a_made_free_model(self, _resolve) -> None:
        chair = self.model()
        Product.objects.filter(pk=chair.pk).update(free_from=timezone.now())
        self.login(self.customer)

        response = self.client.post(
            reverse("cart:cart-detail"),
            {"product_type": "product", "product_id": str(chair.pk), "package_kind": SINGLE_ZIP_KIND},
            format="json",
        )

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("free", str(response.data))

    def test_sorting_by_price_puts_a_made_free_model_first(self, _resolve) -> None:
        cheap = self.model("Cheap Stool", price="5.00")
        dear = self.model("Dear Sofa", price="90.00")
        Product.objects.filter(pk=dear.pk).update(free_from=timezone.now())

        response = self.client.get(reverse("products:product-list"), {"ordering": "price"})

        names = [row["name"] for row in response.data["results"]]
        self.assertEqual(names, ["Dear Sofa", "Cheap Stool"])
        self.assertEqual(cheap.price, Decimal("5.00"))
