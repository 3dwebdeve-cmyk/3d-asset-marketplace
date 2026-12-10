"""Keep sitemap.xml in step with the catalog: a change to what is published clears its cache."""

from __future__ import annotations

from django.db.models.signals import post_delete, post_save

# Saves that touch only these fields (prices, counters, QA notes...) never change the sitemap.
_SITEMAP_FIELDS = frozenset(
    {"slug", "status", "category", "category_id", "thumbnail", "is_active", "image_url", "product", "product_id"}
)


def _clear_if_listed_fields(sender, update_fields=None, raw=False, **kwargs) -> None:
    if raw:
        return
    if update_fields is not None and not _SITEMAP_FIELDS.intersection(update_fields):
        return
    from config.sitemap import clear_sitemap_cache

    clear_sitemap_cache()


def _clear(sender, **kwargs) -> None:
    from config.sitemap import clear_sitemap_cache

    clear_sitemap_cache()


def connect_sitemap_signals() -> None:
    from categories.models import Category
    from plugins.models import Plugin
    from products.models import Product, ProductImage

    for model in (Product, ProductImage, Category, Plugin):
        post_save.connect(_clear_if_listed_fields, sender=model, dispatch_uid=f"sitemap-save-{model.__name__}")
        post_delete.connect(_clear, sender=model, dispatch_uid=f"sitemap-delete-{model.__name__}")
