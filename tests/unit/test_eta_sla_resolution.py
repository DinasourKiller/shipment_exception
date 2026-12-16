"""Unit tests for Shipment ETA recalculation, SLARule binding, and early/exceeded resolution SLA evaluation."""

import uuid
from datetime import datetime, timedelta, timezone
from unittest.mock import AsyncMock, MagicMock

import pytest

from app.modules.exceptions.models import ExceptionSeverity, ExceptionStatus, ExceptionType, ShipmentException
from app.modules.exceptions.service import ExceptionService
from app.modules.shipments.models import Shipment


def _make_shipment(orig_eta: datetime) -> Shipment:
    return Shipment(
        id=uuid.uuid4(),
        external_reference="SHP-ETA-001",
        order_number="ORD-ETA-001",
        tracking_number="TRK-ETA-001",
        source_system="MANUAL",
        status="IN_TRANSIT",
        transport_mode="ROAD",
        carrier_code="TEST-CAR",
        carrier_name="Test Carrier",
        origin_city="Vizag",
        origin_country="IN",
        destination_city="Hyderabad",
        destination_country="IN",
        total_weight_kg=500.0,
        total_packages=10,
        estimated_delivery=orig_eta,
        original_estimated_delivery=orig_eta,
        raw_metadata={},
    )


@pytest.mark.asyncio
async def test_recalculate_shipment_eta_preserves_original_and_logs_history():
    session = AsyncMock()
    svc = ExceptionService(session)
    svc.repository = MagicMock()
    svc.repository.add_audit_log = AsyncMock()

    orig_eta = datetime.now(timezone.utc) + timedelta(hours=6)
    shp = _make_shipment(orig_eta)
    exc = ShipmentException(
        id=uuid.uuid4(),
        shipment_id=shp.id,
        exception_type=ExceptionType.DELAY.value,
        severity=ExceptionSeverity.HIGH.value,
        status=ExceptionStatus.OPEN.value,
        title="Highway delay",
        description="Traffic congestion",
        metadata_payload={
            "sla_rule_snapshot": {
                "grace_period_minutes": 30,
                "delay_penalty_per_hour": 400.0,
                "max_penalty_cap": 5000.0,
                "contractual_currency": "USD",
            }
        },
        created_at=datetime.now(timezone.utc),
    )

    new_eta = await svc.recalculate_shipment_eta(
        shipment=shp,
        delay_hours=3.0,
        reason="AI estimated 3h recovery",
        trigger_exception=exc,
    )

    assert shp.original_estimated_delivery == orig_eta
    assert new_eta == orig_eta + timedelta(hours=3.0)
    assert shp.revised_eta == new_eta
    assert shp.total_delay_hours == 3.0
    assert len(shp.raw_metadata["eta_history"]) == 1
    assert exc.metadata_payload["sla_eta_impact"]["sla_impacted"] is True
    assert exc.metadata_payload["sla_eta_impact"]["projected_penalty"] == 1000.0  # 2.5h * $400
    svc.repository.add_audit_log.assert_awaited_once()


@pytest.mark.asyncio
async def test_evaluate_resolution_sla_resolved_early():
    session = AsyncMock()
    svc = ExceptionService(session)
    svc.repository = MagicMock()
    svc.repository.add_audit_log = AsyncMock()

    created = datetime.now(timezone.utc) - timedelta(hours=1)
    est_resolve = created + timedelta(hours=4)
    sla_breach = created + timedelta(hours=6)

    exc = ShipmentException(
        id=uuid.uuid4(),
        shipment_id=uuid.uuid4(),
        exception_type=ExceptionType.DELAY.value,
        severity=ExceptionSeverity.HIGH.value,
        status=ExceptionStatus.IN_PROGRESS.value,
        title="Delay",
        description="Delay desc",
        created_at=created,
        estimated_resolve_at=est_resolve,
        sla_breach_at=sla_breach,
        is_sla_breached=False,
        metadata_payload={},
    )

    resolved_at = datetime.now(timezone.utc)
    await svc.evaluate_resolution_sla(exc, resolved_at)

    assert exc.resolution_sla_status == "RESOLVED_EARLY"
    assert exc.actual_recovery_hours == pytest.approx(1.0, abs=0.05)
    assert exc.sla_variance_hours < 0
    assert exc.is_sla_breached is False
    assert exc.assessed_penalty_amount == 0.0
    svc.repository.add_audit_log.assert_awaited_once()


@pytest.mark.asyncio
async def test_evaluate_resolution_sla_breached_with_capped_penalty():
    session = AsyncMock()
    svc = ExceptionService(session)
    svc.repository = MagicMock()
    svc.repository.add_audit_log = AsyncMock()

    created = datetime.now(timezone.utc) - timedelta(hours=10)
    est_resolve = created + timedelta(hours=2)
    sla_breach = created + timedelta(hours=4)

    exc = ShipmentException(
        id=uuid.uuid4(),
        shipment_id=uuid.uuid4(),
        exception_type=ExceptionType.DELAY.value,
        severity=ExceptionSeverity.CRITICAL.value,
        status=ExceptionStatus.IN_PROGRESS.value,
        title="Critical Delay",
        description="Delay desc",
        created_at=created,
        estimated_resolve_at=est_resolve,
        sla_breach_at=sla_breach,
        is_sla_breached=False,
        metadata_payload={
            "sla_rule_snapshot": {
                "grace_period_minutes": 30,
                "delay_penalty_per_hour": 600.0,
                "max_penalty_cap": 2000.0,
                "contractual_currency": "USD",
            }
        },
    )

    resolved_at = datetime.now(timezone.utc)
    await svc.evaluate_resolution_sla(exc, resolved_at)

    assert exc.resolution_sla_status == "SLA_BREACHED"
    assert exc.is_sla_breached is True
    assert exc.sla_variance_hours == pytest.approx(8.0, abs=0.05)
    assert exc.assessed_penalty_amount == 2000.0  # capped at max_penalty_cap
    svc.repository.add_audit_log.assert_awaited_once()
