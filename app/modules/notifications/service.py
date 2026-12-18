"""Notification & Alerting Engine Service.

Orchestrates multi-channel alert delivery (in-app, email, webhook), user preference filtering,
automated operational trigger hooks for exceptions, and mark-as-read tracking.
"""

import math
import uuid
from datetime import datetime, timezone
from typing import List, Optional, Tuple
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import EntityNotFoundException, ValidationException
from app.core.logging import get_logger
from app.modules.notifications.models import (
    DeliveryLifecycleStatus,
    Notification,
    NotificationChannel,
    NotificationDelivery,
    NotificationDeliveryAttempt,
    NotificationPreference,
    NotificationPriority,
    NotificationRecipient,
    NotificationStatus,
    RecipientReadState,
)
from app.modules.notifications.repository import NotificationRepository
from app.modules.notifications.schemas import (
    NotificationCreateRequest,
    NotificationPreferenceResponse,
    NotificationPreferenceUpdateRequest,
    NotificationResponse,
    PaginatedNotificationResponse,
)

logger = get_logger("control_tower.notifications.service")


class NotificationService:
    """Core domain service for notification dispatching and alert lifecycle management."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repository = NotificationRepository(session)

    async def send_notification(self, request: NotificationCreateRequest) -> Notification:
        """Dispatches an operational notification enforcing recipient channel and priority preferences."""
        suppressed_reason: Optional[str] = None
        if request.recipient_id:
            pref = await self.repository.get_or_create_preference(request.recipient_id)
            prio_rank = {"LOW": 1, "MEDIUM": 2, "HIGH": 3, "URGENT": 4}
            req_rank = prio_rank.get(request.priority.value, 2)
            min_rank = prio_rank.get(str(pref.min_priority or "LOW").upper(), 1)

            if req_rank < min_rank:
                suppressed_reason = f"Below user minimum priority ({pref.min_priority})"
            elif request.channel == NotificationChannel.IN_APP and not pref.in_app_enabled:
                suppressed_reason = "In-app notifications disabled by user preference"
            elif request.channel == NotificationChannel.EMAIL and not pref.email_enabled:
                suppressed_reason = "Email notifications disabled by user preference"
            elif request.channel == NotificationChannel.WEBHOOK and not pref.webhook_enabled:
                suppressed_reason = "Webhook notifications disabled by user preference"

        meta = dict(request.metadata_payload or {})
        if suppressed_reason:
            meta["suppressed_by_preference"] = suppressed_reason

        notification = Notification(
            id=uuid.uuid4(),
            recipient_id=request.recipient_id,
            recipient_email=request.recipient_email,
            channel=request.channel.value,
            priority=request.priority.value,
            title=request.title.strip(),
            message=request.message.strip(),
            status=NotificationStatus.FAILED.value if suppressed_reason else NotificationStatus.SENT.value,
            entity_type=request.entity_type,
            entity_id=request.entity_id,
            source_event_ref=request.source_event_ref,
            category=request.category,
            action_url=request.action_url,
            action_required=request.action_required,
            expires_at=request.expires_at,
            metadata_payload=meta,
            sent_at=datetime.now(timezone.utc),
        )

        saved = await self.repository.create(notification)

        rec_row: Optional[NotificationRecipient] = None
        if request.recipient_id:
            rec_row = NotificationRecipient(
                id=uuid.uuid4(),
                notification_id=saved.id,
                recipient_user_id=request.recipient_id,
                audience_type="DIRECT",
                read_state=RecipientReadState.UNREAD.value,
            )
            self.session.add(rec_row)
            await self.session.flush()

        if rec_row or request.recipient_email:
            deliv_status = (
                DeliveryLifecycleStatus.SUPPRESSED.value
                if suppressed_reason
                else (
                    DeliveryLifecycleStatus.DELIVERED.value
                    if request.channel == NotificationChannel.IN_APP
                    else DeliveryLifecycleStatus.QUEUED.value
                )
            )
            delivery = NotificationDelivery(
                id=uuid.uuid4(),
                notification_id=saved.id,
                notification_recipient_id=rec_row.id if rec_row else None,
                external_destination=request.recipient_email,
                channel=request.channel.value,
                provider="IN_APP" if request.channel == NotificationChannel.IN_APP else request.channel.value,
                delivery_status=deliv_status,
                attempt_count=1 if request.channel == NotificationChannel.IN_APP else 0,
                accepted_at=datetime.now(timezone.utc) if not suppressed_reason else None,
                delivered_at=datetime.now(timezone.utc) if (not suppressed_reason and request.channel == NotificationChannel.IN_APP) else None,
                failure_reason=suppressed_reason,
            )
            self.session.add(delivery)
            await self.session.flush()

        logger.info(
            "Dispatched notification %s: [%s] '%s' -> %s",
            saved.id,
            saved.priority,
            saved.title,
            saved.recipient_id or "UNASSIGNED",
        )
        return saved

    async def broadcast_to_audience(
        self,
        request: NotificationCreateRequest,
        actor_id: Optional[uuid.UUID] = None,
    ) -> Notification:
        """Create ONE shared Notification content record and independent per-recipient NotificationRecipient/Delivery rows."""
        from sqlalchemy import select
        from app.modules.authentication.models import User
        from app.modules.roles.models import Role, user_roles

        target_roles = [
            str(r).strip()
            for r in (request.metadata_payload or {}).get("target_roles", [])
            if str(r).strip()
        ]
        if target_roles:
            stmt = (
                select(User)
                .join(user_roles, User.id == user_roles.c.user_id)
                .join(Role, Role.id == user_roles.c.role_id)
                .where(User.is_active.is_(True), Role.name.in_(target_roles))
                .distinct()
            )
        else:
            stmt = select(User).where(User.is_active.is_(True))

        recipients = list((await self.session.execute(stmt)).scalars().all())
        if not recipients:
            raise ValidationException("No active users matched the broadcast audience.")

        base_meta = dict(request.metadata_payload or {})
        base_meta["broadcast"] = True
        if actor_id:
            base_meta["broadcast_by"] = str(actor_id)

        shared_notif = Notification(
            id=uuid.uuid4(),
            recipient_id=None,
            recipient_email=None,
            channel=request.channel.value,
            priority=request.priority.value,
            title=request.title.strip(),
            message=request.message.strip(),
            status=NotificationStatus.SENT.value,
            entity_type=request.entity_type,
            entity_id=request.entity_id,
            source_event_ref=request.source_event_ref or "ADMIN_BROADCAST",
            category=request.category or "BROADCAST",
            action_url=request.action_url,
            action_required=request.action_required,
            expires_at=request.expires_at,
            metadata_payload=base_meta,
            sent_at=datetime.now(timezone.utc),
        )
        saved = await self.repository.create(shared_notif)

        prio_rank = {"LOW": 1, "MEDIUM": 2, "HIGH": 3, "URGENT": 4}
        req_rank = prio_rank.get(request.priority.value, 2)
        now = datetime.now(timezone.utc)

        for user in recipients:
            pref = await self.repository.get_or_create_preference(user.id)
            min_rank = prio_rank.get(str(pref.min_priority or "LOW").upper(), 1)
            suppressed = req_rank < min_rank or (request.channel == NotificationChannel.IN_APP and not pref.in_app_enabled)

            rec = NotificationRecipient(
                id=uuid.uuid4(),
                notification_id=saved.id,
                recipient_user_id=user.id,
                audience_type="ROLE" if target_roles else "BROADCAST",
                read_state=RecipientReadState.UNREAD.value,
            )
            self.session.add(rec)
            await self.session.flush()

            deliv = NotificationDelivery(
                id=uuid.uuid4(),
                notification_id=saved.id,
                notification_recipient_id=rec.id,
                external_destination=user.email,
                channel=request.channel.value,
                provider="IN_APP",
                delivery_status=DeliveryLifecycleStatus.SUPPRESSED.value if suppressed else DeliveryLifecycleStatus.DELIVERED.value,
                attempt_count=1,
                accepted_at=None if suppressed else now,
                delivered_at=None if suppressed else now,
                failure_reason="Suppressed by user preference" if suppressed else None,
            )
            self.session.add(deliv)

        await self.session.flush()
        return saved

    async def trigger_exception_alert(
        self,
        exception_id: uuid.UUID,
        title: str,
        severity: str,
        shipment_ref: Optional[str] = None,
        recipient_id: Optional[uuid.UUID] = None,
    ) -> Notification:
        """Automated trigger when a critical or high exception is logged."""
        priority_map = {
            "CRITICAL": NotificationPriority.URGENT,
            "HIGH": NotificationPriority.HIGH,
            "MEDIUM": NotificationPriority.MEDIUM,
            "LOW": NotificationPriority.LOW,
        }
        priority = priority_map.get(severity, NotificationPriority.MEDIUM)

        ref_str = f" on shipment {shipment_ref}" if shipment_ref else ""
        return await self.send_notification(
            NotificationCreateRequest(
                recipient_id=recipient_id,
                channel=NotificationChannel.IN_APP,
                priority=priority,
                title=f"🚨 New Exception: {title}",
                message=f"Disruption detected{ref_str}. Urgency: {severity}.",
                entity_type="EXCEPTION",
                entity_id=exception_id,
                metadata_payload={"severity": severity, "shipment_ref": shipment_ref},
            )
        )

    async def trigger_sla_breach_alert(
        self,
        exception_id: uuid.UUID,
        title: str,
        shipment_ref: Optional[str] = None,
        recipient_id: Optional[uuid.UUID] = None,
    ) -> Notification:
        """Automated trigger when an exception breaches resolution SLA."""
        return await self.send_notification(
            NotificationCreateRequest(
                recipient_id=recipient_id,
                channel=NotificationChannel.IN_APP,
                priority=NotificationPriority.URGENT,
                title=f"⚠️ SLA BREACH: {title}",
                message=f"Guaranteed resolution SLA expired for exception on {shipment_ref or 'shipment'}. Escalation required.",
                entity_type="EXCEPTION",
                entity_id=exception_id,
                metadata_payload={"sla_breached": True, "shipment_ref": shipment_ref},
            )
        )

    async def trigger_impact_escalation_alert(
        self,
        exception_id: uuid.UUID,
        composite_score: float,
        financial_impact: float,
        recipient_id: Optional[uuid.UUID] = None,
    ) -> Notification:
        """Automated trigger when Phase 10 auto-escalates an exception."""
        return await self.send_notification(
            NotificationCreateRequest(
                recipient_id=recipient_id,
                channel=NotificationChannel.IN_APP,
                priority=NotificationPriority.URGENT,
                title=f"⚡ Auto-Escalation: Risk Score {composite_score:.1f}/100",
                message=f"Critical exposure detected: Total financial impact estimated at ${financial_impact:,.2f}.",
                entity_type="EXCEPTION",
                entity_id=exception_id,
                metadata_payload={"composite_score": composite_score, "financial_impact": financial_impact},
            )
        )

    async def trigger_recovery_dispatch_alert(
        self,
        plan_id: uuid.UUID,
        exception_id: uuid.UUID,
        carrier_name: str,
        driver_name: str,
        vehicle_plate: str,
        recipient_id: Optional[uuid.UUID] = None,
    ) -> Notification:
        """Automated trigger when Phase 11 dispatches recovery resources."""
        return await self.send_notification(
            NotificationCreateRequest(
                recipient_id=recipient_id,
                channel=NotificationChannel.IN_APP,
                priority=NotificationPriority.HIGH,
                title="🚚 Recovery Resources Dispatched",
                message=f"{carrier_name} dispatched driver {driver_name} (Plate: {vehicle_plate}).",
                entity_type="RECOVERY",
                entity_id=plan_id,
                metadata_payload={"exception_id": str(exception_id), "driver": driver_name, "plate": vehicle_plate},
            )
        )

    async def list_user_notifications(
        self,
        user_id: uuid.UUID,
        page: int = 1,
        page_size: int = 20,
        status: Optional[str] = None,
        channel: Optional[str] = None,
        priority: Optional[str] = None,
        recipient_email: Optional[str] = None,
        category: Optional[str] = None,
        read_state: Optional[str] = None,
        action_required: Optional[bool] = None,
        search: Optional[str] = None,
        date_from: Optional[datetime] = None,
        date_to: Optional[datetime] = None,
    ) -> PaginatedNotificationResponse:
        """Retrieve paginated notification feed for user with search, filters, and unread counter."""
        items, total, unread_count = await self.repository.list_for_user(
            user_id=user_id,
            page=page,
            page_size=page_size,
            status=status,
            channel=channel,
            priority=priority,
            recipient_email=recipient_email,
            category=category,
            read_state=read_state,
            action_required=action_required,
            search=search,
            date_from=date_from,
            date_to=date_to,
        )
        total_pages = math.ceil(total / page_size) if total > 0 else 0
        resp_items: List[NotificationResponse] = []
        for n in items:
            dto = NotificationResponse.model_validate(n)
            rec_match = next((r for r in (getattr(n, "recipients", None) or []) if r.recipient_user_id == user_id), None)
            if rec_match:
                dto.read_state = rec_match.read_state
                dto.read_at = rec_match.read_at or dto.read_at
                if rec_match.read_state == RecipientReadState.READ.value:
                    dto.status = NotificationStatus.READ.value
            else:
                dto.read_state = RecipientReadState.READ.value if n.status == NotificationStatus.READ.value else RecipientReadState.UNREAD.value
            deliv_match = next(
                (d for d in (getattr(n, "deliveries", None) or []) if (rec_match and d.notification_recipient_id == rec_match.id)),
                (getattr(n, "deliveries", None) or [None])[0],
            )
            if deliv_match:
                dto.delivery_status = deliv_match.delivery_status
            resp_items.append(dto)

        return PaginatedNotificationResponse(
            items=resp_items,
            total=total,
            unread_count=unread_count,
            page=page,
            page_size=page_size,
            total_pages=total_pages,
        )

    async def mark_as_read(
        self,
        notification_id: uuid.UUID,
        user_id: uuid.UUID,
        recipient_email: Optional[str] = None,
    ) -> Notification:
        """Mark a notification as read."""
        notification = await self.repository.mark_as_read(
            notification_id,
            user_id=user_id,
            recipient_email=recipient_email,
        )
        if not notification:
            raise EntityNotFoundException("Notification", notification_id)

        try:
            from app.modules.notifications.ws_realtime import notification_pubsub

            _, _, unread_count = await self.repository.list_for_user(
                user_id=user_id, page=1, page_size=1, recipient_email=recipient_email
            )
            await notification_pubsub.publish_user_event(
                user_id,
                "notification.read",
                {
                    "id": str(notification.id),
                    "read_at": (notification.read_at or datetime.now(timezone.utc)).isoformat(),
                    "unread_count": unread_count,
                },
            )
            await notification_pubsub.publish_user_event(
                user_id,
                "notification.unread_count",
                {"unread_count": unread_count},
            )
        except Exception:
            pass

        return notification

    async def mark_all_as_read(self, user_id: uuid.UUID, recipient_email: Optional[str] = None) -> int:
        """Mark all unread notifications for a user as read."""
        updated_count = await self.repository.mark_all_as_read(user_id=user_id, recipient_email=recipient_email)
        try:
            from app.modules.notifications.ws_realtime import notification_pubsub

            await notification_pubsub.publish_user_event(
                user_id,
                "notification.unread_count",
                {"unread_count": 0, "all_read": True},
            )
        except Exception:
            pass
        return updated_count

    async def mark_as_unread(
        self,
        notification_id: uuid.UUID,
        user_id: uuid.UUID,
        recipient_email: Optional[str] = None,
    ) -> Notification:
        """Mark a notification as UNREAD."""
        notification = await self.repository.set_recipient_read_state(
            notification_id, user_id, RecipientReadState.UNREAD.value, recipient_email
        )
        if not notification:
            raise EntityNotFoundException("Notification", notification_id)
        try:
            from app.modules.notifications.ws_realtime import notification_pubsub

            _, _, unread_count = await self.repository.list_for_user(
                user_id=user_id, page=1, page_size=1, recipient_email=recipient_email
            )
            await notification_pubsub.publish_user_event(
                user_id, "notification.unread", {"id": str(notification.id), "unread_count": unread_count}
            )
        except Exception:
            pass
        return notification

    async def archive_notification(
        self,
        notification_id: uuid.UUID,
        user_id: uuid.UUID,
        recipient_email: Optional[str] = None,
    ) -> Notification:
        """Archive a notification for the current user."""
        notification = await self.repository.set_recipient_read_state(
            notification_id, user_id, RecipientReadState.ARCHIVED.value, recipient_email
        )
        if not notification:
            raise EntityNotFoundException("Notification", notification_id)
        try:
            from app.modules.notifications.ws_realtime import notification_pubsub

            _, _, unread_count = await self.repository.list_for_user(
                user_id=user_id, page=1, page_size=1, recipient_email=recipient_email
            )
            await notification_pubsub.publish_user_event(
                user_id, "notification.archived", {"id": str(notification.id), "unread_count": unread_count}
            )
        except Exception:
            pass
        return notification

    async def get_preferences(self, user_id: uuid.UUID) -> NotificationPreferenceResponse:
        """Get user delivery preferences."""
        pref = await self.repository.get_or_create_preference(user_id)
        return NotificationPreferenceResponse.model_validate(pref)

    async def update_preferences(
        self,
        user_id: uuid.UUID,
        request: NotificationPreferenceUpdateRequest,
    ) -> NotificationPreferenceResponse:
        """Update user delivery channel settings."""
        pref = await self.repository.get_or_create_preference(user_id)

        if request.in_app_enabled is not None:
            pref.in_app_enabled = request.in_app_enabled
        if request.email_enabled is not None:
            pref.email_enabled = request.email_enabled
        if request.webhook_enabled is not None:
            pref.webhook_enabled = request.webhook_enabled
        if request.webhook_url is not None:
            pref.webhook_url = request.webhook_url
        if request.min_priority is not None:
            pref.min_priority = request.min_priority.value
        if request.category_preferences is not None:
            pref.category_preferences = dict(request.category_preferences)
        if request.quiet_hours_enabled is not None:
            pref.quiet_hours_enabled = request.quiet_hours_enabled
        if request.quiet_hours_start is not None:
            pref.quiet_hours_start = request.quiet_hours_start
        if request.quiet_hours_end is not None:
            pref.quiet_hours_end = request.quiet_hours_end
        if request.timezone is not None:
            pref.timezone = request.timezone
        if request.delivery_frequency is not None:
            pref.delivery_frequency = request.delivery_frequency

        updated = await self.repository.update_preference(pref)
        return NotificationPreferenceResponse.model_validate(updated)
