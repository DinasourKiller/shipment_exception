"""Notification & Alerting Database Models.

Defines PostgreSQL entities for user notification feeds, multi-channel dispatch logs,
and notification channel delivery preferences.
"""

import enum
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.base import (
    Base,
    TimestampMixin,
    UUIDPrimaryKeyMixin,
    UUIDPrimaryKeyOnlyMixin,
)
from app.modules.authentication.models import User


class NotificationChannel(str, enum.Enum):
    """Delivery mechanism for operational notifications."""

    IN_APP = "IN_APP"
    EMAIL = "EMAIL"
    WEBHOOK = "WEBHOOK"
    SMS = "SMS"


class NotificationPriority(str, enum.Enum):
    """Urgency level of notification."""

    LOW = "LOW"
    MEDIUM = "MEDIUM"
    HIGH = "HIGH"
    URGENT = "URGENT"


class NotificationStatus(str, enum.Enum):
    """Legacy delivery/read lifecycle state preserved for backward compatibility."""

    PENDING = "PENDING"
    SENT = "SENT"
    FAILED = "FAILED"
    READ = "READ"


class RecipientReadState(str, enum.Enum):
    """Independent per-recipient read lifecycle state."""

    UNREAD = "UNREAD"
    READ = "READ"
    ARCHIVED = "ARCHIVED"


class DeliveryLifecycleStatus(str, enum.Enum):
    """Independent channel-level delivery lifecycle state."""

    QUEUED = "QUEUED"
    PROCESSING = "PROCESSING"
    ACCEPTED = "ACCEPTED"
    DELIVERED = "DELIVERED"
    RETRY_SCHEDULED = "RETRY_SCHEDULED"
    FAILED = "FAILED"
    BOUNCED = "BOUNCED"
    SUPPRESSED = "SUPPRESSED"
    CANCELLED = "CANCELLED"


class OutboxStatus(str, enum.Enum):
    """Transactional outbox processing lifecycle state."""

    PENDING = "PENDING"
    PROCESSING = "PROCESSING"
    PROCESSED = "PROCESSED"
    RETRY_SCHEDULED = "RETRY_SCHEDULED"
    FAILED = "FAILED"


class DeadLetterStatus(str, enum.Enum):
    """Dead letter replay lifecycle state."""

    PENDING_REVIEW = "PENDING_REVIEW"
    REPLAYED = "REPLAYED"
    DISCARDED = "DISCARDED"
    REJECTED_STALE = "REJECTED_STALE"


class SLAReminderStatus(str, enum.Enum):
    """Persistent SLA reminder schedule lifecycle state."""

    SCHEDULED = "SCHEDULED"
    TRIGGERED = "TRIGGERED"
    CANCELLED = "CANCELLED"
    SUPPRESSED = "SUPPRESSED"
    COMPLETED = "COMPLETED"


class Notification(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Operational alert / notification record for users and control tower operators."""

    __tablename__ = "notifications"

    recipient_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        index=True,
        nullable=True,
        comment="Recipient user UUID (null for broadcast)",
    )
    recipient_email: Mapped[Optional[str]] = mapped_column(
        String(255),
        nullable=True,
        comment="Destination email address if applicable",
    )
    channel: Mapped[str] = mapped_column(
        String(20),
        default=NotificationChannel.IN_APP.value,
        nullable=False,
        comment="IN_APP, EMAIL, WEBHOOK, SMS",
    )
    priority: Mapped[str] = mapped_column(
        String(20),
        default=NotificationPriority.MEDIUM.value,
        index=True,
        nullable=False,
        comment="LOW, MEDIUM, HIGH, URGENT",
    )
    title: Mapped[str] = mapped_column(
        String(255),
        nullable=False,
        comment="Brief notification headline",
    )
    message: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        comment="Full notification narrative",
    )
    status: Mapped[str] = mapped_column(
        String(20),
        default=NotificationStatus.SENT.value,
        index=True,
        nullable=False,
        comment="PENDING, SENT, FAILED, READ",
    )

    # Correlated entity link
    entity_type: Mapped[Optional[str]] = mapped_column(
        String(50),
        nullable=True,
        comment="Source entity type (EXCEPTION, RECOVERY, SHIPMENT)",
    )
    entity_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        nullable=True,
        index=True,
        comment="Source entity UUID",
    )
    source_event_ref: Mapped[Optional[str]] = mapped_column(
        String(120),
        nullable=True,
        index=True,
        comment="Source event reference (e.g. EXCEPTION_CREATED, BROADCAST)",
    )
    category: Mapped[str] = mapped_column(
        String(64),
        default="OPERATIONAL",
        nullable=False,
        index=True,
        comment="Notification category (OPERATIONAL, EXCEPTION, RECOVERY, SLA, SECURITY, BROADCAST)",
    )
    action_url: Mapped[Optional[str]] = mapped_column(
        String(500),
        nullable=True,
        comment="Target action URL or frontend route",
    )
    action_required: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
        nullable=False,
        comment="Indicates whether recipient action is required",
    )
    expires_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
        comment="Optional expiration timestamp",
    )

    metadata_payload: Mapped[Dict[str, Any]] = mapped_column(
        JSONB,
        default=dict,
        nullable=False,
        comment="Additional context, action links, and payload variables",
    )

    sent_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )
    read_at: Mapped[Optional[datetime]] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )
    failed_reason: Mapped[Optional[str]] = mapped_column(
        String(500),
        nullable=True,
    )

    # Relationships
    recipient: Mapped[Optional["User"]] = relationship(
        "User",
        foreign_keys=[recipient_id],
        lazy="selectin",
    )
    recipients: Mapped[List["NotificationRecipient"]] = relationship(
        "NotificationRecipient",
        back_populates="notification",
        cascade="all, delete-orphan",
        lazy="selectin",
    )
    deliveries: Mapped[List["NotificationDelivery"]] = relationship(
        "NotificationDelivery",
        back_populates="notification",
        cascade="all, delete-orphan",
        lazy="selectin",
    )

    __table_args__ = (
        Index("ix_notifications_recipient_status", "recipient_id", "status"),
        Index("ix_notifications_entity", "entity_type", "entity_id"),
        Index("ix_notifications_created_at", "created_at"),
    )


class NotificationRecipient(Base, UUIDPrimaryKeyOnlyMixin):
    """Independent per-recipient ownership and read-state record."""

    __tablename__ = "notification_recipients"

    notification_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("notifications.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    recipient_user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    audience_type: Mapped[str] = mapped_column(
        String(32),
        default="DIRECT",
        nullable=False,
    )
    read_state: Mapped[str] = mapped_column(
        String(20),
        default=RecipientReadState.UNREAD.value,
        nullable=False,
        index=True,
    )
    read_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    archived_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    notification: Mapped["Notification"] = relationship("Notification", back_populates="recipients")
    user: Mapped["User"] = relationship("User", foreign_keys=[recipient_user_id])
    deliveries: Mapped[List["NotificationDelivery"]] = relationship(
        "NotificationDelivery",
        back_populates="notification_recipient",
    )

    __table_args__ = (
        UniqueConstraint("notification_id", "recipient_user_id", name="uq_notification_recipient_user"),
        Index("ix_notif_recipients_user_unread", "recipient_user_id", "read_state", "created_at"),
    )


class NotificationDelivery(Base, UUIDPrimaryKeyOnlyMixin, TimestampMixin):
    """Channel-specific delivery tracking record independent of recipient read state."""

    __tablename__ = "notification_deliveries"

    notification_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("notifications.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    notification_recipient_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("notification_recipients.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    external_destination: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    channel: Mapped[str] = mapped_column(String(20), nullable=False, index=True)
    provider: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    delivery_status: Mapped[str] = mapped_column(
        String(32),
        default=DeliveryLifecycleStatus.QUEUED.value,
        nullable=False,
        index=True,
    )
    provider_message_id: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    idempotency_key: Mapped[Optional[str]] = mapped_column(String(128), unique=True, nullable=True)
    attempt_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    next_retry_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True, index=True)
    accepted_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    delivered_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    failure_reason: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)

    notification: Mapped["Notification"] = relationship("Notification", back_populates="deliveries")
    notification_recipient: Mapped[Optional["NotificationRecipient"]] = relationship(
        "NotificationRecipient",
        back_populates="deliveries",
    )
    attempts: Mapped[List["NotificationDeliveryAttempt"]] = relationship(
        "NotificationDeliveryAttempt",
        back_populates="delivery",
        cascade="all, delete-orphan",
        lazy="selectin",
    )

    __table_args__ = (
        CheckConstraint(
            "notification_recipient_id IS NOT NULL OR external_destination IS NOT NULL",
            name="ck_notif_delivery_target_present",
        ),
        Index("ix_notif_deliveries_status_retry", "delivery_status", "next_retry_at"),
    )


class NotificationDeliveryAttempt(Base, UUIDPrimaryKeyOnlyMixin):
    """Historical attempt log for a NotificationDelivery."""

    __tablename__ = "notification_delivery_attempts"

    delivery_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("notification_deliveries.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    attempt_number: Mapped[int] = mapped_column(Integer, nullable=False)
    provider: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    response_status: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    error_classification: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    processing_duration_ms: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    attempted_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    delivery: Mapped["NotificationDelivery"] = relationship("NotificationDelivery", back_populates="attempts")

    __table_args__ = (
        UniqueConstraint("delivery_id", "attempt_number", name="uq_notif_delivery_attempt_number"),
        Index("ix_notif_delivery_attempts_delivery_ts", "delivery_id", "attempted_at"),
    )


class NotificationOutbox(Base, UUIDPrimaryKeyOnlyMixin, TimestampMixin):
    """Transactional outbox record persisted atomically with domain state changes."""

    __tablename__ = "notification_outbox"

    event_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        nullable=False,
    )
    event_type: Mapped[str] = mapped_column(String(120), index=True, nullable=False)
    event_version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    source_module: Mapped[str] = mapped_column(String(80), nullable=False)
    aggregate_type: Mapped[str] = mapped_column(String(80), nullable=False)
    aggregate_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), index=True, nullable=False)
    actor_id: Mapped[Optional[uuid.UUID]] = mapped_column(UUID(as_uuid=True), nullable=True)
    correlation_id: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    event_payload: Mapped[Dict[str, Any]] = mapped_column(JSONB, default=dict, nullable=False)
    occurred_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )
    processing_status: Mapped[str] = mapped_column(
        String(32),
        default=OutboxStatus.PENDING.value,
        index=True,
        nullable=False,
    )
    attempt_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    available_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        index=True,
        nullable=False,
    )
    processing_started_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    lease_expires_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), index=True, nullable=True)
    last_error: Mapped[Optional[str]] = mapped_column(String(1000), nullable=True)
    processed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        UniqueConstraint(
            "event_id",
            name="notification_outbox_event_id_key",
        ),
        Index("ix_notif_outbox_claim", "processing_status", "available_at"),
        Index("ix_notif_outbox_lease", "processing_status", "lease_expires_at"),
    )


class NotificationPreference(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """User delivery channel and severity thresholds."""

    __tablename__ = "notification_preferences"

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        unique=True,
        index=True,
        nullable=False,
    )
    in_app_enabled: Mapped[bool] = mapped_column(
        Boolean,
        default=True,
        nullable=False,
    )
    email_enabled: Mapped[bool] = mapped_column(
        Boolean,
        default=True,
        nullable=False,
    )
    webhook_enabled: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
        nullable=False,
    )
    webhook_url: Mapped[Optional[str]] = mapped_column(
        String(500),
        nullable=True,
    )
    min_priority: Mapped[str] = mapped_column(
        String(20),
        default=NotificationPriority.LOW.value,
        nullable=False,
    )
    category_preferences: Mapped[Dict[str, Any]] = mapped_column(
        JSONB,
        default=dict,
        nullable=False,
        comment="Per-category toggles (OPERATIONAL, EXCEPTION, RECOVERY, SLA, AI_INTELLIGENCE, BROADCAST)",
    )
    quiet_hours_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    quiet_hours_start: Mapped[Optional[str]] = mapped_column(String(5), default="22:00", nullable=True)
    quiet_hours_end: Mapped[Optional[str]] = mapped_column(String(5), default="07:00", nullable=True)
    timezone: Mapped[str] = mapped_column(String(64), default="UTC", nullable=False)
    delivery_frequency: Mapped[str] = mapped_column(
        String(24),
        default="IMMEDIATE",
        nullable=False,
        comment="IMMEDIATE, HOURLY_DIGEST, DAILY_DIGEST",
    )

    # Relationships
    user: Mapped["User"] = relationship(
        "User",
        foreign_keys=[user_id],
        lazy="selectin",
    )


class NotificationDigestItem(Base, UUIDPrimaryKeyOnlyMixin):
    """Buffered non-critical notification item awaiting scheduled Hourly/Daily digest aggregation."""

    __tablename__ = "notification_digest_items"

    user_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    notification_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("notifications.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    frequency: Mapped[str] = mapped_column(String(24), nullable=False, index=True)
    digest_key: Mapped[str] = mapped_column(String(128), unique=True, nullable=False)
    status: Mapped[str] = mapped_column(String(20), default="PENDING", nullable=False, index=True)
    sent_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    __table_args__ = (
        Index("ix_notif_digest_pending", "status", "frequency", "user_id"),
    )


class EmailConfiguration(Base, UUIDPrimaryKeyMixin):
    """Global SMTP gateway settings for outbound email alerts."""

    __tablename__ = "email_configurations"

    is_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    delivery_mode: Mapped[str] = mapped_column(String(32), default="SMTP_GATEWAY", nullable=False)
    api_provider: Mapped[Optional[str]] = mapped_column(String(32), default="RESEND", nullable=True)
    api_endpoint: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    api_key: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    fallback_to_in_app: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    smtp_host: Mapped[str] = mapped_column(String(255), default="smtp.sendgrid.net", nullable=False)
    smtp_port: Mapped[int] = mapped_column(default=587, nullable=False)
    security_protocol: Mapped[str] = mapped_column(String(20), default="STARTTLS", nullable=False)
    smtp_username: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    smtp_password: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    sender_name: Mapped[str] = mapped_column(String(255), default="BRIDGES Control Tower Alert", nullable=False)
    sender_email: Mapped[str] = mapped_column(String(255), default="alerts@controltower.corp", nullable=False)
    reply_to_email: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    # Phase 9: Controlled Secondary Failover, Circuit Breaker, Health & Rate Limiting
    secondary_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    secondary_delivery_mode: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    secondary_api_provider: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    secondary_api_endpoint: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    secondary_api_key: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    secondary_smtp_host: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    secondary_smtp_port: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    secondary_security_protocol: Mapped[Optional[str]] = mapped_column(String(20), nullable=True)
    secondary_smtp_username: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    secondary_smtp_password: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    provider_health_status: Mapped[str] = mapped_column(String(32), default="HEALTHY", nullable=False)
    consecutive_failures: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    circuit_open_until: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    last_success_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    last_failure_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    last_failure_reason: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    rate_limit_per_minute: Mapped[int] = mapped_column(Integer, default=60, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), onupdate=lambda: datetime.now(timezone.utc))


class ActionEmailRule(Base, UUIDPrimaryKeyMixin, TimestampMixin):
    """Configurable notification routing & email trigger rules."""

    __tablename__ = "action_email_rules"

    action_event: Mapped[str] = mapped_column(String(80), unique=True, index=True, nullable=False)
    event_label: Mapped[str] = mapped_column(String(150), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    recipient_roles: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    custom_emails: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    subject_template: Mapped[str] = mapped_column(String(255), nullable=False)
    body_template: Mapped[str] = mapped_column(Text, nullable=False)
    recipient_audience: Mapped[str] = mapped_column(String(64), default="OPERATIONAL", nullable=False)
    delivery_channel: Mapped[str] = mapped_column(String(32), default="EMAIL_AND_IN_APP", nullable=False)
    min_priority: Mapped[str] = mapped_column(String(20), default="LOW", nullable=False)
    is_mandatory: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    cooldown_minutes: Mapped[int] = mapped_column(Integer, default=0, nullable=False)


class NotificationDeadLetter(Base, UUIDPrimaryKeyOnlyMixin, TimestampMixin):
    """Persistent dead letter record for exhausted or permanently failed notification/delivery jobs."""

    __tablename__ = "notification_dead_letters"

    source_type: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        index=True,
        comment="OUTBOX or DELIVERY",
    )
    outbox_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("notification_outbox.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    delivery_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("notification_deliveries.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    event_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        nullable=True,
        index=True,
    )
    event_type: Mapped[Optional[str]] = mapped_column(
        String(120),
        nullable=True,
        index=True,
    )
    failure_reason: Mapped[str] = mapped_column(String(1000), nullable=False)
    error_classification: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True)
    attempt_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    failed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
        index=True,
    )
    replay_status: Mapped[str] = mapped_column(
        String(32),
        default=DeadLetterStatus.PENDING_REVIEW.value,
        nullable=False,
        index=True,
    )
    replayed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    replayed_by_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    replay_notes: Mapped[Optional[str]] = mapped_column(String(500), nullable=True)
    payload_snapshot: Mapped[Dict[str, Any]] = mapped_column(JSONB, default=dict, nullable=False)

    __table_args__ = (
        Index("ix_notif_dead_letters_status_failed", "replay_status", "failed_at"),
    )


class SLAReminderSchedule(Base, UUIDPrimaryKeyOnlyMixin, TimestampMixin):
    """Persistent scheduled SLA threshold reminder and post-breach escalation record."""

    __tablename__ = "sla_reminder_schedules"

    exception_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("shipment_exceptions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    shipment_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("shipments.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    sla_rule_id: Mapped[Optional[uuid.UUID]] = mapped_column(UUID(as_uuid=True), nullable=True)
    sla_type: Mapped[str] = mapped_column(String(24), nullable=False, index=True, comment="RESPONSE or RESOLUTION")
    threshold_pct: Mapped[int] = mapped_column(Integer, nullable=False)
    event_type: Mapped[str] = mapped_column(String(64), nullable=False)
    reminder_key: Mapped[str] = mapped_column(String(128), unique=True, nullable=False)
    scheduled_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    sla_deadline_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    contractual_timezone: Mapped[str] = mapped_column(String(64), default="UTC", nullable=False)
    status: Mapped[str] = mapped_column(
        String(24),
        default=SLAReminderStatus.SCHEDULED.value,
        nullable=False,
        index=True,
    )
    triggered_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    cancelled_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    cancellation_reason: Mapped[Optional[str]] = mapped_column(String(255), nullable=True)
    outbox_event_id: Mapped[Optional[uuid.UUID]] = mapped_column(UUID(as_uuid=True), nullable=True)
    metadata_payload: Mapped[Dict[str, Any]] = mapped_column(JSONB, default=dict, nullable=False)

    __table_args__ = (
        Index("ix_sla_reminders_due", "status", "scheduled_at"),
    )


class NotificationTemplate(Base, UUIDPrimaryKeyOnlyMixin, TimestampMixin):
    """Versioned, role- and locale-scoped notification template with safe variable rendering."""

    __tablename__ = "notification_templates"

    template_key: Mapped[str] = mapped_column(String(80), nullable=False, index=True)
    channel: Mapped[str] = mapped_column(String(20), nullable=False, default="EMAIL")
    role_scope: Mapped[str] = mapped_column(String(64), nullable=False, default="ALL")
    locale: Mapped[str] = mapped_column(String(16), nullable=False, default="en")
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    status: Mapped[str] = mapped_column(String(20), nullable=False, default="DRAFT", index=True)
    subject_template: Mapped[str] = mapped_column(String(255), nullable=False)
    body_template: Mapped[str] = mapped_column(Text, nullable=False)
    allowed_variables: Mapped[list] = mapped_column(JSONB, default=list, nullable=False)
    created_by_id: Mapped[Optional[uuid.UUID]] = mapped_column(UUID(as_uuid=True), nullable=True)
    published_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    __table_args__ = (
        UniqueConstraint("template_key", "channel", "role_scope", "locale", "version", name="uq_notif_template_ver"),
    )


class SLAEscalationPolicy(Base, UUIDPrimaryKeyOnlyMixin, TimestampMixin):
    """Configurable SLA escalation thresholds, roles, intervals, and channels."""

    __tablename__ = "sla_escalation_policies"

    policy_code: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    warning_thresholds: Mapped[list] = mapped_column(JSONB, default=lambda: [50, 75, 90, 100, 125], nullable=False)
    escalation_roles: Mapped[list] = mapped_column(JSONB, default=lambda: ["System Administrator", "Control Tower Analyst", "Carrier"], nullable=False)
    reminder_interval_minutes: Mapped[int] = mapped_column(Integer, default=30, nullable=False)
    channels: Mapped[list] = mapped_column(JSONB, default=lambda: ["EMAIL", "IN_APP"], nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class DeliveryCallbackEvent(Base, UUIDPrimaryKeyOnlyMixin):
    """Idempotent provider delivery callback audit log with replay protection."""

    __tablename__ = "delivery_callback_events"

    provider: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    provider_message_id: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    callback_event_id: Mapped[str] = mapped_column(String(255), unique=True, nullable=False)
    event_type: Mapped[str] = mapped_column(String(32), nullable=False, index=True)
    payload: Mapped[Dict[str, Any]] = mapped_column(JSONB, default=dict, nullable=False)
    received_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

