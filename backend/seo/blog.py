"""The blog (SEO console phase 5): posts, categories, tags and author profiles.

A post is a draft or published. A published post whose publish time is still ahead is
"scheduled": the public API leaves it out until that time, and a background job queued for that
moment clears the Worker's edge copy and tells IndexNow, so it shows within seconds.

Addresses: posts at /blog/<slug>, categories at /blog/category/<slug>, tags at /blog/tag/<slug>.
When one of them changes its address, the console asks whether to send the old address to the new
one; with ``redirect_old`` the save adds that 301 rule (seo.redirects) in the same transaction.
Deleting can do the same with ``redirect_to``. A post or category that takes an address an active
redirect rule was sending elsewhere removes that rule, or the rule would hide it.

The post text uses a small format (frontend/src/lib/blogBody.ts reads it):
  ## Heading / ### Smaller heading      - item       1. step       ![alt text](https://...)
  **bold**  [link](/page-on-this-site)  [link](https://another.site)
Blank lines separate paragraphs. Nothing else is markup, so no HTML ever reaches a page.
"""

from __future__ import annotations

import re
import uuid
from dataclasses import dataclass, field
from datetime import datetime
from urllib.parse import urlsplit

from django.db import IntegrityError, transaction
from django.db.models import Count, Q
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from accounts.security_log import log_admin_action
from seo.models import (
    BLOG_POST_FIELDS,
    BlogAuthor,
    BlogCategory,
    BlogPost,
    BlogPostVersion,
    BlogTag,
    Redirect,
    SeoOverride,
)
from seo.services import PATH_MAX, SeoValidationError, normalize_path

BLOG_PATH = "/blog"
BLOG_POST_LIVE_TASK = "seo.blog_post_live"

SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
# /blog/category/... and /blog/tag/... are lists, and the feed lives at /blog/feed.xml.
RESERVED_POST_SLUGS = frozenset({"category", "tag", "feed", "preview", "page", "author", "search"})

LIMITS = {
    "title": 200,
    "slug": 120,
    "excerpt": 500,
    "body": 60_000,
    "cover_url": 1000,
    "cover_alt": 300,
    "cover_caption": 200,
    "cover_caption_path": PATH_MAX,
    "seo_title": 200,
    "meta_description": 500,
}
NEXT_LINKS_MAX = 4
NEXT_LINK_LABEL_MAX = 60
CATEGORIES_MAX = 5
TAGS_MAX = 15
TAG_NAME_MAX = 60
CATEGORY_LIMITS = {"name": 100, "slug": 100, "description": 500, "seo_title": 200, "meta_description": 500}
AUTHOR_LIMITS = {"name": 100, "photo_url": 1000, "bio": 500}
# A category or tag list with fewer posts is thin: it stays out of search until it has this many
# (the frontend uses the same number, src/lib/blog.ts).
LIST_INDEX_MIN = 3
RELATED_LIMIT = 3
HISTORY_LIMIT = 50
WORDS_PER_MINUTE = 200

_CONTROL = re.compile(r"[\x00-\x08\x0b-\x1f\x7f]")
_LINE_CONTROL = re.compile(r"[\x00-\x1f\x7f]")
_INLINE = re.compile(r"\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)\s]+)\)")
_IMAGE_LINE = re.compile(r"^!\[([^\]]*)\]\((\S+)\)$")
_LIST_ITEM = re.compile(r"^(?:- |\d+\. )")
_HEADING = re.compile(r"^#{2,3} ")


# --- Small helpers -------------------------------------------------------------------------------


def _actor_name(user) -> str:
    return (getattr(user, "full_name", "") or getattr(user, "email", "") or "").strip()[:255]


def _iso(value: datetime | None) -> str | None:
    return value.isoformat().replace("+00:00", "Z") if value else None


def slugify(text: str, limit: int = LIMITS["slug"]) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return slug[:limit].rstrip("-")


def post_path(slug: str) -> str:
    return f"{BLOG_PATH}/{slug}"


def category_path(slug: str) -> str:
    return f"{BLOG_PATH}/category/{slug}"


def tag_path(slug: str) -> str:
    return f"{BLOG_PATH}/tag/{slug}"


def _line(data: dict, name: str, limit: int, errors: dict[str, str], current: str = "") -> str:
    raw = data.get(name, current)
    if raw is None:
        return ""
    if not isinstance(raw, str):
        errors[name] = "Enter text."
        return ""
    value = " ".join(_LINE_CONTROL.sub(" ", raw).split())
    if len(value) > limit:
        errors[name] = f"Keep it to {limit} characters or fewer."
    return value


def _site_path(value: str) -> bool:
    if not value.startswith("/") or value.startswith("//") or "\\" in value or " " in value:
        return False
    return len(value) <= PATH_MAX


def _https(value: str) -> bool:
    parts = urlsplit(value)
    return parts.scheme == "https" and bool(parts.netloc) and not parts.username and not parts.password


def _picture(data: dict, name: str, limit: int, errors: dict[str, str], current: str = "") -> str:
    value = _line(data, name, limit, errors, current)
    if value and not _https(value):
        errors[name] = "Use a full https:// picture address, such as one copied from the image library."
    return value


def _link_target_ok(target: str) -> bool:
    return _site_path(target) or _https(target)


# --- The post text -------------------------------------------------------------------------------


def clean_body(raw: str) -> str:
    text = raw.replace("\r\n", "\n").replace("\r", "\n")
    text = _CONTROL.sub("", text).replace("\t", " ")
    lines = [line.rstrip() for line in text.split("\n")]
    return re.sub(r"\n{3,}", "\n\n", "\n".join(lines)).strip()


def body_problems(body: str) -> str | None:
    """The first thing in the text a page could not show safely, or None."""
    for line in body.split("\n"):
        stripped = line.strip()
        image = _IMAGE_LINE.match(stripped)
        if image:
            if not image.group(1).strip():
                return "Give every picture in the text its alt text: ![what the picture shows](address)."
            if not _https(image.group(2)):
                return "Pictures in the text need a full https:// address, such as one copied from the image library."
            continue
        for match in _INLINE.finditer(stripped):
            if match.group(3) is not None and not _link_target_ok(match.group(3)):
                return (
                    f"The link to {match.group(3)[:80]} cannot be used. Link to a page on this site "
                    "(starting with /) or a full https:// address."
                )
    return None


def plain_text(body: str) -> str:
    words: list[str] = []
    for line in body.split("\n"):
        stripped = line.strip()
        if not stripped or _IMAGE_LINE.match(stripped):
            continue
        stripped = _HEADING.sub("", stripped)
        stripped = _LIST_ITEM.sub("", stripped)
        stripped = _INLINE.sub(lambda m: m.group(1) if m.group(1) is not None else m.group(2), stripped)
        words.append(stripped)
    return " ".join(words)


def word_count(body: str) -> int:
    return len(plain_text(body).split())


def reading_minutes(words: int) -> int:
    return max(1, int(words / WORDS_PER_MINUTE + 0.5))


# --- Who may see what ----------------------------------------------------------------------------


def live_posts():
    return BlogPost.objects.filter(status=BlogPost.Status.PUBLISHED, publish_at__lte=timezone.now())


def is_live(post: BlogPost | None) -> bool:
    return bool(
        post
        and post.status == BlogPost.Status.PUBLISHED
        and post.publish_at is not None
        and post.publish_at <= timezone.now()
    )


def state(post: BlogPost) -> str:
    """draft, scheduled or live."""
    if post.status != BlogPost.Status.PUBLISHED:
        return "draft"
    return "live" if is_live(post) else "scheduled"


def live_tags():
    return BlogTag.objects.filter(posts__in=live_posts()).distinct()


# --- What a save sets off ------------------------------------------------------------------------


def _after_commit(paths: list[str]) -> None:
    from config.edge_cache import request_purge
    from config.sitemap import clear_sitemap_cache
    from seo.services import _tell_indexnow

    request_purge()
    clear_sitemap_cache()
    for path in dict.fromkeys(paths):
        _tell_indexnow(path)


def _purge_after_commit(paths: list[str]) -> None:
    transaction.on_commit(lambda: _after_commit(paths))


def _queue_go_live(post: BlogPost) -> None:
    """A job at the post's publish time: the Worker's copy is cleared and IndexNow told then."""
    from mail_log.models import BackgroundJob

    BackgroundJob.objects.create(
        task_name=BLOG_POST_LIVE_TASK, args=[str(post.id)], available_at=post.publish_at
    )


def announce_if_live(post_id: str) -> bool:
    """Run by the job at a post's publish time. Does nothing if the post moved or was taken down."""
    post = BlogPost.objects.filter(pk=post_id).first()
    if not is_live(post):
        return False
    paths = [post_path(post.slug), BLOG_PATH]
    if post.primary_category_id:
        paths.append(category_path(post.primary_category.slug))
    _after_commit(paths)
    return True


# --- Addresses and redirects ---------------------------------------------------------------------


def _free_address(user, path: str) -> None:
    """A page now lives at ``path``: an active rule sending it elsewhere would hide it."""
    from seo import redirects

    rule = Redirect.objects.filter(from_path=path, is_active=True).first()
    if rule is not None:
        redirects.delete(user, rule.id)


def _add_redirect(user, from_path: str, to_path: str, field_name: str) -> None:
    from seo import redirects

    existing = Redirect.objects.filter(from_path=from_path).first()
    try:
        redirects.save(
            user,
            {"from_path": from_path, "to_path": to_path, "is_active": True, "confirm_live_page": True},
            existing.id if existing else None,
        )
    except SeoValidationError as exc:
        message = next(iter(exc.errors.values()), "The redirect could not be added.")
        raise SeoValidationError({field_name: f"The old address could not be redirected: {message}"}) from exc


def _move_page_tags(old_path: str, new_path: str) -> None:
    """The page tags saved for the old address go with the page, unless the new one has its own."""
    if old_path == new_path or SeoOverride.objects.filter(path=new_path).exists():
        return
    SeoOverride.objects.filter(path=old_path).update(path=new_path)


def _redirect_target(raw: object) -> str | None:
    if raw in (None, "", False):
        return None
    try:
        return normalize_path(raw)
    except SeoValidationError as exc:
        raise SeoValidationError({"redirect_to": "Send the old address to a page on this site, such as /blog."}) from exc


def _wants_redirect(data: dict) -> bool:
    value = data.get("redirect_old", True)
    if not isinstance(value, bool):
        raise SeoValidationError({"redirect_old": "Choose yes or no."})
    return value


# --- Posts ---------------------------------------------------------------------------------------


def snapshot(post: BlogPost) -> dict:
    return {
        "title": post.title,
        "slug": post.slug,
        "excerpt": post.excerpt,
        "body": post.body,
        "cover_url": post.cover_url,
        "cover_alt": post.cover_alt,
        "cover_caption": post.cover_caption,
        "cover_caption_path": post.cover_caption_path,
        "next_links": list(post.next_links or []),
        "author_id": str(post.author_id) if post.author_id else None,
        "category_ids": sorted(str(pk) for pk in post.categories.values_list("pk", flat=True)),
        "primary_category_id": str(post.primary_category_id) if post.primary_category_id else None,
        "tag_names": sorted(post.tags.values_list("name", flat=True), key=str.casefold),
        "seo_title": post.seo_title,
        "meta_description": post.meta_description,
        "status": post.status,
        "publish_at": _iso(post.publish_at),
    }


def _uuid(value: object) -> uuid.UUID | None:
    try:
        return uuid.UUID(str(value))
    except (TypeError, ValueError):
        return None


def _next_links(data: dict, current: list, errors: dict[str, str]) -> list[dict]:
    raw = data.get("next_links", current)
    if raw is None:
        return []
    if not isinstance(raw, list) or len(raw) > NEXT_LINKS_MAX:
        errors["next_links"] = f"Add at most {NEXT_LINKS_MAX} links."
        return []
    links: list[dict] = []
    for item in raw:
        if not isinstance(item, dict):
            errors["next_links"] = "Each link needs a label and an address."
            return []
        label = " ".join(_LINE_CONTROL.sub(" ", str(item.get("label") or "")).split())
        path = str(item.get("path") or "").strip()
        if not label and not path:
            continue
        if not label or len(label) > NEXT_LINK_LABEL_MAX:
            errors["next_links"] = f"Give each link a label of up to {NEXT_LINK_LABEL_MAX} characters."
            return []
        if not _site_path(path):
            errors["next_links"] = "Each link must go to a page on this site, starting with /."
            return []
        links.append({"label": label, "path": path})
    return links


def _tag_names(data: dict, current: list[str], errors: dict[str, str]) -> list[str]:
    raw = data.get("tag_names", current)
    if raw is None:
        return []
    if isinstance(raw, str):
        raw = raw.split(",")
    if not isinstance(raw, list) or not all(isinstance(item, str) for item in raw):
        errors["tag_names"] = "Tags must be a list of words."
        return []
    names: list[str] = []
    seen: set[str] = set()
    for item in raw:
        name = " ".join(_LINE_CONTROL.sub(" ", item).split())
        if not name or name.casefold() in seen:
            continue
        if len(name) > TAG_NAME_MAX:
            errors["tag_names"] = f"Each tag can be at most {TAG_NAME_MAX} characters."
            continue
        if not slugify(name, 80):
            errors["tag_names"] = "A tag needs at least one letter or number."
            continue
        seen.add(name.casefold())
        names.append(name)
    if len(names) > TAGS_MAX:
        errors["tag_names"] = f"Use at most {TAGS_MAX} tags."
    return names


def _publish_at(data: dict, post: BlogPost | None, status: str, errors: dict[str, str]) -> datetime | None:
    if status != BlogPost.Status.PUBLISHED:
        return None
    raw = data.get("publish_at")
    if raw in (None, ""):
        # Publish now; a post that is already out keeps its date.
        return post.publish_at if is_live(post) else timezone.now()
    if not isinstance(raw, str):
        errors["publish_at"] = "Choose a date and time."
        return None
    value = parse_datetime(raw.strip())
    if value is None or timezone.is_naive(value):
        errors["publish_at"] = "Choose a date and time."
        return None
    return value


def clean_post(data: dict, post: BlogPost | None) -> dict:
    """The values to store, or SeoValidationError naming each refused field."""
    errors: dict[str, str] = {}
    current = snapshot(post) if post else {}
    title = _line(data, "title", LIMITS["title"], errors, current.get("title", ""))
    if not title and "title" not in errors:
        errors["title"] = "Give the post a title."

    raw_slug = data.get("slug", current.get("slug", ""))
    slug = raw_slug.strip().lower() if isinstance(raw_slug, str) else ""
    if not slug:
        slug = slugify(title)
    if not SLUG_RE.match(slug) or len(slug) > LIMITS["slug"]:
        errors["slug"] = "Use lower-case letters, numbers and single hyphens, such as my-first-post."
    elif slug in RESERVED_POST_SLUGS:
        errors["slug"] = "This web address is used by the blog itself. Choose another."
    elif BlogPost.objects.filter(slug=slug).exclude(pk=post.pk if post else None).exists():
        errors["slug"] = "Another post already has this web address."

    raw_body = data.get("body", current.get("body", ""))
    if raw_body is None:
        raw_body = ""
    body = ""
    if not isinstance(raw_body, str):
        errors["body"] = "Enter text."
    else:
        body = clean_body(raw_body)
        if len(body) > LIMITS["body"]:
            errors["body"] = f"Keep the text to {LIMITS['body']} characters or fewer."
        elif problem := body_problems(body):
            errors["body"] = problem

    cover_caption_path = _line(data, "cover_caption_path", LIMITS["cover_caption_path"], errors, current.get("cover_caption_path", ""))
    if cover_caption_path and not _site_path(cover_caption_path):
        errors["cover_caption_path"] = "Link the caption to a page on this site, starting with /."

    author_id = data.get("author_id", current.get("author_id"))
    author = None
    if author_id not in (None, ""):
        pk = _uuid(author_id)
        author = BlogAuthor.objects.filter(pk=pk).first() if pk else None
        if author is None:
            errors["author_id"] = "Choose an author from the list."

    raw_categories = data.get("category_ids", current.get("category_ids", []))
    if raw_categories is None:
        raw_categories = []
    categories: list[BlogCategory] = []
    if not isinstance(raw_categories, list):
        errors["category_ids"] = "Choose categories from the list."
    else:
        wanted = list(dict.fromkeys(_uuid(item) for item in raw_categories))
        if None in wanted:
            errors["category_ids"] = "Choose categories from the list."
        elif len(wanted) > CATEGORIES_MAX:
            errors["category_ids"] = f"Choose at most {CATEGORIES_MAX} categories."
        else:
            found = {category.pk: category for category in BlogCategory.objects.filter(pk__in=wanted)}
            if len(found) != len(wanted):
                errors["category_ids"] = "One of the categories no longer exists. Reload the page."
            categories = [found[pk] for pk in wanted if pk in found]

    primary = None
    raw_primary = data.get("primary_category_id", current.get("primary_category_id"))
    if raw_primary not in (None, ""):
        pk = _uuid(raw_primary)
        primary = next((category for category in categories if category.pk == pk), None)
        if primary is None and "category_ids" not in errors:
            errors["primary_category_id"] = "The main category must be one of the ticked categories."
    elif categories:
        primary = categories[0]

    status = data.get("status", current.get("status", BlogPost.Status.DRAFT))
    if status not in BlogPost.Status.values:
        errors["status"] = "Choose draft or published."
        status = BlogPost.Status.DRAFT

    values = {
        "title": title,
        "slug": slug,
        "excerpt": _line(data, "excerpt", LIMITS["excerpt"], errors, current.get("excerpt", "")),
        "body": body,
        "cover_url": _picture(data, "cover_url", LIMITS["cover_url"], errors, current.get("cover_url", "")),
        "cover_alt": _line(data, "cover_alt", LIMITS["cover_alt"], errors, current.get("cover_alt", "")),
        "cover_caption": _line(data, "cover_caption", LIMITS["cover_caption"], errors, current.get("cover_caption", "")),
        "cover_caption_path": cover_caption_path,
        "next_links": _next_links(data, current.get("next_links", []), errors),
        "author": author,
        "categories": categories,
        "primary_category": primary,
        "tag_names": _tag_names(data, current.get("tag_names", []), errors),
        "seo_title": _line(data, "seo_title", LIMITS["seo_title"], errors, current.get("seo_title", "")),
        "meta_description": _line(data, "meta_description", LIMITS["meta_description"], errors, current.get("meta_description", "")),
        "status": status,
        "publish_at": _publish_at(data, post, status, errors),
    }
    if status == BlogPost.Status.PUBLISHED:
        needed = {
            "excerpt": "Write a short summary before publishing.",
            "body": "Write the post before publishing.",
            "cover_url": "Choose a cover picture before publishing.",
            "cover_alt": "Describe the cover picture (alt text) before publishing.",
            "author": "Choose an author before publishing.",
            "categories": "Tick at least one category before publishing.",
        }
        for name, message in needed.items():
            key = {"author": "author_id", "categories": "category_ids"}.get(name, name)
            if not values[name] and key not in errors:
                errors[key] = message
    if errors:
        raise SeoValidationError(errors)
    return values


def _version_values(values: dict) -> dict:
    return {
        **{key: values[key] for key in BLOG_POST_FIELDS if key in values},
        "author_id": str(values["author"].pk) if values["author"] else None,
        "category_ids": sorted(str(category.pk) for category in values["categories"]),
        "primary_category_id": str(values["primary_category"].pk) if values["primary_category"] else None,
        "tag_names": sorted(values["tag_names"], key=str.casefold),
        "publish_at": _iso(values["publish_at"]),
    }


def _tags_for(names: list[str]) -> list[BlogTag]:
    tags: list[BlogTag] = []
    for name in names:
        tag = BlogTag.objects.filter(name__iexact=name).first()
        if tag is None:
            base = slugify(name, 70) or "tag"
            slug, number = base, 2
            while BlogTag.objects.filter(slug=slug).exists():
                slug, number = f"{base}-{number}", number + 1
            tag = BlogTag.objects.create(name=name, slug=slug)
        tags.append(tag)
    return tags


def _write_version(post_id, values: dict, action: str, user) -> BlogPostVersion:
    return BlogPostVersion.objects.create(
        post_id=post_id,
        title=(values.get("title") or "")[:200],
        values=values,
        action=action,
        saved_by=user,
        saved_by_name=_actor_name(user),
    )


@dataclass
class SaveResult:
    post: BlogPost
    changed: bool
    created: bool = False
    redirected_from: str = ""
    notes: list[str] = field(default_factory=list)


_READER_FIELDS = (
    "title", "excerpt", "body", "cover_url", "cover_alt", "cover_caption", "cover_caption_path",
    "next_links", "author_id", "category_ids", "primary_category_id", "tag_names",
)


def save_post(user, data: dict, post_id=None, *, action: str = BlogPostVersion.Action.SAVE, restored_from: str = "") -> SaveResult:
    """Create (no ``post_id``) or change a post. ``data["redirect_old"]`` (default yes) adds a
    301 from the old address when a live post's address changes."""
    redirect_old = _wants_redirect(data)
    with transaction.atomic():
        post = None
        if post_id is not None:
            post = BlogPost.objects.select_for_update().filter(pk=post_id).first()
            if post is None and action != BlogPostVersion.Action.RESTORE:
                raise SeoValidationError({"id": "This post no longer exists."}, "not_found")
        values = clean_post(data, post)
        stored = _version_values(values)
        before = snapshot(post) if post else None
        if before == stored:
            return SaveResult(post, False)
        was_live = is_live(post)
        old_slug = post.slug if post else ""
        created = post is None
        if created:
            post = BlogPost(id=post_id or uuid.uuid4(), created_by=user)
        now = timezone.now()
        reader_change = before is None or any(before.get(name) != stored.get(name) for name in _READER_FIELDS)
        for name in ("title", "slug", "excerpt", "body", "cover_url", "cover_alt", "cover_caption",
                     "cover_caption_path", "next_links", "seo_title", "meta_description", "status", "publish_at"):
            setattr(post, name, values[name])
        post.author = values["author"]
        post.primary_category = values["primary_category"]
        if reader_change or post.content_updated_at is None:
            post.content_updated_at = now
        post.updated_by = user
        try:
            with transaction.atomic():
                post.save()
        except IntegrityError as exc:
            raise SeoValidationError({"slug": "Another post already has this web address."}) from exc
        post.categories.set(values["categories"])
        post.tags.set(_tags_for(values["tag_names"]))

        result = SaveResult(post, True, created)
        new_path = post_path(post.slug)
        old_path = post_path(old_slug) if old_slug else ""
        if old_path and old_path != new_path:
            _move_page_tags(old_path, new_path)
        if post.status == BlogPost.Status.PUBLISHED:
            _free_address(user, new_path)
        now_live = is_live(post)
        if was_live and now_live and old_path and old_path != new_path and redirect_old:
            _add_redirect(user, old_path, new_path, "slug")
            result.redirected_from = old_path
        if post.status == BlogPost.Status.PUBLISHED and post.publish_at > now:
            _queue_go_live(post)

        version = _write_version(post.id, stored, action, user)
        log_admin_action(
            action={
                BlogPostVersion.Action.RESTORE: "seo_blog_post_restored",
            }.get(action, "seo_blog_post_created" if created else "seo_blog_post_saved"),
            actor_id=str(user.id),
            target_id=str(version.id),
            metadata={
                "post": str(post.id),
                "path": new_path,
                "state": state(post),
                **({"moved_from": old_path} if old_path and old_path != new_path else {}),
                **({"restored_from": restored_from} if restored_from else {}),
            },
        )
        if was_live or now_live:
            paths = [new_path, BLOG_PATH] if now_live else [BLOG_PATH]
            _purge_after_commit(paths)
    return result


def delete_post(user, post_id, redirect_to: object = None) -> str:
    """Delete a post; with ``redirect_to`` a live post's address is sent there. Returns its path."""
    target = _redirect_target(redirect_to)
    with transaction.atomic():
        post = BlogPost.objects.select_for_update().filter(pk=post_id).first()
        if post is None:
            raise SeoValidationError({"id": "This post no longer exists."}, "not_found")
        was_live = is_live(post)
        path = post_path(post.slug)
        version = _write_version(post.id, snapshot(post), BlogPostVersion.Action.DELETE, user)
        post.delete()
        if was_live and target:
            _add_redirect(user, path, target, "redirect_to")
        log_admin_action(
            action="seo_blog_post_deleted",
            actor_id=str(user.id),
            target_id=str(version.id),
            metadata={"post": str(post_id), "path": path, **({"redirect_to": target} if was_live and target else {})},
        )
        if was_live:
            _purge_after_commit([BLOG_PATH])
    return path


def restore_post(user, version_id: object) -> SaveResult:
    """Put a post's content back as it was in ``version_id``. A post that is out keeps its
    status and time; a deleted post comes back as a draft."""
    pk = _uuid(version_id)
    version = BlogPostVersion.objects.filter(pk=pk).first() if pk else None
    if version is None:
        raise SeoValidationError({"version_id": "That saved version no longer exists."}, "not_found")
    data = {key: version.values.get(key) for key in BLOG_POST_FIELDS}
    current = BlogPost.objects.filter(pk=version.post_id).first()
    if current is None:
        data["status"] = BlogPost.Status.DRAFT
        data["publish_at"] = None
        if BlogPost.objects.filter(slug=data.get("slug")).exists():
            data["slug"] = f"{data['slug']}-restored"[: LIMITS["slug"]]
    else:
        data["status"] = current.status
        data["publish_at"] = _iso(current.publish_at)
    # Authors, categories and tags deleted since are left out rather than refused.
    if data.get("author_id") and not BlogAuthor.objects.filter(pk=_uuid(data["author_id"])).exists():
        data["author_id"] = None
    known = {str(pk) for pk in BlogCategory.objects.filter(pk__in=[_uuid(item) for item in data.get("category_ids") or []]).values_list("pk", flat=True)}
    data["category_ids"] = [item for item in data.get("category_ids") or [] if item in known]
    if data.get("primary_category_id") not in known:
        data["primary_category_id"] = None
    if current is not None and current.status == BlogPost.Status.PUBLISHED:
        # Restoring must not fail on a field the old version left empty: those stay as they are now.
        for name, value in snapshot(current).items():
            if name not in ("status", "publish_at") and not data.get(name) and value:
                data[name] = value
    return save_post(user, data, version.post_id, action=BlogPostVersion.Action.RESTORE, restored_from=str(version.id))


def post_history(post_id) -> list[BlogPostVersion]:
    return list(BlogPostVersion.objects.filter(post_id=post_id).order_by("-created_at")[:HISTORY_LIMIT])


def deleted_posts() -> list[BlogPostVersion]:
    """The last version of each deleted post, newest first, for bringing one back."""
    existing = set(BlogPost.objects.values_list("pk", flat=True))
    rows: list[BlogPostVersion] = []
    seen: set = set()
    for version in BlogPostVersion.objects.filter(action=BlogPostVersion.Action.DELETE).order_by("-created_at")[:200]:
        if version.post_id in seen or version.post_id in existing:
            continue
        seen.add(version.post_id)
        rows.append(version)
    return rows[:HISTORY_LIMIT]


# --- Categories ----------------------------------------------------------------------------------


def _slug_field(data: dict, name_value: str, current: str, limit: int, errors: dict[str, str]) -> str:
    raw = data.get("slug", current)
    slug = raw.strip().lower() if isinstance(raw, str) else ""
    if not slug:
        slug = slugify(name_value, limit)
    if not SLUG_RE.match(slug) or len(slug) > limit:
        errors["slug"] = "Use lower-case letters, numbers and single hyphens."
    return slug


def save_category(user, data: dict, category_id=None) -> tuple[BlogCategory, bool, str]:
    """Returns (category, changed, the old address it redirected from or "")."""
    redirect_old = _wants_redirect(data)
    with transaction.atomic():
        category = None
        if category_id is not None:
            category = BlogCategory.objects.select_for_update().filter(pk=category_id).first()
            if category is None:
                raise SeoValidationError({"id": "This category no longer exists."}, "not_found")
        errors: dict[str, str] = {}
        current = category
        name = _line(data, "name", CATEGORY_LIMITS["name"], errors, current.name if current else "")
        if not name and "name" not in errors:
            errors["name"] = "Give the category a name."
        values = {
            "name": name,
            "slug": _slug_field(data, name, current.slug if current else "", CATEGORY_LIMITS["slug"], errors),
            "description": _line(data, "description", CATEGORY_LIMITS["description"], errors, current.description if current else ""),
            "seo_title": _line(data, "seo_title", CATEGORY_LIMITS["seo_title"], errors, current.seo_title if current else ""),
            "meta_description": _line(data, "meta_description", CATEGORY_LIMITS["meta_description"], errors, current.meta_description if current else ""),
        }
        if "slug" not in errors and BlogCategory.objects.filter(slug=values["slug"]).exclude(pk=category_id).exists():
            errors["slug"] = "Another category already has this web address."
        if "name" not in errors and BlogCategory.objects.filter(name__iexact=values["name"]).exclude(pk=category_id).exists():
            errors["name"] = "There is already a category with this name."
        if errors:
            raise SeoValidationError(errors)
        if category is not None and all(getattr(category, key) == value for key, value in values.items()):
            return category, False, ""
        old_slug = category.slug if category else ""
        created = category is None
        if created:
            category = BlogCategory(position=(BlogCategory.objects.order_by("-position").values_list("position", flat=True).first() or 0) + 1)
        for key, value in values.items():
            setattr(category, key, value)
        category.updated_by = user
        try:
            with transaction.atomic():
                category.save()
        except IntegrityError as exc:
            raise SeoValidationError({"slug": "Another category already has this web address."}) from exc
        new_path = category_path(category.slug)
        moved_from = ""
        _free_address(user, new_path)
        if old_slug and old_slug != category.slug:
            old_path = category_path(old_slug)
            _move_page_tags(old_path, new_path)
            if redirect_old:
                _add_redirect(user, old_path, new_path, "slug")
                moved_from = old_path
        log_admin_action(
            action="seo_blog_category_created" if created else "seo_blog_category_saved",
            actor_id=str(user.id),
            target_id=str(category.id),
            metadata={"path": new_path, **({"moved_from": category_path(old_slug)} if old_slug and old_slug != category.slug else {})},
        )
        _purge_after_commit([new_path])
    return category, True, moved_from


def delete_category(user, category_id, redirect_to: object = None) -> None:
    target = _redirect_target(redirect_to)
    with transaction.atomic():
        category = BlogCategory.objects.select_for_update().filter(pk=category_id).first()
        if category is None:
            raise SeoValidationError({"id": "This category no longer exists."}, "not_found")
        main_for = list(BlogPost.objects.filter(primary_category=category).values_list("title", flat=True)[:5])
        if main_for:
            raise SeoValidationError(
                {"id": f"These posts have it as their main category: {', '.join(main_for)}. Choose another main category for them first."},
                "in_use",
            )
        path = category_path(category.slug)
        category.delete()
        if target:
            _add_redirect(user, path, target, "redirect_to")
        log_admin_action(
            action="seo_blog_category_deleted",
            actor_id=str(user.id),
            target_id=str(category_id),
            metadata={"path": path, **({"redirect_to": target} if target else {})},
        )
        _purge_after_commit([BLOG_PATH])


def categories_with_counts():
    return BlogCategory.objects.annotate(
        post_count=Count("posts", distinct=True),
        live_count=Count(
            "posts",
            filter=Q(posts__status=BlogPost.Status.PUBLISHED, posts__publish_at__lte=timezone.now()),
            distinct=True,
        ),
    )


# --- Tags ----------------------------------------------------------------------------------------


def tags_with_counts():
    return BlogTag.objects.annotate(
        post_count=Count("posts", distinct=True),
        live_count=Count(
            "posts",
            filter=Q(posts__status=BlogPost.Status.PUBLISHED, posts__publish_at__lte=timezone.now()),
            distinct=True,
        ),
    )


def _tag(tag_id) -> BlogTag:
    tag = BlogTag.objects.select_for_update().filter(pk=tag_id).first()
    if tag is None:
        raise SeoValidationError({"id": "This tag no longer exists."}, "not_found")
    return tag


def _tag_was_listed(tag: BlogTag) -> bool:
    return live_posts().filter(tags=tag).exists()


def rename_tag(user, tag_id, data: dict) -> tuple[BlogTag, str]:
    """A new name (and with it a new address). Returns (tag, old address redirected or "")."""
    redirect_old = _wants_redirect(data)
    with transaction.atomic():
        tag = _tag(tag_id)
        errors: dict[str, str] = {}
        name = _line(data, "name", TAG_NAME_MAX, errors, tag.name)
        slug = slugify(name, 80)
        if not slug and "name" not in errors:
            errors["name"] = "A tag needs at least one letter or number."
        if "name" not in errors and BlogTag.objects.filter(name__iexact=name).exclude(pk=tag.pk).exists():
            errors["name"] = "There is already a tag with this name. Merge the two instead."
        if "name" not in errors and slug != tag.slug and BlogTag.objects.filter(slug=slug).exclude(pk=tag.pk).exists():
            errors["name"] = "Another tag already has this web address. Merge the two instead."
        if errors:
            raise SeoValidationError(errors)
        if name == tag.name:
            return tag, ""
        listed = _tag_was_listed(tag)
        old_path = tag_path(tag.slug)
        tag.name, tag.slug = name, slug
        tag.save(update_fields=["name", "slug"])
        new_path = tag_path(tag.slug)
        moved_from = ""
        if old_path != new_path:
            _move_page_tags(old_path, new_path)
            if listed:
                _free_address(user, new_path)
                if redirect_old:
                    _add_redirect(user, old_path, new_path, "name")
                    moved_from = old_path
        log_admin_action(action="seo_blog_tag_renamed", actor_id=str(user.id), target_id=str(tag.id), metadata={"path": new_path, "moved_from": old_path})
        _purge_after_commit([new_path] if listed else [])
    return tag, moved_from


def merge_tags(user, source_id, target_id, data: dict) -> BlogTag:
    """Every post with ``source`` gets ``target``; ``source`` is deleted."""
    redirect_old = _wants_redirect(data)
    with transaction.atomic():
        source = _tag(source_id)
        target = _tag(target_id)
        if source.pk == target.pk:
            raise SeoValidationError({"target_id": "Choose a different tag to merge into."})
        listed = _tag_was_listed(source)
        old_path = tag_path(source.slug)
        for post in BlogPost.objects.filter(tags=source):
            post.tags.add(target)
        source.delete()
        if listed and redirect_old and live_posts().filter(tags=target).exists():
            _add_redirect(user, old_path, tag_path(target.slug), "target_id")
        log_admin_action(action="seo_blog_tag_merged", actor_id=str(user.id), target_id=str(target.id), metadata={"from": old_path, "into": tag_path(target.slug)})
        _purge_after_commit([tag_path(target.slug)] if listed else [])
    return target


def delete_tag(user, tag_id, redirect_to: object = None) -> None:
    target = _redirect_target(redirect_to)
    with transaction.atomic():
        tag = _tag(tag_id)
        listed = _tag_was_listed(tag)
        path = tag_path(tag.slug)
        tag.delete()
        if listed and target:
            _add_redirect(user, path, target, "redirect_to")
        log_admin_action(action="seo_blog_tag_deleted", actor_id=str(user.id), target_id=str(tag_id), metadata={"path": path})
        if listed:
            _purge_after_commit([BLOG_PATH])


# --- Authors -------------------------------------------------------------------------------------


def authors_with_counts():
    return BlogAuthor.objects.annotate(post_count=Count("posts"))


def save_author(user, data: dict, author_id=None) -> tuple[BlogAuthor, bool]:
    with transaction.atomic():
        author = None
        if author_id is not None:
            author = BlogAuthor.objects.select_for_update().filter(pk=author_id).first()
            if author is None:
                raise SeoValidationError({"id": "This author no longer exists."}, "not_found")
        errors: dict[str, str] = {}
        name = _line(data, "name", AUTHOR_LIMITS["name"], errors, author.name if author else "")
        if not name and "name" not in errors:
            errors["name"] = "Enter the author's name."
        is_team = data.get("is_team", author.is_team if author else False)
        if not isinstance(is_team, bool):
            errors["is_team"] = "Choose yes or no."
            is_team = False
        raw_bio = data.get("bio", author.bio if author else "")
        bio = "" if raw_bio is None else raw_bio
        if not isinstance(bio, str):
            errors["bio"] = "Enter text."
            bio = ""
        bio = _CONTROL.sub("", bio).strip()
        if len(bio) > AUTHOR_LIMITS["bio"]:
            errors["bio"] = f"Keep it to {AUTHOR_LIMITS['bio']} characters or fewer."
        values = {
            "name": name,
            "photo_url": _picture(data, "photo_url", AUTHOR_LIMITS["photo_url"], errors, author.photo_url if author else ""),
            "bio": bio,
            "is_team": is_team,
        }
        if "name" not in errors and BlogAuthor.objects.filter(name__iexact=name).exclude(pk=author_id).exists():
            errors["name"] = "There is already an author with this name."
        if errors:
            raise SeoValidationError(errors)
        if author is not None and all(getattr(author, key) == value for key, value in values.items()):
            return author, False
        created = author is None
        if created:
            author = BlogAuthor()
        for key, value in values.items():
            setattr(author, key, value)
        author.updated_by = user
        author.save()
        log_admin_action(
            action="seo_blog_author_created" if created else "seo_blog_author_saved",
            actor_id=str(user.id),
            target_id=str(author.id),
            metadata={"name": author.name},
        )
        if live_posts().filter(author=author).exists():
            _purge_after_commit([BLOG_PATH])
    return author, True


def delete_author(user, author_id) -> None:
    with transaction.atomic():
        author = BlogAuthor.objects.select_for_update().filter(pk=author_id).first()
        if author is None:
            raise SeoValidationError({"id": "This author no longer exists."}, "not_found")
        used = list(BlogPost.objects.filter(author=author).values_list("title", flat=True)[:5])
        if used:
            raise SeoValidationError(
                {"id": f"These posts name this author: {', '.join(used)}. Choose another author for them first."},
                "in_use",
            )
        name = author.name
        author.delete()
        log_admin_action(action="seo_blog_author_deleted", actor_id=str(user.id), target_id=str(author_id), metadata={"name": name})


# --- What readers get (public API) ---------------------------------------------------------------


def author_dict(author: BlogAuthor | None) -> dict | None:
    if author is None:
        return None
    return {"name": author.name, "photo_url": author.photo_url, "bio": author.bio, "is_team": author.is_team}


def _modified(post: BlogPost) -> datetime | None:
    if post.publish_at and post.content_updated_at:
        return max(post.publish_at, post.content_updated_at)
    return post.content_updated_at or post.publish_at


def _with_relations(queryset):
    return queryset.select_related("author", "primary_category").prefetch_related("categories", "tags")


def post_summary(post: BlogPost) -> dict:
    words = word_count(post.body)
    categories = sorted(post.categories.all(), key=lambda item: (item.position, item.name))
    return {
        "slug": post.slug,
        "title": post.title,
        "seo_title": post.seo_title,
        "excerpt": post.excerpt,
        "meta_description": post.meta_description,
        "cover_url": post.cover_url,
        "cover_alt": post.cover_alt,
        "published_at": _iso(post.publish_at),
        "updated_at": _iso(_modified(post)),
        "primary_category": (
            {"slug": post.primary_category.slug, "name": post.primary_category.name} if post.primary_category else None
        ),
        "categories": [{"slug": item.slug, "name": item.name} for item in categories],
        "tags": [{"slug": tag.slug, "name": tag.name} for tag in sorted(post.tags.all(), key=lambda tag: tag.name.casefold())],
        "author": author_dict(post.author),
        "word_count": words,
        "reading_minutes": reading_minutes(words),
    }


def post_detail(post: BlogPost, related: list[BlogPost]) -> dict:
    return {
        **post_summary(post),
        "body": post.body,
        "cover_caption": post.cover_caption,
        "cover_caption_path": post.cover_caption_path,
        "next_links": list(post.next_links or []),
        "related": [post_summary(item) for item in related],
    }


def _ordered_live():
    return _with_relations(live_posts()).order_by("-publish_at", "-created_at")


def related_posts(post: BlogPost, pool: list[BlogPost] | None = None) -> list[BlogPost]:
    """Up to three other live posts: the same main category first, then the newest."""
    others = [item for item in (pool if pool is not None else list(_ordered_live())) if item.pk != post.pk]
    same = [item for item in others if post.primary_category_id and item.primary_category_id == post.primary_category_id]
    rest = [item for item in others if item not in same]
    return (same + rest)[:RELATED_LIMIT]


def public_index() -> dict:
    """Everything the blog's lists, sitemap and feed need, in one answer."""
    posts = list(_ordered_live())
    counts: dict[str, int] = {}
    tags: dict[str, dict] = {}
    for post in posts:
        for slug in {category.slug for category in post.categories.all()}:
            counts[slug] = counts.get(slug, 0) + 1
        for tag in post.tags.all():
            entry = tags.setdefault(tag.slug, {"slug": tag.slug, "name": tag.name, "post_count": 0})
            entry["post_count"] += 1
    return {
        "posts": [post_summary(post) for post in posts],
        "categories": [
            {
                "slug": category.slug,
                "name": category.name,
                "description": category.description,
                "seo_title": category.seo_title,
                "meta_description": category.meta_description,
                "post_count": counts.get(category.slug, 0),
            }
            for category in BlogCategory.objects.all()
        ],
        "tags": sorted(tags.values(), key=lambda item: item["name"].casefold()),
        "list_index_min": LIST_INDEX_MIN,
    }


def public_post(slug: str) -> dict | None:
    pool = list(_ordered_live())
    post = next((item for item in pool if item.slug == slug), None)
    if post is None:
        return None
    return post_detail(post, related_posts(post, pool))


def preview(post_id) -> dict | None:
    """Any post, live or not, as readers will see it: for the console's private preview."""
    post = _with_relations(BlogPost.objects.filter(pk=post_id)).first()
    if post is None:
        return None
    detail = post_detail(post, related_posts(post))
    if not detail["published_at"]:
        detail["published_at"] = _iso(post.content_updated_at or post.created_at)
    return {**detail, "state": state(post)}
