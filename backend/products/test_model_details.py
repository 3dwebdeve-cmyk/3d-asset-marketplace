"""The model type, texture type and GLB stats from the upload, and what each package zip holds."""

from __future__ import annotations

import io
import os
import re
import tempfile
import zipfile
from decimal import Decimal
from unittest.mock import patch

from django.core.cache import cache
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.core.management import call_command
from django.test import SimpleTestCase, TestCase, override_settings
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

from categories.models import Category
from products import zip_contents
from products.models import Product, ProductFile
from products.test_catalog_import import CatalogImportTestBase, _happy_item
from products.testing import sell_package
from products.zip_contents import read_zip_names, scan_package, summarize

# A zip laid out as the Model ID Tool builds a 3ds Max package.
UPLOADER_NAMES = [
    "Modern_Chair/",
    "Modern_Chair/3ds Max/chair.max",
    "Modern_Chair/3ds Max/wood_bump.jpeg",
    "Modern_Chair/FBX/chair.fbx",
    "Modern_Chair/FBX/chair_low.FBX",
    "Modern_Chair/Rendered Outputs/render_01.jpg",
    "Modern_Chair/RENDER_IMAGES/close/render_02.png",
    "Modern_Chair/Textures/chair_BaseColor.png",
    "Modern_Chair/Textures/chair_Normal.png",
    "Modern_Chair/Textures/Thumbs.db",
    "Modern_Chair/FBX/chair.mtl",
    "Modern_Chair/readme.txt",
]


def put_file(key: str, data: bytes) -> None:
    """Store ``data`` at exactly ``key``, replacing a file an earlier test left there."""
    if default_storage.exists(key):
        default_storage.delete(key)
    default_storage.save(key, ContentFile(data))


def make_zip(names: list[str], *, padding: int = 0) -> bytes:
    """A real zip holding ``names`` (small text), plus one stored file of ``padding`` bytes."""
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        if padding:
            archive.writestr("Modern_Chair/FBX/big.bin", os.urandom(padding), zipfile.ZIP_STORED)
        for name in names:
            if not name.endswith("/"):
                archive.writestr(name, b"x")
    return buffer.getvalue()


class SummarizeTests(SimpleTestCase):
    def test_sorts_model_files_textures_and_renders_like_the_uploader_lays_them_out(self) -> None:
        self.assertEqual(
            summarize(UPLOADER_NAMES),
            {
                "models": {"MAX": 1, "FBX": 2},
                # The bump map beside the .max is a texture too; Thumbs.db, .mtl and .txt are not.
                "textures": 3,
                "texture_formats": ["JPG", "PNG"],
                "renders": 2,
            },
        )

    def test_model_formats_follow_a_fixed_order(self) -> None:
        summary = summarize(["a/x.glb", "a/x.obj", "a/x.blend", "a/x.max"])
        self.assertEqual(list(summary["models"]), ["MAX", "OBJ", "BLEND", "GLB"])

    def test_an_empty_zip_holds_nothing(self) -> None:
        self.assertEqual(
            summarize([]),
            {"models": {}, "textures": 0, "texture_formats": [], "renders": 0},
        )


@override_settings(MEDIA_ROOT=tempfile.mkdtemp())
class ScanPackageLocalTests(TestCase):
    def setUp(self) -> None:
        category = Category.objects.create(name="Furniture", slug="furniture")
        self.product = Product.objects.create(
            category=category, name="Oak Chair", slug="oak-chair", price=Decimal("0.00")
        )
        self.row = sell_package(self.product, "3ds_max", price="12.00")
        self.row.storage_path = "models/OAK-000001/OAK-000001_3ds_max.zip"
        self.row.save()

    def test_reads_the_zip_and_stores_what_it_holds_without_touching_the_price(self) -> None:
        put_file(self.row.storage_path, make_zip(UPLOADER_NAMES))

        self.assertTrue(scan_package(self.row))

        self.row.refresh_from_db()
        self.assertEqual(self.row.contents["models"], {"MAX": 1, "FBX": 2})
        self.assertEqual(self.row.contents["renders"], 2)
        self.assertEqual(self.row.price, Decimal("12.00"))

    def test_a_missing_or_broken_zip_keeps_the_old_contents(self) -> None:
        ProductFile.objects.filter(pk=self.row.pk).update(contents={"textures": 5})
        self.row.refresh_from_db()

        with self.assertLogs("products.zip_contents", "WARNING"):
            self.assertFalse(scan_package(self.row))
        put_file(self.row.storage_path, b"not a zip")
        with self.assertLogs("products.zip_contents", "WARNING"):
            self.assertFalse(scan_package(self.row))

        self.row.refresh_from_db()
        self.assertEqual(self.row.contents, {"textures": 5})

    def test_the_command_reads_packages_not_read_yet(self) -> None:
        put_file(self.row.storage_path, make_zip(UPLOADER_NAMES))
        output = io.StringIO()

        call_command("scan_package_contents", stdout=output)

        self.row.refresh_from_db()
        self.assertEqual(self.row.contents["textures"], 3)
        self.assertIn("1 package(s) read, 0 could not be read.", output.getvalue())


class _FakeR2:
    """Serves byte ranges of stored objects the way R2 does, and counts what it sent."""

    def __init__(self, objects: dict[tuple[str, str], bytes]) -> None:
        self.objects = objects
        self.bytes_sent = 0
        self.buckets: list[str] = []

    def head_object(self, *, Bucket: str, Key: str) -> dict:
        self.buckets.append(Bucket)
        return {"ContentLength": len(self.objects[(Bucket, Key)])}

    def get_object(self, *, Bucket: str, Key: str, Range: str) -> dict:
        start, end = (int(part) for part in re.fullmatch(r"bytes=(\d+)-(\d+)", Range).groups())
        data = self.objects[(Bucket, Key)][start : end + 1]
        self.bytes_sent += len(data)
        return {"Body": io.BytesIO(data)}


@override_settings(R2_ENABLED=True, R2_PRIVATE_BUCKET="private-bucket", R2_PUBLIC_BUCKET="public-bucket")
class ReadZipOnR2Tests(SimpleTestCase):
    def test_reads_only_the_list_at_the_end_of_the_zip(self) -> None:
        data = make_zip(UPLOADER_NAMES, padding=3 * 1024 * 1024)
        fake = _FakeR2({("private-bucket", "models/OAK-000001/OAK-000001_whole.zip"): data})

        with patch.object(zip_contents, "private_s3_client", return_value=fake):
            names = read_zip_names("models/OAK-000001/OAK-000001_whole.zip")

        self.assertIn("Modern_Chair/3ds Max/chair.max", names)
        # The zip is over 3 MB; reading its list fetched a small part of it.
        self.assertLess(fake.bytes_sent, 200 * 1024)

    def test_a_free_model_zip_is_read_from_the_public_bucket(self) -> None:
        key = "free-models/OAK-000001/OAK-000001_whole.zip"
        fake = _FakeR2({("public-bucket", key): make_zip(["a/b.fbx"])})

        with patch.object(zip_contents, "private_s3_client", return_value=fake):
            self.assertEqual(read_zip_names(key), ["a/b.fbx"])
        self.assertEqual(fake.buckets, ["public-bucket"])

    def test_stops_reading_past_the_limit(self) -> None:
        key = "models/OAK-000001/OAK-000001_whole.zip"
        fake = _FakeR2({("private-bucket", key): make_zip(UPLOADER_NAMES)})

        with (
            patch.object(zip_contents, "private_s3_client", return_value=fake),
            patch.object(zip_contents, "MAX_BYTES_READ", 16),
            self.assertRaises(zip_contents.ZipReadLimitError),
        ):
            read_zip_names(key)


class ImportModelDetailsTests(CatalogImportTestBase):
    def setUp(self) -> None:
        super().setUp()
        self._authenticate_as_admin()

    def _import(self, batch: str = "2026-12-11-run-01", **fields: object) -> Product:
        response = self._post_batch([_happy_item(**fields)], batch_id=batch)
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        return Product.objects.get(sku="MDL-000142")

    def test_a_new_upload_saves_the_type_texture_type_and_stats(self) -> None:
        product = self._import(
            model_type="REAL TIME ASSET",
            texture_type="  VRay   Shader ",
            material_count=4,
            vertex_count=8231,
            texture_map_types=["Diffuse", "Normal", "Diffuse"],
            texture_resolutions=["4096 x 4096"],
            texture_file_formats=["PNG"],
        )

        self.assertEqual(product.model_type, Product.ModelType.REAL_TIME)
        self.assertEqual(product.texture_type, "VRay Shader")
        self.assertEqual(product.material_count, 4)
        self.assertEqual(product.vertex_count, 8231)
        self.assertEqual(product.texture_map_types, ["Diffuse", "Normal"])
        self.assertEqual(product.texture_resolutions, ["4096 x 4096"])
        self.assertEqual(product.texture_file_formats, ["PNG"])

    def test_values_it_does_not_understand_are_left_out_and_the_row_still_imports(self) -> None:
        product = self._import(
            model_type="LOW POLY",
            texture_type=12,
            material_count="four",
            vertex_count=True,
            texture_map_types="Diffuse",
        )

        self.assertEqual(product.model_type, "")
        self.assertEqual(product.texture_type, "")
        self.assertIsNone(product.material_count)
        self.assertIsNone(product.vertex_count)
        self.assertEqual(product.texture_map_types, [])

    def test_a_re_upload_keeps_the_admins_type_and_fills_only_what_is_empty(self) -> None:
        product = self._import(model_type="HIGH POLY", material_count=2)
        Product.objects.filter(pk=product.pk).update(model_type=Product.ModelType.SCENE)

        product = self._import(
            batch="2026-12-11-run-02", model_type="MID POLY", texture_type="PBR", material_count=6
        )

        self.assertEqual(product.model_type, Product.ModelType.SCENE)
        self.assertEqual(product.texture_type, "PBR")
        self.assertEqual(product.material_count, 6)

    def test_the_import_reads_what_each_package_zip_holds(self) -> None:
        item = _happy_item()
        key = item["media"]["packages"][0]["key"]
        put_file(key, make_zip(UPLOADER_NAMES))

        response = self._post_batch([item])

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        row = ProductFile.objects.get(product__sku="MDL-000142", storage_path=key)
        self.assertEqual(row.contents["models"], {"MAX": 1, "FBX": 2})
        self.assertEqual(row.contents["textures"], 3)


class ModelDetailsAPITests(APITestCase):
    def setUp(self) -> None:
        cache.clear()
        category = Category.objects.create(name="Furniture", slug="furniture")
        self.product = Product.objects.create(
            category=category,
            name="Oak Chair",
            slug="oak-chair",
            price=Decimal("10.00"),
            status=Product.Status.PUBLISHED,
            model_type=Product.ModelType.HIGH_POLY,
            texture_type="PBR",
            material_count=3,
            texture_map_types=["Diffuse", "Normal"],
        )
        package = sell_package(self.product, price="10.00")
        ProductFile.objects.filter(pk=package.pk).update(
            contents={"models": {"FBX": 1}, "textures": 2, "texture_formats": ["PNG"], "renders": 0}
        )

    def test_the_product_page_gets_the_details_and_each_packages_contents(self) -> None:
        response = self.client.get(reverse("products:product-detail", kwargs={"slug": "oak-chair"}))

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["model_type"], "high_poly")
        self.assertEqual(response.data["texture_type"], "PBR")
        self.assertEqual(response.data["material_count"], 3)
        self.assertEqual(response.data["texture_map_types"], ["Diffuse", "Normal"])
        self.assertEqual(response.data["packages"][0]["contents"]["models"], {"FBX": 1})

    def test_the_card_list_gets_the_model_type(self) -> None:
        response = self.client.get(reverse("products:product-list"))

        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["results"][0]["model_type"], "high_poly")


class AdminEditModelDetailsTests(CatalogImportTestBase):
    def setUp(self) -> None:
        super().setUp()
        self._authenticate_as_admin()
        self.product = Product.objects.create(
            category=self.furniture, name="Oak Chair", slug="oak-chair", price=Decimal("0.00")
        )
        self.url = reverse("products_admin:admin-product-detail", kwargs={"product_id": self.product.pk})

    def test_the_admin_sets_and_clears_the_type_and_texture_type(self) -> None:
        response = self.client.patch(
            self.url, {"model_type": "scene", "texture_type": " PBR "}, format="json"
        )
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.product.refresh_from_db()
        self.assertEqual((self.product.model_type, self.product.texture_type), ("scene", "PBR"))

        response = self.client.patch(self.url, {"model_type": "", "texture_type": ""}, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.product.refresh_from_db()
        self.assertEqual((self.product.model_type, self.product.texture_type), ("", ""))

    def test_a_type_not_on_the_list_is_refused(self) -> None:
        response = self.client.patch(self.url, {"model_type": "low_poly"}, format="json")

        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
