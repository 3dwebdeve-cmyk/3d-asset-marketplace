"""Refuse oversized request bodies before Django REST Framework reads them.

Django checks ``DATA_UPLOAD_MAX_MEMORY_SIZE`` only when code reads ``request.body`` or
``request.POST``. Django REST Framework reads JSON straight from the request stream
(``request.read()``), which skips that check, so a public endpoint such as sign-in would read
and parse a body of any size, up to the CDN's own limit. A few such requests at once can use up
the server's memory and restart it.

This middleware looks at the declared ``Content-Length`` first and answers 413 without reading
the body. A body without ``Content-Length`` is treated by DRF as empty, so leaving the header
out does not get around it, and a smaller declared length than the real body only makes the
server read that many bytes.

File uploads (``multipart/form-data``) are left to Django's own multipart checks and to each
upload's size rule (avatar 2 MB, product file 50 MB, ...).
"""

from __future__ import annotations

from django.http import HttpRequest, HttpResponse, JsonResponse

# The largest real JSON request is a catalog import from an uploader: up to 200 plugins with
# descriptions of up to 20,000 characters is about 4.5 MB. 10 MB leaves room for that.
MAX_NON_UPLOAD_BODY_BYTES = 10 * 1024 * 1024


def declared_body_length(request: HttpRequest) -> int:
    """The ``Content-Length`` the client declared, or 0 when it is missing or unreadable."""
    try:
        return int(request.META.get("CONTENT_LENGTH") or 0)
    except (TypeError, ValueError):
        return 0


def is_file_upload(request: HttpRequest) -> bool:
    content_type = str(request.META.get("CONTENT_TYPE") or "").lower()
    return content_type.startswith("multipart/form-data")


class BodySizeLimitMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request: HttpRequest) -> HttpResponse:
        if not is_file_upload(request) and declared_body_length(request) > MAX_NON_UPLOAD_BODY_BYTES:
            return JsonResponse(
                {"detail": "Request body is too large.", "code": "body_too_large"},
                status=413,
            )
        return self.get_response(request)
