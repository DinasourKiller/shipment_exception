"""Server-side File Upload, Download, Signature Validation, and CSV Sanitization Utilities."""

import os
import re
import uuid
from pathlib import Path
from typing import Dict, Iterable, Optional, Tuple

from app.core.exceptions import ValidationException

# Default isolated non-executable upload directory (outside static/web roots)
DEFAULT_ISOLATED_UPLOAD_DIR = Path(__file__).resolve().parents[2] / "storage" / "uploads"

MAX_UPLOAD_BYTES = 10 * 1024 * 1024  # 10 MB

# Allowed extensions -> expected magic byte prefixes
MAGIC_SIGNATURES: Dict[str, Tuple[bytes, ...]] = {
    ".pdf": (b"%PDF-",),
    ".png": (b"\x89PNG\r\n\x1a\n",),
    ".jpg": (b"\xff\xd8\xff",),
    ".jpeg": (b"\xff\xd8\xff",),
    ".gif": (b"GIF87a", b"GIF89a"),
    ".docx": (b"PK\x03\x04",),
    ".xlsx": (b"PK\x03\x04",),
}

# Executable / script / active-content signatures to reject
MALWARE_OR_ACTIVE_SIGNATURES: Tuple[bytes, ...] = (
    b"MZ",          # Windows PE / DLL / EXE
    b"\x7fELF",     # Linux ELF executable
    b"\xca\xfe\xba\xbe",  # Mach-O / Java class
    b"\xcf\xfa\xed\xfe",  # Mach-O 64-bit
    b"#!",          # Shell / script shebang
    b"<?php",       # PHP script
    b"<script",     # Embedded HTML/JS
)

_SAFE_FILENAME_RE = re.compile(r"[^A-Za-z0-9._-]")


def sanitize_filename(filename: str) -> str:
    """Strip directory traversal, null bytes, and unsafe characters from a filename."""
    if not filename or "\x00" in filename:
        raise ValidationException("Invalid filename.")
    base = os.path.basename(filename).strip()
    if not base or base in {".", ".."}:
        raise ValidationException("Invalid filename.")
    cleaned = _SAFE_FILENAME_RE.sub("_", base)
    if len(cleaned) > 180:
        stem, ext = os.path.splitext(cleaned)
        cleaned = f"{stem[:150]}{ext[:20]}"
    return cleaned


def scan_for_active_or_executable_content(content: bytes) -> None:
    """Reject executable binaries, scripts, and embedded active content."""
    if not content:
        raise ValidationException("Uploaded file is empty.")
    head = content[:512]
    head_lower = head.lower()
    for sig in MALWARE_OR_ACTIVE_SIGNATURES:
        if head.startswith(sig) or (sig in {b"<?php", b"<script"} and sig in head_lower):
            raise ValidationException("File rejected: executable or active script content is not permitted.")


def validate_uploaded_file(
    filename: str,
    content: bytes,
    allowed_extensions: Iterable[str] = (".pdf", ".png", ".jpg", ".jpeg"),
    max_size_bytes: int = MAX_UPLOAD_BYTES,
) -> Tuple[str, str]:
    """Validate filename, extension allowlist, size limit, magic bytes, and active-content scan.

    Returns:
        (sanitized_filename, normalized_extension)
    """
    safe_name = sanitize_filename(filename)
    _, ext = os.path.splitext(safe_name)
    ext_lower = ext.lower()

    allowed = {e.lower() for e in allowed_extensions}
    if ext_lower not in allowed:
        raise ValidationException(
            f"Unsupported file format '{ext_lower}'. Allowed formats: {', '.join(sorted(allowed))}."
        )

    if len(content) == 0:
        raise ValidationException("Uploaded file is empty.")
    if len(content) > max_size_bytes:
        raise ValidationException(
            f"File size exceeds maximum permitted limit of {max_size_bytes // (1024 * 1024)} MB."
        )

    scan_for_active_or_executable_content(content)

    expected_prefixes = MAGIC_SIGNATURES.get(ext_lower)
    if expected_prefixes and not any(content.startswith(prefix) for prefix in expected_prefixes):
        raise ValidationException(
            f"File signature does not match declared '{ext_lower}' format."
        )

    return safe_name, ext_lower


def save_isolated_upload(
    content: bytes,
    ext: str,
    storage_root: Optional[Path] = None,
) -> Path:
    """Store validated file in an isolated non-executable directory using a UUID filename."""
    root = (storage_root or DEFAULT_ISOLATED_UPLOAD_DIR).resolve()
    root.mkdir(parents=True, exist_ok=True)
    # Never use user-supplied filename on disk
    target = (root / f"{uuid.uuid4().hex}{ext}").resolve()
    if root not in target.parents:
        raise ValidationException("Invalid storage path.")
    target.write_bytes(content)
    try:
        os.chmod(target, 0o644)
    except OSError:
        pass
    return target


def sanitize_csv_cell(value: object) -> str:
    """Prevent CSV Formula Injection (DDE/spreadsheet execution) in exported cells."""
    if value is None:
        return ""
    text = str(value)
    if text and text[0] in ("=", "+", "-", "@", "\t", "\r"):
        return f"'{text}"
    return text
