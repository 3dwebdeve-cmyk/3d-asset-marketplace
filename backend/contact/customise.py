"""The one model or plugin a "Customise this model / plugin" enquiry is about.

The visitor sends only its type and slug. The server looks it up with the same rules as its
public page, so the team's email always names the real item, with its own link and picture.
"""

from __future__ import annotations

from django.conf import settings

from plugins.services import PluginError, PluginService
from products.errors import ProductError
from products.services import ProductService

CUSTOMISE_TYPES = ("model", "plugin")


class CustomiseItemUnavailable(Exception):
    """The item is not (or no longer) published, so it cannot be customised."""


def _picture(thumbnail: str, images) -> str:
    """The thumbnail, else the primary image, else the first image: as the product page shows."""
    candidates = [thumbnail] + [image.image_url for image in sorted(images, key=lambda i: not i.is_primary)]
    for url in candidates:
        if url and url.startswith(("https://", "http://")):
            return url
    return ""


def customise_item(item_type: str, slug: str) -> dict[str, str]:
    """Type, name, public page link and picture of a published model or plugin."""
    try:
        if item_type == "model":
            item = ProductService.get_public_by_slug(slug)
            path = f"/products/{item.slug}"
        elif item_type == "plugin":
            item = PluginService.get_public_by_slug(slug)
            path = f"/plugins/{item.slug}"
        else:
            raise CustomiseItemUnavailable()
    except (ProductError, PluginError) as exc:
        raise CustomiseItemUnavailable() from exc
    return {
        "type": item_type,
        "name": item.name,
        "url": f"{settings.FRONTEND_BASE_URL.rstrip('/')}{path}",
        "image": _picture(item.thumbnail, item.images.all()),
    }
