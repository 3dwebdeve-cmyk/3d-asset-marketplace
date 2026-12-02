"""Check reference files from the contact form before they are emailed to the team.

There is no virus scanner on purpose, so these checks catch what can be seen without one: a file
must really be the kind its name says and must not be a program; a PDF must not carry scripts or
hidden files; a ZIP must not hide programs, scripts, other archives or password-locked files,
and must not unpack to something huge.
"""

from __future__ import annotations

import re
import zlib
from pathlib import Path, PurePosixPath
from zipfile import BadZipFile, ZipFile

from django.core.files.uploadedfile import UploadedFile

ALLOWED_EXTENSIONS = {
    ".png", ".jpg", ".jpeg", ".webp", ".gif", ".pdf", ".obj", ".fbx", ".glb", ".gltf", ".blend",
    ".stl", ".step", ".stp", ".iges", ".igs", ".zip",
}
# How each type with a fixed signature starts. Text formats (OBJ, glTF, STEP, IGES, ASCII FBX and
# STL) and binary STL have none, so for them only the program check applies.
_SIGNATURES = {
    ".png": (b"\x89PNG\r\n\x1a\n",),
    ".jpg": (b"\xff\xd8\xff",),
    ".jpeg": (b"\xff\xd8\xff",),
    ".gif": (b"GIF87a", b"GIF89a"),
    ".webp": (b"RIFF",),
    ".glb": (b"glTF",),
    ".zip": (b"PK\x03\x04", b"PK\x05\x06"),
    ".blend": (b"BLENDER", b"\x28\xb5\x2f\xfd", b"\x1f\x8b"),  # plain, zstd or gzip
}
# Windows, Linux and Mac programs, and Java classes.
_PROGRAM_STARTS = (b"MZ", b"\x7fELF", b"\xca\xfe\xba\xbe", b"\xcf\xfa\xed\xfe", b"\xce\xfa\xed\xfe")
_PDF_ACTIVE = re.compile(rb"/(JavaScript|JS|Launch|EmbeddedFile)\b")
_PDF_NAME_ESCAPE = re.compile(rb"#([0-9A-Fa-f]{2})")
# A ZIP, RAR, 7z or CAB archive, whatever its member is called.
_ARCHIVE_STARTS = (b"PK\x03\x04", b"PK\x05\x06", b"Rar!\x1a\x07", b"7z\xbc\xaf\x27\x1c", b"MSCF")
_RISKY_IN_ZIP = {
    # Programs and scripts that run when opened.
    ".exe", ".dll", ".com", ".bat", ".cmd", ".scr", ".pif", ".msi", ".msp", ".ps1", ".psm1",
    ".vbs", ".vbe", ".js", ".jse", ".wsf", ".wsh", ".hta", ".lnk", ".url", ".jar", ".reg",
    ".cpl", ".scf", ".chm", ".sh", ".bash", ".command", ".app", ".apk", ".docm", ".xlsm", ".pptm",
    ".py", ".pyw", ".pyc", ".rb", ".pl", ".php", ".msc", ".gadget", ".dmg", ".pkg", ".deb", ".rpm",
    # Archives and disk images, which these checks cannot look inside.
    ".zip", ".rar", ".7z", ".tar", ".gz", ".tgz", ".bz2", ".xz", ".cab", ".iso", ".img", ".vhd",
    ".vhdx",
}
ZIP_MAX_ENTRIES = 500
ZIP_MAX_UNPACKED_BYTES = 200 * 1024 * 1024


def attachment_problem(file: UploadedFile) -> str | None:
    """What is wrong with one uploaded file, or None. Leaves the file at its start."""
    name = Path(file.name or "").name
    extension = Path(name).suffix.lower()
    try:
        file.seek(0)
        head = file.read(1024)
        if head.startswith(_PROGRAM_STARTS):
            return f"“{name}” is a program, which can't be sent."
        if not _has_signature(extension, head):
            return f"“{name}” is not really a {extension[1:].upper()} file."
        if extension == ".pdf":
            file.seek(0)
            if _pdf_is_active(file.read()):
                return f"“{name}” contains scripts or attached files. Please send a plain PDF."
        if extension == ".zip":
            file.seek(0)
            problem = _zip_problem(file)
            return f"“{name}” {problem}" if problem else None
        return None
    finally:
        file.seek(0)


def _has_signature(extension: str, head: bytes) -> bool:
    if extension == ".pdf":
        return b"%PDF-" in head  # the header may follow a few junk bytes
    if extension == ".webp" and head[8:12] != b"WEBP":
        return False
    starts = _SIGNATURES.get(extension)
    return starts is None or head.startswith(starts)


def _pdf_is_active(data: bytes) -> bool:
    """Scripts, launch actions or attached files, also when a name is written with #xx escapes
    (/J#61vaScript). Scripts inside compressed object streams are not seen: that needs a scanner."""
    return bool(_PDF_ACTIVE.search(_PDF_NAME_ESCAPE.sub(lambda m: bytes([int(m.group(1), 16)]), data)))


def _zip_problem(file: UploadedFile) -> str | None:
    try:
        with ZipFile(file) as archive:
            entries = archive.infolist()
            if len(entries) > ZIP_MAX_ENTRIES:
                return "has too many files."
            unpacked = 0
            for entry in entries:
                path = PurePosixPath(entry.filename.replace("\\", "/"))
                if entry.flag_bits & 0x1:
                    return "is password-protected. Please send it without a password."
                if path.is_absolute() or ".." in path.parts or (path.parts and ":" in path.parts[0]):
                    return "has files with unsafe folder names."
                if (entry.external_attr >> 16) & 0o170000 == 0o120000:
                    return "contains shortcuts (symbolic links), which can't be sent."
                if path.suffix.lower() in _RISKY_IN_ZIP:
                    return f"contains {path.name}. Programs, scripts and archives inside a ZIP can't be sent."
                # Python stops reading at the size the entry declares, so a forged small size
                # would hide a bomb. Compressed data never needs much more room than it unpacks to.
                if entry.compress_size > entry.file_size + entry.file_size // 50 + 1024:
                    return f"has a file ({path.name}) whose sizes do not add up."
                is_pdf = path.suffix.lower() == ".pdf"
                pdf_data = bytearray()
                with archive.open(entry) as member:
                    chunk = member.read(64 * 1024)
                    if chunk.startswith(_PROGRAM_STARTS):
                        return f"contains a program ({path.name}), which can't be sent."
                    if chunk.startswith(_ARCHIVE_STARTS):
                        return f"contains another archive ({path.name}). Please put all files in one ZIP."
                    while chunk:
                        unpacked += len(chunk)
                        if unpacked > ZIP_MAX_UNPACKED_BYTES:
                            return "is too large when unpacked."
                        if is_pdf:
                            pdf_data += chunk
                        chunk = member.read(64 * 1024)
                if is_pdf and _pdf_is_active(bytes(pdf_data)):
                    return f"contains {path.name}, which has scripts or attached files. Please send a plain PDF."
    except (BadZipFile, zlib.error, RuntimeError, NotImplementedError, EOFError):
        return "is not a valid ZIP file."
    return None
