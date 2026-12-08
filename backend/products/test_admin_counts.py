"""The console products page's numbers come from one request (/admin/products/counts/)."""

from __future__ import annotations

from decimal import Decimal

from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

from categories.models import Category
from products import test_product_qa
from products.models import Product, ProductFile

_QA = test_product_qa.ProductQAWorkflowAPITests.__dict__


class AdminProductCountsTests(APITestCase):
    setUp_qa = _QA["setUp"]
    _authenticate_as_admin = _QA["_authenticate_as_admin"]
    _authenticate_as_customer = _QA["_authenticate_as_customer"]

    def setUp(self) -> None:
        self.setUp_qa()
        self.url = reverse("products_admin:admin-product-counts")
        self.lights = Category.objects.create(name="Lights", slug="lights")
        self.serial = 0

    def _product(self, category: Category, product_status: str, *, free: bool = False, pending_update: bool = False) -> Product:
        self.serial += 1
        product = Product.objects.create(
            category=category, name=f"Model {self.serial}", slug=f"model-{self.serial}",
            price=Decimal("0"), status=product_status, pending_update=pending_update,
        )
        folder = "free-models" if free else "models"
        ProductFile.objects.create(
            product=product, file_name="model.zip", file_format="zip", file_size=10,
            storage_path=f"{folder}/M-{self.serial}/model.zip",
        )
        return product

    def test_counts_cards_folders_and_both_qa_tabs_in_one_answer(self) -> None:
        published = Product.Status.PUBLISHED
        self._product(self.furniture, published)
        self._product(self.furniture, Product.Status.DRAFT)
        self._product(self.lights, Product.Status.PENDING_REVIEW, free=True)
        self._product(self.lights, Product.Status.PENDING_REVIEW)
        # A live model's update waits in QA too, while it stays on sale.
        self._product(self.lights, published, pending_update=True)
        self._product(self.lights, Product.Status.ARCHIVED)

        self._authenticate_as_admin()
        response = self.client.get(self.url)

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual(
            {key: response.data[key] for key in ("total", "published", "draft", "archived")},
            {"total": 5, "published": 2, "draft": 1, "archived": 1},
        )
        self.assertEqual(response.data["qa"], {"free": 1, "paid": 2})
        self.assertEqual(
            response.data["by_category"],
            {str(self.furniture.pk): 2, str(self.lights.pk): 3},
        )

    def test_the_counts_match_what_the_qa_list_shows(self) -> None:
        self._product(self.lights, Product.Status.PENDING_REVIEW, free=True)
        self._product(self.lights, Product.Status.PENDING_REVIEW)
        self._authenticate_as_admin()
        counts = self.client.get(self.url).data["qa"]
        list_url = reverse("products_admin:admin-products")
        for kind in ("free", "paid"):
            listed = self.client.get(list_url, {"status": "pending_review", "kind": kind}).data["count"]
            self.assertEqual(listed, counts[kind], kind)
        # No kind: the whole queue, both sections together.
        everything = self.client.get(list_url, {"status": "pending_review"}).data["count"]
        self.assertEqual(everything, counts["free"] + counts["paid"])

    def test_archived_page_counts_archived_products_per_folder(self) -> None:
        self._product(self.lights, Product.Status.ARCHIVED)
        self._product(self.lights, Product.Status.PUBLISHED)
        self._authenticate_as_admin()
        response = self.client.get(self.url, {"archived": "1"})
        self.assertEqual(response.data["by_category"], {str(self.lights.pk): 1})

    def test_only_administrators(self) -> None:
        self.assertEqual(self.client.get(self.url).status_code, status.HTTP_401_UNAUTHORIZED)
        self._authenticate_as_customer()
        self.assertEqual(self.client.get(self.url).status_code, status.HTTP_403_FORBIDDEN)
