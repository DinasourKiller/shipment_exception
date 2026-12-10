"""Pydantic Schemas for Dynamic Integration Connectors, Field Mappings, and Operational Rules."""

import ipaddress
import re
import uuid
from datetime import datetime
from typing import Any, Dict, List, Literal, Optional
from urllib.parse import urlparse

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.config import get_settings

_SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{1,78}[a-z0-9]$")


def validate_safe_external_url(url: Optional[str]) -> Optional[str]:
    """Validate URL scheme and guard against SSRF to metadata or forbidden private targets."""
    if url is None or url == "":
        return None
    cleaned = url.strip()
    parsed = urlparse(cleaned)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ValueError("URL must be a valid http:// or https:// address.")

    host = (parsed.hostname or "").lower()
    if host in ("169.254.169.254", "metadata.google.internal"):
        raise ValueError("Cloud metadata endpoints are forbidden.")

    settings = get_settings()
    if settings.is_production:
        if parsed.scheme != "https":
            raise ValueError("Production connectors must use https://.")
        try:
            ip = ipaddress.ip_address(host)
            if ip.is_private or ip.is_loopback or ip.is_link_local:
                raise ValueError("Private or loopback IP addresses are forbidden in production.")
        except ValueError as exc:
            if "forbidden" in str(exc):
                raise
    return cleaned.rstrip("/")


class FieldMappingPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    entity_type: Literal["SHIPMENT", "TELEMETRY", "EXCEPTION_OUTBOUND"] = "SHIPMENT"
    field_map: Dict[str, str] = Field(default_factory=dict)
    status_map: Dict[str, str] = Field(default_factory=dict)
    transport_map: Dict[str, str] = Field(default_factory=dict)
    unit_conversions: Dict[str, str] = Field(default_factory=dict)
    sample_payload: Optional[Dict[str, Any]] = None


class FieldMappingResponse(FieldMappingPayload):
    id: uuid.UUID
    connector_id: uuid.UUID
    updated_at: Optional[datetime] = None


class ConnectorCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    slug: str = Field(..., min_length=3, max_length=80)
    name: str = Field(..., min_length=2, max_length=120)
    description: Optional[str] = Field(default=None, max_length=500)
    connector_type: Literal["ERP_TMS", "IOT_TELEMETRY", "CARRIER_EDI", "CUSTOM_WEBHOOK"] = "ERP_TMS"
    provider_preset: Literal["MENDIX", "SAP", "ORACLE_TMS", "IOT_HTTP", "GENERIC_REST", "CUSTOM"] = "GENERIC_REST"

    base_url: Optional[str] = Field(default=None, max_length=500)
    auth_type: Literal["API_KEY", "BEARER_TOKEN", "BASIC_AUTH", "HMAC_SHA256", "NONE"] = "API_KEY"
    auth_header_name: str = Field(default="X-API-Key", min_length=1, max_length=80)
    api_key_or_secret: Optional[str] = Field(default=None, max_length=1000)

    sync_mode: Literal["PULL", "PUSH", "BIDIRECTIONAL"] = "BIDIRECTIONAL"
    pull_endpoint: Optional[str] = Field(default="/shipments/{ref}", max_length=255)
    batch_endpoint: Optional[str] = Field(default="/shipments", max_length=255)
    health_endpoint: Optional[str] = Field(default="/health", max_length=255)
    poll_interval_seconds: int = Field(default=300, ge=15, le=86400)
    timeout_seconds: int = Field(default=10, ge=1, le=120)
    max_retries: int = Field(default=3, ge=0, le=10)

    outbound_enabled: bool = False
    outbound_url: Optional[str] = Field(default=None, max_length=500)
    outbound_events: List[str] = Field(default_factory=list)
    is_active: bool = True

    mappings: List[FieldMappingPayload] = Field(default_factory=list)

    @field_validator("slug")
    @classmethod
    def check_slug(cls, v: str) -> str:
        cleaned = v.strip().lower()
        if not _SLUG_RE.match(cleaned):
            raise ValueError("Slug must contain only lowercase letters, numbers, '-' or '_' (3-80 chars).")
        return cleaned

    @field_validator("base_url", "outbound_url")
    @classmethod
    def check_urls(cls, v: Optional[str]) -> Optional[str]:
        return validate_safe_external_url(v)


class ConnectorUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Optional[str] = Field(default=None, min_length=2, max_length=120)
    description: Optional[str] = Field(default=None, max_length=500)
    connector_type: Optional[Literal["ERP_TMS", "IOT_TELEMETRY", "CARRIER_EDI", "CUSTOM_WEBHOOK"]] = None
    provider_preset: Optional[Literal["MENDIX", "SAP", "ORACLE_TMS", "IOT_HTTP", "GENERIC_REST", "CUSTOM"]] = None

    base_url: Optional[str] = Field(default=None, max_length=500)
    auth_type: Optional[Literal["API_KEY", "BEARER_TOKEN", "BASIC_AUTH", "HMAC_SHA256", "NONE"]] = None
    auth_header_name: Optional[str] = Field(default=None, min_length=1, max_length=80)
    api_key_or_secret: Optional[str] = Field(default=None, max_length=1000)

    sync_mode: Optional[Literal["PULL", "PUSH", "BIDIRECTIONAL"]] = None
    pull_endpoint: Optional[str] = Field(default=None, max_length=255)
    batch_endpoint: Optional[str] = Field(default=None, max_length=255)
    health_endpoint: Optional[str] = Field(default=None, max_length=255)
    poll_interval_seconds: Optional[int] = Field(default=None, ge=15, le=86400)
    timeout_seconds: Optional[int] = Field(default=None, ge=1, le=120)
    max_retries: Optional[int] = Field(default=None, ge=0, le=10)

    outbound_enabled: Optional[bool] = None
    outbound_url: Optional[str] = Field(default=None, max_length=500)
    outbound_events: Optional[List[str]] = None
    is_active: Optional[bool] = None

    @field_validator("base_url", "outbound_url")
    @classmethod
    def check_urls(cls, v: Optional[str]) -> Optional[str]:
        return validate_safe_external_url(v)


class ConnectorResponse(BaseModel):
    id: uuid.UUID
    slug: str
    name: str
    description: Optional[str] = None
    connector_type: str
    provider_preset: str
    base_url: Optional[str] = None
    auth_type: str
    auth_header_name: str
    credentials_configured: bool
    masked_credential: Optional[str] = None
    sync_mode: str
    pull_endpoint: Optional[str] = None
    batch_endpoint: Optional[str] = None
    health_endpoint: Optional[str] = None
    poll_interval_seconds: int
    timeout_seconds: int
    max_retries: int
    outbound_enabled: bool
    outbound_url: Optional[str] = None
    outbound_events: List[str]
    is_active: bool
    last_health_status: Optional[str] = None
    last_health_checked_at: Optional[datetime] = None
    last_synced_at: Optional[datetime] = None
    mappings: List[FieldMappingResponse] = Field(default_factory=list)


class TestTransformRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    entity_type: Literal["SHIPMENT", "TELEMETRY"] = "SHIPMENT"
    sample_payload: Dict[str, Any]
    mapping: FieldMappingPayload


class OperationalRuleResponse(BaseModel):
    rule_key: str
    category: str
    label: str
    description: Optional[str] = None
    value_type: str
    value_json: Any
    default_value_json: Any
    unit: Optional[str] = None


class OperationalRuleBulkUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rules: Dict[str, Any]
