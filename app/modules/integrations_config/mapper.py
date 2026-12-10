"""Dynamic No-Code Payload Mapper & JSON Key Discovery Utility."""

from typing import Any, Dict, List, Optional

from app.integrations.mendix.transformer import STATUS_MAP, TRANSPORT_MAP
from app.modules.integrations_config.schemas import FieldMappingPayload


def extract_dot_path(payload: Any, path: Optional[str]) -> Any:
    """Safely extract a value from nested dicts/lists using dot notation (e.g. 'carrier.code')."""
    if not path or payload is None:
        return None
    current = payload
    for part in str(path).split("."):
        if isinstance(current, dict) and part in current:
            current = current[part]
        elif isinstance(current, list) and part.isdigit():
            idx = int(part)
            if 0 <= idx < len(current):
                current = current[idx]
            else:
                return None
        else:
            return None
    return current


def discover_json_keys(payload: Any, prefix: str = "") -> List[str]:
    """Flatten nested JSON keys into dot-notation paths for UI mapping dropdowns."""
    keys: List[str] = []
    if isinstance(payload, dict):
        for k, v in payload.items():
            full_key = f"{prefix}.{k}" if prefix else str(k)
            if isinstance(v, dict):
                keys.extend(discover_json_keys(v, full_key))
            elif isinstance(v, list) and v and isinstance(v[0], dict):
                keys.append(full_key)
                keys.extend(discover_json_keys(v[0], f"{full_key}.0"))
            else:
                keys.append(full_key)
    return keys


def _apply_unit_conversion(value: Any, conversion: Optional[str]) -> Any:
    """Apply optional unit conversion (e.g. F_TO_C, MPH_TO_KMH) to numeric values."""
    if value is None or not conversion:
        return value
    try:
        num = float(value)
    except (TypeError, ValueError):
        return value
    if conversion == "F_TO_C":
        return round((num - 32.0) * 5.0 / 9.0, 2)
    if conversion == "MPH_TO_KMH":
        return round(num * 1.60934, 2)
    return value


class DynamicPayloadMapper:
    """Transforms any external JSON payload into Control Tower canonical dicts."""

    @classmethod
    def map_to_shipment(
        cls,
        raw_payload: Dict[str, Any],
        mapping: Optional[FieldMappingPayload] = None,
    ) -> Dict[str, Any]:
        """Map an arbitrary external shipment JSON payload into normalized fields."""
        field_map = mapping.field_map if mapping else {}
        status_map = mapping.status_map if mapping else {}
        transport_map = mapping.transport_map if mapping else {}

        def get_field(canonical_key: str, *fallbacks: str) -> Any:
            mapped_path = field_map.get(canonical_key)
            if mapped_path:
                val = extract_dot_path(raw_payload, mapped_path)
                if val is not None:
                    return val
            for fb in fallbacks:
                val = extract_dot_path(raw_payload, fb)
                if val is not None:
                    return val
            return None

        raw_status = str(get_field("status", "statusCode", "status") or "IN_TRANSIT").upper()
        if raw_status in status_map:
            norm_status = str(status_map[raw_status]).upper()
        elif raw_status in STATUS_MAP:
            norm_status = STATUS_MAP[raw_status].value
        else:
            norm_status = raw_status

        raw_mode = str(get_field("transport_mode", "transportType", "transport_mode", "mode") or "ROAD").upper()
        if raw_mode in transport_map:
            norm_mode = str(transport_map[raw_mode]).upper()
        elif raw_mode in TRANSPORT_MAP:
            norm_mode = TRANSPORT_MAP[raw_mode].value
        else:
            norm_mode = raw_mode

        return {
            "external_reference": get_field("external_reference", "mendixId", "external_reference", "id"),
            "order_number": get_field("order_number", "orderNumber", "order_number"),
            "tracking_number": get_field("tracking_number", "trackingNumber", "tracking_number", "tracking_ref"),
            "status": norm_status,
            "transport_mode": norm_mode,
            "carrier_code": get_field("carrier_code", "carrier.code", "carrier_code"),
            "carrier_name": get_field("carrier_name", "carrier.name", "carrier_name"),
            "origin_city": get_field("origin_city", "shipper.address.city", "originLocation.city", "origin_city"),
            "origin_country": get_field("origin_country", "shipper.address.countryCode", "origin_country") or "US",
            "destination_city": get_field("destination_city", "consignee.address.city", "destinationLocation.city", "destination_city"),
            "destination_country": get_field("destination_country", "consignee.address.countryCode", "destination_country") or "US",
            "estimated_delivery": get_field("estimated_delivery", "expectedDelivery", "estimated_delivery", "eta"),
            "total_weight_kg": get_field("total_weight_kg", "total_weight_kg", "weight_kg"),
            "total_packages": get_field("total_packages", "total_packages", "packages"),
            "raw_payload": raw_payload,
        }

    @classmethod
    def map_to_telemetry(
        cls,
        raw_payload: Dict[str, Any],
        mapping: Optional[FieldMappingPayload] = None,
    ) -> Dict[str, Any]:
        """Map an arbitrary IoT/GPS telemetry JSON payload into normalized telemetry fields."""
        field_map = mapping.field_map if mapping else {}
        unit_conv = mapping.unit_conversions if mapping else {}

        def get_field(canonical_key: str, *fallbacks: str) -> Any:
            mapped_path = field_map.get(canonical_key)
            if mapped_path:
                val = extract_dot_path(raw_payload, mapped_path)
                if val is not None:
                    return val
            for fb in fallbacks:
                val = extract_dot_path(raw_payload, fb)
                if val is not None:
                    return val
            return None

        temp_raw = get_field("temperature", "temperature", "temp_c", "temp", "sensor.temp")
        speed_raw = get_field("speed_kmh", "speed_kmh", "speed", "telemetry.speed")

        return {
            "tracking_number": get_field("tracking_number", "tracking_number", "tracking_ref", "shipment_ref", "device_id", "vehicle_id"),
            "latitude": get_field("latitude", "latitude", "lat", "gps.lat", "location.lat"),
            "longitude": get_field("longitude", "longitude", "lng", "lon", "gps.lng", "location.lng"),
            "temperature": _apply_unit_conversion(temp_raw, unit_conv.get("temperature")),
            "speed_kmh": _apply_unit_conversion(speed_raw, unit_conv.get("speed")),
            "location_name": get_field("location_name", "location_name", "city", "location.name"),
            "event_code": get_field("event_code", "event_code", "event", "status"),
            "event_name": get_field("event_name", "event_name"),
            "notes": get_field("notes", "notes", "message"),
        }
