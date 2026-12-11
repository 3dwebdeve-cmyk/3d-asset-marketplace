import logging
from urllib.parse import quote
from uuid import UUID

from django.db.models import F
from django.http import FileResponse, HttpResponse, HttpResponseRedirect

from rest_framework import status
from rest_framework.exceptions import NotFound, ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.activity_service import ActivityLogService
from accounts.authentication import CatalogApiKeyAuthentication
from accounts.permissions import CatalogIngestIPAllowed, HasCatalogApiKey, IsAdministrator
from accounts.security_log import log_admin_action
from accounts.step_up import RequiresAdminStepUp
from accounts.throttles import (
    AdminProductWriteRateThrottle,
    AdminUploadRateThrottle,
    CatalogIngestRateThrottle,
    CatalogSearchRateThrottle,
    DownloadRateThrottle,
)
from config.api_helpers import domain_error_response, parse_uuid
from config.media import (
    PrivateFileNotFound,
    is_free_model_path,
    media_relative_path,
    resolve_private_download,
)
from config.storages import build_public_media_url
from config.http_cache import PublicCatalogCacheMixin
from plugins.ingest_adapter import add_other_rows, import_plugin_items, split_by_product_type
from products.catalog_import import CatalogImportService
from products.file_check import check_product_files, summarize
from products.import_reasons import describe_reason
from products.models import Product
from products.packages import PACKAGE_KINDS, PACKAGE_ORDER, sold_package_rows
from products.pagination import ProductPagination
from products.purge import purge_archived_product
from products.serializers import (
    CatalogImportEnvelopeSerializer,
    ProductAdminSerializer,
    ProductApproveSerializer,
    ProductBulkDeleteSerializer,
    ProductCreateSerializer,
    ProductDetailPublicSerializer,
    ProductFileAdminSerializer,
    ProductFileUploadSerializer,
    ProductImageSerializer,
    ProductImageUploadSerializer,
    ProductListPublicSerializer,
    ProductRejectSerializer,
    ProductUpdateSerializer,
)
from products.services import (
    UPLOAD_KIND_FREE,
    UPLOAD_KINDS,
    ProductCreateData,
    ProductError,
    ProductService,
    ProductUpdateData,
)
from search.services import normalize_query

logger = logging.getLogger(__name__)


def _product_error_response(exc: ProductError) -> Response:
    return domain_error_response(exc, default_code="product_error")


def _parse_status_filter(value: str | None) -> str | None:
    if value is None:
        return None
    normalized = value.strip().lower()
    allowed = {choice.value for choice in Product.Status}
    if normalized not in allowed:
        raise ValidationError({"status": ["Invalid status filter."]})
    return normalized


def _parse_kind_filter(value: str | None) -> str | None:
    """Admin ``?kind=free|paid`` (upload kind). Blank means no filter; anything else is 400."""
    if value is None or value.strip() == "":
        return None
    normalized = value.strip().lower()
    if normalized not in UPLOAD_KINDS:
        raise ValidationError({"kind": ["Kind must be 'free' or 'paid'."]})
    return normalized


def _parse_bool_filter(value: str | None) -> bool | None:
    """Parse optional boolean query params. Invalid values are ignored."""
    if value is None or value.strip() == "":
        return None
    normalized = value.strip().lower()
    if normalized in {"1", "true", "yes"}:
        return True
    if normalized in {"0", "false", "no"}:
        return False
    # Ignore invalid values rather than 400 — keeps browse URLs resilient.
    return None


class ProductListView(PublicCatalogCacheMixin, APIView):
    permission_classes = [AllowAny]
    pagination_class = ProductPagination

    def get_throttles(self) -> list:
        throttles = super().get_throttles()
        if normalize_query(self.request.query_params.get("search")):
            throttles.append(CatalogSearchRateThrottle())
        return throttles

    def get(self, request: Request) -> Response:
        category_id = parse_uuid(
            request.query_params.get("category_id"),
            "category_id",
        )
        search = request.query_params.get("search") or None
        ordering = request.query_params.get("ordering") or None
        pbr_ready = _parse_bool_filter(request.query_params.get("pbr_ready"))
        game_ready = _parse_bool_filter(request.query_params.get("game_ready"))

        paginator = self.pagination_class()
        queryset = ProductService.list_public(
            category_id=category_id,
            search=search,
            ordering=ordering,
            pbr_ready=pbr_ready,
            game_ready=game_ready,
        )
        page = paginator.paginate_queryset(queryset, request, view=self)
        serializer = ProductListPublicSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)


class ProductDetailView(PublicCatalogCacheMixin, APIView):
    permission_classes = [AllowAny]

    def get(self, request: Request, slug: str) -> Response:
        try:
            product = ProductService.get_public_by_slug(slug)
        except ProductError as exc:
            # An old address of a product that is still on sale: send the caller to the new one.
            # The Worker turns this into a 301 for the page itself (frontend/worker/index.ts).
            moved = ProductService.moved_slug(slug)
            if moved is None:
                raise NotFound(exc.message) from exc
            response = Response(
                {"detail": "This product has a new address.", "slug": moved},
                status=status.HTTP_301_MOVED_PERMANENTLY,
            )
            response["Location"] = f"/api/v1/products/{quote(moved, safe='-_')}/"
            return response

        serializer = ProductDetailPublicSerializer(product)
        return Response(serializer.data, status=status.HTTP_200_OK)


class ProductFreeDownloadView(APIView):
    """GET /api/v1/products/<slug>/free-download/?package=<kind> — a free model's zip, no
    account needed.

    ``package`` picks the package; without it, the first kind in PACKAGE_ORDER the model has.
    An unknown or missing kind is 404. Redirects to the public free-models/ object.

    Served: a model uploaded as free (its zips under free-models/), only a package whose own
    price is 0; and a paid model an administrator made free (products.free_switch), whose sold
    package gets a short-lived signed link to the private bucket (streamed locally without R2).
    A price of 0 alone never makes a model free: a paid model shows 0 while it waits for its
    prices. Any other zip in the private bucket is never handed out here.
    """

    permission_classes = [AllowAny]
    throttle_classes = [DownloadRateThrottle]

    def get(self, request: Request, slug: str) -> HttpResponse:
        try:
            product = ProductService.get_public_by_slug(slug)
        except ProductError as exc:
            raise NotFound(exc.message) from exc
        if product.is_made_free() and ProductService.upload_kind(product) != UPLOAD_KIND_FREE:
            return self._made_free(product, request.query_params.get("package"))
        if not product.is_free or ProductService.upload_kind(product) != UPLOAD_KIND_FREE:
            raise NotFound("This model is not a free download.")
        packages = {
            row.package_kind: row
            for row in product.files.all()
            if not row.is_preview
            and row.package_kind in PACKAGE_KINDS
            and row.price == 0
            and is_free_model_path(row.storage_path)
        }
        wanted = request.query_params.get("package")
        if wanted is None:
            wanted = next((kind for kind in PACKAGE_ORDER if kind in packages), None)
        package = packages.get(wanted) if wanted else None
        if package is None:
            raise NotFound("This model has no such package.")
        return HttpResponseRedirect(
            build_public_media_url(media_relative_path(package.storage_path))
        )

    @staticmethod
    def _made_free(product: Product, wanted: str | None) -> HttpResponse:
        """A made-free model's sold zip: a signed private link (or the local file)."""
        packages = {
            row.package_kind: row
            for row in sold_package_rows(product.files.all())
            if row.price is not None
        }
        if wanted is None:
            wanted = next((kind for kind in PACKAGE_ORDER if kind in packages), None)
        package = packages.get(wanted) if wanted else None
        if package is None:
            raise NotFound("This model has no such package.")
        try:
            result = resolve_private_download(package.storage_path, file_name=package.file_name)
        except PrivateFileNotFound as exc:
            raise NotFound("File not found.") from exc
        # total_downloads counts links issued, as for a purchase.
        Product.objects.filter(pk=product.pk).update(total_downloads=F("total_downloads") + 1)
        logger.info("made_free_download product_id=%s package=%s", product.pk, package.package_kind)
        if isinstance(result, FileResponse):
            return result
        response = HttpResponseRedirect(result["download_url"])
        # A signed link must not be cached or reused past its few minutes.
        response["Cache-Control"] = "no-store"
        return response


class AdminProductCountsView(APIView):
    """GET: the products page's summary cards, category folder counts and QA tab counts.

    ``?archived=1`` counts the folders for the Archived page. One request instead of one per
    number, so browsing the console stays inside the admin read limit.
    """

    permission_classes = [IsAuthenticated, IsAdministrator]
    # GET counts on the read limit (admin_product_read), like the list it summarises.
    throttle_classes = [AdminProductWriteRateThrottle]

    def get(self, request: Request) -> Response:
        archived = _parse_bool_filter(request.query_params.get("archived")) is True
        return Response(ProductService.admin_counts(archived=archived))


class AdminProductListCreateView(APIView):
    permission_classes = [IsAuthenticated, IsAdministrator]
    pagination_class = ProductPagination
    throttle_classes = [AdminProductWriteRateThrottle]
    parser_classes = [JSONParser]

    def get(self, request: Request) -> Response:
        status_filter = _parse_status_filter(request.query_params.get("status"))
        category_id = parse_uuid(
            request.query_params.get("category_id"),
            "category_id",
        )
        search = request.query_params.get("search") or None
        sku = request.query_params.get("sku") or None
        import_batch_id = request.query_params.get("import_batch_id") or None
        ordering = request.query_params.get("ordering") or None
        kind = _parse_kind_filter(request.query_params.get("kind"))

        queryset = ProductService.list_admin(
            status=status_filter,
            category_id=category_id,
            search=search,
            sku=sku,
            import_batch_id=import_batch_id,
            ordering=ordering,
            kind=kind,
        )
        paginator = self.pagination_class()
        page = paginator.paginate_queryset(queryset, request, view=self)
        serializer = ProductAdminSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)

    def post(self, request: Request) -> Response:
        serializer = ProductCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        try:
            product = ProductService.create_product(
                ProductCreateData(
                    category_id=data["category_id"],
                    name=data["name"],
                    description=data.get("description", ""),
                    short_description=data.get("short_description", ""),
                    currency=data.get("currency", "USD"),
                    thumbnail=data.get("thumbnail", ""),
                    preview_model=data.get("preview_model", ""),
                    preview_video=data.get("preview_video", ""),
                    polygon_count=data.get("polygon_count"),
                    vertex_count=data.get("vertex_count"),
                    software_used=data.get("software_used", ""),
                    pbr_ready=data.get("pbr_ready", False),
                    game_ready=data.get("game_ready", False),
                    license_type=data.get("license_type", Product.LicenseType.STANDARD),
                    status=data.get("status", Product.Status.DRAFT),
                    sku=data.get("sku"),
                    import_batch_id=data.get("import_batch_id", ""),
                    import_source=data.get("import_source", ""),
                    glb_checksum=data.get("glb_checksum", ""),
                    has_thumbnail=data.get("has_thumbnail", False),
                    has_preview=data.get("has_preview", False),
                    has_package=data.get("has_package", False),
                )
            )
        except ProductError as exc:
            return _product_error_response(exc)

        log_admin_action(
            action="product_create",
            actor_id=str(request.user.pk),
            target_id=str(product.pk),
        )
        return Response(
            ProductAdminSerializer(product).data,
            status=status.HTTP_201_CREATED,
        )


class AdminProductDetailView(APIView):
    permission_classes = [IsAuthenticated, IsAdministrator]
    throttle_classes = [AdminProductWriteRateThrottle]
    parser_classes = [JSONParser]

    def get(self, request: Request, product_id: UUID) -> Response:
        try:
            product = ProductService.get_by_id(product_id)
        except ProductError as exc:
            raise NotFound(exc.message) from exc

        return Response(
            ProductAdminSerializer(product).data,
            status=status.HTTP_200_OK,
        )

    def patch(self, request: Request, product_id: UUID) -> Response:
        try:
            product = ProductService.get_by_id(product_id)
        except ProductError as exc:
            raise NotFound(exc.message) from exc

        serializer = ProductUpdateSerializer(data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        try:
            updated = ProductService.update_product(
                product,
                ProductUpdateData(
                    category_id=data.get("category_id"),
                    name=data.get("name"),
                    slug=data.get("slug"),
                    description=data.get("description"),
                    short_description=data.get("short_description"),
                    currency=data.get("currency"),
                    thumbnail=data.get("thumbnail"),
                    preview_model=data.get("preview_model"),
                    preview_video=data.get("preview_video"),
                    polygon_count=data.get("polygon_count"),
                    clear_polygon_count=data.get("clear_polygon_count", False),
                    vertex_count=data.get("vertex_count"),
                    clear_vertex_count=data.get("clear_vertex_count", False),
                    software_used=data.get("software_used"),
                    pbr_ready=data.get("pbr_ready"),
                    game_ready=data.get("game_ready"),
                    model_type=data.get("model_type"),
                    texture_type=data.get("texture_type"),
                    license_type=data.get("license_type"),
                    status=data.get("status"),
                    sku=data.get("sku"),
                    clear_sku=data.get("clear_sku", False),
                    import_batch_id=data.get("import_batch_id"),
                    import_source=data.get("import_source"),
                    glb_checksum=data.get("glb_checksum"),
                    has_thumbnail=data.get("has_thumbnail"),
                    has_preview=data.get("has_preview"),
                    has_package=data.get("has_package"),
                ),
            )
        except ProductError as exc:
            return _product_error_response(exc)

        log_admin_action(
            action="product_update",
            actor_id=str(request.user.pk),
            target_id=str(updated.pk),
        )
        return Response(
            ProductAdminSerializer(updated).data,
            status=status.HTTP_200_OK,
        )

    def delete(self, request: Request, product_id: UUID) -> Response:
        try:
            product = ProductService.get_by_id(product_id)
        except ProductError as exc:
            raise NotFound(exc.message) from exc

        try:
            updated = ProductService.archive_product(product)
        except ProductError as exc:
            return _product_error_response(exc)

        log_admin_action(
            action="product_archive",
            actor_id=str(request.user.pk),
            target_id=str(updated.pk),
        )
        return Response(
            ProductAdminSerializer(updated).data,
            status=status.HTTP_200_OK,
        )


class AdminProductRestoreView(APIView):
    permission_classes = [IsAuthenticated, IsAdministrator]
    throttle_classes = [AdminProductWriteRateThrottle]
    parser_classes = [JSONParser]

    def post(self, request: Request, product_id: UUID) -> Response:
        try:
            product = ProductService.get_by_id(product_id)
        except ProductError as exc:
            raise NotFound(exc.message) from exc
        try:
            restored = ProductService.restore_product(product)
        except ProductError as exc:
            return _product_error_response(exc)
        log_admin_action(
            action="product_restore", actor_id=str(request.user.pk), target_id=str(restored.pk),
        )
        return Response(ProductAdminSerializer(restored).data, status=status.HTTP_200_OK)


class AdminProductPurgeView(APIView):
    """POST /api/v1/admin/products/<id>/purge/ — delete an archived model for good.

    Removes the model's records and every stored file. Refused (409) for a model that is
    not archived or is in any order, so buyers never lose a download. Cannot be undone, so it
    asks for a fresh authenticator code (accounts.step_up).
    """

    permission_classes = [IsAuthenticated, IsAdministrator, RequiresAdminStepUp]
    throttle_classes = [AdminProductWriteRateThrottle]
    parser_classes = [JSONParser]

    def post(self, request: Request, product_id: UUID) -> Response:
        try:
            ProductService.get_by_id(product_id)
            summary = purge_archived_product(product_id)
        except ProductError as exc:
            if exc.field is None:
                raise NotFound(exc.message) from exc
            return domain_error_response(
                exc, default_code="product_error", http_status=status.HTTP_409_CONFLICT
            )
        log_admin_action(
            action="product_purge",
            actor_id=str(request.user.pk),
            target_id=str(product_id),
            metadata=summary,
        )
        return Response({"deleted": str(product_id)}, status=status.HTTP_200_OK)


class AdminProductBulkDeleteView(APIView):
    """POST /api/admin/products/bulk-delete/ — delete selected products.

    All selected products are archived; product files and buyer downloads are retained.
    A selection can be large, so it asks for a fresh authenticator code (accounts.step_up).
    """

    permission_classes = [IsAuthenticated, IsAdministrator, RequiresAdminStepUp]
    throttle_classes = [AdminProductWriteRateThrottle]
    parser_classes = [JSONParser]

    def post(self, request: Request) -> Response:
        serializer = ProductBulkDeleteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        result: dict[str, list[str]] = {"deleted": [], "archived": [], "not_found": []}
        for product_id in dict.fromkeys(serializer.validated_data["product_ids"]):
            try:
                product = ProductService.get_by_id(product_id)
            except ProductError:
                result["not_found"].append(str(product_id))
                continue
            outcome = ProductService.delete_or_archive(product)
            result[outcome].append(str(product_id))
            log_admin_action(
                action=f"product_{'delete' if outcome == 'deleted' else 'archive'}",
                actor_id=str(request.user.pk),
                target_id=str(product_id),
                metadata={"name": product.name, "sku": product.sku or ""},
            )
        return Response(result, status=status.HTTP_200_OK)


class AdminProductImageUploadView(APIView):
    permission_classes = [IsAuthenticated, IsAdministrator]
    throttle_classes = [AdminProductWriteRateThrottle, AdminUploadRateThrottle]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request: Request, product_id: UUID) -> Response:
        try:
            product = ProductService.get_by_id(product_id)
        except ProductError as exc:
            raise NotFound(exc.message) from exc

        serializer = ProductImageUploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        try:
            image = ProductService.add_image(
                product,
                serializer.validated_data["image"],
                display_order=serializer.validated_data.get("display_order", 0),
                is_primary=serializer.validated_data.get("is_primary", False),
            )
        except ProductError as exc:
            return _product_error_response(exc)

        log_admin_action(
            action="product_image_upload",
            actor_id=str(request.user.pk),
            target_id=str(product.pk),
        )
        return Response(
            ProductImageSerializer(image).data,
            status=status.HTTP_201_CREATED,
        )


class AdminProductImageDetailView(APIView):
    permission_classes = [IsAuthenticated, IsAdministrator]
    throttle_classes = [AdminProductWriteRateThrottle]

    def delete(self, request: Request, product_id: UUID, image_id: UUID) -> Response:
        try:
            product = ProductService.get_by_id(product_id)
        except ProductError as exc:
            raise NotFound(exc.message) from exc

        try:
            ProductService.delete_image(product, image_id)
        except ProductError as exc:
            if exc.field is None and "not found" in exc.message.lower():
                raise NotFound(exc.message) from exc
            return _product_error_response(exc)

        log_admin_action(
            action="product_image_delete",
            actor_id=str(request.user.pk),
            target_id=str(product.pk),
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class AdminProductFileUploadView(APIView):
    permission_classes = [IsAuthenticated, IsAdministrator]
    throttle_classes = [AdminProductWriteRateThrottle, AdminUploadRateThrottle]
    parser_classes = [MultiPartParser, FormParser]

    def post(self, request: Request, product_id: UUID) -> Response:
        try:
            product = ProductService.get_by_id(product_id)
        except ProductError as exc:
            raise NotFound(exc.message) from exc

        serializer = ProductFileUploadSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        try:
            product_file = ProductService.add_file(
                product,
                serializer.validated_data["file"],
                version=serializer.validated_data.get("version", "1.0"),
                is_preview=serializer.validated_data.get("is_preview", False),
                package_kind=serializer.validated_data.get("package_kind", ""),
            )
        except ProductError as exc:
            return _product_error_response(exc)

        log_admin_action(
            action="product_file_upload",
            actor_id=str(request.user.pk),
            target_id=str(product.pk),
        )
        return Response(
            ProductFileAdminSerializer(product_file).data,
            status=status.HTTP_201_CREATED,
        )


class AdminProductFileDetailView(APIView):
    permission_classes = [IsAuthenticated, IsAdministrator]
    throttle_classes = [AdminProductWriteRateThrottle]

    def delete(self, request: Request, product_id: UUID, file_id: UUID) -> Response:
        try:
            product = ProductService.get_by_id(product_id)
        except ProductError as exc:
            raise NotFound(exc.message) from exc

        try:
            ProductService.delete_file(product, file_id)
        except ProductError as exc:
            if exc.field is None and "not found" in exc.message.lower():
                raise NotFound(exc.message) from exc
            return _product_error_response(exc)

        log_admin_action(
            action="product_file_delete",
            actor_id=str(request.user.pk),
            target_id=str(product.pk),
        )
        return Response(status=status.HTTP_204_NO_CONTENT)


class AdminCatalogImportView(APIView):
    """POST /api/admin/products/import/ — batch upsert pending_review by Model_ID/SKU.

    Writes many models at once, so it asks for a fresh authenticator code (accounts.step_up).
    """

    permission_classes = [IsAuthenticated, IsAdministrator, RequiresAdminStepUp]
    throttle_classes = [AdminProductWriteRateThrottle]
    parser_classes = [JSONParser]

    def post(self, request: Request) -> Response:
        serializer = CatalogImportEnvelopeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        batch = CatalogImportService.import_batch(
            import_batch_id=data["import_batch_id"],
            import_source=data.get("import_source") or "catalog-bridge",
            items=data["items"],
            actor_id=str(request.user.pk),
        )

        log_admin_action(
            action="catalog_import",
            actor_id=str(request.user.pk),
            target_id=data["import_batch_id"],
            metadata=batch.audit_metadata() or None,
        )
        return Response(batch.to_dict(), status=status.HTTP_200_OK)


class CatalogIngestImportView(APIView):
    """POST /api/v1/catalog-ingest/import/ — the uploader exe's import, by API key.

    Same import as the admin route, outside /api/v1/admin/ because an unattended exe
    cannot pass the admin MFA sign-in, IP lock or Cloudflare Access. Accepts only
    ``Authorization: Api-Key <key>``; an administrator JWT is not enough.
    """

    authentication_classes = [CatalogApiKeyAuthentication]
    permission_classes = [CatalogIngestIPAllowed, HasCatalogApiKey]
    throttle_classes = [CatalogIngestRateThrottle]
    parser_classes = [JSONParser]

    def post(self, request: Request) -> Response:
        serializer = CatalogImportEnvelopeSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        import_source = data.get("import_source") or "catalog-bridge"
        actor_id = str(request.user.pk)

        # The Plugin Uploader sends its plugins here too, marked product_type "plugin".
        models, plugin_items, unknown = split_by_product_type(
            data["items"], request.data["items"]
        )
        batch = CatalogImportService.import_batch(
            import_batch_id=data["import_batch_id"],
            import_source=import_source,
            items=models,
            actor_id=actor_id,
        )
        plugins = (
            import_plugin_items(
                plugin_items,
                import_batch_id=data["import_batch_id"],
                import_source=import_source,
                actor_id=actor_id,
            )
            if plugin_items
            else None
        )
        body = batch.to_dict()
        audit = batch.audit_metadata()
        add_other_rows(body, audit, plugins=plugins, plugin_items=plugin_items, unknown=unknown)

        key_prefix = request.auth.key_prefix
        logger.info(
            "catalog_ingest key_prefix=%s batch_id=%s items=%s plugins=%s created=%s "
            "updated=%s skipped=%s failed=%s preview_not_scanned=%s",
            key_prefix,
            data["import_batch_id"],
            len(data["items"]),
            len(plugin_items),
            body["created"],
            body["updated"],
            body["skipped"],
            body["failed"],
            "true" if batch.not_scanned_model_ids else "false",
        )
        log_admin_action(
            action="catalog_ingest_import",
            actor_id=actor_id,
            target_id=data["import_batch_id"],
            metadata={
                "key_prefix": key_prefix,
                **{key: body[key] for key in ("created", "updated", "skipped", "failed")},
                **audit,
            },
        )
        return Response(body, status=status.HTTP_200_OK)


# The QA queue shows only the uploader's latest import.
UPLOADER_IMPORTS_SHOWN = 1


class AdminUploaderImportsView(APIView):
    """GET /api/v1/admin/products/uploader-imports/: the uploader's latest import, with
    every model that did not reach QA, its name, and the reason in words with the next step.

    Read from the import's audit rows; the texts come from products.import_reasons.
    """

    permission_classes = [IsAuthenticated, IsAdministrator]

    def get(self, request: Request) -> Response:
        logs = ActivityLogService.list_logs(action="catalog_ingest_import")[:UPLOADER_IMPORTS_SHOWN]
        results = []
        for log in logs:
            metadata = log.metadata or {}
            names = metadata.get("refused_names") or {}
            results.append(
                {
                    "id": str(log.pk),
                    "import_batch_id": log.target_id,
                    "created_at": log.created_at,
                    **{key: metadata.get(key, 0) for key in ("created", "updated", "skipped", "failed")},
                    "refused": [
                        {"model_id": model_id, "name": names.get(model_id, ""), **describe_reason(reason)}
                        for model_id, reason in (metadata.get("skipped_reasons") or {}).items()
                    ],
                }
            )
        return Response({"results": results}, status=status.HTTP_200_OK)


class AdminProductFileCheckView(APIView):
    """GET /api/v1/admin/products/<id>/file-check/ — is every file the product uses in storage?

    Read-only: one existence check per file (thumbnail, preview, images, downloads).
    """

    permission_classes = [IsAuthenticated, IsAdministrator]
    throttle_classes = [AdminProductWriteRateThrottle]

    def get(self, request: Request, product_id: UUID) -> Response:
        try:
            product = ProductService.get_by_id(product_id)
        except ProductError as exc:
            raise NotFound(exc.message) from exc

        result = summarize(check_product_files(product))
        if result["missing"]:
            logger.info(
                "product_file_check product_id=%s missing=%s unknown=%s",
                product.pk,
                result["missing"],
                result["unknown"],
            )
        return Response(result, status=status.HTTP_200_OK)


class AdminProductApproveView(APIView):
    """POST /api/admin/products/<id>/approve/ — QA approval, empty body.

    Free upload → published; paid upload → awaiting_price; live update stays published.
    """

    permission_classes = [IsAuthenticated, IsAdministrator]
    throttle_classes = [AdminProductWriteRateThrottle]
    parser_classes = [JSONParser]

    def post(self, request: Request, product_id: UUID) -> Response:
        try:
            product = ProductService.get_by_id(product_id)
        except ProductError as exc:
            raise NotFound(exc.message) from exc

        serializer = ProductApproveSerializer(data=request.data or {})
        serializer.is_valid(raise_exception=True)

        try:
            updated = ProductService.approve_product(product, reviewer=request.user)
        except ProductError as exc:
            return _product_error_response(exc)

        log_admin_action(
            action="product_approve",
            actor_id=str(request.user.pk),
            target_id=str(updated.pk),
            metadata={
                "result": updated.status,
                "upload_kind": ProductService.upload_kind(updated),
            },
        )
        return Response(
            ProductAdminSerializer(updated).data,
            status=status.HTTP_200_OK,
        )


class AdminProductRejectView(APIView):
    """POST /api/admin/products/<id>/reject/ — pending_review → rejected."""

    permission_classes = [IsAuthenticated, IsAdministrator]
    throttle_classes = [AdminProductWriteRateThrottle]
    parser_classes = [JSONParser]

    def post(self, request: Request, product_id: UUID) -> Response:
        try:
            product = ProductService.get_by_id(product_id)
        except ProductError as exc:
            raise NotFound(exc.message) from exc

        serializer = ProductRejectSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data

        try:
            updated = ProductService.reject_product(
                product,
                reviewer=request.user,
                reason=data["reason"],
                qa_notes=data["qa_notes"] if "qa_notes" in data else None,
            )
        except ProductError as exc:
            return _product_error_response(exc)

        log_admin_action(
            action="product_reject",
            actor_id=str(request.user.pk),
            target_id=str(updated.pk),
        )
        return Response(
            ProductAdminSerializer(updated).data,
            status=status.HTTP_200_OK,
        )


class AdminProductRequeueView(APIView):
    """POST /api/admin/products/<id>/requeue/ — rejected → pending_review."""

    permission_classes = [IsAuthenticated, IsAdministrator]
    throttle_classes = [AdminProductWriteRateThrottle]
    parser_classes = [JSONParser]

    def post(self, request: Request, product_id: UUID) -> Response:
        try:
            product = ProductService.get_by_id(product_id)
        except ProductError as exc:
            raise NotFound(exc.message) from exc

        try:
            updated = ProductService.requeue_product(product)
        except ProductError as exc:
            return _product_error_response(exc)

        log_admin_action(
            action="product_requeue",
            actor_id=str(request.user.pk),
            target_id=str(updated.pk),
        )
        return Response(
            ProductAdminSerializer(updated).data,
            status=status.HTTP_200_OK,
        )
