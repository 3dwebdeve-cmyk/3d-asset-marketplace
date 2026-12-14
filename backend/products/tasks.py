"""Background work for products, run by the background job processor."""

from __future__ import annotations

from celery import shared_task

SCAN_PACKAGE_CONTENTS_TASK = "products.scan_package_contents"
INDEXNOW_SUBMIT_TASK = "products.indexnow_submit"
EDGE_CACHE_PURGE_TASK = "products.edge_cache_purge"


@shared_task(name=INDEXNOW_SUBMIT_TASK)
def indexnow_submit_task(urls: list[str]) -> None:
    """Tell IndexNow these public addresses changed. A failure raises, so the job processor
    retries it with backoff and gives up after five tries."""
    from products.indexnow import submit

    submit(urls)


@shared_task(name=EDGE_CACHE_PURGE_TASK)
def edge_cache_purge_task() -> None:
    """Drop the shop's edge copy of the public catalog (config/edge_cache.py). A failure raises,
    so the job processor retries it with backoff; the copy also runs out by itself."""
    from config.edge_cache import purge_catalog

    purge_catalog()


@shared_task(name=SCAN_PACKAGE_CONTENTS_TASK)
def scan_package_contents_task(file_ids: list[str]) -> None:
    """Read what each package zip holds (products.zip_contents). A zip that cannot be read is
    logged and keeps its old contents: the job does not fail, so it is not retried."""
    from products.models import ProductFile
    from products.zip_contents import scan_package

    rows = ProductFile.objects.filter(pk__in=file_ids, is_preview=False).exclude(package_kind="")
    for row in rows:
        scan_package(row)
