"""Notification & Alerting API Endpoints.

Provides REST endpoints for user notification feeds, mark-as-read operations,
channel delivery preferences, and manual operational broadcasts with RBAC authorization.
"""

import uuid
from typing import List, Optional
from fastapi import APIRouter, Depends, Query, status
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
    notification = await service.mark_as_read(notification_id=notification_id, user_id=current_user.id)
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
    count = await service.mark_all_as_read(user_id=current_user.id)
    return ApiResponse(
        success=True,
        data={"marked_read_count": count},
        message=f"Marked {count} notifications as read.",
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
    description="Sends a broadcast notification to all control tower operators.",
)
async def broadcast_alert(
    payload: NotificationCreateRequest,
    service: NotificationService = Depends(get_notification_service),
    _: User = Depends(require_permissions("exceptions:manage")),
) -> ApiResponse[NotificationResponse]:
    notification = await service.send_notification(payload)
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
        smtp_host=config.smtp_host,
        smtp_port=config.smtp_port,
        security_protocol=config.security_protocol,
        smtp_username=config.smtp_username,
        smtp_password_configured=bool(config.smtp_password),
        sender_name=config.sender_name,
        sender_email=config.sender_email,
        reply_to_email=config.reply_to_email,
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
        smtp_host=config.smtp_host,
        smtp_port=config.smtp_port,
        security_protocol=config.security_protocol,
        smtp_username=config.smtp_username,
        smtp_password_configured=bool(config.smtp_password),
        sender_name=config.sender_name,
        sender_email=config.sender_email,
        reply_to_email=config.reply_to_email,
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

