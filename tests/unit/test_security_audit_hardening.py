"""Regression unit tests for security, authorization, SSRF, and validation hardening."""

import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, patch

import pytest

from app.core.exceptions import UnauthorizedException, ValidationException
from app.core.jwt import (
    create_access_token,
    decode_access_token,
    revoke_access_token_jti,
    revoke_user_tokens_before,
)
from app.core.object_auth import get_user_roles_set
from app.core.ssrf import validate_outbound_url
from app.modules.integrations_config.schemas import validate_safe_external_url


def test_jwt_jti_and_user_revocation():
    uid = uuid.uuid4()
    tok1 = create_access_token(user_id=uid, email="u@test.com", roles=["Carrier"])
    payload1 = decode_access_token(tok1)
    assert payload1["sub"] == str(uid)

    # Revoke single JTI
    revoke_access_token_jti(payload1["jti"], payload1["exp"])
    with pytest.raises(UnauthorizedException):
        decode_access_token(tok1)

    # Revoke all prior tokens for user
    tok2 = create_access_token(user_id=uid, email="u@test.com", roles=["Carrier"])
    iat2 = int(decode_access_token(tok2)["iat"])
    from app.core import jwt as jwt_mod
    jwt_mod._user_min_iat[str(uid)] = iat2 + 10
    with pytest.raises(UnauthorizedException):
        decode_access_token(tok2)
    jwt_mod._user_min_iat.pop(str(uid), None)


@pytest.mark.asyncio
async def test_sso_scoped_role_intersection_prevents_escalation():
    session = AsyncMock()
    uid = uuid.uuid4()
    sso_user = SimpleNamespace(
        id=uid,
        _sso_scoped=True,
        _token_roles={"Customer"},
    )
    with patch(
        "app.core.object_auth.RoleRepository.get_user_role_names",
        new=AsyncMock(return_value=["System Administrator", "Customer"]),
    ):
        roles = await get_user_roles_set(session, uid, current_user=sso_user)
        assert roles == {"Customer"}


def test_ssrf_blocks_ipv4_mapped_ipv6_and_metadata():
    with pytest.raises(ValidationException):
        validate_outbound_url("http://[::ffff:169.254.169.254]/latest/meta-data/", allow_private_dev=True)

    with pytest.raises(ValidationException):
        validate_outbound_url("http://[::ffff:127.0.0.1]/admin", allow_private_dev=False)

    with pytest.raises(ValueError):
        validate_safe_external_url("http://169.254.169.254/latest/meta-data/")
