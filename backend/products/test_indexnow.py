import json
from decimal import Decimal
from unittest.mock import MagicMock, patch
from urllib.error import HTTPError

from django.core.cache import cache
from django.test import TestCase, override_settings

from categories.models import Category
from mail_log.models import BackgroundJob
from products import indexnow
from products.models import Product

ON = {"INDEXNOW_KEY": "abc123key", "FRONTEND_BASE_URL": "https://assethive3d.com"}


def _response(status=200):
    response = MagicMock()
    response.status = status
    response.__enter__.return_value = response
    return response


class SubmitTests(TestCase):
    def test_nothing_is_sent_without_a_key(self):
        with (
            override_settings(
                INDEXNOW_KEY="", FRONTEND_BASE_URL="https://assethive3d.com"
            ),
            patch("products.indexnow.urlopen") as sent,
        ):
            self.assertEqual(indexnow.submit(["https://assethive3d.com/products/a"]), 0)
        sent.assert_not_called()

    def test_nothing_is_sent_for_a_local_or_plain_http_site(self):
        for base in (
            "http://localhost:5173",
            "http://assethive3d.com",
            "https://127.0.0.1",
        ):
            with override_settings(INDEXNOW_KEY="k", FRONTEND_BASE_URL=base):
                self.assertFalse(indexnow.is_enabled(), base)

    @override_settings(**ON)
    def test_posts_the_key_location_and_only_addresses_on_our_host(self):
        with patch("products.indexnow.urlopen", return_value=_response(202)) as sent:
            count = indexnow.submit(
                [
                    "https://assethive3d.com/products/a",
                    "https://evil.example/products/b",
                    "https://assethive3d.com/products/a",
                ]
            )
        self.assertEqual(count, 1)
        request = sent.call_args.args[0]
        self.assertEqual(request.full_url, "https://api.indexnow.org/indexnow")
        self.assertEqual(
            json.loads(request.data),
            {
                "host": "assethive3d.com",
                "key": "abc123key",
                "keyLocation": "https://assethive3d.com/abc123key.txt",
                "urlList": ["https://assethive3d.com/products/a"],
            },
        )

    @override_settings(**ON)
    def test_a_refusal_raises_so_the_job_is_retried(self):
        error = HTTPError(
            "https://api.indexnow.org/indexnow", 429, "Too Many", {}, None
        )
        with (
            patch("products.indexnow.urlopen", side_effect=error),
            self.assertRaises(indexnow.IndexNowError),
        ):
            indexnow.submit(["https://assethive3d.com/products/a"])

    @override_settings(**ON)
    def test_product_urls_skip_hidden_and_demo_categories(self):
        self.assertEqual(
            indexnow.product_urls("oak-chair", "furniture", True),
            [
                "https://assethive3d.com/products/oak-chair",
                "https://assethive3d.com/3d-models/furniture",
            ],
        )
        self.assertEqual(
            indexnow.product_urls("x", "demo-assets", True),
            ["https://assethive3d.com/products/x"],
        )
        self.assertEqual(
            indexnow.product_urls("x", "old", False),
            ["https://assethive3d.com/products/x"],
        )


@override_settings(**ON)
class ProductSignalTests(TestCase):
    def setUp(self):
        cache.clear()
        self.category = Category.objects.create(name="Furniture", slug="furniture")

    def _product(self, status, slug="oak-chair"):
        return Product.objects.create(
            category=self.category,
            name="Oak Chair",
            slug=slug,
            price=Decimal("9.99"),
            status=status,
        )

    def test_publishing_a_model_pings_its_page_and_category(self):
        with patch("products.indexnow.submit") as submit:
            product = self._product(Product.Status.DRAFT)
            submit.assert_not_called()
            product.status = Product.Status.PUBLISHED
            product.save()
        submit.assert_called_once_with(
            [
                "https://assethive3d.com/products/oak-chair",
                "https://assethive3d.com/3d-models/furniture",
            ]
        )

    def test_a_draft_that_was_never_live_pings_nothing(self):
        with patch("products.indexnow.submit") as submit:
            product = self._product(Product.Status.DRAFT)
            product.name = "Oak Chair II"
            product.save()
        submit.assert_not_called()

    def test_unpublishing_a_live_model_pings_so_the_page_is_dropped(self):
        with patch("products.indexnow.submit") as submit:
            product = self._product(Product.Status.PUBLISHED)
            cache.clear()
            submit.reset_mock()
            product.status = Product.Status.DRAFT
            product.save()
        submit.assert_called_once()

    def test_a_price_only_save_pings_nothing(self):
        with patch("products.indexnow.submit") as submit:
            product = self._product(Product.Status.PUBLISHED)
            submit.reset_mock()
            product.review_count = 4
            product.save(update_fields=["review_count"])
        submit.assert_not_called()

    def test_the_same_page_is_not_sent_twice_within_the_hour(self):
        with patch("products.indexnow.submit") as submit:
            product = self._product(Product.Status.PUBLISHED)
            product.name = "Oak Chair Two"
            product.save()
        self.assertEqual(submit.call_count, 1)

    def test_a_new_slug_also_pings_the_old_address(self):
        with patch("products.indexnow.submit") as submit:
            product = self._product(Product.Status.PUBLISHED)
            submit.reset_mock()
            product.slug = "oak-armchair"
            product.save()
        sent = submit.call_args.args[0]
        self.assertIn("https://assethive3d.com/products/oak-armchair", sent)
        self.assertIn("https://assethive3d.com/products/oak-chair", sent)


class OffByDefaultTests(TestCase):
    def test_saving_a_product_without_a_key_queues_nothing(self):
        category = Category.objects.create(name="Furniture", slug="furniture")
        with patch("products.indexnow.submit") as submit:
            Product.objects.create(
                category=category,
                name="Oak Chair",
                slug="oak-chair",
                price=Decimal("9.99"),
                status=Product.Status.PUBLISHED,
            )
        submit.assert_not_called()
        self.assertEqual(BackgroundJob.objects.count(), 0)
