"""The one-off data migrations of the site audit: what they change, and what they must not."""

from importlib import import_module

from django.apps import apps
from django.test import TestCase

from categories.models import Category
from products.models import Product

fill = import_module("products.migrations.0027_backfill_polygon_counts").fill
reword_module = import_module("categories.migrations.0005_reword_preview_claims")


class PolygonBackfillTests(TestCase):
    def _product(self, sku: str, **fields) -> Product:
        category = Category.objects.get_or_create(name="Backfill", slug="backfill")[0]
        return Product.objects.create(category=category, name=sku, slug=sku.lower(), sku=sku, price="1.00", **fields)

    def test_fills_only_a_missing_count_on_a_model_without_a_preview(self) -> None:
        empty = self._product("HOU-000054")
        typed = self._product("HOU-000053", polygon_count=10)
        previewed = self._product("FOO-000010", preview_model="https://media.example/preview.glb")

        fill(apps, None)

        for product in (empty, typed, previewed):
            product.refresh_from_db()
        self.assertEqual(empty.polygon_count, 736340)
        self.assertEqual(typed.polygon_count, 10)
        self.assertIsNone(previewed.polygon_count)


class CategoryRewordTests(TestCase):
    def test_replaces_only_the_old_default_text(self) -> None:
        old, new = reword_module.DESCRIPTIONS["toys"]
        untouched = Category.objects.create(name="Lights", slug="lights", description="Our own text.")
        default = Category.objects.create(name="Toys", slug="toys", description=old)
        vehicle = Category.objects.create(name="vehicle", slug="vehicle")

        reword_module.reword(apps, None)

        for category in (untouched, default, vehicle):
            category.refresh_from_db()
        self.assertEqual(untouched.description, "Our own text.")
        self.assertEqual(default.description, new)
        self.assertNotIn("rotate", default.description)
        self.assertEqual(vehicle.name, "Vehicle")
