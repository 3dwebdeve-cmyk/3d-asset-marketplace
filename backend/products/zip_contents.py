"""What a package zip holds, read from the list of files every zip carries at its end.

A zip ends with its "central directory": the name and size of every file inside. Python's
``zipfile`` reads only that part (and the short record that points to it) to list the files,
so for a zip on R2 the reader below fetches just the byte ranges ``zipfile`` asks for: a few
kilobytes, never the whole download. Nothing is unzipped.

The files are then sorted by name, the same way the Model ID Tool builds its zips: model files
by format (.max, .fbx ...), images in a folder with "render" in its name are renders, and every
other image is a texture.
"""

from __future__ import annotations

import io
import logging
import zipfile
from collections import Counter
from collections.abc import Iterable
from pathlib import PurePosixPath
from typing import Any

from botocore.exceptions import BotoCoreError, ClientError
from django.conf import settings
from django.core.exceptions import SuspiciousFileOperation
from django.core.files.storage import default_storage

from config.media import is_public_media_path, media_relative_path
from config.storages import call_with_storage_retries, private_s3_client
from products.models import ProductFile

logger = logging.getLogger("products.zip_contents")

# Model files, in the order a summary lists them; any other model format follows, A to Z.
MODEL_EXTENSIONS: tuple[str, ...] = (
    "max", "fbx", "obj", "blend", "c4d", "ma", "mb", "3ds", "glb", "gltf", "usd", "usda", "usdc",
    "usdz", "stl", "dae", "skp", "ply", "abc", "3dm", "lwo", "x3d", "dxf", "ztl", "uasset",
    "unitypackage",
)
IMAGE_EXTENSIONS = frozenset(
    {"png", "jpg", "jpeg", "tga", "tif", "tiff", "exr", "hdr", "bmp", "psd", "dds", "webp"}
)
# How a format is written: .jpeg and .jpg are both JPG, .tif and .tiff both TIFF.
_FORMAT_NAMES = {"jpeg": "JPG", "tif": "TIFF"}
RENDER_WORD = "render"  # "Rendered Outputs", "RENDERS" ... (the Model ID Tool's rule)
# Operating-system clutter: never counted.
_JUNK_NAMES = frozenset({"thumbs.db", "desktop.ini", ".ds_store"})

# Reading stops past this many bytes: a zip's file list is a few kilobytes, so a reader that
# goes further is reading a broken or hostile zip, not its list.
MAX_BYTES_READ = 16 * 1024 * 1024
_CHUNK = 64 * 1024

class ZipReadLimitError(Exception):
    """The reader went past MAX_BYTES_READ. Not an OSError: zipfile would hide that one as
    "not a zip file"."""


SCAN_ERRORS = (
    ZipReadLimitError,
    OSError,
    ValueError,
    zipfile.BadZipFile,
    zipfile.LargeZipFile,
    SuspiciousFileOperation,
    BotoCoreError,
    ClientError,
    KeyError,
)


def _format_name(extension: str) -> str:
    return _FORMAT_NAMES.get(extension, extension.upper())


def summarize(names: Iterable[str]) -> dict[str, Any]:
    """Sort a zip's file names into model files (per format), textures and renders."""
    models: Counter[str] = Counter()
    textures = 0
    renders = 0
    texture_formats: set[str] = set()
    for name in names:
        path = PurePosixPath(name.replace("\\", "/"))
        if name.endswith(("/", "\\")) or not path.name or path.name.casefold() in _JUNK_NAMES:
            continue  # a folder entry, or clutter
        extension = path.suffix.lower().lstrip(".")
        if extension in MODEL_EXTENSIONS:
            models[extension] += 1
        elif extension in IMAGE_EXTENSIONS:
            if any(RENDER_WORD in folder.casefold() for folder in path.parts[:-1]):
                renders += 1
            else:
                textures += 1
                texture_formats.add(_format_name(extension))
    ordered = sorted(models, key=MODEL_EXTENSIONS.index)
    return {
        "models": {_format_name(extension): models[extension] for extension in ordered},
        "textures": textures,
        "texture_formats": sorted(texture_formats),
        "renders": renders,
    }


class _RangeReader(io.RawIOBase):
    """A read-only, seekable file over one R2 object: each read fetches only that byte range."""

    def __init__(self, client: Any, bucket: str, key: str, size: int) -> None:
        super().__init__()
        self._client = client
        self._bucket = bucket
        self._key = key
        self._size = size
        self._position = 0
        self._bytes_read = 0

    def readable(self) -> bool:
        return True

    def seekable(self) -> bool:
        return True

    def tell(self) -> int:
        return self._position

    def seek(self, offset: int, whence: int = io.SEEK_SET) -> int:
        base = {io.SEEK_SET: 0, io.SEEK_CUR: self._position, io.SEEK_END: self._size}[whence]
        position = base + offset
        if position < 0:
            raise ValueError("negative seek position")
        self._position = position
        return position

    def readinto(self, buffer: Any) -> int:
        if self._position >= self._size or len(buffer) == 0:
            return 0
        end = min(self._position + len(buffer), self._size) - 1
        if self._bytes_read + (end - self._position + 1) > MAX_BYTES_READ:
            raise ZipReadLimitError(f"read more than {MAX_BYTES_READ} bytes of {self._key}")
        start = self._position
        data = call_with_storage_retries(
            lambda: self._client.get_object(
                Bucket=self._bucket, Key=self._key, Range=f"bytes={start}-{end}"
            )["Body"].read()
        )
        count = len(data)
        buffer[:count] = data
        self._position += count
        self._bytes_read += count
        return count


def _open_on_r2(relative: str) -> io.BufferedReader:
    bucket = str(
        settings.R2_PUBLIC_BUCKET if is_public_media_path(relative) else settings.R2_PRIVATE_BUCKET
    )
    client = private_s3_client()
    head = call_with_storage_retries(lambda: client.head_object(Bucket=bucket, Key=relative))
    raw = _RangeReader(client, bucket, relative, int(head["ContentLength"]))
    return io.BufferedReader(raw, buffer_size=_CHUNK)


def read_zip_names(storage_path: str) -> list[str]:
    """The names of the files in a stored zip. Raises one of SCAN_ERRORS when it cannot."""
    relative = media_relative_path(storage_path)
    if relative is None:
        raise ValueError("not a stored file path")
    if getattr(settings, "R2_ENABLED", False):
        handle = _open_on_r2(relative)
    else:
        handle = default_storage.open(relative, "rb")
    with handle, zipfile.ZipFile(handle) as archive:
        return archive.namelist()


def scan_package(row: ProductFile) -> bool:
    """Read a package's zip and store what it holds on the row. False when the zip could not
    be read; the row then keeps what it had."""
    try:
        names = read_zip_names(row.storage_path)
    except SCAN_ERRORS as exc:
        logger.warning(
            "package_contents_unread file_id=%s kind=%s error=%s",
            row.pk,
            row.package_kind,
            exc.__class__.__name__,
        )
        return False
    contents = summarize(names)
    # A plain update: the contents are no price change, and the row's other fields stay as they are.
    ProductFile.objects.filter(pk=row.pk).update(contents=contents)
    row.contents = contents
    return True
