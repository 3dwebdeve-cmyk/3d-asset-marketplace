"""Clear the shop's edge copy of the public catalog when the catalog changes.

The Cloudflare Worker keeps catalog answers (and the product data its server-rendered pages are
built from) for a few minutes, all stored with the cache tag ``CATALOG_CACHE_TAG``. After an admin
saves a model, plugin or category, this asks Cloudflare to drop everything with that tag in every
data center, so the change shows at once instead of when the copy runs out.

Off unless CLOUDFLARE_ZONE_ID and CLOUDFLARE_CACHE_PURGE_TOKEN are both set, so local, test and
staging runs never call Cloudflare. If a purge fails the copy simply runs out on its own.
"""

from __future__ import annotations

import json
import logging
from datetime import timedelta
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from django.conf import settings
from django.utils import timezone

logger = logging.getLogger(__name__)

# The same tag the Worker puts on what it stores (frontend/worker/edgeCache.ts).
CATALOG_CACHE_TAG = "catalog"
PURGE_TASK_NAME = "products.edge_cache_purge"
API = "https://api.cloudflare.com/client/v4/zones/{zone}/purge_cache"
TIMEOUT_SECONDS = 10
# A burst of saves (an import, an admin editing several fields) becomes one purge: the job waits
# this long before it runs, and a save made while one is still waiting adds nothing.
PURGE_DELAY_SECONDS = 5


class EdgeCachePurgeError(Exception):
    """The purge failed; the background job retries it."""


def is_enabled() -> bool:
    return bool(
        getattr(settings, "CLOUDFLARE_ZONE_ID", "")
        and getattr(settings, "CLOUDFLARE_CACHE_PURGE_TOKEN", "")
    )


def purge_catalog() -> bool:
    """Ask Cloudflare to drop every stored copy tagged ``catalog``. Returns False when off."""
    if not is_enabled():
        return False
    request = Request(
        API.format(zone=settings.CLOUDFLARE_ZONE_ID),
        data=json.dumps({"tags": [CATALOG_CACHE_TAG]}).encode(),
        method="POST",
        headers={
            "content-type": "application/json",
            "authorization": f"Bearer {settings.CLOUDFLARE_CACHE_PURGE_TOKEN}",
        },
    )
    try:
        with urlopen(request, timeout=TIMEOUT_SECONDS) as response:  # nosec B310 - fixed https endpoint
            body = json.loads(response.read() or b"{}")
    except HTTPError as exc:
        raise EdgeCachePurgeError(f"Cloudflare purge HTTP {exc.code}") from exc
    except (URLError, TimeoutError, ValueError) as exc:
        raise EdgeCachePurgeError(f"Cloudflare purge failed: {type(exc).__name__}") from exc
    if not body.get("success"):
        raise EdgeCachePurgeError("Cloudflare purge was refused")
    logger.info("edge_cache_purged tag=%s", CATALOG_CACHE_TAG)
    return True


def request_purge() -> None:
    """Queue one purge for a catalog change. Safe to call on every save."""
    if not is_enabled():
        return
    if getattr(settings, "BACKGROUND_JOBS_TEST_EAGER", False):
        from config.celery_utils import enqueue_after_commit
        from products.tasks import edge_cache_purge_task

        enqueue_after_commit(edge_cache_purge_task)
        return
    from mail_log.models import BackgroundJob

    now = timezone.now()
    waiting = BackgroundJob.objects.filter(
        task_name=PURGE_TASK_NAME, status="queued", lease_id__isnull=True, available_at__gt=now
    )
    if waiting.exists():
        return
    BackgroundJob.objects.create(
        task_name=PURGE_TASK_NAME,
        available_at=now + timedelta(seconds=PURGE_DELAY_SECONDS),
    )
