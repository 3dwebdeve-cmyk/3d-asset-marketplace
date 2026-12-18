"""301 redirect rules (SEO console phase 3): checks, saving, history, and what a save sets off.

Every rule sends one address on this site to another. The Cloudflare Worker answers 301 before it
builds a page (frontend/worker/index.ts), from the public list (``public_map``) it keeps at the
edge; a save clears that copy, so a new rule works within seconds.

Checks on save:
- some addresses can never be redirected (the home page, the console, the API, checkout, the
  cart, accounts, sign-in, sitemaps, robots.txt and files);
- the target must be a public page of the site;
- no loops (A -> B -> A);
- no chains: if the target already redirects, the rule is saved straight to the final address,
  and active rules pointing at the new rule's address are moved on to that final address too;
- a page that works today needs ``confirm_live_page`` (it will stop showing);
- an address another page names as its canonical cannot be redirected.
"""

from __future__ import annotations

import uuid
from datetime import timedelta
from urllib.parse import urlsplit

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone

from accounts.security_log import log_admin_action
from seo.models import REDIRECT_FIELDS, Redirect, RedirectVersion, SeoOverride
from seo.pages import find_page
from seo.services import PATH_MAX, SeoValidationError, normalize_path, site_origin

MAX_HOPS = 20
HISTORY_PAGE_SIZE = 50
# "Last used" is written at most this often per rule, so a busy redirect costs almost nothing.
HIT_WRITE_INTERVAL = timedelta(minutes=5)

# Never redirected: the site itself would break, or visitors could be sent away from signing in
# or paying. Matched on the address and everything below it.
BLOCKED_PREFIXES: tuple[str, ...] = (
    "/console",
    "/admin",
    "/api",
    "/checkout",
    "/cart",
    "/account",
    "/login",
    "/register",
    "/dashboard",
    "/profile",
    "/forgot-password",
    "/reset-password",
    "/verify-email",
    "/assets",
    "/cdn-cgi",
    "/__catalog-data",
)
BLOCKED_EXACT = frozenset({"/", "/robots.txt", "/sitemap.xml", "/blog-sitemap.xml", "/blog/feed.xml"})


def is_blocked(path: str) -> bool:
    lowered = path.lower()
    if lowered in BLOCKED_EXACT or lowered.startswith("/sitemap"):
        return True
    if any(lowered == prefix or lowered.startswith(f"{prefix}/") for prefix in BLOCKED_PREFIXES):
        return True
    # A file such as /favicon.svg, /google....html or the IndexNow key file.
    return "." in lowered.rsplit("/", 1)[-1]


def _from_path(raw: object, errors: dict[str, str]) -> str:
    try:
        path = normalize_path(raw)
    except SeoValidationError:
        errors["from_path"] = "Enter an address on this site, starting with /."
        return ""
    if is_blocked(path):
        errors["from_path"] = "This address cannot be redirected."
    return path


def _to_path(raw: object, errors: dict[str, str]) -> str:
    value = raw.strip() if isinstance(raw, str) else ""
    if not value:
        errors["to_path"] = "Enter the address visitors should be sent to."
        return ""
    if not value.startswith("/"):
        origin = urlsplit(site_origin())
        parts = urlsplit(value)
        if (parts.scheme, parts.netloc.lower()) != (origin.scheme, origin.netloc.lower()):
            errors["to_path"] = f"Send visitors to an address on {site_origin()}."
            return ""
        if parts.query or parts.fragment:
            errors["to_path"] = "The address cannot have ? or # in it."
            return ""
        value = parts.path or "/"
    if len(value) > PATH_MAX:
        errors["to_path"] = "This address is too long."
        return ""
    try:
        return normalize_path(value)
    except SeoValidationError:
        errors["to_path"] = "Enter an address on this site, starting with /."
        return ""


def _active_targets(exclude_id) -> dict[str, str]:
    rules = Redirect.objects.filter(is_active=True)
    if exclude_id:
        rules = rules.exclude(pk=exclude_id)
    return dict(rules.values_list("from_path", "to_path"))


def final_target(from_path: str, to_path: str, exclude_id=None) -> str:
    """Where ``to_path`` ends after following the active rules; raises on a loop."""
    rules = _active_targets(exclude_id)
    seen = {from_path}
    current = to_path
    for _ in range(MAX_HOPS):
        if current in seen:
            raise SeoValidationError(
                {"to_path": "This would send visitors in a circle back to where they started."}, "loop"
            )
        seen.add(current)
        if current not in rules:
            return current
        current = rules[current]
    raise SeoValidationError({"to_path": "Too many redirects in a row lead from this address."}, "loop")


def _actor_name(user) -> str:
    return (getattr(user, "full_name", "") or getattr(user, "email", "") or "").strip()[:255]


def _version(rule_id, values: dict, action: str, user) -> RedirectVersion:
    return RedirectVersion.objects.create(
        redirect_id=rule_id, values=values, action=action, saved_by=user, saved_by_name=_actor_name(user)
    )


def _after_commit(paths: list[str]) -> None:
    from config.edge_cache import request_purge
    from config.sitemap import clear_sitemap_cache
    from seo.services import _tell_indexnow

    request_purge()
    clear_sitemap_cache()
    for path in dict.fromkeys(paths):
        _tell_indexnow(path)


def _bool(value: object, default: bool, errors: dict[str, str]) -> bool:
    if value is None:
        return default
    if not isinstance(value, bool):
        errors["is_active"] = "Choose on or off."
        return default
    return value


def clean(data: dict, rule: Redirect | None) -> dict:
    """The values to store, after every check that needs no other rule. Raises per field."""
    errors: dict[str, str] = {}
    values = {
        "from_path": _from_path(data.get("from_path", rule.from_path if rule else None), errors),
        "to_path": _to_path(data.get("to_path", rule.to_path if rule else None), errors),
        "is_active": _bool(data.get("is_active"), rule.is_active if rule else True, errors),
    }
    if not errors and values["from_path"] == values["to_path"]:
        errors["to_path"] = "An address cannot redirect to itself."
    if errors:
        raise SeoValidationError(errors)
    return values


def _check(values: dict, rule_id, confirm_live: object) -> dict:
    """Checks that look at other rules and pages. Returns the values with the final target."""
    from_path = values["from_path"]
    duplicate = Redirect.objects.filter(from_path=from_path)
    if rule_id:
        duplicate = duplicate.exclude(pk=rule_id)
    if duplicate.exists():
        raise SeoValidationError({"from_path": "There is already a rule for this address. Edit that one instead."})
    naming = list(
        SeoOverride.objects.filter(canonical_path=from_path).values_list("path", flat=True)[:5]
    )
    if naming:
        raise SeoValidationError(
            {"from_path": f"These pages name this address as their canonical URL: {', '.join(naming)}. Change them first."}
        )
    target = values["to_path"]
    if values["is_active"]:
        target = final_target(from_path, target, rule_id)
    if find_page(target) is None:
        raise SeoValidationError({"to_path": "Send visitors to a public page of this site."})
    target_seo = SeoOverride.objects.filter(path=target).first()
    if target_seo and target_seo.noindex:
        raise SeoValidationError({"to_path": "That page is set to noindex. Send visitors to a page search engines may list."})
    if values["is_active"] and find_page(from_path) is not None and confirm_live is not True:
        raise SeoValidationError(
            {"from_path": "This page works today. With this rule it stops showing and visitors go to the new address."},
            "live_page",
        )
    return {**values, "to_path": target}


def _follow_on(user, from_path: str, target: str, rule_id) -> list[Redirect]:
    """Active rules that pointed at ``from_path`` now point straight at ``target``."""
    moved = list(Redirect.objects.select_for_update().filter(is_active=True, to_path=from_path).exclude(pk=rule_id))
    for other in moved:
        if other.from_path == target:
            # It would point at itself: switch it off rather than create a loop.
            other.is_active = False
        else:
            other.to_path = target
        other.updated_by = user
        other.save(update_fields=["to_path", "is_active", "updated_by", "updated_at"])
        _version(other.id, other.values(), RedirectVersion.Action.FOLLOW, user)
    return moved


def save(user, data: dict, rule_id=None, action: str | None = None, restore_from: str | None = None) -> tuple[Redirect, bool]:
    """Create (no ``rule_id``) or change a rule. Returns (rule, changed)."""
    with transaction.atomic():
        rule = None
        if rule_id is not None:
            rule = Redirect.objects.select_for_update().filter(pk=rule_id).first()
            if rule is None and action != RedirectVersion.Action.RESTORE:
                raise SeoValidationError({"id": "This rule no longer exists."}, "not_found")
        values = _check(clean(data, rule), rule_id, data.get("confirm_live_page"))
        if rule is not None and rule.values() == values:
            return rule, False
        creating = rule is None
        if creating:
            rule = Redirect(id=rule_id or uuid.uuid4(), created_by=user)
        for field in REDIRECT_FIELDS:
            setattr(rule, field, values[field])
        rule.updated_by = user
        try:
            with transaction.atomic():
                rule.save()
        except IntegrityError as exc:
            raise SeoValidationError({"from_path": "There is already a rule for this address. Edit that one instead."}) from exc
        chosen = action or (RedirectVersion.Action.CREATE if creating else RedirectVersion.Action.UPDATE)
        version = _version(rule.id, rule.values(), chosen, user)
        moved = _follow_on(user, rule.from_path, rule.to_path, rule.id) if rule.is_active else []
        log_admin_action(
            action=f"seo_redirect_{'restored' if chosen == RedirectVersion.Action.RESTORE else 'created' if creating else 'updated'}",
            actor_id=str(user.id),
            target_id=str(version.id),
            metadata={
                "from": rule.from_path,
                "to": rule.to_path,
                "active": rule.is_active,
                **({"followed": [other.from_path for other in moved]} if moved else {}),
                **({"restored_from": restore_from} if restore_from else {}),
            },
        )
        paths = [rule.from_path, *(other.from_path for other in moved)]
        transaction.on_commit(lambda: _after_commit(paths))
    return rule, True


def delete(user, rule_id) -> None:
    with transaction.atomic():
        rule = Redirect.objects.select_for_update().filter(pk=rule_id).first()
        if rule is None:
            raise SeoValidationError({"id": "This rule no longer exists."}, "not_found")
        version = _version(rule.id, rule.values(), RedirectVersion.Action.DELETE, user)
        path = rule.from_path
        rule.delete()
        log_admin_action(
            action="seo_redirect_deleted",
            actor_id=str(user.id),
            target_id=str(version.id),
            metadata={"from": path, "to": version.values["to_path"]},
        )
        transaction.on_commit(lambda: _after_commit([path]))


def restore(user, version_id: object, confirm_live: object = None) -> tuple[Redirect, bool]:
    """Put a rule back as it was in ``version_id`` (a deleted rule comes back)."""
    try:
        version = RedirectVersion.objects.filter(pk=uuid.UUID(str(version_id))).first()
    except (TypeError, ValueError):
        version = None
    if version is None:
        raise SeoValidationError({"version_id": "That saved version no longer exists."}, "not_found")
    data = {field: version.values.get(field) for field in REDIRECT_FIELDS}
    data["confirm_live_page"] = confirm_live
    return save(user, data, version.redirect_id, RedirectVersion.Action.RESTORE, str(version.id))


def history(rule_id=None, page: int = 1) -> tuple[int, list[RedirectVersion]]:
    versions = RedirectVersion.objects.order_by("-created_at")
    if rule_id:
        versions = versions.filter(redirect_id=rule_id)
    start = (page - 1) * HISTORY_PAGE_SIZE
    return versions.count(), list(versions[start : start + HISTORY_PAGE_SIZE])


def public_map() -> dict[str, str]:
    """Every active rule, from -> to, for the Worker."""
    return dict(Redirect.objects.filter(is_active=True).order_by("from_path").values_list("from_path", "to_path"))


def active_sources() -> set[str]:
    return set(Redirect.objects.filter(is_active=True).values_list("from_path", flat=True))


def record_hit(raw_path: object) -> bool:
    """Mark a rule as just used. Written at most every HIT_WRITE_INTERVAL; True when written."""
    try:
        path = normalize_path(raw_path)
    except SeoValidationError:
        return False
    now = timezone.now()
    return bool(
        Redirect.objects.filter(from_path=path, is_active=True)
        .filter(Q(last_used_at__isnull=True) | Q(last_used_at__lt=now - HIT_WRITE_INTERVAL))
        .update(last_used_at=now)
    )
