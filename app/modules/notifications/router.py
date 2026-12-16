"""Notification & Alerting API Endpoints.

Provides REST endpoints for user notification feeds, mark-as-read operations,
channel delivery preferences, and manual operational broadcasts with RBAC authorization.
"""

import uuid
from datetime import datetime
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Body, Depends, Header, Query, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.schemas import ApiResponse
from app.core.exceptions import EntityNotFoundException
from app.core.logging import get_correlation_id
from app.core.object_auth import assert_notification_ownership
from app.core.permissions import require_permissions, require_roles
from app.database.connection import get_db_session
from app.dependencies import get_current_user
from app.modules.authentication.models import User
from app.modules.notifications.email_service import EmailService
from app.modules.notifications.schemas import (
    ActionEmailRuleResponse,
    ActionEmailRuleUpdateRequest,
    EmailConfigResponse,
    EmailConfigUpdateRequest,
    NotificationCreateRequest,
    NotificationPreferenceResponse,
    NotificationPreferenceUpdateRequest,
    NotificationResponse,
    PaginatedNotificationResponse,
    SendTestEmailRequest,
    TestEmailResponse,
)
from app.modules.notifications.service import NotificationService

router = APIRouter()


def get_notification_service(session: AsyncSession = Depends(get_db_session)) -> NotificationService:
    """Dependency producing initialized NotificationService."""
    return NotificationService(session=session)


def get_email_service(session: AsyncSession = Depends(get_db_session)) -> EmailService:
    """Dependency producing initialized EmailService for SMTP and action rules."""
    return EmailService(session=session)


@router.get(
    "",
    response_model=ApiResponse[PaginatedNotificationResponse],
    status_code=status.HTTP_200_OK,
    summary="List notifications for current user",
    description="Returns user's notification feed including unread count, with filtering by status and priority.",
)
async def list_notifications(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    status: Optional[str] = Query(default=None),
    channel: Optional[str] = Query(default=None),
    priority: Optional[str] = Query(default=None),
    category: Optional[str] = Query(default=None),
    read_state: Optional[str] = Query(default=None),
    action_required: Optional[bool] = Query(default=None),
    search: Optional[str] = Query(default=None),
    date_from: Optional[datetime] = Query(default=None),
    date_to: Optional[datetime] = Query(default=None),
    service: NotificationService = Depends(get_notification_service),
    current_user: User = Depends(require_permissions("notifications:read")),
) -> ApiResponse[PaginatedNotificationResponse]:
    result = await service.list_user_notifications(
        user_id=current_user.id,
        page=page,
        page_size=page_size,
        status=status,
        channel=channel,
        priority=priority,
        recipient_email=current_user.email,
        category=category,
        read_state=read_state,
        action_required=action_required,
        search=search,
        date_from=date_from,
        date_to=date_to,
    )
    return ApiResponse(
        success=True,
        data=result,
        message=f"Retrieved {len(result.items)} notifications ({result.unread_count} unread).",
        correlation_id=get_correlation_id(),
    )


@router.patch(
    "/{notification_id}/read",
    response_model=ApiResponse[NotificationResponse],
    status_code=status.HTTP_200_OK,
    summary="Mark notification as read",
    description="Updates notification status to READ.",
)
async def mark_notification_read(
    notification_id: uuid.UUID,
    service: NotificationService = Depends(get_notification_service),
    current_user: User = Depends(require_permissions("notifications:read")),
) -> ApiResponse[NotificationResponse]:
    from sqlalchemy import select
    from app.modules.notifications.models import Notification

    existing = (
        await service.repository.session.execute(
            select(Notification).where(Notification.id == notification_id)
        )
    ).scalar_one_or_none()
    if not existing:
        raise EntityNotFoundException("Notification", notification_id)
    await assert_notification_ownership(service.repository.session, current_user, existing)
    notification = await service.mark_as_read(
        notification_id=notification_id,
        user_id=current_user.id,
        recipient_email=current_user.email,
    )
    return ApiResponse(
        success=True,
        data=NotificationResponse.model_validate(notification),
        message="Notification marked as read.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/mark-all-read",
    response_model=ApiResponse[dict],
    status_code=status.HTTP_200_OK,
    summary="Mark all notifications as read",
    description="Marks all unread notifications visible to current user as READ.",
)
async def mark_all_notifications_read(
    service: NotificationService = Depends(get_notification_service),
    current_user: User = Depends(require_permissions("notifications:read")),
) -> ApiResponse[dict]:
    count = await service.mark_all_as_read(user_id=current_user.id, recipient_email=current_user.email)
    return ApiResponse(
        success=True,
        data={"marked_read_count": count},
        message=f"Marked {count} notifications as read.",
        correlation_id=get_correlation_id(),
    )


@router.patch(
    "/{notification_id}/unread",
    response_model=ApiResponse[NotificationResponse],
    status_code=status.HTTP_200_OK,
    summary="Mark notification as unread",
)
async def mark_notification_unread(
    notification_id: uuid.UUID,
    service: NotificationService = Depends(get_notification_service),
    current_user: User = Depends(require_permissions("notifications:read")),
) -> ApiResponse[NotificationResponse]:
    from sqlalchemy import select
    from app.modules.notifications.models import Notification

    existing = (
        await service.repository.session.execute(
            select(Notification).where(Notification.id == notification_id)
        )
    ).scalar_one_or_none()
    if not existing:
        raise EntityNotFoundException("Notification", notification_id)
    await assert_notification_ownership(service.repository.session, current_user, existing)
    notification = await service.mark_as_unread(
        notification_id=notification_id,
        user_id=current_user.id,
        recipient_email=current_user.email,
    )
    return ApiResponse(
        success=True,
        data=NotificationResponse.model_validate(notification),
        message="Notification marked as unread.",
        correlation_id=get_correlation_id(),
    )


@router.patch(
    "/{notification_id}/archive",
    response_model=ApiResponse[NotificationResponse],
    status_code=status.HTTP_200_OK,
    summary="Archive notification",
)
async def archive_notification(
    notification_id: uuid.UUID,
    service: NotificationService = Depends(get_notification_service),
    current_user: User = Depends(require_permissions("notifications:read")),
) -> ApiResponse[NotificationResponse]:
    from sqlalchemy import select
    from app.modules.notifications.models import Notification

    existing = (
        await service.repository.session.execute(
            select(Notification).where(Notification.id == notification_id)
        )
    ).scalar_one_or_none()
    if not existing:
        raise EntityNotFoundException("Notification", notification_id)
    await assert_notification_ownership(service.repository.session, current_user, existing)
    notification = await service.archive_notification(
        notification_id=notification_id,
        user_id=current_user.id,
        recipient_email=current_user.email,
    )
    return ApiResponse(
        success=True,
        data=NotificationResponse.model_validate(notification),
        message="Notification archived.",
        correlation_id=get_correlation_id(),
    )


@router.get(
    "/preferences",
    response_model=ApiResponse[NotificationPreferenceResponse],
    status_code=status.HTTP_200_OK,
    summary="Get user notification preferences",
    description="Retrieves current user's delivery channel settings and minimum priority thresholds.",
)
async def get_preferences(
    service: NotificationService = Depends(get_notification_service),
    current_user: User = Depends(require_permissions("notifications:read")),
) -> ApiResponse[NotificationPreferenceResponse]:
    pref = await service.get_preferences(user_id=current_user.id)
    return ApiResponse(
        success=True,
        data=pref,
        message="Notification preferences retrieved.",
        correlation_id=get_correlation_id(),
    )


@router.put(
    "/preferences",
    response_model=ApiResponse[NotificationPreferenceResponse],
    status_code=status.HTTP_200_OK,
    summary="Update notification preferences",
    description="Configures user's active delivery channels and notification thresholds.",
)
async def update_preferences(
    payload: NotificationPreferenceUpdateRequest,
    service: NotificationService = Depends(get_notification_service),
    current_user: User = Depends(require_permissions("notifications:read")),
) -> ApiResponse[NotificationPreferenceResponse]:
    pref = await service.update_preferences(user_id=current_user.id, request=payload)
    return ApiResponse(
        success=True,
        data=pref,
        message="Notification preferences updated successfully.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/broadcast",
    response_model=ApiResponse[NotificationResponse],
    status_code=status.HTTP_201_CREATED,
    summary="Broadcast operational alert",
    description="Sends a targeted broadcast notification creating independent per-recipient records (System Administrator only).",
)
async def broadcast_alert(
    payload: NotificationCreateRequest,
    service: NotificationService = Depends(get_notification_service),
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[NotificationResponse]:
    notification = await service.broadcast_to_audience(payload, actor_id=current_user.id)
    return ApiResponse(
        success=True,
        data=NotificationResponse.model_validate(notification),
        message="Alert broadcast dispatched successfully.",
        correlation_id=get_correlation_id(),
    )


# =============================================================================
# SMTP Gateway Configuration & Action-Based Email Triggers
# =============================================================================

@router.get(
    "/email-config",
    response_model=ApiResponse[EmailConfigResponse],
    status_code=status.HTTP_200_OK,
    summary="Get SMTP Gateway Configuration",
    description="Returns active SMTP gateway parameters with passwords masked for security.",
)
async def get_email_config(
    service: EmailService = Depends(get_email_service),
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[EmailConfigResponse]:
    config = await service.get_or_create_config()
    resp = EmailConfigResponse(
        id=config.id,
        is_enabled=config.is_enabled,
        delivery_mode=getattr(config, "delivery_mode", "SMTP_GATEWAY"),
        api_provider=getattr(config, "api_provider", "RESEND"),
        api_endpoint=getattr(config, "api_endpoint", None),
        api_key_configured=bool(getattr(config, "api_key", None)),
        fallback_to_in_app=bool(getattr(config, "fallback_to_in_app", True)),
        smtp_host=config.smtp_host,
        smtp_port=config.smtp_port,
        security_protocol=config.security_protocol,
        smtp_username=config.smtp_username,
        smtp_password_configured=bool(config.smtp_password),
        sender_name=config.sender_name,
        sender_email=config.sender_email,
        reply_to_email=config.reply_to_email,
        secondary_enabled=bool(getattr(config, "secondary_enabled", False)),
        secondary_delivery_mode=getattr(config, "secondary_delivery_mode", None),
        secondary_api_provider=getattr(config, "secondary_api_provider", None),
        secondary_api_endpoint=getattr(config, "secondary_api_endpoint", None),
        secondary_api_key_configured=bool(getattr(config, "secondary_api_key", None)),
        secondary_smtp_host=getattr(config, "secondary_smtp_host", None),
        secondary_smtp_port=getattr(config, "secondary_smtp_port", None),
        secondary_security_protocol=getattr(config, "secondary_security_protocol", None),
        secondary_smtp_username=getattr(config, "secondary_smtp_username", None),
        secondary_smtp_password_configured=bool(getattr(config, "secondary_smtp_password", None)),
        provider_health_status=getattr(config, "provider_health_status", "HEALTHY"),
        consecutive_failures=int(getattr(config, "consecutive_failures", 0) or 0),
        circuit_open_until=getattr(config, "circuit_open_until", None),
        last_success_at=getattr(config, "last_success_at", None),
        last_failure_at=getattr(config, "last_failure_at", None),
        last_failure_reason=getattr(config, "last_failure_reason", None),
        rate_limit_per_minute=int(getattr(config, "rate_limit_per_minute", 60) or 60),
        updated_at=config.updated_at,
    )
    return ApiResponse(
        success=True,
        data=resp,
        message="Email gateway configuration retrieved successfully.",
        correlation_id=get_correlation_id(),
    )


@router.put(
    "/email-config",
    response_model=ApiResponse[EmailConfigResponse],
    status_code=status.HTTP_200_OK,
    summary="Update SMTP Gateway Configuration",
    description="Updates SMTP host, port, security protocol, credentials, and sender identities.",
)
async def update_email_config(
    payload: EmailConfigUpdateRequest,
    service: EmailService = Depends(get_email_service),
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[EmailConfigResponse]:
    config = await service.update_config(payload)
    resp = EmailConfigResponse(
        id=config.id,
        is_enabled=config.is_enabled,
        delivery_mode=getattr(config, "delivery_mode", "SMTP_GATEWAY"),
        api_provider=getattr(config, "api_provider", "RESEND"),
        api_endpoint=getattr(config, "api_endpoint", None),
        api_key_configured=bool(getattr(config, "api_key", None)),
        fallback_to_in_app=bool(getattr(config, "fallback_to_in_app", True)),
        smtp_host=config.smtp_host,
        smtp_port=config.smtp_port,
        security_protocol=config.security_protocol,
        smtp_username=config.smtp_username,
        smtp_password_configured=bool(config.smtp_password),
        sender_name=config.sender_name,
        sender_email=config.sender_email,
        reply_to_email=config.reply_to_email,
        secondary_enabled=bool(getattr(config, "secondary_enabled", False)),
        secondary_delivery_mode=getattr(config, "secondary_delivery_mode", None),
        secondary_api_provider=getattr(config, "secondary_api_provider", None),
        secondary_api_endpoint=getattr(config, "secondary_api_endpoint", None),
        secondary_api_key_configured=bool(getattr(config, "secondary_api_key", None)),
        secondary_smtp_host=getattr(config, "secondary_smtp_host", None),
        secondary_smtp_port=getattr(config, "secondary_smtp_port", None),
        secondary_security_protocol=getattr(config, "secondary_security_protocol", None),
        secondary_smtp_username=getattr(config, "secondary_smtp_username", None),
        secondary_smtp_password_configured=bool(getattr(config, "secondary_smtp_password", None)),
        provider_health_status=getattr(config, "provider_health_status", "HEALTHY"),
        consecutive_failures=int(getattr(config, "consecutive_failures", 0) or 0),
        circuit_open_until=getattr(config, "circuit_open_until", None),
        last_success_at=getattr(config, "last_success_at", None),
        last_failure_at=getattr(config, "last_failure_at", None),
        last_failure_reason=getattr(config, "last_failure_reason", None),
        rate_limit_per_minute=int(getattr(config, "rate_limit_per_minute", 60) or 60),
        updated_at=config.updated_at,
    )
    return ApiResponse(
        success=True,
        data=resp,
        message="Email gateway configuration updated successfully.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/email-config/test",
    response_model=ApiResponse[TestEmailResponse],
    status_code=status.HTTP_200_OK,
    summary="Dispatch Diagnostic Test Email",
    description="Executes a live SMTP handshake and dispatches a test probe email to the designated address.",
)
async def test_email_connection(
    payload: SendTestEmailRequest,
    service: EmailService = Depends(get_email_service),
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[TestEmailResponse]:
    result = await service.test_connection(payload)
    return ApiResponse(
        success=result["success"],
        data=TestEmailResponse(**result),
        message=result["message"],
        correlation_id=get_correlation_id(),
    )


@router.get(
    "/action-rules",
    response_model=ApiResponse[List[ActionEmailRuleResponse]],
    status_code=status.HTTP_200_OK,
    summary="List Action-Based Email Dispatch Rules",
    description="Returns all registered operational event triggers, target roles, and email templates.",
)
async def list_action_rules(
    service: EmailService = Depends(get_email_service),
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[List[ActionEmailRuleResponse]]:
    rules = await service.list_action_rules()
    data = [
        ActionEmailRuleResponse(
            id=r.id,
            action_event=r.action_event,
            event_label=r.event_label,
            description=r.description,
            is_active=r.is_active,
            recipient_roles=r.recipient_roles or [],
            custom_emails=r.custom_emails or [],
            subject_template=r.subject_template,
            body_template=r.body_template,
            updated_at=r.updated_at,
        )
        for r in rules
    ]
    return ApiResponse(
        success=True,
        data=data,
        message=f"Retrieved {len(data)} action email rules.",
        correlation_id=get_correlation_id(),
    )


@router.put(
    "/action-rules/{rule_id}",
    response_model=ApiResponse[ActionEmailRuleResponse],
    status_code=status.HTTP_200_OK,
    summary="Update Action-Based Email Rule",
    description="Updates rule activation status, recipient roles, CC list, or templates.",
)
async def update_action_rule(
    rule_id: uuid.UUID,
    payload: ActionEmailRuleUpdateRequest,
    service: EmailService = Depends(get_email_service),
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[ActionEmailRuleResponse]:
    rule = await service.update_action_rule(rule_id=rule_id, payload=payload)
    resp = ActionEmailRuleResponse(
        id=rule.id,
        action_event=rule.action_event,
        event_label=rule.event_label,
        description=rule.description,
        is_active=rule.is_active,
        recipient_roles=rule.recipient_roles or [],
        custom_emails=rule.custom_emails or [],
        subject_template=rule.subject_template,
        body_template=rule.body_template,
        updated_at=rule.updated_at,
    )
    return ApiResponse(
        success=True,
        data=resp,
        message=f"Action rule '{rule.action_event}' updated successfully.",
        correlation_id=get_correlation_id(),
    )


@router.get(
    "/dead-letters",
    response_model=ApiResponse[List[dict]],
    status_code=status.HTTP_200_OK,
    summary="List Notification Dead Letters",
    description="Lists exhausted or permanently failed notification/delivery dead letters for System Administrator review.",
)
async def list_dead_letters(
    replay_status: Optional[str] = Query(None, description="Filter by replay status (PENDING_REVIEW, REPLAYED, REJECTED_STALE, DISCARDED)"),
    limit: int = Query(50, ge=1, le=200),
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[List[dict]]:
    from app.modules.notifications.dead_letter import DeadLetterService

    svc = DeadLetterService(db)
    rows = await svc.list_dead_letters(replay_status=replay_status, limit=limit)
    data = [
        {
            "id": str(r.id),
            "source_type": r.source_type,
            "outbox_id": str(r.outbox_id) if r.outbox_id else None,
            "delivery_id": str(r.delivery_id) if r.delivery_id else None,
            "event_id": str(r.event_id) if r.event_id else None,
            "event_type": r.event_type,
            "failure_reason": r.failure_reason,
            "error_classification": r.error_classification,
            "attempt_count": r.attempt_count,
            "failed_at": r.failed_at.isoformat() if r.failed_at else None,
            "replay_status": r.replay_status,
            "replayed_at": r.replayed_at.isoformat() if r.replayed_at else None,
            "replay_notes": r.replay_notes,
        }
        for r in rows
    ]
    return ApiResponse(
        success=True,
        data=data,
        message=f"Retrieved {len(data)} dead letter record(s).",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/dead-letters/{dead_letter_id}/replay",
    response_model=ApiResponse[dict],
    status_code=status.HTTP_200_OK,
    summary="Replay Notification Dead Letter",
    description="Revalidates recipient authorization and business relevance, then safely re-queues the dead-lettered job.",
)
async def replay_dead_letter(
    dead_letter_id: uuid.UUID,
    notes: Optional[str] = Query(None, max_length=500),
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[dict]:
    from app.modules.notifications.dead_letter import DeadLetterService

    svc = DeadLetterService(db)
    result = await svc.replay_dead_letter(
        dead_letter_id=dead_letter_id,
        actor_id=current_user.id,
        notes=notes,
    )
    return ApiResponse(
        success=True,
        data=result,
        message="Dead letter replay processed.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/ws-ticket",
    response_model=ApiResponse[dict],
    status_code=status.HTTP_200_OK,
    summary="Issue Short-Lived WebSocket Ticket",
    description="Issues a single-use 30-second ticket for authenticating WS /api/v1/ws/notifications without exposing JWTs in URLs.",
)
async def issue_ws_notification_ticket(
    current_user: User = Depends(get_current_user),
) -> ApiResponse[dict]:
    from app.modules.notifications.ws_realtime import TICKET_TTL_SECONDS, ticket_store

    ticket = await ticket_store.issue_ticket(current_user.id)
    return ApiResponse(
        success=True,
        data={
            "ticket": ticket,
            "expires_in": TICKET_TTL_SECONDS,
            "ws_path": "/api/v1/ws/notifications",
        },
        message="WebSocket connection ticket issued.",
        correlation_id=get_correlation_id(),
    )


@router.get(
    "/admin/stats",
    response_model=ApiResponse[dict],
    status_code=status.HTTP_200_OK,
    summary="Notification Admin Dashboard Stats",
)
async def get_admin_notification_stats(
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[dict]:
    from app.modules.notifications.admin_service import NotificationAdminService

    stats = await NotificationAdminService(db).get_dashboard_stats()
    return ApiResponse(success=True, data=stats, message="Admin notification statistics retrieved.", correlation_id=get_correlation_id())


@router.get(
    "/admin/deliveries",
    response_model=ApiResponse[dict],
    status_code=status.HTTP_200_OK,
    summary="List Notification Deliveries & Attempts",
)
async def list_admin_deliveries(
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=100),
    delivery_status: Optional[str] = Query(None),
    channel: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[dict]:
    from app.modules.notifications.admin_service import NotificationAdminService

    res = await NotificationAdminService(db).list_deliveries(
        page=page, page_size=page_size, delivery_status=delivery_status, channel=channel
    )
    return ApiResponse(success=True, data=res, message="Delivery history retrieved.", correlation_id=get_correlation_id())


@router.get(
    "/admin/templates",
    response_model=ApiResponse[List[dict]],
    status_code=status.HTTP_200_OK,
    summary="List Versioned Notification Templates",
)
async def list_admin_templates(
    template_key: Optional[str] = Query(None),
    channel: Optional[str] = Query(None),
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[List[dict]]:
    from app.modules.notifications.templates import NotificationTemplateService

    rows = await NotificationTemplateService(db).list_templates(template_key=template_key, channel=channel)
    data = [
        {
            "id": str(t.id),
            "template_key": t.template_key,
            "channel": t.channel,
            "role_scope": t.role_scope,
            "locale": t.locale,
            "version": t.version,
            "status": t.status,
            "subject_template": t.subject_template,
            "body_template": t.body_template,
            "allowed_variables": t.allowed_variables or [],
            "published_at": t.published_at.isoformat() if t.published_at else None,
            "created_at": t.created_at.isoformat() if t.created_at else None,
        }
        for t in rows
    ]
    return ApiResponse(success=True, data=data, message=f"Retrieved {len(data)} template version(s).", correlation_id=get_correlation_id())


@router.post(
    "/admin/templates",
    response_model=ApiResponse[dict],
    status_code=status.HTTP_201_CREATED,
    summary="Create Draft Notification Template Version",
)
async def create_admin_template(
    payload: Dict[str, Any] = Body(...),
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[dict]:
    from app.modules.notifications.templates import NotificationTemplateService

    tpl = await NotificationTemplateService(db).create_draft(
        template_key=str(payload.get("template_key") or "CUSTOM_TEMPLATE"),
        channel=str(payload.get("channel") or "EMAIL"),
        role_scope=str(payload.get("role_scope") or "ALL"),
        locale=str(payload.get("locale") or "en"),
        subject_template=str(payload.get("subject_template") or ""),
        body_template=str(payload.get("body_template") or ""),
        allowed_variables=payload.get("allowed_variables"),
        actor_id=current_user.id,
    )
    await db.commit()
    return ApiResponse(
        success=True,
        data={"id": str(tpl.id), "template_key": tpl.template_key, "version": tpl.version, "status": tpl.status},
        message="Draft template version created.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/admin/templates/{template_id}/publish",
    response_model=ApiResponse[dict],
    status_code=status.HTTP_200_OK,
    summary="Publish Notification Template Version",
)
async def publish_admin_template(
    template_id: uuid.UUID,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[dict]:
    from app.modules.notifications.templates import NotificationTemplateService

    tpl = await NotificationTemplateService(db).publish_version(template_id)
    await db.commit()
    return ApiResponse(
        success=True,
        data={"id": str(tpl.id), "version": tpl.version, "status": tpl.status},
        message="Template version published.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/admin/templates/{template_id}/restore",
    response_model=ApiResponse[dict],
    status_code=status.HTTP_200_OK,
    summary="Restore Previous Notification Template Version",
)
async def restore_admin_template(
    template_id: uuid.UUID,
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[dict]:
    from app.modules.notifications.templates import NotificationTemplateService

    tpl = await NotificationTemplateService(db).restore_version(template_id, actor_id=current_user.id)
    await db.commit()
    return ApiResponse(
        success=True,
        data={"id": str(tpl.id), "version": tpl.version, "status": tpl.status},
        message="Previous template version restored and published.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/admin/templates/preview",
    response_model=ApiResponse[dict],
    status_code=status.HTTP_200_OK,
    summary="Preview Restricted Template Rendering",
)
async def preview_admin_template(
    payload: Dict[str, Any] = Body(...),
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[dict]:
    from app.modules.notifications.templates import NotificationTemplateService

    rendered = NotificationTemplateService.preview(
        subject_template=str(payload.get("subject_template") or ""),
        body_template=str(payload.get("body_template") or ""),
        variables=dict(payload.get("variables") or {}),
        channel=str(payload.get("channel") or "EMAIL"),
    )
    return ApiResponse(success=True, data=rendered, message="Template preview rendered.", correlation_id=get_correlation_id())


@router.get(
    "/admin/escalation-policies",
    response_model=ApiResponse[List[dict]],
    status_code=status.HTTP_200_OK,
    summary="List SLA Escalation Policies",
)
async def list_escalation_policies(
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[List[dict]]:
    from app.modules.notifications.admin_service import NotificationAdminService

    rows = await NotificationAdminService(db).list_escalation_policies()
    await db.commit()
    data = [
        {
            "id": str(p.id),
            "policy_code": p.policy_code,
            "name": p.name,
            "warning_thresholds": p.warning_thresholds,
            "escalation_roles": p.escalation_roles,
            "reminder_interval_minutes": p.reminder_interval_minutes,
            "channels": p.channels,
            "is_active": p.is_active,
        }
        for p in rows
    ]
    return ApiResponse(success=True, data=data, message="Escalation policies retrieved.", correlation_id=get_correlation_id())


@router.put(
    "/admin/escalation-policies/{policy_id}",
    response_model=ApiResponse[dict],
    status_code=status.HTTP_200_OK,
    summary="Update SLA Escalation Policy",
)
async def update_escalation_policy(
    policy_id: uuid.UUID,
    payload: Dict[str, Any] = Body(...),
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[dict]:
    from app.modules.notifications.admin_service import NotificationAdminService

    pol = await NotificationAdminService(db).update_escalation_policy(policy_id, payload)
    await db.commit()
    return ApiResponse(
        success=True,
        data={"id": str(pol.id), "policy_code": pol.policy_code, "is_active": pol.is_active},
        message="Escalation policy updated.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/admin/broadcast/preview",
    response_model=ApiResponse[dict],
    status_code=status.HTTP_200_OK,
    summary="Preview Broadcast Audience",
)
async def preview_broadcast_audience(
    payload: Dict[str, Any] = Body(...),
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[dict]:
    from app.modules.notifications.admin_service import NotificationAdminService

    users = await NotificationAdminService(db).resolve_broadcast_audience(
        audience_type=str(payload.get("audience_type") or "GLOBAL"),
        target_roles=payload.get("target_roles"),
        carrier_code=payload.get("carrier_code"),
        customer_email=payload.get("customer_email"),
    )
    return ApiResponse(
        success=True,
        data={"recipient_count": len(users), "sample_emails": [u.email for u in users[:10]]},
        message=f"Audience resolves to {len(users)} active user(s).",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/admin/broadcast",
    response_model=ApiResponse[dict],
    status_code=status.HTTP_201_CREATED,
    summary="Create Authorized Operational Broadcast",
)
async def create_admin_broadcast(
    payload: Dict[str, Any] = Body(...),
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[dict]:
    from app.modules.notifications.admin_service import NotificationAdminService

    scheduled_at = datetime.fromisoformat(payload["scheduled_at"]) if payload.get("scheduled_at") else None
    expires_at = datetime.fromisoformat(payload["expires_at"]) if payload.get("expires_at") else None
    res = await NotificationAdminService(db).create_broadcast(
        title=str(payload.get("title") or ""),
        message=str(payload.get("message") or ""),
        priority=str(payload.get("priority") or "MEDIUM"),
        audience_type=str(payload.get("audience_type") or "GLOBAL"),
        target_roles=payload.get("target_roles"),
        carrier_code=payload.get("carrier_code"),
        customer_email=payload.get("customer_email"),
        scheduled_at=scheduled_at,
        expires_at=expires_at,
        actor_id=current_user.id,
    )
    await db.commit()
    return ApiResponse(success=True, data=res, message="Broadcast announcement processed.", correlation_id=get_correlation_id())


@router.post(
    "/callbacks/{provider}",
    response_model=ApiResponse[dict],
    status_code=status.HTTP_200_OK,
    summary="Provider Delivery Status Callback",
)
async def receive_provider_callback(
    provider: str,
    request: Request,
    x_webhook_signature: Optional[str] = Header(default=None, alias="X-Webhook-Signature"),
    db: AsyncSession = Depends(get_db_session),
) -> ApiResponse[dict]:
    from app.modules.notifications.callbacks import DeliveryCallbackService

    raw_body = await request.body()
    payload = await request.json()
    res = await DeliveryCallbackService(db).process_callback(
        provider=provider,
        payload=payload if isinstance(payload, dict) else {},
        raw_body=raw_body,
        signature_header=x_webhook_signature,
    )
    await db.commit()
    return ApiResponse(success=True, data=res, message="Delivery callback processed.", correlation_id=get_correlation_id())


@router.get(
    "/metrics",
    summary="Prometheus Operational Metrics",
    description="Exposes Prometheus-compatible notification operational metrics for System Administrators.",
)
async def get_notification_metrics(
    db: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_roles("System Administrator")),
):
    from fastapi.responses import PlainTextResponse
    from app.modules.notifications.observability import collect_prometheus_metrics

    text_body = await collect_prometheus_metrics(db)
    return PlainTextResponse(content=text_body, media_type="text/plain; version=0.0.4")

