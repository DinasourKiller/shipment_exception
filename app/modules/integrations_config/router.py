"""FastAPI Router for Dynamic Integration Connectors & Operational Rule Configs."""

import uuid
from typing import Any, Dict, List

from fastapi import APIRouter, Depends, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.schemas import ApiResponse
from app.core.logging import get_correlation_id
from app.core.permissions import require_roles
from app.database.connection import get_db_session
from app.modules.audit.service import AuditService
from app.modules.authentication.models import User
from app.modules.integrations_config.mapper import DynamicPayloadMapper, discover_json_keys
from app.modules.integrations_config.schemas import (
    ConnectorCreateRequest,
    ConnectorResponse,
    ConnectorUpdateRequest,
    FieldMappingPayload,
    OperationalRuleBulkUpdateRequest,
    OperationalRuleResponse,
    TestTransformRequest,
)
from app.modules.integrations_config.service import PROVIDER_PRESETS, DynamicConfigService

router = APIRouter(prefix="/system", tags=["Dynamic Configuration"])


@router.get("/integrations/presets", response_model=ApiResponse[List[Dict[str, Any]]])
async def get_integration_presets(
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst")),
) -> ApiResponse[List[Dict[str, Any]]]:
    """Return built-in integration templates (Mendix, SAP, IoT GPS, Generic REST)."""
    return ApiResponse(success=True, data=PROVIDER_PRESETS, correlation_id=get_correlation_id())


@router.get("/integrations", response_model=ApiResponse[List[ConnectorResponse]])
async def list_integrations(
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst")),
) -> ApiResponse[List[ConnectorResponse]]:
    service = DynamicConfigService(session)
    items = await service.list_connectors()
    return ApiResponse(success=True, data=items, correlation_id=get_correlation_id())


@router.post("/integrations", response_model=ApiResponse[ConnectorResponse], status_code=status.HTTP_201_CREATED)
async def create_integration(
    body: ConnectorCreateRequest,
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[ConnectorResponse]:
    service = DynamicConfigService(session)
    created = await service.create_connector(body)
    await AuditService(session).record_event(
        action="INTEGRATION_CONNECTOR_CREATED",
        resource_type="INTEGRATION_CONNECTOR",
        resource_id=str(created.id),
        actor_id=current_user.id,
        state_after={"slug": created.slug, "preset": created.provider_preset, "sync_mode": created.sync_mode},
    )
    await session.commit()
    return ApiResponse(success=True, data=created, message=f"Connector '{created.name}' created.", correlation_id=get_correlation_id())


@router.patch("/integrations/{connector_id}", response_model=ApiResponse[ConnectorResponse])
async def update_integration(
    connector_id: uuid.UUID,
    body: ConnectorUpdateRequest,
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[ConnectorResponse]:
    service = DynamicConfigService(session)
    updated = await service.update_connector(connector_id, body)
    await AuditService(session).record_event(
        action="INTEGRATION_CONNECTOR_UPDATED",
        resource_type="INTEGRATION_CONNECTOR",
        resource_id=str(updated.id),
        actor_id=current_user.id,
        state_after={"slug": updated.slug, "is_active": updated.is_active},
    )
    await session.commit()
    return ApiResponse(success=True, data=updated, message=f"Connector '{updated.name}' updated.", correlation_id=get_correlation_id())


@router.delete("/integrations/{connector_id}", response_model=ApiResponse[Dict[str, str]])
async def delete_integration(
    connector_id: uuid.UUID,
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[Dict[str, str]]:
    service = DynamicConfigService(session)
    await service.delete_connector(connector_id)
    await AuditService(session).record_event(
        action="INTEGRATION_CONNECTOR_DELETED",
        resource_type="INTEGRATION_CONNECTOR",
        resource_id=str(connector_id),
        actor_id=current_user.id,
    )
    await session.commit()
    return ApiResponse(success=True, data={"deleted": str(connector_id)}, message="Connector deleted.", correlation_id=get_correlation_id())


@router.put("/integrations/{connector_id}/mappings", response_model=ApiResponse[ConnectorResponse])
async def upsert_integration_mapping(
    connector_id: uuid.UUID,
    body: FieldMappingPayload,
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[ConnectorResponse]:
    service = DynamicConfigService(session)
    updated = await service.upsert_mapping(connector_id, body)
    await session.commit()
    return ApiResponse(success=True, data=updated, message="Field mapping saved.", correlation_id=get_correlation_id())


@router.post("/integrations/{connector_id}/test", response_model=ApiResponse[Dict[str, Any]])
async def test_integration_connection(
    connector_id: uuid.UUID,
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[Dict[str, Any]]:
    service = DynamicConfigService(session)
    ok, latency_ms, detail = await service.test_connector_health(connector_id)
    await session.commit()
    return ApiResponse(
        success=ok,
        data={"healthy": ok, "latency_ms": latency_ms, "detail": detail},
        message=detail,
        correlation_id=get_correlation_id(),
    )


@router.post("/integrations/test-transform", response_model=ApiResponse[Dict[str, Any]])
async def test_payload_transform(
    body: TestTransformRequest,
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst")),
) -> ApiResponse[Dict[str, Any]]:
    """Preview how an arbitrary external JSON payload maps to Control Tower canonical format."""
    discovered_keys = discover_json_keys(body.sample_payload)
    if body.entity_type == "TELEMETRY":
        mapped = DynamicPayloadMapper.map_to_telemetry(body.sample_payload, body.mapping)
    else:
        mapped = DynamicPayloadMapper.map_to_shipment(body.sample_payload, body.mapping)
    return ApiResponse(
        success=True,
        data={"discovered_keys": discovered_keys, "canonical_preview": mapped},
        correlation_id=get_correlation_id(),
    )


@router.get("/rules", response_model=ApiResponse[List[OperationalRuleResponse]])
async def get_operational_rules(
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst")),
) -> ApiResponse[List[OperationalRuleResponse]]:
    service = DynamicConfigService(session)
    rows = await service.ensure_default_rules()
    await session.commit()
    items = [
        OperationalRuleResponse(
            rule_key=r.rule_key,
            category=r.category,
            label=r.label,
            description=r.description,
            value_type=r.value_type,
            value_json=r.value_json,
            default_value_json=r.default_value_json,
            unit=r.unit,
        )
        for r in rows
    ]
    return ApiResponse(success=True, data=items, correlation_id=get_correlation_id())


@router.put("/rules", response_model=ApiResponse[List[OperationalRuleResponse]])
async def update_operational_rules(
    body: OperationalRuleBulkUpdateRequest,
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[List[OperationalRuleResponse]]:
    service = DynamicConfigService(session)
    rows = await service.update_rules(body.rules)
    await AuditService(session).record_event(
        action="OPERATIONAL_RULES_UPDATED",
        resource_type="OPERATIONAL_RULES",
        resource_id="global",
        actor_id=current_user.id,
        state_after=body.rules,
    )
    await session.commit()
    items = [
        OperationalRuleResponse(
            rule_key=r.rule_key,
            category=r.category,
            label=r.label,
            description=r.description,
            value_type=r.value_type,
            value_json=r.value_json,
            default_value_json=r.default_value_json,
            unit=r.unit,
        )
        for r in rows
    ]
    return ApiResponse(success=True, data=items, message="Operational rules updated.", correlation_id=get_correlation_id())


@router.post("/rules/reset", response_model=ApiResponse[List[OperationalRuleResponse]])
async def reset_operational_rules(
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[List[OperationalRuleResponse]]:
    service = DynamicConfigService(session)
    rows = await service.reset_rules()
    await session.commit()
    items = [
        OperationalRuleResponse(
            rule_key=r.rule_key,
            category=r.category,
            label=r.label,
            description=r.description,
            value_type=r.value_type,
            value_json=r.value_json,
            default_value_json=r.default_value_json,
            unit=r.unit,
        )
        for r in rows
    ]
    return ApiResponse(success=True, data=items, message="Operational rules reset to defaults.", correlation_id=get_correlation_id())
