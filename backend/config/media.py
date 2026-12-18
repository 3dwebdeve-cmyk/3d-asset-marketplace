"""Public vs private media serving helpers."""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

from botocore.exceptions import BotoCoreError, ClientError
from django.conf import settings
from django.core.exceptions import SuspiciousFileOperation
from django.core.files.storage import Storage, default_storage
from django.http import FileResponse, Http404, HttpRequest, HttpResponse
from django.views.static import serve

from config.storages import (
    call_with_storage_retries,
    content_disposition_filename,
    generate_private_presigned_url,
    get_private_storage,
    get_public_storage,
    signed_url_expiry_seconds,
)

logger = logging.getLogger(__name__)


class PrivateFileNotFound(Exception):
    """Raised when a private object key cannot be resolved for download."""

# Preview images, thumbnails, and avatars stay publicly readable.
# Paid packages and private project references must use authenticated downloads.
PUBLIC_MEDIA_PREFIXES = (
    "products/images/",
    "products/previews/",
    "plugins/images/",
    "avatars/",
    # The SEO console's image library (seo.images).
    "seo/images/",
)
# Feature 16 public objects live under models/{Model_ID}/; packages stay private.
# The packages are <Model_ID>_<kind>.zip (docs/PACKAGES_PIPELINE.md), so any .zip is private.
BATCH_PUBLIC_PREFIX = "models/"
BATCH_PRIVATE_SUFFIXES = (".zip",)
# Only these file types are ever public under models/. Anything else there (.rar, .7z, .fbx,
# .blend...) is a paid file and stays private even if an import path put it there.
BATCH_PUBLIC_SUFFIXES = (".glb", ".gltf", ".webp", ".jpg", ".jpeg", ".png")
# Plugin uploads live under plugins/{Plugin_ID}/: the thumbnail is public, the zip is private.
# Only image types are public there; everything else under plugins/ stays private.
PLUGIN_PUBLIC_PREFIX = "plugins/"
PLUGIN_PUBLIC_SUFFIXES = (".webp", ".jpg", ".jpeg", ".png")
# Free models live under free-models/{Model_ID}/ in the public bucket, zip included.
FREE_MODELS_PREFIX = "free-models/"
# Free plugins live under free-plugins/{Plugin_ID}/ in the public bucket, zip included.
FREE_PLUGINS_PREFIX = "free-plugins/"
# 360° turntable frames live under 360/{Model_ID}/ for paid and free models alike
# (360_<ID>_01.jpg ... 360_<ID>_36.jpg). Only JPEG frames there are ever public.
SPIN_PUBLIC_PREFIX = "360/"
SPIN_PUBLIC_SUFFIXES = (".jpg", ".jpeg")
# A 360° spin is exactly this many frames.
SPIN_FRAME_COUNT = 36


def public_base_urls() -> tuple[str, ...]:
    """The public bucket's addresses, current first: R2_PUBLIC_BASE_URL, then
    R2_PUBLIC_BASE_URL_PREVIOUS while saved addresses move to the new one. No trailing "/"."""
    bases: list[str] = []
    for name in ("R2_PUBLIC_BASE_URL", "R2_PUBLIC_BASE_URL_PREVIOUS"):
        base = str(getattr(settings, name, "") or "").strip().rstrip("/")
        if base and base not in bases:
            bases.append(base)
    return tuple(bases)


def matching_public_base(url: str) -> str | None:
    """The public base ``url`` starts with (current or previous), or None."""
    for base in public_base_urls():
        if url == base or url.startswith(f"{base}/"):
            return base
    return None


def media_relative_path(storage_path: str) -> str | None:
    """Resolve a stored URL or relative key to an object key / MEDIA relative path."""
    if not storage_path:
        return None

    # Imported media URLs carry a "?v=<hash>" cache-buster; the key is the path alone.
    value = storage_path.strip().split("#", 1)[0].split("?", 1)[0]
    public_base = matching_public_base(value)
    if public_base:
        relative = value[len(public_base) :].lstrip("/")
    else:
        media_marker = "/media/"
        if media_marker in value:
            relative = value.split(media_marker, maxsplit=1)[1]
        else:
            relative = value.lstrip("/")

    if not relative or ".." in relative or relative.startswith(("/", "\\")):
        return None

    # Reject Windows drive-letter / UNC / absolute paths before storage join.
    # Without this, FileSystemStorage.safe_join can raise SuspiciousFileOperation (400).
    if len(relative) >= 2 and relative[1] == ":":
        return None
    if relative.startswith("\\\\") or Path(relative).is_absolute():
        return None

    normalized = relative.replace("\\", "/")
    if not normalized or ".." in normalized or normalized.startswith("/"):
        return None
    return normalized


def is_batch_private_object(relative: str) -> bool:
    name = Path(relative.replace("\\", "/")).name.lower()
    return name.endswith(BATCH_PRIVATE_SUFFIXES)


def is_free_model_path(storage_path: str) -> bool:
    relative = media_relative_path(storage_path)
    return relative is not None and relative.startswith(FREE_MODELS_PREFIX)


def is_free_plugin_path(storage_path: str) -> bool:
    relative = media_relative_path(storage_path)
    return relative is not None and relative.startswith(FREE_PLUGINS_PREFIX)


def is_public_media_path(relative: str) -> bool:
    normalized = relative.replace("\\", "/")
    public_prefixes = (*PUBLIC_MEDIA_PREFIXES, FREE_MODELS_PREFIX, FREE_PLUGINS_PREFIX)
    if any(normalized.startswith(prefix) for prefix in public_prefixes):
        return True
    return (
        normalized.startswith(BATCH_PUBLIC_PREFIX)
        and not is_batch_private_object(normalized)
        and normalized.lower().endswith(BATCH_PUBLIC_SUFFIXES)
    ) or (
        normalized.startswith(PLUGIN_PUBLIC_PREFIX)
        and normalized.lower().endswith(PLUGIN_PUBLIC_SUFFIXES)
    ) or (
        normalized.startswith(SPIN_PUBLIC_PREFIX)
        and normalized.lower().endswith(SPIN_PUBLIC_SUFFIXES)
    )


def storage_for_relative(relative: str) -> Storage:
    if is_public_media_path(relative):
        return get_public_storage()
    return get_private_storage()


def open_stored_file(storage_path: str) -> FileResponse:
    relative = media_relative_path(storage_path)
    if relative is None:
        raise Http404("File not found.")

    candidates: list[Storage] = [storage_for_relative(relative)]
    primary = candidates[0]
    if primary is not default_storage:
        candidates.append(default_storage)

    handle = None
    for storage in candidates:
        try:
            exists = storage.exists(relative)
        except (OSError, SuspiciousFileOperation, ValueError):
            continue
        if not exists:
            continue
        try:
            handle = storage.open(relative, "rb")
            break
        except (OSError, SuspiciousFileOperation, ValueError, FileNotFoundError):
            continue

    if handle is None:
        raise Http404("File not found.")

    filename = Path(relative).name
    return FileResponse(handle, as_attachment=True, filename=filename)


def private_r2_object_exists(relative: str) -> bool:
    if not getattr(settings, "R2_ENABLED", False):
        return False
    try:
        return bool(
            call_with_storage_retries(lambda: get_private_storage().exists(relative))
        )
    except (OSError, SuspiciousFileOperation, ValueError, BotoCoreError, ClientError):
        return False


def local_object_exists(relative: str) -> bool:
    try:
        return bool(default_storage.exists(relative))
    except (OSError, SuspiciousFileOperation, ValueError):
        return False


def private_object_exists(storage_path: str) -> bool:
    """True when a private package key exists on R2 and/or local MEDIA."""
    relative = media_relative_path(storage_path)
    if relative is None:
        return False
    if private_r2_object_exists(relative):
        return True
    return local_object_exists(relative)


def package_object_exists(storage_path: str) -> bool:
    """A package key exists: free models' and free plugins' zips in the public bucket, the
    rest private."""
    if not (is_free_model_path(storage_path) or is_free_plugin_path(storage_path)):
        return private_object_exists(storage_path)
    relative = media_relative_path(storage_path)
    try:
        return bool(call_with_storage_retries(lambda: get_public_storage().exists(relative)))
    except (OSError, SuspiciousFileOperation, ValueError, BotoCoreError, ClientError):
        return False


def resolve_private_download(
    storage_path: str,
    *,
    file_name: str,
) -> FileResponse | dict[str, Any]:
    """Prefer short-lived R2 signed JSON; stream via FileResponse for local/dev."""
    relative = media_relative_path(storage_path)
    if relative is None:
        raise PrivateFileNotFound()

    use_signed = private_r2_object_exists(relative)
    if not use_signed and not local_object_exists(relative):
        raise PrivateFileNotFound()

    if use_signed:
        try:
            download_url = call_with_storage_retries(
                lambda: generate_private_presigned_url(relative, file_name=file_name)
            )
        except (BotoCoreError, ClientError, OSError, ValueError, RuntimeError):
            logger.exception("r2_presign_failed key=%s", relative)
            raise PrivateFileNotFound() from None
        return {
            "download_url": download_url,
            "expires_in": signed_url_expiry_seconds(),
            "file_name": file_name,
        }

    try:
        response = open_stored_file(storage_path)
    except Http404 as exc:
        raise PrivateFileNotFound() from exc
    response["Content-Disposition"] = (
        f'attachment; filename="{content_disposition_filename(file_name)}"'
    )
    return response


def serve_public_media(request: HttpRequest, path: str) -> HttpResponse:
    """DEBUG-only static media handler that refuses private prefixes."""
    if not settings.DEBUG:
        raise Http404()
    if ".." in path or path.startswith(("/", "\\")) or not is_public_media_path(path):
        raise Http404()
    return serve(request, path, document_root=settings.MEDIA_ROOT)
