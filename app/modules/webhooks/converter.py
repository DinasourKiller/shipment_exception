"""Universal Webhook Ingestion & Conversion Pipeline.

Dynamically inspects raw webhook payloads from any external source (Mendix, IoT GPS devices,
telematics gateways, carrier EDI checkpoints, or generic ERP payloads), converts them into
normalized canonical database models, persists them, and triggers real-time broadcast.
"""

import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Optional, Tuple

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.logging import get_logger
from app.integrations.mendix.transformer import MendixDataTransformer
from app.modules.exceptions.models import ExceptionSeverity, ExceptionStatus, ExceptionType, ShipmentException
from app.modules.shipments.models import CargoItem, Shipment, ShipmentMilestone, ShipmentParty
from app.modules.tracking.models import TrackingEvent

logger = get_logger("control_tower.webhooks.converter")


class WebhookConverter:
    """Intelligent payload converter normalizing heterogenous logistics webhooks."""

    @classmethod
    def detect_source(cls, payload: Dict[str, Any], explicit_source: Optional[str] = None) -> str:
        """Determines the data archetype of the incoming webhook."""
        if explicit_source and explicit_source.lower() != "auto":
            return explicit_source.lower()

        # Check for Mendix structure
        if "mendixId" in payload or ("orderNumber" in payload and "cargoItems" in payload):
            return "mendix"

        # Check for IoT / Telematics ping
        if any(k in payload for k in ("temperature", "temp_c", "latitude", "lat", "speed_kmh", "gps")):
            return "iot_telemetry"

        # Check for Carrier milestone scan
        if any(k in payload for k in ("carrier_code", "milestone_code", "event_code", "checkpoint")):
            return "carrier_status"

        # Check for direct Exception report
        if any(k in payload for k in ("exception_type", "breach_type", "severity", "incident_id")):
            return "exception_alert"

        # Default generic shipment/order
        return "generic_shipment"

    @classmethod
    async def convert_and_upsert_shipment(
        cls, session: AsyncSession, payload: Dict[str, Any], source: str
    ) -> Tuple[Shipment, str]:
        """Converts raw shipment payload into normalized Shipment entity and upserts to database."""
        ext_ref = (
            payload.get("mendixId")
            or payload.get("external_reference")
            or payload.get("shipment_id")
            or payload.get("orderNumber")
            or payload.get("order_number")
            or f"EXT-{uuid.uuid4().hex[:8].upper()}"
        )

        order_no = payload.get("orderNumber") or payload.get("order_number") or f"ORD-{ext_ref}"
        tracking_no = (
            payload.get("trackingNumber")
            or payload.get("tracking_number")
            or payload.get("tracking_ref")
            or f"BRG-{uuid.uuid4().hex[:6].upper()}"
        )

        status_val = (
            payload.get("statusCode")
            or payload.get("status")
            or "IN_TRANSIT"
        ).upper()

        carrier_info = payload.get("carrier")
        if isinstance(carrier_info, dict):
            carrier_code = carrier_info.get("code") or "CAR-01"
            carrier_name = carrier_info.get("name") or "Bridges Global Logistics"
        else:
            carrier_code = payload.get("carrier_code") or "CAR-01"
            carrier_name = payload.get("carrier_name") or "Bridges Global Logistics"

        transport_mode = (payload.get("transportType") or payload.get("transport_mode") or "ROAD").upper()

        # Shipper / Origin
        shipper_info = payload.get("shipper") or {}
        orig_city = (
            (shipper_info.get("address", {}).get("city") if isinstance(shipper_info.get("address"), dict) else None)
            or payload.get("origin_city")
            or payload.get("origin")
            or "Dallas, TX"
        )
        orig_country = payload.get("origin_country") or "USA"

        # Consignee / Destination
        consignee_info = payload.get("consignee") or {}
        dest_city = (
            (consignee_info.get("address", {}).get("city") if isinstance(consignee_info.get("address"), dict) else None)
            or payload.get("destination_city")
            or payload.get("destination")
            or "Denver, CO"
        )
        dest_country = payload.get("destination_country") or "USA"

        est_delivery_raw = payload.get("expectedDelivery") or payload.get("estimated_delivery")
        try:
            est_delivery = datetime.fromisoformat(est_delivery_raw.replace("Z", "+00:00")) if est_delivery_raw else datetime.now(timezone.utc)
        except Exception:
            est_delivery = datetime.now(timezone.utc)

        # Check existing shipment
        existing_stmt = select(Shipment).where(
            (Shipment.external_reference == ext_ref) | (Shipment.tracking_number == tracking_no)
        )
        existing = (await session.execute(existing_stmt)).scalar_one_or_none()

        action = "updated" if existing else "created"
        if existing:
            shipment = existing
            shipment.status = status_val
            shipment.carrier_code = carrier_code
            shipment.carrier_name = carrier_name
            shipment.transport_mode = transport_mode
            shipment.origin_city = str(orig_city)
            shipment.destination_city = str(dest_city)
            shipment.estimated_delivery = est_delivery
            shipment.raw_metadata = {**shipment.raw_metadata, "last_webhook_payload": payload}
        else:
            shipment = Shipment(
                external_reference=str(ext_ref),
                order_number=str(order_no),
                tracking_number=str(tracking_no),
                source_system=source.upper(),
                status=status_val,
                transport_mode=transport_mode,
                carrier_code=carrier_code,
                carrier_name=carrier_name,
                origin_city=str(orig_city),
                origin_country=orig_country,
                destination_city=str(dest_city),
                destination_country=dest_country,
                estimated_delivery=est_delivery,
                total_weight_kg=float(payload.get("weightKg") or payload.get("total_weight_kg") or 250.0),
                total_packages=int(payload.get("total_packages") or 1),
                raw_metadata={"initial_webhook_source": source, "payload": payload},
            )
            session.add(shipment)

        await session.flush()
        return shipment, action

    @classmethod
    async def convert_and_record_telemetry(
        cls, session: AsyncSession, payload: Dict[str, Any], source: str
    ) -> Tuple[TrackingEvent, Optional[ShipmentException]]:
        """Converts IoT / sensor breadcrumb, links to shipment, checks for SLA thermal breach, and logs event."""
        # Find matching shipment by tracking number, external ref, or order number
        tracking_ref = (
            payload.get("tracking_number")
            or payload.get("tracking_ref")
            or payload.get("order_number")
            or payload.get("shipment_ref")
            or payload.get("device_id")
        )

        shipment = None
        if tracking_ref:
            stmt = select(Shipment).where(
                (Shipment.tracking_number == str(tracking_ref))
                | (Shipment.order_number == str(tracking_ref))
                | (Shipment.external_reference == str(tracking_ref))
            )
            shipment = (await session.execute(stmt)).scalar_one_or_none()

        if not shipment:
            # Fallback to most recent active shipment in DB
            stmt = select(Shipment).order_by(Shipment.created_at.desc()).limit(1)
            shipment = (await session.execute(stmt)).scalar_one_or_none()

        if not shipment:
            # Create synthetic carrier shipment record if none exists
            shipment = Shipment(
                external_reference=f"AUTO-{uuid.uuid4().hex[:6].upper()}",
                order_number=f"ORD-{tracking_ref or 'LIVE'}",
                tracking_number=str(tracking_ref or f"BRG-{uuid.uuid4().hex[:6].upper()}"),
                source_system="TELEMETRY_WEBHOOK",
                status="IN_TRANSIT",
                transport_mode="ROAD",
                carrier_code="CAR-01",
                carrier_name="Bridges Global Logistics",
                origin_city="Dallas, TX",
                origin_country="USA",
                destination_city="Denver, CO",
                destination_country="USA",
                estimated_delivery=datetime.now(timezone.utc),
                raw_metadata={"auto_created_via_webhook": True},
            )
            session.add(shipment)
            await session.flush()

        lat = payload.get("latitude") or payload.get("lat")
        lng = payload.get("longitude") or payload.get("lng")
        temp = payload.get("temperature") or payload.get("temp_c")
        event_code = payload.get("event_code") or ("TELEMETRY_BREACH" if temp and float(temp) > -15.0 else "GPS_PING")

        event = TrackingEvent(
            shipment_id=shipment.id,
            event_code=str(event_code),
            event_name=payload.get("event_name") or f"Telemetry Breadcrumb: {temp or 'GPS'} Update",
            event_timestamp=datetime.now(timezone.utc),
            source=source.upper(),
            latitude=float(lat) if lat is not None else 32.7767,
            longitude=float(lng) if lng is not None else -96.7970,
            location_name=payload.get("location_name") or payload.get("city") or shipment.origin_city,
            notes=payload.get("notes") or f"Converted from webhook payload. Temp: {temp}°C, Speed: {payload.get('speed_kmh', 65)} km/h",
            raw_payload=payload,
        )
        session.add(event)
        await session.flush()

        # Exception trigger: Dynamic Thermal or Route Violation
        thermal_max_c = -18.0
        try:
            from app.modules.integrations_config.service import DynamicConfigService
            rules = await DynamicConfigService(session).get_rules_map()
            thermal_max_c = float(rules.get("telemetry.thermal_max_c", -18.0))
        except Exception:
            pass

        created_exception = None
        if temp is not None and float(temp) > thermal_max_c:
            exc = ShipmentException(
                shipment_id=shipment.id,
                exception_type=ExceptionType.TEMPERATURE_SPIKE.value if hasattr(ExceptionType, "TEMPERATURE_SPIKE") else "TEMPERATURE_BREACH",
                severity=ExceptionSeverity.CRITICAL.value,
                status=ExceptionStatus.OPEN.value,
                title=f"Critical Thermal Spike Detected ({temp}°C)",
                description=f"Automated webhook sensor conversion alert: Consignment temperature rose to {temp}°C on {shipment.tracking_number}. Immediate triage required.",
                root_cause=payload.get("root_cause") or "Refrigeration Unit Anomaly / Telemetry Breached SLA Threshold",
            )
            session.add(exc)
            await session.flush()
            created_exception = exc

        return event, created_exception
