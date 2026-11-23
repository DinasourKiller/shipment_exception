"""Seed rich operational shipments, tracking events, and exceptions into the database.

Populates multi-modal shipments with live GPS coordinates, telemetry, cargo data,
and linked operational exceptions for realistic dashboard rendering.
"""

import asyncio
import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from app.database.connection import get_db_session
from app.modules.shipments.models import Shipment, CargoItem, ShipmentMilestone
from app.modules.tracking.models import TrackingEvent
from app.modules.exceptions.models import ShipmentException, ExceptionType, ExceptionSeverity, ExceptionStatus


OPERATIONAL_SHIPMENTS = [
    {
        "external_reference": "MDX-SHP-2843",
        "order_number": "ORD-2026-2843",
        "tracking_number": "BRG-2843",
        "status": "DELAYED",
        "transport_mode": "ROAD",
        "carrier_code": "BRG-EXP",
        "carrier_name": "Bridges Global Logistics",
        "origin_city": "Dallas",
        "origin_country": "US",
        "destination_city": "Denver",
        "destination_country": "US",
        "total_weight_kg": 1850.0,
        "total_volume_cbm": 6.4,
        "total_packages": 48,
        "raw_metadata": {
            "temperature_celsius": -14.2,
            "sla_target_temp": -20.0,
            "cargo_type": "BioPharma Cryo Vaccines",
            "lat": 39.7392,
            "lng": -104.9903,
            "driver_name": "Dave Miller",
            "vehicle_plate": "TX-9921-HY",
        },
        "exception": {
            "exception_type": ExceptionType.TEMPERATURE_EXCURSION.value,
            "severity": ExceptionSeverity.CRITICAL.value,
            "status": ExceptionStatus.INVESTIGATING.value,
            "title": "Critical Thermal Breach Detected on BRG-2843",
            "description": "BioPharma Cryo Consignment rose to -14.2°C (mandatory SLA limit -20.0°C). Secondary compressor stall detected.",
            "root_cause": "Secondary refrigeration compressor power circuit trip.",
        },
        "tracking": [
            {"event_code": "PICKUP_SCANNED", "event_name": "Departed Dallas Cold Hub", "lat": 32.7767, "lng": -96.7970, "loc": "Dallas, TX"},
            {"event_code": "GPS_PING", "event_name": "In Transit Interstate 35W", "lat": 35.4676, "lng": -97.5164, "loc": "Oklahoma City, OK"},
            {"event_code": "SENSOR_ALERT", "event_name": "Thermal Excursion Warning (-14.2°C)", "lat": 39.7392, "lng": -104.9903, "loc": "Denver Corridor, CO"},
        ]
    },
    {
        "external_reference": "MDX-SHP-1092",
        "order_number": "ORD-2026-1092",
        "tracking_number": "BRG-1092",
        "status": "IN_TRANSIT",
        "transport_mode": "ROAD",
        "carrier_code": "SWF-LOG",
        "carrier_name": "Swift Logistics Direct",
        "origin_city": "Memphis",
        "origin_country": "US",
        "destination_city": "Chicago",
        "destination_country": "US",
        "total_weight_kg": 5420.0,
        "total_volume_cbm": 18.2,
        "total_packages": 120,
        "raw_metadata": {
            "temperature_celsius": 21.0,
            "cargo_type": "Industrial Electronics",
            "lat": 38.6270,
            "lng": -90.1994,
            "driver_name": "Tom Higgins",
            "vehicle_plate": "IL-4412-TN",
        },
        "exception": {
            "exception_type": ExceptionType.ROUTE_DEVIATION.value,
            "severity": ExceptionSeverity.HIGH.value,
            "status": ExceptionStatus.OPEN.value,
            "title": "Unscheduled Route Deviation on BRG-1092",
            "description": "Vehicle departed primary I-55 corridor near St. Louis by >15 miles. Driver did not log detour.",
            "root_cause": "Roadworks construction bottleneck bypass.",
        },
        "tracking": [
            {"event_code": "PICKUP_SCANNED", "event_name": "Loaded Memphis Rail Terminal", "lat": 35.1495, "lng": -90.0490, "loc": "Memphis, TN"},
            {"event_code": "GPS_PING", "event_name": "Passing St. Louis Northbound", "lat": 38.6270, "lng": -90.1994, "loc": "St. Louis, MO"},
        ]
    },
    {
        "external_reference": "MDX-SHP-4401",
        "order_number": "ORD-2026-4401",
        "tracking_number": "BRG-4401",
        "status": "IN_TRANSIT",
        "transport_mode": "MULTIMODAL",
        "carrier_code": "APX-FRT",
        "carrier_name": "Apex Intermodal Freight",
        "origin_city": "Houston",
        "origin_country": "US",
        "destination_city": "Atlanta",
        "destination_country": "US",
        "total_weight_kg": 12400.0,
        "total_volume_cbm": 45.0,
        "total_packages": 310,
        "raw_metadata": {
            "temperature_celsius": 20.5,
            "cargo_type": "Automotive Assemblies",
            "lat": 30.4583,
            "lng": -91.1403,
            "driver_name": "Marcus Vance",
            "vehicle_plate": "GA-7711-X",
        },
        "exception": {
            "exception_type": ExceptionType.UNAUTHORIZED_DWELL.value,
            "severity": ExceptionSeverity.MEDIUM.value,
            "status": ExceptionStatus.OPEN.value,
            "title": "Excessive Dwell Time at Rail Interchange",
            "description": "Container waiting for flatbed transfer >4 hours past scheduled dispatch time.",
            "root_cause": "Gantry crane maintenance slowdown.",
        },
        "tracking": [
            {"event_code": "PICKUP_SCANNED", "event_name": "Departed Port of Houston", "lat": 29.7604, "lng": -95.3698, "loc": "Houston, TX"},
            {"event_code": "HUB_ARRIVED", "event_name": "Baton Rouge Rail Yard Dwell", "lat": 30.4583, "lng": -91.1403, "loc": "Baton Rouge, LA"},
        ]
    },
    {
        "external_reference": "MDX-SHP-7719",
        "order_number": "ORD-2026-7719",
        "tracking_number": "BRG-7719",
        "status": "DELIVERED",
        "transport_mode": "ROAD",
        "carrier_code": "CNT-EXP",
        "carrier_name": "Continental Express",
        "origin_city": "Little Rock",
        "origin_country": "US",
        "destination_city": "New York",
        "destination_country": "US",
        "total_weight_kg": 3200.0,
        "total_volume_cbm": 11.0,
        "total_packages": 85,
        "raw_metadata": {
            "temperature_celsius": 4.1,
            "cargo_type": "Fresh Produce / Perishables",
            "lat": 40.7128,
            "lng": -74.0060,
            "driver_name": "Rachel Adams",
            "vehicle_plate": "NY-1029-A",
        },
        "exception": None,
        "tracking": [
            {"event_code": "PICKUP_SCANNED", "event_name": "Dispatched Little Rock Cross-Dock", "lat": 34.7465, "lng": -92.2896, "loc": "Little Rock, AR"},
            {"event_code": "OUT_FOR_DELIVERY", "event_name": "New York Metro Out For Delivery", "lat": 40.7128, "lng": -74.0060, "loc": "New York, NY"},
            {"event_code": "DELIVERED", "event_name": "Delivered and Signed (e-POD Captured)", "lat": 40.7128, "lng": -74.0060, "loc": "New York, NY"},
        ]
    },
    {
        "external_reference": "MDX-SHP-9023",
        "order_number": "ORD-2026-9023",
        "tracking_number": "BRG-9023",
        "status": "IN_TRANSIT",
        "transport_mode": "ROAD",
        "carrier_code": "BRG-EXP",
        "carrier_name": "Bridges Global Logistics",
        "origin_city": "Dallas",
        "origin_country": "US",
        "destination_city": "Los Angeles",
        "destination_country": "US",
        "total_weight_kg": 8900.0,
        "total_volume_cbm": 30.5,
        "total_packages": 210,
        "raw_metadata": {
            "temperature_celsius": 19.8,
            "cargo_type": "Retail Consumer Goods",
            "lat": 33.4484,
            "lng": -112.0740,
            "driver_name": "Elena Rostova",
            "vehicle_plate": "CA-8831-Z",
        },
        "exception": None,
        "tracking": [
            {"event_code": "PICKUP_SCANNED", "event_name": "Dallas SuperHub Outbound Scan", "lat": 32.7767, "lng": -96.7970, "loc": "Dallas, TX"},
            {"event_code": "GPS_PING", "event_name": "Phoenix Waypoint Cleared", "lat": 33.4484, "lng": -112.0740, "loc": "Phoenix, AZ"},
        ]
    },
    {
        "external_reference": "MDX-SHP-3110",
        "order_number": "ORD-2026-3110",
        "tracking_number": "BRG-3110",
        "status": "IN_TRANSIT",
        "transport_mode": "AIR",
        "carrier_code": "SKY-FRT",
        "carrier_name": "SkyWay Air Cargo",
        "origin_city": "Seattle",
        "origin_country": "US",
        "destination_city": "Miami",
        "destination_country": "US",
        "total_weight_kg": 640.0,
        "total_volume_cbm": 2.8,
        "total_packages": 15,
        "raw_metadata": {
            "temperature_celsius": 18.0,
            "cargo_type": "High-Value Semiconductor Components",
            "lat": 25.7617,
            "lng": -80.1918,
            "driver_name": "Carlos Gomez",
            "vehicle_plate": "FL-5501-SK",
        },
        "exception": None,
        "tracking": [
            {"event_code": "PICKUP_SCANNED", "event_name": "Air Waybill Scanned at Sea-Tac", "lat": 47.6062, "lng": -122.3321, "loc": "Seattle, WA"},
            {"event_code": "FLIGHT_DEPARTED", "event_name": "Flight Dispatched", "lat": 36.1627, "lng": -86.7816, "loc": "Midway Airspace"},
            {"event_code": "AIRPORT_ARRIVED", "event_name": "Touched Down at Miami International", "lat": 25.7617, "lng": -80.1918, "loc": "Miami, FL"},
        ]
    }
]


async def seed_operational():
    now = datetime.now(timezone.utc)
    print("Starting operational data seeding...")

    async for session in get_db_session():
        for item in OPERATIONAL_SHIPMENTS:
            ext_ref = item["external_reference"]
            # Check if shipment already exists
            query = select(Shipment).where(Shipment.external_reference == ext_ref)
            result = await session.execute(query)
            existing_shipment = result.scalar_one_or_none()

            if existing_shipment:
                print(f"Updating existing shipment: {item['tracking_number']}")
                shipment = existing_shipment
                shipment.status = item["status"]
                shipment.raw_metadata = item["raw_metadata"]
                shipment.tracking_number = item["tracking_number"]
            else:
                print(f"Creating new shipment: {item['tracking_number']}")
                shipment = Shipment(
                    external_reference=ext_ref,
                    order_number=item["order_number"],
                    tracking_number=item["tracking_number"],
                    source_system="MENDIX_ERP",
                    status=item["status"],
                    transport_mode=item["transport_mode"],
                    carrier_code=item["carrier_code"],
                    carrier_name=item["carrier_name"],
                    total_weight_kg=item["total_weight_kg"],
                    total_volume_cbm=item["total_volume_cbm"],
                    total_packages=item["total_packages"],
                    origin_city=item["origin_city"],
                    origin_country=item["origin_country"],
                    destination_city=item["destination_city"],
                    destination_country=item["destination_country"],
                    pickup_time_planned=now - timedelta(days=1),
                    pickup_time_actual=now - timedelta(hours=20),
                    estimated_delivery=now + timedelta(days=2),
                    raw_metadata=item["raw_metadata"],
                )
                session.add(shipment)
                await session.flush()

            # Seed Cargo Items
            cargo_query = select(CargoItem).where(CargoItem.shipment_id == shipment.id)
            cargo_res = await session.execute(cargo_query)
            if not cargo_res.first():
                cargo = CargoItem(
                    shipment_id=shipment.id,
                    description=item["raw_metadata"].get("cargo_type", "Standard Goods"),
                    quantity=item["total_packages"],
                    weight_kg=item["total_weight_kg"],
                    declared_value=45000.0,
                    currency="USD",
                )
                session.add(cargo)

            # Seed Tracking Events
            for idx, trk in enumerate(item.get("tracking", [])):
                event_ts = now - timedelta(hours=max(1, 10 - idx * 3))
                event = TrackingEvent(
                    shipment_id=shipment.id,
                    event_code=trk["event_code"],
                    event_name=trk["event_name"],
                    event_timestamp=event_ts,
                    source="IOT_TELEMETRY",
                    latitude=trk.get("lat"),
                    longitude=trk.get("lng"),
                    location_name=trk.get("loc"),
                    carrier_code=item["carrier_code"],
                    raw_payload={"temp_c": item["raw_metadata"].get("temperature_celsius")},
                )
                session.add(event)

            # Seed Exception if specified
            exc_data = item.get("exception")
            if exc_data:
                # Check if exception already exists
                exc_q = select(ShipmentException).where(
                    ShipmentException.shipment_id == shipment.id,
                    ShipmentException.exception_type == exc_data["exception_type"]
                )
                existing_exc = (await session.execute(exc_q)).scalar_one_or_none()
                if not existing_exc:
                    new_exc = ShipmentException(
                        shipment_id=shipment.id,
                        exception_type=exc_data["exception_type"],
                        severity=exc_data["severity"],
                        status=exc_data["status"],
                        title=exc_data["title"],
                        description=exc_data["description"],
                        root_cause=exc_data.get("root_cause"),
                    )
                    session.add(new_exc)

        await session.commit()
        print("Operational data seeding completed successfully!")


if __name__ == "__main__":
    asyncio.run(seed_operational())
