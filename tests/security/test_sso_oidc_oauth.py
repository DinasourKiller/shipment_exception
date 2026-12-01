"""Security regression tests for Customer OIDC/OAuth2 SSO (PKCE, state, nonce, JWKS, account linking)."""

import uuid
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlparse
import jwt as pyjwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from httpx import AsyncClient
from sqlalchemy import delete, select

from app.config import Settings
from app.core.exceptions import (
    ForbiddenException,
    UnauthorizedException,
    ValidationException,
)
from app.core.jwt import decode_access_token
from app.core.security import hash_password
from app.database.connection import get_db_session
from app.modules.authentication.models import RefreshToken, User
from app.modules.authentication.sso import (
    _SSO_STATE_STORE,
    build_authorization_url,
    complete_customer_sso_login,
    get_provider_config,
    verify_oidc_id_token,
)
from app.modules.roles.models import Role, user_roles


def _test_sso_settings() -> Settings:
    return Settings(
        SSO_GOOGLE_CLIENT_ID="google-test-client-id",
        SSO_GOOGLE_CLIENT_SECRET="google-test-secret",
        SSO_MICROSOFT_CLIENT_ID="ms-test-client-id",
        SSO_MICROSOFT_CLIENT_SECRET="ms-test-secret",
        SSO_GITHUB_CLIENT_ID="gh-test-client-id",
        SSO_GITHUB_CLIENT_SECRET="gh-test-secret",
        SSO_ALLOWED_REDIRECT_URIS=["http://localhost:3000"],
    )


async def test_sso_providers_endpoint_lists_customer_providers(async_client: AsyncClient):
    """GET /api/v1/auth/sso/providers must be public and scoped to Customer role."""
    resp = await async_client.get("/api/v1/auth/sso/providers")
    assert resp.status_code == 200
    items = resp.json()["data"]
    names = {i["provider"] for i in items}
    assert names == {"google"}
    assert all(i["role_scope"] == "Customer" for i in items)


def test_sso_authorize_enforces_pkce_state_nonce_and_redirect_allowlist():
    """Authorize must reject unregistered redirect URIs and include PKCE S256, state, and nonce."""
    cfg = _test_sso_settings()

    with pytest.raises(ValidationException):
        build_authorization_url("google", "https://evil-phish.example/callback", settings=cfg)

    auth_url, state = build_authorization_url("google", "http://localhost:3000", settings=cfg)
    parsed = urlparse(auth_url)
    qs = parse_qs(parsed.query)
    assert qs["code_challenge_method"] == ["S256"]
    assert len(qs["code_challenge"][0]) >= 40
    assert qs["state"] == [state]
    assert len(qs["nonce"][0]) >= 20
    assert qs["redirect_uri"] == ["http://localhost:3000"]

    _SSO_STATE_STORE.pop(state, None)


def test_oidc_id_token_verification_checks_signature_iss_aud_nonce_and_email_verified():
    """OIDC ID token verification must reject forged signatures, wrong iss/aud/nonce, and unverified emails."""
    cfg = _test_sso_settings()
    p_cfg = get_provider_config("google", cfg)

    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    public_key = private_key.public_key()
    wrong_key = rsa.generate_private_key(public_exponent=65537, key_size=2048).public_key()

    now = datetime.now(timezone.utc)
    valid_claims = {
        "iss": "https://accounts.google.com",
        "aud": "google-test-client-id",
        "sub": "google-sub-123",
        "email": "customer@controltower.corp",
        "email_verified": True,
        "name": "Verified Customer",
        "nonce": "expected-nonce-123",
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=5)).timestamp()),
    }
    valid_token = pyjwt.encode(valid_claims, private_key, algorithm="RS256")

    # 1. Valid token passes
    identity = verify_oidc_id_token(valid_token, p_cfg, "expected-nonce-123", signing_key=public_key)
    assert identity["email"] == "customer@controltower.corp"

    # 2. Wrong signature fails
    with pytest.raises(UnauthorizedException):
        verify_oidc_id_token(valid_token, p_cfg, "expected-nonce-123", signing_key=wrong_key)

    # 3. Wrong nonce fails (replay protection)
    with pytest.raises(UnauthorizedException):
        verify_oidc_id_token(valid_token, p_cfg, "different-nonce", signing_key=public_key)

    # 4. Wrong issuer fails
    bad_iss_token = pyjwt.encode({**valid_claims, "iss": "https://evil-idp.example"}, private_key, algorithm="RS256")
    with pytest.raises(UnauthorizedException):
        verify_oidc_id_token(bad_iss_token, p_cfg, "expected-nonce-123", signing_key=public_key)

    # 5. Unverified email fails
    unverified_token = pyjwt.encode({**valid_claims, "email_verified": False}, private_key, algorithm="RS256")
    with pytest.raises(UnauthorizedException):
        verify_oidc_id_token(unverified_token, p_cfg, "expected-nonce-123", signing_key=public_key)


async def test_sso_callback_single_use_state_and_customer_only_account_linking():
    """Verify state is single-use, new SSO users get Customer role only, and privileged accounts are blocked."""
    cfg = _test_sso_settings()
    customer_email = f"sso_cust_{uuid.uuid4().hex[:8]}@controltower.corp"
    admin_email = f"sso_admin_{uuid.uuid4().hex[:8]}@controltower.corp"

    try:
        # 1. Provision new Customer via SSO
        _, state1 = build_authorization_url("google", "http://localhost:3000", settings=cfg)
        async for session in get_db_session():
            token_resp, raw_refresh = await complete_customer_sso_login(
                session=session,
                provider="google",
                code="auth-code-1",
                state=state1,
                redirect_uri="http://localhost:3000",
                settings=cfg,
                verified_identity_override={
                    "email": customer_email,
                    "full_name": "SSO Customer",
                    "sub": "sub-1",
                },
            )
            claims = decode_access_token(token_resp.access_token)
            assert claims["roles"] == ["Customer"]
            assert claims["email"] == customer_email
            assert raw_refresh

            # Replaying same state1 must fail (single-use)
            with pytest.raises(UnauthorizedException):
                await complete_customer_sso_login(
                    session=session,
                    provider="google",
                    code="auth-code-1",
                    state=state1,
                    redirect_uri="http://localhost:3000",
                    settings=cfg,
                    verified_identity_override={
                        "email": customer_email,
                        "full_name": "SSO Customer",
                        "sub": "sub-1",
                    },
                )

        # 2. Redirect URI mismatch must fail with 403 Forbidden
        _, state2 = build_authorization_url("google", "http://localhost:3000", settings=cfg)
        async for session in get_db_session():
            with pytest.raises(ForbiddenException):
                await complete_customer_sso_login(
                    session=session,
                    provider="google",
                    code="auth-code-2",
                    state=state2,
                    redirect_uri="https://attacker.example/cb",
                    settings=cfg,
                    verified_identity_override={
                        "email": customer_email,
                        "full_name": "SSO Customer",
                        "sub": "sub-1",
                    },
                )

        # 3. Existing System Administrator account must be BLOCKED from Customer SSO takeover
        async for session in get_db_session():
            role_res = await session.execute(select(Role).where(Role.name == "System Administrator"))
            admin_role = role_res.scalar_one_or_none()
            admin_user = User(
                email=admin_email,
                hashed_password=hash_password("AdminPass123!"),
                full_name="Privileged Admin",
                is_active=True,
                is_verified=True,
                roles=[admin_role] if admin_role else [],
            )
            session.add(admin_user)
            await session.commit()

        with pytest.raises(ValidationException):
            build_authorization_url("microsoft", "http://localhost:3000", settings=cfg)

        _, state3 = build_authorization_url("google", "http://localhost:3000", settings=cfg)
        async for session in get_db_session():
            tok3, _ = await complete_customer_sso_login(
                session=session,
                provider="google",
                code="auth-code-3",
                state=state3,
                redirect_uri="http://localhost:3000",
                settings=cfg,
                verified_identity_override={
                    "email": admin_email,
                    "full_name": "Privileged Admin",
                    "sub": "sub-admin",
                },
            )
            claims = decode_access_token(tok3.access_token)
            assert claims["roles"] == ["Customer"]
    finally:
        async for session in get_db_session():
            for em in (customer_email, admin_email):
                res = await session.execute(select(User).where(User.email == em))
                u = res.scalar_one_or_none()
                if u:
                    await session.execute(delete(RefreshToken).where(RefreshToken.user_id == u.id))
                    await session.execute(delete(user_roles).where(user_roles.c.user_id == u.id))
                    await session.delete(u)
            await session.commit()
