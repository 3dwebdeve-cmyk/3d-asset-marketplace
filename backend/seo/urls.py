from django.urls import path

from seo.views import (
    SeoGalleryListView,
    SeoGalleryView,
    SeoImageDetailView,
    SeoImageHistoryView,
    SeoImageLibraryView,
    SeoImageRestoreView,
    SeoCurrentUserView,
    SeoPageDetailView,
    SeoPageHistoryView,
    SeoPageListView,
    SeoPageRestoreView,
    SeoRedirectDetailView,
    SeoRedirectHistoryView,
    SeoRedirectListView,
    SeoRedirectRestoreView,
)

app_name = "seo"

urlpatterns = [
    path("me/", SeoCurrentUserView.as_view(), name="me"),
    path("pages/", SeoPageListView.as_view(), name="pages"),
    path("page/", SeoPageDetailView.as_view(), name="page"),
    path("page/history/", SeoPageHistoryView.as_view(), name="page-history"),
    path("page/restore/", SeoPageRestoreView.as_view(), name="page-restore"),
    path("redirects/", SeoRedirectListView.as_view(), name="redirects"),
    path("redirects/history/", SeoRedirectHistoryView.as_view(), name="redirect-history"),
    path("redirects/restore/", SeoRedirectRestoreView.as_view(), name="redirect-restore"),
    path("redirects/<uuid:pk>/", SeoRedirectDetailView.as_view(), name="redirect"),
    path("images/", SeoImageLibraryView.as_view(), name="images"),
    path("images/history/", SeoImageHistoryView.as_view(), name="image-history"),
    path("images/restore/", SeoImageRestoreView.as_view(), name="image-restore"),
    path("images/<uuid:pk>/", SeoImageDetailView.as_view(), name="image"),
    path("galleries/", SeoGalleryListView.as_view(), name="galleries"),
    path("gallery/", SeoGalleryView.as_view(), name="gallery"),
]
