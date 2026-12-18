"""SEO console phase 2: page tags, indexing, canonical, history, the public list and the sitemap."""

from __future__ import annotations

import xml.etree.ElementTree as ET
from decimal import Decimal
from unittest.mock import patch

from django.core.cache import cache
from django.test import TestCase, override_settings
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import ActivityLog, Role, User
from categories.models import Category
from plugins.models import Plugin, PluginCategory
from products.models import Product, ProductSlugRedirect
from seo.models import SeoOverride, SeoOverrideVersion
from seo.pages import BLOG_POST_SLUGS, all_pages, find_page

PASSWORD = "Seo-Strong-Pass-2026!"
SITEMAP_NS = {"sm": "http://www.sitemaps.org/schemas/sitemap/0.9"}


def _user(email: str, role: str, name: str = "Sam Seo") -> User:
    return User.objects.create_user(
        email=email, full_name=name, password=PASSWORD, role=Role.objects.get(role_name=role), email_verified=True
    )


def _catalog():
    furniture = Category.objects.create(name="Furniture", slug="furniture")
    Category.objects.create(name="Old", slug="old", is_active=False)
    chair = Product.objects.create(
        category=furniture, name="Oak Chair", slug="oak-chair", price=Decimal("29.99"), status=Product.Status.PUBLISHED
    )
    Product.objects.create(
        category=furniture, name="Draft Sofa", slug="draft-sofa", price=Decimal("9"), status=Product.Status.DRAFT
    )
    tools = PluginCategory.objects.create(name="Tools", slug="tools", is_active=True)
    Plugin.objects.create(category=tools, name="UV Kit", slug="uv-kit", price=Decimal("5"), status=Plugin.Status.PUBLISHED)
    return chair


def _payload(path: str, **values) -> dict:
    return {"path": path, **values}


@override_settings(FRONTEND_BASE_URL="https://assethive3d.com", SEO_CONSOLE_ALLOWED_IPS=[])
class PageInventoryTests(TestCase):
    def setUp(self) -> None:
        _catalog()

    def test_lists_fixed_pages_and_the_public_catalog_only(self) -> None:
        paths = {page.path for page in all_pages()}
        for path in ("/", "/about", "/guides", "/blog", f"/blog/{BLOG_POST_SLUGS[0]}", "/3d-models/furniture",
                     "/products/oak-chair", "/plugins/uv-kit", "/sales"):
            self.assertIn(path, paths)
        for path in ("/products/draft-sofa", "/3d-models/old", "/cart", "/dashboard", "/console", "/login"):
            self.assertNotIn(path, paths)

    def test_find_page_matches_all_pages(self) -> None:
        self.assertEqual(find_page("/products/oak-chair").name, "Oak Chair")
        self.assertIsNone(find_page("/products/draft-sofa"))
        self.assertIsNone(find_page("/checkout/success"))
        self.assertIsNone(find_page("/products/oak-chair/customise"))


@override_settings(FRONTEND_BASE_URL="https://assethive3d.com", SEO_CONSOLE_ALLOWED_IPS=[])
class PageTagsApiTests(APITestCase):
    def setUp(self) -> None:
        cache.clear()
        self.chair = _catalog()
        self.seo = _user("seo-tags@example.com", "SEO Editor")
        self.client.force_authenticate(self.seo)

    def _save(self, path: str, **values):
        return self.client.put(reverse("seo:page"), _payload(path, **values), format="json")

    def test_customers_cannot_use_the_page_api(self) -> None:
        customer = _user("customer-tags@example.com", "Customer")
        self.client.force_authenticate(customer)
        for response in (
            self.client.get(reverse("seo:pages")),
            self.client.get(reverse("seo:page"), {"path": "/about"}),
            self._save("/about", title="X"),
        ):
            self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_administrators_can_use_it_too(self) -> None:
        self.client.force_authenticate(_user("admin-tags@example.com", "Administrator"))
        self.assertEqual(self._save("/about", title="About us | AssetHive3D").status_code, status.HTTP_200_OK)

    def test_save_then_read_back(self) -> None:
        response = self._save(
            "/about/",
            title="  About   the studio | AssetHive3D ",
            description="Who we are.",
            keywords=["3D studio", "3d STUDIO", "  ", "furniture models"],
            og_image="https://media.assethive3d.com/share/about.jpg",
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertTrue(response.data["changed"])
        saved = response.data["override"]
        self.assertEqual(saved["title"], "About the studio | AssetHive3D")
        self.assertEqual(saved["keywords"], ["3D studio", "furniture models"])
        self.assertEqual(saved["updated_by_name"], "Sam Seo")
        detail = self.client.get(reverse("seo:page"), {"path": "/about"}).data
        self.assertEqual(detail["page"], {"path": "/about", "name": "About", "group": "Site pages"})
        self.assertEqual(detail["site_origin"], "https://assethive3d.com")
        self.assertFalse(detail["key_page"])

    def test_unknown_or_private_pages_are_refused(self) -> None:
        for path in ("/cart", "/console/seo", "/products/draft-sofa", "/nope", "https://evil.example/", "about"):
            response = self._save(path, title="X")
            self.assertIn(response.status_code, (status.HTTP_400_BAD_REQUEST, status.HTTP_404_NOT_FOUND), path)
        self.assertFalse(SeoOverride.objects.exists())

    def test_too_long_values_and_bad_images_are_refused_per_field(self) -> None:
        response = self._save("/about", title="x" * 201, og_image="javascript:alert(1)", noindex="yes")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(set(response.data["errors"]), {"title", "og_image", "noindex"})

    def test_a_site_path_works_as_share_image(self) -> None:
        self.assertEqual(self._save("/about", og_image="/images/about.webp").status_code, status.HTTP_200_OK)

    def test_saving_the_same_values_again_changes_nothing(self) -> None:
        self._save("/about", title="A | AssetHive3D")
        again = self._save("/about", title="A | AssetHive3D")
        self.assertFalse(again.data["changed"])
        self.assertEqual(SeoOverrideVersion.objects.filter(path="/about").count(), 1)

    def test_clearing_every_field_returns_the_page_to_its_built_in_text(self) -> None:
        self._save("/about", title="A | AssetHive3D")
        response = self._save("/about")
        self.assertIsNone(response.data["override"])
        self.assertFalse(SeoOverride.objects.filter(path="/about").exists())
        self.assertEqual(SeoOverrideVersion.objects.filter(path="/about").count(), 2)

    def test_key_pages_need_a_typed_confirmation_for_noindex(self) -> None:
        refused = self._save("/3d-models", noindex=True)
        self.assertEqual(refused.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(refused.data["code"], "confirm_noindex_required")
        self.assertEqual(self._save("/3d-models", noindex=True, confirm_noindex="nope").status_code, 400)
        accepted = self._save("/3d-models", noindex=True, confirm_noindex=" NoIndex ")
        self.assertEqual(accepted.status_code, status.HTTP_200_OK)
        self.assertTrue(accepted.data["key_page"])
        # Already noindex: another save of the page needs no new confirmation.
        self.assertEqual(self._save("/3d-models", noindex=True, title="T | AssetHive3D").status_code, 200)

    def test_other_pages_switch_to_noindex_without_confirmation(self) -> None:
        self.assertEqual(self._save("/about", noindex=True).status_code, status.HTTP_200_OK)

    def test_canonical_accepts_a_full_address_or_a_path_and_stores_the_path(self) -> None:
        full = self._save("/products/oak-chair", canonical_path="https://assethive3d.com/3d-models/furniture/")
        self.assertEqual(full.status_code, status.HTTP_200_OK, full.data)
        self.assertEqual(full.data["override"]["canonical_path"], "/3d-models/furniture")
        self.assertEqual(self._save("/about", canonical_path="/faq").data["override"]["canonical_path"], "/faq")

    def test_canonical_to_itself_is_stored_as_empty(self) -> None:
        response = self._save("/about", title="A | AssetHive3D", canonical_path="https://assethive3d.com/about")
        self.assertEqual(response.data["override"]["canonical_path"], "")

    def test_canonical_must_be_a_real_page_on_this_site(self) -> None:
        for target in ("https://other.example/faq", "http://assethive3d.com/faq", "/cart", "/products/draft-sofa",
                       "https://assethive3d.com/faq?x=1", "/nope"):
            response = self._save("/about", canonical_path=target)
            self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST, target)
            self.assertIn("canonical_path", response.data["errors"])

    def test_canonical_cannot_point_at_an_old_product_address(self) -> None:
        ProductSlugRedirect.objects.create(old_slug="old-oak-chair", product=self.chair)
        response = self._save("/about", canonical_path="/products/old-oak-chair")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_canonical_cannot_point_at_a_noindex_page_or_a_chain(self) -> None:
        self._save("/faq", noindex=True)
        self.assertEqual(self._save("/about", canonical_path="/faq").status_code, status.HTTP_400_BAD_REQUEST)
        self._save("/contact", canonical_path="/license")
        chained = self._save("/about", canonical_path="/contact")
        self.assertEqual(chained.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("/license", chained.data["errors"]["canonical_path"])

    def test_a_page_others_point_at_cannot_become_noindex_or_point_elsewhere(self) -> None:
        self._save("/contact", canonical_path="/license")
        self.assertEqual(self._save("/license", noindex=True).status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(self._save("/license", canonical_path="/faq").status_code, status.HTTP_400_BAD_REQUEST)

    def test_noindex_and_canonical_elsewhere_together_are_refused(self) -> None:
        response = self._save("/about", noindex=True, canonical_path="/faq")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_every_save_is_logged_without_the_values(self) -> None:
        self._save("/about", title="A | AssetHive3D")
        log = ActivityLog.objects.get(action="seo_page_saved")
        self.assertEqual(log.metadata, {"path": "/about", "changed": ["title"]})

    def test_a_save_clears_the_edge_copy_and_the_sitemap_and_tells_indexnow(self) -> None:
        with (
            patch("config.edge_cache.request_purge") as purge,
            patch("config.sitemap.clear_sitemap_cache") as sitemap,
            patch("seo.services._tell_indexnow") as indexnow,
            self.captureOnCommitCallbacks(execute=True),
        ):
            self._save("/about", title="A | AssetHive3D")
        purge.assert_called_once_with()
        sitemap.assert_called_once_with()
        indexnow.assert_called_once_with("/about")

    @override_settings(INDEXNOW_KEY="k" * 32)
    def test_indexnow_gets_the_page_address(self) -> None:
        with patch("config.celery_utils.enqueue_after_commit") as enqueue, self.captureOnCommitCallbacks(execute=True):
            self._save("/about", title="A | AssetHive3D")
        enqueue.assert_called_once()
        self.assertEqual(enqueue.call_args.args[1], ["https://assethive3d.com/about"])


@override_settings(FRONTEND_BASE_URL="https://assethive3d.com", SEO_CONSOLE_ALLOWED_IPS=[])
class PageListApiTests(APITestCase):
    def setUp(self) -> None:
        _catalog()
        self.client.force_authenticate(_user("seo-list@example.com", "SEO Editor"))
        self.client.put(reverse("seo:page"), _payload("/faq", noindex=True), format="json")
        self.client.put(reverse("seo:page"), _payload("/about", canonical_path="/contact"), format="json")
        self.client.put(reverse("seo:page"), _payload("/products/oak-chair", title="Chair | AssetHive3D"), format="json")

    def _list(self, **params):
        return self.client.get(reverse("seo:pages"), params).data

    def test_lists_every_page_with_its_status(self) -> None:
        data = self._list(page_size=100)
        by_path = {item["path"]: item for item in data["results"]}
        self.assertTrue(by_path["/faq"]["noindex"])
        self.assertEqual(by_path["/about"]["canonical_path"], "/contact")
        self.assertFalse(by_path["/contact"]["edited"])
        self.assertEqual(data["noindex_count"], 1)
        self.assertIn("3D models", data["groups"])

    def test_filters(self) -> None:
        self.assertEqual([item["path"] for item in self._list(filter="noindex")["results"]], ["/faq"])
        self.assertEqual([item["path"] for item in self._list(filter="canonical")["results"]], ["/about"])
        self.assertEqual(self._list(filter="edited")["count"], 3)
        self.assertEqual([item["path"] for item in self._list(group="3D models")["results"]], ["/products/oak-chair"])
        self.assertEqual([item["path"] for item in self._list(search="OAK")["results"]], ["/products/oak-chair"])

    def test_pages_of_results(self) -> None:
        first = self._list(page_size=5)
        second = self._list(page_size=5, page=2)
        self.assertEqual(len(first["results"]), 5)
        self.assertNotEqual(first["results"][0]["path"], second["results"][0]["path"])
        self.assertEqual(first["count"], second["count"])


@override_settings(FRONTEND_BASE_URL="https://assethive3d.com", SEO_CONSOLE_ALLOWED_IPS=[])
class PageHistoryTests(APITestCase):
    def setUp(self) -> None:
        _catalog()
        self.client.force_authenticate(_user("seo-history@example.com", "SEO Editor", "Hana History"))

    def _save(self, **values):
        return self.client.put(reverse("seo:page"), _payload("/about", **values), format="json")

    def test_history_lists_saves_newest_first_and_restore_brings_one_back(self) -> None:
        self._save(title="First | AssetHive3D")
        self._save(title="Second | AssetHive3D", description="Two")
        history = self.client.get(reverse("seo:page-history"), {"path": "/about"}).data["results"]
        self.assertEqual([item["values"]["title"] for item in history], ["Second | AssetHive3D", "First | AssetHive3D"])
        self.assertEqual(history[0]["saved_by_name"], "Hana History")

        restored = self.client.post(reverse("seo:page-restore"), {"version_id": history[1]["id"]}, format="json")
        self.assertEqual(restored.status_code, status.HTTP_200_OK, restored.data)
        self.assertEqual(restored.data["override"]["title"], "First | AssetHive3D")
        self.assertEqual(restored.data["override"]["description"], "")
        newest = self.client.get(reverse("seo:page-history"), {"path": "/about"}).data["results"][0]
        self.assertEqual(newest["action"], "restore")
        self.assertTrue(ActivityLog.objects.filter(action="seo_page_restored").exists())

    def test_history_survives_a_reset_and_can_restore_after_it(self) -> None:
        self._save(title="Kept | AssetHive3D")
        self._save()
        first = SeoOverrideVersion.objects.filter(path="/about").order_by("created_at").first()
        restored = self.client.post(reverse("seo:page-restore"), {"version_id": str(first.id)}, format="json")
        self.assertEqual(restored.data["override"]["title"], "Kept | AssetHive3D")

    def test_restoring_an_unknown_version_is_refused(self) -> None:
        for value in ("not-a-uuid", "00000000-0000-0000-0000-000000000000", None):
            response = self.client.post(reverse("seo:page-restore"), {"version_id": value}, format="json")
            self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_a_restore_is_checked_like_a_save(self) -> None:
        self._save(canonical_path="/faq")
        version = SeoOverrideVersion.objects.get(path="/about")
        self._save()
        self.client.put(reverse("seo:page"), _payload("/faq", noindex=True), format="json")
        response = self.client.post(reverse("seo:page-restore"), {"version_id": str(version.id)}, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)


@override_settings(FRONTEND_BASE_URL="https://assethive3d.com", SEO_CONSOLE_ALLOWED_IPS=["203.0.113.10/32"])
class PublicPageSeoTests(APITestCase):
    def setUp(self) -> None:
        _catalog()
        SeoOverride.objects.create(path="/about", title="About | AssetHive3D", keywords=["studio"], noindex=False)
        SeoOverride.objects.create(path="/faq", noindex=True)
        SeoOverride.objects.create(path="/contact", canonical_path="/about")

    def test_is_public_outside_the_office_lock_and_lists_only_set_fields(self) -> None:
        response = self.client.get("/api/v1/page-seo/", REMOTE_ADDR="198.51.100.77")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(
            response.json()["pages"],
            {
                "/about": {"title": "About | AssetHive3D", "keywords": ["studio"]},
                "/contact": {"canonical_path": "/about"},
                "/faq": {"noindex": True},
            },
        )

    def test_edge_may_keep_it_and_browsers_check_every_time(self) -> None:
        response = self.client.get("/api/v1/page-seo/")
        self.assertIn("public", response["Cache-Control"])
        self.assertIn("no-cache", response["Cache-Control"])
        self.assertIn("s-maxage=300", response["Cache-Control"])
        self.assertTrue(response.has_header("ETag"))
        again = self.client.get("/api/v1/page-seo/", HTTP_IF_NONE_MATCH=response["ETag"])
        self.assertEqual(again.status_code, status.HTTP_304_NOT_MODIFIED)

    def test_a_signed_in_visitor_gets_the_same_public_answer(self) -> None:
        customer = _user("customer-public@example.com", "Customer")
        self.client.force_authenticate(customer)
        response = self.client.get("/api/v1/page-seo/")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn("public", response["Cache-Control"])

    def test_the_console_api_stays_behind_the_office_lock(self) -> None:
        response = self.client.get(reverse("seo:pages"), REMOTE_ADDR="198.51.100.77")
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)


@override_settings(FRONTEND_BASE_URL="https://assethive3d.com/")
class SitemapLeavesOutHiddenPagesTests(TestCase):
    def setUp(self) -> None:
        cache.clear()
        _catalog()

    def _locs(self) -> list[str]:
        root = ET.fromstring(self.client.get("/api/v1/sitemap.xml").content)  # nosec B314 - our own XML
        return [node.text for node in root.findall("sm:url/sm:loc", SITEMAP_NS)]

    def test_noindex_and_canonical_elsewhere_pages_leave_the_sitemap(self) -> None:
        self.assertIn("https://assethive3d.com/about", self._locs())
        SeoOverride.objects.create(path="/about", noindex=True)
        SeoOverride.objects.create(path="/products/oak-chair", canonical_path="/3d-models/furniture")
        SeoOverride.objects.create(path="/contact", title="Only a title | AssetHive3D")
        cache.clear()
        locs = self._locs()
        self.assertNotIn("https://assethive3d.com/about", locs)
        self.assertNotIn("https://assethive3d.com/products/oak-chair", locs)
        self.assertIn("https://assethive3d.com/contact", locs)
        self.assertIn("https://assethive3d.com/3d-models/furniture", locs)
