"""CSRF Origin/Referer Validation and Cookie Helpers."""

from typing import Iterable, Set
from urllib.parse import urlparse
from fastapi import Request

from app.core.exceptions import ForbiddenException


def validate_same_origin_request(request: Request, allowed_origins: Iterable[str]) -> None:
    """Validate Origin (or Referer) header against trusted origins for cookie-authenticated endpoints."""
    origin = request.headers.get("origin")
    referer = request.headers.get("referer")

    allowed_netlocs: Set[str] = set()
    for o in allowed_origins:
        parsed = urlparse(o.strip())
        if parsed.netloc:
            allowed_netlocs.add(parsed.netloc.lower())

    # Also allow the server's own Host header (same-origin requests)
    host_header = (request.headers.get("host") or "").strip().lower()
    if host_header:
        allowed_netlocs.add(host_header)

    candidate = origin or referer
    if not candidate:
        from app.config import get_settings
        if get_settings().is_production:
            raise ForbiddenException("CSRF validation failed: Origin or Referer header is required.")
        return

    parsed_candidate = urlparse(candidate)
    if parsed_candidate.scheme.lower() not in ("http", "https"):
        raise ForbiddenException("CSRF validation failed: invalid request origin scheme.")

    if parsed_candidate.netloc.lower() not in allowed_netlocs:
        raise ForbiddenException("CSRF validation failed: untrusted request origin.")
