"""Boundary-Value Tests for Quantity, Weight, and Database CHECK Constraints.

Verifies:
1. API endpoints reject 0, negative, float, and above-limit package/item quantities (422).
2. Valid boundary values (1 and max limit 10,000) are accepted (201).
3. PostgreSQL CHECK constraints reject out-of-range quantities even on direct DB inserts.
"""

import uuid
from datetime import datetime, timedelta, timezone
import pytest
from httpx import AsyncClient
from sqlalchemy import delete
from sqlalchemy.exc import IntegrityError

from app.core.jwt import create_access_token
from app.core.security import hash_password
from app.database.connection import get_db_session
from app.modules.authentication.models import User
from app.modules.authentication.repository import AuthenticationRepository
from app.modules.roles.repository import RoleRepository
from app.modules.shipments.models import CargoItem, Shipment


@pytest.fixture
async def qty_admin_env():
    """Create temporary Admin user for shipment quantity boundary tests."""
    tag = uuid.uuid4().hex[:6]
    created_users = []
    created_orders = []

    async for session in get_db_session():
        auth_repo = AuthenticationRepository(session)
        role_repo = RoleRepository(session)
        admin_role = await role_repo.get_role_by_name("System Administrator")

        admin = User(
            email=f"qty_admin_{tag}@controltower.corp",
            hashed_password=hash_password("AdminPass123!"),
            full_name="Quantity Test Admin",
            is_active=True,
            is_verified=True,
        )
        await auth_repo.create_user(admin)
        await role_repo.assign_role_to_user(admin.id, admin_role.id)
        created_users.append(admin.id)
        await session.commit()

        token = create_access_token(admin.id, admin.email, roles=["System Administrator"])
        break

    yield {
        "headers": {"Authorization": f"Bearer {token}"},
        "tag": tag,
        "created_orders": created_orders,
    }

    async for session in get_db_session():
        if created_orders:
            await session.execute(delete(Shipment).where(Shipment.order_number.in_(created_orders)))
        await session.execute(delete(User).where(User.id.in_(created_users)))
        await session.commit()
        break


def _shipment_payload(order_no: str, packages, weight=100.0):
    return {
        "order_number": order_no,
        "carrier_code": "TST-CAR",
        "carrier_name": "Test Carrier",
        "origin_city": "Dallas",
        "destination_city": "Austin",
        "total_packages": packages,
        "total_weight_kg": weight,
    }


@pytest.mark.asyncio
@pytest.mark.parametrize("bad_packages", [0, -1, -100, 1.5, 10001, 999999])
async def test_api_rejects_invalid_package_quantities(async_client: AsyncClient, qty_admin_env, bad_packages):
    """Zero, negative, fractional, and over-limit package quantities must be rejected (422)."""
    resp = await async_client.post(
        "/api/v1/shipments",
        headers=qty_admin_env["headers"],
        json=_shipment_payload(f"ORD-BAD-{uuid.uuid4().hex[:6]}", bad_packages),
    )
    assert resp.status_code == 422


@pytest.mark.asyncio
@pytest.mark.parametrize("bad_weight", [0.0, -5.0, 1000001.0])
async def test_api_rejects_invalid_weights(async_client: AsyncClient, qty_admin_env, bad_weight):
    """Zero, negative, and over-limit weights must be rejected (422)."""
    resp = await async_client.post(
        "/api/v1/shipments",
        headers=qty_admin_env["headers"],
        json=_shipment_payload(f"ORD-W-{uuid.uuid4().hex[:6]}", 1, weight=bad_weight),
    )
    assert resp.status_code == 422


@pytest.mark.asyncio
@pytest.mark.parametrize("valid_packages", [1, 10000])
async def test_api_accepts_valid_boundary_package_quantities(async_client: AsyncClient, qty_admin_env, valid_packages):
    """Exact boundary values (1 and 10,000) must succeed (201)."""
    order_no = f"ORD-OK-{valid_packages}-{qty_admin_env['tag']}"
    qty_admin_env["created_orders"].append(order_no)
    resp = await async_client.post(
        "/api/v1/shipments",
        headers=qty_admin_env["headers"],
        json=_shipment_payload(order_no, valid_packages),
    )
    assert resp.status_code == 201
    assert resp.json()["data"]["total_packages"] == valid_packages


@pytest.mark.asyncio
async def test_database_check_constraint_blocks_invalid_quantity():
    """PostgreSQL CHECK constraint must reject total_packages <= 0 even on direct ORM insert."""
    async for session in get_db_session():
        bad_shp = Shipment(
            external_reference=f"DB-CHK-{uuid.uuid4().hex[:6]}",
            order_number=f"DB-ORD-{uuid.uuid4().hex[:6]}",
            tracking_number=f"DB-TRK-{uuid.uuid4().hex[:6]}",
            carrier_code="TST",
            carrier_name="Test",
            origin_city="Dallas",
            origin_country="US",
            destination_city="Austin",
            destination_country="US",
            estimated_delivery=datetime.now(timezone.utc) + timedelta(days=1),
            total_packages=0,
            total_weight_kg=10.0,
        )
        session.add(bad_shp)
        with pytest.raises(IntegrityError):
            await session.flush()
        await session.rollback()
        break
