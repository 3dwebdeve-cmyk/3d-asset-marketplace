"""Canonical API route table (mounted under /api/v1/)."""

from django.urls import include, path

from config.health import HealthzView
from config.openapi import GatedSpectacularAPIView, GatedSpectacularSwaggerView
from config.security_reports import CspReportView
from config.sitemap import sitemap_view
from orders.views import LicenseVerifyView
from accounts.admin_search import AdminSearchView
from accounts.notifications import AdminNotificationsView
from seo.views import PublicBlogIndexView, PublicBlogPostView, PublicPageSeoView, RedirectHitView
from monitoring.views import AdminErrorDetailView, AdminErrorListView, AdminStatusView, ClientErrorView

urlpatterns = [
    path("healthz/", HealthzView.as_view(), name="healthz"),
    path("security/csp-report/", CspReportView.as_view(), name="csp-report"),
    path("monitoring/client-errors/", ClientErrorView.as_view(), name="client-errors"),
    path("sitemap.xml", sitemap_view, name="sitemap"),
    path("schema/", GatedSpectacularAPIView.as_view(), name="schema"),
    path(
        "schema/swagger-ui/",
        GatedSpectacularSwaggerView.as_view(url_name="schema"),
        name="swagger-ui",
    ),
    path("auth/", include("accounts.urls")),
    path("admin/search/", AdminSearchView.as_view(), name="admin-search"),
    path("admin/notifications/", AdminNotificationsView.as_view(), name="admin-notifications"),
    path("admin/monitoring/errors/", AdminErrorListView.as_view(), name="admin-errors"),
    path("admin/monitoring/errors/<int:pk>/", AdminErrorDetailView.as_view(), name="admin-error-detail"),
    path("admin/monitoring/status/", AdminStatusView.as_view(), name="admin-status"),
    path("admin/activity-logs/", include("accounts.admin_activity_urls")),
    # SEO console (SEO Editors and Administrators), behind SEO_CONSOLE_ALLOWED_IPS.
    path("seo/", include("seo.urls")),
    # Saved page tags for the Worker and the app. Public: outside the SEO IP lock.
    path("page-seo/", PublicPageSeoView.as_view(), name="page-seo"),
    # The Worker reports a followed redirect (signed with EDGE_SHARED_SECRET; ignored otherwise).
    path("page-seo/redirect-hit/", RedirectHitView.as_view(), name="page-seo-redirect-hit"),
    # The blog's live posts, categories and tags (SEO console phase 5).
    path("blog/", PublicBlogIndexView.as_view(), name="blog-index"),
    path("blog/posts/<slug:slug>/", PublicBlogPostView.as_view(), name="blog-post"),
    path("categories/", include("categories.urls")),
    path("admin/categories/", include("categories.admin_urls")),
    path("products/", include("products.urls")),
    path("sales/", include("products.sales_public_urls")),
    path("admin/products/", include("products.admin_urls")),
    # Uploader exe (API key). Outside admin/: no admin IP lock or Cloudflare Access.
    path("catalog-ingest/plugins/", include("plugins.ingest_urls")),
    path("catalog-ingest/", include("products.ingest_urls")),
    path("plugins/", include("plugins.urls")),
    path("plugin-categories/", include("plugins.category_urls")),
    path("admin/plugins/", include("plugins.admin_urls")),
    path("admin/plugin-categories/", include("plugins.admin_category_urls")),
    path("orders/", include("orders.urls")),
    path("licenses/<str:code>/", LicenseVerifyView.as_view(), name="license-verify"),
    path("admin/orders/", include("orders.admin_urls")),
    path("admin/payments/", include("payments.admin_urls")),
    path("admin/dashboard/", include("analytics.admin_urls")),
    path("admin/analytics/", include("analytics.analytics_urls")),
    path("analytics/", include("analytics.public_urls")),
    path("wishlist/", include("wishlist.urls")),
    path("cart/", include("cart.urls")),
    path("reviews/", include("reviews.urls")),
    path("admin/reviews/", include("reviews.admin_urls")),
    path("downloads/", include("downloads.urls")),
    path("admin/downloads/", include("downloads.admin_urls")),
    path("contact/", include("contact.urls")),
    path("payments/", include("payments.urls")),
]
