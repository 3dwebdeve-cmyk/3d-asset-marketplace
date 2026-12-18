from django.urls import path

from seo.views import (
    SeoCurrentUserView,
    SeoPageDetailView,
    SeoPageHistoryView,
    SeoPageListView,
    SeoPageRestoreView,
)

app_name = "seo"

urlpatterns = [
    path("me/", SeoCurrentUserView.as_view(), name="me"),
    path("pages/", SeoPageListView.as_view(), name="pages"),
    path("page/", SeoPageDetailView.as_view(), name="page"),
    path("page/history/", SeoPageHistoryView.as_view(), name="page-history"),
    path("page/restore/", SeoPageRestoreView.as_view(), name="page-restore"),
]
