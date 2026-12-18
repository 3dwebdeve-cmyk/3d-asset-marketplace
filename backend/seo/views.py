"""SEO console API (``/api/v1/seo/``) and the public page-tag list (``/api/v1/page-seo/``).

Every console view needs ``IsSeoEditor`` (SEO Editors and Administrators). The console prefix
sits behind the SEO office-IP lock (``SEO_CONSOLE_ALLOWED_IPS``, ``config.admin_lock``); the
public list is outside it, because the Worker and every visitor's browser read it.
"""

from __future__ import annotations

import uuid

from django.db.models import Q
from rest_framework import status
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsSeoEditor
from accounts.serializers import UserResponseSerializer
from config.http_cache import PublicCatalogCacheMixin
from seo import blog, images, redirects, services
from seo.models import (
    IMAGE_TEXT_FIELDS,
    OVERRIDE_FIELDS,
    REDIRECT_FIELDS,
    BlogPost,
    BlogPostVersion,
    ImageTextVersion,
    Redirect,
    RedirectVersion,
    SeoImage,
    SeoOverride,
)
from seo.pages import GROUPS, KEY_PAGES, Page, all_pages, find_page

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
        redirected = redirects.active_sources()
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
                    "redirected": page.path in redirected,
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
        return Response({"pages": services.public_map(), "redirects": redirects.public_map()})


class RedirectHitView(APIView):
    """The Worker reports that a visitor followed a rule, so the console can show "last used".

    Only requests the Worker signed (``X-Edge-Secret``, config/edge.py) are counted; anything else
    is ignored with the same answer, so the endpoint tells a caller nothing.
    """

    permission_classes = [AllowAny]
    authentication_classes: list = []
    # Signed by the Worker and written at most every few minutes per rule: no visitor limit.
    throttle_classes: list = []

    def post(self, request: Request) -> Response:
        if getattr(request._request, "edge_verified", False):
            data = request.data if isinstance(request.data, dict) else {}
            redirects.record_hit(data.get("from_path"))
        return Response(status=status.HTTP_204_NO_CONTENT)



def _rule_json(rule: Redirect) -> dict:
    who = rule.updated_by or rule.created_by
    return {
        "id": str(rule.id),
        "from_path": rule.from_path,
        "to_path": rule.to_path,
        "is_active": rule.is_active,
        "created_at": rule.created_at.isoformat(),
        "created_by_name": (rule.created_by.full_name or rule.created_by.email).strip() if rule.created_by else "",
        "updated_at": rule.updated_at.isoformat(),
        "updated_by_name": (who.full_name or who.email).strip() if who else "",
        "last_used_at": rule.last_used_at.isoformat() if rule.last_used_at else None,
        "live_page": find_page(rule.from_path) is not None,
    }


def _version_json(version: RedirectVersion) -> dict:
    return {
        "id": str(version.id),
        "redirect_id": str(version.redirect_id),
        "action": version.action,
        "values": {field: version.values.get(field) for field in REDIRECT_FIELDS},
        "saved_by_name": version.saved_by_name,
        "created_at": version.created_at.isoformat(),
    }


class SeoRedirectListView(APIView):
    """Every rule (search, on/off filter, pages of 25) and adding one."""

    permission_classes = [IsAuthenticated, IsSeoEditor]

    def get(self, request: Request) -> Response:
        search = (request.query_params.get("search") or "").strip()[:200]
        state = request.query_params.get("filter") or ""
        page_number = _positive_int(request.query_params.get("page"), 1, 100_000)
        page_size = _positive_int(request.query_params.get("page_size"), PAGE_SIZE_DEFAULT, PAGE_SIZE_MAX)
        rules = Redirect.objects.select_related("created_by", "updated_by").order_by("from_path")
        if search:
            rules = rules.filter(Q(from_path__icontains=search) | Q(to_path__icontains=search))
        if state == "active":
            rules = rules.filter(is_active=True)
        elif state == "inactive":
            rules = rules.filter(is_active=False)
        elif state == "unused":
            rules = rules.filter(last_used_at__isnull=True)
        start = (page_number - 1) * page_size
        return Response(
            {
                "count": rules.count(),
                "results": [_rule_json(rule) for rule in rules[start : start + page_size]],
                "active_count": Redirect.objects.filter(is_active=True).count(),
            }
        )

    def post(self, request: Request) -> Response:
        data = request.data if isinstance(request.data, dict) else {}
        try:
            rule, _changed = redirects.save(request.user, data)
        except services.SeoValidationError as exc:
            return _error(exc)
        return Response(_rule_json(rule), status=status.HTTP_201_CREATED)


class SeoRedirectDetailView(APIView):
    """One rule: read, change (including switching it on or off) and delete."""

    permission_classes = [IsAuthenticated, IsSeoEditor]

    def _rule(self, pk) -> Redirect | None:
        return Redirect.objects.select_related("created_by", "updated_by").filter(pk=pk).first()

    def get(self, request: Request, pk) -> Response:
        rule = self._rule(pk)
        if rule is None:
            return Response({"detail": "This rule no longer exists."}, status=status.HTTP_404_NOT_FOUND)
        return Response(_rule_json(rule))

    def put(self, request: Request, pk) -> Response:
        data = request.data if isinstance(request.data, dict) else {}
        try:
            rule, changed = redirects.save(request.user, data, pk)
        except services.SeoValidationError as exc:
            return _error(exc)
        return Response({**_rule_json(self._rule(rule.pk)), "changed": changed})

    def delete(self, request: Request, pk) -> Response:
        try:
            redirects.delete(request.user, pk)
        except services.SeoValidationError as exc:
            return _error(exc)
        return Response(status=status.HTTP_204_NO_CONTENT)


class SeoRedirectHistoryView(APIView):
    """Every change to the rules, newest first (or one rule's, with ?redirect_id=)."""

    permission_classes = [IsAuthenticated, IsSeoEditor]

    def get(self, request: Request) -> Response:
        rule_id = request.query_params.get("redirect_id") or None
        if rule_id:
            try:
                rule_id = uuid.UUID(rule_id)
            except ValueError:
                return Response({"count": 0, "results": []})
        page_number = _positive_int(request.query_params.get("page"), 1, 100_000)
        count, versions = redirects.history(rule_id, page_number)
        return Response({"count": count, "results": [_version_json(version) for version in versions]})


class SeoRedirectRestoreView(APIView):
    """Put a rule back as it was in one history entry; a deleted rule comes back."""

    permission_classes = [IsAuthenticated, IsSeoEditor]

    def post(self, request: Request) -> Response:
        data = request.data if isinstance(request.data, dict) else {}
        try:
            rule, changed = redirects.restore(request.user, data.get("version_id"), data.get("confirm_live_page"))
        except services.SeoValidationError as exc:
            return _error(exc)
        rule = Redirect.objects.select_related("created_by", "updated_by").get(pk=rule.pk)
        return Response({**_rule_json(rule), "changed": changed})


# --- Images (phase 4) ----------------------------------------------------------------------------


def _name(user) -> str:
    return (user.full_name or user.email).strip() if user else ""


def _library_json(image: SeoImage) -> dict:
    return {
        "id": str(image.id),
        "file_url": image.file_url,
        "original_name": image.original_name,
        "width": image.width,
        "height": image.height,
        "size_bytes": image.size_bytes,
        **image.values(),
        "uploaded_by_name": _name(image.uploaded_by),
        "updated_by_name": _name(image.updated_by),
        "created_at": image.created_at.isoformat(),
        "updated_at": image.updated_at.isoformat(),
    }


def _text_version_json(version: ImageTextVersion) -> dict:
    return {
        "id": str(version.id),
        "kind": version.kind,
        "object_id": str(version.object_id),
        "label": version.label,
        "values": version.values,
        "action": version.action,
        "saved_by_name": version.saved_by_name,
        "created_at": version.created_at.isoformat(),
    }


def _gallery_json(gallery: images.Gallery) -> dict:
    return {
        "kind": gallery.kind,
        "slug": gallery.item.slug,
        "name": gallery.item.name,
        "path": gallery.path,
        "pictures": [
            {
                "id": str(picture.id),
                "image_url": picture.image_url,
                "is_primary": picture.is_primary,
                "alt_text": picture.alt_text,
                "default_alt": images.default_alt(gallery.item.name, index),
            }
            for index, picture in enumerate(gallery.pictures)
        ],
    }


class SeoImageLibraryView(APIView):
    """The image library: search and pages of 24, and uploading a picture with its text."""

    permission_classes = [IsAuthenticated, IsSeoEditor]
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get(self, request: Request) -> Response:
        search = (request.query_params.get("search") or "").strip()[:200]
        page_number = _positive_int(request.query_params.get("page"), 1, 100_000)
        page_size = _positive_int(request.query_params.get("page_size"), 24, PAGE_SIZE_MAX)
        count, rows = images.library_list(search, page_number, page_size)
        return Response({"count": count, "results": [_library_json(image) for image in rows]})

    def post(self, request: Request) -> Response:
        data = {field: request.data.get(field) for field in IMAGE_TEXT_FIELDS if field in request.data}
        try:
            image = images.upload(request.user, request.FILES.get("image"), data)
        except services.SeoValidationError as exc:
            return _error(exc)
        return Response(_library_json(image), status=status.HTTP_201_CREATED)


class SeoImageDetailView(APIView):
    """One library picture: its text, saving it, the pages using it, and deleting it."""

    permission_classes = [IsAuthenticated, IsSeoEditor]

    def get(self, request: Request, pk) -> Response:
        image = SeoImage.objects.select_related("uploaded_by", "updated_by").filter(pk=pk).first()
        if image is None:
            return Response({"detail": "This picture is no longer in the library."}, status=status.HTTP_404_NOT_FOUND)
        return Response({**_library_json(image), "used_by": images.pages_using(image)})

    def put(self, request: Request, pk) -> Response:
        data = request.data if isinstance(request.data, dict) else {}
        try:
            image, changed = images.update_library(request.user, pk, data)
        except services.SeoValidationError as exc:
            return _error(exc)
        return Response({**_library_json(image), "changed": changed})

    def delete(self, request: Request, pk) -> Response:
        try:
            images.delete_library(request.user, pk)
        except services.SeoValidationError as exc:
            return _error(exc)
        return Response(status=status.HTTP_204_NO_CONTENT)


class SeoGalleryListView(APIView):
    """Models or plugins with pictures, with how many still use the built-in alt text."""

    permission_classes = [IsAuthenticated, IsSeoEditor]

    def get(self, request: Request) -> Response:
        kind = request.query_params.get("kind") or "model"
        search = (request.query_params.get("search") or "").strip()[:200]
        missing = request.query_params.get("filter") == "missing"
        page_number = _positive_int(request.query_params.get("page"), 1, 100_000)
        page_size = _positive_int(request.query_params.get("page_size"), PAGE_SIZE_DEFAULT, PAGE_SIZE_MAX)
        try:
            count, items = images.gallery_list(kind, search, missing, page_number, page_size)
        except services.SeoValidationError as exc:
            return _error(exc)
        return Response(
            {
                "count": count,
                "results": [
                    {
                        "slug": item.slug,
                        "name": item.name,
                        "path": images._path(kind, item.slug),
                        "picture_count": item.picture_count,
                        "missing_count": item.missing_count,
                    }
                    for item in items
                ],
            }
        )


class SeoGalleryView(APIView):
    """One model's or plugin's pictures (``?kind=&slug=``) and saving their alt text."""

    permission_classes = [IsAuthenticated, IsSeoEditor]

    def get(self, request: Request) -> Response:
        try:
            gallery = images.get_gallery(request.query_params.get("kind") or "model", request.query_params.get("slug"))
        except services.SeoValidationError as exc:
            return _error(exc)
        return Response(_gallery_json(gallery))

    def put(self, request: Request) -> Response:
        data = request.data if isinstance(request.data, dict) else {}
        try:
            gallery, changed = images.save_gallery(request.user, data.get("kind") or "model", data.get("slug"), data.get("pictures"))
        except services.SeoValidationError as exc:
            return _error(exc)
        return Response({**_gallery_json(gallery), "changed": changed})


class SeoImageHistoryView(APIView):
    """Text saves for one library picture (``?image_id=``) or one gallery (``?path=``)."""

    permission_classes = [IsAuthenticated, IsSeoEditor]

    def get(self, request: Request) -> Response:
        image_id = request.query_params.get("image_id") or None
        if image_id:
            try:
                image_id = uuid.UUID(image_id)
            except ValueError:
                return Response({"count": 0, "results": []})
        path = (request.query_params.get("path") or "").strip()[:500]
        page_number = _positive_int(request.query_params.get("page"), 1, 100_000)
        count, versions = images.history(image_id=image_id, path=path, page=page_number)
        return Response({"count": count, "results": [_text_version_json(version) for version in versions]})


class SeoImageRestoreView(APIView):
    """Put a picture's text back as it was in one history entry."""

    permission_classes = [IsAuthenticated, IsSeoEditor]

    def post(self, request: Request) -> Response:
        data = request.data if isinstance(request.data, dict) else {}
        try:
            version = images.restore(request.user, data.get("version_id"))
        except services.SeoValidationError as exc:
            return _error(exc)
        return Response({"restored": str(version.id)})


# --- Blog (phase 5) ------------------------------------------------------------------------------

BLOG_STATES = ("draft", "scheduled", "live")


def _post_row(post: BlogPost) -> dict:
    return {
        "id": str(post.id),
        "title": post.title,
        "slug": post.slug,
        "path": blog.post_path(post.slug),
        "state": blog.state(post),
        "publish_at": blog._iso(post.publish_at),
        "updated_at": post.updated_at.isoformat(),
        "updated_by_name": _who(post),
        "author_name": post.author.name if post.author else "",
        "primary_category": post.primary_category.name if post.primary_category else "",
    }


def _post_json(post: BlogPost) -> dict:
    return {
        **_post_row(post),
        "values": blog.snapshot(post),
        "created_at": post.created_at.isoformat(),
        "site_origin": services.site_origin(),
    }


def _save_answer(result: blog.SaveResult, status_code: int = status.HTTP_200_OK) -> Response:
    post = BlogPost.objects.select_related("author", "primary_category", "updated_by").get(pk=result.post.pk)
    return Response(
        {**_post_json(post), "changed": result.changed, "redirected_from": result.redirected_from},
        status=status_code,
    )


class SeoBlogPostListView(APIView):
    """GET: every post (``?state=draft|scheduled|live``, ``?q=`` in the title). POST: a new post."""

    permission_classes = [IsAuthenticated, IsSeoEditor]

    def get(self, request: Request) -> Response:
        posts = BlogPost.objects.select_related("author", "primary_category", "updated_by").order_by("-updated_at")
        query = (request.query_params.get("q") or "").strip()[:100]
        if query:
            posts = posts.filter(Q(title__icontains=query) | Q(slug__icontains=query))
        rows = [_post_row(post) for post in posts[:500]]
        counts = {name: 0 for name in BLOG_STATES}
        for row in rows:
            counts[row["state"]] += 1
        wanted = request.query_params.get("state")
        if wanted in BLOG_STATES:
            rows = [row for row in rows if row["state"] == wanted]
        return Response({"results": rows, "counts": counts})

    def post(self, request: Request) -> Response:
        try:
            result = blog.save_post(request.user, dict(request.data))
        except services.SeoValidationError as exc:
            return _error(exc)
        return _save_answer(result, status.HTTP_201_CREATED)


class SeoBlogPostDetailView(APIView):
    permission_classes = [IsAuthenticated, IsSeoEditor]

    def get(self, request: Request, pk) -> Response:
        post = BlogPost.objects.select_related("author", "primary_category", "updated_by").filter(pk=pk).first()
        if post is None:
            return Response({"detail": "This post no longer exists.", "code": "not_found"}, status=status.HTTP_404_NOT_FOUND)
        return Response(_post_json(post))

    def put(self, request: Request, pk) -> Response:
        try:
            result = blog.save_post(request.user, dict(request.data), pk)
        except services.SeoValidationError as exc:
            return _error(exc)
        return _save_answer(result)

    def delete(self, request: Request, pk) -> Response:
        try:
            path = blog.delete_post(request.user, pk, request.query_params.get("redirect_to"))
        except services.SeoValidationError as exc:
            return _error(exc)
        return Response({"deleted": path})


def _post_version_json(version: BlogPostVersion) -> dict:
    return {
        "id": str(version.id),
        "post_id": str(version.post_id),
        "title": version.title,
        "values": version.values,
        "action": version.action,
        "saved_by_name": version.saved_by_name,
        "created_at": version.created_at.isoformat(),
    }


class SeoBlogPostHistoryView(APIView):
    permission_classes = [IsAuthenticated, IsSeoEditor]

    def get(self, request: Request, pk) -> Response:
        return Response({"results": [_post_version_json(version) for version in blog.post_history(pk)]})


class SeoBlogDeletedPostsView(APIView):
    """The last version of each deleted post, so one can be brought back."""

    permission_classes = [IsAuthenticated, IsSeoEditor]

    def get(self, request: Request) -> Response:
        return Response({"results": [_post_version_json(version) for version in blog.deleted_posts()]})


class SeoBlogPostRestoreView(APIView):
    permission_classes = [IsAuthenticated, IsSeoEditor]

    def post(self, request: Request) -> Response:
        try:
            result = blog.restore_post(request.user, request.data.get("version_id"))
        except services.SeoValidationError as exc:
            return _error(exc)
        return _save_answer(result)


class SeoBlogPostPreviewView(APIView):
    """A post exactly as readers will see it, live or not: the console's private preview."""

    permission_classes = [IsAuthenticated, IsSeoEditor]

    def get(self, request: Request, pk) -> Response:
        data = blog.preview(pk)
        if data is None:
            return Response({"detail": "This post no longer exists.", "code": "not_found"}, status=status.HTTP_404_NOT_FOUND)
        return Response({**data, "index": blog.public_index()})


def _category_json(category) -> dict:
    return {
        "id": str(category.id),
        "slug": category.slug,
        "path": blog.category_path(category.slug),
        "name": category.name,
        "description": category.description,
        "seo_title": category.seo_title,
        "meta_description": category.meta_description,
        "post_count": getattr(category, "post_count", 0),
        "live_count": getattr(category, "live_count", 0),
    }


def _category_answer(category_id, extra: dict | None = None, status_code: int = status.HTTP_200_OK) -> Response:
    category = blog.categories_with_counts().get(pk=category_id)
    return Response({**_category_json(category), **(extra or {})}, status=status_code)


class SeoBlogCategoryListView(APIView):
    permission_classes = [IsAuthenticated, IsSeoEditor]

    def get(self, request: Request) -> Response:
        return Response({"results": [_category_json(item) for item in blog.categories_with_counts()]})

    def post(self, request: Request) -> Response:
        try:
            category, _changed, _moved = blog.save_category(request.user, dict(request.data))
        except services.SeoValidationError as exc:
            return _error(exc)
        return _category_answer(category.pk, status_code=status.HTTP_201_CREATED)


class SeoBlogCategoryDetailView(APIView):
    permission_classes = [IsAuthenticated, IsSeoEditor]

    def put(self, request: Request, pk) -> Response:
        try:
            category, changed, moved = blog.save_category(request.user, dict(request.data), pk)
        except services.SeoValidationError as exc:
            return _error(exc)
        return _category_answer(category.pk, {"changed": changed, "redirected_from": moved})

    def delete(self, request: Request, pk) -> Response:
        try:
            blog.delete_category(request.user, pk, request.query_params.get("redirect_to"))
        except services.SeoValidationError as exc:
            return _error(exc)
        return Response(status=status.HTTP_204_NO_CONTENT)


def _tag_json(tag) -> dict:
    return {
        "id": str(tag.id),
        "name": tag.name,
        "slug": tag.slug,
        "path": blog.tag_path(tag.slug),
        "post_count": getattr(tag, "post_count", 0),
        "live_count": getattr(tag, "live_count", 0),
    }


class SeoBlogTagListView(APIView):
    """Every tag with how many posts use it; the most used first."""

    permission_classes = [IsAuthenticated, IsSeoEditor]

    def get(self, request: Request) -> Response:
        tags = blog.tags_with_counts().order_by("-post_count", "name")
        return Response({"results": [_tag_json(tag) for tag in tags]})


class SeoBlogTagDetailView(APIView):
    permission_classes = [IsAuthenticated, IsSeoEditor]

    def put(self, request: Request, pk) -> Response:
        try:
            tag, moved = blog.rename_tag(request.user, pk, dict(request.data))
        except services.SeoValidationError as exc:
            return _error(exc)
        return Response({**_tag_json(blog.tags_with_counts().get(pk=tag.pk)), "redirected_from": moved})

    def delete(self, request: Request, pk) -> Response:
        try:
            blog.delete_tag(request.user, pk, request.query_params.get("redirect_to"))
        except services.SeoValidationError as exc:
            return _error(exc)
        return Response(status=status.HTTP_204_NO_CONTENT)


class SeoBlogTagMergeView(APIView):
    permission_classes = [IsAuthenticated, IsSeoEditor]

    def post(self, request: Request, pk) -> Response:
        try:
            tag = blog.merge_tags(request.user, pk, request.data.get("target_id"), dict(request.data))
        except services.SeoValidationError as exc:
            return _error(exc)
        return Response(_tag_json(blog.tags_with_counts().get(pk=tag.pk)))


def _author_json(author) -> dict:
    return {
        "id": str(author.id),
        "name": author.name,
        "photo_url": author.photo_url,
        "bio": author.bio,
        "is_team": author.is_team,
        "post_count": getattr(author, "post_count", 0),
    }


class SeoBlogAuthorListView(APIView):
    permission_classes = [IsAuthenticated, IsSeoEditor]

    def get(self, request: Request) -> Response:
        return Response({"results": [_author_json(item) for item in blog.authors_with_counts()]})

    def post(self, request: Request) -> Response:
        try:
            author, _changed = blog.save_author(request.user, dict(request.data))
        except services.SeoValidationError as exc:
            return _error(exc)
        return Response(_author_json(blog.authors_with_counts().get(pk=author.pk)), status=status.HTTP_201_CREATED)


class SeoBlogAuthorDetailView(APIView):
    permission_classes = [IsAuthenticated, IsSeoEditor]

    def put(self, request: Request, pk) -> Response:
        try:
            author, changed = blog.save_author(request.user, dict(request.data), pk)
        except services.SeoValidationError as exc:
            return _error(exc)
        return Response({**_author_json(blog.authors_with_counts().get(pk=author.pk)), "changed": changed})

    def delete(self, request: Request, pk) -> Response:
        try:
            blog.delete_author(request.user, pk)
        except services.SeoValidationError as exc:
            return _error(exc)
        return Response(status=status.HTTP_204_NO_CONTENT)


class PublicBlogIndexView(PublicCatalogCacheMixin, APIView):
    """Every live post (summaries), the categories and the tags in use. Read by the Worker (the
    blog's pages, sitemap and feed) and the app."""

    permission_classes = [AllowAny]
    authentication_classes: list = []
    public_cache_control = PUBLIC_PAGE_SEO_CACHE_CONTROL

    def get(self, request: Request) -> Response:
        return Response(blog.public_index())


class PublicBlogPostView(PublicCatalogCacheMixin, APIView):
    """One live post with its text and up to three related posts."""

    permission_classes = [AllowAny]
    authentication_classes: list = []
    public_cache_control = PUBLIC_PAGE_SEO_CACHE_CONTROL

    def get(self, request: Request, slug: str) -> Response:
        data = blog.public_post(slug)
        if data is None:
            return Response({"detail": "Not found."}, status=status.HTTP_404_NOT_FOUND)
        return Response(data)
