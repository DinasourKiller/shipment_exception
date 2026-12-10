"""Unit tests for Dynamic Payload Mapper, Secret Encryption, and SSRF URL Validation."""

import pytest

from app.modules.integrations_config.mapper import DynamicPayloadMapper, discover_json_keys
from app.modules.integrations_config.schemas import FieldMappingPayload, validate_safe_external_url
from app.modules.integrations_config.service import decrypt_secret, encrypt_secret, mask_secret


def test_discover_nested_json_keys():
    payload = {
        "mendixId": "MDX-1",
        "carrier": {"code": "BD-01", "name": "Blue Dart"},
        "items": [{"sku": "A1"}],
    }
    keys = discover_json_keys(payload)
    assert "mendixId" in keys
    assert "carrier.code" in keys
    assert "items.0.sku" in keys


def test_dynamic_shipment_mapping_custom_erp():
    raw = {
        "erpOrder": "SAP-9001",
        "waybill": "TRK-9001",
        "state": "ON_WAY",
        "vehicleType": "TRUCK",
        "route": {"from": "Frankfurt", "to": "Munich"},
    }
    mapping = FieldMappingPayload(
        entity_type="SHIPMENT",
        field_map={
            "external_reference": "erpOrder",
            "order_number": "erpOrder",
            "tracking_number": "waybill",
            "status": "state",
            "transport_mode": "vehicleType",
            "origin_city": "route.from",
            "destination_city": "route.to",
        },
    )
    mapped = DynamicPayloadMapper.map_to_shipment(raw, mapping)
    assert mapped["external_reference"] == "SAP-9001"
    assert mapped["tracking_number"] == "TRK-9001"
    assert mapped["status"] == "IN_TRANSIT"
    assert mapped["transport_mode"] == "ROAD"
    assert mapped["origin_city"] == "Frankfurt"
    assert mapped["destination_city"] == "Munich"


def test_dynamic_telemetry_mapping_with_unit_conversions():
    raw = {
        "device": "DEV-42",
        "gps": {"lat": 19.076, "lng": 72.8777},
        "temp_f": 14.0,
        "mph": 50.0,
    }
    mapping = FieldMappingPayload(
        entity_type="TELEMETRY",
        field_map={
            "tracking_number": "device",
            "latitude": "gps.lat",
            "longitude": "gps.lng",
            "temperature": "temp_f",
            "speed_kmh": "mph",
        },
        unit_conversions={"temperature": "F_TO_C", "speed": "MPH_TO_KMH"},
    )
    mapped = DynamicPayloadMapper.map_to_telemetry(raw, mapping)
    assert mapped["tracking_number"] == "DEV-42"
    assert mapped["temperature"] == -10.0
    assert mapped["speed_kmh"] == 80.47


def test_secret_encryption_and_masking():
    cipher = encrypt_secret("super-secret-api-key-9876")
    assert cipher is not None and "super-secret" not in cipher
    assert decrypt_secret(cipher) == "super-secret-api-key-9876"
    assert mask_secret(cipher).endswith("9876")


def test_ssrf_blocks_metadata_endpoint():
    with pytest.raises(ValueError, match="metadata"):
        validate_safe_external_url("http://169.254.169.254/latest/meta-data/")
