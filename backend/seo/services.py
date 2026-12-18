"""Saving, checking and restoring page tags, and what a save sets off.

A save: checks every value, writes the page's row (or removes it when every field is back to
the default), writes a history version, logs the change, and after the commit clears the
Worker's edge copy (so the live page shows the change within seconds), clears the cached
sitemap and tells IndexNow the page changed.
"""

from __future__ import annotations

import re
import uuid
from urllib.parse import urlsplit

from django.conf import settings
from django.db import transaction
from django.db.models import Q

from accounts.security_log import log_admin_action
from seo.models import OVERRIDE_FIELDS, SeoOverride, SeoOverrideVersion
from seo.pages import KEY_PAGES, Page, find_page

TITLE_MAX = 200
DESCRIPTION_MAX = 500
OG_TITLE_MAX = 200
OG_DESCRIPTION_MAX = 500
IMAGE_URL_MAX = 1000
IMAGE_ALT_MAX = 300
KEYWORD_MAX = 60
KEYWORDS_MAX = 20
PATH_MAX = 500
NOINDEX_CONFIRM_WORD = "noindex"
HISTORY_LIMIT = 50

_CONTROL_CHARS = re.compile(r"[\x00-\x1f\x7f]")


class SeoValidationError(Exception):
    """One or more values were refused. ``errors`` maps a field to its message."""

    def __init__(self, errors: dict[str, str], code: str = "invalid"):
        super().__init__(next(iter(errors.values()), "Invalid value."))
        self.errors = errors
        self.code = code


def site_origin() -> str:
    parts = urlsplit(str(settings.FRONTEND_BASE_URL).rstrip("/"))
    return f"{parts.scheme}://{parts.netloc}"


def normalize_path(raw: object) -> str:
    """A page address as stored: starts with "/", no host, query, fragment or trailing slash."""
    if not isinstance(raw, str):
        raise SeoValidationError({"path": "Choose a page."})
    value = raw.strip()
    if not value.startswith("/") or value.startswith("//") or len(value) > PATH_MAX:
        raise SeoValidationError({"path": "Choose a page."})
    if _CONTROL_CHARS.search(value) or any(char in value for char in "?#\\ "):
        raise SeoValidationError({"path": "Choose a page."})
    value = value.rstrip("/")
    return value or "/"


def resolve_page(raw_path: object) -> Page:
    path = normalize_path(raw_path)
    page = find_page(path)
    if page is None:
        raise SeoValidationError({"path": "There is no public page at this address."}, "not_found")
    return page


def _text(data: dict, field: str, limit: int, label: str, errors: dict[str, str]) -> str:
    value = data.get(field, "")
    if value is None:
        return ""
    if not isinstance(value, str):
        errors[field] = f"{label} must be text."
        return ""
    value = " ".join(_CONTROL_CHARS.sub(" ", value).split())
    if len(value) > limit:
        errors[field] = f"{label} can be at most {limit} characters."
    return value


def _keywords(data: dict, errors: dict[str, str]) -> list[str]:
    raw = data.get("keywords", [])
    if raw is None:
        return []
    if isinstance(raw, str):
        raw = raw.split(",")
    if not isinstance(raw, list) or not all(isinstance(item, str) for item in raw):
        errors["keywords"] = "Keywords must be a list of words or phrases."
        return []
    seen: set[str] = set()
    keywords: list[str] = []
    for item in raw:
        word = " ".join(_CONTROL_CHARS.sub(" ", item).split())
        if not word or word.casefold() in seen:
            continue
        if len(word) > KEYWORD_MAX:
            errors["keywords"] = f"Each keyword can be at most {KEYWORD_MAX} characters."
            continue
        seen.add(word.casefold())
        keywords.append(word)
    if len(keywords) > KEYWORDS_MAX:
        errors["keywords"] = f"Use at most {KEYWORDS_MAX} keywords."
    return keywords


def _image(data: dict, errors: dict[str, str]) -> str:
    value = _text(data, "og_image", IMAGE_URL_MAX, "Share image", errors)
    if not value:
        return ""
    if value.startswith("/") and not value.startswith("//"):
        return value
    parts = urlsplit(value)
    if parts.scheme != "https" or not parts.netloc or parts.username or parts.password:
        errors["og_image"] = "Use a full https:// picture address, or one on this site starting with /."
    return value


def _canonical(data: dict, own_path: str, errors: dict[str, str]) -> str:
    value = _text(data, "canonical_path", PATH_MAX + 200, "Canonical URL", errors)
    if not value:
        return ""
    if not value.startswith("/"):
        origin = urlsplit(site_origin())
        parts = urlsplit(value)
        if (parts.scheme, parts.netloc.lower()) != (origin.scheme, origin.netloc.lower()):
            errors["canonical_path"] = f"The canonical URL must be an address on {site_origin()}."
            return ""
        if parts.query or parts.fragment:
            errors["canonical_path"] = "The canonical URL cannot have ? or # in it."
            return ""
        value = parts.path or "/"
    try:
        path = normalize_path(value)
    except SeoValidationError:
        errors["canonical_path"] = "The canonical URL must be a page on this site."
        return ""
    if path == own_path:
        return ""
    if find_page(path) is None:
        errors["canonical_path"] = "The canonical URL must be a public page on this site."
        return ""
    from seo.models import Redirect

    if Redirect.objects.filter(from_path=path, is_active=True).exists():
        errors["canonical_path"] = "That address redirects to another page, so it cannot be the canonical URL."
        return path
    target = SeoOverride.objects.filter(path=path).first()
    if target and target.noindex:
        errors["canonical_path"] = "That page is set to noindex, so it cannot be the canonical URL."
    elif target and target.canonical_path:
        errors["canonical_path"] = (
            f"That page already points its canonical URL at {target.canonical_path}. "
            "Use that address instead."
        )
    return path


def clean_values(page: Page, data: dict) -> dict:
    """The values to store for ``page``, or SeoValidationError naming each refused field."""
    errors: dict[str, str] = {}
    noindex = data.get("noindex", False)
    if not isinstance(noindex, bool):
        errors["noindex"] = "Choose index or noindex."
        noindex = False
    values = {
        "title": _text(data, "title", TITLE_MAX, "SEO title", errors),
        "description": _text(data, "description", DESCRIPTION_MAX, "Meta description", errors),
        "keywords": _keywords(data, errors),
        "og_title": _text(data, "og_title", OG_TITLE_MAX, "Share title", errors),
        "og_description": _text(data, "og_description", OG_DESCRIPTION_MAX, "Share description", errors),
        "og_image": _image(data, errors),
        "og_image_alt": _text(data, "og_image_alt", IMAGE_ALT_MAX, "Share image alt text", errors),
        "noindex": noindex,
        "canonical_path": _canonical(data, page.path, errors),
    }
    if values["noindex"] and values["canonical_path"]:
        errors["canonical_path"] = (
            "A noindex page cannot also point its canonical URL elsewhere. Use one or the other."
        )
    if errors:
        raise SeoValidationError(errors)
    return values


def _pointing_here(path: str) -> list[str]:
    return list(
        SeoOverride.objects.filter(canonical_path=path).exclude(path=path).values_list("path", flat=True)[:5]
    )


def _check_page_rules(page: Page, values: dict, before: dict, confirm: object) -> None:
    newly_noindex = values["noindex"] and not before.get("noindex", False)
    if newly_noindex and page.path in KEY_PAGES:
        typed = confirm.strip().lower() if isinstance(confirm, str) else ""
        if typed != NOINDEX_CONFIRM_WORD:
            raise SeoValidationError(
                {"noindex": f'This page brings most visitors from search. Type "{NOINDEX_CONFIRM_WORD}" to confirm.'},
                "confirm_noindex_required",
            )
    if (values["noindex"] or values["canonical_path"]) and (others := _pointing_here(page.path)):
        raise SeoValidationError(
            {
                "noindex" if values["noindex"] else "canonical_path": (
                    "These pages use this page as their canonical URL: "
                    f"{', '.join(others)}. Change them first."
                )
            }
        )


def _is_default(values: dict) -> bool:
    return not any(values[field] for field in OVERRIDE_FIELDS)


def _actor_name(user) -> str:
    return (getattr(user, "full_name", "") or getattr(user, "email", "") or "").strip()[:255]


def _after_commit(path: str) -> None:
    from config.edge_cache import request_purge
    from config.sitemap import clear_sitemap_cache

    request_purge()
    clear_sitemap_cache()
    _tell_indexnow(path)


def _tell_indexnow(path: str) -> None:
    from products.indexnow import fresh_urls, is_enabled

    if not is_enabled():
        return
    from config.celery_utils import enqueue_after_commit
    from products.indexnow import _site
    from products.tasks import indexnow_submit_task

    site = _site()
    if site is None:
        return
    urls = fresh_urls([f"{site[0]}{path}"])
    if urls:
        enqueue_after_commit(indexnow_submit_task, urls)


def _apply(page: Page, values: dict, user, action: str, extra: dict | None = None) -> tuple[SeoOverride | None, bool]:
    """Store ``values`` for ``page``. Returns (row or None when back to default, changed)."""
    with transaction.atomic():
        current = SeoOverride.objects.select_for_update().filter(path=page.path).first()
        before = current.values() if current else {field: SeoOverride._meta.get_field(field).get_default() for field in OVERRIDE_FIELDS}
        _check_page_rules(page, values, before, (extra or {}).get("confirm_noindex"))
        changed = [field for field in OVERRIDE_FIELDS if before.get(field) != values[field]]
        if not changed:
            return current, False
        if _is_default(values):
            if current:
                current.delete()
            current = None
        else:
            if current is None:
                current = SeoOverride(path=page.path)
            for field in OVERRIDE_FIELDS:
                setattr(current, field, values[field])
            current.updated_by = user
            current.save()
        version = SeoOverrideVersion.objects.create(
            path=page.path,
            values=values,
            action=action,
            saved_by=user,
            saved_by_name=_actor_name(user),
        )
        log_admin_action(
            action="seo_page_restored" if action == SeoOverrideVersion.Action.RESTORE else "seo_page_saved",
            actor_id=str(user.id),
            target_id=str(version.id),
            metadata={"path": page.path, "changed": changed, **({"restored_from": extra["restored_from"]} if extra and extra.get("restored_from") else {})},
        )
        transaction.on_commit(lambda: _after_commit(page.path))
    return current, True


def save_page(user, data: dict) -> tuple[Page, SeoOverride | None, bool]:
    page = resolve_page(data.get("path"))
    values = clean_values(page, data)
    row, changed = _apply(page, values, user, SeoOverrideVersion.Action.SAVE, {"confirm_noindex": data.get("confirm_noindex")})
    return page, row, changed


def restore_version(user, version_id: object, confirm: object = None) -> tuple[Page, SeoOverride | None, bool]:
    version = SeoOverrideVersion.objects.filter(pk=version_id).first() if _is_uuid(version_id) else None
    if version is None:
        raise SeoValidationError({"version_id": "That saved version no longer exists."}, "not_found")
    page = resolve_page(version.path)
    stored = {field: version.values.get(field) for field in OVERRIDE_FIELDS}
    values = clean_values(page, {key: value for key, value in stored.items() if value is not None})
    row, changed = _apply(
        page,
        values,
        user,
        SeoOverrideVersion.Action.RESTORE,
        {"confirm_noindex": confirm, "restored_from": str(version.id)},
    )
    return page, row, changed


def _is_uuid(value: object) -> bool:
    try:
        uuid.UUID(str(value))
    except (TypeError, ValueError):
        return False
    return True


def history(path: str) -> list[SeoOverrideVersion]:
    return list(SeoOverrideVersion.objects.filter(path=path).order_by("-created_at")[:HISTORY_LIMIT])


def hidden_paths() -> set[str]:
    """Pages that must stay out of the sitemap: noindex, canonical pointing elsewhere, or
    redirected to another address (seo.redirects)."""
    from seo.redirects import active_sources

    return set(
        SeoOverride.objects.filter(Q(noindex=True) | ~Q(canonical_path="")).values_list("path", flat=True)
    ) | active_sources()


def public_values(row: SeoOverride) -> dict:
    """What the Worker and the app need for one page: only the fields that are set."""
    values: dict = {}
    for field in ("title", "description", "og_title", "og_description", "og_image", "og_image_alt", "canonical_path"):
        if getattr(row, field):
            values[field] = getattr(row, field)
    if row.keywords:
        values["keywords"] = list(row.keywords)
    if row.noindex:
        values["noindex"] = True
    return values


def public_map() -> dict[str, dict]:
    return {row.path: values for row in SeoOverride.objects.order_by("path") if (values := public_values(row))}
