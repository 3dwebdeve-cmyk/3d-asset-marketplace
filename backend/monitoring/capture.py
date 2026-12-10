"""Record an error into its ErrorGroup and decide whether the team should be told again.

An error is alerted when it is new, when it comes back after being marked fixed, and at most
once an hour while it keeps happening. Recording must never break the code that hit the error,
so ``capture`` swallows its own failures (a warning, which the error handler ignores).
Anyone can send browser reports, so one hour makes at most MAX_NEW_BROWSER_GROUPS new browser
groups; reports beyond that are counted in a single overflow group.
"""

from __future__ import annotations

import hashlib
import logging
import re
from datetime import timedelta

from django.conf import settings
from django.db import IntegrityError, transaction
from django.db.models import F
from django.utils import timezone

from monitoring.models import ErrorGroup, ErrorReference

logger = logging.getLogger("monitoring.capture")

ALERT_REPEAT = timedelta(hours=1)
MAX_SAMPLE_CHARS = 8000
MAX_NEW_BROWSER_GROUPS = 20
OVERFLOW_TITLE = "Many different browser errors this hour (the extra ones are counted here)"

_SECRETS = [
    (re.compile(r"[\w.+-]+@[\w-]+\.[\w.-]+"), "[email]"),
    (re.compile(r"\bBearer\s+[\w\-.~+/]+=*", re.I), "Bearer [filtered]"),
    (re.compile(r"\beyJ[\w-]+\.[\w-]+\.[\w-]+"), "[token]"),
    (re.compile(r"\b(sk|pk|rk|whsec)_(live|test)_\w+"), "[stripe-key]"),
    (re.compile(r"((?:password|passwd|token|secret|api[_-]?key|authorization)\W{0,3}[=:]\s*)\S+", re.I), r"\1[filtered]"),
    (re.compile(r"/(reset-password|verify-email)/[^/\s]+/[^/\s]+"), r"/\1/[filtered]"),
]
_VARIABLE_PARTS = [
    (re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", re.I), "<id>"),
    (re.compile(r"\b[0-9a-f]{12,}\b", re.I), "<hex>"),
    (re.compile(r"\d+"), "<n>"),
]


def scrub(text: str, limit: int = MAX_SAMPLE_CHARS) -> str:
    """Remove emails, tokens and passwords, and cap the length."""
    for pattern, replacement in _SECRETS:
        text = pattern.sub(replacement, text)
    return text[:limit]


def fingerprint(source: str, title: str, group_by: str = "") -> str:
    """Same error, same fingerprint: numbers and ids in the message do not split a group."""
    key = title
    for pattern, replacement in _VARIABLE_PARTS:
        key = pattern.sub(replacement, key)
    return hashlib.sha256(f"{source}|{key}|{group_by}".encode()).hexdigest()


def capture(source: str, title: str, *, location: str = "", details: str = "", group_by: str = "",
            alert: bool = True, reference: str = "") -> bool:
    """Count one occurrence of an error. Never raises. ``alert=False`` lists it without emailing.

    ``reference`` is the code the visitor was shown (E-7K3Q9); it is filed with the error so the
    admin Errors page can find it. Returns whether the error was filed.
    """
    if not getattr(settings, "ERROR_TRACKING_ENABLED", True):
        return False
    try:
        group = _record(source, scrub(title, 255) or "Unknown error", scrub(location, 255), scrub(details),
                        group_by, alert)
        if reference:
            ErrorReference.objects.create(group=group, reference=reference)
    except Exception as exc:  # noqa: BLE001 - tracking must never break the caller
        logger.warning("error_capture_failed reason=%s", type(exc).__name__)
        return False
    return True


def _record(source: str, title: str, location: str, details: str, group_by: str, alert: bool) -> ErrorGroup:
    now = timezone.now()
    key = fingerprint(source, title, group_by)
    if source == ErrorGroup.Source.BROWSER and _too_many_new_browser_groups(key, now):
        title, location, key = OVERFLOW_TITLE, "", fingerprint(source, OVERFLOW_TITLE, "overflow")
    defaults = {"source": source, "title": title, "location": location, "sample": details,
                "first_seen": now, "last_seen": now, "pending_alert": alert}
    try:
        with transaction.atomic():
            group, created = ErrorGroup.objects.get_or_create(fingerprint=key, defaults=defaults)
    except IntegrityError:  # another process created it a moment ago
        group, created = ErrorGroup.objects.get(fingerprint=key), False
    if created:
        return group
    updates = {"count": F("count") + 1, "last_seen": now, "title": title, "location": location,
               "sample": details, "resolved_at": None}
    came_back = group.resolved_at is not None
    if alert and (came_back or group.alerted_at is None or group.alerted_at <= now - ALERT_REPEAT):
        updates["pending_alert"] = True
    ErrorGroup.objects.filter(pk=group.pk).update(**updates)
    return group


def _too_many_new_browser_groups(key: str, now) -> bool:
    if ErrorGroup.objects.filter(fingerprint=key).exists():
        return False  # a known error always counts in its own group
    recent = ErrorGroup.objects.filter(source=ErrorGroup.Source.BROWSER, first_seen__gte=now - timedelta(hours=1))
    return recent.count() >= MAX_NEW_BROWSER_GROUPS
