"""Security regression tests for CSRF, CORS, SSRF, and session lifecycle."""

import uuid
import pytest
from httpx import AsyncClient
from sqlalchemy import delete, select

from app.common.constants import REFRESH_TOKEN_COOKIE_NAME
from app.config import Settings
from app.core.exceptions import ValidationException
from app.core.security import hash_password
from app.core.ssrf import validate_outbound_url
from app.database.connection import get_db_session
from app.integrations.base.http_client import ResilientHttpClient
from app.modules.authentication.models import RefreshToken, User
from app.modules.roles.models import Role, user_roles


# ---------------------------------------------------------------------------
# 1. CSRF Origin Validation Tests
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("endpoint", ["/api/v1/auth/refresh", "/api/v1/auth/logout"])
async def test_csrf_blocks_untrusted_origin_on_cookie_endpoints(async_client: AsyncClient, endpoint: str):
    """Cross-origin POSTs from untrusted origins to cookie-authenticated endpoints must return 403."""
    resp = await async_client.post(
        endpoint,
        headers={"Origin": "https://evil-attacker.example"},
    )
    assert resp.status_code == 403


async def test_csrf_allows_trusted_origin_on_refresh(async_client: AsyncClient):
    """Trusted origin passes CSRF check (reaches cookie validation -> 401 when no cookie)."""
    resp = await async_client.post(
        "/api/v1/auth/refresh",
        headers={"Origin": "http://localhost:3000"},
    )
    assert resp.status_code == 401


# ---------------------------------------------------------------------------
# 2. CORS Configuration Tests
# ---------------------------------------------------------------------------


async def test_cors_rejects_untrusted_origin_and_avoids_wildcards(async_client: AsyncClient):
    """CORS preflight must not echo untrusted origins or wildcard '*'."""
    evil_preflight = await async_client.options(
        "/api/v1/auth/login",
        headers={
            "Origin": "https://evil.example",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert evil_preflight.headers.get("access-control-allow-origin") is None

    trusted_preflight = await async_client.options(
        "/api/v1/auth/login",
        headers={
            "Origin": "http://localhost:3000",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert trusted_preflight.headers.get("access-control-allow-origin") == "http://localhost:3000"
    assert "*" not in (trusted_preflight.headers.get("access-control-allow-methods") or "")


def test_production_cors_rejects_wildcard_origin():
    """Production settings must reject wildcard '*' in ALLOWED_ORIGINS."""
    with pytest.raises(ValueError):
        Settings(
            ENVIRONMENT="production",
            SECRET_KEY="A" * 40,
            POSTGRES_PASSWORD="StrongProdPassword!2026",
            MENDIX_API_KEY="real-prod-mendix-api-key-123456",
            COOKIE_SECURE=True,
            ALLOWED_ORIGINS=["*"],
        )


# ---------------------------------------------------------------------------
# 3. SSRF & Outbound Destination Validation Tests
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "bad_url",
    [
        "http://169.254.169.254/latest/meta-data/",
        "http://metadata.google.internal/computeMetadata/v1/",
        "http://100.100.100.200/latest/meta-data/",
        "http://127.0.0.1:8000/health",
        "http://10.0.0.5:8080/admin",
        "http://192.168.1.1/",
        "file:///etc/passwd",
        "ftp://example.com/file",
    ],
)
def test_ssrf_blocks_metadata_private_and_non_http_urls(bad_url: str):
    """validate_outbound_url must block metadata IPs, private networks, and non-HTTP schemes."""
    with pytest.raises(ValidationException):
        validate_outbound_url(bad_url, allow_private_dev=False)


def test_http_client_blocks_metadata_and_disables_redirects():
    """ResilientHttpClient must block cloud metadata IPs and disable automatic redirects."""
    with pytest.raises(ValidationException):
        ResilientHttpClient(
            system_name="Test",
            base_url="http://169.254.169.254/latest/meta-data/",
        )

    client = ResilientHttpClient(system_name="Test", base_url="https://api.example.com")
    async_client = client._get_client()
    assert async_client.follow_redirects is False


# ---------------------------------------------------------------------------
# 4. Session Cookie Attributes & Logout Invalidation Tests
# ---------------------------------------------------------------------------


async def test_session_cookie_attributes_and_logout_invalidation(async_client: AsyncClient):
    """Verify HttpOnly, SameSite, Path cookie attributes and full revocation on logout."""
    email = f"session_sec_{uuid.uuid4().hex[:8]}@controltower.corp"
    try:
        async for session in get_db_session():
            role_res = await session.execute(select(Role).where(Role.name == "Carrier"))
            role = role_res.scalar_one_or_none()
            user = User(
                email=email,
                hashed_password=hash_password("SessionPass123!"),
                full_name="Session Test User",
                is_active=True,
                is_verified=True,
            )
            if role:
                user.roles = [role]
            session.add(user)
            await session.commit()

        login_resp = await async_client.post(
            "/api/v1/auth/login",
            json={"email": email, "password": "SessionPass123!"},
        )
        assert login_resp.status_code == 200
        set_cookie_hdr = login_resp.headers.get("set-cookie", "").lower()
        assert "httponly" in set_cookie_hdr
        assert "samesite=lax" in set_cookie_hdr
        assert "path=/api/v1/auth" in set_cookie_hdr

        cookie_val = login_resp.cookies.get(REFRESH_TOKEN_COOKIE_NAME)
        assert cookie_val

        logout_resp = await async_client.post(
            "/api/v1/auth/logout",
            cookies={REFRESH_TOKEN_COOKIE_NAME: cookie_val},
            headers={"Origin": "http://localhost:3000"},
        )
        assert logout_resp.status_code == 200

        # Refreshing with the logged-out cookie must fail with 401
        refresh_after_logout = await async_client.post(
            "/api/v1/auth/refresh",
            cookies={REFRESH_TOKEN_COOKIE_NAME: cookie_val},
            headers={"Origin": "http://localhost:3000"},
        )
        assert refresh_after_logout.status_code == 401
    finally:
        async for session in get_db_session():
            res = await session.execute(select(User).where(User.email == email))
            u = res.scalar_one_or_none()
            if u:
                await session.execute(delete(RefreshToken).where(RefreshToken.user_id == u.id))
                await session.execute(delete(user_roles).where(user_roles.c.user_id == u.id))
                await session.delete(u)
            await session.commit()
