import json
from decimal import Decimal
from unittest.mock import MagicMock, patch
from urllib.error import HTTPError, URLError

from django.test import TestCase, override_settings

from categories.models import Category
from config import edge_cache
from mail_log.models import BackgroundJob
from products.models import Product

ON = {"CLOUDFLARE_ZONE_ID": "zone123", "CLOUDFLARE_CACHE_PURGE_TOKEN": "token456"}


def _answer(body=None):
    response = MagicMock()
    response.read.return_value = json.dumps(body if body is not None else {"success": True}).encode()
    response.__enter__.return_value = response
    return response


class PurgeTests(TestCase):
    @override_settings(CLOUDFLARE_ZONE_ID="", CLOUDFLARE_CACHE_PURGE_TOKEN="")
    def test_nothing_is_called_while_unset(self):
        with patch("config.edge_cache.urlopen") as sent:
            self.assertFalse(edge_cache.purge_catalog())
        sent.assert_not_called()

    @override_settings(CLOUDFLARE_ZONE_ID="zone123", CLOUDFLARE_CACHE_PURGE_TOKEN="")
    def test_a_zone_without_a_token_stays_off(self):
        self.assertFalse(edge_cache.is_enabled())

    @override_settings(**ON)
    def test_asks_cloudflare_to_drop_everything_with_the_catalog_tag(self):
        with patch("config.edge_cache.urlopen", return_value=_answer()) as sent:
            self.assertTrue(edge_cache.purge_catalog())
        request = sent.call_args.args[0]
        self.assertEqual(
            request.full_url,
            "https://api.cloudflare.com/client/v4/zones/zone123/purge_cache",
        )
        self.assertEqual(request.get_method(), "POST")
        self.assertEqual(json.loads(request.data), {"tags": ["catalog"]})
        self.assertEqual(request.get_header("Authorization"), "Bearer token456")

    @override_settings(**ON)
    def test_failures_raise_so_the_job_is_retried_without_leaking_the_token(self):
        failures = (
            HTTPError("https://x", 429, "Too Many", {}, None),
            URLError("down"),
            TimeoutError(),
        )
        for failure in failures:
            with (
                patch("config.edge_cache.urlopen", side_effect=failure),
                self.assertRaises(edge_cache.EdgeCachePurgeError) as caught,
            ):
                edge_cache.purge_catalog()
            self.assertNotIn("token456", str(caught.exception))

    @override_settings(**ON)
    def test_a_refusal_in_the_answer_raises(self):
        with (
            patch(
                "config.edge_cache.urlopen",
                return_value=_answer({"success": False, "errors": []}),
            ),
            self.assertRaises(edge_cache.EdgeCachePurgeError),
        ):
            edge_cache.purge_catalog()


@override_settings(**ON, BACKGROUND_JOBS_TEST_EAGER=False)
class QueueTests(TestCase):
    def test_a_burst_of_changes_waits_as_one_purge_job(self):
        edge_cache.request_purge()
        edge_cache.request_purge()
        edge_cache.request_purge()
        jobs = BackgroundJob.objects.filter(task_name="products.edge_cache_purge")
        self.assertEqual(jobs.count(), 1)
        # It runs a moment later, so the changes that follow it are in the same purge.
        self.assertGreater(jobs.get().available_at, jobs.get().created_at)

    def test_a_change_after_the_purge_started_queues_another(self):
        edge_cache.request_purge()
        BackgroundJob.objects.update(status="running", lease_id="11111111-1111-1111-1111-111111111111")
        edge_cache.request_purge()
        self.assertEqual(BackgroundJob.objects.count(), 2)

    @override_settings(CLOUDFLARE_ZONE_ID="")
    def test_nothing_is_queued_while_off(self):
        edge_cache.request_purge()
        self.assertEqual(BackgroundJob.objects.count(), 0)


@override_settings(**ON)
class CatalogChangeTests(TestCase):
    def setUp(self):
        # Rows made in the tests are catalog changes too: nothing here may reach Cloudflare.
        guard = patch("config.edge_cache.urlopen", return_value=_answer())
        guard.start()
        self.addCleanup(guard.stop)
        self.category = Category.objects.create(name="Furniture", slug="furniture")

    def _product(self):
        return Product.objects.create(
            category=self.category,
            name="Oak Chair",
            slug="oak-chair",
            price=Decimal("9.99"),
            status=Product.Status.PUBLISHED,
        )

    def test_saving_a_model_clears_the_edge_copy(self):
        with patch("config.edge_cache.purge_catalog") as purge:
            product = self._product()
            self.assertEqual(purge.call_count, 1)
            product.name = "Oak Chair XL"
            product.save()
            self.assertEqual(purge.call_count, 2)

    def test_deleting_a_model_clears_the_edge_copy(self):
        product = self._product()
        with patch("config.edge_cache.purge_catalog") as purge:
            product.delete()
        self.assertTrue(purge.called)

    def test_changing_a_category_clears_the_edge_copy(self):
        with patch("config.edge_cache.purge_catalog") as purge:
            self.category.name = "Furniture and seating"
            self.category.save()
        self.assertEqual(purge.call_count, 1)

    def test_staff_notes_alone_change_nothing_visitors_see(self):
        product = self._product()
        with patch("config.edge_cache.purge_catalog") as purge:
            product.qa_notes = "checked"
            product.save(update_fields=["qa_notes", "updated_at"])
        purge.assert_not_called()

    def test_nothing_is_called_while_the_setting_is_blank(self):
        with override_settings(CLOUDFLARE_ZONE_ID=""), patch("config.edge_cache.urlopen") as sent:
            self._product()
        sent.assert_not_called()

    def test_a_real_request_is_made_for_a_save_while_on(self):
        with patch("config.edge_cache.urlopen", return_value=_answer()) as sent:
            self._product()
        self.assertEqual(sent.call_count, 1)
