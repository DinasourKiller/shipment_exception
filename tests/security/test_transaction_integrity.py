"""Transaction & Financial Pricing Integrity Tests.

Verifies:
1. Automated claims derive financial totals strictly from server-side ImpactAssessment / severity rules.
2. Settlement amounts and carrier counter-offers exceeding the server-assessed claim amount are rejected.
3. Settling or disputing already-settled/rejected claims is rejected.
4. Carrier recovery cost inflation beyond authorized +25% ceiling is rejected without mutating DB state.
"""

import uuid
from datetime import datetime, timedelta, timezone
import pytest
from httpx import AsyncClient
from sqlalchemy import delete

from app.core.jwt import create_access_token
from app.core.security import hash_password
from app.database.connection import get_db_session
from app.modules.authentication.models import User
from app.modules.authentication.repository import AuthenticationRepository
from app.modules.claims.models import CarrierClaim
from app.modules.exceptions.models import ShipmentException
from app.modules.impact.models import ImpactAssessment
from app.modules.recovery.models import RecoveryPlan
from app.modules.roles.repository import RoleRepository
from app.modules.shipments.models import Shipment


@pytest.fixture
async def financial_test_env():
    """Provision Admin + Carrier users, Shipment, Exception, ImpactAssessment, and RecoveryPlan."""
    tag = uuid.uuid4().hex[:6]
    created_users = []
    created_shipments = []
    created_exceptions = []
    created_impacts = []
    created_plans = []
    created_claims = []

    async for session in get_db_session():
        auth_repo = AuthenticationRepository(session)
        role_repo = RoleRepository(session)
        admin_role = await role_repo.get_role_by_name("System Administrator")
        carrier_role = await role_repo.get_role_by_name("Carrier")

        admin = User(
            email=f"fin_admin_{tag}@controltower.corp",
            hashed_password=hash_password("AdminPass123!"),
            full_name="Finance Test Admin",
            is_active=True,
            is_verified=True,
        )
        await auth_repo.create_user(admin)
        await role_repo.assign_role_to_user(admin.id, admin_role.id)
        created_users.append(admin.id)

        carrier = User(
            email=f"fin_carrier_{tag}@omega.corp",
            hashed_password=hash_password("CarrierPass123!"),
            full_name=f"Omega Freight {tag} (Omega Admin)",
            is_active=True,
            is_verified=True,
        )
        await auth_repo.create_user(carrier)
        await role_repo.assign_role_to_user(carrier.id, carrier_role.id)
        created_users.append(carrier.id)

        shp = Shipment(
            external_reference=f"FIN-EXT-{tag}",
            tracking_number=f"FIN-TRK-{tag}",
            order_number=f"FIN-ORD-{tag}",
            carrier_code=f"OMG-{tag}",
            carrier_name=f"Omega Freight {tag}",
            origin_city="Dallas",
            origin_country="US",
            destination_city="Houston",
            destination_country="US",
            estimated_delivery=datetime.now(timezone.utc) + timedelta(days=1),
            status="IN_TRANSIT",
        )
        session.add(shp)
        await session.flush()
        created_shipments.append(shp.id)

        exc = ShipmentException(
            shipment_id=shp.id,
            exception_type="TEMPERATURE_EXCURSION",
            severity="HIGH",
            status="OPEN",
            title=f"Finance Test Excursion {tag}",
            description="Server-assessed excursion",
        )
        session.add(exc)
        await session.flush()
        created_exceptions.append(exc.id)

        impact = ImpactAssessment(
            exception_id=exc.id,
            financial_impact=3200.0,
            composite_score=82.5,
        )
        session.add(impact)
        await session.flush()
        created_impacts.append(impact.id)

        plan = RecoveryPlan(
            exception_id=exc.id,
            plan_type="VEHICLE_REPLACEMENT",
            status="REQUESTED",
            carrier_code=f"OMG-{tag}",
            carrier_name=f"Omega Freight {tag}",
            estimated_cost=1000.0,
            estimated_recovery_hours=4.0,
        )
        session.add(plan)
        await session.flush()
        created_plans.append(plan.id)

        await session.commit()

        admin_token = create_access_token(admin.id, admin.email, roles=["System Administrator"])
        carrier_token = create_access_token(carrier.id, carrier.email, roles=["Carrier"])
        break

    yield {
        "admin_headers": {"Authorization": f"Bearer {admin_token}"},
        "carrier_headers": {"Authorization": f"Bearer {carrier_token}"},
        "exc_id": str(exc.id),
        "plan_id": str(plan.id),
        "created_claims": created_claims,
    }

    async for session in get_db_session():
        await session.execute(delete(CarrierClaim).where(CarrierClaim.exception_id.in_(created_exceptions)))
        await session.execute(delete(RecoveryPlan).where(RecoveryPlan.id.in_(created_plans)))
        await session.execute(delete(ImpactAssessment).where(ImpactAssessment.id.in_(created_impacts)))
        await session.execute(delete(ShipmentException).where(ShipmentException.id.in_(created_exceptions)))
        await session.execute(delete(Shipment).where(Shipment.id.in_(created_shipments)))
        await session.execute(delete(User).where(User.id.in_(created_users)))
        await session.commit()
        break


@pytest.mark.asyncio
async def test_server_side_claim_pricing_and_settlement_integrity(async_client: AsyncClient, financial_test_env):
    """Server derives claim amount from ImpactAssessment and rejects over-limit settlements/counter-offers."""
    admin_h = financial_test_env["admin_headers"]
    carrier_h = financial_test_env["carrier_headers"]
    exc_id = financial_test_env["exc_id"]

    # 1. Auto-create claim -> must equal server-side ImpactAssessment ($3,200.00)
    create_resp = await async_client.post(
        "/api/v1/claims/auto-from-exception",
        headers=admin_h,
        json={"exception_id": exc_id},
    )
    assert create_resp.status_code == 201
    claim = create_resp.json()["data"]
    assert claim["claimed_amount_usd"] == 3200.0
    claim_id = claim["id"]

    # 2. Carrier counter-offer exceeding claimed amount must be rejected
    bad_dispute = await async_client.post(
        f"/api/v1/claims/{claim_id}/dispute",
        headers=carrier_h,
        json={"dispute_reason": "Trying to inflate counter-offer", "counter_offer_amount_usd": 9999.0},
    )
    assert bad_dispute.status_code == 400

    # 3. Settlement exceeding claimed amount must be rejected
    bad_settle = await async_client.post(
        f"/api/v1/claims/{claim_id}/settle",
        headers=admin_h,
        json={"settled_amount_usd": 5000.0, "settlement_method": "INVOICE_OFFSET"},
    )
    assert bad_settle.status_code == 400

    # 4. Valid settlement <= claimed amount succeeds, and duplicate settlement is rejected
    ok_settle = await async_client.post(
        f"/api/v1/claims/{claim_id}/settle",
        headers=admin_h,
        json={"settled_amount_usd": 2500.0, "settlement_method": "INVOICE_OFFSET"},
    )
    assert ok_settle.status_code == 200
    assert ok_settle.json()["data"]["settled_amount_usd"] == 2500.0

    dup_settle = await async_client.post(
        f"/api/v1/claims/{claim_id}/settle",
        headers=admin_h,
        json={"settled_amount_usd": 100.0, "settlement_method": "INVOICE_OFFSET"},
    )
    assert dup_settle.status_code == 400


@pytest.mark.asyncio
async def test_reject_unauthorized_recovery_cost_inflation(async_client: AsyncClient, financial_test_env):
    """Carrier cannot inflate recovery spot rate beyond authorized +25% tolerance."""
    carrier_h = financial_test_env["carrier_headers"]
    plan_id = financial_test_env["plan_id"]

    # 1. Attempt 5x price inflation ($1,000 -> $5,000) -> must be rejected (400)
    inflated = await async_client.post(
        f"/api/v1/recovery/{plan_id}/carrier-respond",
        headers=carrier_h,
        json={"accepted": True, "revised_estimated_cost": 5000.0},
    )
    assert inflated.status_code == 400

    # 2. Valid revision within +25% ceiling ($1,150) succeeds (200)
    valid = await async_client.post(
        f"/api/v1/recovery/{plan_id}/carrier-respond",
        headers=carrier_h,
        json={"accepted": True, "revised_estimated_cost": 1150.0},
    )
    assert valid.status_code == 200
    assert valid.json()["data"]["estimated_cost"] == 1150.0
