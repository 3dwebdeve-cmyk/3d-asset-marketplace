"""Every public page the SEO team can set tags for, with a readable name and a group.

Site pages and guides are fixed in code; models, plugins, categories and the blog's posts,
categories and tags come from the database (the same items the public catalog, the blog and the
sitemaps show). Account, cart, checkout and
console pages are never here, so no tag can be saved for them.
"""

from __future__ import annotations

from dataclasses import dataclass
from urllib.parse import quote

from django.conf import settings

from config.sitemap import GUIDE_SLUGS

GROUP_SITE = "Site pages"
GROUP_GUIDES = "Guides"
GROUP_BLOG = "Blog"
GROUP_CATEGORIES = "Categories"
GROUP_MODELS = "3D models"
GROUP_PLUGINS = "Plugins"
GROUPS: tuple[str, ...] = (
    GROUP_SITE,
    GROUP_GUIDES,
    GROUP_BLOG,
    GROUP_CATEGORIES,
    GROUP_MODELS,
    GROUP_PLUGINS,
)

# Switching one of these to noindex takes most of the site out of search, so the console asks
# for a typed confirmation first.
KEY_PAGES = frozenset({"/", "/3d-models", "/plugins"})

SITE_PAGES: tuple[tuple[str, str], ...] = (
    ("/", "Home"),
    ("/3d-models", "3D Models"),
    ("/plugins", "Plugins"),
    ("/categories", "Categories"),
    ("/sales", "Sales"),
    ("/custom-projects", "Custom Projects"),
    ("/about", "About"),
    ("/contact", "Contact"),
    ("/faq", "Help & FAQ"),
    ("/site-map", "Site map"),
    ("/license", "License"),
    ("/terms", "Terms of Service"),
    ("/privacy", "Privacy Policy"),
    ("/refunds", "Refund Policy"),
    ("/cookies", "Cookie Policy"),
)

@dataclass(frozen=True)
class Page:
    path: str
    name: str
    group: str


def _title_from_slug(slug: str) -> str:
    words = slug.replace("_", "-").split("-")
    text = " ".join(word for word in words if word)
    return text[:1].upper() + text[1:]


def _slug_path(prefix: str, slug: str) -> str:
    return f"{prefix}/{quote(slug, safe='-_.~')}"


def fixed_pages() -> list[Page]:
    pages = [Page(path, name, GROUP_SITE) for path, name in SITE_PAGES]
    pages.append(Page("/guides", "Guides", GROUP_GUIDES))
    pages += [Page(f"/guides/{slug}", _title_from_slug(slug), GROUP_GUIDES) for slug in GUIDE_SLUGS]
    pages.append(Page("/blog", "Blog", GROUP_BLOG))
    return pages


def blog_pages() -> list[Page]:
    """Every blog category, every live post, and every tag that a live post has."""
    from seo.blog import live_posts, live_tags
    from seo.models import BlogCategory

    pages = [
        Page(f"/blog/category/{slug}", f"Blog category: {name}", GROUP_BLOG)
        for slug, name in BlogCategory.objects.values_list("slug", "name")
    ]
    pages += [
        Page(f"/blog/tag/{slug}", f"Blog tag: {name}", GROUP_BLOG)
        for slug, name in live_tags().order_by("name").values_list("slug", "name")
    ]
    pages += [
        Page(f"/blog/{slug}", title, GROUP_BLOG)
        for slug, title in live_posts().order_by("-publish_at").values_list("slug", "title")
    ]
    return pages


def _find_blog_page(path: str) -> Page | None:
    from seo.blog import live_posts, live_tags
    from seo.models import BlogCategory

    parts = path.split("/")
    if len(parts) == 4 and parts[2] == "category" and parts[3]:
        name = BlogCategory.objects.filter(slug=parts[3]).values_list("name", flat=True).first()
        return Page(path, f"Blog category: {name}", GROUP_BLOG) if name is not None else None
    if len(parts) == 4 and parts[2] == "tag" and parts[3]:
        name = live_tags().filter(slug=parts[3]).values_list("name", flat=True).first()
        return Page(path, f"Blog tag: {name}", GROUP_BLOG) if name is not None else None
    if len(parts) == 3 and parts[2]:
        title = live_posts().filter(slug=parts[2]).values_list("title", flat=True).first()
        return Page(path, title, GROUP_BLOG) if title is not None else None
    return None


def _excluded(setting_name: str, default: tuple[str, ...]) -> set[str]:
    return set(getattr(settings, setting_name, default))


def _products():
    from products.models import Product

    return Product.objects.filter(
        status=Product.Status.PUBLISHED, category__is_active=True
    ).exclude(category__slug__in=_excluded("SITEMAP_EXCLUDED_CATEGORY_SLUGS", ("demo-assets",)))


def _plugins():
    from plugins.models import Plugin

    return Plugin.objects.filter(
        status=Plugin.Status.PUBLISHED, category__is_active=True
    ).exclude(
        category__slug__in=_excluded("SITEMAP_EXCLUDED_PLUGIN_CATEGORY_SLUGS", ("demo-tools",))
    )


def _categories():
    from categories.models import Category

    return Category.objects.filter(is_active=True).exclude(
        slug__in=_excluded("SITEMAP_EXCLUDED_CATEGORY_SLUGS", ("demo-assets",))
    )


def all_pages() -> list[Page]:
    """Every page, fixed pages first, then categories, models and plugins by name."""
    pages = fixed_pages() + blog_pages()
    pages += [
        Page(_slug_path("/3d-models", slug), name, GROUP_CATEGORIES)
        for slug, name in _categories().order_by("name").values_list("slug", "name")
    ]
    pages += [
        Page(_slug_path("/products", slug), name, GROUP_MODELS)
        for slug, name in _products().order_by("name").values_list("slug", "name")
    ]
    pages += [
        Page(_slug_path("/plugins", slug), name, GROUP_PLUGINS)
        for slug, name in _plugins().order_by("name").values_list("slug", "name")
    ]
    return pages


def find_page(path: str) -> Page | None:
    """The page at ``path`` (already normalized), or None when no public page has it."""
    for page in fixed_pages():
        if page.path == path:
            return page
    if path.startswith("/blog/"):
        return _find_blog_page(path)
    parts = path.split("/")
    if len(parts) != 3 or not parts[2]:
        return None
    prefix, slug = parts[1], parts[2]
    if prefix == "3d-models":
        name = _categories().filter(slug=slug).values_list("name", flat=True).first()
        return Page(path, name, GROUP_CATEGORIES) if name is not None else None
    if prefix == "products":
        name = _products().filter(slug=slug).values_list("name", flat=True).first()
        return Page(path, name, GROUP_MODELS) if name is not None else None
    if prefix == "plugins":
        name = _plugins().filter(slug=slug).values_list("name", flat=True).first()
        return Page(path, name, GROUP_PLUGINS) if name is not None else None
    return None
