from django.urls import path

from products.sales_public_views import PublicSaleListView, PublicSaleModelsView

app_name = "sales"

urlpatterns = [
    path("", PublicSaleListView.as_view(), name="sale-list"),
    path("<uuid:sale_id>/models/", PublicSaleModelsView.as_view(), name="sale-models"),
]
