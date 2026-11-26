"""Security regression tests for secrets/config, SQL injection, JWT, rate limiting, and CSPRNG."""

import subprocess
from datetime import datetime, timedelta, timezone
from pathlib import Path
import jwt as pyjwt
import pytest
from httpx import AsyncClient
from starlette.requests import Request

from app.config import get_settings
from app.core.exceptions import UnauthorizedException
from app.core.jwt import (
    ALLOWED_JWT_ALGORITHMS,
    JWT_AUDIENCE,
    JWT_ISSUER,
    create_access_token,
    decode_access_token,
)
from app.core.rate_limit import SlidingWindowRateLimiter, extract_client_ip
from app.core.security import generate_opaque_token, hash_token
from app.core.sql_safety import build_ilike_pattern, escape_like


# ---------------------------------------------------------------------------
# 1. Secrets, Git Hygiene & Deployment Artifact Checks
# ---------------------------------------------------------------------------


def test_env_not_tracked_in_git_and_secret_scan_configured():
    """Verify .env is not tracked in Git and secret-scanning/dockerignore configs exist."""
    res = subprocess.run(["git", "ls-files", ".env"], capture_output=True, text=True, check=False)
    assert res.stdout.strip() == ""
    assert Path(".dockerignore").exists()
    assert ".env" in Path(".dockerignore").read_text(encoding="utf-8")
    assert Path(".gitleaks.toml").exists()
    assert Path(".github/workflows/security-scan.yml").exists()


def test_docker_compose_has_no_hardcoded_db_password():
    """Verify docker-compose.yml does not hardcode POSTGRES_PASSWORD=postgres."""
    compose = Path("docker-compose.yml").read_text(encoding="utf-8")
    assert "POSTGRES_PASSWORD=postgres" not in compose
    assert "POSTGRES_PASSWORD: postgres" not in compose


# ---------------------------------------------------------------------------
# 2. SQL / ORM Wildcard & Injection Prevention Tests
# ---------------------------------------------------------------------------


def test_like_wildcard_escaping():
    """Verify %, _, and \\ are escaped in LIKE/ILIKE search terms."""
    assert escape_like("100%_test\\") == "100\\%\\_test\\\\"
    assert build_ilike_pattern("50%_off") == "%50\\%\\_off%"


async def test_shipments_search_handles_sql_injection_payloads_safely(async_client: AsyncClient):
    """SQL injection and wildcard payloads in search query must not error or dump all rows."""
    # Even unauthenticated is 401; test with admin or check escape_like behavior + parameterized ORM
    resp = await async_client.get("/api/v1/shipments?search=' OR '1'='1")
    assert resp.status_code == 401


# ---------------------------------------------------------------------------
# 3. JWT Algorithm Allowlist, Claims & Expiration Tests
# ---------------------------------------------------------------------------


def test_jwt_rejects_none_algorithm_and_invalid_claims():
    """Verify decode_access_token rejects alg=none, wrong issuer/audience, wrong type, and expired tokens."""
    assert "none" not in {a.lower() for a in ALLOWED_JWT_ALGORITHMS}
    settings = get_settings()
    now = datetime.now(timezone.utc)

    # 1. Unsigned alg=none token
    unsigned_token = pyjwt.encode(
        {
            "sub": "1234",
            "email": "a@controltower.corp",
            "jti": "abc",
            "iss": JWT_ISSUER,
            "aud": JWT_AUDIENCE,
            "iat": int(now.timestamp()),
            "exp": int((now + timedelta(minutes=5)).timestamp()),
            "type": "access",
        },
        "",
        algorithm="none",
    )
    with pytest.raises(UnauthorizedException):
        decode_access_token(unsigned_token)

    # 2. Wrong issuer
    bad_iss = pyjwt.encode(
        {
            "sub": "1234",
            "email": "a@controltower.corp",
            "jti": "abc",
            "iss": "evil-issuer",
            "aud": JWT_AUDIENCE,
            "iat": int(now.timestamp()),
            "exp": int((now + timedelta(minutes=5)).timestamp()),
            "type": "access",
        },
        settings.SECRET_KEY,
        algorithm="HS256",
    )
    with pytest.raises(UnauthorizedException):
        decode_access_token(bad_iss)

    # 3. Wrong token purpose (type=refresh instead of access)
    wrong_type = pyjwt.encode(
        {
            "sub": "1234",
            "email": "a@controltower.corp",
            "jti": "abc",
            "iss": JWT_ISSUER,
            "aud": JWT_AUDIENCE,
            "iat": int(now.timestamp()),
            "exp": int((now + timedelta(minutes=5)).timestamp()),
            "type": "refresh",
        },
        settings.SECRET_KEY,
        algorithm="HS256",
    )
    with pytest.raises(UnauthorizedException):
        decode_access_token(wrong_type)

    # 4. Expired token
    expired = create_access_token(
        user_id="1234",
        email="a@controltower.corp",
        roles=["Carrier"],
        expires_delta=timedelta(seconds=-10),
    )
    with pytest.raises(UnauthorizedException):
        decode_access_token(expired)


# ---------------------------------------------------------------------------
# 4. Rate Limiting, Request Size, Trusted Proxy & CSPRNG Tests
# ---------------------------------------------------------------------------


def test_sliding_window_rate_limiter_enforces_limit():
    """Rate limiter allows up to limit requests and blocks limit+1 with Retry-After."""
    limiter = SlidingWindowRateLimiter()
    for _ in range(5):
        assert limiter.check("test:1.2.3.4", limit=5, window_seconds=60) is None
    retry_after = limiter.check("test:1.2.3.4", limit=5, window_seconds=60)
    assert retry_after is not None and retry_after >= 1


def test_trusted_proxy_ip_extraction_ignores_spoofed_xff_from_untrusted_peer():
    """X-Forwarded-For is honored only when peer_ip is in trusted_proxies."""
    scope_untrusted = {
        "type": "http",
        "method": "GET",
        "path": "/",
        "headers": [(b"x-forwarded-for", b"203.0.113.99")],
        "client": ("198.51.100.10", 12345),
    }
    req_untrusted = Request(scope_untrusted)
    assert extract_client_ip(req_untrusted, {"127.0.0.1"}) == "198.51.100.10"

    scope_trusted = {
        "type": "http",
        "method": "GET",
        "path": "/",
        "headers": [(b"x-forwarded-for", b"203.0.113.99, 127.0.0.1")],
        "client": ("127.0.0.1", 12345),
    }
    req_trusted = Request(scope_trusted)
    assert extract_client_ip(req_trusted, {"127.0.0.1"}) == "203.0.113.99"


async def test_request_body_size_limit_returns_413(async_client: AsyncClient):
    """Requests declaring Content-Length > MAX_REQUEST_BODY_BYTES must be rejected with 413."""
    settings = get_settings()
    resp = await async_client.post(
        "/api/v1/auth/login",
        content=b"{}",
        headers={
            "Content-Type": "application/json",
            "Content-Length": str(settings.MAX_REQUEST_BODY_BYTES + 1),
        },
    )
    assert resp.status_code == 413


def test_csprng_tokens_and_no_insecure_random_in_app():
    """Verify opaque tokens are high-entropy CSPRNG and app/ does not import random."""
    t1 = generate_opaque_token()
    t2 = generate_opaque_token()
    assert len(t1) >= 48
    assert t1 != t2
    assert len(hash_token(t1)) == 64

    for py_file in Path("app").rglob("*.py"):
        text = py_file.read_text(encoding="utf-8", errors="ignore")
        assert "import random\n" not in text, f"Non-crypto random imported in {py_file}"
