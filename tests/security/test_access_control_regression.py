"""Regression Tests for Broken Access Control & Deny-by-Default Enforcement.

Verifies:
1. Unauthenticated requests to protected API and sandbox routes return 401 Unauthorized.
2. Invalid/malformed JWT tokens are rejected with 401 Unauthorized.
3. Low-privilege / non-admin roles receive 403 Forbidden on admin, SMTP, webhook, Mendix sandbox, audit, and telemetry simulation endpoints.
4. Authorized System Administrator requests succeed with 200 OK.
"""

import uuid
import pytest
from httpx import AsyncClient
from sqlalchemy import delete

from app.core.jwt import create_access_token
from app.core.security import hash_password
from app.database.connection import get_db_session
from app.modules.authentication.models import User
from app.modules.authentication.repository import AuthenticationRepository
from app.modules.roles.repository import RoleRepository


@pytest.fixture
async def access_control_users():
    """Create temporary Admin and Carrier users for access control regression tests."""
    created_ids = []
    async for session in get_db_session():
        auth_repo = AuthenticationRepository(session)
        role_repo = RoleRepository(session)

        admin = User(
            email=f"sec_admin_{uuid.uuid4().hex[:6]}@controltower.corp",
            hashed_password=hash_password("AdminPass123!"),
            full_name="Security Test Admin",
            is_active=True,
            is_verified=True,
        )
        await auth_repo.create_user(admin)
        admin_role = await role_repo.get_role_by_name("System Administrator")
        assert admin_role is not None
        await role_repo.assign_role_to_user(admin.id, admin_role.id)
        created_ids.append(admin.id)

        carrier = User(
            email=f"sec_carrier_{uuid.uuid4().hex[:6]}@controltower.corp",
            hashed_password=hash_password("CarrierPass123!"),
            full_name="Security Test Carrier",
            is_active=True,
            is_verified=True,
        )
        await auth_repo.create_user(carrier)
        carrier_role = await role_repo.get_role_by_name("Carrier")
        if carrier_role:
            await role_repo.assign_role_to_user(carrier.id, carrier_role.id)
        created_ids.append(carrier.id)

        await session.commit()

        admin_token = create_access_token(
            admin.id,
            admin.email,
            roles=["System Administrator"],
        )
        carrier_token = create_access_token(
            carrier.id,
            carrier.email,
            roles=["Carrier"],
        )
        break

    yield {
        "admin_headers": {"Authorization": f"Bearer {admin_token}"},
        "carrier_headers": {"Authorization": f"Bearer {carrier_token}"},
    }

    # Cleanup temporary test users
    async for session in get_db_session():
        await session.execute(delete(User).where(User.id.in_(created_ids)))
        await session.commit()
        break


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "method,path",
    [
        ("GET", "/api/v1/users"),
        ("GET", "/api/v1/notifications/email-config"),
        ("PUT", "/api/v1/notifications/email-config"),
        ("POST", "/api/v1/notifications/email-config/test"),
        ("GET", "/api/v1/notifications/action-rules"),
        ("GET", "/api/v1/webhooks/history"),
        ("POST", "/api/v1/webhooks/ingest"),
        ("POST", "/api/v1/webhooks/simulate"),
        ("GET", "/api/v1/mock/mendix/shipments"),
        ("POST", "/api/v1/ws/simulate/telemetry"),
        ("GET", "/api/v1/audit/logs"),
        ("GET", "/api/v1/ai/health"),
    ],
)
async def test_unauthenticated_requests_denied_by_default(async_client: AsyncClient, method: str, path: str):
    """Unauthenticated calls to any protected route must return 401."""
    resp = await async_client.request(method, path)
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_invalid_bearer_token_rejected(async_client: AsyncClient):
    """Malformed or forged JWT Bearer tokens must return 401."""
    resp = await async_client.get(
        "/api/v1/users",
        headers={"Authorization": "Bearer forged.invalid.token"},
    )
    assert resp.status_code == 401


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "method,path,payload",
    [
        ("GET", "/api/v1/notifications/email-config", None),
        ("PUT", "/api/v1/notifications/email-config", {"is_enabled": False}),
        ("POST", "/api/v1/notifications/email-config/test", {"recipient_email": "x@example.com"}),
        ("GET", "/api/v1/notifications/action-rules", None),
        ("GET", "/api/v1/users", None),
        ("GET", "/api/v1/audit/logs", None),
        ("GET", "/api/v1/ai/health", None),
        ("GET", "/api/v1/webhooks/history", None),
        ("POST", "/api/v1/webhooks/simulate", {"simulation_type": "sensor_telemetry"}),
        ("POST", "/api/v1/ws/simulate/telemetry", {"shipment_id": "TEST-1", "latitude": 32.7, "longitude": -96.7}),
        ("GET", "/api/v1/mock/mendix/shipments", None),
    ],
)
async def test_non_admin_forbidden_on_privileged_endpoints(
    async_client: AsyncClient,
    access_control_users,
    method: str,
    path: str,
    payload,
):
    """Carrier/non-admin users must receive 403 Forbidden on privileged endpoints."""
    kwargs = {"headers": access_control_users["carrier_headers"]}
    if payload is not None:
        kwargs["json"] = payload
    resp = await async_client.request(method, path, **kwargs)
    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_admin_authorized_on_privileged_endpoints(async_client: AsyncClient, access_control_users):
    """System Administrator must be permitted on admin endpoints."""
    headers = access_control_users["admin_headers"]
    for path in [
        "/api/v1/notifications/email-config",
        "/api/v1/notifications/action-rules",
        "/api/v1/users",
        "/api/v1/audit/logs",
    ]:
        resp = await async_client.get(path, headers=headers)
        assert resp.status_code == 200
