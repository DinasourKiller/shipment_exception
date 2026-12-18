"""Unit tests for Shipment Exception Management, Carrier Isolation, Start Shipment & RBAC."""

import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.core.exceptions import ForbiddenException, ValidationException
from app.core.object_auth import assert_recovery_access, assert_shipment_access
from app.modules.exceptions.models import ExceptionStatus
from app.modules.exceptions.router import resolve_exception as resolve_exception_endpoint
from app.modules.exceptions.schemas import ExceptionRecommendRequest, ExceptionResolveRequest
from app.modules.exceptions.service import ExceptionService
from app.modules.shipments.service import ShipmentService


def _make_user(user_id=None, email="carrierA@test.com", full_name="Carrier A"):
    return SimpleNamespace(
        id=user_id or uuid.uuid4(),
        email=email,
        full_name=full_name,
        is_active=True,
    )


@pytest.mark.asyncio
async def test_carrier_isolation_blocks_other_carrier_shipment_and_recovery():
    session = AsyncMock()
    carrier_a = _make_user(email="dispatch@alpha.com", full_name="Alpha Logistics")
    shipment_b = SimpleNamespace(
        id=uuid.uuid4(),
        carrier_name="Beta Freight",
        carrier_code="BETA-01",
        customer_email="cust@example.com",
    )
    recovery_b = SimpleNamespace(
        id=uuid.uuid4(),
        carrier_name="Beta Freight",
        carrier_code="BETA-01",
    )

    with (
        patch("app.core.object_auth.get_user_roles_set", new=AsyncMock(return_value={"Carrier"})),
        patch("app.core.object_auth.get_carrier_identity_tokens", new=AsyncMock(return_value={"alpha", "alpha-01", "dispatch@alpha.com"})),
    ):
        with pytest.raises(ForbiddenException):
            await assert_shipment_access(session, carrier_a, shipment_b)

        with pytest.raises(ForbiddenException):
            await assert_recovery_access(session, carrier_a, recovery_b)


@pytest.mark.asyncio
async def test_analyst_cannot_resolve_exception_but_carrier_can():
    exc_id = uuid.uuid4()
    shp_id = uuid.uuid4()
    shp_obj = SimpleNamespace(
        id=shp_id,
        carrier_name="Alpha Logistics",
        carrier_code="ALPHA-01",
        source_system="MANUAL",
        external_reference="EXT-1",
        tracking_number="TRK-1",
    )
    exc_obj = SimpleNamespace(
        id=exc_id,
        shipment_id=shp_id,
        shipment=shp_obj,
        exception_type="DELAY",
        severity="HIGH",
        title="Transit Delay",
        status=ExceptionStatus.ACTION_RECOMMENDED.value,
        root_cause=None,
        resolution_notes=None,
        resolution_evidence=None,
        resolved_by_user_id=None,
        resolved_by_name=None,
        resolved_by_role=None,
        resolved_at=None,
    )

    exc_repo = AsyncMock()
    exc_repo.get_by_id = AsyncMock(return_value=exc_obj)
    exc_repo.update = AsyncMock(return_value=exc_obj)
    exc_repo.add_audit_log = AsyncMock()

    session = AsyncMock()
    service = ExceptionService(session=session)
    service.repository = exc_repo
    analyst = _make_user(email="analyst@bridges.com", full_name="Control Analyst")
    carrier = _make_user(email="dispatch@alpha.com", full_name="Alpha Logistics")
    payload = ExceptionResolveRequest(
        root_cause="Reefer sensor drift",
        resolution_notes="Recalibrated thermal unit and verified at 2.1C",
        evidence_urls=["https://evidence.example.com/photo1.jpg"],
    )

    # Control Tower Analyst and System Administrator are strictly blocked from resolving before Carrier execution
    with patch("app.modules.exceptions.router.get_user_roles_set", new=AsyncMock(return_value={"Control Tower Analyst"})):
        with pytest.raises(ForbiddenException):
            await resolve_exception_endpoint(
                exception_id=exc_id,
                payload=payload,
                session=session,
                service=service,
                current_user=analyst,
            )

    admin = _make_user(email="admin@bridges.com", full_name="System Admin")
    with patch("app.modules.exceptions.router.get_user_roles_set", new=AsyncMock(return_value={"System Administrator"})):
        with pytest.raises(ForbiddenException):
            await resolve_exception_endpoint(
                exception_id=exc_id,
                payload=payload,
                session=session,
                service=service,
                current_user=admin,
            )

    # Owning Carrier is allowed to confirm resolution
    with patch("app.modules.audit.service.AuditService.record_event", new=AsyncMock()):
        resolved = await service.resolve_exception(
            exc_id,
            payload,
            actor_id=carrier.id,
            actor_name=carrier.full_name,
            actor_role="Carrier",
            carrier_code="ALPHA-01",
        )
        assert resolved.status == ExceptionStatus.RESOLVED.value
        assert resolved.resolved_by_name == "Alpha Logistics"
        assert resolved.resolved_by_role == "Carrier"

    # Carrier accepting or providing solution closes the exception and notifies Driver (issue+solution) & Customer (issue+delay)
    with (
        patch.object(service, "_restore_shipment_in_transit_if_clear", new=AsyncMock()),
        patch.object(service, "_notify_driver_and_customer_on_solution", new=AsyncMock()) as notify_mock,
    ):
        closed_exc = await service.accept_solution(
            exc_id,
            solution_notes="Dispatched standby reefer unit",
            actor_id=carrier.id,
            actor_name=carrier.full_name,
            actor_role="Carrier",
            carrier_code="ALPHA-01",
        )
        assert closed_exc.status == ExceptionStatus.CLOSED.value
        notify_mock.assert_awaited_once()
        assert exc_repo.add_audit_log.await_count >= 2


@pytest.mark.asyncio
async def test_analyst_can_recommend_action_and_preserve_audit_history():
    exc_id = uuid.uuid4()
    shp_id = uuid.uuid4()
    shp_obj = SimpleNamespace(id=shp_id, carrier_name="Alpha Logistics", carrier_code="ALPHA-01")
    exc_obj = SimpleNamespace(
        id=exc_id,
        shipment_id=shp_id,
        shipment=shp_obj,
        status=ExceptionStatus.OPEN.value,
        root_cause=None,
        recommended_action=None,
    )

    exc_repo = AsyncMock()
    exc_repo.get_by_id = AsyncMock(return_value=exc_obj)
    exc_repo.update = AsyncMock(return_value=exc_obj)
    exc_repo.add_audit_log = AsyncMock()

    session = AsyncMock()
    service = ExceptionService(session=session)
    service.repository = exc_repo
    analyst = _make_user(email="analyst@bridges.com", full_name="Control Analyst")
    req = ExceptionRecommendRequest(
        root_cause="Hub congestion",
        recommended_action="Reroute via NH16 bypass and inspect reefer seal",
        operational_instructions="Confirm departure within 45 mins",
        awaiting_carrier=True,
    )

    with patch("app.modules.audit.service.AuditService.record_event", new=AsyncMock()):
        updated = await service.recommend_action(
            exc_id,
            req,
            actor_id=analyst.id,
            actor_name=analyst.full_name,
            actor_role="Control Tower Analyst",
        )
        assert updated.status == ExceptionStatus.AWAITING_CARRIER_RESPONSE.value
        assert "NH16 bypass" in updated.recommended_action
        exc_repo.add_audit_log.assert_awaited_once()


@pytest.mark.asyncio
async def test_start_shipment_moves_to_in_transit_and_blocks_duplicate():
    shp_id = uuid.uuid4()
    shipment = SimpleNamespace(
        id=shp_id,
        tracking_number="TRK-DEMO-1",
        status="ASSIGNED",
        origin_city="Vizag",
        carrier_name="Alpha Logistics",
        carrier_code="ALPHA-01",
        raw_metadata={},
    )
    shp_repo = AsyncMock()
    shp_repo.get_by_id = AsyncMock(return_value=shipment)
    shp_repo.update_status = AsyncMock(side_effect=lambda shipment, new_status: setattr(shipment, "status", new_status) or shipment)
    shp_repo.session = MagicMock()
    shp_repo.session.add = MagicMock()
    shp_repo.session.commit = AsyncMock()

    service = ShipmentService(repository=shp_repo)
    carrier = _make_user(email="dispatch@alpha.com", full_name="Alpha Logistics")

    with patch("app.modules.audit.service.AuditService.record_event", new=AsyncMock()):
        started = await service.start_shipment(
            shp_id,
            actor_id=carrier.id,
            actor_name=carrier.full_name,
            actor_role="Carrier",
        )
        assert started.status == "IN_TRANSIT"
        assert started.raw_metadata.get("started_by_name") == "Alpha Logistics"

        # Second click must be rejected without duplicate start event
        with pytest.raises(ValidationException):
            await service.start_shipment(
                shp_id,
                actor_id=carrier.id,
                actor_name=carrier.full_name,
                actor_role="Carrier",
            )
