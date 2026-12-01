"""Watch the site every minute and email the team about problems (no outside service needed).

The container entrypoint starts this beside Gunicorn with the maintenance loop
(``RUN_MAINTENANCE_LOOP_IN_WEB``). Each step is isolated: one failing step never stops the others.
"""

from __future__ import annotations

import logging
import time

from django.core.management.base import BaseCommand
from django.db import close_old_connections

from monitoring.alerts import send_due_alerts
from monitoring.checks import record_heartbeat, run_checks, update_incidents

logger = logging.getLogger("monitoring.loop")

INTERVAL_SECONDS = 60


def monitor_steps():
    # Checks first: after a database outage the heartbeat must see that incident already saved.
    return [
        ("health_checks", lambda: update_incidents(run_checks())),
        ("heartbeat", record_heartbeat),
        ("error_alerts", send_due_alerts),
    ]


def run_cycle() -> dict[str, bool]:
    results: dict[str, bool] = {}
    for name, step in monitor_steps():
        close_old_connections()
        try:
            step()
            results[name] = True
        except Exception as exc:  # noqa: BLE001 - one step must never stop the loop
            logger.warning("monitor_step_failed step=%s reason=%s", name, type(exc).__name__)
            results[name] = False
    return results


class Command(BaseCommand):
    help = "Check the site every minute and send alert emails."

    def add_arguments(self, parser):
        parser.add_argument("--once", action="store_true", help="Run one check and exit.")

    def handle(self, *args, **options):
        if options["once"]:
            run_cycle()
            return
        while True:
            run_cycle()
            time.sleep(INTERVAL_SECONDS)
