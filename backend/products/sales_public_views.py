"""Public sale API (docs/SALES_PIPELINE.md): only running sales are shown.

GET /api/v1/sales/                     the running sales (banner and /sales page)
GET /api/v1/sales/<id>/models/         a running sale's models as product cards (paginated)
"""

from __future__ import annotations

from uuid import UUID

from django.db.models import Count, Q
from django.utils import timezone
from rest_framework.exceptions import NotFound
from rest_framework.permissions import AllowAny
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from config.http_cache import PUBLIC_REVALIDATE_CACHE_CONTROL, PublicCatalogCacheMixin
from products.models import Product, Sale
from products.pagination import ProductPagination
from products.serializers import ProductListPublicSerializer
from products.services import ProductService


def running_sales(now):
    """Running sales with the number of their models on the store, soonest end first."""
    on_store = Q(
        items__removed_at__isnull=True,
        items__product__status=Product.Status.PUBLISHED,
        items__product__category__is_active=True,
    )
    return (
        Sale.objects.filter(
            cancelled_at__isnull=True,
            ended_early_at__isnull=True,
            starts_at__lte=now,
            ends_at__gt=now,
        )
        .annotate(model_count=Count("items", filter=on_store))
        .filter(model_count__gt=0)
        .order_by("ends_at", "name")
    )


class PublicSaleListView(PublicCatalogCacheMixin, APIView):
    permission_classes = [AllowAny]
    # A sale that starts or ends shows at once (banner, /sales), never a cached old list.
    public_cache_control = PUBLIC_REVALIDATE_CACHE_CONTROL

    def get(self, request: Request) -> Response:
        now = timezone.now()
        results = [
            {
                "id": str(sale.pk),
                "name": sale.name,
                "percent": sale.percent,
                "ends_at": sale.ends_at.isoformat(),
                "models": sale.model_count,
            }
            for sale in running_sales(now)
        ]
        return Response({"results": results})


class PublicSaleModelsView(PublicCatalogCacheMixin, APIView):
    permission_classes = [AllowAny]
    public_cache_control = PUBLIC_REVALIDATE_CACHE_CONTROL
    pagination_class = ProductPagination

    def get(self, request: Request, sale_id: UUID) -> Response:
        sale = running_sales(timezone.now()).filter(pk=sale_id).first()
        if sale is None:
            raise NotFound("This sale is not running.")
        queryset = ProductService.list_public().filter(
            sale_items__sale=sale, sale_items__removed_at__isnull=True
        )
        paginator = self.pagination_class()
        page = paginator.paginate_queryset(queryset, request, view=self)
        serializer = ProductListPublicSerializer(page, many=True)
        return paginator.get_paginated_response(serializer.data)
