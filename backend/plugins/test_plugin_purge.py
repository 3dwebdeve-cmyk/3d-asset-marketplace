"""Permanent delete of an archived plugin (POST /api/v1/admin/plugins/<id>/purge/)."""

from __future__ import annotations

import tempfile
from decimal import Decimal

from django.core.cache import cache
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from django.test import override_settings
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

from accounts.models import ActivityLog, Role, User
from cart.models import Cart, CartItem
from orders.models import Order, OrderItem
from plugins.models import Plugin, PluginCategory, PluginFile, PluginImage
from wishlist.models import WishlistItem

PASSWORD = "Purge-Strong-Pass-2026!"


@override_settings(MEDIA_ROOT=tempfile.mkdtemp())
class AdminPluginPurgeTests(APITestCase):
    def setUp(self) -> None:
        cache.clear()
        self.category = PluginCategory.objects.create(name="Max", slug="max", code="MAX")
        self.admin = User.objects.create_user(
            email="plugin-purge-admin@example.com",
            full_name="Plugin Purge Admin",
            password=PASSWORD,
            role=Role.objects.get(role_name="Administrator"),
            email_verified=True,
        )
        self.customer = User.objects.create_user(
            email="plugin-purge-customer@example.com",
            full_name="Customer",
            password=PASSWORD,
            role=Role.objects.get(role_name="Customer"),
            email_verified=True,
        )

    def _login(self, user: User) -> None:
        from accounts.services import AuthenticationService

        access = AuthenticationService.build_tokens(user, mfa=True)["access"]
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {access}")

    def _plugin(self, name: str, *, plugin_id: str | None = None, **fields) -> Plugin:
        return Plugin.objects.create(
            category=self.category,
            name=name,
            slug=Plugin.build_slug(name),
            plugin_id=plugin_id,
            price=Decimal("9.00"),
            status=fields.pop("status", Plugin.Status.ARCHIVED),
            **fields,
        )

    def _url(self, plugin_pk) -> str:
        return reverse("plugins_admin:admin-plugin-purge", kwargs={"plugin_id": plugin_pk})

    def _order_for(self, plugin: Plugin) -> None:
        order = Order.objects.create(
            user=self.customer,
            invoice_number=f"INV-PURGE-{plugin.slug}",
            total_amount=Decimal("9.00"),
            order_status=Order.OrderStatus.PAID,
            payment_status=Order.PaymentStatus.PAID,
        )
        OrderItem.objects.create(
            order=order,
            product_type="plugin",
            product_id=plugin.pk,
            quantity=1,
            purchase_price=Decimal("9.00"),
        )

    def test_archived_unsold_plugin_is_deleted_with_all_its_files(self) -> None:
        plugin = self._plugin("Old Tool", plugin_id="PLG-MAX-000001")
        own_keys = [
            default_storage.save(f"plugins/images/{plugin.pk}/a.webp", ContentFile(b"x")),
            default_storage.save(f"plugins/files/{plugin.pk}/pack.zip", ContentFile(b"x")),
            default_storage.save("plugins/PLG-MAX-000001/PLG-MAX-000001.zip", ContentFile(b"x")),
            default_storage.save("plugins/PLG-MAX-000001/thumb.jpg", ContentFile(b"x")),
            default_storage.save("free-plugins/PLG-MAX-000001/thumb.jpg", ContentFile(b"x")),
        ]
        # A neighbour whose ID starts the same way must be left alone.
        other_key = default_storage.save("plugins/PLG-MAX-0000010/keep.zip", ContentFile(b"x"))
        PluginImage.objects.create(plugin=plugin, image_url=f"/media/{own_keys[0]}")
        PluginFile.objects.create(
            plugin=plugin,
            file_name="pack.zip",
            file_format="zip",
            file_size=1,
            storage_path=own_keys[2],
            is_primary=True,
        )
        cart, _ = Cart.objects.get_or_create(user=self.customer)
        CartItem.objects.create(cart=cart, product_type="plugin", product_id=plugin.pk, quantity=1)
        WishlistItem.objects.create(user=self.customer, product_type="plugin", product_id=plugin.pk)
        self._login(self.admin)

        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.post(self._url(plugin.pk), {}, format="json")

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertEqual(response.data["deleted"], str(plugin.pk))
        self.assertFalse(Plugin.objects.filter(pk=plugin.pk).exists())
        self.assertFalse(PluginImage.objects.filter(plugin_id=plugin.pk).exists())
        self.assertFalse(PluginFile.objects.filter(plugin_id=plugin.pk).exists())
        self.assertFalse(CartItem.objects.filter(product_id=plugin.pk).exists())
        self.assertFalse(WishlistItem.objects.filter(product_id=plugin.pk).exists())
        for key in own_keys:
            self.assertFalse(default_storage.exists(key), key)
        self.assertTrue(default_storage.exists(other_key))
        self.assertTrue(
            ActivityLog.objects.filter(action="plugin_purge", target_id=str(plugin.pk)).exists()
        )

    def test_hand_made_plugin_without_plugin_id_is_deleted(self) -> None:
        plugin = self._plugin("Hand Made")
        key = default_storage.save(f"plugins/images/{plugin.pk}/a.webp", ContentFile(b"x"))
        self._login(self.admin)

        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.post(self._url(plugin.pk), {}, format="json")

        self.assertEqual(response.status_code, status.HTTP_200_OK, response.data)
        self.assertFalse(Plugin.objects.filter(pk=plugin.pk).exists())
        self.assertFalse(default_storage.exists(key))

    def test_bought_plugin_is_refused_and_stays_archived(self) -> None:
        plugin = self._plugin("Sold Tool", plugin_id="PLG-MAX-000002")
        key = default_storage.save("plugins/PLG-MAX-000002/PLG-MAX-000002.zip", ContentFile(b"x"))
        self._order_for(plugin)
        self._login(self.admin)

        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.post(self._url(plugin.pk), {}, format="json")

        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT, response.data)
        self.assertIn("customer's order", str(response.data))
        plugin.refresh_from_db()
        self.assertEqual(plugin.status, Plugin.Status.ARCHIVED)
        self.assertTrue(default_storage.exists(key))

    def test_plugin_that_is_not_archived_is_refused(self) -> None:
        plugin = self._plugin("Live Tool", status=Plugin.Status.PUBLISHED)
        self._login(self.admin)

        response = self.client.post(self._url(plugin.pk), {}, format="json")

        self.assertEqual(response.status_code, status.HTTP_409_CONFLICT, response.data)
        self.assertTrue(Plugin.objects.filter(pk=plugin.pk).exists())

    def test_unknown_plugin_is_not_found(self) -> None:
        self._login(self.admin)
        response = self.client.post(
            self._url("00000000-0000-0000-0000-000000000000"), {}, format="json"
        )
        self.assertEqual(response.status_code, status.HTTP_404_NOT_FOUND)

    def test_customer_cannot_purge(self) -> None:
        plugin = self._plugin("Guarded Tool")
        self._login(self.customer)
        response = self.client.post(self._url(plugin.pk), {}, format="json")
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertTrue(Plugin.objects.filter(pk=plugin.pk).exists())
