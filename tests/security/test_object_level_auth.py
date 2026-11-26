"""Cross-Account Isolation & Object-Level Authorization (IDOR/BOLA) Tests.

Verifies that Carrier A cannot read, modify, delete, or respond to
Carrier B's FleetResources, Shipments, RecoveryPlans, or Claims,
and User A cannot mark User B's Notifications as read.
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
from app.modules.notifications.models import Notification
from app.modules.recovery.models import RecoveryPlan
from app.modules.resources.models import FleetResource
from app.modules.roles.repository import RoleRepository
from app.modules.shipments.models import Shipment


@pytest.fixture
async def cross_account_env():
    """Provision two isolated Carrier accounts (Alpha & Beta) and their resources."""
    tag = uuid.uuid4().hex[:6]
    created_users = []
    created_resources = []
    created_shipments = []
    created_exceptions = []
    created_plans = []
    created_claims = []
    created_notifs = []

    async for session in get_db_session():
        auth_repo = AuthenticationRepository(session)
        role_repo = RoleRepository(session)
        carrier_role = await role_repo.get_role_by_name("Carrier")
        assert carrier_role is not None

        # Ensure Carrier role has needed permissions for object-level tests
        # (Carrier already has shipments:read, shipments:write, carriers:respond, notifications:read, resources:allocate)
        user_a = User(
            email=f"carrier_a_{tag}@alpha.corp",
            hashed_password=hash_password("Pass123!"),
            full_name=f"Alpha Freight {tag} (Alpha Admin)",
            is_active=True,
            is_verified=True,
        )
        await auth_repo.create_user(user_a)
        await role_repo.assign_role_to_user(user_a.id, carrier_role.id)
        created_users.append(user_a.id)

        user_b = User(
            email=f"carrier_b_{tag}@beta.corp",
            hashed_password=hash_password("Pass123!"),
            full_name=f"Beta Logistics {tag} (Beta Admin)",
            is_active=True,
            is_verified=True,
        )
        await auth_repo.create_user(user_b)
        await role_repo.assign_role_to_user(user_b.id, carrier_role.id)
        created_users.append(user_b.id)

        # Vehicles belonging to Alpha and Beta
        res_a = FleetResource(
            resource_code=f"TRK-A-{tag}",
            type="Vehicle",
            category="Ground Unit",
            model="Volvo VNL",
            carrier_id=f"ALP-{tag}",
            carrier_name=f"Alpha Freight {tag}",
            status="Available",
        )
        res_b = FleetResource(
            resource_code=f"TRK-B-{tag}",
            type="Vehicle",
            category="Ground Unit",
            model="Freightliner Cascadia",
            carrier_id=f"BET-{tag}",
            carrier_name=f"Beta Logistics {tag}",
            status="Available",
        )
        session.add_all([res_a, res_b])
        await session.flush()
        created_resources.extend([res_a.id, res_b.id])

        # Shipments belonging to Alpha and Beta
        eta_dt = datetime.now(timezone.utc) + timedelta(days=2)
        shp_a = Shipment(
            external_reference=f"EXT-A-{tag}",
            tracking_number=f"TRK-SHP-A-{tag}",
            order_number=f"ORD-A-{tag}",
            carrier_code=f"ALP-{tag}",
            carrier_name=f"Alpha Freight {tag}",
            origin_city="Dallas",
            origin_country="US",
            destination_city="Austin",
            destination_country="US",
            estimated_delivery=eta_dt,
            status="IN_TRANSIT",
        )
        shp_b = Shipment(
            external_reference=f"EXT-B-{tag}",
            tracking_number=f"TRK-SHP-B-{tag}",
            order_number=f"ORD-B-{tag}",
            carrier_code=f"BET-{tag}",
            carrier_name=f"Beta Logistics {tag}",
            origin_city="Chicago",
            origin_country="US",
            destination_city="Denver",
            destination_country="US",
            estimated_delivery=eta_dt,
            status="IN_TRANSIT",
        )
        session.add_all([shp_a, shp_b])
        await session.flush()
        created_shipments.extend([shp_a.id, shp_b.id])

        # Exception + RecoveryPlan + Claim belonging to Beta
        exc_b = ShipmentException(
            shipment_id=shp_b.id,
            exception_type="TEMPERATURE_EXCURSION",
            severity="HIGH",
            status="OPEN",
            title=f"Beta Temp Spike {tag}",
            description="Test exception",
        )
        session.add(exc_b)
        await session.flush()
        created_exceptions.append(exc_b.id)

        plan_b = RecoveryPlan(
            exception_id=exc_b.id,
            plan_type="VEHICLE_REPLACEMENT",
            status="REQUESTED",
            carrier_code=f"BET-{tag}",
            carrier_name=f"Beta Logistics {tag}",
            estimated_cost=500.0,
        )
        session.add(plan_b)
        await session.flush()
        created_plans.append(plan_b.id)

        claim_b = CarrierClaim(
            claim_number=f"CLM-B-{tag}",
            exception_id=exc_b.id,
            shipment_id=shp_b.id,
            carrier_code=f"BET-{tag}",
            carrier_name=f"Beta Logistics {tag}",
            claim_type="SLA_DELAY_PENALTY",
            claimed_amount_usd=1000.0,
            incident_description="Test SLA delay incident",
            status="SUBMITTED",
        )
        session.add(claim_b)
        await session.flush()
        created_claims.append(claim_b.id)

        # Notification belonging to User B
        notif_b = Notification(
            recipient_id=user_b.id,
            recipient_email=user_b.email,
            channel="IN_APP",
            priority="MEDIUM",
            title=f"Private Notice {tag}",
            message="Confidential Beta notice",
            status="SENT",
        )
        session.add(notif_b)
        await session.flush()
        created_notifs.append(notif_b.id)

        await session.commit()

        token_a = create_access_token(user_a.id, user_a.email, roles=["Carrier"])
        token_b = create_access_token(user_b.id, user_b.email, roles=["Carrier"])
        break

    yield {
        "headers_a": {"Authorization": f"Bearer {token_a}"},
        "headers_b": {"Authorization": f"Bearer {token_b}"},
        "res_a_id": str(res_a.id),
        "res_b_id": str(res_b.id),
        "shp_a_id": str(shp_a.id),
        "shp_b_id": str(shp_b.id),
        "plan_b_id": str(plan_b.id),
        "claim_b_id": str(claim_b.id),
        "notif_b_id": str(notif_b.id),
    }

    async for session in get_db_session():
        await session.execute(delete(Notification).where(Notification.id.in_(created_notifs)))
        await session.execute(delete(CarrierClaim).where(CarrierClaim.id.in_(created_claims)))
        await session.execute(delete(RecoveryPlan).where(RecoveryPlan.id.in_(created_plans)))
        await session.execute(delete(ShipmentException).where(ShipmentException.id.in_(created_exceptions)))
        await session.execute(delete(Shipment).where(Shipment.id.in_(created_shipments)))
        await session.execute(delete(FleetResource).where(FleetResource.id.in_(created_resources)))
        await session.execute(delete(User).where(User.id.in_(created_users)))
        await session.commit()
        break


@pytest.mark.asyncio
async def test_cross_carrier_resource_isolation(async_client: AsyncClient, cross_account_env):
    """Carrier A cannot view, update, or delete Carrier B's fleet resources."""
    ha = cross_account_env["headers_a"]
    res_a_id = cross_account_env["res_a_id"]
    res_b_id = cross_account_env["res_b_id"]

    # List resources for Carrier A must exclude Carrier B's vehicle
    list_resp = await async_client.get("/api/v1/resources", headers=ha)
    assert list_resp.status_code == 200
    returned_ids = {item["id"] for item in list_resp.json()["data"]}
    assert res_a_id in returned_ids
    assert res_b_id not in returned_ids

    # Carrier A cannot update or delete Carrier B's vehicle (403)
    patch_b = await async_client.patch(
        f"/api/v1/resources/{res_b_id}",
        headers=ha,
        json={"status": "Under Maintenance"},
    )
    assert patch_b.status_code == 403

    del_b = await async_client.delete(f"/api/v1/resources/{res_b_id}", headers=ha)
    assert del_b.status_code == 403

    # Carrier A can update its own vehicle (200)
    patch_a = await async_client.patch(
        f"/api/v1/resources/{res_a_id}",
        headers=ha,
        json={"status": "In Transit"},
    )
    assert patch_a.status_code == 200


@pytest.mark.asyncio
async def test_cross_carrier_shipment_isolation(async_client: AsyncClient, cross_account_env):
    """Carrier A cannot read or update Carrier B's shipment."""
    ha = cross_account_env["headers_a"]
    shp_a_id = cross_account_env["shp_a_id"]
    shp_b_id = cross_account_env["shp_b_id"]

    assert (await async_client.get(f"/api/v1/shipments/{shp_a_id}", headers=ha)).status_code == 200
    assert (await async_client.get(f"/api/v1/shipments/{shp_b_id}", headers=ha)).status_code == 403
    assert (
        await async_client.patch(
            f"/api/v1/shipments/{shp_b_id}/status",
            headers=ha,
            json={"status": "DELIVERED"},
        )
    ).status_code == 403


@pytest.mark.asyncio
async def test_cross_carrier_recovery_and_claim_isolation(async_client: AsyncClient, cross_account_env):
    """Carrier A cannot respond to Carrier B's recovery plan or view Carrier B's claim."""
    ha = cross_account_env["headers_a"]
    plan_b_id = cross_account_env["plan_b_id"]
    claim_b_id = cross_account_env["claim_b_id"]

    resp_plan = await async_client.post(
        f"/api/v1/recovery/{plan_b_id}/carrier-respond",
        headers=ha,
        json={"accepted": True, "response_notes": "Hijack attempt"},
    )
    assert resp_plan.status_code == 403

    resp_claim = await async_client.get(f"/api/v1/claims/{claim_b_id}", headers=ha)
    assert resp_claim.status_code == 403


@pytest.mark.asyncio
async def test_cross_user_notification_isolation(async_client: AsyncClient, cross_account_env):
    """User A cannot mark User B's notification as read."""
    ha = cross_account_env["headers_a"]
    hb = cross_account_env["headers_b"]
    notif_b_id = cross_account_env["notif_b_id"]

    resp_forbidden = await async_client.patch(f"/api/v1/notifications/{notif_b_id}/read", headers=ha)
    assert resp_forbidden.status_code == 403

    resp_ok = await async_client.patch(f"/api/v1/notifications/{notif_b_id}/read", headers=hb)
    assert resp_ok.status_code == 200
