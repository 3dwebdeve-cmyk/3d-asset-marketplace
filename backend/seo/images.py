"""Pictures in the SEO console (phase 4): the image library and alt text for gallery pictures.

The library holds the SEO team's own pictures (public bucket, ``seo/images/``), each with alt
text, title, caption and description. Model and plugin pictures still come from the upload
pipeline and QA; here the team writes only their alt text (``ProductImage.alt_text`` and
``PluginImage.alt_text``). Blank alt text keeps the built-in text ("Oak Chair 3D model, image 2").

Every save writes an ``ImageTextVersion`` and an activity-log entry; any version can be put back.
A gallery save clears the Worker's edge copy and tells IndexNow about the page.
"""

from __future__ import annotations

import re
import uuid
from dataclasses import dataclass
from io import BytesIO

from django.core.exceptions import ValidationError
from django.db import transaction
from django.db.models import Count, Q
from PIL import Image

from accounts.security_log import log_admin_action
from config.storages import build_public_media_url, get_public_storage
from products.upload_rules import validate_product_image_upload
from seo.models import IMAGE_TEXT_FIELDS, ImageTextVersion, SeoImage, SeoOverride
from seo.services import SeoValidationError, _actor_name

LIBRARY_PREFIX = "seo/images/"
TEXT_LIMITS = {"alt_text": 150, "title": 200, "caption": 500, "description": 1000}
# One line each: alt text and title never hold line breaks.
SINGLE_LINE = {"alt_text", "title"}
HISTORY_PAGE_SIZE = 50
KINDS = {"model": ImageTextVersion.Kind.MODEL, "plugin": ImageTextVersion.Kind.PLUGIN}
_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_SPACES = re.compile(r"\s+")


def _clean_text(data: dict, fields: tuple[str, ...], current: dict) -> dict:
    errors: dict[str, str] = {}
    values: dict[str, str] = {}
    for field in fields:
        raw = data.get(field, current.get(field, ""))
        if raw is None:
            raw = ""
        if not isinstance(raw, str):
            errors[field] = "Enter text."
            continue
        text = _CONTROL.sub("", raw)
        text = _SPACES.sub(" ", text).strip() if field in SINGLE_LINE else text.strip()
        if len(text) > TEXT_LIMITS[field]:
            errors[field] = f"Keep it to {TEXT_LIMITS[field]} characters or fewer."
        values[field] = text
    if errors:
        raise SeoValidationError(errors)
    return values


def _version(kind: str, object_id, values: dict, user, *, path: str = "", label: str = "", action=None):
    return ImageTextVersion.objects.create(
        kind=kind,
        object_id=object_id,
        path=path,
        label=label[:300],
        values=values,
        action=action or ImageTextVersion.Action.SAVE,
        saved_by=user,
        saved_by_name=_actor_name(user),
    )


# --- Image library -------------------------------------------------------------------------------


def library_list(search: str = "", page: int = 1, page_size: int = 24) -> tuple[int, list[SeoImage]]:
    images = SeoImage.objects.select_related("uploaded_by", "updated_by").order_by("-created_at")
    if search:
        images = images.filter(
            Q(title__icontains=search) | Q(alt_text__icontains=search) | Q(original_name__icontains=search)
            | Q(caption__icontains=search)
        )
    start = (page - 1) * page_size
    return images.count(), list(images[start : start + page_size])


def upload(user, uploaded, data: dict) -> SeoImage:
    """Check the file like a model picture (JPG, PNG or WebP, 5 MB, 20 megapixels), store it as
    WebP in the public bucket and add it to the library with its text."""
    values = _clean_text(data, IMAGE_TEXT_FIELDS, {})
    if uploaded is None:
        raise SeoValidationError({"image": "Choose a picture to upload."})
    try:
        validated = validate_product_image_upload(uploaded)
    except ValidationError as exc:
        messages = getattr(exc, "message_dict", None) or {"image": exc.messages}
        raise SeoValidationError({"image": " ".join(messages.get("image") or exc.messages)}) from exc
    validated.file.seek(0)
    data_bytes = validated.file.read()
    with Image.open(BytesIO(data_bytes)) as opened:
        width, height = opened.size
    validated.file.seek(0)
    key = f"{LIBRARY_PREFIX}{uuid.uuid4().hex}{validated.extension}"
    saved_path = get_public_storage().save(key, validated.file)
    original = (getattr(uploaded, "name", "") or "").rsplit("/", 1)[-1][:255]
    try:
        with transaction.atomic():
            image = SeoImage.objects.create(
                file_url=build_public_media_url(saved_path),
                storage_path=saved_path,
                original_name=original,
                width=width,
                height=height,
                size_bytes=len(data_bytes),
                uploaded_by=user,
                updated_by=user,
                **values,
            )
            _version(ImageTextVersion.Kind.LIBRARY, image.id, image.values(), user, label=str(image))
            log_admin_action(
                action="seo_image_uploaded",
                actor_id=str(user.id),
                target_id=str(image.id),
                metadata={"file": saved_path, "name": original},
            )
    except Exception:
        get_public_storage().delete(saved_path)
        raise
    return image


def update_library(user, image_id, data: dict) -> tuple[SeoImage, bool]:
    with transaction.atomic():
        image = SeoImage.objects.select_for_update().filter(pk=image_id).first()
        if image is None:
            raise SeoValidationError({"id": "This picture is no longer in the library."}, "not_found")
        values = _clean_text(data, IMAGE_TEXT_FIELDS, image.values())
        return _save_library(user, image, values)


def _save_library(user, image: SeoImage, values: dict, action=None, restored_from: str | None = None):
    changed = [field for field in IMAGE_TEXT_FIELDS if getattr(image, field) != values[field]]
    if not changed:
        return image, False
    for field in IMAGE_TEXT_FIELDS:
        setattr(image, field, values[field])
    image.updated_by = user
    image.save()
    version = _version(ImageTextVersion.Kind.LIBRARY, image.id, image.values(), user, label=str(image), action=action)
    log_admin_action(
        action="seo_image_restored" if restored_from else "seo_image_saved",
        actor_id=str(user.id),
        target_id=str(version.id),
        metadata={"image": str(image.id), "changed": changed, **({"restored_from": restored_from} if restored_from else {})},
    )
    return image, True


def pages_using(image: SeoImage) -> list[str]:
    return list(SeoOverride.objects.filter(og_image=image.file_url).order_by("path").values_list("path", flat=True))


def delete_library(user, image_id) -> None:
    with transaction.atomic():
        image = SeoImage.objects.select_for_update().filter(pk=image_id).first()
        if image is None:
            raise SeoValidationError({"id": "This picture is no longer in the library."}, "not_found")
        using = pages_using(image)
        if using:
            shown = ", ".join(using[:5]) + (" and more" if len(using) > 5 else "")
            raise SeoValidationError(
                {"id": f"These pages use it as their share image: {shown}. Choose another picture there first."},
                "in_use",
            )
        storage_path = image.storage_path
        log_admin_action(
            action="seo_image_deleted",
            actor_id=str(user.id),
            target_id=str(image.id),
            metadata={"file": storage_path, "name": image.original_name},
        )
        image.delete()
        transaction.on_commit(lambda: _delete_file(storage_path))


def _delete_file(storage_path: str) -> None:
    if not storage_path.startswith(LIBRARY_PREFIX):
        return
    storage = get_public_storage()
    if storage.exists(storage_path):
        storage.delete(storage_path)


# --- Model and plugin gallery pictures ------------------------------------------------------------


@dataclass(frozen=True)
class Gallery:
    kind: str
    item: object  # Product or Plugin
    path: str
    pictures: list


def _item_query(kind: str):
    from seo.pages import _plugins, _products

    if kind == "model":
        return _products()
    if kind == "plugin":
        return _plugins()
    raise SeoValidationError({"kind": "Choose 3D models or plugins."})


def _path(kind: str, slug: str) -> str:
    return f"/products/{slug}" if kind == "model" else f"/plugins/{slug}"


def ordered_pictures(item) -> list:
    """The gallery's pictures in the order the page shows them: primary first, then by order."""
    pictures = [picture for picture in item.images.all() if (picture.image_url or "").strip()]
    return sorted(pictures, key=lambda picture: (not picture.is_primary, picture.display_order, picture.created_at))


def default_alt(name: str, index: int) -> str:
    """The page's built-in text (frontend/src/lib/productPage.ts productGalleryImages)."""
    return f"{name} 3D model, image {index + 1}"


def gallery_list(kind: str, search: str = "", missing: bool = False, page: int = 1, page_size: int = 25):
    items = _item_query(kind).annotate(
        picture_count=Count("images", distinct=True),
        missing_count=Count("images", filter=Q(images__alt_text=""), distinct=True),
    ).filter(picture_count__gt=0)
    if search:
        items = items.filter(Q(name__icontains=search) | Q(slug__icontains=search))
    if missing:
        items = items.filter(missing_count__gt=0)
    items = items.order_by("name")
    start = (page - 1) * page_size
    return items.count(), list(items[start : start + page_size])


def get_gallery(kind: str, slug: object) -> Gallery:
    if not isinstance(slug, str) or not slug:
        raise SeoValidationError({"slug": "Choose a model or plugin."}, "not_found")
    item = _item_query(kind).filter(slug=slug).prefetch_related("images").first()
    if item is None:
        raise SeoValidationError({"slug": "That page is not live on the site."}, "not_found")
    return Gallery(kind, item, _path(kind, item.slug), ordered_pictures(item))


def _after_gallery_commit(path: str) -> None:
    from config.edge_cache import request_purge
    from seo.services import _tell_indexnow

    request_purge()
    _tell_indexnow(path)


def save_gallery(user, kind: str, slug: object, pictures: object) -> tuple[Gallery, int]:
    """Set alt text for some of a gallery's pictures. Returns (gallery, pictures changed)."""
    if not isinstance(pictures, list) or not pictures:
        raise SeoValidationError({"pictures": "Nothing to save."})
    with transaction.atomic():
        gallery = get_gallery(kind, slug)
        by_id = {str(picture.id): (index, picture) for index, picture in enumerate(gallery.pictures)}
        errors: dict[str, str] = {}
        wanted: list[tuple[int, object, str]] = []
        for entry in pictures:
            picture_id = str(entry.get("id")) if isinstance(entry, dict) else ""
            if picture_id not in by_id:
                raise SeoValidationError({"pictures": "A picture changed on this page. Reload and try again."}, "stale")
            try:
                text = _clean_text(entry, ("alt_text",), {})["alt_text"]
            except SeoValidationError as exc:
                errors[picture_id] = exc.errors["alt_text"]
                continue
            index, picture = by_id[picture_id]
            wanted.append((index, picture, text))
        if errors:
            raise SeoValidationError({"pictures": "Some alt texts are too long.", **errors})
        changed = 0
        model = type(gallery.pictures[0]) if gallery.pictures else None
        for index, picture, text in wanted:
            if picture.alt_text == text:
                continue
            model.objects.filter(pk=picture.pk).update(alt_text=text)
            picture.alt_text = text
            _version(
                KINDS[kind], picture.id, {"alt_text": text}, user,
                path=gallery.path, label=f"{gallery.item.name}, picture {index + 1}",
            )
            changed += 1
        if changed:
            log_admin_action(
                action="seo_picture_alt_saved",
                actor_id=str(user.id),
                target_id=str(gallery.item.pk),
                metadata={"path": gallery.path, "changed": changed},
            )
            path = gallery.path
            transaction.on_commit(lambda: _after_gallery_commit(path))
    return gallery, changed


# --- History and restore -------------------------------------------------------------------------


def history(*, image_id=None, path: str = "", page: int = 1) -> tuple[int, list[ImageTextVersion]]:
    versions = ImageTextVersion.objects.order_by("-created_at")
    if image_id:
        versions = versions.filter(kind=ImageTextVersion.Kind.LIBRARY, object_id=image_id)
    elif path:
        versions = versions.filter(path=path)
    else:
        return 0, []
    start = (page - 1) * HISTORY_PAGE_SIZE
    return versions.count(), list(versions[start : start + HISTORY_PAGE_SIZE])


def restore(user, version_id: object) -> ImageTextVersion:
    """Put a picture's text back as it was in one version. Returns the new version."""
    try:
        version = ImageTextVersion.objects.filter(pk=uuid.UUID(str(version_id))).first()
    except (TypeError, ValueError):
        version = None
    if version is None:
        raise SeoValidationError({"version_id": "That saved version no longer exists."}, "not_found")
    if version.kind == ImageTextVersion.Kind.LIBRARY:
        with transaction.atomic():
            image = SeoImage.objects.select_for_update().filter(pk=version.object_id).first()
            if image is None:
                raise SeoValidationError({"version_id": "That picture is no longer in the library."}, "not_found")
            values = _clean_text(version.values, IMAGE_TEXT_FIELDS, {})
            _save_library(user, image, values, ImageTextVersion.Action.RESTORE, str(version.id))
        return version
    from plugins.models import PluginImage
    from products.models import ProductImage

    model = ProductImage if version.kind == ImageTextVersion.Kind.MODEL else PluginImage
    with transaction.atomic():
        picture = model.objects.select_for_update().filter(pk=version.object_id).first()
        if picture is None:
            raise SeoValidationError({"version_id": "That picture is no longer on the page."}, "not_found")
        text = _clean_text(version.values, ("alt_text",), {})["alt_text"]
        if picture.alt_text != text:
            model.objects.filter(pk=picture.pk).update(alt_text=text)
            _version(
                version.kind, picture.pk, {"alt_text": text}, user,
                path=version.path, label=version.label, action=ImageTextVersion.Action.RESTORE,
            )
            log_admin_action(
                action="seo_picture_alt_restored",
                actor_id=str(user.id),
                target_id=str(picture.pk),
                metadata={"path": version.path, "restored_from": str(version.id)},
            )
            path = version.path
            transaction.on_commit(lambda: _after_gallery_commit(path))
    return version
