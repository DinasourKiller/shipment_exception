"""Shipment Exception Management Database Models.

Defines PostgreSQL entities for Shipment Exceptions and their lifecycle Audit Logs.
"""

import enum
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import Base, TimestampMixin, UUIDPrimaryKeyMixin
from app.modules.authentication.models import User
from app.modules.shipments.models import Shipment


class ExceptionType(str, enum.Enum):
    """Categorization of shipment exceptions."""

    DELAY = "DELAY"
    VEHICLE_BREAKDOWN = "VEHICLE_BREAKDOWN"
    ROUTE_DEVIATION = "ROUTE_DEVIATION"
    TEMPERATURE_EXCURSION = "TEMPERATURE_EXCURSION"
    COMMUNICATION_LOSS = "COMMUNICATION_LOSS"
    CUSTOMS_HOLD = "CUSTOMS_HOLD"
    WEATHER_DISRUPTION = "WEATHER_DISRUPTION"
    GEOFENCE_BREACH = "GEOFENCE_BREACH"
    UNAUTHORIZED_DWELL = "UNAUTHORIZED_DWELL"
    CARGO_DISCREPANCY = "CARGO_DISCREPANCY"
    LOADING_DELAY = "LOADING_DELAY"
    DOCUMENTATION_MISMATCH = "DOCUMENTATION_MISMATCH"
    DELIVERY_FAILED = "DELIVERY_FAILED"
    ASSIGNMENT_TIMEOUT = "ASSIGNMENT_TIMEOUT"
    OTHER = "OTHER"


class ExceptionSeverity(str, enum.Enum):
    """Exception urgency and impact level."""

    LOW = "LOW"
    MEDIUM = "MEDIUM"
    HIGH = "HIGH"
    CRITICAL = "CRITICAL"


class ExceptionStatus(str, enum.Enum):
    """Lifecycle state machine for shipment exceptions."""

    OPEN = "OPEN"
    ACKNOWLEDGED = "ACKNOWLEDGED"
    UNDER_ANALYSIS = "UNDER_ANALYSIS"
    SOLUTION_PROPOSED = "SOLUTION_PROPOSED"
    AWAITING_CARRIER_RESPONSE = "AWAITING_CARRIER_RESPONSE"
    ACCEPTED = "ACCEPTED"
    ACTION_RECOMMENDED = "ACTION_RECOMMENDED"
    AWAITING_CARRIER_ACTION = "AWAITING_CARRIER_ACTION"
    IN_PROGRESS = "IN_PROGRESS"
    UNDER_VERIFICATION = "UNDER_VERIFICATION"
    RESOLUTION_SUBMITTED = "RESOLUTION_SUBMITTED"
    INVESTIGATING = "INVESTIGATING"
    ESCALATED = "ESCALATED"
    RESOLVING = "RESOLVING"
    RESOLVED = "RESOLVED"
    CLOSED = "CLOSED"
    REOPENED = "REOPENED"
    DISMISSED = "DISMISSED"


class ExceptionAction(str, enum.Enum):
    """Audit action types recorded during exception lifecycle."""

    CREATED = "CREATED"
    ACKNOWLEDGED = "ACKNOWLEDGED"
    DEDUPLICATED = "DEDUPLICATED"
    STATUS_CHANGED = "STATUS_CHANGED"
    ASSIGNED = "ASSIGNED"
    SOLUTION_PROPOSED = "SOLUTION_PROPOSED"
    CARRIER_ACCEPTED = "CARRIER_ACCEPTED"
    VERIFICATION_STARTED = "VERIFICATION_STARTED"
    ACTION_RECOMMENDED = "ACTION_RECOMMENDED"
    EVIDENCE_UPLOADED = "EVIDENCE_UPLOADED"
    RESOLUTION_SUBMITTED = "RESOLUTION_SUBMITTED"
    ESCALATED = "ESCALATED"
    RESOLVED = "RESOLVED"
    CLOSED = "CLOSED"
    REOPENED = "REOPENED"
    DISMISSED = "DISMISSED"
    COMMENT_ADDED = "COMMENT_ADDED"


class ShipmentException(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Primary operational exception record tracking transit disruptions."""

    __tablename__ = "shipment_exceptions"

    shipment_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("shipments.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
        comment="Associated shipment ID",
    )
    exception_type: Mapped[str] = mapped_column(
        String(50),
        nullable=False,
        index=True,
        comment="Classification (e.g. DELAY, VEHICLE_BREAKDOWN)",
    )
    severity: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default=ExceptionSeverity.MEDIUM.value,
        index=True,
        comment="Impact level (LOW, MEDIUM, HIGH, CRITICAL)",
    )
    status: Mapped[str] = mapped_column(
        String(40),
        nullable=False,
        default=ExceptionStatus.OPEN.value,
        index=True,
        comment="Lifecycle status (OPEN, SOLUTION_PROPOSED, AWAITING_CARRIER_RESPONSE, ACCEPTED, IN_PROGRESS, UNDER_VERIFICATION, RESOLVED, CLOSED)",
    )
    title: Mapped[str] = mapped_column(
        String(255),
        nullable=False,
        comment="Concise exception summary",
    )
    description: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        comment="Detailed narrative of disruption",
    )
    root_cause: Mapped[Optional[str]] = mapped_column(
        Text,
        nullable=True,
        comment="Identified underlying root cause",
    )
    resolution_notes: Mapped[Optional[str]] = mapped_column(
        Text,
        nullable=True,
        comment="Resolution details upon resolving or closing",
    )
    assigned_to_user_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
        comment="Operator or analyst responsible for handling",
    )
    sla_breach_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
        index=True,
        comment="Projected or guaranteed resolution SLA deadline",
    )
    is_sla_breached: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
        nullable=False,
        index=True,
        comment="Flag indicating if SLA deadline was violated",
    )
    linked_sla_rule_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        nullable=True,
    )
    estimated_resolve_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    actual_recovery_hours: Mapped[Optional[float]] = mapped_column(
        Float,
        nullable=True,
    )
    resolution_sla_status: Mapped[Optional[str]] = mapped_column(
        String(32),
        nullable=True,
    )
    sla_variance_hours: Mapped[Optional[float]] = mapped_column(
        Float,
        nullable=True,
    )
    assessed_penalty_amount: Mapped[float] = mapped_column(
        Float,
        default=0.0,
        nullable=False,
    )
    assessed_penalty_currency: Mapped[str] = mapped_column(
        String(10),
        default="USD",
        nullable=False,
    )
    metadata_payload: Mapped[Dict[str, Any]] = mapped_column(
        JSONB,
        default=dict,
        nullable=False,
        comment="Telemetry, sensor readings, anomaly rule triggers, and context",
    )
    ai_analysis_report: Mapped[Optional[Dict[str, Any]]] = mapped_column(
        JSONB,
        nullable=True,
        comment="Persisted detailed AI analysis report (one per exception until carrier requests alternative)",
    )
    resolved_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
        comment="Timestamp when exception was marked RESOLVED",
    )
    closed_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
        comment="Timestamp when exception was marked CLOSED",
    )
    recommended_action: Mapped[Optional[str]] = mapped_column(
        Text,
        nullable=True,
        comment="Corrective action recommended by Control Tower Analyst",
    )
    resolution_evidence: Mapped[List[str]] = mapped_column(
        JSONB,
        default=list,
        nullable=False,
        comment="Supporting evidence references/URLs submitted by Carrier",
    )
    resolved_by_user_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    resolved_by_name: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    resolved_by_role: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)

    # Deduplication, Acknowledgement & Reopen Tracking
    correlation_id: Mapped[Optional[str]] = mapped_column(String(120), index=True, nullable=True)
    occurrence_count: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    first_detected_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    last_detected_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    acknowledged_by: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    acknowledged_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    reopen_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    quality_cleared_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    quality_cleared_by: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    cargo_disposition: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)

    # Relationships
    shipment: Mapped["Shipment"] = relationship(
        "Shipment",
        foreign_keys=[shipment_id],
        lazy="selectin",
    )
    assigned_to: Mapped[Optional["User"]] = relationship(
        "User",
        foreign_keys=[assigned_to_user_id],
        lazy="selectin",
    )
    audit_logs: Mapped[List["ExceptionAuditLog"]] = relationship(
        "ExceptionAuditLog",
        back_populates="exception",
        cascade="all, delete-orphan",
        order_by="desc(ExceptionAuditLog.created_at)",
        lazy="selectin",
    )

    __table_args__ = (
        Index("ix_exceptions_shipment_status", "shipment_id", "status"),
        Index("ix_exceptions_severity_status", "severity", "status"),
        Index("ix_exceptions_sla_breach", "is_sla_breached", "sla_breach_at"),
        Index(
            "uq_active_exception_correlation",
            "shipment_id",
            "correlation_id",
            unique=True,
            postgresql_where=text(
                "correlation_id IS NOT NULL "
                "AND status NOT IN "
                "('RESOLVED', 'CLOSED', 'DISMISSED')"
            ),
            sqlite_where=text(
                "correlation_id IS NOT NULL "
                "AND status NOT IN "
                "('RESOLVED', 'CLOSED', 'DISMISSED')"
            ),
        ),
    )


class ExceptionAuditLog(Base, UUIDPrimaryKeyMixin):
    """Append-only audit trail capturing all state transitions and interactions."""

    __tablename__ = "exception_audit_logs"

    exception_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("shipment_exceptions.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
        comment="Parent exception ID",
    )
    actor_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
        comment="User ID who performed action (None if automated system)",
    )
    action: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
        comment="Action performed (CREATED, STATUS_CHANGED, ASSIGNED, ESCALATED, RESOLVED, CLOSED, COMMENT_ADDED)",
    )
    previous_state: Mapped[Optional[Dict[str, Any]]] = mapped_column(
        JSONB,
        nullable=True,
        comment="Snapshot of exception before the action",
    )
    new_state: Mapped[Optional[Dict[str, Any]]] = mapped_column(
        JSONB,
        nullable=True,
        comment="Snapshot of exception after the action",
    )
    comment: Mapped[Optional[str]] = mapped_column(
        Text,
        nullable=True,
        comment="Explanatory note or justification",
    )
    actor_name: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    actor_role: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    carrier_code: Mapped[Optional[str]] = mapped_column(String(50), nullable=True)
    evidence_urls: Mapped[List[str]] = mapped_column(JSONB, default=list, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
        index=True,
        comment="Audit timestamp",
    )

    # Relationships
    exception: Mapped["ShipmentException"] = relationship(
        "ShipmentException",
        back_populates="audit_logs",
    )
    actor: Mapped[Optional["User"]] = relationship(
        "User",
        foreign_keys=[actor_id],
        lazy="selectin",
    )


# async def ensure_exceptions_schema(engine: Any) -> None:
#     """Idempotently ensure deduplication and acknowledgement columns exist on shipment_exceptions."""
#     from sqlalchemy import text
#     stmts = [
#         "ALTER TABLE shipment_exceptions ADD COLUMN IF NOT EXISTS correlation_id VARCHAR(120)",
#         "ALTER TABLE shipment_exceptions ADD COLUMN IF NOT EXISTS occurrence_count INTEGER NOT NULL DEFAULT 1",
#         "ALTER TABLE shipment_exceptions ADD COLUMN IF NOT EXISTS first_detected_at TIMESTAMPTZ",
#         "ALTER TABLE shipment_exceptions ADD COLUMN IF NOT EXISTS last_detected_at TIMESTAMPTZ",
#         "ALTER TABLE shipment_exceptions ADD COLUMN IF NOT EXISTS acknowledged_by VARCHAR(255)",
#         "ALTER TABLE shipment_exceptions ADD COLUMN IF NOT EXISTS acknowledged_at TIMESTAMPTZ",
#         "ALTER TABLE shipment_exceptions ADD COLUMN IF NOT EXISTS reopen_reason TEXT",
#         "CREATE INDEX IF NOT EXISTS ix_shipment_exceptions_correlation_id ON shipment_exceptions (correlation_id)",
#     ]
#     async with engine.begin() as conn:
#         for sql in stmts:
#             try:
#                 await conn.execute(text(sql))
#             except Exception:
#                 pass
