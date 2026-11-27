"""OIDC / OAuth 2.0 Single Sign-On (SSO) Service for Customer Role.

Implements Authorization Code Flow with PKCE (S256), single-use CSPRNG state & nonce,
strict redirect_uri allowlist validation, JWKS ID-token signature/issuer/audience verification,
and Customer-only account linking.
"""

import base64
import hashlib
import hmac
import secrets
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urlencode
import httpx
import jwt
from jwt import PyJWKClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings
from app.core.exceptions import (
    ForbiddenException,
    UnauthorizedException,
    ValidationException,
)
from app.core.jwt import create_access_token
from app.core.logging import get_logger
from app.core.security import generate_opaque_token, hash_password, hash_token
from app.core.ssrf import validate_outbound_url
from app.modules.authentication.models import RefreshToken, User
from app.modules.authentication.repository import AuthenticationRepository
from app.modules.authentication.schemas import TokenResponse, UserResponse
from app.modules.roles.models import Role

logger = get_logger("control_tower.sso")

# Disabled for now: "microsoft", "github"
SUPPORTED_SSO_PROVIDERS = ("google",)
ALLOWED_OIDC_ALGORITHMS = ["RS256"]


@dataclass
class SsoPendingState:
    provider: str
    redirect_uri: str
    code_verifier: str
    nonce: str
    expires_at: datetime


# Single-use server-side state store keyed by CSPRNG state token
_SSO_STATE_STORE: Dict[str, SsoPendingState] = {}


def _purge_expired_states(now: datetime) -> None:
    expired = [k for k, v in _SSO_STATE_STORE.items() if v.expires_at <= now]
    for k in expired:
        _SSO_STATE_STORE.pop(k, None)


def generate_pkce_pair() -> Tuple[str, str]:
    """Generate RFC 7636 PKCE code_verifier and S256 code_challenge."""
    verifier = secrets.token_urlsafe(64)
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    challenge = base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii")
    return verifier, challenge


def _get_allowed_redirect_uris(settings: Settings) -> List[str]:
    raw = settings.SSO_ALLOWED_REDIRECT_URIS
    if isinstance(raw, list):
        return [u.strip() for u in raw if u and u.strip()]
    return [u.strip() for u in str(raw).split(",") if u.strip()]


def validate_redirect_uri(redirect_uri: str, settings: Settings) -> str:
    """Enforce exact-match redirect_uri against configured allowlist."""
    cleaned = (redirect_uri or "").strip()
    allowed = _get_allowed_redirect_uris(settings)
    if cleaned not in allowed:
        raise ValidationException("Untrusted or unregistered SSO redirect_uri.")
    return cleaned


def get_provider_config(provider: str, settings: Settings) -> Dict[str, Any]:
    """Return OAuth2/OIDC endpoints and client configuration for a supported provider."""
    p = (provider or "").strip().lower()
    if p not in SUPPORTED_SSO_PROVIDERS:
        raise ValidationException(f"Unsupported SSO provider '{provider}'.")

    if p == "google":
        return {
            "provider": "google",
            "display_name": "Google",
            "protocol": "oidc",
            "client_id": settings.SSO_GOOGLE_CLIENT_ID.strip(),
            "client_secret": settings.SSO_GOOGLE_CLIENT_SECRET.strip(),
            "auth_url": "https://accounts.google.com/o/oauth2/v2/auth",
            "token_url": "https://oauth2.googleapis.com/token",
            "jwks_url": "https://www.googleapis.com/oauth2/v3/certs",
            "scopes": "openid email profile",
            "issuers": ("https://accounts.google.com", "accounts.google.com"),
        }

    if p == "microsoft":
        tenant = (settings.SSO_MICROSOFT_TENANT_ID or "common").strip()
        return {
            "provider": "microsoft",
            "display_name": "Microsoft",
            "protocol": "oidc",
            "tenant": tenant,
            "client_id": settings.SSO_MICROSOFT_CLIENT_ID.strip(),
            "client_secret": settings.SSO_MICROSOFT_CLIENT_SECRET.strip(),
            "auth_url": f"https://login.microsoftonline.com/{tenant}/oauth2/v2.0/authorize",
            "token_url": f"https://login.microsoftonline.com/{tenant}/oauth2/v2.0/token",
            "jwks_url": f"https://login.microsoftonline.com/{tenant}/discovery/v2.0/keys",
            "scopes": "openid email profile",
        }

    return {
        "provider": "github",
        "display_name": "GitHub",
        "protocol": "oauth2",
        "client_id": settings.SSO_GITHUB_CLIENT_ID.strip(),
        "client_secret": settings.SSO_GITHUB_CLIENT_SECRET.strip(),
        "auth_url": "https://github.com/login/oauth/authorize",
        "token_url": "https://github.com/login/oauth/access_token",
        "userinfo_url": "https://api.github.com/user",
        "emails_url": "https://api.github.com/user/emails",
        "scopes": "read:user user:email",
    }


def list_sso_providers(settings: Optional[Settings] = None) -> List[Dict[str, Any]]:
    """List available Customer SSO providers and whether credentials are configured."""
    cfg = settings or get_settings()
    items = []
    for name in SUPPORTED_SSO_PROVIDERS:
        p_cfg = get_provider_config(name, cfg)
        items.append(
            {
                "provider": name,
                "display_name": p_cfg["display_name"],
                "protocol": p_cfg["protocol"],
                "configured": bool(p_cfg["client_id"] and p_cfg["client_secret"]),
                "role_scope": "Customer",
            }
        )
    return items


def build_authorization_url(
    provider: str,
    redirect_uri: str,
    settings: Optional[Settings] = None,
) -> Tuple[str, str]:
    """Create PKCE/state/nonce transaction and build IdP authorization URL."""
    cfg = settings or get_settings()
    p_cfg = get_provider_config(provider, cfg)
    if not p_cfg["client_id"] or not p_cfg["client_secret"]:
        raise ValidationException(
            f"{p_cfg['display_name']} SSO is not configured on this server. "
            f"Configure SSO_{provider.upper()}_CLIENT_ID and SSO_{provider.upper()}_CLIENT_SECRET."
        )

    safe_redirect = validate_redirect_uri(redirect_uri, cfg)
    now = datetime.now(timezone.utc)
    _purge_expired_states(now)

    state = secrets.token_urlsafe(32)
    nonce = secrets.token_urlsafe(32)
    verifier, challenge = generate_pkce_pair()

    _SSO_STATE_STORE[state] = SsoPendingState(
        provider=p_cfg["provider"],
        redirect_uri=safe_redirect,
        code_verifier=verifier,
        nonce=nonce,
        expires_at=now + timedelta(seconds=cfg.SSO_STATE_TTL_SECONDS),
    )

    params: Dict[str, str] = {
        "client_id": p_cfg["client_id"],
        "redirect_uri": safe_redirect,
        "response_type": "code",
        "scope": p_cfg["scopes"],
        "state": state,
        "code_challenge": challenge,
        "code_challenge_method": "S256",
    }
    if p_cfg["protocol"] == "oidc":
        params["nonce"] = nonce
        if p_cfg["provider"] == "google":
            params["prompt"] = "select_account"

    auth_url = f"{p_cfg['auth_url']}?{urlencode(params)}"
    return auth_url, state


def verify_oidc_id_token(
    id_token: str,
    provider_cfg: Dict[str, Any],
    expected_nonce: str,
    signing_key: Optional[Any] = None,
) -> Dict[str, Any]:
    """Cryptographically verify OIDC ID token signature, issuer, audience, exp, and nonce."""
    if not id_token:
        raise UnauthorizedException("Identity provider did not return an ID token.")

    try:
        if signing_key is None:
            jwks_url = validate_outbound_url(provider_cfg["jwks_url"], allow_private_dev=False)
            jwk_client = PyJWKClient(jwks_url)
            signing_key = jwk_client.get_signing_key_from_jwt(id_token).key

        claims = jwt.decode(
            id_token,
            signing_key,
            algorithms=ALLOWED_OIDC_ALGORITHMS,
            audience=provider_cfg["client_id"],
            leeway=0,
            options={
                "verify_iss": False,  # Verified explicitly below for multi-tenant support
                "require": ["exp", "iat", "sub", "aud", "iss"],
            },
        )
    except Exception as exc:
        raise UnauthorizedException(f"Invalid OIDC ID token: {exc}")

    # Validate issuer strictly
    iss = str(claims.get("iss") or "")
    if provider_cfg["provider"] == "google":
        if iss not in provider_cfg["issuers"]:
            raise UnauthorizedException("Untrusted Google OIDC issuer.")
        if claims.get("email_verified") is not True:
            raise UnauthorizedException("Google account email must be verified.")
    elif provider_cfg["provider"] == "microsoft":
        tenant = provider_cfg.get("tenant", "common")
        tid = claims.get("tid")
        if tenant in ("common", "organizations", "consumers"):
            if not tid or iss != f"https://login.microsoftonline.com/{tid}/v2.0":
                raise UnauthorizedException("Untrusted Microsoft Entra ID issuer.")
        elif iss != f"https://login.microsoftonline.com/{tenant}/v2.0":
            raise UnauthorizedException("Microsoft Entra ID tenant issuer mismatch.")
        if claims.get("xms_edov") is False:
            raise UnauthorizedException("Microsoft account email must be verified.")

    # Constant-time nonce verification (replay protection)
    token_nonce = str(claims.get("nonce") or "")
    if not token_nonce or not hmac.compare_digest(token_nonce, expected_nonce):
        raise UnauthorizedException("OIDC nonce validation failed.")

    email = (claims.get("email") or claims.get("preferred_username") or "").strip().lower()
    if not email or "@" not in email:
        raise UnauthorizedException("OIDC token did not provide a valid verified email.")

    return {
        "email": email,
        "full_name": (claims.get("name") or email.split("@")[0]).strip(),
        "sub": str(claims.get("sub")),
    }


async def exchange_code_with_provider(
    provider_cfg: Dict[str, Any],
    code: str,
    redirect_uri: str,
    code_verifier: str,
    nonce: str,
    transport: Optional[httpx.AsyncBaseTransport] = None,
) -> Dict[str, Any]:
    """Exchange authorization code + PKCE verifier with external IdP and verify identity."""
    token_url = validate_outbound_url(provider_cfg["token_url"], allow_private_dev=False)

    form_data = {
        "client_id": provider_cfg["client_id"],
        "client_secret": provider_cfg["client_secret"],
        "code": code,
        "redirect_uri": redirect_uri,
        "grant_type": "authorization_code",
        "code_verifier": code_verifier,
    }
    headers = {"Accept": "application/json"}

    async with httpx.AsyncClient(timeout=10.0, follow_redirects=False, transport=transport) as client:
        token_res = await client.post(token_url, data=form_data, headers=headers)
        if token_res.status_code != 200:
            raise UnauthorizedException("SSO authorization code exchange failed.")
        token_json = token_res.json()

        if provider_cfg["protocol"] == "oidc":
            return verify_oidc_id_token(
                id_token=token_json.get("id_token", ""),
                provider_cfg=provider_cfg,
                expected_nonce=nonce,
            )

        # GitHub OAuth2 user + verified primary email lookup
        access_token = token_json.get("access_token")
        if not access_token:
            raise UnauthorizedException("GitHub did not return an access token.")

        gh_headers = {
            "Authorization": f"Bearer {access_token}",
            "Accept": "application/vnd.github+json",
        }
        user_url = validate_outbound_url(provider_cfg["userinfo_url"], allow_private_dev=False)
        emails_url = validate_outbound_url(provider_cfg["emails_url"], allow_private_dev=False)

        user_res = await client.get(user_url, headers=gh_headers)
        emails_res = await client.get(emails_url, headers=gh_headers)
        if user_res.status_code != 200 or emails_res.status_code != 200:
            raise UnauthorizedException("Failed to fetch verified profile from GitHub.")

        gh_user = user_res.json()
        gh_emails = emails_res.json()
        verified_primary = next(
            (e for e in gh_emails if e.get("primary") is True and e.get("verified") is True),
            None,
        )
        if not verified_primary or not verified_primary.get("email"):
            raise UnauthorizedException("GitHub account must have a verified primary email address.")

        email = verified_primary["email"].strip().lower()
        return {
            "email": email,
            "full_name": (gh_user.get("name") or gh_user.get("login") or email.split("@")[0]).strip(),
            "sub": str(gh_user.get("id")),
        }


async def complete_customer_sso_login(
    session: AsyncSession,
    provider: str,
    code: str,
    state: str,
    redirect_uri: str,
    settings: Optional[Settings] = None,
    verified_identity_override: Optional[Dict[str, Any]] = None,
) -> Tuple[TokenResponse, str]:
    """Consume single-use state, verify IdP identity, link/provision Customer user, and issue tokens."""
    cfg = settings or get_settings()
    p_cfg = get_provider_config(provider, cfg)

    # Consume state (single-use)
    pending = _SSO_STATE_STORE.pop(state, None)
    now = datetime.now(timezone.utc)
    if not pending:
        raise UnauthorizedException("Invalid or already-consumed SSO state.")
    if pending.expires_at <= now:
        raise UnauthorizedException("SSO login session expired. Please try again.")
    if pending.provider != p_cfg["provider"]:
        raise ForbiddenException("SSO provider mismatch for state token.")
    if pending.redirect_uri != (redirect_uri or "").strip():
        raise ForbiddenException("SSO redirect_uri mismatch.")

    if verified_identity_override is not None:
        identity = verified_identity_override
    else:
        identity = await exchange_code_with_provider(
            provider_cfg=p_cfg,
            code=code,
            redirect_uri=pending.redirect_uri,
            code_verifier=pending.code_verifier,
            nonce=pending.nonce,
        )

    clean_email = identity["email"].strip().lower()
    clean_name = identity["full_name"].strip() or clean_email.split("@")[0]

    # Lookup Customer role
    role_res = await session.execute(select(Role).where(Role.name == "Customer"))
    customer_role = role_res.scalar_one_or_none()
    if not customer_role:
        customer_role = Role(name="Customer", description="External shipper / customer portal user")
        session.add(customer_role)
        await session.flush()

    repo = AuthenticationRepository(session)
    user = await repo.get_user_by_email(clean_email)

    if user is not None:
        if not user.is_active:
            raise UnauthorizedException("User account is inactive. Please contact support.")

        existing_roles = {r.name for r in user.roles}
        non_customer_roles = existing_roles - {"Customer"}
        if non_customer_roles:
            logger.warning(
                "Blocked SSO login for non-Customer account %s (roles=%s)",
                clean_email,
                sorted(existing_roles),
            )
            raise ForbiddenException(
                "SSO login is restricted to Customer accounts. Please sign in with your corporate credentials."
            )

        if "Customer" not in existing_roles:
            user.roles.append(customer_role)
        user.is_verified = True
        await session.flush()
    else:
        user = User(
            email=clean_email,
            hashed_password=hash_password(generate_opaque_token(48)),
            full_name=clean_name,
            is_active=True,
            is_verified=True,
            roles=[customer_role],
        )
        session.add(user)
        await session.flush()

    role_names = [r.name for r in user.roles] or ["Customer"]
    access_token = create_access_token(user_id=user.id, email=user.email, roles=role_names)

    raw_refresh = generate_opaque_token(48)
    refresh_record = RefreshToken(
        user_id=user.id,
        token_hash=hash_token(raw_refresh),
        expires_at=now + timedelta(days=cfg.REFRESH_TOKEN_EXPIRE_DAYS),
    )
    await repo.create_refresh_token(refresh_record)
    await session.commit()

    user_resp = UserResponse(
        id=user.id,
        email=user.email,
        full_name=user.full_name,
        is_active=user.is_active,
        is_verified=user.is_verified,
        roles=role_names,
        created_at=user.created_at,
    )
    token_resp = TokenResponse(
        access_token=access_token,
        token_type="Bearer",
        expires_in=cfg.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        user=user_resp,
    )
    return token_resp, raw_refresh
