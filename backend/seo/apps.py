from django.apps import AppConfig


class SeoConfig(AppConfig):
    """The SEO console's API (``/api/v1/seo/``), for SEO Editors and Administrators."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "seo"
    verbose_name = "SEO console"
