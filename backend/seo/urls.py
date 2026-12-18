from django.urls import path

from seo.views import SeoCurrentUserView

app_name = "seo"

urlpatterns = [
    path("me/", SeoCurrentUserView.as_view(), name="me"),
]
