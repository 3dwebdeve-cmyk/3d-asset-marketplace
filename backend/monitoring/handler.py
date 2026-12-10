"""Logging handler: every error the backend logs becomes an ErrorGroup occurrence.

Attached at ERROR level in settings.LOGGING, so it sees 500 responses (``django.request``), failed
maintenance tasks, background jobs that gave up, and any other ``logger.error``/``exception``.
"""

from __future__ import annotations

import logging
import threading
import traceback
from pathlib import Path

from django.conf import settings

_busy = threading.local()

# Bots ask for host names this backend does not serve; Django refuses them with a 400 and logs this.
# Harmless, so it is listed on the Errors page but never emailed, and every host name shares one row.
DISALLOWED_HOST_LOGGER = "django.security.DisallowedHost"
DISALLOWED_HOST_TITLE = "Request for an unknown host name (refused; not emailed)"


def _code_location(record: logging.LogRecord) -> str:
    """The deepest line in our own code (not a library), else where the log call was made."""
    project = str(Path(settings.BASE_DIR))
    if record.exc_info and record.exc_info[2] is not None:
        for frame in reversed(traceback.extract_tb(record.exc_info[2])):
            if frame.filename.startswith(project) and "site-packages" not in frame.filename:
                return f"{Path(frame.filename).relative_to(project).as_posix()}:{frame.lineno} in {frame.name}"
    return f"{record.name}:{record.lineno} in {record.funcName}"


class ErrorTrackingHandler(logging.Handler):
    def __init__(self) -> None:
        super().__init__(level=logging.ERROR)

    def emit(self, record: logging.LogRecord) -> None:
        if getattr(_busy, "active", False) or record.name.startswith("monitoring"):
            return  # never track the tracker's own problems
        _busy.active = True
        try:
            from monitoring.capture import capture
            from monitoring.reference import current_reference, mark_reference_recorded

            message = record.getMessage()
            details = message
            if record.exc_info and record.exc_info[1] is not None:
                error = record.exc_info[1]
                message = f"{type(error).__name__}: {error}"
                details = f"{record.getMessage()}\n\n{''.join(traceback.format_exception(*record.exc_info))}"
            if record.name == DISALLOWED_HOST_LOGGER:
                capture("backend", DISALLOWED_HOST_TITLE, location=DISALLOWED_HOST_LOGGER, details=details,
                        alert=False)
                return
            location = _code_location(record)
            # During a request, the code its failed answer will show (monitoring/reference.py).
            reference = current_reference()
            if capture("backend", message, location=location, details=details, group_by=location,
                       reference=reference) and reference:
                mark_reference_recorded()
        except Exception:  # noqa: BLE001 - logging must never raise
            pass
        finally:
            _busy.active = False
