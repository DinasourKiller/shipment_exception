"""Pydantic Schemas for Universal Webhook Ingestion & Conversion."""

from datetime import datetime
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class WebhookIngestRequest(BaseModel):
    """Payload submitted to the universal webhook ingestion endpoint."""

    source: Optional[str] = Field(
        default="auto",
        description="Source identifier (auto, mendix, iot_telemetry, carrier_edi, sap_erp, custom)",
    )
    event_type: Optional[str] = Field(
        default=None,
        description="Optional event identifier (e.g. shipment.created, telemetry.ping, exception.detected)",
    )
    payload: Dict[str, Any] = Field(
        ...,
        description="Arbitrary external JSON payload to parse, convert, and persist",
    )


class WebhookConversionResult(BaseModel):
    """Normalized response reporting the outcome of webhook conversion and DB persistence."""

    webhook_id: str
    source_detected: str
    action_taken: str
    shipment_id: Optional[str] = None
    tracking_number: Optional[str] = None
    tracking_event_id: Optional[str] = None
    exception_id: Optional[str] = None
    broadcast_channels: List[str] = Field(default_factory=list)
    message: str
    timestamp: datetime


class WebhookLogItem(BaseModel):
    """Summary of a recently processed webhook."""

    id: str
    source: str
    event_type: str
    status: str
    shipment_reference: Optional[str] = None
    action_taken: str
    received_at: datetime
