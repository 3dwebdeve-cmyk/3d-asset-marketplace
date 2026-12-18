"""sitemap.xml: the public pages a search engine should know about.

It lists exactly what the public catalog shows (published items in active categories) and leaves
out placeholders and empty categories, so crawlers spend their time on pages worth indexing.
Addresses are built from FRONTEND_BASE_URL, the public address of the site. Product entries carry
their public preview renders as image entries; nothing from the private bucket is ever listed.

Past MAX_URLS addresses, /sitemap.xml becomes a sitemap index that points at
/sitemap.xml?page=1, ?page=2 and so on, each a file within the protocol's limit.
"""

from __future__ import annotations

from collections import defaultdict
from urllib.parse import quote
from xml.sax.saxutils import escape

from django.conf import settings
from django.core.cache import cache
from django.http import HttpRequest, HttpResponse, HttpResponseNotAllowed

from plugins.models import Plugin
from products.models import Product, ProductImage

CACHE_PREFIX = "sitemap:v4"
CACHE_SECONDS = 60 * 60
# The protocol allows 50,000 addresses per file; stay well inside that.
MAX_URLS = 45_000
# Index pages beyond this are refused, so a crawler cannot fill the cache with empty pages.
MAX_PAGES = 20
# The protocol allows 1,000 images per page; a product has far fewer.
MAX_IMAGES_PER_URL = 50

# Pages that always exist. Account, cart, checkout and admin pages are deliberately absent.
# The buying guides (frontend/src/lib/guides.ts). A frontend test fails when the two lists differ.
GUIDE_SLUGS = (
    "glb-vs-fbx-vs-obj",
    "low-poly-vs-high-poly-3d-models",
    "pbr-textures-explained",
    "import-3d-model-into-blender",
    "3d-furniture-models-for-interior-visualization",
)

STATIC_PATHS = (
    "/", "/3d-models", "/plugins", "/categories", "/site-map", "/custom-projects", "/about", "/contact", "/faq", "/license",
    "/terms", "/privacy", "/refunds", "/cookies",
    "/guides", *(f"/guides/{slug}" for slug in GUIDE_SLUGS),
)

URLSET_OPEN = (
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" '
    'xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">'
)


def _excluded(setting_name: str, default: tuple[str, ...]) -> set[str]:
    return set(getattr(settings, setting_name, default))


def _slug(value: str) -> str:
    return quote(value, safe="-_.~")


def _is_public_image(url: str) -> bool:
    # Only full public addresses (the public bucket or the media host); never a bare storage key.
    return url.startswith(("https://", "http://"))


def _entry(base: str, path: str, lastmod=None, images: list[str] | tuple[str, ...] = ()) -> str:
    stamp = f"<lastmod>{lastmod.date().isoformat()}</lastmod>" if lastmod else ""
    pictures = "".join(
        f"<image:image><image:loc>{escape(url)}</image:loc></image:image>" for url in images
    )
    return f"<url><loc>{escape(base + path)}</loc>{stamp}{pictures}</url>"


def _product_images(products: list[dict]) -> dict[str, list[str]]:
    """Each product's public preview renders: the thumbnail first, then the gallery in order."""
    by_product: dict[str, list[str]] = defaultdict(list)
    ids = [item["id"] for item in products]
    gallery = (
        ProductImage.objects.filter(product_id__in=ids)
        .order_by("product_id", "display_order", "created_at")
        .values_list("product_id", "image_url")
    )
    for item in products:
        if item["thumbnail"] and _is_public_image(item["thumbnail"]):
            by_product[item["id"]].append(item["thumbnail"])
    for product_id, url in gallery.iterator():
        images = by_product[product_id]
        if url and _is_public_image(url) and url not in images and len(images) < MAX_IMAGES_PER_URL:
            images.append(url)
    return by_product


def build_sitemap_entries() -> list[str]:
    base = str(settings.FRONTEND_BASE_URL).rstrip("/")
    skip_categories = _excluded("SITEMAP_EXCLUDED_CATEGORY_SLUGS", ("demo-assets",))
    skip_plugin_categories = _excluded("SITEMAP_EXCLUDED_PLUGIN_CATEGORY_SLUGS", ("demo-tools",))
    limit = MAX_URLS * MAX_PAGES

    products = list(
        Product.objects.filter(status=Product.Status.PUBLISHED, category__is_active=True)
        .exclude(category__slug__in=skip_categories)
        .order_by("-updated_at")
        .values("id", "slug", "updated_at", "thumbnail", "category__slug")[:limit]
    )
    plugins = list(
        Plugin.objects.filter(status=Plugin.Status.PUBLISHED, category__is_active=True)
        .exclude(category__slug__in=skip_plugin_categories)
        .order_by("-updated_at")
        .values("slug", "updated_at")[:limit]
    )
    images = _product_images(products)

    # A category page is listed only once it has something to show; an empty one is thin content.
    category_updated: dict[str, object] = {}
    for item in products:
        slug = item["category__slug"]
        if slug not in category_updated or item["updated_at"] > category_updated[slug]:
            category_updated[slug] = item["updated_at"]

    # The plugin hub is listed, like a category, only once it has a plugin; the Worker marks it
    # noindex while it is empty (frontend/worker/index.ts).
    pages: list[tuple[str, object, list[str] | tuple[str, ...]]] = [
        (path, None, ()) for path in STATIC_PATHS if path != "/plugins" or plugins
    ]
    pages += [(f"/3d-models/{_slug(slug)}", updated, ()) for slug, updated in sorted(category_updated.items())]
    pages += [
        (f"/products/{_slug(item['slug'])}", item["updated_at"], images.get(item["id"], ()))
        for item in products
    ]
    pages += [(f"/plugins/{_slug(item['slug'])}", item["updated_at"], ()) for item in plugins]
    # The SEO console can mark a page noindex or point its canonical at another page; either way
    # it is not a page search engines should be sent to (seo.services.hidden_paths).
    from seo.services import hidden_paths

    hidden = hidden_paths()
    entries = [_entry(base, path, lastmod, pictures) for path, lastmod, pictures in pages if path not in hidden]
    return entries[:limit]


def _urlset(entries: list[str]) -> str:
    return '<?xml version="1.0" encoding="UTF-8"?>\n' + URLSET_OPEN + "\n" + "\n".join(entries) + "\n</urlset>\n"


def _sitemap_index(page_count: int) -> str:
    base = str(settings.FRONTEND_BASE_URL).rstrip("/")
    items = "\n".join(
        f"<sitemap><loc>{escape(f'{base}/sitemap.xml?page={page}')}</loc></sitemap>"
        for page in range(1, page_count + 1)
    )
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + items
        + "\n</sitemapindex>\n"
    )


def build_sitemap_xml(page: int | None = None) -> str | None:
    """The sitemap file for ``page`` (None: /sitemap.xml itself), or None for a page that does
    not exist. With up to MAX_URLS addresses, /sitemap.xml is the whole list."""
    entries = build_sitemap_entries()
    page_count = max(1, -(-len(entries) // MAX_URLS))
    if page is None:
        return _urlset(entries) if page_count == 1 else _sitemap_index(page_count)
    if page > page_count or page_count == 1 and page != 1:
        return None
    return _urlset(entries[(page - 1) * MAX_URLS : page * MAX_URLS])


def _cache_key(page: int | None) -> str:
    return f"{CACHE_PREFIX}:{page or 'root'}"


def clear_sitemap_cache() -> None:
    """Drop every cached sitemap file, so the next request shows the catalog as it is now."""
    cache.delete_many([_cache_key(None), *(_cache_key(page) for page in range(1, MAX_PAGES + 1))])


def _requested_page(request: HttpRequest) -> int | None | bool:
    """The ?page= number, None without one, or False for a value that is not a page."""
    raw = request.GET.get("page")
    if raw is None:
        return None
    if not raw.isdigit() or not 1 <= int(raw) <= MAX_PAGES:
        return False
    return int(raw)


def sitemap_view(request: HttpRequest) -> HttpResponse:
    if request.method not in {"GET", "HEAD"}:
        return HttpResponseNotAllowed(["GET", "HEAD"])
    page = _requested_page(request)
    if page is False:
        return HttpResponse("Not found", status=404, content_type="text/plain; charset=utf-8")
    key = _cache_key(page)
    xml = cache.get(key)
    if xml is None:
        xml = build_sitemap_xml(page) or ""
        cache.set(key, xml, CACHE_SECONDS)
    if not xml:
        return HttpResponse("Not found", status=404, content_type="text/plain; charset=utf-8")
    response = HttpResponse(xml, content_type="application/xml; charset=utf-8")
    response["Cache-Control"] = f"public, max-age={CACHE_SECONDS}"
    return response
