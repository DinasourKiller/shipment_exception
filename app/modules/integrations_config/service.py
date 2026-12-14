"""Service Layer for Dynamic Integration Connectors, Credentials, Outbound Dispatch, and Rules."""

import time
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

import httpx
from cryptography.fernet import InvalidToken
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.encrypted_store import derive_fernet
from app.core.exceptions import EntityNotFoundException, ValidationException
from app.core.logging import get_logger
from app.modules.integrations_config.models import (
    ConnectorFieldMapping,
    IntegrationConnector,
    OperationalRuleConfig,
)
from app.modules.integrations_config.schemas import (
    ConnectorCreateRequest,
    ConnectorResponse,
    ConnectorUpdateRequest,
    FieldMappingPayload,
    FieldMappingResponse,
)

logger = get_logger("control_tower.integrations_config.service")

_FERNET_NAMESPACE = "integrations_connectors"

DEFAULT_OPERATIONAL_RULES: List[Dict[str, Any]] = [
    {
        "rule_key": "telemetry.thermal_max_c",
        "category": "TELEMETRY",
        "label": "Cold-Chain Max Temperature Threshold",
        "description": "Triggers an automated CRITICAL thermal excursion exception if sensor temperature exceeds this limit.",
        "value_type": "NUMBER",
        "value_json": -18.0,
        "unit": "°C",
    },
    {
        "rule_key": "telemetry.thermal_min_c",
        "category": "TELEMETRY",
        "label": "Cold-Chain Min Temperature Threshold",
        "description": "Minimum acceptable cryogenic container temperature before alerting.",
        "value_type": "NUMBER",
        "value_json": -30.0,
        "unit": "°C",
    },
    {
        "rule_key": "anomaly.delay_threshold_minutes",
        "category": "ANOMALY",
        "label": "Milestone Delay Warning Threshold",
        "description": "Minimum minutes past planned milestone time before auto-creating a DELAY exception.",
        "value_type": "NUMBER",
        "value_json": 60,
        "unit": "minutes",
    },
    {
        "rule_key": "anomaly.high_delay_minutes",
        "category": "ANOMALY",
        "label": "High-Severity Delay Escalation Threshold",
        "description": "Delay duration (minutes) at which automated DELAY exceptions are classified as HIGH severity.",
        "value_type": "NUMBER",
        "value_json": 180,
        "unit": "minutes",
    },
    {
        "rule_key": "anomaly.silence_hours",
        "category": "ANOMALY",
        "label": "Telemetry Silence / GPS Blackout Timeout",
        "description": "Hours without a GPS or checkpoint update before triggering a COMMUNICATION_LOSS exception.",
        "value_type": "NUMBER",
        "value_json": 4.0,
        "unit": "hours",
    },
    {
        "rule_key": "sla.critical_hours",
        "category": "SLA",
        "label": "CRITICAL Exception SLA Resolution Window",
        "description": "Default resolution deadline window for CRITICAL severity exceptions.",
        "value_type": "NUMBER",
        "value_json": 2,
        "unit": "hours",
    },
    {
        "rule_key": "sla.high_hours",
        "category": "SLA",
        "label": "HIGH Exception SLA Resolution Window",
        "description": "Default resolution deadline window for HIGH severity exceptions.",
        "value_type": "NUMBER",
        "value_json": 4,
        "unit": "hours",
    },
    {
        "rule_key": "sla.medium_hours",
        "category": "SLA",
        "label": "MEDIUM Exception SLA Resolution Window",
        "description": "Default resolution deadline window for MEDIUM severity exceptions.",
        "value_type": "NUMBER",
        "value_json": 12,
        "unit": "hours",
    },
    {
        "rule_key": "sla.low_hours",
        "category": "SLA",
        "label": "LOW Exception SLA Resolution Window",
        "description": "Default resolution deadline window for LOW severity exceptions.",
        "value_type": "NUMBER",
        "value_json": 24,
        "unit": "hours",
    },
]

PROVIDER_PRESETS: List[Dict[str, Any]] = [
    {
        "preset": "MENDIX",
        "name": "Mendix Logistics ERP",
        "connector_type": "ERP_TMS",
        "auth_type": "API_KEY",
        "auth_header_name": "X-API-Key",
        "sync_mode": "BIDIRECTIONAL",
        "pull_endpoint": "/shipments/{ref}",
        "batch_endpoint": "/shipments",
        "health_endpoint": "/health",
        "sample_shipment": {
            "mendixId": "MDX-SHP-1001",
            "orderNumber": "ORD-2026-1001",
            "trackingNumber": "TRK-2026-1001",
            "statusCode": "IN_TRANSIT",
            "transportType": "ROAD",
            "carrier": {"code": "BD-001", "name": "Blue Dart"},
            "shipper": {"address": {"city": "Mumbai", "countryCode": "IN"}},
            "consignee": {"address": {"city": "Bengaluru", "countryCode": "IN"}},
            "expectedDelivery": "2026-12-15T18:00:00Z",
        },
        "default_field_map": {
            "external_reference": "mendixId",
            "order_number": "orderNumber",
            "tracking_number": "trackingNumber",
            "status": "statusCode",
            "transport_mode": "transportType",
            "carrier_code": "carrier.code",
            "carrier_name": "carrier.name",
            "origin_city": "shipper.address.city",
            "destination_city": "consignee.address.city",
            "estimated_delivery": "expectedDelivery",
        },
    },
    {
        "preset": "IOT_HTTP",
        "name": "IoT GPS & Thermal Telemetry Gateway",
        "connector_type": "IOT_TELEMETRY",
        "auth_type": "BEARER_TOKEN",
        "auth_header_name": "Authorization",
        "sync_mode": "PUSH",
        "pull_endpoint": None,
        "batch_endpoint": None,
        "health_endpoint": "/health",
        "sample_telemetry": {
            "device_id": "TRK-2026-1001",
            "gps": {"lat": 19.1136, "lng": 72.8697},
            "sensor": {"temp": -20.5},
            "speed": 62,
            "location": {"name": "Mumbai-Pune Expressway"},
            "event_code": "GPS_PING",
        },
        "default_field_map": {
            "tracking_number": "device_id",
            "latitude": "gps.lat",
            "longitude": "gps.lng",
            "temperature": "sensor.temp",
            "speed_kmh": "speed",
            "location_name": "location.name",
            "event_code": "event_code",
        },
    },
    {
        "preset": "SAP",
        "name": "SAP TM / S4HANA Logistics",
        "connector_type": "ERP_TMS",
        "auth_type": "BEARER_TOKEN",
        "auth_header_name": "Authorization",
        "sync_mode": "BIDIRECTIONAL",
        "pull_endpoint": "/sap/opu/odata/sap/API_SHIPMENT/{ref}",
        "batch_endpoint": "/sap/opu/odata/sap/API_SHIPMENT",
        "health_endpoint": "/sap/public/ping",
        "sample_shipment": {
            "TransportationOrder": "SAP-TO-9001",
            "PurchaseOrder": "PO-450012",
            "Waybill": "TRK-SAP-9001",
            "LifeCycleStatus": "IN_TRANSIT",
            "MeansOfTransport": "TRUCK",
            "CarrierID": "CAR-01",
            "SourceCity": "Frankfurt",
            "DestinationCity": "Munich",
            "PlannedArrival": "2026-12-16T12:00:00Z",
        },
        "default_field_map": {
            "external_reference": "TransportationOrder",
            "order_number": "PurchaseOrder",
            "tracking_number": "Waybill",
            "status": "LifeCycleStatus",
            "transport_mode": "MeansOfTransport",
            "carrier_code": "CarrierID",
            "origin_city": "SourceCity",
            "destination_city": "DestinationCity",
            "estimated_delivery": "PlannedArrival",
        },
    },
    {
        "preset": "GENERIC_REST",
        "name": "Generic REST / Custom Webhook",
        "connector_type": "CUSTOM_WEBHOOK",
        "auth_type": "API_KEY",
        "auth_header_name": "X-API-Key",
        "sync_mode": "PUSH",
        "pull_endpoint": "/shipments/{ref}",
        "batch_endpoint": "/shipments",
        "health_endpoint": "/health",
        "sample_shipment": {
            "id": "EXT-001",
            "order_no": "ORD-001",
            "tracking_no": "TRK-001",
            "state": "IN_TRANSIT",
            "mode": "ROAD",
            "origin": "Dallas",
            "destination": "Denver",
        },
        "default_field_map": {
            "external_reference": "id",
            "order_number": "order_no",
            "tracking_number": "tracking_no",
            "status": "state",
            "transport_mode": "mode",
            "origin_city": "origin",
            "destination_city": "destination",
        },
    },
]


def encrypt_secret(plaintext: Optional[str]) -> Optional[str]:
    if not plaintext:
        return None
    return derive_fernet(_FERNET_NAMESPACE).encrypt(plaintext.encode("utf-8")).decode("utf-8")


def decrypt_secret(ciphertext: Optional[str]) -> Optional[str]:
    if not ciphertext:
        return None
    try:
        return derive_fernet(_FERNET_NAMESPACE).decrypt(ciphertext.encode("utf-8")).decode("utf-8")
    except InvalidToken:
        return None


def mask_secret(ciphertext: Optional[str]) -> Optional[str]:
    plain = decrypt_secret(ciphertext)
    if not plain:
        return None
    if len(plain) <= 4:
        return "••••"
    return "•" * (len(plain) - 4) + plain[-4:]


def _to_connector_response(conn: IntegrationConnector) -> ConnectorResponse:
    return ConnectorResponse(
        id=conn.id,
        slug=conn.slug,
        name=conn.name,
        description=conn.description,
        connector_type=conn.connector_type,
        provider_preset=conn.provider_preset,
        base_url=conn.base_url,
        auth_type=conn.auth_type,
        auth_header_name=conn.auth_header_name,
        credentials_configured=bool(conn.encrypted_credentials),
        masked_credential=mask_secret(conn.encrypted_credentials),
        sync_mode=conn.sync_mode,
        pull_endpoint=conn.pull_endpoint,
        batch_endpoint=conn.batch_endpoint,
        health_endpoint=conn.health_endpoint,
        poll_interval_seconds=conn.poll_interval_seconds,
        timeout_seconds=conn.timeout_seconds,
        max_retries=conn.max_retries,
        outbound_enabled=conn.outbound_enabled,
        outbound_url=conn.outbound_url,
        outbound_events=conn.outbound_events or [],
        is_active=conn.is_active,
        last_health_status=conn.last_health_status,
        last_health_checked_at=conn.last_health_checked_at,
        last_synced_at=conn.last_synced_at,
        mappings=[
            FieldMappingResponse(
                id=m.id,
                connector_id=m.connector_id,
                entity_type=m.entity_type,
                field_map=m.field_map or {},
                status_map=m.status_map or {},
                transport_map=m.transport_map or {},
                unit_conversions=m.unit_conversions or {},
                sample_payload=m.sample_payload,
                updated_at=m.updated_at,
            )
            for m in (conn.mappings or [])
        ],
    )


class DynamicConfigService:
    """Manages dynamic integration connectors, operational rules, and outbound dispatch."""

    def __init__(self, session: AsyncSession):
        self.session = session

    async def ensure_default_rules(self) -> List[OperationalRuleConfig]:
        existing_rows = (await self.session.execute(select(OperationalRuleConfig))).scalars().all()
        existing_keys = {r.rule_key for r in existing_rows}
        added = False
        for item in DEFAULT_OPERATIONAL_RULES:
            if item["rule_key"] not in existing_keys:
                self.session.add(
                    OperationalRuleConfig(
                        rule_key=item["rule_key"],
                        category=item["category"],
                        label=item["label"],
                        description=item["description"],
                        value_type=item["value_type"],
                        value_json=item["value_json"],
                        default_value_json=item["value_json"],
                        unit=item["unit"],
                    )
                )
                added = True
        if added:
            await self.session.flush()
        return list((await self.session.execute(select(OperationalRuleConfig).order_by(OperationalRuleConfig.category, OperationalRuleConfig.rule_key))).scalars().all())

    async def get_rules_map(self) -> Dict[str, Any]:
        rows = await self.ensure_default_rules()
        return {r.rule_key: r.value_json for r in rows}

    async def update_rules(self, updates: Dict[str, Any]) -> List[OperationalRuleConfig]:
        rows = await self.ensure_default_rules()
        by_key = {r.rule_key: r for r in rows}
        for key, val in updates.items():
            if key in by_key:
                by_key[key].value_json = val
        await self.session.flush()
        return await self.ensure_default_rules()

    async def reset_rules(self) -> List[OperationalRuleConfig]:
        rows = await self.ensure_default_rules()
        for r in rows:
            r.value_json = r.default_value_json
        await self.session.flush()
        return rows

    async def list_connectors(self) -> List[ConnectorResponse]:
        rows = (await self.session.execute(select(IntegrationConnector).order_by(IntegrationConnector.created_at.desc()))).scalars().all()
        return [_to_connector_response(r) for r in rows]

    async def get_connector_by_slug(self, slug: str) -> Optional[IntegrationConnector]:
        stmt = select(IntegrationConnector).where(IntegrationConnector.slug == slug)
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def create_connector(self, req: ConnectorCreateRequest) -> ConnectorResponse:
        if await self.get_connector_by_slug(req.slug):
            raise ValidationException(f"Connector with slug '{req.slug}' already exists.")

        conn = IntegrationConnector(
            slug=req.slug,
            name=req.name,
            description=req.description,
            connector_type=req.connector_type,
            provider_preset=req.provider_preset,
            base_url=req.base_url,
            auth_type=req.auth_type,
            auth_header_name=req.auth_header_name,
            encrypted_credentials=encrypt_secret(req.api_key_or_secret),
            sync_mode=req.sync_mode,
            pull_endpoint=req.pull_endpoint,
            batch_endpoint=req.batch_endpoint,
            health_endpoint=req.health_endpoint,
            poll_interval_seconds=req.poll_interval_seconds,
            timeout_seconds=req.timeout_seconds,
            max_retries=req.max_retries,
            outbound_enabled=req.outbound_enabled,
            outbound_url=req.outbound_url,
            outbound_events=req.outbound_events,
            is_active=req.is_active,
        )
        self.session.add(conn)
        await self.session.flush()

        for mp in req.mappings:
            self.session.add(
                ConnectorFieldMapping(
                    connector_id=conn.id,
                    entity_type=mp.entity_type,
                    field_map=mp.field_map,
                    status_map=mp.status_map,
                    transport_map=mp.transport_map,
                    unit_conversions=mp.unit_conversions,
                    sample_payload=mp.sample_payload,
                )
            )
        await self.session.flush()
        await self.session.refresh(conn)
        return _to_connector_response(conn)

    async def update_connector(self, connector_id: uuid.UUID, req: ConnectorUpdateRequest) -> ConnectorResponse:
        conn = (await self.session.execute(select(IntegrationConnector).where(IntegrationConnector.id == connector_id))).scalar_one_or_none()
        if not conn:
            raise EntityNotFoundException("IntegrationConnector", connector_id)

        data = req.model_dump(exclude_unset=True)
        secret = data.pop("api_key_or_secret", None)
        if secret:
            conn.encrypted_credentials = encrypt_secret(secret)
        for field, val in data.items():
            setattr(conn, field, val)
        await self.session.flush()
        await self.session.refresh(conn)
        return _to_connector_response(conn)

    async def delete_connector(self, connector_id: uuid.UUID) -> None:
        conn = (await self.session.execute(select(IntegrationConnector).where(IntegrationConnector.id == connector_id))).scalar_one_or_none()
        if not conn:
            raise EntityNotFoundException("IntegrationConnector", connector_id)
        await self.session.delete(conn)
        await self.session.flush()

    async def upsert_mapping(self, connector_id: uuid.UUID, mp: FieldMappingPayload) -> ConnectorResponse:
        conn = (await self.session.execute(select(IntegrationConnector).where(IntegrationConnector.id == connector_id))).scalar_one_or_none()
        if not conn:
            raise EntityNotFoundException("IntegrationConnector", connector_id)

        existing = next((m for m in (conn.mappings or []) if m.entity_type == mp.entity_type), None)
        if existing:
            existing.field_map = mp.field_map
            existing.status_map = mp.status_map
            existing.transport_map = mp.transport_map
            existing.unit_conversions = mp.unit_conversions
            existing.sample_payload = mp.sample_payload
        else:
            self.session.add(
                ConnectorFieldMapping(
                    connector_id=conn.id,
                    entity_type=mp.entity_type,
                    field_map=mp.field_map,
                    status_map=mp.status_map,
                    transport_map=mp.transport_map,
                    unit_conversions=mp.unit_conversions,
                    sample_payload=mp.sample_payload,
                )
            )
        await self.session.flush()
        await self.session.refresh(conn)
        return _to_connector_response(conn)

    async def test_connector_health(self, connector_id: uuid.UUID) -> Tuple[bool, float, str]:
        conn = (await self.session.execute(select(IntegrationConnector).where(IntegrationConnector.id == connector_id))).scalar_one_or_none()
        if not conn:
            raise EntityNotFoundException("IntegrationConnector", connector_id)
        if not conn.base_url:
            return False, 0.0, "Base URL is not configured (push-only webhook connector)."

        url = f"{conn.base_url.rstrip('/')}/{(conn.health_endpoint or 'health').lstrip('/')}"
        from app.config import get_settings
        from app.core.ssrf import validate_outbound_url
        validate_outbound_url(url, allow_private_dev=not get_settings().is_production)
        headers = self._build_auth_headers(conn)
        t0 = time.perf_counter()
        try:
            async with httpx.AsyncClient(timeout=float(conn.timeout_seconds), follow_redirects=False) as client:
                resp = await client.get(url, headers=headers)
            latency_ms = round((time.perf_counter() - t0) * 1000, 1)
            ok = 200 <= resp.status_code < 300
            conn.last_health_status = "UP" if ok else f"HTTP_{resp.status_code}"
            conn.last_health_checked_at = datetime.now(timezone.utc)
            await self.session.flush()
            return ok, latency_ms, f"HTTP {resp.status_code} ({latency_ms} ms)"
        except Exception as exc:
            latency_ms = round((time.perf_counter() - t0) * 1000, 1)
            conn.last_health_status = "DOWN"
            conn.last_health_checked_at = datetime.now(timezone.utc)
            await self.session.flush()
            return False, latency_ms, str(exc)

    @staticmethod
    def _build_auth_headers(conn: IntegrationConnector, body_bytes: bytes = b"") -> Dict[str, str]:
        headers = {"Accept": "application/json", "Content-Type": "application/json"}
        secret = decrypt_secret(conn.encrypted_credentials)
        if not secret or conn.auth_type == "NONE":
            return headers
        if conn.auth_type == "BEARER_TOKEN":
            headers["Authorization"] = f"Bearer {secret}" if not secret.startswith("Bearer ") else secret
        elif conn.auth_type == "API_KEY":
            headers[conn.auth_header_name or "X-API-Key"] = secret
        elif conn.auth_type == "BASIC_AUTH":
            import base64
            encoded = base64.b64encode(secret.encode("utf-8")).decode("ascii")
            headers["Authorization"] = f"Basic {encoded}"
        elif conn.auth_type == "HMAC_SHA256":
            import hashlib
            import hmac
            sig = hmac.new(secret.encode("utf-8"), body_bytes, hashlib.sha256).hexdigest()
            headers[conn.auth_header_name or "X-Webhook-Signature"] = f"sha256={sig}"
        return headers

    async def dispatch_outbound_event(self, event_type: str, payload: Dict[str, Any]) -> int:
        """Broadcast operational events to all active connectors subscribed to `event_type`."""
        stmt = select(IntegrationConnector).where(
            IntegrationConnector.is_active.is_(True),
            IntegrationConnector.outbound_enabled.is_(True),
        )
        connectors = (await self.session.execute(stmt)).scalars().all()
        sent = 0
        for conn in connectors:
            if not conn.outbound_url:
                continue
            subscribed = conn.outbound_events or []
            if subscribed and event_type not in subscribed:
                continue
            import json
            from app.config import get_settings
            from app.core.ssrf import validate_outbound_url
            try:
                validate_outbound_url(conn.outbound_url, allow_private_dev=not get_settings().is_production)
                body_obj = {"event_type": event_type, "connector": conn.slug, "data": payload}
                body_bytes = json.dumps(body_obj, default=str).encode("utf-8")
                headers = self._build_auth_headers(conn, body_bytes=body_bytes)
                async with httpx.AsyncClient(timeout=float(conn.timeout_seconds), follow_redirects=False) as client:
                    resp = await client.post(
                        conn.outbound_url,
                        content=body_bytes,
                        headers=headers,
                    )
                    if 200 <= resp.status_code < 300:
                        sent += 1
            except Exception as exc:
                logger.warning("Outbound webhook dispatch failed for connector '%s': %s", conn.slug, exc)
        return sent
