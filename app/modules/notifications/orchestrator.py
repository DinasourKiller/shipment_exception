"""Centralized Notification Orchestrator for Event-Driven Notifications.

Implements extensible stages:
1. Obsolete event & ETA-threshold suppression
2. Scoped recipient resolution (RecipientResolutionEngine)
3. Rule & priority evaluation (DEFAULT_ROUTING_TABLE + ActionEmailRule)
4. Cooldown & notification-fatigue deduplication
5. User preference evaluation (channel + min_priority)
6. Audience-specific content generation (with strict Customer redaction)
7. Database-backed idempotency (<event_id>:<recipient_key>:<channel>)
8. Persistence of Notification, NotificationRecipient, and NotificationDelivery
"""

import hashlib
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional, Tuple
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.core.domain_events import DomainEvent
from app.core.logging import get_logger
from app.modules.notifications.models import (
    DeliveryLifecycleStatus,
    Notification,
    NotificationChannel,
    NotificationDelivery,
    NotificationDigestItem,
    NotificationPreference,
    NotificationRecipient,
    NotificationStatus,
    RecipientReadState,
)
from app.modules.notifications.repository import NotificationRepository
from app.modules.notifications.routing import (
    build_audience_content,
    RecipientResolutionEngine,
    ResolvedRecipient,
    RoutePolicy,
)

logger = get_logger("control_tower.notifications.orchestrator")

def sanitize_action_url(url: Optional[str]) -> Optional[str]:
    """Allow only trusted internal relative paths (e.g., /exceptions/123) to prevent open redirects."""
    if not url or not isinstance(url, str):
        return None
    cleaned = url.strip()
    if cleaned.startswith("/") and not cleaned.startswith("//"):
        return cleaned[:500]
    return None


PRIORITY_RANK: Dict[str, int] = {
    "LOW": 1,
    "MEDIUM": 2,
    "HIGH": 3,
    "URGENT": 4,
}

NON_SUPPRESSIBLE_EVENTS = frozenset(
    {
        "EXCEPTION_ESCALATED",
        "EXCEPTION_REOPENED",
        "EXCEPTION_SEVERITY_CHANGED",
        "SLA_BREACHED",
        "EXCEPTION_CRITICAL",
    }
)

# Explicitly configured mandatory operational policies (auditable, independent of raw priority)
MANDATORY_POLICY_EVENTS = frozenset(
    {
        "SLA_BREACHED",
        "SLA_RESPONSE_BREACHED",
        "SLA_RESOLUTION_BREACHED",
        "SLA_ESCALATED",
    }
)


def is_within_quiet_hours(pref: NotificationPreference, now_utc: Optional[datetime] = None) -> bool:
    """Evaluate whether current local time for user falls inside configured quiet hours."""
    if not getattr(pref, "quiet_hours_enabled", False):
        return False
    start_str = getattr(pref, "quiet_hours_start", None) or "22:00"
    end_str = getattr(pref, "quiet_hours_end", None) or "07:00"
    try:
        sh, sm = [int(x) for x in start_str.split(":")]
        eh, em = [int(x) for x in end_str.split(":")]
        tz = ZoneInfo(getattr(pref, "timezone", None) or "UTC")
    except Exception:
        return False
    local_now = (now_utc or datetime.now(timezone.utc)).astimezone(tz)
    cur_mins = local_now.hour * 60 + local_now.minute
    start_mins = sh * 60 + sm
    end_mins = eh * 60 + em
    if start_mins <= end_mins:
        return start_mins <= cur_mins < end_mins
    return cur_mins >= start_mins or cur_mins < end_mins


@dataclass
class QueuedEmailJob:
    """Lightweight DTO representing a queued email delivery to dispatch outside DB locks."""

    delivery_id: uuid.UUID
    notification_id: uuid.UUID
    to_email: str
    subject: str
    body_text: str
    body_html: str


@dataclass
class OrchestrationResult:
    """Summary of orchestration work for a single DomainEvent."""

    event_id: uuid.UUID
    event_type: str
    notifications_created: int = 0
    deliveries_created: int = 0
    duplicates_skipped: int = 0
    suppressed_obsolete_or_cooldown: int = 0
    queued_emails: List[QueuedEmailJob] = field(default_factory=list)
    realtime_events: List[Tuple[uuid.UUID, Dict[str, object]]] = field(default_factory=list)


class NotificationOrchestrator:
    """Coordinates recipient resolution, deduplication, preferences, and idempotent persistence."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.repository = NotificationRepository(session)
        self.recipient_engine = RecipientResolutionEngine(session)

    @staticmethod
    def build_idempotency_key(event_id: uuid.UUID, recipient_key: str, channel: str) -> str:
        """Build deterministic idempotency key <= 128 chars from event, recipient, and channel."""
        raw = f"{event_id}:{recipient_key}:{channel.upper()}"
        if len(raw) <= 128:
            return raw
        digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()
        return f"{event_id}:{digest[:80]}"[:128]

    async def _is_obsolete_event(self, event: DomainEvent) -> bool:
        """Suppress obsolete pre-delivery or pre-resolution notifications."""
        p = event.payload or {}
        if event.event_type in {
            "SHIPMENT_ASSIGNED",
            "SHIPMENT_PICKED_UP",
            "SHIPMENT_IN_TRANSIT",
            "SHIPMENT_DELAY_PREDICTED",
            "SHIPMENT_OUT_FOR_DELIVERY",
        }:
            shp_id = p.get("shipment_id") or (str(event.aggregate_id) if event.aggregate_type == "SHIPMENT" else None)
            if shp_id:
                try:
                    from app.modules.shipments.models import Shipment

                    status_val = (
                        await self.session.execute(
                            select(Shipment.status).where(Shipment.id == uuid.UUID(str(shp_id)))
                        )
                    ).scalar_one_or_none()
                    if status_val and str(status_val).upper() in {"DELIVERED", "CANCELLED", "CLOSED"}:
                        return True
                except Exception:
                    pass

        if event.event_type in {"EXCEPTION_PREDICTED", "RECOVERY_PLAN_PROPOSED", "RECOVERY_APPROVAL_REQUIRED"}:
            exc_id = p.get("exception_id") or (str(event.aggregate_id) if event.aggregate_type == "EXCEPTION" else None)
            if exc_id:
                try:
                    from app.modules.exceptions.models import ShipmentException

                    exc_status = (
                        await self.session.execute(
                            select(ShipmentException.status).where(
                                ShipmentException.id == uuid.UUID(str(exc_id))
                            )
                        )
                    ).scalar_one_or_none()
                    if exc_status and str(exc_status).upper() in {"CLOSED", "RESOLVED"}:
                        return True
                except Exception:
                    pass
        return False

    def _is_below_eta_threshold(self, event: DomainEvent) -> bool:
        """Suppress trivial ETA jitter below configurable threshold."""
        if event.event_type not in {"CONFIRMED_ETA_UPDATED", "SHIPMENT_DELAY_PREDICTED"}:
            return False
        p = event.payload or {}
        if p.get("force_notify"):
            return False
        delta_mins = p.get("eta_delta_minutes")
        if delta_mins is None:
            return False
        threshold = get_settings().NOTIFICATION_ETA_THRESHOLD_MINUTES
        try:
            return abs(float(delta_mins)) < float(threshold)
        except Exception:
            return False

    async def _is_within_cooldown(
        self, event: DomainEvent, target: ResolvedRecipient, policy: RoutePolicy
    ) -> bool:
        """Suppress repeated cooldown-eligible alerts for the same aggregate and recipient."""
        if not policy.cooldown_eligible or event.event_type in NON_SUPPRESSIBLE_EVENTS:
            return False
        cooldown_mins = get_settings().NOTIFICATION_ALERT_COOLDOWN_MINUTES
        if cooldown_mins <= 0:
            return False
        cutoff = datetime.now(timezone.utc) - timedelta(minutes=cooldown_mins)

        filters = [
            Notification.source_event_ref == event.event_type,
            Notification.entity_id == event.aggregate_id,
            Notification.sent_at >= cutoff,
        ]
        if target.user_id is not None:
            filters.append(Notification.recipient_id == target.user_id)
        elif target.email:
            filters.append(func.lower(func.trim(Notification.recipient_email)) == target.email.strip().lower())
        else:
            return False

        existing = (
            await self.session.execute(select(Notification.id).where(*filters).limit(1))
        ).scalar_one_or_none()
        return existing is not None

    async def _delivery_exists(self, idempotency_key: str) -> bool:
        stmt = select(NotificationDelivery.id).where(
            NotificationDelivery.idempotency_key == idempotency_key
        )
        return (await self.session.execute(stmt)).scalar_one_or_none() is not None

    async def orchestrate_event(self, event: DomainEvent) -> OrchestrationResult:
        """Process a single DomainEvent into idempotent Notification + Delivery records."""
        result = OrchestrationResult(event_id=event.event_id, event_type=event.event_type)

        if await self._is_obsolete_event(event) or self._is_below_eta_threshold(event):
            result.suppressed_obsolete_or_cooldown += 1
            return result

        targets, policy, email_rule_enabled = await self.recipient_engine.resolve(event)
        if not targets:
            return result

        inline_email_already_sent = bool((event.payload or {}).get("inline_email_sent"))

        for target in targets:
            # 9. Deduplication & cooldown
            if await self._is_within_cooldown(event, target, policy):
                result.suppressed_obsolete_or_cooldown += 1
                continue

            title, message, action_url = build_audience_content(event, target, policy)

            # 4. Explicit Mandatory Policy (auditable; never inferred from priority alone)
            is_mandatory = event.event_type in MANDATORY_POLICY_EVENTS

            in_app_allowed = (
                target.user_id is not None and NotificationChannel.IN_APP.value in target.allowed_channels
            )
            email_allowed = (
                bool(target.email)
                and NotificationChannel.EMAIL.value in target.allowed_channels
                and email_rule_enabled
                and not inline_email_already_sent
            )
            suppression_reason: Optional[str] = None
            digest_frequency: Optional[str] = None

            # 5. Channel & Category preferences, 6. Minimum priority, 7. Quiet hours, 8. Digest config
            if target.user_id is not None and not is_mandatory:
                pref = await self.repository.get_or_create_preference(target.user_id)
                cat_prefs = getattr(pref, "category_preferences", None) or {}
                if policy.category in cat_prefs and cat_prefs[policy.category] is False:
                    in_app_allowed = False
                    email_allowed = False
                    suppression_reason = f"Category '{policy.category}' disabled by user preference"
                else:
                    req_rank = PRIORITY_RANK.get(policy.priority.value, 2)
                    min_rank = PRIORITY_RANK.get(str(pref.min_priority or "LOW").upper(), 1)
                    if req_rank < min_rank:
                        in_app_allowed = False
                        email_allowed = False
                        suppression_reason = f"Below user minimum priority ({pref.min_priority})"
                    else:
                        if not pref.in_app_enabled:
                            in_app_allowed = False
                        if not pref.email_enabled:
                            email_allowed = False
                        elif email_allowed and is_within_quiet_hours(pref):
                            email_allowed = False
                            suppression_reason = "Deferred during user quiet hours"
                        elif email_allowed and getattr(pref, "delivery_frequency", "IMMEDIATE") in {
                            "HOURLY_DIGEST",
                            "DAILY_DIGEST",
                        } and policy.priority.value != "URGENT":
                            digest_frequency = pref.delivery_frequency
                            email_allowed = False
                            suppression_reason = f"Buffered for {digest_frequency}"

            channels_to_process: List[Tuple[str, bool]] = []
            if target.user_id is not None and NotificationChannel.IN_APP.value in target.allowed_channels:
                channels_to_process.append((NotificationChannel.IN_APP.value, in_app_allowed))
            if (
                target.email
                and NotificationChannel.EMAIL.value in target.allowed_channels
                and not inline_email_already_sent
            ):
                channels_to_process.append((NotificationChannel.EMAIL.value, email_allowed))

            if not channels_to_process:
                continue

            pending_channels: List[Tuple[str, bool, str]] = []
            for ch, allowed in channels_to_process:
                idem_key = self.build_idempotency_key(event.event_id, target.recipient_key, ch)
                if await self._delivery_exists(idem_key):
                    result.duplicates_skipped += 1
                else:
                    pending_channels.append((ch, allowed, idem_key))

            if not pending_channels:
                continue

            primary_channel = pending_channels[0][0]
            notif = Notification(
                id=uuid.uuid4(),
                recipient_id=target.user_id,
                recipient_email=target.email if target.user_id is None else None,
                channel=primary_channel,
                priority=policy.priority.value,
                title=title[:255],
                message=message,
                status=(
                    NotificationStatus.SENT.value
                    if any(a for _, a, _ in pending_channels)
                    else NotificationStatus.FAILED.value
                ),
                entity_type=event.aggregate_type,
                entity_id=event.aggregate_id,
                source_event_ref=event.event_type,
                category=policy.category,
                action_url=sanitize_action_url(action_url),
                action_required=policy.action_required,
                metadata_payload={
                    "event_id": str(event.event_id),
                    "event_type": event.event_type,
                    "correlation_id": event.correlation_id,
                    "audience_type": target.audience_type,
                    "mandatory_policy": is_mandatory,
                },
                sent_at=datetime.now(timezone.utc),
            )
            self.session.add(notif)
            await self.session.flush()
            result.notifications_created += 1

            if digest_frequency and target.user_id is not None:
                d_key = f"{target.user_id}:{notif.id}:{digest_frequency}"[:128]
                existing_digest = (
                    await self.session.execute(
                        select(NotificationDigestItem.id).where(
                            NotificationDigestItem.digest_key == d_key
                        )
                    )
                ).scalar_one_or_none()
                if existing_digest is None:
                    self.session.add(
                        NotificationDigestItem(
                            id=uuid.uuid4(),
                            user_id=target.user_id,
                            notification_id=notif.id,
                            frequency=digest_frequency,
                            digest_key=d_key,
                            status="PENDING",
                        )
                    )

            rec_row: Optional[NotificationRecipient] = None
            if target.user_id is not None:
                rec_row = NotificationRecipient(
                    id=uuid.uuid4(),
                    notification_id=notif.id,
                    recipient_user_id=target.user_id,
                    audience_type=target.audience_type,
                    read_state=RecipientReadState.UNREAD.value,
                )
                self.session.add(rec_row)
                await self.session.flush()

            for ch, allowed, idem_key in pending_channels:
                if ch == NotificationChannel.IN_APP.value:
                    status_val = (
                        DeliveryLifecycleStatus.DELIVERED.value
                        if allowed
                        else DeliveryLifecycleStatus.SUPPRESSED.value
                    )
                    self.session.add(
                        NotificationDelivery(
                            id=uuid.uuid4(),
                            notification_id=notif.id,
                            notification_recipient_id=rec_row.id if rec_row else None,
                            external_destination=None,
                            channel=ch,
                            provider="IN_APP",
                            delivery_status=status_val,
                            idempotency_key=idem_key,
                            attempt_count=1 if allowed else 0,
                            delivered_at=datetime.now(timezone.utc) if allowed else None,
                            failure_reason=suppression_reason if not allowed else None,
                        )
                    )
                    result.deliveries_created += 1
                    if allowed and target.user_id is not None:
                        result.realtime_events.append(
                            (
                                target.user_id,
                                {
                                    "id": str(notif.id),
                                    "title": notif.title,
                                    "message": notif.message,
                                    "priority": notif.priority,
                                    "category": notif.category,
                                    "entity_type": notif.entity_type,
                                    "entity_id": str(notif.entity_id) if notif.entity_id else None,
                                    "action_url": notif.action_url,
                                    "action_required": notif.action_required,
                                    "source_event_ref": notif.source_event_ref,
                                    "sent_at": notif.sent_at.isoformat() if notif.sent_at else datetime.now(timezone.utc).isoformat(),
                                    "read_state": "UNREAD",
                                },
                            )
                        )

                elif ch == NotificationChannel.EMAIL.value:
                    status_val = (
                        DeliveryLifecycleStatus.QUEUED.value
                        if allowed
                        else DeliveryLifecycleStatus.SUPPRESSED.value
                    )
                    delivery = NotificationDelivery(
                        id=uuid.uuid4(),
                        notification_id=notif.id,
                        notification_recipient_id=rec_row.id if rec_row else None,
                        external_destination=target.email,
                        channel=ch,
                        provider="CONFIGURED_GATEWAY",
                        delivery_status=status_val,
                        idempotency_key=idem_key,
                        attempt_count=0,
                        failure_reason=(
                            suppression_reason
                            or (
                                "Action email rule disabled"
                                if not email_rule_enabled
                                else "Email disabled by user preference"
                            )
                        )
                        if not allowed
                        else None,
                    )
                    self.session.add(delivery)
                    await self.session.flush()
                    result.deliveries_created += 1

                    if allowed and target.email:
                        result.queued_emails.append(
                            QueuedEmailJob(
                                delivery_id=delivery.id,
                                notification_id=notif.id,
                                to_email=target.email,
                                subject=title,
                                body_text=message,
                                body_html=(
                                    f"<div style='font-family:Inter,Arial,sans-serif;padding:16px;'>"
                                    f"<h3>{title}</h3><p>{message}</p>"
                                    f"<p style='color:#64748b;font-size:12px;'>TransitIQ Control Tower</p></div>"
                                ),
                            )
                        )

        return result
