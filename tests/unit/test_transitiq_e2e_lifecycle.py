"""End-to-End TransitIQ Lifecycle, Deduplication, Recovery Failure, and RBAC Tests."""

import uuid
from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.core.exceptions import ValidationException
from app.modules.exceptions.models import (
    ExceptionSeverity,
    ExceptionStatus,
    ExceptionType,
    ShipmentException,
)
from app.modules.exceptions.schemas import ExceptionCreateRequest
from app.modules.exceptions.service import ExceptionService
from app.modules.recovery.models import RecoveryPlan, RecoveryPlanType, RecoveryStatus
from app.modules.recovery.service import RecoveryService
from app.modules.shipments.models import Shipment
from app.modules.shipments.service import ShipmentService


def _make_shipment(status: str = "CREATED", carrier_code: str = "BD-001") -> Shipment:
    return Shipment(
        id=uuid.uuid4(),
        external_reference=f"REF-{uuid.uuid4().hex[:6]}",
        order_number=f"ORD-{uuid.uuid4().hex[:6]}",
        tracking_number=f"TRK-{uuid.uuid4().hex[:6]}",
        source_system="MANUAL",
        status=status,
        transport_mode="ROAD",
        carrier_code=carrier_code,
        carrier_name="Blue Dart",
        origin_city="Mumbai",
        destination_city="Delhi",
        raw_metadata={},
    )


@pytest.mark.asyncio
async def test_shipment_assignment_reject_requires_reason_and_records_history():
    session = AsyncMock()
    session.commit = AsyncMock()
    repo = AsyncMock()
    repo.session = session
    shp = _make_shipment(status="ASSIGNED")
    repo.get_by_id = AsyncMock(return_value=shp)
    svc = ShipmentService(repository=repo)

    with pytest.raises(ValidationException):
        await svc.respond_to_assignment(shp.id, accept=False, reason="")

    updated = await svc.respond_to_assignment(
        shp.id,
        accept=False,
        reason="No refrigerated unit available",
        actor_name="Blue Dart Ops",
    )
    assert updated.status == "ASSIGNMENT_REJECTED"
    assert len(updated.raw_metadata["assignment_history"]) == 1
    assert updated.raw_metadata["assignment_history"][0]["decision"] == "REJECTED"


@pytest.mark.asyncio
async def test_shipment_lifecycle_warehouse_pickup_arrival_and_close_blocked_by_open_exception():
    session = AsyncMock()
    session.commit = AsyncMock()
    repo = AsyncMock()
    repo.session = session
    shp = _make_shipment(status="SCHEDULED")
    repo.get_by_id = AsyncMock(return_value=shp)
    svc = ShipmentService(repository=repo)

    await svc.confirm_warehouse_preparation(shp.id, actor_name="WH Lead")
    assert shp.status == "LOADING"

    await svc.confirm_pickup(shp.id, actor_name="Carrier Driver")
    assert shp.status == "PICKED_UP"

    shp.status = "IN_TRANSIT"
    await svc.confirm_arrival(shp.id, actor_name="Carrier Driver")
    assert shp.status == "ARRIVED_AT_DESTINATION"

    # Cannot close while not DELIVERED
    with pytest.raises(ValidationException):
        await svc.close_shipment(shp.id)

    # Cannot close DELIVERED shipment if an active exception remains
    shp.status = "DELIVERED"
    open_exc = MagicMock(title="Late Delivery", status="OPEN")
    res_mock = MagicMock()
    res_mock.scalars.return_value.first.return_value = open_exc
    session.execute = AsyncMock(return_value=res_mock)

    with pytest.raises(ValidationException):
        await svc.close_shipment(shp.id)

    # Once clear, closure succeeds
    res_mock.scalars.return_value.first.return_value = None
    closed = await svc.close_shipment(shp.id, notes="All PODs verified")
    assert closed.status == "CLOSED"


@pytest.mark.asyncio
async def test_exception_deduplication_increments_occurrence_count():
    session = AsyncMock()
    shp = _make_shipment(status="IN_TRANSIT")
    existing_exc = ShipmentException(
        id=uuid.uuid4(),
        shipment_id=shp.id,
        exception_type=ExceptionType.TEMPERATURE_EXCURSION.value,
        severity=ExceptionSeverity.MEDIUM.value,
        status=ExceptionStatus.OPEN.value,
        title="Temp Excursion",
        description="Temp 11C",
        metadata_payload={"observations": []},
        correlation_id="temp-corr-1",
        occurrence_count=1,
    )

    exec_result = MagicMock()
    exec_result.scalars.return_value.first.return_value = existing_exc
    session.execute = AsyncMock(return_value=exec_result)

    svc = ExceptionService(session=session)
    svc.shipment_repo = AsyncMock()
    svc.shipment_repo.get_by_id = AsyncMock(return_value=shp)
    svc.repository = AsyncMock()
    svc.repository.update = AsyncMock(return_value=existing_exc)
    svc.repository.add_audit_log = AsyncMock()
    svc.repository.get_by_id = AsyncMock(return_value=existing_exc)

    req = ExceptionCreateRequest(
        shipment_id=shp.id,
        exception_type=ExceptionType.TEMPERATURE_EXCURSION,
        severity=ExceptionSeverity.CRITICAL,
        title="Temp Excursion",
        description="Temp spiked to 14C",
        metadata_payload={"correlation_id": "temp-corr-1"},
    )
    out = await svc.create_exception(req)
    assert out.id == existing_exc.id
    assert out.occurrence_count == 2
    assert out.severity == ExceptionSeverity.CRITICAL.value
    assert len(out.metadata_payload["observations"]) == 1


@pytest.mark.asyncio
async def test_exception_acknowledge_and_reopen_rules():
    session = AsyncMock()
    exc = ShipmentException(
        id=uuid.uuid4(),
        shipment_id=uuid.uuid4(),
        exception_type=ExceptionType.DELAY.value,
        severity=ExceptionSeverity.HIGH.value,
        status=ExceptionStatus.OPEN.value,
        title="Delay",
        description="Traffic delay",
        metadata_payload={},
    )
    svc = ExceptionService(session=session)
    svc.repository = AsyncMock()
    svc.repository.get_by_id = AsyncMock(return_value=exc)
    svc.repository.update = AsyncMock(return_value=exc)
    svc.repository.add_audit_log = AsyncMock()

    acked = await svc.acknowledge_exception(exc.id, remarks="Reviewing corridor", actor_name="Analyst 1")
    assert acked.status == ExceptionStatus.ACKNOWLEDGED.value
    assert acked.acknowledged_by == "Analyst 1"

    # Duplicate acknowledgement must be rejected
    with pytest.raises(ValidationException):
        await svc.acknowledge_exception(exc.id, actor_name="Analyst 1")

    # Reopening requires RESOLVED or CLOSED and a non-empty reason
    exc.status = ExceptionStatus.CLOSED.value
    with pytest.raises(ValidationException):
        await svc.reopen_exception(exc.id, reason="   ")

    reopened = await svc.reopen_exception(exc.id, reason="Customer reported recurring damage")
    assert reopened.status == ExceptionStatus.REOPENED.value


@pytest.mark.asyncio
async def test_failed_recovery_preserves_plan_and_returns_exception_to_under_analysis():
    session = AsyncMock()
    exc_id = uuid.uuid4()
    plan = RecoveryPlan(
        id=uuid.uuid4(),
        exception_id=exc_id,
        plan_type=RecoveryPlanType.VEHICLE_REPLACEMENT.value,
        status=RecoveryStatus.DISPATCHED.value,
        carrier_code="BD-001",
        carrier_name="Blue Dart",
        estimated_cost=500.0,
    )
    exc = ShipmentException(
        id=exc_id,
        shipment_id=uuid.uuid4(),
        exception_type=ExceptionType.VEHICLE_BREAKDOWN.value,
        severity=ExceptionSeverity.CRITICAL.value,
        status=ExceptionStatus.IN_PROGRESS.value,
        title="Breakdown",
        description="Axle failure",
        metadata_payload={},
    )

    svc = RecoveryService(session=session)
    svc.recovery_repo = AsyncMock()
    svc.recovery_repo.get_by_id = AsyncMock(return_value=plan)
    svc.recovery_repo.update = AsyncMock(return_value=plan)
    svc.recovery_repo.add_audit_log = AsyncMock()
    svc.exception_repo = AsyncMock()
    svc.exception_repo.get_by_id = AsyncMock(return_value=exc)
    svc.exception_repo.update = AsyncMock(return_value=exc)
    svc.exception_repo.add_audit_log = AsyncMock()

    with pytest.raises(ValidationException):
        await svc.fail_plan(plan.id, reason="")

    failed = await svc.fail_plan(plan.id, reason="Tow truck breakdown", actual_cost_usd=275.0)
    assert failed.status == RecoveryStatus.FAILED.value
    assert failed.actual_cost_usd == 275.0
    assert exc.status == ExceptionStatus.UNDER_ANALYSIS.value


@pytest.mark.asyncio
async def test_resolution_verification_pass_and_fail_flow():
    session = AsyncMock()
    exc = ShipmentException(
        id=uuid.uuid4(),
        shipment_id=uuid.uuid4(),
        exception_type=ExceptionType.DELAY.value,
        severity=ExceptionSeverity.HIGH.value,
        status=ExceptionStatus.OPEN.value,
        title="Delay",
        description="Corridor congestion",
        metadata_payload={},
    )
    svc = ExceptionService(session=session)
    svc.repository = AsyncMock()
    svc.repository.get_by_id = AsyncMock(return_value=exc)
    svc.repository.update = AsyncMock(return_value=exc)
    svc.repository.add_audit_log = AsyncMock()
    svc._restore_shipment_in_transit_if_clear = AsyncMock()

    # Cannot verify before Carrier confirmation (OPEN)
    with pytest.raises(ValidationException):
        await svc.verify_resolution(exc.id, verified=True)

    # Failed verification returns to UNDER_ANALYSIS
    exc.status = ExceptionStatus.UNDER_VERIFICATION.value
    res_fail = await svc.verify_resolution(exc.id, verified=False, verification_notes="GPS still stationary")
    assert res_fail.status == ExceptionStatus.UNDER_ANALYSIS.value

    # Passed verification transitions to RESOLVED
    exc.status = ExceptionStatus.RESOLUTION_SUBMITTED.value
    res_ok = await svc.verify_resolution(exc.id, verified=True, verification_notes="Movement resumed")
    assert res_ok.status == ExceptionStatus.RESOLVED.value
