"""SEO console phase 4: the image library and alt text for model and plugin pictures."""

from __future__ import annotations

import io
import shutil
import tempfile
from decimal import Decimal
from unittest.mock import patch

from django.core.files.storage import default_storage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import override_settings
from django.urls import reverse
from PIL import Image
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import ActivityLog, Role, User
from categories.models import Category
from plugins.models import Plugin, PluginCategory, PluginImage
from products.models import Product, ProductImage
from seo.models import ImageTextVersion, SeoImage, SeoOverride

PASSWORD = "Seo-Strong-Pass-2026!"
MEDIA = tempfile.mkdtemp()


def _user(email: str, role: str = "SEO Editor") -> User:
    return User.objects.create_user(
        email=email, full_name="Ivy Images", password=PASSWORD, role=Role.objects.get(role_name=role), email_verified=True
    )


def _png(name: str = "sofa.png", size=(80, 60), fmt: str = "PNG", content_type: str = "image/png") -> SimpleUploadedFile:
    buffer = io.BytesIO()
    Image.new("RGB", size, color=(200, 100, 50)).save(buffer, format=fmt)
    return SimpleUploadedFile(name, buffer.getvalue(), content_type=content_type)


@override_settings(MEDIA_ROOT=MEDIA, R2_ENABLED=False, FRONTEND_BASE_URL="https://assethive3d.com", SEO_CONSOLE_ALLOWED_IPS=[])
class ImageLibraryTests(APITestCase):
    @classmethod
    def tearDownClass(cls) -> None:
        super().tearDownClass()
        shutil.rmtree(MEDIA, ignore_errors=True)

    def setUp(self) -> None:
        self.client.force_authenticate(_user("ivy@example.com"))

    def _upload(self, file=None, **text):
        return self.client.post(reverse("seo:images"), {"image": file or _png(), **text}, format="multipart")

    def test_customers_cannot_use_the_library(self) -> None:
        self.client.force_authenticate(_user("cust-img@example.com", "Customer"))
        self.assertEqual(self.client.get(reverse("seo:images")).status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(self._upload().status_code, status.HTTP_403_FORBIDDEN)

    def test_upload_stores_webp_with_its_text(self) -> None:
        response = self._upload(alt_text="  Grey   sofa\nin a bright room ", title="Sofa", caption="Line one\nLine two")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED, response.data)
        image = SeoImage.objects.get()
        self.assertTrue(image.storage_path.startswith("seo/images/"))
        self.assertTrue(image.storage_path.endswith(".webp"))
        self.assertTrue(default_storage.exists(image.storage_path))
        self.assertEqual((image.width, image.height), (80, 60))
        self.assertEqual(image.alt_text, "Grey sofa in a bright room")
        self.assertEqual(image.caption, "Line one\nLine two")
        self.assertEqual(image.original_name, "sofa.png")
        self.assertEqual(response.data["uploaded_by_name"], "Ivy Images")
        self.assertTrue(ActivityLog.objects.filter(action="seo_image_uploaded").exists())
        self.assertEqual(ImageTextVersion.objects.filter(object_id=image.id).count(), 1)

    def test_bad_files_are_refused(self) -> None:
        cases = [
            SimpleUploadedFile("x.svg", b"<svg xmlns='http://www.w3.org/2000/svg'/>", content_type="image/svg+xml"),
            SimpleUploadedFile("x.png", b"not an image", content_type="image/png"),
            _png("x.jpg", content_type="image/jpeg"),
        ]
        for file in cases:
            response = self._upload(file)
            self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST, file.name)
            self.assertIn("image", response.data["errors"])
        self.assertEqual(self.client.post(reverse("seo:images"), {}, format="multipart").status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(SeoImage.objects.exists())

    def test_text_limits(self) -> None:
        response = self._upload(alt_text="a" * 151)
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("alt_text", response.data["errors"])
        self.assertFalse(SeoImage.objects.exists())

    def test_edit_search_history_and_restore(self) -> None:
        image_id = self._upload(alt_text="First", title="Chair").data["id"]
        url = reverse("seo:image", args=[image_id])
        self.assertEqual(self.client.put(url, {"alt_text": "Second"}, format="json").data["alt_text"], "Second")
        self.assertFalse(self.client.put(url, {"alt_text": "Second"}, format="json").data["changed"])
        self.assertEqual(self.client.get(reverse("seo:images"), {"search": "chair"}).data["count"], 1)
        self.assertEqual(self.client.get(reverse("seo:images"), {"search": "table"}).data["count"], 0)
        history = self.client.get(reverse("seo:image-history"), {"image_id": image_id}).data["results"]
        self.assertEqual([item["values"]["alt_text"] for item in history], ["Second", "First"])
        restored = self.client.post(reverse("seo:image-restore"), {"version_id": history[1]["id"]}, format="json")
        self.assertEqual(restored.status_code, status.HTTP_200_OK)
        self.assertEqual(SeoImage.objects.get().alt_text, "First")
        self.assertTrue(ActivityLog.objects.filter(action="seo_image_restored").exists())

    def test_delete_removes_the_file_but_not_while_a_page_uses_it(self) -> None:
        data = self._upload().data
        url = reverse("seo:image", args=[data["id"]])
        SeoOverride.objects.create(path="/about", og_image=data["file_url"])
        self.assertEqual(self.client.get(url).data["used_by"], ["/about"])
        refused = self.client.delete(url)
        self.assertEqual(refused.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("/about", refused.data["errors"]["id"])
        SeoOverride.objects.all().delete()
        path = SeoImage.objects.get().storage_path
        with self.captureOnCommitCallbacks(execute=True):
            self.assertEqual(self.client.delete(url).status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(SeoImage.objects.exists())
        self.assertFalse(default_storage.exists(path))
        self.assertEqual(self.client.delete(url).status_code, status.HTTP_404_NOT_FOUND)

    @override_settings(PUBLIC_API_BASE_URL="https://api.assethive3d.com")
    def test_a_library_picture_can_be_a_share_image(self) -> None:
        # Live pictures have https:// addresses (R2); locally the backend's own address is used.
        url = self._upload().data["file_url"]
        self.assertTrue(url.startswith("https://api.assethive3d.com/"))
        response = self.client.put(reverse("seo:page"), {"path": "/about", "og_image": url}, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)


@override_settings(FRONTEND_BASE_URL="https://assethive3d.com", SEO_CONSOLE_ALLOWED_IPS=[])
class GalleryAltTextTests(APITestCase):
    def setUp(self) -> None:
        self.client.force_authenticate(_user("gallery@example.com"))
        furniture = Category.objects.create(name="Furniture", slug="furniture")
        self.chair = Product.objects.create(
            category=furniture, name="Oak Chair", slug="oak-chair", price=Decimal("29.99"), status=Product.Status.PUBLISHED
        )
        self.second = ProductImage.objects.create(product=self.chair, image_url="https://cdn.example/2.webp", display_order=1)
        self.main = ProductImage.objects.create(product=self.chair, image_url="https://cdn.example/1.webp", display_order=5, is_primary=True)
        draft = Product.objects.create(category=furniture, name="Draft", slug="draft", price=Decimal("1"), status=Product.Status.DRAFT)
        ProductImage.objects.create(product=draft, image_url="https://cdn.example/d.webp")
        tools = PluginCategory.objects.create(name="Tools", slug="tools", is_active=True)
        self.kit = Plugin.objects.create(category=tools, name="UV Kit", slug="uv-kit", price=Decimal("5"), status=Plugin.Status.PUBLISHED)
        self.kit_picture = PluginImage.objects.create(plugin=self.kit, image_url="https://cdn.example/p.webp", is_primary=True)

    def _save(self, kind: str, slug: str, pictures):
        return self.client.put(reverse("seo:gallery"), {"kind": kind, "slug": slug, "pictures": pictures}, format="json")

    def test_the_list_counts_pictures_without_alt_text(self) -> None:
        data = self.client.get(reverse("seo:galleries"), {"kind": "model"}).data
        self.assertEqual([(item["slug"], item["picture_count"], item["missing_count"]) for item in data["results"]], [("oak-chair", 2, 2)])
        self._save("model", "oak-chair", [{"id": str(self.main.id), "alt_text": "Oak chair, front"}, {"id": str(self.second.id), "alt_text": "Oak chair, back"}])
        self.assertEqual(self.client.get(reverse("seo:galleries"), {"kind": "model", "filter": "missing"}).data["count"], 0)
        self.assertEqual(self.client.get(reverse("seo:galleries"), {"kind": "plugin"}).data["results"][0]["slug"], "uv-kit")

    def test_the_gallery_is_in_page_order_with_built_in_text(self) -> None:
        data = self.client.get(reverse("seo:gallery"), {"kind": "model", "slug": "oak-chair"}).data
        self.assertEqual([picture["id"] for picture in data["pictures"]], [str(self.main.id), str(self.second.id)])
        self.assertEqual(data["pictures"][1]["default_alt"], "Oak Chair 3D model, image 2")
        self.assertEqual(self.client.get(reverse("seo:gallery"), {"kind": "model", "slug": "draft"}).status_code, status.HTTP_404_NOT_FOUND)

    def test_saving_alt_text_shows_on_the_public_api_and_clears_the_edge_copy(self) -> None:
        with (
            patch("config.edge_cache.request_purge") as purge,
            patch("seo.services._tell_indexnow") as indexnow,
            self.captureOnCommitCallbacks(execute=True),
        ):
            response = self._save("model", "oak-chair", [{"id": str(self.second.id), "alt_text": "  Oak chair,\n side view "}])
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual(response.data["changed"], 1)
        purge.assert_called_once_with()
        indexnow.assert_called_once_with("/products/oak-chair")
        self.second.refresh_from_db()
        self.assertEqual(self.second.alt_text, "Oak chair, side view")
        public = self.client.get("/api/v1/products/oak-chair/").json()
        self.assertIn("Oak chair, side view", [image.get("alt_text") for image in public["images"]])
        log = ActivityLog.objects.get(action="seo_picture_alt_saved")
        self.assertEqual(log.metadata, {"path": "/products/oak-chair", "changed": 1})

    def test_plugin_pictures_too(self) -> None:
        self._save("plugin", "uv-kit", [{"id": str(self.kit_picture.id), "alt_text": "UV Kit panel in Blender"}])
        self.kit_picture.refresh_from_db()
        self.assertEqual(self.kit_picture.alt_text, "UV Kit panel in Blender")

    def test_pictures_from_another_page_or_too_long_are_refused(self) -> None:
        other = self._save("model", "oak-chair", [{"id": str(self.kit_picture.id), "alt_text": "x"}])
        self.assertEqual((other.status_code, other.data["code"]), (status.HTTP_400_BAD_REQUEST, "stale"))
        long = self._save("model", "oak-chair", [{"id": str(self.main.id), "alt_text": "a" * 151}])
        self.assertEqual(long.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn(str(self.main.id), long.data["errors"])
        self.assertEqual(self._save("model", "oak-chair", []).status_code, status.HTTP_400_BAD_REQUEST)
        self.assertEqual(self._save("shop", "oak-chair", [{"id": str(self.main.id), "alt_text": "x"}]).status_code, status.HTTP_400_BAD_REQUEST)

    def test_gallery_history_and_restore(self) -> None:
        self._save("model", "oak-chair", [{"id": str(self.main.id), "alt_text": "One"}])
        self._save("model", "oak-chair", [{"id": str(self.main.id), "alt_text": "Two"}])
        history = self.client.get(reverse("seo:image-history"), {"path": "/products/oak-chair"}).data["results"]
        self.assertEqual([item["label"] for item in history], ["Oak Chair, picture 1"] * 2)
        self.client.post(reverse("seo:image-restore"), {"version_id": history[1]["id"]}, format="json")
        self.main.refresh_from_db()
        self.assertEqual(self.main.alt_text, "One")
        self.assertTrue(ActivityLog.objects.filter(action="seo_picture_alt_restored").exists())
        self.assertEqual(self.client.get(reverse("seo:image-history")).data["count"], 0)
