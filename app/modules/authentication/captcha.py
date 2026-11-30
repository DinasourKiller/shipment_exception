"""Server-side SVG CAPTCHA generator & single-use verifier for sensitive auth actions."""

from datetime import datetime, timedelta, timezone
import secrets
from typing import Dict, Tuple
import urllib.parse
import uuid

from app.core.exceptions import ValidationException

_CAPTCHA_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
_CAPTCHA_TTL = timedelta(minutes=5)
_MAX_PENDING_CAPTCHAS = 1000

# In-memory store: captcha_id -> (code, user_id, expires_at)
_CAPTCHA_STORE: Dict[str, Tuple[str, uuid.UUID, datetime]] = {}


def _purge_expired(now: datetime) -> None:
    expired = [k for k, (_, _, exp) in _CAPTCHA_STORE.items() if exp <= now]
    for k in expired:
        _CAPTCHA_STORE.pop(k, None)
    if len(_CAPTCHA_STORE) > _MAX_PENDING_CAPTCHAS:
        for k in list(_CAPTCHA_STORE.keys())[: len(_CAPTCHA_STORE) - _MAX_PENDING_CAPTCHAS]:
            _CAPTCHA_STORE.pop(k, None)


def _render_svg(code: str) -> str:
    """Render a distorted SVG CAPTCHA image with interference lines."""
    palette = ["#0F172A", "#1E3A8A", "#065F46", "#7C2D12", "#4338CA"]
    chars_svg = []
    for idx, ch in enumerate(code):
        x = 22 + idx * 28 + secrets.randbelow(5) - 2
        y = 33 + secrets.randbelow(7) - 3
        rot = secrets.randbelow(29) - 14
        color = palette[secrets.randbelow(len(palette))]
        chars_svg.append(
            f'<text x="{x}" y="{y}" fill="{color}" font-family="monospace" '
            f'font-size="24" font-weight="800" transform="rotate({rot} {x} {y})">{ch}</text>'
        )

    lines_svg = []
    for _ in range(5):
        x1, y1 = secrets.randbelow(200), secrets.randbelow(50)
        x2, y2 = secrets.randbelow(200), secrets.randbelow(50)
        lines_svg.append(
            f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" '
            f'stroke="#94A3B8" stroke-width="1.3" stroke-opacity="0.65" />'
        )

    dots_svg = []
    for _ in range(18):
        cx, cy = secrets.randbelow(200), secrets.randbelow(50)
        dots_svg.append(f'<circle cx="{cx}" cy="{cy}" r="1.2" fill="#64748B" fill-opacity="0.45" />')

    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="50" viewBox="0 0 200 50">'
        '<rect width="200" height="50" rx="8" fill="#F8FAFC" />'
        f'{"".join(lines_svg)}{"".join(dots_svg)}{"".join(chars_svg)}'
        "</svg>"
    )
    return "data:image/svg+xml;utf8," + urllib.parse.quote(svg)


def generate_captcha(user_id: uuid.UUID) -> Tuple[str, str]:
    """Create a 6-character single-use CAPTCHA bound to user_id."""
    now = datetime.now(timezone.utc)
    _purge_expired(now)
    code = "".join(secrets.choice(_CAPTCHA_ALPHABET) for _ in range(6))
    captcha_id = secrets.token_urlsafe(16)
    _CAPTCHA_STORE[captcha_id] = (code, user_id, now + _CAPTCHA_TTL)
    return captcha_id, _render_svg(code)


def verify_captcha(captcha_id: str, answer: str, user_id: uuid.UUID) -> None:
    """Validate and consume a single-use CAPTCHA challenge."""
    now = datetime.now(timezone.utc)
    _purge_expired(now)
    entry = _CAPTCHA_STORE.pop((captcha_id or "").strip(), None)
    if not entry:
        raise ValidationException("CAPTCHA expired or invalid. Please refresh and try again.")
    expected_code, owner_id, expires_at = entry
    if owner_id != user_id or expires_at <= now:
        raise ValidationException("CAPTCHA expired or invalid. Please refresh and try again.")
    if (answer or "").strip().upper() != expected_code:
        raise ValidationException("Human verification CAPTCHA did not match. Please try again.")
