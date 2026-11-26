"""Webhooks & Data Conversion REST API Endpoints.

Provides endpoints for ingesting, transforming, and persisting webhook events
from Mendix, IoT telematics devices, Carrier EDI, and custom ERP systems.
"""

from typing import Any, Dict, List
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
    service: WebhookService = Depends(get_webhook_service),
) -> ApiResponse[WebhookConversionResult]:
    """Helper for testing: synthesizes realistic incoming external payload and converts it live."""
    if simulation_type == "thermal_breach":
        payload = {
            "tracking_number": "BRG-2843",
            "temperature": -12.4,
            "latitude": 38.8951,
            "longitude": -77.0364,
            "speed_kmh": 72.5,
            "event_code": "TEMPERATURE_BREACH",
            "notes": "Cryogenic container primary sensor exceeded -20.0C limit",
        }
        source = "iot_telemetry"
    elif simulation_type == "carrier_scan":
        payload = {
            "tracking_number": "BRG-1092",
            "status": "OUT_FOR_DELIVERY",
            "location_name": "Chicago, IL Freight Depot",
            "latitude": 41.8781,
            "longitude": -87.6298,
            "event_code": "OUT_FOR_DELIVERY",
            "notes": "Loaded on final mile distribution vehicle",
        }
        source = "carrier_status"
    elif simulation_type == "mendix_shipment":
        payload = {
            "mendixId": f"MDX-SHP-{int(datetime.now().timestamp()) % 10000}",
            "orderNumber": f"ORD-2026-{int(datetime.now().timestamp()) % 10000}",
            "trackingNumber": f"BRG-{int(datetime.now().timestamp()) % 10000}",
            "statusCode": "IN_TRANSIT",
            "transportType": "ROAD",
            "carrier": {"code": "SWIFT", "name": "Swift Logistics Express"},
            "origin_city": "Memphis, TN",
            "destination_city": "Chicago, IL",
            "total_weight_kg": 1420.0,
            "total_packages": 18,
        }
        source = "mendix"
    else:
        payload = {
            "tracking_number": "BRG-4401",
            "latitude": 32.7767,
            "longitude": -96.7970,
            "temperature": 19.5,
            "speed_kmh": 68.0,
            "event_code": "GPS_PING",
            "notes": "Standard telemetry breadcrumb on I-35 corridor",
        }
        source = "iot_telemetry"

    result = await service.process_webhook(payload=payload, explicit_source=source)
    return ApiResponse(
        success=True,
        data=result,
        message=f"Simulation ({simulation_type}) ingested and converted successfully.",
        correlation_id=get_correlation_id(),
    )
