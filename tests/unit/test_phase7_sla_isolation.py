"""Regression tests for Phase 7 SLA carrier isolation and RAG approval gate."""

from datetime import datetime, timezone
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock
import uuid

import pytest

from app.modules.sla import router as sla_router
from app.modules.sla.schemas import SLARuleCreate


@pytest.mark.asyncio
async def test_create_sla_rule_forces_rag_draft_before_approval(monkeypatch):
    captured = {}

    async def fake_execute(_stmt):
        res = MagicMock()
        res.scalar_one_or_none.return_value = None
        return res

    async def fake_refresh(obj):
        obj.id = uuid.uuid4()
        obj.version = obj.version or 1
        obj.contractual_currency = obj.contractual_currency or "USD"
        obj.applicable_countries = obj.applicable_countries or []
        obj.created_at = datetime.now(timezone.utc)
        obj.updated_at = datetime.now(timezone.utc)
        captured["rule"] = obj

    session = MagicMock()
    session.execute = AsyncMock(side_effect=fake_execute)
    session.add = MagicMock()
    session.commit = AsyncMock()
    session.refresh = AsyncMock(side_effect=fake_refresh)

    payload = SLARuleCreate(
        rule_code="RAG-SLA-TEST-01",
        name="AI Extracted SLA",
        rag_extracted=True,
        approval_status="DRAFT",
        is_active=True,
    )
    resp = await sla_router.create_sla_rule(payload=payload, session=session)
    assert resp.success is True
    assert captured["rule"].approval_status == "DRAFT"
    assert captured["rule"].is_active is False


@pytest.mark.asyncio
async def test_list_sla_rules_isolates_carrier_to_own_and_global_rules(monkeypatch):
    now = datetime.now(timezone.utc)
    own_rule = SimpleNamespace(
        id=uuid.uuid4(),
        rule_code="SLA-ALPHA-01",
        name="Alpha Carrier SLA",
        tier="Tier 1 Strategic",
        modality="Ground",
        priority="HIGH",
        fleet_type="Ground",
        cargo_category="Normal",
        carrier_code="ALPHA-01",
        carrier_name="Alpha Logistics",
        customer_tier="Standard",
        customer_expectations=None,
        pickup_deadline_hours=2.0,
        delivery_deadline_hours=24.0,
        grace_period_minutes=30,
        delay_penalty_per_hour=500.0,
        max_penalty_cap=10000.0,
        target_compliance_pct=98.0,
        description=None,
        source_document=None,
        rag_extracted=False,
        is_active=True,
        contractual_currency="USD",
        applicable_countries=[],
        version=1,
        approval_status="APPROVED",
        approved_by=None,
        approved_at=None,
        effective_from=None,
        effective_to=None,
        created_at=now,
        updated_at=now,
    )
    other_rule = SimpleNamespace(**{**own_rule.__dict__, "id": uuid.uuid4(), "rule_code": "SLA-BETA-01", "carrier_code": "BETA-02", "carrier_name": "Beta Freight"})
    global_rule = SimpleNamespace(**{**own_rule.__dict__, "id": uuid.uuid4(), "rule_code": "SLA-GLOBAL-01", "carrier_code": None, "carrier_name": None})

    exec_res = MagicMock()
    exec_res.scalars.return_value.all.return_value = [own_rule, other_rule, global_rule]
    session = MagicMock()
    session.execute = AsyncMock(return_value=exec_res)

    monkeypatch.setattr(sla_router, "get_user_roles_set", AsyncMock(return_value={"Carrier"}))
    monkeypatch.setattr(sla_router, "get_carrier_identity_tokens", AsyncMock(return_value={"alpha-01", "alpha logistics"}))
    carrier_user = SimpleNamespace(id=uuid.uuid4(), email="alpha@carrier.test")

    resp = await sla_router.list_sla_rules(
        priority=None,
        fleet_type=None,
        cargo_category=None,
        carrier_code=None,
        limit=200,
        current_user=carrier_user,
        session=session,
    )  # type: ignore[arg-type]
    returned_codes = [r.rule_code for r in resp.data]
    assert "SLA-ALPHA-01" in returned_codes
    assert "SLA-GLOBAL-01" in returned_codes
    assert "SLA-BETA-01" not in returned_codes
