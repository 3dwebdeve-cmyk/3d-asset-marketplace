"""SEO console phase 3: 301 redirect rules, their checks, history, the Worker's list and hits."""

from __future__ import annotations

import xml.etree.ElementTree as ET
from datetime import timedelta
from decimal import Decimal
from unittest.mock import patch

from django.core.cache import cache
from django.test import TestCase, override_settings
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import ActivityLog, Role, User
from categories.models import Category
from products.models import Product
from seo import redirects
from seo.models import Redirect, RedirectVersion, SeoOverride

PASSWORD = "Seo-Strong-Pass-2026!"
# A plain repeated letter, as in config/test_edge.py, so the secret scanner does not take it for a key.
EDGE_SECRET = "e" * 48


def _user(email: str, role: str = "SEO Editor", name: str = "Rae Redirect") -> User:
    return User.objects.create_user(
        email=email, full_name=name, password=PASSWORD, role=Role.objects.get(role_name=role), email_verified=True
    )


def _catalog() -> None:
    furniture = Category.objects.create(name="Furniture", slug="furniture")
    Product.objects.create(
        category=furniture, name="Oak Chair", slug="oak-chair", price=Decimal("29.99"), status=Product.Status.PUBLISHED
    )


@override_settings(FRONTEND_BASE_URL="https://assethive3d.com", SEO_CONSOLE_ALLOWED_IPS=[])
class RedirectApiTests(APITestCase):
    def setUp(self) -> None:
        cache.clear()
        _catalog()
        self.client.force_authenticate(_user("rae@example.com"))

    def _add(self, from_path: str, to_path: str, **extra):
        return self.client.post(reverse("seo:redirects"), {"from_path": from_path, "to_path": to_path, **extra}, format="json")

    def _rule(self, from_path: str) -> Redirect:
        return Redirect.objects.get(from_path=from_path)

    def test_customers_cannot_use_the_redirect_api(self) -> None:
        self.client.force_authenticate(_user("customer-r@example.com", "Customer"))
        self.assertEqual(self.client.get(reverse("seo:redirects")).status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(self._add("/old", "/faq").status_code, status.HTTP_403_FORBIDDEN)

    def test_add_a_rule(self) -> None:
        response = self._add("/old-page/", "https://assethive3d.com/faq")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.assertEqual((response.data["from_path"], response.data["to_path"]), ("/old-page", "/faq"))
        self.assertTrue(response.data["is_active"])
        self.assertEqual(response.data["created_by_name"], "Rae Redirect")
        self.assertIsNone(response.data["last_used_at"])
        self.assertEqual(ActivityLog.objects.get(action="seo_redirect_created").metadata,
                         {"from": "/old-page", "to": "/faq", "active": True})

    def test_addresses_that_can_never_be_redirected(self) -> None:
        for path in ("/", "/console", "/console/seo", "/api/v1/products/", "/checkout/success", "/cart",
                     "/account/delete/confirm", "/login", "/sitemap.xml", "/blog-sitemap.xml", "/robots.txt",
                     "/assets/app.js", "/favicon.svg", "/google3a4163d2e28f1d98.html", "/Console/x"):
            response = self._add(path, "/faq")
            self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST, path)
            self.assertIn("from_path", response.data["errors"], path)

    def test_the_target_must_be_a_public_page_on_this_site(self) -> None:
        for target in ("https://other.example/faq", "/cart", "/nope", "/faq?x=1", "", "faq"):
            response = self._add("/old", target)
            self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST, target)
            self.assertIn("to_path", response.data["errors"], target)

    def test_a_rule_to_itself_is_refused(self) -> None:
        self.assertEqual(self._add("/old", "/old").status_code, status.HTTP_400_BAD_REQUEST)

    def test_one_rule_per_address(self) -> None:
        self._add("/old", "/faq")
        response = self._add("/old", "/about")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("already a rule", response.data["errors"]["from_path"])

    def test_a_live_page_needs_confirmation(self) -> None:
        refused = self._add("/contact", "/faq")
        self.assertEqual(refused.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(refused.data["code"], "live_page")
        accepted = self._add("/contact", "/faq", confirm_live_page=True)
        self.assertEqual(accepted.status_code, status.HTTP_201_CREATED)
        self.assertTrue(accepted.data["live_page"])

    def test_loops_are_refused(self) -> None:
        self._add("/a", "/about")
        self.assertEqual(self._add("/about", "/a", confirm_live_page=True).data["code"], "loop")

    def test_chains_are_saved_straight_to_the_final_address(self) -> None:
        self._add("/b", "/faq")
        response = self._add("/a", "/b")
        # /b is not a page, but it redirects to /faq: the rule is saved as /a -> /faq.
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        self.assertEqual(response.data["to_path"], "/faq")

    def test_rules_pointing_at_a_new_rule_move_on_to_its_target(self) -> None:
        self._add("/older", "/contact")
        self._add("/contact", "/faq", confirm_live_page=True)
        self.assertEqual(self._rule("/older").to_path, "/faq")
        follow = RedirectVersion.objects.get(action=RedirectVersion.Action.FOLLOW)
        self.assertEqual(follow.values["from_path"], "/older")
        logged = [log.metadata for log in ActivityLog.objects.filter(action="seo_redirect_created")]
        self.assertIn(["/older"], [entry.get("followed") for entry in logged if entry["from"] == "/contact"])

    def test_an_address_named_as_canonical_cannot_be_redirected(self) -> None:
        SeoOverride.objects.create(path="/about", canonical_path="/license")
        response = self._add("/license", "/faq", confirm_live_page=True)
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("/about", response.data["errors"]["from_path"])

    def test_the_target_cannot_be_a_noindex_page(self) -> None:
        SeoOverride.objects.create(path="/faq", noindex=True)
        self.assertEqual(self._add("/old", "/faq").status_code, status.HTTP_400_BAD_REQUEST)

    def test_change_switch_off_and_on_and_delete(self) -> None:
        rule_id = self._add("/old", "/faq").data["id"]
        url = reverse("seo:redirect", args=[rule_id])
        changed = self.client.put(url, {"to_path": "/about"}, format="json")
        self.assertEqual(changed.data["to_path"], "/about")
        off = self.client.put(url, {"is_active": False}, format="json")
        self.assertFalse(off.data["is_active"])
        self.assertFalse(self.client.put(url, {"is_active": False}, format="json").data["changed"])
        self.assertTrue(self.client.put(url, {"is_active": True}, format="json").data["is_active"])
        self.assertEqual(self.client.delete(url).status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(Redirect.objects.exists())
        self.assertEqual(self.client.delete(url).status_code, status.HTTP_404_NOT_FOUND)
        self.assertTrue(ActivityLog.objects.filter(action="seo_redirect_deleted").exists())

    def test_list_search_and_filters(self) -> None:
        self._add("/old-one", "/faq")
        off = self._add("/old-two", "/about").data["id"]
        self.client.put(reverse("seo:redirect", args=[off]), {"is_active": False}, format="json")
        data = self.client.get(reverse("seo:redirects")).data
        self.assertEqual((data["count"], data["active_count"]), (2, 1))
        self.assertEqual([r["from_path"] for r in self.client.get(reverse("seo:redirects"), {"filter": "inactive"}).data["results"]], ["/old-two"])
        self.assertEqual([r["from_path"] for r in self.client.get(reverse("seo:redirects"), {"search": "ONE"}).data["results"]], ["/old-one"])
        self.assertEqual(self.client.get(reverse("seo:redirects"), {"filter": "unused"}).data["count"], 2)

    def test_a_save_clears_the_edge_copy_and_the_sitemap(self) -> None:
        with (
            patch("config.edge_cache.request_purge") as purge,
            patch("config.sitemap.clear_sitemap_cache") as sitemap,
            patch("seo.services._tell_indexnow") as indexnow,
            self.captureOnCommitCallbacks(execute=True),
        ):
            self._add("/old", "/faq")
        purge.assert_called_once_with()
        sitemap.assert_called_once_with()
        indexnow.assert_called_once_with("/old")


@override_settings(FRONTEND_BASE_URL="https://assethive3d.com", SEO_CONSOLE_ALLOWED_IPS=[])
class RedirectHistoryTests(APITestCase):
    def setUp(self) -> None:
        _catalog()
        self.client.force_authenticate(_user("history-r@example.com"))

    def test_history_lists_every_change_and_a_deleted_rule_comes_back(self) -> None:
        rule_id = self.client.post(reverse("seo:redirects"), {"from_path": "/old", "to_path": "/faq"}, format="json").data["id"]
        self.client.put(reverse("seo:redirect", args=[rule_id]), {"to_path": "/about"}, format="json")
        self.client.delete(reverse("seo:redirect", args=[rule_id]))
        history = self.client.get(reverse("seo:redirect-history")).data
        self.assertEqual([item["action"] for item in history["results"]], ["delete", "update", "create"])

        deleted = history["results"][0]
        restored = self.client.post(reverse("seo:redirect-restore"), {"version_id": deleted["id"]}, format="json")
        self.assertEqual(restored.status_code, status.HTTP_200_OK, restored.data)
        self.assertEqual((restored.data["id"], restored.data["to_path"]), (rule_id, "/about"))

        first = history["results"][2]
        again = self.client.post(reverse("seo:redirect-restore"), {"version_id": first["id"]}, format="json")
        self.assertEqual(again.data["to_path"], "/faq")
        self.assertTrue(ActivityLog.objects.filter(action="seo_redirect_restored").exists())

    def test_a_restore_is_checked_like_a_save(self) -> None:
        rule_id = self.client.post(reverse("seo:redirects"), {"from_path": "/old", "to_path": "/faq"}, format="json").data["id"]
        version = RedirectVersion.objects.get(redirect_id=rule_id)
        self.client.delete(reverse("seo:redirect", args=[rule_id]))
        SeoOverride.objects.create(path="/faq", noindex=True)
        response = self.client.post(reverse("seo:redirect-restore"), {"version_id": str(version.id)}, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_unknown_versions_are_refused(self) -> None:
        for value in ("nope", "00000000-0000-0000-0000-000000000000", None):
            response = self.client.post(reverse("seo:redirect-restore"), {"version_id": value}, format="json")
            self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)


@override_settings(FRONTEND_BASE_URL="https://assethive3d.com", SEO_CONSOLE_ALLOWED_IPS=[])
class RedirectsAndPageTagsTests(APITestCase):
    def setUp(self) -> None:
        cache.clear()
        _catalog()
        self.client.force_authenticate(_user("mix@example.com"))
        Redirect.objects.create(from_path="/contact", to_path="/faq")

    def test_a_canonical_cannot_point_at_a_redirected_address(self) -> None:
        response = self.client.put(reverse("seo:page"), {"path": "/about", "canonical_path": "/contact"}, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("redirects", response.data["errors"]["canonical_path"])

    def test_the_page_list_marks_redirected_pages(self) -> None:
        results = self.client.get(reverse("seo:pages"), {"search": "contact"}).data["results"]
        self.assertTrue(results[0]["redirected"])

    def test_the_public_list_carries_the_active_rules_only(self) -> None:
        Redirect.objects.create(from_path="/off", to_path="/faq", is_active=False)
        self.assertEqual(self.client.get("/api/v1/page-seo/").json()["redirects"], {"/contact": "/faq"})


@override_settings(FRONTEND_BASE_URL="https://assethive3d.com/")
class SitemapLeavesOutRedirectedPagesTests(TestCase):
    def test_a_redirected_page_leaves_the_sitemap(self) -> None:
        cache.clear()
        Redirect.objects.create(from_path="/contact", to_path="/faq")
        root = ET.fromstring(self.client.get("/api/v1/sitemap.xml").content)  # nosec B314 - our own XML
        locs = [node.text for node in root.findall("{http://www.sitemaps.org/schemas/sitemap/0.9}url/{http://www.sitemaps.org/schemas/sitemap/0.9}loc")]
        self.assertNotIn("https://assethive3d.com/contact", locs)
        self.assertIn("https://assethive3d.com/faq", locs)


class RedirectHitTests(TestCase):
    URL = "/api/v1/page-seo/redirect-hit/"

    def setUp(self) -> None:
        self.rule = Redirect.objects.create(from_path="/old", to_path="/faq")

    @override_settings(EDGE_SHARED_SECRET=EDGE_SECRET)
    def test_a_signed_hit_records_last_used_at_most_every_few_minutes(self) -> None:
        response = self.client.post(self.URL, {"from_path": "/old"}, content_type="application/json", HTTP_X_EDGE_SECRET=EDGE_SECRET)
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)
        self.rule.refresh_from_db()
        first = self.rule.last_used_at
        self.assertIsNotNone(first)
        self.assertFalse(redirects.record_hit("/old"))
        Redirect.objects.filter(pk=self.rule.pk).update(last_used_at=timezone.now() - timedelta(minutes=6))
        self.assertTrue(redirects.record_hit("/old"))

    @override_settings(EDGE_SHARED_SECRET=EDGE_SECRET)
    def test_an_unsigned_hit_is_ignored(self) -> None:
        response = self.client.post(self.URL, {"from_path": "/old"}, content_type="application/json", HTTP_X_EDGE_SECRET="wrong")
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)
        self.rule.refresh_from_db()
        self.assertIsNone(self.rule.last_used_at)

    @override_settings(EDGE_SHARED_SECRET="")
    def test_without_an_edge_secret_hits_are_ignored(self) -> None:
        self.client.post(self.URL, {"from_path": "/old"}, content_type="application/json")
        self.rule.refresh_from_db()
        self.assertIsNone(self.rule.last_used_at)
