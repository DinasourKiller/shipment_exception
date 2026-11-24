"""Pydantic Request and Response Schemas for Notification & Alerting Engine."""

import uuid
from datetime import datetime
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, ConfigDict, Field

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
    metadata_payload: Dict[str, Any] = {}
    sent_at: datetime
    read_at: Optional[datetime] = None
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class NotificationPreferenceUpdateRequest(BaseModel):
    """Payload to configure delivery channels and priority filtering."""

    in_app_enabled: Optional[bool] = None
    email_enabled: Optional[bool] = None
    webhook_enabled: Optional[bool] = None
    webhook_url: Optional[str] = None
    min_priority: Optional[NotificationPriority] = None


class NotificationPreferenceResponse(BaseModel):
    """User delivery channel preferences."""

    id: uuid.UUID
    user_id: uuid.UUID
    in_app_enabled: bool
    email_enabled: bool
    webhook_enabled: bool
    webhook_url: Optional[str] = None
    min_priority: str

    model_config = ConfigDict(from_attributes=True)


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
    smtp_host: str
    smtp_port: int
    security_protocol: str
    smtp_username: Optional[str] = None
    smtp_password_configured: bool = False
    sender_name: str
    sender_email: str
    reply_to_email: Optional[str] = None
    updated_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class EmailConfigUpdateRequest(BaseModel):
    """Update payload for SMTP gateway credentials and identities."""

    is_enabled: bool
    smtp_host: str = Field(min_length=1, max_length=255)
    smtp_port: int = Field(default=587, ge=1, le=65535)
    security_protocol: str = Field(default="STARTTLS", pattern="^(STARTTLS|SSL_TLS|NONE)$")
    smtp_username: Optional[str] = Field(default=None, max_length=255)
    smtp_password: Optional[str] = Field(default=None, max_length=255)
    sender_name: str = Field(default="BRIDGES Control Tower Alert", max_length=255)
    sender_email: str = Field(max_length=255)
    reply_to_email: Optional[str] = Field(default=None, max_length=255)


class SendTestEmailRequest(BaseModel):
    """Diagnostic test email execution request."""

    recipient_email: str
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
    updated_at: Optional[datetime] = None

    model_config = ConfigDict(from_attributes=True)


class ActionEmailRuleUpdateRequest(BaseModel):
    """Payload to toggle action trigger, recipient roles, or templates."""

    is_active: Optional[bool] = None
    recipient_roles: Optional[List[str]] = None
    custom_emails: Optional[List[str]] = None
    subject_template: Optional[str] = None
    body_template: Optional[str] = None

