"""Health checks the monitor runs every minute, the incidents they open and close, and uptime.

A failing check opens an Incident and emails "Problem"; passing again closes it and emails
"Resolved". When the database itself is down nothing can be saved, so that outage is kept in
memory, emailed directly, and saved once the database answers again. A gap in the monitor's own
heartbeat (crash, restart, whole container down) is recorded when it starts again.
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta

from django.core.cache import cache
from django.db import connection
from django.utils import timezone

from accounts.models import AdminNotification
from config.mail import frontend_base_url, send_text_mail
from mail_log.models import BackgroundJob
from monitoring.alerts import alert_recipients
from monitoring.models import Incident

logger = logging.getLogger("monitoring.checks")

LABELS = {
    "database": "Database",
    "cache": "Cache",
    "jobs": "Emails and background jobs",
    "backend": "Backend (whole site)",
}
# Checks whose failure means the site itself was down, for the uptime figure.
DOWNTIME_CHECKS = ("backend", "database")
STATUS_PATH = "/console/status"
HEARTBEAT_KEY = "monitoring:heartbeat"
GAP = timedelta(minutes=5)
STUCK_JOB_AGE = timedelta(minutes=15)

_database_down_since: datetime | None = None


def check_database() -> str | None:
    with connection.cursor() as cursor:
        cursor.execute("SELECT 1")
    return None


def check_cache() -> str | None:
    cache.set("monitoring:probe", "1", timeout=30)
    return None if cache.get("monitoring:probe") == "1" else "Cache did not return a saved value"


def check_jobs() -> str | None:
    """Queued work nobody picked up for 15 minutes: the job processor is stopped or stuck."""
    stuck = BackgroundJob.objects.filter(status="queued", available_at__lte=timezone.now() - STUCK_JOB_AGE).count()
    return f"{stuck} email(s) or job(s) waiting more than 15 minutes" if stuck else None


CHECKS = {"database": check_database, "cache": check_cache, "jobs": check_jobs}


def run_checks() -> dict[str, str | None]:
    """Each check's problem, or None when it passed."""
    results: dict[str, str | None] = {}
    for name, check in CHECKS.items():
        try:
            results[name] = check()
        except Exception as exc:  # noqa: BLE001 - a failing check is a result, not a crash
            results[name] = f"{LABELS[name]} failed ({type(exc).__name__})"
    return results


def _email(subject: str, body: str) -> None:
    try:
        send_text_mail(subject=f"AssetHive3D: {subject}", recipients=alert_recipients(),
                       body=f"{body}\n\nStatus page: {frontend_base_url()}{STATUS_PATH}\n")
    except Exception as exc:  # noqa: BLE001 - a warning, so it is not tracked as a site error
        logger.warning("incident_email_failed reason=%s", type(exc).__name__)


def _minutes(start: datetime, end: datetime) -> int:
    return max(1, round((end - start).total_seconds() / 60))


def update_incidents(results: dict[str, str | None]) -> None:
    global _database_down_since
    now = timezone.now()
    if results.get("database"):
        if _database_down_since is None:
            _database_down_since = now
            _email("Problem: Database", f"The database is not answering since {now:%Y-%m-%d %H:%M} UTC.")
        return  # nothing else can be read or saved without the database
    if _database_down_since is not None:
        Incident.objects.create(kind="database", started_at=_database_down_since, ended_at=now,
                                detail="The database was not answering.")
        _email("Resolved: Database", f"The database answers again (down {_minutes(_database_down_since, now)} min).")
        _database_down_since = None
    for check, problem in results.items():
        if check == "database":
            continue
        open_incident = Incident.objects.filter(kind=check, ended_at=None).first()
        if problem and open_incident is None:
            incident = Incident.objects.create(kind=check, started_at=now, detail=problem[:255])
            AdminNotification.objects.get_or_create(
                event_key=f"incident:{incident.pk}",
                defaults={"kind": "incident", "title": f"Problem: {LABELS[check]}", "path": STATUS_PATH},
            )
            _email(f"Problem: {LABELS[check]}", problem)
        elif not problem and open_incident is not None:
            Incident.objects.filter(kind=check, ended_at=None).update(ended_at=now)
            AdminNotification.objects.filter(event_key=f"incident:{open_incident.pk}").update(resolved_at=now)
            _email(f"Resolved: {LABELS[check]}",
                   f"{LABELS[check]} is working again (problem lasted {_minutes(open_incident.started_at, now)} min).")


def record_heartbeat() -> None:
    """Save 'the monitor ran now'; a long gap since the last one means the backend was down."""
    now = timezone.now()
    last = cache.get(HEARTBEAT_KEY)
    cache.set(HEARTBEAT_KEY, now, timeout=None)
    if last is None or now - last <= GAP:
        return
    # A database outage in that gap was already reported on its own.
    if Incident.objects.filter(kind="database", ended_at__gte=last).exists():
        return
    Incident.objects.create(kind="backend", started_at=last, ended_at=now,
                            detail="The backend was not running (crash, restart or outage).")
    _email("The backend was down", f"From {last:%Y-%m-%d %H:%M} to {now:%H:%M} UTC ({_minutes(last, now)} min).")


def uptime_percent(days: int) -> float:
    """Share of the last ``days`` days without a site-down incident, overlaps counted once."""
    now = timezone.now()
    start = now - timedelta(days=days)
    periods = sorted(
        (max(row.started_at, start), row.ended_at or now)
        for row in Incident.objects.filter(kind__in=DOWNTIME_CHECKS, started_at__lt=now)
        .exclude(ended_at__lt=start)
    )
    down = timedelta()
    covered_until = start
    for begin, end in periods:
        begin = max(begin, covered_until)
        if end > begin:
            down += end - begin
            covered_until = end
    return round(100 * (1 - down / (now - start)), 3)
