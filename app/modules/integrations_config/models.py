"""SQLAlchemy Models for Dynamic Integrations, Field Mappings, and Operational Rules."""

import uuid
from datetime import datetime
from typing import Any, Dict, List, Optional

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint, Uuid
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class IntegrationConnector(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Dynamic external system connector (ERP/TMS, IoT GPS, Carrier EDI, Custom Webhook)."""

    __tablename__ = "integration_connectors"

    slug: Mapped[str] = mapped_column(String(80), unique=True, nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    connector_type: Mapped[str] = mapped_column(String(40), nullable=False, default="ERP_TMS")
    provider_preset: Mapped[str] = mapped_column(String(40), nullable=False, default="GENERIC_REST")

    base_url: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    auth_type: Mapped[str] = mapped_column(String(40), nullable=False, default="API_KEY")
    auth_header_name: Mapped[str] = mapped_column(String(80), nullable=False, default="X-API-Key")
    encrypted_credentials: Mapped[Optional[str]] = mapped_column(Text, nullable=True)

    sync_mode: Mapped[str] = mapped_column(String(30), nullable=False, default="BIDIRECTIONAL")
    pull_endpoint: Mapped[Optional[str]] = mapped_column(String(255), nullable=True, default="/shipments/{ref}")
    batch_endpoint: Mapped[Optional[str]] = mapped_column(String(255), nullable=True, default="/shipments")
    health_endpoint: Mapped[Optional[str]] = mapped_column(String(255), nullable=True, default="/health")
    poll_interval_seconds: Mapped[int] = mapped_column(Integer, nullable=False, default=300)
    timeout_seconds: Mapped[int] = mapped_column(Integer, nullable=False, default=10)
    max_retries: Mapped[int] = mapped_column(Integer, nullable=False, default=3)

    outbound_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    outbound_url: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    outbound_events: Mapped[List[str]] = mapped_column(JSONB, nullable=False, default=list)

    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True, index=True)
    last_health_status: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
    last_health_checked_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    last_synced_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    mappings: Mapped[List["ConnectorFieldMapping"]] = relationship(
        "ConnectorFieldMapping",
        back_populates="connector",
        cascade="all, delete-orphan",
        lazy="selectin",
    )


class ConnectorFieldMapping(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """No-code JSON field mapping, value translations, and unit conversions per connector."""

    __tablename__ = "connector_field_mappings"
    __table_args__ = (
        UniqueConstraint("connector_id", "entity_type", name="uq_connector_entity_mapping"),
    )

    connector_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("integration_connectors.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    entity_type: Mapped[str] = mapped_column(String(40), nullable=False, default="SHIPMENT")
    field_map: Mapped[Dict[str, str]] = mapped_column(JSONB, nullable=False, default=dict)
    status_map: Mapped[Dict[str, str]] = mapped_column(JSONB, nullable=False, default=dict)
    transport_map: Mapped[Dict[str, str]] = mapped_column(JSONB, nullable=False, default=dict)
    unit_conversions: Mapped[Dict[str, str]] = mapped_column(JSONB, nullable=False, default=dict)
    sample_payload: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSONB, nullable=True)

    connector: Mapped["IntegrationConnector"] = relationship("IntegrationConnector", back_populates="mappings")


class OperationalRuleConfig(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Dynamic operational threshold & SLA rule configuration stored in PostgreSQL."""

    __tablename__ = "operational_rule_configs"

    rule_key: Mapped[str] = mapped_column(String(100), unique=True, nullable=False, index=True)
    category: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    label: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    value_type: Mapped[str] = mapped_column(String(20), nullable=False, default="NUMBER")
    value_json: Mapped[Any] = mapped_column(JSONB, nullable=False)
    default_value_json: Mapped[Any] = mapped_column(JSONB, nullable=False)
    unit: Mapped[Optional[str]] = mapped_column(String(30), nullable=True)
