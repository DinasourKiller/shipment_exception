"""Pydantic Request and Response Schemas for Notification & Alerting Engine."""

import uuid
from datetime import datetime
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.modules.notifications.models import (
    NotificationChannel,
    NotificationPriority,
    NotificationStatus,
)


class NotificationCreateRequest(BaseModel):
    """Payload to create or dispatch an operational notification."""

    recipient_id: Optional[uuid.UUID] = Field(
        default=None,
        description="Target user UUID (null for broadcast to all operators)",
    )
    recipient_email: Optional[str] = Field(
        default=None,
        description="Optional explicit recipient email address",
    )
    channel: NotificationChannel = Field(
        default=NotificationChannel.IN_APP,
        description="Delivery mechanism",
    )
    priority: NotificationPriority = Field(
        default=NotificationPriority.MEDIUM,
        description="Alert urgency",
    )
    title: str = Field(..., min_length=2, max_length=255, description="Notification summary headline")
    message: str = Field(..., min_length=2, description="Full notification message narrative")
    entity_type: Optional[str] = Field(
        default=None,
        max_length=50,
        description="Correlated business entity (e.g. EXCEPTION, RECOVERY, SHIPMENT)",
    )
    entity_id: Optional[uuid.UUID] = Field(
        default=None,
        description="Correlated business entity UUID",
    )
    source_event_ref: Optional[str] = Field(default=None, max_length=120)
    category: str = Field(default="OPERATIONAL", max_length=64)
    action_url: Optional[str] = Field(default=None, max_length=500)
    action_required: bool = Field(default=False)
    expires_at: Optional[datetime] = None
    metadata_payload: Dict[str, Any] = Field(
        default_factory=dict,
        description="Arbitrary action links and context variables",
    )


class NotificationResponse(BaseModel):
    """Operational representation of a delivered notification."""

    id: uuid.UUID
    recipient_id: Optional[uuid.UUID] = None
    recipient_email: Optional[str] = None
    channel: str
    priority: str
    title: str
    message: str
    status: str
    entity_type: Optional[str] = None
    entity_id: Optional[uuid.UUID] = None
    source_event_ref: Optional[str] = None
    category: str = "OPERATIONAL"
    action_url: Optional[str] = None
    action_required: bool = False
    expires_at: Optional[datetime] = None
    read_state: Optional[str] = None
    delivery_status: Optional[str] = None
    metadata_payload: Dict[str, Any] = {}
    sent_at: datetime
    read_at: Optional[datetime] = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class NotificationPreferenceUpdateRequest(BaseModel):
    """Payload to configure delivery channels, categories, quiet hours, timezone, and digest frequency."""

    in_app_enabled: Optional[bool] = None
    email_enabled: Optional[bool] = None
    webhook_enabled: Optional[bool] = None
    webhook_url: Optional[str] = None
    min_priority: Optional[NotificationPriority] = None
    category_preferences: Optional[Dict[str, bool]] = None
    quiet_hours_enabled: Optional[bool] = None
    quiet_hours_start: Optional[str] = Field(default=None, pattern="^([01]\\d|2[0-3]):[0-5]\\d$")
    quiet_hours_end: Optional[str] = Field(default=None, pattern="^([01]\\d|2[0-3]):[0-5]\\d$")
    timezone: Optional[str] = Field(default=None, max_length=64)
    delivery_frequency: Optional[str] = Field(default=None, pattern="^(IMMEDIATE|HOURLY_DIGEST|DAILY_DIGEST)$")


class NotificationPreferenceResponse(BaseModel):
    """User delivery channel, category, quiet hours, and digest preferences."""

    id: uuid.UUID
    user_id: uuid.UUID
    in_app_enabled: bool
    email_enabled: bool
    webhook_enabled: bool
    webhook_url: Optional[str] = None
    min_priority: str
    category_preferences: Dict[str, Any] = {}
    quiet_hours_enabled: bool = False
    quiet_hours_start: Optional[str] = "22:00"
    quiet_hours_end: Optional[str] = "07:00"
    timezone: str = "UTC"
    delivery_frequency: str = "IMMEDIATE"

    model_config = ConfigDict(from_attributes=True)

    @model_validator(mode="before")
    @classmethod
    def _coalesce_none_defaults(cls, data: Any) -> Any:
        if isinstance(data, dict):
            d = dict(data)
            if d.get("category_preferences") is None:
                d["category_preferences"] = {}
            if d.get("quiet_hours_enabled") is None:
                d["quiet_hours_enabled"] = False
            if d.get("timezone") is None:
                d["timezone"] = "UTC"
            if d.get("delivery_frequency") is None:
                d["delivery_frequency"] = "IMMEDIATE"
            return d
        # ORM instance
        return {
            "id": getattr(data, "id", None),
            "user_id": getattr(data, "user_id", None),
            "in_app_enabled": getattr(data, "in_app_enabled", True),
            "email_enabled": getattr(data, "email_enabled", True),
            "webhook_enabled": getattr(data, "webhook_enabled", False),
            "webhook_url": getattr(data, "webhook_url", None),
            "min_priority": getattr(data, "min_priority", "LOW") or "LOW",
            "category_preferences": getattr(data, "category_preferences", None) or {},
            "quiet_hours_enabled": bool(getattr(data, "quiet_hours_enabled", False) or False),
            "quiet_hours_start": getattr(data, "quiet_hours_start", None) or "22:00",
            "quiet_hours_end": getattr(data, "quiet_hours_end", None) or "07:00",
            "timezone": getattr(data, "timezone", None) or "UTC",
            "delivery_frequency": getattr(data, "delivery_frequency", None) or "IMMEDIATE",
        }


class PaginatedNotificationResponse(BaseModel):
    """Paginated notification feed with unread count indicator."""

    items: List[NotificationResponse]
    total: int
    unread_count: int
    page: int
    page_size: int
    total_pages: int


class EmailConfigResponse(BaseModel):
    """SMTP gateway configuration settings (passwords masked for security)."""

    id: uuid.UUID
    is_enabled: bool
    delivery_mode: str = "SMTP_GATEWAY"
    api_provider: Optional[str] = "RESEND"
    api_endpoint: Optional[str] = None
    api_key_configured: bool = False
    fallback_to_in_app: bool = True
    smtp_host: str
    smtp_port: int
    security_protocol: str
    smtp_username: Optional[str] = None
    smtp_password_configured: bool = False
    sender_name: str
    sender_email: str
    reply_to_email: Optional[str] = None
    secondary_enabled: bool = False
    secondary_delivery_mode: Optional[str] = None
    secondary_api_provider: Optional[str] = None
    secondary_api_endpoint: Optional[str] = None
    secondary_api_key_configured: bool = False
    secondary_smtp_host: Optional[str] = None
    secondary_smtp_port: Optional[int] = None
    secondary_security_protocol: Optional[str] = None
    secondary_smtp_username: Optional[str] = None
    secondary_smtp_password_configured: bool = False
    provider_health_status: str = "HEALTHY"
    consecutive_failures: int = 0
    circuit_open_until: Optional[datetime] = None
    last_success_at: Optional[datetime] = None
    last_failure_at: Optional[datetime] = None
    last_failure_reason: Optional[str] = None
    rate_limit_per_minute: int = 60
    updated_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class EmailConfigUpdateRequest(BaseModel):
    """Update payload for SMTP gateway credentials and identities."""

    is_enabled: bool
    delivery_mode: str = Field(default="SMTP_GATEWAY", pattern="^(SMTP_GATEWAY|HTTP_API)$")
    api_provider: Optional[str] = Field(default="RESEND", pattern="^(RESEND|BREVO|SENDGRID|WEBHOOK)$")
    api_endpoint: Optional[str] = Field(default=None, max_length=500)
    api_key: Optional[str] = Field(default=None, max_length=500)
    fallback_to_in_app: bool = Field(default=True)
    smtp_host: str = Field(default="smtp.sendgrid.net", min_length=1, max_length=255)
    smtp_port: int = Field(default=587, ge=1, le=65535)
    security_protocol: str = Field(default="STARTTLS", pattern="^(STARTTLS|SSL_TLS|NONE)$")
    smtp_username: Optional[str] = Field(default=None, max_length=255)
    smtp_password: Optional[str] = Field(default=None, max_length=255)
    sender_name: str = Field(default="BRIDGES Control Tower Alert", max_length=255)
    sender_email: str = Field(max_length=255)
    reply_to_email: Optional[str] = Field(default=None, max_length=255)
    secondary_enabled: Optional[bool] = None
    secondary_delivery_mode: Optional[str] = None
    secondary_api_provider: Optional[str] = None
    secondary_api_endpoint: Optional[str] = None
    secondary_api_key: Optional[str] = None
    secondary_smtp_host: Optional[str] = None
    secondary_smtp_port: Optional[int] = None
    secondary_security_protocol: Optional[str] = None
    secondary_smtp_username: Optional[str] = None
    secondary_smtp_password: Optional[str] = None
    rate_limit_per_minute: Optional[int] = Field(default=None, ge=1, le=10000)


class SendTestEmailRequest(BaseModel):
    """Diagnostic test email execution request."""

    recipient_email: str
    delivery_mode: Optional[str] = None
    api_provider: Optional[str] = None
    api_endpoint: Optional[str] = None
    api_key: Optional[str] = None
    smtp_host: Optional[str] = None
    smtp_port: Optional[int] = None
    security_protocol: Optional[str] = None
    smtp_username: Optional[str] = None
    smtp_password: Optional[str] = None
    sender_name: Optional[str] = None
    sender_email: Optional[str] = None


class TestEmailResponse(BaseModel):
    """Result of SMTP handshake and test email dispatch."""

    success: bool
    message: str
    latency_ms: Optional[float] = None
    diagnostics: Optional[dict] = None


class ActionEmailRuleResponse(BaseModel):
    """Action-based email dispatch trigger rule."""

    id: uuid.UUID
    action_event: str
    event_label: str
    description: str
    is_active: bool
    recipient_roles: List[str]
    custom_emails: List[str]
    subject_template: str
    body_template: str
    recipient_audience: str = "OPERATIONAL"
    delivery_channel: str = "EMAIL_AND_IN_APP"
    min_priority: str = "LOW"
    is_mandatory: bool = False
    cooldown_minutes: int = 0
    updated_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class ActionEmailRuleUpdateRequest(BaseModel):
    """Payload to toggle action trigger, recipient roles, routing, or templates."""

    is_active: Optional[bool] = None
    recipient_roles: Optional[List[str]] = None
    custom_emails: Optional[List[str]] = None
    subject_template: Optional[str] = None
    body_template: Optional[str] = None
    recipient_audience: Optional[str] = None
    delivery_channel: Optional[str] = None
    min_priority: Optional[str] = None
    is_mandatory: Optional[bool] = None
    cooldown_minutes: Optional[int] = Field(default=None, ge=0, le=1440)

