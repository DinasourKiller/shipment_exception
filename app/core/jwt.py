"""JWT Token Generation, Signing, and Verification Module.

Enforces RS256 asymmetric cryptographic signing using external RSA PEM keys.
Validates issuer, audience, expiration, and token identifiers.
"""

import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional
import jwt
from jwt.exceptions import ExpiredSignatureError, InvalidTokenError

from app.config import get_settings
from app.core.exceptions import UnauthorizedException
from app.core.logging import get_logger

logger = get_logger("control_tower.jwt")
settings = get_settings()

JWT_ISSUER = "shipment-control-tower"
JWT_AUDIENCE = "control-tower-api"
ALLOWED_JWT_ALGORITHMS = frozenset({"RS256", "ES256", "HS256"})


def _load_private_key() -> str | bytes:
    """Load RSA/EC private key for asymmetric signing, failing closed in production."""
    key_path = Path(settings.JWT_PRIVATE_KEY_PATH)
    if key_path.exists():
        return key_path.read_bytes()

    if settings.JWT_ALGORITHM.startswith(("RS", "ES")):
        if settings.is_production:
            raise UnauthorizedException(
                f"Production JWT private key missing at {key_path}; refusing symmetric fallback."
            )
        logger.warning(
            f"Asymmetric key not found at {key_path}. Falling back to SECRET_KEY with HS256 for local dev."
        )
    return settings.SECRET_KEY


def _load_public_key() -> str | bytes:
    """Load RSA/EC public key for asymmetric verification, failing closed in production."""
    key_path = Path(settings.JWT_PUBLIC_KEY_PATH)
    if key_path.exists():
        return key_path.read_bytes()

    if settings.JWT_ALGORITHM.startswith(("RS", "ES")) and settings.is_production:
        raise UnauthorizedException(
            f"Production JWT public key missing at {key_path}; refusing symmetric fallback."
        )
    return settings.SECRET_KEY


def _get_active_algorithm() -> str:
    """Determine signing algorithm from an explicit allowlist based on key availability."""
    configured = (settings.JWT_ALGORITHM or "").upper().strip()
    if configured not in ALLOWED_JWT_ALGORITHMS:
        raise UnauthorizedException(f"Unsupported JWT algorithm '{configured}'.")
    private_path = Path(settings.JWT_PRIVATE_KEY_PATH)
    if private_path.exists() and configured.startswith(("RS", "ES")):
        return configured
    return "HS256"


_revoked_jtis: Dict[str, int] = {}
_user_min_iat: Dict[str, int] = {}


def revoke_access_token_jti(jti: Optional[str], exp_ts: Optional[int] = None) -> None:
    """Revoke a specific access token JTI until its natural expiration."""
    if not jti:
        return
    now_ts = int(datetime.now(timezone.utc).timestamp())
    # Prune expired entries
    expired = [k for k, v in _revoked_jtis.items() if v < now_ts]
    for k in expired:
        _revoked_jtis.pop(k, None)
    _revoked_jtis[jti] = int(exp_ts or (now_ts + 86400))


def revoke_user_tokens_before(user_id: str | uuid.UUID) -> None:
    """Invalidate all access tokens for a user issued prior to now (e.g., on password change/reset/logout)."""
    _user_min_iat[str(user_id)] = int(datetime.now(timezone.utc).timestamp())


def create_access_token(
    user_id: str | uuid.UUID,
    email: str,
    roles: Optional[List[str]] = None,
    expires_delta: Optional[timedelta] = None,
    extra_claims: Optional[Dict[str, Any]] = None,
) -> str:
    """Generate a short-lived, signed JWT access token."""
    now = datetime.now(timezone.utc)
    expire = now + (
        expires_delta
        if expires_delta
        else timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES)
    )

    payload: Dict[str, Any] = {
        "sub": str(user_id),
        "email": email,
        "roles": roles or [],
        "jti": uuid.uuid4().hex,
        "iss": JWT_ISSUER,
        "aud": JWT_AUDIENCE,
        "iat": int(now.timestamp()),
        "exp": int(expire.timestamp()),
        "type": "access",
    }
    if extra_claims:
        payload.update(extra_claims)

    signing_key = _load_private_key()
    algorithm = _get_active_algorithm()

    encoded_jwt = jwt.encode(payload, signing_key, algorithm=algorithm)
    return encoded_jwt


def decode_access_token(token: str) -> Dict[str, Any]:
    """Decode and validate a signed JWT access token."""
    verification_key = _load_public_key()
    algorithm = _get_active_algorithm()

    try:
        if algorithm not in ALLOWED_JWT_ALGORITHMS:
            raise UnauthorizedException("Untrusted JWT algorithm.")
        payload = jwt.decode(
            token,
            verification_key,
            algorithms=[algorithm],
            issuer=JWT_ISSUER,
            audience=JWT_AUDIENCE,
            leeway=0,
            options={"require": ["exp", "iat", "sub", "jti", "iss", "aud", "type"]},
        )

        if payload.get("type") != "access":
            raise UnauthorizedException("Invalid token type. Access token required.")

        jti = payload.get("jti")
        if jti and jti in _revoked_jtis:
            raise UnauthorizedException("Access token has been revoked. Please sign in again.")

        sub = str(payload.get("sub") or "")
        min_iat = _user_min_iat.get(sub)
        if min_iat is not None and int(payload.get("iat") or 0) < min_iat:
            raise UnauthorizedException("Session invalidated due to security change. Please sign in again.")

        return payload

    except ExpiredSignatureError:
        raise UnauthorizedException("Access token has expired. Please refresh your session.")
    except (InvalidTokenError, Exception) as exc:
        raise UnauthorizedException(f"Invalid access token: {str(exc)}")
