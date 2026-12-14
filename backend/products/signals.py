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


# Saves that touch only other fields (prices, counters, QA notes...) change nothing a search engine shows.
_INDEXNOW_FIELDS = frozenset(
    {"slug", "status", "category", "category_id", "name", "description", "short_description", "thumbnail"}
)


def _indexnow_before_save(sender, instance, update_fields=None, raw=False, **kwargs) -> None:
    """Remember what the model's public address and status were, for the after-save check."""
    from products.indexnow import is_enabled

    instance._indexnow_before = None
    if raw or not is_enabled() or instance._state.adding or instance.pk is None:
        return
    if update_fields is not None and not _INDEXNOW_FIELDS.intersection(update_fields):
        return
    instance._indexnow_before = (
        sender.objects.filter(pk=instance.pk).values_list("status", "slug").first()
    )


def _indexnow_after_save(sender, instance, created=False, update_fields=None, raw=False, **kwargs) -> None:
    """Queue an IndexNow ping when a model goes live, changes while live, or stops being live."""
    from config.celery_utils import enqueue_after_commit
    from products.indexnow import fresh_urls, is_enabled, product_urls
    from products.tasks import indexnow_submit_task

    if raw or not is_enabled():
        return
    if update_fields is not None and not _INDEXNOW_FIELDS.intersection(update_fields):
        return
    published = sender.Status.PUBLISHED
    before = getattr(instance, "_indexnow_before", None)
    was_live = before is not None and before[0] == published
    if instance.status != published and not was_live:
        return  # a draft or hidden model that was never live: nothing to tell anyone
    category = instance.category
    urls = fresh_urls(product_urls(instance.slug, category.slug, category.is_active))
    if before is not None and before[1] and before[1] != instance.slug:
        # The old address now redirects; a rename is rare, so it is never held back as a repeat.
        urls += product_urls(before[1], category.slug, category.is_active)[:1]
    if urls:
        enqueue_after_commit(indexnow_submit_task, urls)


def connect_indexnow_signals() -> None:
    from django.db.models.signals import post_save, pre_save

    from products.models import Product

    pre_save.connect(_indexnow_before_save, sender=Product, dispatch_uid="indexnow-before-product")
    post_save.connect(_indexnow_after_save, sender=Product, dispatch_uid="indexnow-after-product")


# Saves that touch only these fields are staff notes, never shown to visitors.
_PRIVATE_ONLY_FIELDS = frozenset({"qa_notes", "pending_update", "updated_at"})


def _purge_edge_cache_after_save(sender, update_fields=None, raw=False, **kwargs) -> None:
    """A change to what visitors see: drop the Worker's stored copy of the catalog."""
    if raw:
        return
    if update_fields is not None and set(update_fields) <= _PRIVATE_ONLY_FIELDS:
        return
    from config.edge_cache import request_purge

    request_purge()


def _purge_edge_cache(sender, **kwargs) -> None:
    from config.edge_cache import request_purge

    request_purge()


def connect_edge_cache_signals() -> None:
    """Every model whose rows the public catalog shows (see config/edge_cache.py)."""
    from categories.models import Category
    from plugins.models import Plugin, PluginCategory, PluginFile, PluginImage
    from products.models import Product, ProductFile, ProductImage, Sale, SaleItem

    models = (
        Product, ProductImage, ProductFile, Sale, SaleItem,
        Category, Plugin, PluginCategory, PluginImage, PluginFile,
    )
    for model in models:
        post_save.connect(
            _purge_edge_cache_after_save, sender=model, dispatch_uid=f"edge-cache-save-{model.__name__}"
        )
        post_delete.connect(
            _purge_edge_cache, sender=model, dispatch_uid=f"edge-cache-delete-{model.__name__}"
        )
