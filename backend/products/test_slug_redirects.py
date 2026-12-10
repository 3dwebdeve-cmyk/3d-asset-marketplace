"""Old product addresses answer 301 to the product's current address."""

from decimal import Decimal

from django.test import TestCase

from categories.models import Category
from products.models import Product, ProductSlugRedirect
from products.services import ProductService, ProductUpdateData


def _detail(slug: str) -> str:
    return f"/api/v1/products/{slug}/"


class ProductSlugRedirectTests(TestCase):
    def setUp(self):
        self.category = Category.objects.create(name="Lights", slug="lights")
        self.lamp = Product.objects.create(
            category=self.category, name="Desk Lamp", slug="desk-lamp",
            price=Decimal("5.00"), status=Product.Status.PUBLISHED,
        )

    def test_a_slug_change_keeps_the_old_address_working(self):
        self.lamp.slug = "studio-desk-lamp"
        self.lamp.save()
        response = self.client.get(_detail("desk-lamp"))
        self.assertEqual(response.status_code, 301)
        self.assertEqual(response["Location"], "/api/v1/products/studio-desk-lamp/")
        self.assertEqual(response.json()["slug"], "studio-desk-lamp")
        self.assertEqual(self.client.get(_detail("studio-desk-lamp")).status_code, 200)

    def test_a_rename_in_the_console_records_the_old_slug(self):
        # A draft, so the edit skips the publish checks; the slug follows the new name either way.
        draft = Product.objects.create(
            category=self.category, name="Floor Lamp", slug="floor-lamp", price=Decimal("5.00"),
        )
        ProductService.update_product(Product.objects.get(pk=draft.pk), ProductUpdateData(name="Brass Floor Lamp"))
        draft.refresh_from_db()
        self.assertEqual(draft.slug, "brass-floor-lamp")
        self.assertEqual(ProductSlugRedirect.objects.get(old_slug="floor-lamp").product_id, draft.pk)

    def test_several_moves_all_point_at_the_current_address(self):
        for slug in ("lamp-two", "lamp-three"):
            self.lamp.slug = slug
            self.lamp.save(update_fields=["slug"])
        self.assertEqual(ProductService.moved_slug("desk-lamp"), "lamp-three")
        self.assertEqual(ProductService.moved_slug("lamp-two"), "lamp-three")
        self.assertIsNone(ProductService.moved_slug("lamp-three"))

    def test_moving_back_to_an_old_slug_drops_its_redirect(self):
        self.lamp.slug = "lamp-two"
        self.lamp.save()
        self.lamp.slug = "desk-lamp"
        self.lamp.save()
        self.assertFalse(ProductSlugRedirect.objects.filter(old_slug="desk-lamp").exists())
        self.assertEqual(self.client.get(_detail("desk-lamp")).status_code, 200)
        self.assertEqual(self.client.get(_detail("lamp-two")).status_code, 301)

    def test_a_hand_added_legacy_code_redirects(self):
        ProductSlugRedirect.objects.create(old_slug="sb_968", product=self.lamp)
        response = self.client.get(_detail("sb_968"))
        self.assertEqual(response.status_code, 301)
        self.assertEqual(response["Location"], "/api/v1/products/desk-lamp/")

    def test_saves_that_leave_the_slug_alone_add_nothing(self):
        self.lamp.review_count = 2
        self.lamp.save(update_fields=["review_count"])
        self.lamp.name = "Desk Lamp II"
        self.lamp.save()
        self.assertFalse(ProductSlugRedirect.objects.exists())

    def test_an_unpublished_product_is_not_redirected_to(self):
        self.lamp.slug = "lamp-two"
        self.lamp.save()
        Product.objects.filter(pk=self.lamp.pk).update(status=Product.Status.ARCHIVED)
        self.assertEqual(self.client.get(_detail("desk-lamp")).status_code, 404)
        self.assertEqual(self.client.get(_detail("never-existed")).status_code, 404)
