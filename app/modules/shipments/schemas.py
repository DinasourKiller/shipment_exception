"""Pydantic Request & Response Schemas for Shipment Management."""

import uuid
from datetime import datetime
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, ConfigDict, Field


class ShipmentPartySchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: Optional[uuid.UUID] = None
    party_type: str
    party_reference: Optional[str] = None
    name: str
    street: Optional[str] = None
    city: str
    state_province: Optional[str] = None
    postal_code: Optional[str] = None
    country_code: str
    latitude: Optional[float] = None
    longitude: Optional[float] = None
    contact_name: Optional[str] = None
    contact_email: Optional[str] = None
    contact_phone: Optional[str] = None


class CargoItemSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: Optional[uuid.UUID] = None
    sku: Optional[str] = None
    description: str
    quantity: int = Field(default=1, ge=1, le=100000, description="Positive integer item quantity (1 to 100,000)")
    weight_kg: float = Field(default=0.0, ge=0.0, le=1000000.0)
    volume_cbm: Optional[float] = Field(default=None, ge=0.0, le=100000.0)
    declared_value: Optional[float] = Field(default=None, ge=0.0, le=100000000.0)
    currency: str = "USD"


class ShipmentMilestoneSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: Optional[uuid.UUID] = None
    event_code: str
    title: str
    location_name: Optional[str] = None
    planned_time: Optional[datetime] = None
    actual_time: Optional[datetime] = None
    status: str = "PENDING"
    notes: Optional[str] = None


class ShipmentSummaryResponse(BaseModel):
    """Compact summary response for high-performance paginated listings."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    external_reference: str
    order_number: str
    tracking_number: Optional[str] = None
    source_system: str
    status: str
    transport_mode: str
    carrier_code: str
    carrier_name: str
    customer_name: Optional[str] = None
    customer_email: Optional[str] = None
    origin_city: str
    origin_country: str
    destination_city: str
    destination_country: str
    total_weight_kg: float
    total_packages: int
    pickup_time_planned: Optional[datetime] = None
    estimated_delivery: datetime
    original_estimated_delivery: Optional[datetime] = None
    revised_eta: Optional[datetime] = None
    total_delay_hours: float = 0.0
    actual_delivery: Optional[datetime] = None
    raw_metadata: Dict[str, Any] = Field(default_factory=dict)
    created_at: datetime
    updated_at: datetime


class ShipmentDetailResponse(BaseModel):
    """Full detail shipment response including parties, cargo items, and milestones."""

    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    external_reference: str
    order_number: str
    tracking_number: Optional[str] = None
    source_system: str
    status: str
    transport_mode: str
    carrier_code: str
    carrier_name: str
    customer_name: Optional[str] = None
    customer_email: Optional[str] = None
    total_weight_kg: float
    total_volume_cbm: Optional[float] = None
    total_packages: int
    origin_city: str
    origin_country: str
    destination_city: str
    destination_country: str
    pickup_time_planned: Optional[datetime] = None
    pickup_time_actual: Optional[datetime] = None
    estimated_delivery: datetime
    original_estimated_delivery: Optional[datetime] = None
    revised_eta: Optional[datetime] = None
    total_delay_hours: float = 0.0
    actual_delivery: Optional[datetime] = None
    raw_metadata: Dict[str, Any] = Field(default_factory=dict)
    created_at: datetime
    updated_at: datetime

    parties: List[ShipmentPartySchema] = Field(default_factory=list)
    cargo_items: List[CargoItemSchema] = Field(default_factory=list)
    milestones: List[ShipmentMilestoneSchema] = Field(default_factory=list)


class ShipmentListResponse(BaseModel):
    items: List[ShipmentSummaryResponse]
    total: int
    page: int
    page_size: int
    total_pages: int


class ShipmentStatusUpdateRequest(BaseModel):
    """Request to transition shipment status."""

    status: str = Field(..., description="Target status: IN_TRANSIT, DELIVERED, EXCEPTION, DELAYED, etc.")
    notes: Optional[str] = None
    actual_delivery: Optional[datetime] = None


class ManualShipmentUpdateRequest(BaseModel):
    """Request to edit operational details of an existing shipment."""

    customer_name: Optional[str] = Field(default=None, min_length=2, max_length=200)
    customer_email: Optional[str] = Field(default=None, max_length=255)
    origin_city: Optional[str] = Field(default=None, min_length=2, max_length=100)
    destination_city: Optional[str] = Field(default=None, min_length=2, max_length=100)
    transport_mode: Optional[str] = Field(default=None, max_length=50)
    pickup_time_planned: Optional[datetime] = None
    estimated_delivery: Optional[datetime] = None
    cargo_description: Optional[str] = Field(default=None, max_length=500)


class ShipmentAssignRequest(BaseModel):
    """Request to assign an available Vehicle and Driver to a shipment."""

    vehicle_id: uuid.UUID
    driver_id: uuid.UUID


class ManualShipmentCreateRequest(BaseModel):
    """Payload to create a shipment manually when TMS is offline."""

    order_number: str = Field(..., min_length=2, max_length=100)
    tracking_number: Optional[str] = None
    carrier_code: str = Field(..., min_length=2, max_length=50)
    carrier_name: str = Field(..., min_length=2, max_length=150)
    origin_city: str = Field(..., min_length=2, max_length=100)
    origin_country: str = Field(default="USA", max_length=100)
    destination_city: str = Field(..., min_length=2, max_length=100)
    destination_country: str = Field(default="USA", max_length=100)
    shipper_name: str = Field(default="Enterprise Shipper")
    customer_email: Optional[str] = Field(default=None, max_length=255)
    consignee_name: str = Field(default="Enterprise Consignee")
    total_packages: int = Field(default=1, ge=1, le=10000, description="Positive integer package count (1 to 10,000)")
    total_weight_kg: float = Field(default=100.0, gt=0.0, le=1000000.0, description="Positive weight in kg (up to 1,000,000)")
    cargo_description: str = Field(default="Standard Freight Cargo")
    pickup_time_planned: Optional[datetime] = None
    estimated_delivery: Optional[datetime] = None
    transport_mode: str = Field(default="ROAD")


class ShipmentSyncResponse(BaseModel):
    """Result of an on-demand or batch sync from Mendix."""

    synced_count: int
    message: str
    shipment_ids: List[uuid.UUID] = Field(default_factory=list)
