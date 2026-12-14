"""Shipment Domain Service.

Orchestrates business logic for Shipment Management:
- Status lifecycle state machine validation
- External Mendix ingestion pipeline execution
- Shipment querying and filtering
"""

import math
import uuid
from datetime import datetime, timezone, timedelta
from typing import Dict, List, Optional, Set, Tuple

from app.core.exceptions import EntityNotFoundException, ValidationException
from app.core.logging import get_logger
from app.integrations.base.canonical import (
    CanonicalAddress,
    CanonicalLineItem,
    CanonicalParty,
    CanonicalShipment,
    CanonicalShipmentStatus,
    CanonicalTransportMode,
)
from app.integrations.mendix.client import MendixClient
from app.modules.shipments.models import Shipment
from app.modules.shipments.repository import ShipmentRepository
from app.modules.shipments.schemas import ManualShipmentCreateRequest, ManualShipmentUpdateRequest

logger = get_logger("control_tower.shipments.service")

# State transition matrix defining permitted status transitions
ALLOWED_TRANSITIONS: Dict[str, Set[str]] = {
    "CREATED": {"ASSIGNED", "BOOKED", "CANCELLED", "DELAYED", "EXCEPTION"},
    "ASSIGNED": {"PICKED_UP", "IN_TRANSIT", "DELAYED", "EXCEPTION", "CANCELLED"},
    "BOOKED": {"PICKED_UP", "DELAYED", "EXCEPTION", "CANCELLED"},
    "PICKED_UP": {"IN_TRANSIT", "DELAYED", "EXCEPTION", "CANCELLED"},
    "IN_TRANSIT": {"OUT_FOR_DELIVERY", "DELIVERED", "DELAYED", "EXCEPTION"},
    "OUT_FOR_DELIVERY": {"DELIVERED", "DELAYED", "EXCEPTION"},
    "DELAYED": {"IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "EXCEPTION", "CANCELLED"},
    "EXCEPTION": {"IN_TRANSIT", "OUT_FOR_DELIVERY", "DELIVERED", "DELAYED", "CANCELLED"},
    "DELIVERED": set(),  # Terminal state
    "CANCELLED": set(),  # Terminal state
}


class ShipmentService:
    """Core domain service for Shipment Management."""

    def __init__(
        self,
        repository: ShipmentRepository,
        mendix_client: Optional[MendixClient] = None,
    ):
        self.repo = repository
        self.mendix = mendix_client or MendixClient()

    async def get_shipment_by_id(self, shipment_id: uuid.UUID) -> Shipment:
        """Retrieves single shipment by UUID or raises EntityNotFoundException."""
        shipment = await self.repo.get_by_id(shipment_id)
        if not shipment:
            raise EntityNotFoundException("Shipment", str(shipment_id))
        return shipment

    async def get_shipment_by_reference(self, external_reference: str) -> Shipment:
        """Retrieves single shipment by external reference or raises EntityNotFoundException."""
        shipment = await self.repo.get_by_external_reference(external_reference)
        if not shipment:
            raise EntityNotFoundException("Shipment", external_reference)
        return shipment

    async def list_shipments(
        self,
        page: int = 1,
        page_size: int = 20,
        status: Optional[str] = None,
        carrier_code: Optional[str] = None,
        transport_mode: Optional[str] = None,
        origin_city: Optional[str] = None,
        destination_city: Optional[str] = None,
        search: Optional[str] = None,
        start_date: Optional[datetime] = None,
        end_date: Optional[datetime] = None,
        customer_email: Optional[str] = None,
        carrier_tokens: Optional[Set[str]] = None,
    ) -> Tuple[List[Shipment], int, int]:
        """Lists shipments with pagination and filters. Returns (items, total, total_pages)."""
        items, total = await self.repo.list_shipments(
            page=page,
            page_size=page_size,
            status=status,
            carrier_code=carrier_code,
            transport_mode=transport_mode,
            origin_city=origin_city,
            destination_city=destination_city,
            search=search,
            start_date=start_date,
            end_date=end_date,
            customer_email=customer_email,
            carrier_tokens=carrier_tokens,
        )
        total_pages = math.ceil(total / page_size) if total > 0 else 1
        return items, total, total_pages

    async def ingest_from_mendix(self, external_reference: str) -> Shipment:
        """Ingests or updates a single shipment from Mendix into the local database."""
        logger.info(f"Ingesting shipment '{external_reference}' from Mendix")
        canonical = await self.mendix.fetch_shipment(external_reference)
        shipment = await self.repo.upsert_canonical_shipment(canonical)
        logger.info(f"Successfully ingested and persisted shipment {shipment.id} ({shipment.external_reference})")
        return shipment

    async def sync_batch_from_mendix(
        self,
        since: datetime,
        limit: int = 50,
    ) -> List[Shipment]:
        """Polls batch of modified shipments from Mendix and upserts each into local database."""
        logger.info(f"Triggering batch sync from Mendix since {since.isoformat()} (limit={limit})")
        canonical_list = await self.mendix.fetch_updated_shipments(since=since, limit=limit)

        persisted: List[Shipment] = []
        for canonical in canonical_list:
            try:
                shipment = await self.repo.upsert_canonical_shipment(canonical)
                persisted.append(shipment)
            except Exception as exc:
                logger.error(
                    f"Failed to upsert canonical shipment {canonical.external_reference}: {exc}"
                )
                continue

        logger.info(f"Batch sync complete: {len(persisted)} shipments upserted")
        return persisted

    def validate_status_transition(self, current_status: str, target_status: str) -> None:
        """Validates that status transition follows operational state machine rules."""
        cur = current_status.upper()
        tgt = target_status.upper()

        if cur == tgt:
            return

        if cur in ("DELIVERED", "CANCELLED"):
            raise ValidationException(
                f"Cannot transition shipment from terminal state '{cur}' to '{tgt}'"
            )

        allowed = ALLOWED_TRANSITIONS.get(cur, set())
        if tgt not in allowed:
            raise ValidationException(
                f"Invalid status transition from '{cur}' to '{tgt}'. "
                f"Permitted transitions from '{cur}': {sorted(list(allowed))}"
            )

    async def update_status(
        self,
        shipment_id: uuid.UUID,
        target_status: str,
        notes: Optional[str] = None,
        actual_delivery: Optional[datetime] = None,
    ) -> Shipment:
        """Transitions shipment status with state machine enforcement."""
        shipment = await self.get_shipment_by_id(shipment_id)
        target_status = target_status.upper()

        self.validate_status_transition(shipment.status, target_status)

        delivery_dt = actual_delivery
        if target_status == "DELIVERED" and not delivery_dt:
            delivery_dt = datetime.now(timezone.utc)

        updated = await self.repo.update_status(
            shipment=shipment,
            new_status=target_status,
            actual_delivery=delivery_dt,
        )

        logger.info(
            f"Shipment {shipment_id} transitioned from {shipment.status} to {target_status}"
        )
        return updated

    async def start_shipment(
        self,
        shipment_id: uuid.UUID,
        actor_id: Optional[uuid.UUID] = None,
        actor_name: Optional[str] = None,
        actor_role: Optional[str] = None,
    ) -> Shipment:
        """Start a pre-transit shipment (CREATED/BOOKED/ASSIGNED/PICKED_UP -> IN_TRANSIT) idempotently."""
        shipment = await self.get_shipment_by_id(shipment_id)
        cur = (shipment.status or "").upper()
        if cur == "IN_TRANSIT":
            raise ValidationException("Shipment is already In-Transit; duplicate start prevented.")
        if cur not in ("ASSIGNED", "PICKED_UP"):
            raise ValidationException(
                f"Cannot start shipment from status '{cur}'. Assign a vehicle and driver first."
            )

        now = datetime.now(timezone.utc)
        meta = dict(shipment.raw_metadata or {})
        if meta.get("started_at"):
            raise ValidationException("Shipment start event already recorded.")
        meta["started_at"] = now.isoformat()
        meta["started_by_user_id"] = str(actor_id) if actor_id else None
        meta["started_by_name"] = actor_name
        meta["started_by_role"] = actor_role
        shipment.raw_metadata = meta

        updated = await self.repo.update_status(shipment=shipment, new_status="IN_TRANSIT")

        try:
            from app.modules.tracking.models import TrackingEvent
            evt = TrackingEvent(
                shipment_id=shipment.id,
                event_code="SHIPMENT_STARTED",
                event_name=f"Shipment started by {actor_name or 'Carrier'}",
                event_timestamp=now,
                source="CARRIER_PORTAL",
                location_name=shipment.origin_city or "Origin Hub",
                notes=f"Initiated by {actor_name or 'Carrier'} ({actor_role or 'Carrier'})",
                raw_payload={"started_by": actor_name, "role": actor_role},
            )
            self.repo.session.add(evt)
            await self.repo.session.flush()
        except Exception:
            pass

        try:
            from app.modules.audit.service import AuditService
            await AuditService(self.repo.session).record_event(
                action="SHIPMENT_STARTED",
                resource_type="SHIPMENT",
                resource_id=str(shipment.id),
                actor_id=actor_id,
                state_before={"status": cur},
                state_after={"status": "IN_TRANSIT", "started_at": now.isoformat(), "actor_name": actor_name},
            )
        except Exception:
            pass

        return updated

    async def create_manual_shipment(self, payload: ManualShipmentCreateRequest) -> Shipment:
        """Creates a shipment record manually when TMS is offline (fallback mechanism)."""
        ref_id = f"MAN-{uuid.uuid4().hex[:8].upper()}"
        tracking = payload.tracking_number or f"TRK-{uuid.uuid4().hex[:8].upper()}"
        est_deliv = payload.estimated_delivery or (datetime.now(timezone.utc) + timedelta(days=2))

        # Mode parsing
        mode_val = CanonicalTransportMode.ROAD
        try:
            mode_val = CanonicalTransportMode(payload.transport_mode.upper())
        except Exception:
            mode_val = CanonicalTransportMode.ROAD

        canonical = CanonicalShipment(
            external_reference=ref_id,
            order_number=payload.order_number,
            tracking_number=tracking,
            source_system="MANUAL_FALLBACK",
            status=CanonicalShipmentStatus.CREATED,
            transport_mode=mode_val,
            shipper=CanonicalParty(
                name=payload.shipper_name,
                contact_email=(payload.customer_email.strip().lower() if payload.customer_email else None),
                address=CanonicalAddress(city=payload.origin_city, country_code="US"),
            ),
            consignee=CanonicalParty(
                name=payload.consignee_name,
                address=CanonicalAddress(city=payload.destination_city, country_code="US"),
            ),
            origin=CanonicalAddress(city=payload.origin_city, country_code="US"),
            destination=CanonicalAddress(city=payload.destination_city, country_code="US"),
            carrier_code=payload.carrier_code,
            carrier_name=payload.carrier_name,
            total_packages=payload.total_packages,
            total_weight_kg=payload.total_weight_kg,
            pickup_time_planned=payload.pickup_time_planned,
            estimated_delivery=est_deliv,
            line_items=[
                CanonicalLineItem(
                    sku=f"SKU-{uuid.uuid4().hex[:6].upper()}",
                    description=payload.cargo_description,
                    quantity=payload.total_packages,
                    weight_kg=payload.total_weight_kg,
                )
            ],
            raw_metadata={"manual_fallback": True, "created_offline": True},
        )

        shipment = await self.repo.upsert_canonical_shipment(canonical)
        logger.info(f"Manual shipment created successfully: {shipment.id} (Ref: {ref_id})")
        return shipment

    async def update_manual_shipment(
        self,
        shipment_id: uuid.UUID,
        payload: ManualShipmentUpdateRequest,
    ) -> Shipment:
        """Updates editable fields of an existing shipment."""
        shipment = await self.get_shipment_by_id(shipment_id)
        if payload.customer_name is not None:
            shipment.customer_name = payload.customer_name.strip()
        if payload.customer_email is not None:
            shipment.customer_email = payload.customer_email.strip().lower()
        if payload.origin_city is not None:
            shipment.origin_city = payload.origin_city.strip()
        if payload.destination_city is not None:
            shipment.destination_city = payload.destination_city.strip()
        if payload.transport_mode is not None:
            shipment.transport_mode = payload.transport_mode.strip().upper()
        if payload.pickup_time_planned is not None:
            shipment.pickup_time_planned = payload.pickup_time_planned
        if payload.estimated_delivery is not None:
            shipment.estimated_delivery = payload.estimated_delivery
        if payload.cargo_description is not None:
            desc = payload.cargo_description.strip()
            if shipment.cargo_items:
                shipment.cargo_items[0].description = desc
            meta = dict(shipment.raw_metadata or {})
            meta["cargo_description"] = desc
            shipment.raw_metadata = meta

        await self.repo.session.commit()
        return await self.get_shipment_by_id(shipment_id)

    async def assign_resources(
        self,
        shipment_id: uuid.UUID,
        vehicle_id: uuid.UUID,
        driver_id: uuid.UUID,
        current_user: Optional[object] = None,
    ) -> Shipment:
        """Atomically assigns an Available Vehicle and Driver to a shipment and moves status CREATED -> ASSIGNED."""
        from sqlalchemy import select
        from app.core.object_auth import assert_resource_access
        from app.modules.resources.models import FleetResource

        shipment = await self.get_shipment_by_id(shipment_id)
        if (shipment.status or "").upper() in {"DELIVERED", "CANCELLED"}:
            raise BusinessRuleViolationException(
                f"Cannot assign resources to shipment in terminal status '{shipment.status}'."
            )
        session = self.repo.session

        vehicle = (await session.execute(select(FleetResource).where(FleetResource.id == vehicle_id))).scalar_one_or_none()
        driver = (await session.execute(select(FleetResource).where(FleetResource.id == driver_id))).scalar_one_or_none()

        if not vehicle or vehicle.type != "Vehicle":
            raise EntityNotFoundException("Vehicle", str(vehicle_id))
        if not driver or driver.type != "Driver":
            raise EntityNotFoundException("Driver", str(driver_id))

        if current_user is not None:
            await assert_resource_access(session, current_user, vehicle)
            await assert_resource_access(session, current_user, driver)

        if (vehicle.status or "").lower() != "available":
            raise BusinessRuleViolationException(
                f"Vehicle '{vehicle.resource_code}' is not available (current status: {vehicle.status})."
            )
        if (driver.status or "").lower() != "available":
            raise BusinessRuleViolationException(
                f"Driver '{driver.resource_code}' is not available (current status: {driver.status})."
            )

        ref_label = shipment.tracking_number or shipment.external_reference
        vehicle.status = "Assigned"
        vehicle.assigned_driver = ref_label
        driver.status = "Assigned"
        driver.assigned_driver = ref_label

        meta = dict(shipment.raw_metadata or {})
        meta["assigned_vehicle_id"] = str(vehicle.id)
        meta["assigned_vehicle_label"] = f"{vehicle.model} ({vehicle.resource_code})"
        meta["assigned_driver_id"] = str(driver.id)
        meta["assigned_driver_label"] = f"{driver.model} ({driver.resource_code})"
        shipment.raw_metadata = meta

        if (shipment.status or "").upper() in {"CREATED", "BOOKED"}:
            shipment.status = "ASSIGNED"

        await session.commit()
        return await self.get_shipment_by_id(shipment_id)
