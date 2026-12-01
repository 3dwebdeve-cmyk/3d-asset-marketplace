"""Sales admin API (docs/SALES_PIPELINE.md). Administrators only; every change to the store asks
for a fresh authenticator code (accounts.step_up).

GET   /api/v1/admin/products/sales/                     every sale, newest first
POST  /api/v1/admin/products/sales/preview/             the sale prices a selection would get
POST  /api/v1/admin/products/sales/                     create a sale (after a preview)
GET   /api/v1/admin/products/sales/<id>/                one sale and its models
PATCH /api/v1/admin/products/sales/<id>/                name and end; percent and start while scheduled
POST  /api/v1/admin/products/sales/<id>/models/add/     put models on the sale
POST  /api/v1/admin/products/sales/<id>/models/remove/  take models off the sale
POST  /api/v1/admin/products/sales/<id>/end/            stop a running sale now
POST  /api/v1/admin/products/sales/<id>/cancel/         drop a scheduled sale
"""

from __future__ import annotations

from uuid import UUID

from django.utils import timezone
from rest_framework import status
from rest_framework.parsers import JSONParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.permissions import IsAdministrator
from accounts.security_log import log_admin_action
from accounts.step_up import RequiresAdminStepUp
from accounts.throttles import (
    AdminPricingReadRateThrottle,
    AdminProductWriteRateThrottle,
)
from config.api_helpers import domain_error_response
from products import sales
from products.errors import ProductError
from products.pagination import ProductPagination
from products.sales_serializers import (
    SaleCreateSerializer,
    SaleModelsSerializer,
    SalePreviewSerializer,
    SaleUpdateSerializer,
)


def _error(exc: ProductError) -> Response:
    http_status = (
        status.HTTP_409_CONFLICT if isinstance(exc, sales.SaleConflict) else status.HTTP_400_BAD_REQUEST
    )
    return domain_error_response(exc, default_code="sale_error", http_status=http_status)


def _log(request: Request, action: str, target: str, **metadata) -> None:
    log_admin_action(action=action, actor_id=str(request.user.pk), target_id=target, metadata=metadata)


class _SalesView(APIView):
    """Reads use the read throttle; writes the write throttle and the authenticator code."""

    permission_classes = [IsAuthenticated, IsAdministrator]
    parser_classes = [JSONParser]
    # Methods that read only (no step-up); preview changes nothing.
    read_methods = frozenset({"GET", "HEAD", "OPTIONS"})

    def _reads(self) -> bool:
        return self.request.method in self.read_methods

    def get_throttles(self):
        return [AdminPricingReadRateThrottle() if self._reads() else AdminProductWriteRateThrottle()]

    def get_permissions(self):
        permissions = super().get_permissions()
        if not self._reads():
            permissions.append(RequiresAdminStepUp())
        return permissions


class AdminSaleListCreateView(_SalesView):
    pagination_class = ProductPagination

    def get(self, request: Request) -> Response:
        now = timezone.now()
        paginator = self.pagination_class()
        page = paginator.paginate_queryset(sales.list_sales(), request, view=self)
        return paginator.get_paginated_response([sales.sale_summary(sale, now) for sale in page])

    def post(self, request: Request) -> Response:
        serializer = SaleCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            result = sales.create_sale(
                name=data["name"],
                percent=data["percent"],
                starts_at=data["starts_at"],
                ends_at=data["ends_at"],
                product_ids=data["product_ids"],
                preview_token=data["preview_token"],
                confirm_percent=data.get("confirm_percent"),
                actor=request.user,
            )
        except ProductError as exc:
            return _error(exc)
        _log(
            request,
            "sale_create",
            result["sale"]["id"],
            percent=result["sale"]["percent"],
            added=result["added"],
            skipped=[row["id"] for row in result["skipped"]],
        )
        return Response(result, status=status.HTTP_201_CREATED)


class AdminSalePreviewView(_SalesView):
    # Changes nothing: no authenticator code.
    read_methods = frozenset({"POST", "OPTIONS"})

    def post(self, request: Request) -> Response:
        serializer = SalePreviewSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            # The typed confirmation is asked on create, not for a preview.
            percent = sales.clean_percent(data["percent"], data["percent"])
            plan = sales.preview(data["product_ids"], percent)
        except ProductError as exc:
            return _error(exc)
        return Response(plan.to_dict(), status=status.HTTP_200_OK)


class AdminSaleDetailView(_SalesView):
    def get(self, request: Request, sale_id: UUID) -> Response:
        try:
            return Response(sales.sale_detail(sale_id), status=status.HTTP_200_OK)
        except ProductError as exc:
            return Response({"detail": exc.message}, status=status.HTTP_404_NOT_FOUND)

    def patch(self, request: Request, sale_id: UUID) -> Response:
        serializer = SaleUpdateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        try:
            result = sales.update_sale(
                sale_id,
                name=data.get("name"),
                percent=data.get("percent"),
                confirm_percent=data.get("confirm_percent"),
                starts_at=data.get("starts_at"),
                ends_at=data.get("ends_at"),
                actor=request.user,
            )
        except ProductError as exc:
            return _error(exc)
        _log(request, "sale_update", result["id"], fields=sorted(data))
        return Response(result, status=status.HTTP_200_OK)


class AdminSaleAddModelsView(_SalesView):
    def post(self, request: Request, sale_id: UUID) -> Response:
        serializer = SaleModelsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            result = sales.add_models(
                sale_id, serializer.validated_data["product_ids"], actor=request.user
            )
        except ProductError as exc:
            return _error(exc)
        _log(
            request,
            "sale_add_models",
            str(sale_id),
            added=result["added"],
            skipped=[row["id"] for row in result["skipped"]],
        )
        return Response(result, status=status.HTTP_200_OK)


class AdminSaleRemoveModelsView(_SalesView):
    def post(self, request: Request, sale_id: UUID) -> Response:
        serializer = SaleModelsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            result = sales.remove_models(
                sale_id, serializer.validated_data["product_ids"], actor=request.user
            )
        except ProductError as exc:
            return _error(exc)
        _log(request, "sale_remove_models", str(sale_id), removed=result["removed"])
        return Response(result, status=status.HTTP_200_OK)


class AdminSaleEndView(_SalesView):
    def post(self, request: Request, sale_id: UUID) -> Response:
        try:
            result = sales.end_sale(sale_id, actor=request.user)
        except ProductError as exc:
            return _error(exc)
        _log(request, "sale_end", str(sale_id))
        return Response(result, status=status.HTTP_200_OK)


class AdminSaleCancelView(_SalesView):
    def post(self, request: Request, sale_id: UUID) -> Response:
        try:
            result = sales.cancel_sale(sale_id, actor=request.user)
        except ProductError as exc:
            return _error(exc)
        _log(request, "sale_cancel", str(sale_id))
        return Response(result, status=status.HTTP_200_OK)
