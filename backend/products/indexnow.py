"""IndexNow: tell Bing, Yandex and other engines that a model page appeared, changed or went.

It only speeds up discovery; it does not guarantee crawling, indexing or ranking, and Google does
not use it (Google reads /sitemap.xml). Off unless INDEXNOW_KEY is set and the site address is a
real https host, so local, test and staging runs never ping anyone.
"""

from __future__ import annotations

import json
import logging
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlparse
from urllib.request import Request, urlopen

from django.conf import settings
from django.core.cache import cache

logger = logging.getLogger(__name__)

ENDPOINT = "https://api.indexnow.org/indexnow"
TIMEOUT_SECONDS = 10
# The same address is not sent again within this time, so repeated saves stay quiet.
DEDUPE_SECONDS = 60 * 60
MAX_URLS_PER_PING = 100
_LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}


class IndexNowError(Exception):
    """The ping failed; the background job retries it."""


def _site() -> tuple[str, str] | None:
    """(origin, host) of the public site, or None when pinging must stay off."""
    key = getattr(settings, "INDEXNOW_KEY", "")
    if not key:
        return None
    parsed = urlparse(str(settings.FRONTEND_BASE_URL).rstrip("/"))
    host = (parsed.hostname or "").lower()
    if parsed.scheme != "https" or not host or host in _LOCAL_HOSTS:
        return None
    return f"https://{parsed.netloc}", host


def is_enabled() -> bool:
    return _site() is not None


def product_urls(slug: str, category_slug: str, category_active: bool) -> list[str]:
    """The pages a model change touches: its own page and its category page."""
    site = _site()
    if site is None or not slug:
        return []
    origin = site[0]
    urls = [f"{origin}/products/{quote(slug, safe='-_.~')}"]
    skipped = set(
        getattr(settings, "SITEMAP_EXCLUDED_CATEGORY_SLUGS", ("demo-assets",))
    )
    if category_slug and category_active and category_slug not in skipped:
        urls.append(f"{origin}/3d-models/{quote(category_slug, safe='-_.~')}")
    return urls


def fresh_urls(urls: list[str]) -> list[str]:
    """Drop addresses sent within the last DEDUPE_SECONDS; the rest are marked as sent."""
    fresh: list[str] = []
    for url in dict.fromkeys(urls):
        if cache.add(f"indexnow:{url}", 1, DEDUPE_SECONDS):
            fresh.append(url)
    return fresh


def submit(urls: list[str]) -> int:
    """Send ``urls`` to IndexNow. Returns how many were sent; raises IndexNowError on failure."""
    site = _site()
    if site is None:
        return 0
    origin, host = site
    # Only addresses on our own host are accepted by IndexNow; anything else is dropped.
    own = [url for url in dict.fromkeys(urls) if urlparse(url).hostname == host][
        :MAX_URLS_PER_PING
    ]
    if not own:
        return 0
    key = settings.INDEXNOW_KEY
    body = json.dumps(
        {"host": host, "key": key, "keyLocation": f"{origin}/{key}.txt", "urlList": own}
    ).encode()
    request = Request(
        ENDPOINT,
        data=body,
        method="POST",
        headers={"content-type": "application/json; charset=utf-8"},
    )
    try:
        with urlopen(request, timeout=TIMEOUT_SECONDS) as response:  # nosec B310 - fixed https endpoint
            status = getattr(response, "status", 200)
    except HTTPError as exc:
        raise IndexNowError(f"IndexNow HTTP {exc.code}") from exc
    except URLError as exc:
        raise IndexNowError(f"IndexNow connection failed: {exc.reason}") from exc
    if status not in (200, 202):
        raise IndexNowError(f"IndexNow HTTP {status}")
    logger.info("indexnow_sent count=%s", len(own))
    return len(own)
