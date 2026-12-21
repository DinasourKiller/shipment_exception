"""Webhooks & Data Conversion REST API Endpoints.

Provides endpoints for ingesting, transforming, and persisting webhook events
from Mendix, IoT telematics devices, Carrier EDI, and custom ERP systems.
"""

from datetime import datetime
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, Query, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.schemas import ApiResponse
from app.core.logging import get_correlation_id
from app.core.permissions import require_roles
from app.database.connection import get_db_session
from app.modules.webhooks.schemas import (
    WebhookConversionResult,
    WebhookIngestRequest,
    WebhookLogItem,
)
from app.modules.webhooks.service import WebhookService

router = APIRouter(dependencies=[Depends(require_roles("System Administrator", "Control Tower Analyst"))])


def get_webhook_service(session: AsyncSession = Depends(get_db_session)) -> WebhookService:
    return WebhookService(session)


@router.post(
    "/ingest",
    response_model=ApiResponse[WebhookConversionResult],
    status_code=status.HTTP_200_OK,
    summary="Universal Webhook Ingestion & Conversion Endpoint",
)
async def ingest_webhook(
    request: WebhookIngestRequest,
    service: WebhookService = Depends(get_webhook_service),
) -> ApiResponse[WebhookConversionResult]:
    """Ingests, detects payload format, converts to canonical database entities, and broadcasts via WebSocket."""
    result = await service.process_webhook(
        payload=request.payload,
        explicit_source=request.source,
        event_type_hint=request.event_type,
    )
    return ApiResponse(
        success=True,
        data=result,
        message=result.message,
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/mendix",
    response_model=ApiResponse[WebhookConversionResult],
    status_code=status.HTTP_200_OK,
    summary="Dedicated Mendix ERP Webhook Listener",
)
async def ingest_mendix_webhook(
    payload: Dict[str, Any],
    service: WebhookService = Depends(get_webhook_service),
) -> ApiResponse[WebhookConversionResult]:
    """Ingests Mendix shipment payloads, normalizes via Canonical adapter, and upserts to database."""
    result = await service.process_webhook(
        payload=payload,
        explicit_source="mendix",
        event_type_hint="mendix.shipment.sync",
    )
    return ApiResponse(
        success=True,
        data=result,
        message=result.message,
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/telemetry",
    response_model=ApiResponse[WebhookConversionResult],
    status_code=status.HTTP_200_OK,
    summary="IoT GPS & Environmental Sensor Telemetry Webhook",
)
async def ingest_telemetry_webhook(
    payload: Dict[str, Any],
    service: WebhookService = Depends(get_webhook_service),
) -> ApiResponse[WebhookConversionResult]:
    """Ingests GPS, temperature, humidity, and speed pings; evaluates SLA thermal thresholds."""
    result = await service.process_webhook(
        payload=payload,
        explicit_source="iot_telemetry",
        event_type_hint="sensor.telemetry.ping",
    )
    return ApiResponse(
        success=True,
        data=result,
        message=result.message,
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/carrier",
    response_model=ApiResponse[WebhookConversionResult],
    status_code=status.HTTP_200_OK,
    summary="Carrier Status & Milestone Checkpoint Webhook",
)
async def ingest_carrier_webhook(
    payload: Dict[str, Any],
    service: WebhookService = Depends(get_webhook_service),
) -> ApiResponse[WebhookConversionResult]:
    """Ingests checkpoint scan events, arrival/departure timestamps, and electronic POD submissions."""
    result = await service.process_webhook(
        payload=payload,
        explicit_source="carrier_status",
        event_type_hint="carrier.checkpoint.scanned",
    )
    return ApiResponse(
        success=True,
        data=result,
        message=result.message,
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/dynamic/{connector_slug}",
    response_model=ApiResponse[WebhookConversionResult],
    status_code=status.HTTP_200_OK,
    summary="Dynamic Connector Webhook Endpoint",
)
async def ingest_dynamic_connector_webhook(
    connector_slug: str,
    payload: Dict[str, Any],
    session: AsyncSession = Depends(get_db_session),
    service: WebhookService = Depends(get_webhook_service),
) -> ApiResponse[WebhookConversionResult]:
    """Ingests any external JSON payload using the connector's saved field mappings."""
    from fastapi import HTTPException
    from datetime import datetime, timezone
    from app.modules.integrations_config.mapper import DynamicPayloadMapper
    from app.modules.integrations_config.schemas import FieldMappingPayload
    from app.modules.integrations_config.service import DynamicConfigService

    cfg_svc = DynamicConfigService(session)
    conn = await cfg_svc.get_connector_by_slug(connector_slug)
    if not conn or not conn.is_active:
        raise HTTPException(status_code=404, detail=f"Active connector '{connector_slug}' not found.")

    is_telemetry = conn.connector_type == "IOT_TELEMETRY"
    target_entity = "TELEMETRY" if is_telemetry else "SHIPMENT"
    saved_map = next((m for m in (conn.mappings or []) if m.entity_type == target_entity), None)
    mapping_cfg = (
        FieldMappingPayload(
            entity_type=target_entity,
            field_map=saved_map.field_map or {},
            status_map=saved_map.status_map or {},
            transport_map=saved_map.transport_map or {},
            unit_conversions=saved_map.unit_conversions or {},
        )
        if saved_map
        else None
    )

    if is_telemetry:
        normalized = DynamicPayloadMapper.map_to_telemetry(payload, mapping_cfg)
        explicit_source = "iot_telemetry"
    else:
        normalized = DynamicPayloadMapper.map_to_shipment(payload, mapping_cfg)
        explicit_source = conn.slug

    conn.last_synced_at = datetime.now(timezone.utc)
    result = await service.process_webhook(
        payload=normalized,
        explicit_source=explicit_source,
        event_type_hint=f"dynamic.{connector_slug}.{target_entity.lower()}",
    )
    return ApiResponse(
        success=True,
        data=result,
        message=result.message,
        correlation_id=get_correlation_id(),
    )


@router.get(
    "/history",
    response_model=ApiResponse[List[WebhookLogItem]],
    status_code=status.HTTP_200_OK,
    summary="List recently ingested webhooks and conversion statuses",
)
async def get_webhook_history(
    limit: int = Query(20, ge=1, le=100),
    service: WebhookService = Depends(get_webhook_service),
) -> ApiResponse[List[WebhookLogItem]]:
    """Returns recent webhook ingestion activities for operational auditing."""
    history = service.get_history(limit=limit)
    return ApiResponse(
        success=True,
        data=history,
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/simulate",
    response_model=ApiResponse[WebhookConversionResult],
    status_code=status.HTTP_200_OK,
    summary="Simulate incoming real-time webhook for live testing",
)
async def simulate_webhook(
    simulation_type: str = Query("telemetry", description="telemetry, thermal_breach, mendix_shipment, carrier_scan"),
    tracking_number: Optional[str] = Query(None, description="Optional existing shipment tracking number to target"),
    temperature: Optional[float] = Query(None, description="Optional temperature Celsius override"),
    latitude: Optional[float] = Query(None, description="Optional GPS latitude override"),
    longitude: Optional[float] = Query(None, description="Optional GPS longitude override"),
    service: WebhookService = Depends(get_webhook_service),
) -> ApiResponse[WebhookConversionResult]:
    """Helper for testing: synthesizes realistic incoming external payload and converts it live."""
    trk = (tracking_number or "").strip()
    if simulation_type == "thermal_breach":
        payload = {
            "tracking_number": trk or "BRG-2843",
            "temperature": temperature if temperature is not None else -12.4,
            "latitude": latitude if latitude is not None else 38.8951,
            "longitude": longitude if longitude is not None else -77.0364,
            "speed_kmh": 72.5,
            "event_code": "TEMPERATURE_BREACH",
            "notes": "Cryogenic container primary sensor exceeded -20.0C limit",
        }
        source = "iot_telemetry"
    elif simulation_type == "carrier_scan":
        payload = {
            "tracking_number": trk or "BRG-1092",
            "status": "IN_TRANSIT",
            "location_name": "Hyderabad Regional Hub",
            "latitude": latitude if latitude is not None else 17.3850,
            "longitude": longitude if longitude is not None else 78.4867,
            "event_code": "HUB_SCAN",
            "notes": "Scanned at transit hub via simulated carrier EDI",
        }
        source = "carrier_status"
    elif simulation_type == "mendix_shipment":
        suffix = int(datetime.now().timestamp()) % 10000
        payload = {
            "mendixId": f"MDX-SHP-{suffix}",
            "orderNumber": f"ORD-2026-{suffix}",
            "trackingNumber": trk or f"BRG-{suffix}",
            "statusCode": "IN_TRANSIT",
            "transportType": "ROAD",
            "carrier": {"code": "BD-001", "name": "Blue Dart"},
            "origin_city": "Vizag",
            "destination_city": "Hyderabad",
            "total_weight_kg": 1420.0,
            "total_packages": 18,
        }
        source = "mendix"
    else:
        payload = {
            "tracking_number": trk or "BRG-4401",
            "latitude": latitude if latitude is not None else 17.7307,
            "longitude": longitude if longitude is not None else 83.3044,
            "temperature": temperature if temperature is not None else 19.5,
            "speed_kmh": 68.0,
            "event_code": "GPS_PING",
            "notes": "Simulated IoT telemetry breadcrumb",
        }
        source = "iot_telemetry"

    result = await service.process_webhook(payload=payload, explicit_source=source)
    return ApiResponse(
        success=True,
        data=result,
        message=f"Simulation ({simulation_type}) ingested and converted successfully.",
        correlation_id=get_correlation_id(),
    )
