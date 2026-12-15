"""Unit tests for Regional Context, Multi-Currency FX, Cost Engine, UC-03 QA Gate, UC-05 SLA Gate, and Location-Aware AI."""

import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest

from app.core.exceptions import ValidationException
from app.core.regional_context import RegionalContextResolver
from app.integrations.geo.adapter import GeocodingAdapter
from app.modules.exceptions.models import ExceptionStatus, ExceptionType
from app.modules.exceptions.schemas import ExceptionCloseRequest
from app.modules.exceptions.service import ExceptionService
from app.modules.finance.exchange_service import ExchangeRateService
from app.modules.impact.cost_engine import RegionalCostEstimationEngine
from app.modules.sla.schemas import SLARuleCreate


# ---------------------------------------------------------------------------
# Phase 1: RegionalContextResolver & GeocodingAdapter
# ---------------------------------------------------------------------------


def test_regional_context_prefers_exception_location_and_preserves_contractual_currency():
    ctx = RegionalContextResolver.resolve(
        user_prefs={"preferred_country": "IN", "preferred_currency": "INR"},
        origin_city="Los Angeles",
        destination_city="Chicago",
        exception_city="Mumbai",
        contractual_currency="USD",
        location_source="SHIPMENT_TELEMETRY",
    )
    assert ctx.exception_country == "IN"
    assert ctx.operational_currency == "INR"
    assert ctx.operational_timezone == "Asia/Kolkata"
    assert ctx.contractual_currency == "USD"  # Never auto-converted to INR!
    assert ctx.display_currency == "INR"


def test_regional_context_resolves_european_corridor():
    ctx = RegionalContextResolver.resolve(
        user_prefs={"preferred_country": "DE"},
        origin_city="Berlin",
        destination_city="Frankfurt",
    )
    assert ctx.exception_country == "DE"
    assert ctx.operational_currency == "EUR"
    assert ctx.operational_timezone == "Europe/Berlin"
    assert ctx.unit_system == "METRIC"


def test_geocoding_adapter_haversine_and_approximation_flag():
    km = GeocodingAdapter.haversine_km(19.0760, 72.8777, 18.5204, 73.8567)  # Mumbai -> Pune
    assert 110.0 < km < 130.0
    route = GeocodingAdapter.estimate_route_distance(19.0760, 72.8777, 18.5204, 73.8567)
    assert route["is_approximation"] is True
    assert route["method"] == "STRAIGHT_LINE_HAVERSINE_APPROXIMATION"
    assert route["distance_km"] == km


# ---------------------------------------------------------------------------
# Phase 2: ExchangeRateService (Decimal, No Silent 1.0 Fallback, Stale Flag)
# ---------------------------------------------------------------------------


def test_exchange_service_identity_and_decimal_conversion():
    now = datetime.now(timezone.utc)
    svc = ExchangeRateService(rates_against_usd={"INR": (Decimal("83.50"), now, "ADMIN_CONFIGURED")})
    same = svc.convert(Decimal("100.00"), "USD", "USD")
    assert same.conversion_status == "IDENTITY"
    assert same.converted_amount == Decimal("100.00")

    conv = svc.convert(Decimal("100.00"), "USD", "INR")
    assert conv.conversion_status == "CONVERTED"
    assert conv.converted_amount == Decimal("8350.00")


def test_exchange_service_unavailable_never_fabricates_rate():
    svc = ExchangeRateService()
    res = svc.convert(Decimal("250.00"), "USD", "JPY")
    assert res.conversion_status == "UNAVAILABLE"
    assert res.converted_amount is None
    assert res.exchange_rate is None


def test_exchange_service_flags_stale_rates():
    old_ts = datetime.now(timezone.utc) - timedelta(hours=48)
    svc = ExchangeRateService(
        rates_against_usd={"EUR": (Decimal("0.90"), old_ts, "ECB")},
        max_rate_age_hours=24,
    )
    res = svc.convert(Decimal("90.00"), "EUR", "USD")
    assert res.conversion_status == "STALE"
    assert res.is_stale is True
    assert res.converted_amount == Decimal("100.00")


# ---------------------------------------------------------------------------
# Phase 3: RegionalCostEstimationEngine
# ---------------------------------------------------------------------------


def test_cost_engine_fuel_labor_and_net_avoided_loss():
    engine = RegionalCostEstimationEngine()
    fuel = engine.calculate_fuel_cost(
        additional_distance_km=120,
        fuel_efficiency_km_per_liter=4,
        regional_fuel_price_per_liter=95,
        currency="INR",
    )
    assert fuel.amount == Decimal("2850.00")
    assert fuel.is_verified is True

    labor = engine.calculate_labor_cost(hours=50, hourly_rate=300, currency="INR")
    assert labor.amount == Decimal("15000.00")

    net = engine.calculate_net_avoided_loss(
        estimated_loss_without_recovery=500000,
        estimated_residual_loss=0,
        recovery_cost=50000,
        currency="INR",
    )
    assert net["estimated_net_avoided_loss"] == 450000.0
    assert net["currency"] == "INR"


def test_cost_engine_accumulates_failed_and_successful_recovery_costs():
    engine = RegionalCostEstimationEngine()
    actions = [
        {"status": "FAILED", "actual_cost": 4000},
        {"status": "COMPLETED", "actual_cost": 8000},
    ]
    res = engine.calculate_actual_exception_cost(
        recovery_actions=actions,
        sla_penalty_amount=1500,
        currency="INR",
    )
    assert res["failed_recovery_cost"] == 4000.0
    assert res["successful_recovery_cost"] == 8000.0
    assert res["total_actual_cost"] == 13500.0


def test_cost_engine_marks_missing_regional_rates_as_unverified():
    engine = RegionalCostEstimationEngine()
    ctx = RegionalContextResolver.resolve(exception_city="Mumbai")
    est = engine.estimate_recovery_cost(regional_context=ctx, estimated_hours=3.0)
    assert est.source_type == "REGIONAL_RATE_REQUIRED"
    assert est.is_verified is False
    assert est.total_estimated_cost is None
    assert len(est.data_limitations) >= 1


# ---------------------------------------------------------------------------
# Phase 5: UC-03 Quality Clearance Gate & UC-05 SLA Approval Gate
# ---------------------------------------------------------------------------


@pytest.mark.asyncio
async def test_uc03_temperature_excursion_requires_quality_clearance_before_close():
    exc_id = uuid.uuid4()
    fake_exc = SimpleNamespace(
        id=exc_id,
        shipment_id=uuid.uuid4(),
        exception_type=ExceptionType.TEMPERATURE_EXCURSION.value,
        status=ExceptionStatus.RESOLVED.value,
        resolution_notes="Temp stabilized",
        quality_cleared_at=None,
        quality_cleared_by=None,
        cargo_disposition=None,
        shipment=SimpleNamespace(carrier_code="CAR-1"),
    )

    repo = MagicMock()
    repo.get_by_id = AsyncMock(return_value=fake_exc)
    repo.update = AsyncMock(return_value=fake_exc)
    repo.add_audit_log = AsyncMock()

    svc = ExceptionService(session=AsyncMock())
    svc.repository = repo

    with pytest.raises(ValidationException, match="Quality Clearance"):
        await svc.close_exception(exc_id, ExceptionCloseRequest(resolution_notes="Close now"))

    await svc.record_quality_clearance(
        exception_id=exc_id,
        cargo_disposition="RELEASED",
        notes="QA lab verified 2-8C stability",
        actor_id=uuid.uuid4(),
        actor_name="QA Officer",
        actor_role="Warehouse Supervisor",
    )
    assert fake_exc.quality_cleared_at is not None
    assert fake_exc.cargo_disposition == "RELEASED"

    closed = await svc.close_exception(exc_id, ExceptionCloseRequest(resolution_notes="Closed post QA"))
    assert closed.status == ExceptionStatus.CLOSED.value


def test_uc05_sla_rule_create_supports_contractual_currency_and_draft_status():
    rule = SLARuleCreate(
        rule_code="SLA-DE-01",
        name="Cold-Chain Europe",
        contractual_currency="EUR",
        applicable_countries=["DE", "FR"],
        rag_extracted=True,
        approval_status="DRAFT",
        is_active=False,
    )
    assert rule.contractual_currency == "EUR"
    assert rule.approval_status == "DRAFT"
    assert rule.is_active is False


# ---------------------------------------------------------------------------
# Phase 7: Cross-Border, Geolocation Denial, Missing Pricing & AI Fallback
# ---------------------------------------------------------------------------


def test_indian_user_indian_shipment_uses_inr():
    ctx = RegionalContextResolver.resolve(
        user_prefs={"preferred_country": "IN", "preferred_currency": "INR"},
        origin_city="Mumbai",
        destination_city="Bengaluru",
        exception_city="Pune",
    )
    assert ctx.user_country == "IN"
    assert ctx.display_currency == "INR"
    assert ctx.operational_currency == "INR"
    assert ctx.operational_timezone == "Asia/Kolkata"
    assert ctx.unit_system == "METRIC"


def test_us_user_us_shipment_uses_usd():
    ctx = RegionalContextResolver.resolve(
        user_prefs={"preferred_country": "US", "preferred_currency": "USD"},
        origin_city="Chicago",
        destination_city="Dallas",
    )
    assert ctx.user_country == "US"
    assert ctx.display_currency == "USD"
    assert ctx.operational_currency == "USD"
    assert ctx.unit_system == "IMPERIAL"


def test_indian_user_german_shipment_keeps_eur_operational_and_inr_display():
    ctx = RegionalContextResolver.resolve(
        user_prefs={"preferred_country": "IN", "preferred_currency": "INR"},
        origin_city="Berlin",
        destination_city="Munich",
        exception_city="Frankfurt",
        contractual_currency="EUR",
    )
    assert ctx.display_currency == "INR"
    assert ctx.operational_currency == "EUR"
    assert ctx.contractual_currency == "EUR"
    assert ctx.exception_country == "DE"


def test_cross_border_shipment_preserves_contractual_currency_separately():
    ctx = RegionalContextResolver.resolve(
        user_prefs={"preferred_country": "GB", "preferred_currency": "GBP"},
        origin_city="London",
        destination_city="Paris",
        current_city="Paris",
        contractual_currency="USD",
    )
    assert ctx.shipment_origin_country == "GB"
    assert ctx.shipment_destination_country == "FR"
    assert ctx.operational_currency == "EUR"
    assert ctx.display_currency == "GBP"
    assert ctx.contractual_currency == "USD"


def test_location_permission_denial_and_manual_override():
    geo = GeocodingAdapter.reverse_geocode_coords(None, None)
    assert geo["valid"] is False
    assert geo["source"] == "INVALID_COORDINATES"

    ctx = RegionalContextResolver.resolve(
        user_prefs={"preferred_country": "JP", "preferred_currency": "JPY"},
    )
    assert ctx.display_currency == "JPY"
    assert ctx.operational_currency == "JPY"


def test_ai_provider_failure_returns_deterministic_fallback_recovery():
    from app.modules.ai.service import AIService

    svc = AIService(db=AsyncMock())
    exc_id = uuid.uuid4()
    fallback = svc._fallback_recovery(
        exc_id,
        {"exception_type": "TEMPERATURE_EXCURSION", "severity": "CRITICAL"},
    )
    assert "deterministic_fallback" in fallback.provider
    assert fallback.suggested_action_type
    assert fallback.rationale

