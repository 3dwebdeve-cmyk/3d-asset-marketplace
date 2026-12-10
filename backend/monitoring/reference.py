"""Reference codes for errors a visitor sees, such as E-7K3Q9.

The browser makes its own code for a crash in the page (frontend/src/lib/errorReference.ts, same
format). For a request the backend fails, ErrorReferenceMiddleware gives the request a code, the
error tracker files it with the error, and the 500 answer carries it, so the page can show it.
"""

from __future__ import annotations

import json
import re
import secrets
from contextvars import ContextVar
from dataclasses import dataclass

from django.http import JsonResponse

# No 0/O or 1/I: the visitor reads the code out or types it.
ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
REFERENCE_PATTERN = re.compile(r"^E-[2-9A-HJ-NP-Z]{6}$")
SERVER_ERROR_DETAIL = "Our server hit a problem and could not finish this. We have been told about it."


def new_reference() -> str:
    return "E-" + "".join(secrets.choice(ALPHABET) for _ in range(6))


def normalize_reference(text: str) -> str:
    """What the admin typed, as stored: upper case, no spaces, with the E- prefix."""
    cleaned = re.sub(r"[\s-]+", "", text or "").upper()
    if len(cleaned) == 7 and cleaned.startswith("E"):
        cleaned = cleaned[1:]
    return f"E-{cleaned}" if cleaned else ""


@dataclass
class _RequestErrors:
    reference: str
    recorded: bool = False


_current: ContextVar[_RequestErrors | None] = ContextVar("monitoring_request_errors", default=None)


def current_reference() -> str:
    """The running request's code; empty outside a request."""
    state = _current.get()
    return state.reference if state is not None else ""


def mark_reference_recorded() -> None:
    """The request's code was filed with an error, so its failed answer may show it."""
    state = _current.get()
    if state is not None:
        state.recorded = True


class ErrorReferenceMiddleware:
    """Gives each API request a code; a failed answer whose error was filed carries it.

    Sits inside CorsMiddleware so the replaced answer still gets the CORS headers.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        state = _RequestErrors(reference=new_reference())
        token = _current.set(state)
        try:
            response = self.get_response(request)
        finally:
            _current.reset(token)
        if response.status_code < 500 or not state.recorded or not request.path.startswith("/api/"):
            return response
        return _with_reference(response, state.reference)


def _with_reference(response, reference: str):
    body = None
    if "json" in response.get("Content-Type", "") and not getattr(response, "streaming", False):
        try:
            body = json.loads(response.content or b"null")
        except ValueError:
            body = None
    if not isinstance(body, dict):
        # Django's plain "Server Error (500)" page: the app cannot read it, so answer in JSON.
        body = {"detail": SERVER_ERROR_DETAIL, "code": "server_error"}
    body["reference"] = reference
    replaced = JsonResponse(body, status=response.status_code)
    for header in ("Cache-Control", "Retry-After"):
        if header in response:
            replaced[header] = response[header]
    replaced["X-Error-Reference"] = reference
    return replaced
