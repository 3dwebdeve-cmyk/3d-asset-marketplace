"""SEO console API (``/api/v1/seo/``) and the public page-tag list (``/api/v1/page-seo/``).

Every console view needs ``IsSeoEditor`` (SEO Editors and Administrators). The console prefix
sits behind the SEO office-IP lock (``SEO_CONSOLE_ALLOWED_IPS``, ``config.admin_lock``); the
public list is outside it, because the Worker and every visitor's browser read it.
"""

from __future__ import annotations

from rest_framework import status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsSeoEditor
from accounts.serializers import UserResponseSerializer
from config.http_cache import PublicCatalogCacheMixin
from seo import services
from seo.models import OVERRIDE_FIELDS, SeoOverride
from seo.pages import GROUPS, KEY_PAGES, Page, all_pages

PAGE_SIZE_DEFAULT = 25
PAGE_SIZE_MAX = 100
LIST_FILTERS = ("edited", "noindex", "canonical")

# The Worker keeps its copy for up to 5 minutes and a save clears it at once (config/edge_cache.py);
# browsers ask again every time, and the ETag makes an unchanged list a cheap 304.
PUBLIC_PAGE_SEO_CACHE_CONTROL = "public, no-cache, s-maxage=300"


class SeoCurrentUserView(APIView):
    """Session probe for the SEO console shell (``/console/seo``)."""

    permission_classes = [IsAuthenticated, IsSeoEditor]

    def get(self, request: Request) -> Response:
        return Response(UserResponseSerializer(request.user).data, status=status.HTTP_200_OK)


def _error(exc: services.SeoValidationError) -> Response:
    code = status.HTTP_404_NOT_FOUND if exc.code == "not_found" else status.HTTP_400_BAD_REQUEST
    return Response({"detail": str(exc), "code": exc.code, "errors": exc.errors}, status=code)


def _who(row) -> str:
    user = getattr(row, "updated_by", None)
    if user is None:
        return ""
    return (user.full_name or user.email or "").strip()


def _override_json(row: SeoOverride | None) -> dict | None:
    if row is None:
        return None
    return {
        **row.values(),
        "updated_at": row.updated_at.isoformat(),
        "updated_by_name": _who(row),
    }


def _page_json(page: Page, row: SeoOverride | None) -> dict:
    return {
        "page": {"path": page.path, "name": page.name, "group": page.group},
        "key_page": page.path in KEY_PAGES,
        "site_origin": services.site_origin(),
        "override": _override_json(row),
    }


def _positive_int(raw: str | None, default: int, maximum: int) -> int:
    try:
        value = int(raw or default)
    except (TypeError, ValueError):
        return default
    return min(max(value, 1), maximum)


class SeoPageListView(APIView):
    """Every public page, with whether the SEO team changed it. Search, group and filter."""

    permission_classes = [IsAuthenticated, IsSeoEditor]

    def get(self, request: Request) -> Response:
        search = (request.query_params.get("search") or "").strip().casefold()[:200]
        group = request.query_params.get("group") or ""
        chosen = request.query_params.get("filter") or ""
        page_number = _positive_int(request.query_params.get("page"), 1, 100_000)
        page_size = _positive_int(request.query_params.get("page_size"), PAGE_SIZE_DEFAULT, PAGE_SIZE_MAX)

        rows = {row.path: row for row in SeoOverride.objects.select_related("updated_by")}
        pages = all_pages()
        if group in GROUPS:
            pages = [page for page in pages if page.group == group]
        if search:
            pages = [page for page in pages if search in page.name.casefold() or search in page.path.casefold()]
        if chosen == "edited":
            pages = [page for page in pages if page.path in rows]
        elif chosen == "noindex":
            pages = [page for page in pages if page.path in rows and rows[page.path].noindex]
        elif chosen == "canonical":
            pages = [page for page in pages if page.path in rows and rows[page.path].canonical_path]

        start = (page_number - 1) * page_size
        results = []
        for page in pages[start : start + page_size]:
            row = rows.get(page.path)
            results.append(
                {
                    "path": page.path,
                    "name": page.name,
                    "group": page.group,
                    "edited": row is not None,
                    "noindex": bool(row and row.noindex),
                    "canonical_path": row.canonical_path if row else "",
                    "updated_at": row.updated_at.isoformat() if row else None,
                    "updated_by_name": _who(row) if row else "",
                }
            )
        return Response(
            {
                "count": len(pages),
                "results": results,
                "groups": list(GROUPS),
                "noindex_count": sum(1 for row in rows.values() if row.noindex),
            }
        )


class SeoPageDetailView(APIView):
    """One page's saved tags (GET ?path=) and saving them (PUT)."""

    permission_classes = [IsAuthenticated, IsSeoEditor]

    def get(self, request: Request) -> Response:
        try:
            page = services.resolve_page(request.query_params.get("path"))
        except services.SeoValidationError as exc:
            return _error(exc)
        row = SeoOverride.objects.select_related("updated_by").filter(path=page.path).first()
        return Response(_page_json(page, row))

    def put(self, request: Request) -> Response:
        data = request.data if isinstance(request.data, dict) else {}
        try:
            page, row, changed = services.save_page(request.user, data)
        except services.SeoValidationError as exc:
            return _error(exc)
        return Response({**_page_json(page, row), "changed": changed})


class SeoPageHistoryView(APIView):
    """Every save of one page, newest first, for restoring."""

    permission_classes = [IsAuthenticated, IsSeoEditor]

    def get(self, request: Request) -> Response:
        try:
            path = services.normalize_path(request.query_params.get("path"))
        except services.SeoValidationError as exc:
            return _error(exc)
        return Response(
            {
                "results": [
                    {
                        "id": str(version.id),
                        "action": version.action,
                        "values": {field: version.values.get(field) for field in OVERRIDE_FIELDS},
                        "saved_by_name": version.saved_by_name,
                        "created_at": version.created_at.isoformat(),
                    }
                    for version in services.history(path)
                ]
            }
        )


class SeoPageRestoreView(APIView):
    """Put an earlier version back. It becomes a new version, so the restore can be undone too."""

    permission_classes = [IsAuthenticated, IsSeoEditor]

    def post(self, request: Request) -> Response:
        data = request.data if isinstance(request.data, dict) else {}
        try:
            page, row, changed = services.restore_version(
                request.user, data.get("version_id"), data.get("confirm_noindex")
            )
        except services.SeoValidationError as exc:
            return _error(exc)
        return Response({**_page_json(page, row), "changed": changed})


class PublicPageSeoView(PublicCatalogCacheMixin, APIView):
    """Every page's saved tags, keyed by address. Read by the Worker and the app."""

    permission_classes = [AllowAny]
    authentication_classes: list = []
    public_cache_control = PUBLIC_PAGE_SEO_CACHE_CONTROL

    def get(self, request: Request) -> Response:
        return Response({"pages": services.public_map()})

