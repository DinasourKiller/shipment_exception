"""Notification Administration Service: Dashboard Stats, Delivery History, Broadcasts & Escalation Policies."""

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.domain_events import DomainEvent
from app.core.exceptions import EntityNotFoundException, ValidationException
from app.core.object_auth import get_carrier_identity_tokens
from app.modules.authentication.models import User
from app.modules.notifications.models import (
    DeadLetterStatus,
    DeliveryLifecycleStatus,
    Notification,
    NotificationChannel,
    NotificationDeadLetter,
    NotificationDelivery,
    NotificationPriority,
    NotificationRecipient,
    NotificationStatus,
    RecipientReadState,
    SLAEscalationPolicy,
)
from app.modules.notifications.outbox import enqueue_domain_event
from app.modules.roles.models import Role


class NotificationAdminService:
    """Provides System Administrator metrics, delivery inspection, broadcasts, and escalation config."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_dashboard_stats(self) -> Dict[str, Any]:
        total_notifications = (await self.session.execute(select(func.count(Notification.id)))).scalar() or 0

        async def _count_delivery_statuses(statuses: List[str]) -> int:
            return int(
                (
                    await self.session.execute(
                        select(func.count(NotificationDelivery.id)).where(
                            NotificationDelivery.delivery_status.in_(statuses)
                        )
                    )
                ).scalar()
                or 0
            )

        pending = await _count_delivery_statuses([DeliveryLifecycleStatus.QUEUED.value, DeliveryLifecycleStatus.PROCESSING.value])
        accepted = await _count_delivery_statuses([DeliveryLifecycleStatus.ACCEPTED.value])
        confirmed = await _count_delivery_statuses([DeliveryLifecycleStatus.DELIVERED.value])
        failed = await _count_delivery_statuses([DeliveryLifecycleStatus.FAILED.value, DeliveryLifecycleStatus.BOUNCED.value])
        suppressed = await _count_delivery_statuses([DeliveryLifecycleStatus.SUPPRESSED.value])
        retry_queue = await _count_delivery_statuses([DeliveryLifecycleStatus.RETRY_SCHEDULED.value])
        dead_letters = int(
            (
                await self.session.execute(
                    select(func.count(NotificationDeadLetter.id)).where(
                        NotificationDeadLetter.replay_status == DeadLetterStatus.PENDING_REVIEW.value
                    )
                )
            ).scalar()
            or 0
        )

        attempted = accepted + confirmed + failed
        success_rate = round(((accepted + confirmed) / attempted) * 100.0, 2) if attempted > 0 else 100.0

        return {
            "total_notifications": int(total_notifications),
            "pending_delivery_jobs": pending,
            "accepted_deliveries": accepted,
            "confirmed_deliveries": confirmed,
            "failed_deliveries": failed,
            "suppressed_deliveries": suppressed,
            "retry_queue_count": retry_queue,
            "dead_letter_count": dead_letters,
            "delivery_success_rate_pct": success_rate,
        }

    async def list_deliveries(
        self,
        page: int = 1,
        page_size: int = 25,
        delivery_status: Optional[str] = None,
        channel: Optional[str] = None,
    ) -> Dict[str, Any]:
        stmt = select(NotificationDelivery).order_by(NotificationDelivery.created_at.desc())
        if delivery_status:
            stmt = stmt.where(NotificationDelivery.delivery_status == delivery_status.upper())
        if channel:
            stmt = stmt.where(NotificationDelivery.channel == channel.upper())

        total = int((await self.session.execute(select(func.count()).select_from(stmt.subquery()))).scalar() or 0)
        rows = list(
            (await self.session.execute(stmt.offset((page - 1) * page_size).limit(page_size))).scalars().all()
        )
        items = [
            {
                "id": str(d.id),
                "notification_id": str(d.notification_id),
                "channel": d.channel,
                "provider": d.provider,
                "external_destination": d.external_destination,
                "delivery_status": d.delivery_status,
                "provider_message_id": d.provider_message_id,
                "attempt_count": d.attempt_count,
                "next_retry_at": d.next_retry_at.isoformat() if d.next_retry_at else None,
                "accepted_at": d.accepted_at.isoformat() if d.accepted_at else None,
                "delivered_at": d.delivered_at.isoformat() if d.delivered_at else None,
                "failure_reason": d.failure_reason,
                "attempts": [
                    {
                        "attempt_number": a.attempt_number,
                        "provider": a.provider,
                        "response_status": a.response_status,
                        "error_classification": a.error_classification,
                        "processing_duration_ms": a.processing_duration_ms,
                        "attempted_at": a.attempted_at.isoformat() if a.attempted_at else None,
                    }
                    for a in (d.attempts or [])
                ],
            }
            for d in rows
        ]
        return {"items": items, "total": total, "page": page, "page_size": page_size}

    async def resolve_broadcast_audience(
        self,
        audience_type: str,
        target_roles: Optional[List[str]] = None,
        carrier_code: Optional[str] = None,
        customer_email: Optional[str] = None,
    ) -> List[User]:
        aud = (audience_type or "GLOBAL").strip().upper()
        if aud == "GLOBAL":
            stmt = select(User).where(User.is_active.is_(True))
            return list((await self.session.execute(stmt)).scalars().all())
        if aud == "ROLE":
            roles = [r.strip() for r in (target_roles or []) if r.strip()]
            if not roles:
                return []
            stmt = (
                select(User)
                .join(User.roles)
                .where(User.is_active.is_(True), Role.name.in_(roles))
                .distinct()
            )
            return list((await self.session.execute(stmt)).scalars().all())
        if aud == "CARRIER" and carrier_code:
            code_norm = carrier_code.strip().lower()
            carrier_users = list(
                (
                    await self.session.execute(
                        select(User).join(User.roles).where(User.is_active.is_(True), Role.name == "Carrier").distinct()
                    )
                )
                .scalars()
                .all()
            )
            matched: List[User] = []
            for cu in carrier_users:
                tokens = await get_carrier_identity_tokens(self.session, cu)
                if code_norm in tokens:
                    matched.append(cu)
            return matched
        if aud == "CUSTOMER" and customer_email:
            clean = customer_email.strip().lower()
            stmt = select(User).where(User.is_active.is_(True), func.lower(func.trim(User.email)) == clean)
            return list((await self.session.execute(stmt)).scalars().all())
        return []

    async def create_broadcast(
        self,
        *,
        title: str,
        message: str,
        priority: str = "MEDIUM",
        audience_type: str = "GLOBAL",
        target_roles: Optional[List[str]] = None,
        carrier_code: Optional[str] = None,
        customer_email: Optional[str] = None,
        scheduled_at: Optional[datetime] = None,
        expires_at: Optional[datetime] = None,
        actor_id: Optional[uuid.UUID] = None,
    ) -> Dict[str, Any]:
        recipients = await self.resolve_broadcast_audience(
            audience_type=audience_type,
            target_roles=target_roles,
            carrier_code=carrier_code,
            customer_email=customer_email,
        )
        if not recipients:
            raise ValidationException("No active authorized recipients matched the broadcast audience.")

        now = datetime.now(timezone.utc)
        if scheduled_at and scheduled_at > now:
            outbox = await enqueue_domain_event(
                self.session,
                DomainEvent(
                    event_type="ADMIN_SCHEDULED_BROADCAST",
                    source_module="notifications.admin",
                    aggregate_type="BROADCAST",
                    aggregate_id=uuid.uuid4(),
                    actor_id=actor_id,
                    payload={
                        "title": title.strip(),
                        "message": message.strip(),
                        "priority": priority.upper(),
                        "audience_type": audience_type.upper(),
                        "recipient_user_ids": [str(u.id) for u in recipients],
                        "expires_at": expires_at.isoformat() if expires_at else None,
                    },
                ),
                available_at=scheduled_at,
            )
            return {"scheduled": True, "outbox_id": str(outbox.id), "recipient_count": len(recipients)}

        notif = Notification(
            id=uuid.uuid4(),
            recipient_id=None,
            recipient_email=None,
            channel=NotificationChannel.IN_APP.value,
            priority=priority.upper() if priority.upper() in {"LOW", "MEDIUM", "HIGH", "URGENT"} else NotificationPriority.MEDIUM.value,
            title=title.strip()[:255],
            message=message.strip(),
            status=NotificationStatus.SENT.value,
            source_event_ref="ADMIN_BROADCAST",
            category="BROADCAST",
            expires_at=expires_at,
            metadata_payload={
                "broadcast": True,
                "audience_type": audience_type.upper(),
                "broadcast_by": str(actor_id) if actor_id else None,
            },
            sent_at=now,
        )
        self.session.add(notif)
        await self.session.flush()

        for u in recipients:
            self.session.add(
                NotificationRecipient(
                    id=uuid.uuid4(),
                    notification_id=notif.id,
                    recipient_user_id=u.id,
                    audience_type=audience_type.upper(),
                    read_state=RecipientReadState.UNREAD.value,
                )
            )
        await self.session.flush()
        from app.modules.notifications.observability import record_notification_audit

        await record_notification_audit(
            self.session,
            action="BROADCAST_CREATED",
            resource_type="NOTIFICATION_BROADCAST",
            resource_id=str(notif.id),
            actor_id=actor_id,
            summary={"audience_type": audience_type.upper(), "recipient_count": len(recipients)},
        )
        return {"scheduled": False, "notification_id": str(notif.id), "recipient_count": len(recipients)}

    async def list_escalation_policies(self) -> List[SLAEscalationPolicy]:
        rows = list((await self.session.execute(select(SLAEscalationPolicy).order_by(SLAEscalationPolicy.policy_code.asc()))).scalars().all())
        if not rows:
            default_policy = SLAEscalationPolicy(
                id=uuid.uuid4(),
                policy_code="DEFAULT_SLA_ESCALATION",
                name="Default Contractual SLA Escalation Policy",
                warning_thresholds=[50, 75, 90, 100, 125],
                escalation_roles=["System Administrator", "Control Tower Analyst", "Carrier"],
                reminder_interval_minutes=30,
                channels=["EMAIL", "IN_APP"],
                is_active=True,
            )
            self.session.add(default_policy)
            await self.session.flush()
            return [default_policy]
        return rows

    async def update_escalation_policy(
        self,
        policy_id: uuid.UUID,
        payload: Dict[str, Any],
    ) -> SLAEscalationPolicy:
        pol = (
            await self.session.execute(
                select(SLAEscalationPolicy).where(SLAEscalationPolicy.id == policy_id)
            )
        ).scalar_one_or_none()
        if pol is None:
            raise EntityNotFoundException("SLAEscalationPolicy", policy_id)
        for field in ("name", "warning_thresholds", "escalation_roles", "reminder_interval_minutes", "channels", "is_active"):
            if field in payload and payload[field] is not None:
                setattr(pol, field, payload[field])
        await self.session.flush()
        return pol
