from django.urls import path

from products.price_history_views import AdminProductPriceHistoryView
from products.pricing_views import (
    AdminPricingBatchesView,
    AdminPricingCalculateView,
    AdminPricingHoursView,
    AdminPricingListView,
    AdminPricingLiveEditView,
    AdminPricingMakeFreeView,
    AdminPricingMakePaidView,
    AdminPricingPublishView,
)
from products.sales_views import (
    AdminSaleAddModelsView,
    AdminSaleCancelView,
    AdminSaleDetailView,
    AdminSaleEndView,
    AdminSaleListCreateView,
    AdminSalePreviewView,
    AdminSaleRemoveModelsView,
)
from products.views import (
    AdminCatalogImportView,
    AdminProductApproveView,
    AdminProductBulkDeleteView,
    AdminProductCountsView,
    AdminProductDetailView,
    AdminProductFileCheckView,
    AdminProductFileDetailView,
    AdminProductFileUploadView,
    AdminProductImageDetailView,
    AdminProductImageUploadView,
    AdminProductListCreateView,
    AdminProductRejectView,
    AdminProductRequeueView,
    AdminProductPurgeView,
    AdminProductRestoreView,
    AdminUploaderImportsView,
    CatalogIngestImportView,
    ProductFreeDownloadView,
    ProductDetailView,
    ProductListView,
)

app_name = "products"

public_urlpatterns = [
    path("", ProductListView.as_view(), name="product-list"),
    path("<slug:slug>/", ProductDetailView.as_view(), name="product-detail"),
    path("<slug:slug>/free-download/", ProductFreeDownloadView.as_view(), name="product-free-download"),
]

admin_urlpatterns = [
    path("", AdminProductListCreateView.as_view(), name="admin-products"),
    # Every count the console products page shows, in one request.
    path("counts/", AdminProductCountsView.as_view(), name="admin-product-counts"),
    path("import/", AdminCatalogImportView.as_view(), name="admin-catalog-import"),
    path(
        "uploader-imports/",
        AdminUploaderImportsView.as_view(),
        name="admin-uploader-imports",
    ),
    path("bulk-delete/", AdminProductBulkDeleteView.as_view(), name="admin-product-bulk-delete"),
    # Pricing page (docs/PRICING_PIPELINE.md, Part 2).
    path("pricing/", AdminPricingListView.as_view(), name="admin-pricing"),
    path("pricing/batches/", AdminPricingBatchesView.as_view(), name="admin-pricing-batches"),
    path("pricing/calculate/", AdminPricingCalculateView.as_view(), name="admin-pricing-calculate"),
    path("pricing/publish/", AdminPricingPublishView.as_view(), name="admin-pricing-publish"),
    path("pricing/hours/", AdminPricingHoursView.as_view(), name="admin-pricing-hours"),
    path("pricing/live/", AdminPricingLiveEditView.as_view(), name="admin-pricing-live-edit"),
    path("pricing/make-free/", AdminPricingMakeFreeView.as_view(), name="admin-pricing-make-free"),
    path("pricing/make-paid/", AdminPricingMakePaidView.as_view(), name="admin-pricing-make-paid"),
    path("sales/", AdminSaleListCreateView.as_view(), name="admin-sales"),
    path("sales/preview/", AdminSalePreviewView.as_view(), name="admin-sales-preview"),
    path("sales/<uuid:sale_id>/", AdminSaleDetailView.as_view(), name="admin-sale-detail"),
    path(
        "sales/<uuid:sale_id>/models/add/",
        AdminSaleAddModelsView.as_view(),
        name="admin-sale-add-models",
    ),
    path(
        "sales/<uuid:sale_id>/models/remove/",
        AdminSaleRemoveModelsView.as_view(),
        name="admin-sale-remove-models",
    ),
    path("sales/<uuid:sale_id>/end/", AdminSaleEndView.as_view(), name="admin-sale-end"),
    path("sales/<uuid:sale_id>/cancel/", AdminSaleCancelView.as_view(), name="admin-sale-cancel"),
    path(
        "<uuid:product_id>/",
        AdminProductDetailView.as_view(),
        name="admin-product-detail",
    ),
    path(
        "<uuid:product_id>/file-check/",
        AdminProductFileCheckView.as_view(),
        name="admin-product-file-check",
    ),
    path(
        "<uuid:product_id>/price-history/",
        AdminProductPriceHistoryView.as_view(),
        name="admin-product-price-history",
    ),
    path(
        "<uuid:product_id>/restore/",
        AdminProductRestoreView.as_view(),
        name="admin-product-restore",
    ),
    path(
        "<uuid:product_id>/purge/",
        AdminProductPurgeView.as_view(),
        name="admin-product-purge",
    ),
    path(
        "<uuid:product_id>/approve/",
        AdminProductApproveView.as_view(),
        name="admin-product-approve",
    ),
    path(
        "<uuid:product_id>/reject/",
        AdminProductRejectView.as_view(),
        name="admin-product-reject",
    ),
    path(
        "<uuid:product_id>/requeue/",
        AdminProductRequeueView.as_view(),
        name="admin-product-requeue",
    ),
    path(
        "<uuid:product_id>/images/",
        AdminProductImageUploadView.as_view(),
        name="admin-product-images",
    ),
    path(
        "<uuid:product_id>/images/<uuid:image_id>/",
        AdminProductImageDetailView.as_view(),
        name="admin-product-image-detail",
    ),
    path(
        "<uuid:product_id>/files/",
        AdminProductFileUploadView.as_view(),
        name="admin-product-files",
    ),
    path(
        "<uuid:product_id>/files/<uuid:file_id>/",
        AdminProductFileDetailView.as_view(),
        name="admin-product-file-detail",
    ),
]

# API-key routes for the catalog uploader exe, mounted at /api/v1/catalog-ingest/.
ingest_urlpatterns = [
    path("import/", CatalogIngestImportView.as_view(), name="import"),
]

urlpatterns = public_urlpatterns
