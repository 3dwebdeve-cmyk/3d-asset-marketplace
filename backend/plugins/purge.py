"""Permanently delete an archived plugin, with every file it has in storage.

The same rules as models (products.purge): only an archived plugin that is in no order can
be deleted, because an order line is how a buyer downloads it. The database rows go in one
transaction; the stored files are erased after it commits, so a storage hiccup never undoes
the delete (it is logged instead).
"""

from __future__ import annotations

import re
from uuid import UUID

from django.db import transaction

from config.media import FREE_PLUGINS_PREFIX, PLUGIN_PUBLIC_PREFIX
from plugins.models import PLUGIN_ID_PATTERN, Plugin
from plugins.services import PluginError
from plugins.storage import PluginMediaStorageService
from products.purge import erase_stored_files

NOT_ARCHIVED_MESSAGE = "Archive this plugin before deleting it permanently."
HAS_ORDERS_MESSAGE = (
    "This plugin is in a customer's order, so it cannot be deleted permanently. "
    "It stays archived so buyers keep their downloads."
)

_PLUGIN_ID_REGEX = re.compile(PLUGIN_ID_PATTERN)


def storage_prefixes(plugin: Plugin) -> list[str]:
    """Every folder that holds this plugin's files, in both buckets.

    Console uploads live under plugins/{images,files}/<id>/; uploader files under
    plugins/<Plugin_ID>/ and free-plugins/<Plugin_ID>/. Plugin IDs are unique, so those
    folders belong to this plugin alone.
    """
    pk = str(plugin.pk)
    prefixes = [
        f"{PluginMediaStorageService.IMAGE_PREFIX}{pk}",
        f"{PluginMediaStorageService.FILE_PREFIX}{pk}",
    ]
    external_id = plugin.plugin_id or ""
    # The Plugin_ID pattern has no "/" or "..", so it can never point outside its own folder.
    if _PLUGIN_ID_REGEX.fullmatch(external_id):
        prefixes += [
            f"{PLUGIN_PUBLIC_PREFIX}{external_id}",
            f"{FREE_PLUGINS_PREFIX}{external_id}",
        ]
    return [prefix.rstrip("/") for prefix in prefixes]


@transaction.atomic
def purge_archived_plugin(plugin_pk: UUID) -> dict[str, str]:
    """Delete an archived, never-ordered plugin for good. Returns its name and Plugin ID."""
    from cart.models import CartItem
    from downloads.models import DownloadHistory
    from orders.models import OrderItem
    from reviews.models import Review
    from wishlist.models import WishlistItem

    plugin = Plugin.objects.select_for_update().filter(pk=plugin_pk).first()
    if plugin is None:
        raise PluginError("Plugin not found.")
    if plugin.status != Plugin.Status.ARCHIVED:
        raise PluginError(NOT_ARCHIVED_MESSAGE, field="status")
    if OrderItem.objects.filter(
        product_type=OrderItem.ProductType.PLUGIN, product_id=plugin.pk
    ).exists():
        raise PluginError(HAS_ORDERS_MESSAGE, field="orders")

    summary = {"name": plugin.name, "plugin_id": plugin.plugin_id or ""}
    prefixes = storage_prefixes(plugin)

    # Rows that point at the plugin by id only (no foreign key, so no cascade).
    for model in (CartItem, WishlistItem, Review, DownloadHistory):
        model.objects.filter(product_type="plugin", product_id=plugin.pk).delete()
    # Images and files cascade with the plugin.
    plugin.delete()

    transaction.on_commit(lambda: erase_stored_files(prefixes))
    return summary
