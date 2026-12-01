"""Email the team about errors waiting for an alert, and show them in the admin bell."""

from __future__ import annotations

import logging

from django.utils import timezone

from accounts.models import AdminNotification
from config.mail import frontend_base_url, send_text_mail
from monitoring.models import ErrorGroup

logger = logging.getLogger("monitoring.alerts")

MAX_PER_EMAIL = 20
ERRORS_PATH = "/console/errors"


def alert_recipients() -> list[str]:
    from config.ops_report import report_recipients

    return report_recipients()


def send_due_alerts() -> int:
    """Send one email listing every error waiting for an alert. Returns how many it listed."""
    groups = list(ErrorGroup.objects.filter(pending_alert=True, resolved_at=None).order_by("first_seen")[:MAX_PER_EMAIL])
    recipients = alert_recipients()
    if not groups or not recipients:
        return 0
    lines = [
        f"{'NEW' if group.alerted_at is None else 'AGAIN'}: {group.title}\n"
        f"  {group.get_source_display()} - {group.count} time(s), last at {group.last_seen:%Y-%m-%d %H:%M} UTC\n"
        f"  {group.location}"
        for group in groups
    ]
    body = (
        "These errors happened on AssetHive3D:\n\n" + "\n\n".join(lines)
        + f"\n\nDetails and 'Mark fixed': {frontend_base_url()}{ERRORS_PATH}\n"
    )
    try:
        send_text_mail(subject=f"AssetHive3D alert: {len(groups)} error(s)", body=body, recipients=recipients)
    except Exception as exc:  # noqa: BLE001 - a warning, so the alert failure is not itself tracked
        logger.warning("error_alert_failed reason=%s", type(exc).__name__)
        return 0
    now = timezone.now()
    ErrorGroup.objects.filter(pk__in=[group.pk for group in groups]).update(pending_alert=False, alerted_at=now)
    for group in groups:
        _ring_bell(group, now)
    return len(groups)


def _ring_bell(group: ErrorGroup, now) -> None:
    title = f"Error: {group.title}"[:255]
    notice, created = AdminNotification.objects.get_or_create(
        event_key=f"site_error:{group.pk}",
        defaults={"kind": "site_error", "title": title, "path": ERRORS_PATH, "created_at": now},
    )
    if not created:
        AdminNotification.objects.filter(pk=notice.pk).update(title=title, created_at=now, resolved_at=None)
        notice.read_by.clear()


def clear_bell(group: ErrorGroup) -> None:
    AdminNotification.objects.filter(event_key=f"site_error:{group.pk}").update(resolved_at=timezone.now())
