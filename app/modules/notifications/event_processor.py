"""Reusable Transactional Outbox & Delivery Event Processor.

Claims pending outbox records using PostgreSQL row-level locking (`FOR UPDATE SKIP LOCKED`),
orchestrates notification & delivery persistence in short transactions, recovers abandoned
leases, enforces configurable jittered retry backoff + Retry-After, records dead letters,
executes deduplicated in-app fallback, and dispatches emails via reusable provider adapters
strictly outside database locks.
"""

import secrets
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Tuple

from sqlalchemy import func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.config import get_settings
from app.core.domain_events import DomainEvent
from app.core.logging import get_logger
from app.database.connection import AsyncSessionLocal
from app.modules.authentication.models import User
from app.modules.notifications.email_service import (
    decrypt_email_secret,
    EmailService,
    render_corporate_html_email,
)
from app.modules.notifications.models import (
    DeadLetterStatus,
    DeliveryLifecycleStatus,
    Notification,
    NotificationChannel,
    NotificationDeadLetter,
    NotificationDelivery,
    NotificationDeliveryAttempt,
    NotificationOutbox,
    NotificationPriority,
    NotificationRecipient,
    NotificationStatus,
    OutboxStatus,
    RecipientReadState,
)
from app.modules.notifications.orchestrator import (
    NotificationOrchestrator,
    PRIORITY_RANK,
    QueuedEmailJob,
)
from app.modules.notifications.providers import (
    EmailMessagePayload,
    ErrorClassification,
    get_email_adapter,
    ProviderSendResult,
)
from app.modules.notifications.repository import NotificationRepository

logger = get_logger("control_tower.notifications.event_processor")


def compute_retry_delay_seconds(
    attempt_number: int,
    retry_after_seconds: Optional[int] = None,
    schedule: Optional[List[int]] = None,
) -> int:
    """Compute jittered backoff delay in seconds, respecting provider Retry-After."""
    delays = schedule or get_settings().NOTIFICATION_RETRY_DELAYS_SECONDS or [30, 120, 300, 900, 1800]
    idx = max(0, min(attempt_number - 1, len(delays) - 1))
    base = int(delays[idx])
    jitter = ((secrets.randbelow(3001) - 1500) / 10000.0) * base
    computed = max(5, int(round(base + jitter)))
    if retry_after_seconds is not None and retry_after_seconds > 0:
        return max(computed, int(retry_after_seconds))
    return computed


@dataclass
class BatchProcessSummary:
    """Result metrics for a single OutboxEventProcessor.process_batch() execution."""

    reclaimed_leases: int = 0
    claimed_events: int = 0
    processed_events: int = 0
    failed_events: int = 0
    emails_dispatched: int = 0
    emails_failed: int = 0


class OutboxEventProcessor:
    """Concurrency-safe outbox & delivery processor connected to Celery workers in Phase 4."""

    def __init__(
        self,
        session_factory: Optional[async_sessionmaker[AsyncSession]] = None,
        lease_seconds: Optional[int] = None,
        max_attempts: Optional[int] = None,
    ) -> None:
        settings = get_settings()
        self.session_factory = session_factory or AsyncSessionLocal
        self.lease_seconds = lease_seconds or settings.NOTIFICATION_OUTBOX_LEASE_SECONDS
        # 1 initial attempt + len(retry_schedule) retries (default 1 + 5 = 6)
        self.retry_schedule = list(settings.NOTIFICATION_RETRY_DELAYS_SECONDS)
        self.max_attempts = max_attempts or (1 + len(self.retry_schedule))

    async def _record_dead_letter(
        self,
        session: AsyncSession,
        *,
        source_type: str,
        failure_reason: str,
        attempt_count: int,
        error_classification: Optional[str] = None,
        outbox_id: Optional[uuid.UUID] = None,
        delivery_id: Optional[uuid.UUID] = None,
        event_id: Optional[uuid.UUID] = None,
        event_type: Optional[str] = None,
        payload_snapshot: Optional[Dict[str, Any]] = None,
    ) -> None:
        """Persist a NotificationDeadLetter record if one is not already open for the source."""
        filters = [NotificationDeadLetter.source_type == source_type]
        if outbox_id is not None:
            filters.append(NotificationDeadLetter.outbox_id == outbox_id)
        if delivery_id is not None:
            filters.append(NotificationDeadLetter.delivery_id == delivery_id)

        existing = (
            await session.execute(
                select(NotificationDeadLetter.id).where(*filters).limit(1)
            )
        ).scalar_one_or_none()
        if existing is not None:
            return

        dl = NotificationDeadLetter(
            id=uuid.uuid4(),
            source_type=source_type,
            outbox_id=outbox_id,
            delivery_id=delivery_id,
            event_id=event_id,
            event_type=event_type,
            failure_reason=(failure_reason or "Unknown failure")[:1000],
            error_classification=error_classification,
            attempt_count=attempt_count,
            failed_at=datetime.now(timezone.utc),
            replay_status=DeadLetterStatus.PENDING_REVIEW.value,
            payload_snapshot=payload_snapshot or {},
        )
        session.add(dl)

    async def _ensure_in_app_fallback(
        self,
        session: AsyncSession,
        delivery: NotificationDelivery,
        notif: Optional[Notification],
        failure_reason: str,
    ) -> bool:
        """Reuse existing in-app notification for the same event & recipient, or create one respecting preferences."""
        if notif is None:
            return False

        target_user_id: Optional[uuid.UUID] = notif.recipient_id
        if target_user_id is None and delivery.external_destination:
            clean_email = delivery.external_destination.strip().lower()
            user = (
                await session.execute(
                    select(User).where(
                        func.lower(func.trim(User.email)) == clean_email,
                        User.is_active.is_(True),
                    )
                )
            ).scalar_one_or_none()
            if user is not None:
                target_user_id = user.id

        if target_user_id is None:
            return False

        repo = NotificationRepository(session)
        pref = await repo.get_or_create_preference(target_user_id)
        if not pref.in_app_enabled:
            return False

        req_rank = PRIORITY_RANK.get(str(notif.priority or "MEDIUM").upper(), 2)
        min_rank = PRIORITY_RANK.get(str(pref.min_priority or "LOW").upper(), 1)
        if req_rank < min_rank:
            return False

        # Reuse existing NotificationRecipient for this notification if already present
        existing_rec = (
            await session.execute(
                select(NotificationRecipient).where(
                    NotificationRecipient.notification_id == notif.id,
                    NotificationRecipient.recipient_user_id == target_user_id,
                )
            )
        ).scalar_one_or_none()
        if existing_rec is not None:
            meta = dict(notif.metadata_payload or {})
            meta["email_fallback_noted"] = failure_reason[:300]
            notif.metadata_payload = meta
            return True

        # Or reuse any existing IN_APP notification for the same event & recipient
        event_id_str = (notif.metadata_payload or {}).get("event_id")
        if event_id_str:
            existing_by_event = (
                await session.execute(
                    select(NotificationRecipient)
                    .join(Notification, Notification.id == NotificationRecipient.notification_id)
                    .where(
                        NotificationRecipient.recipient_user_id == target_user_id,
                        Notification.source_event_ref == notif.source_event_ref,
                        Notification.entity_id == notif.entity_id,
                    )
                    .limit(1)
                )
            ).scalar_one_or_none()
            if existing_by_event is not None:
                return True

        # Create a single deduplicated IN_APP fallback notification
        fallback_notif = Notification(
            id=uuid.uuid4(),
            recipient_id=target_user_id,
            recipient_email=delivery.external_destination,
            channel=NotificationChannel.IN_APP.value,
            priority=notif.priority or NotificationPriority.HIGH.value,
            title=notif.title,
            message=notif.message,
            status=NotificationStatus.SENT.value,
            entity_type=notif.entity_type,
            entity_id=notif.entity_id,
            source_event_ref=notif.source_event_ref,
            category=notif.category,
            action_url=notif.action_url,
            action_required=notif.action_required,
            metadata_payload={
                **(notif.metadata_payload or {}),
                "in_app_fallback": True,
                "fallback_reason": failure_reason[:300],
            },
            sent_at=datetime.now(timezone.utc),
        )
        session.add(fallback_notif)
        await session.flush()
        session.add(
            NotificationRecipient(
                id=uuid.uuid4(),
                notification_id=fallback_notif.id,
                recipient_user_id=target_user_id,
                audience_type="FALLBACK",
                read_state=RecipientReadState.UNREAD.value,
            )
        )
        return True

    async def reclaim_abandoned_leases(self) -> int:
        """Recover PROCESSING outbox rows whose lease has expired."""
        now = datetime.now(timezone.utc)
        async with self.session_factory() as session:
            exhausted_rows = list(
                (
                    await session.execute(
                        select(NotificationOutbox).where(
                            NotificationOutbox.processing_status == OutboxStatus.PROCESSING.value,
                            NotificationOutbox.lease_expires_at.is_not(None),
                            NotificationOutbox.lease_expires_at <= now,
                            NotificationOutbox.attempt_count >= self.max_attempts,
                        )
                    )
                )
                .scalars()
                .all()
            )
            for row in exhausted_rows:
                row.processing_status = OutboxStatus.FAILED.value
                row.last_error = "Lease expired after maximum processing attempts"
                row.lease_expires_at = None
                await self._record_dead_letter(
                    session,
                    source_type="OUTBOX",
                    outbox_id=row.id,
                    event_id=row.event_id,
                    event_type=row.event_type,
                    failure_reason=row.last_error,
                    error_classification="EXHAUSTED_RETRIES",
                    attempt_count=row.attempt_count,
                    payload_snapshot=row.event_payload or {},
                )

            requeue_stmt = (
                update(NotificationOutbox)
                .where(
                    NotificationOutbox.processing_status == OutboxStatus.PROCESSING.value,
                    NotificationOutbox.lease_expires_at.is_not(None),
                    NotificationOutbox.lease_expires_at <= now,
                    NotificationOutbox.attempt_count < self.max_attempts,
                )
                .values(
                    processing_status=OutboxStatus.RETRY_SCHEDULED.value,
                    available_at=now,
                    last_error="Recovered from abandoned processing lease",
                    lease_expires_at=None,
                )
            )
            res_requeued = await session.execute(requeue_stmt)
            await session.commit()
            return int(len(exhausted_rows) + (res_requeued.rowcount or 0))

    async def claim_pending_events(
        self, batch_size: int = 25, outbox_id: Optional[uuid.UUID] = None
    ) -> List[Dict[str, Any]]:
        """Atomically claim available outbox events (or a single targeted outbox_id) using SKIP LOCKED."""
        now = datetime.now(timezone.utc)
        lease_until = now + timedelta(seconds=self.lease_seconds)

        async with self.session_factory() as session:
            filters = [
                or_(
                    NotificationOutbox.processing_status == OutboxStatus.PENDING.value,
                    NotificationOutbox.processing_status == OutboxStatus.RETRY_SCHEDULED.value,
                ),
                NotificationOutbox.available_at <= now,
            ]
            if outbox_id is not None:
                filters = [
                    NotificationOutbox.id == outbox_id,
                    or_(
                        NotificationOutbox.processing_status == OutboxStatus.PENDING.value,
                        NotificationOutbox.processing_status == OutboxStatus.RETRY_SCHEDULED.value,
                    ),
                ]

            stmt = (
                select(NotificationOutbox)
                .where(*filters)
                .order_by(NotificationOutbox.available_at.asc(), NotificationOutbox.created_at.asc())
                .limit(batch_size)
                .with_for_update(skip_locked=True)
            )
            rows = list((await session.execute(stmt)).scalars().all())
            if not rows:
                return []

            claimed: List[Dict[str, Any]] = []
            for row in rows:
                row.processing_status = OutboxStatus.PROCESSING.value
                row.processing_started_at = now
                row.lease_expires_at = lease_until
                row.attempt_count = (row.attempt_count or 0) + 1
                claimed.append(
                    {
                        "outbox_id": row.id,
                        "attempt_count": row.attempt_count,
                        "event": DomainEvent(
                            event_id=row.event_id,
                            event_type=row.event_type,
                            event_version=row.event_version,
                            source_module=row.source_module,
                            aggregate_type=row.aggregate_type,
                            aggregate_id=row.aggregate_id,
                            actor_id=row.actor_id,
                            correlation_id=row.correlation_id,
                            payload=row.event_payload or {},
                            occurred_at=row.occurred_at,
                        ),
                    }
                )

            await session.commit()
            return claimed

    async def _orchestrate_claimed_item(
        self, item: Dict[str, Any]
    ) -> List[Tuple[QueuedEmailJob, str]]:
        """Persist Notification/Recipient/Delivery records and mark outbox PROCESSED."""
        outbox_id: uuid.UUID = item["outbox_id"]
        attempt_count: int = item["attempt_count"]
        event: DomainEvent = item["event"]
        queued_emails: List[Tuple[QueuedEmailJob, str]] = []

        try:
            async with self.session_factory() as session:
                orchestrator = NotificationOrchestrator(session)
                orch_result = await orchestrator.orchestrate_event(event)

                outbox_row = (
                    await session.execute(
                        select(NotificationOutbox).where(NotificationOutbox.id == outbox_id)
                    )
                ).scalar_one_or_none()
                if outbox_row is not None:
                    outbox_row.processing_status = OutboxStatus.PROCESSED.value
                    outbox_row.processed_at = datetime.now(timezone.utc)
                    outbox_row.lease_expires_at = None
                    outbox_row.last_error = None

                await session.commit()
                # Publish real-time notification.created events ONLY after PostgreSQL commit
                if orch_result.realtime_events:
                    try:
                        from app.modules.notifications.ws_realtime import notification_pubsub

                        for uid, notif_payload in orch_result.realtime_events:
                            await notification_pubsub.publish_user_event(
                                uid, "notification.created", notif_payload
                            )
                    except Exception:
                        pass
                for job in orch_result.queued_emails:
                    queued_emails.append((job, event.event_type))
        except Exception as exc:
            logger.exception("Outbox event processing failed for %s: %s", outbox_id, exc)
            async with self.session_factory() as err_session:
                outbox_row = (
                    await err_session.execute(
                        select(NotificationOutbox).where(NotificationOutbox.id == outbox_id)
                    )
                ).scalar_one_or_none()
                if outbox_row is not None:
                    now = datetime.now(timezone.utc)
                    outbox_row.lease_expires_at = None
                    outbox_row.last_error = str(exc)[:500]
                    if attempt_count >= self.max_attempts:
                        outbox_row.processing_status = OutboxStatus.FAILED.value
                        await self._record_dead_letter(
                            err_session,
                            source_type="OUTBOX",
                            outbox_id=outbox_row.id,
                            event_id=outbox_row.event_id,
                            event_type=outbox_row.event_type,
                            failure_reason=str(exc),
                            error_classification="EXHAUSTED_RETRIES",
                            attempt_count=attempt_count,
                            payload_snapshot=outbox_row.event_payload or {},
                        )
                    else:
                        delay = compute_retry_delay_seconds(attempt_count, schedule=self.retry_schedule)
                        outbox_row.processing_status = OutboxStatus.RETRY_SCHEDULED.value
                        outbox_row.available_at = now + timedelta(seconds=delay)
                await err_session.commit()
        return queued_emails

    async def dispatch_delivery_by_id(
        self, delivery_id: uuid.UUID, event_type: str = "OPERATIONAL_ADVISORY"
    ) -> Dict[str, Any]:
        """Execute a single QUEUED or RETRY_SCHEDULED email delivery job outside DB locks."""
        # 1. Atomically claim delivery row in short transaction
        async with self.session_factory() as claim_session:
            delivery = (
                await claim_session.execute(
                    select(NotificationDelivery)
                    .where(
                        NotificationDelivery.id == delivery_id,
                        NotificationDelivery.delivery_status.in_(
                            [
                                DeliveryLifecycleStatus.QUEUED.value,
                                DeliveryLifecycleStatus.RETRY_SCHEDULED.value,
                            ]
                        ),
                    )
                    .with_for_update(skip_locked=True)
                )
            ).scalar_one_or_none()
            if delivery is None:
                return {"skipped": True, "reason": "Delivery not claimable"}

            notif = (
                await claim_session.execute(
                    select(Notification).where(Notification.id == delivery.notification_id)
                )
            ).scalar_one_or_none()
            if notif is None or not delivery.external_destination:
                delivery.delivery_status = DeliveryLifecycleStatus.CANCELLED.value
                delivery.failure_reason = "Missing notification or external_destination"
                await claim_session.commit()
                return {"skipped": True, "reason": delivery.failure_reason}

            delivery.delivery_status = DeliveryLifecycleStatus.PROCESSING.value
            next_attempt = (delivery.attempt_count or 0) + 1
            delivery.attempt_count = next_attempt
            to_email = delivery.external_destination
            subject = notif.title
            body_text = notif.message
            notif_id = notif.id
            idem_key = delivery.idempotency_key
            await claim_session.commit()

        # 2. Read EmailConfiguration and dispatch via reusable adapter + controlled failover (no row locks held)
        now_dispatch = datetime.now(timezone.utc)
        failover_attempt_res: Optional[ProviderSendResult] = None
        primary_attempt_res: Optional[ProviderSendResult] = None

        async with self.session_factory() as cfg_session:
            email_svc = EmailService(cfg_session)
            config = await email_svc.get_or_create_config()
            mode = (config.delivery_mode or "SMTP_GATEWAY").upper()
            provider_name = (config.api_provider or "RESEND").upper() if mode == "HTTP_API" else "SMTP_GATEWAY"
            fallback_enabled = bool(getattr(config, "fallback_to_in_app", True))
            secondary_enabled = bool(getattr(config, "secondary_enabled", False))
            circuit_open = (
                getattr(config, "circuit_open_until", None) is not None
                and config.circuit_open_until > now_dispatch
            )

            if not config.is_enabled:
                send_res = ProviderSendResult(
                    success=False,
                    provider=provider_name,
                    status="FAILED",
                    message="Automated outbound email dispatching is disabled in gateway config.",
                    error_classification=ErrorClassification.PERMANENT_REQUEST,
                    is_permanent_failure=True,
                )
            else:
                html_content = render_corporate_html_email(
                    subject, body_text, event_type, {"notification_id": str(notif_id)}
                )
                msg_payload = EmailMessagePayload(
                    from_name=config.sender_name,
                    from_email=config.sender_email,
                    to_emails=[to_email],
                    subject=subject,
                    html_content=html_content,
                    text_content=body_text,
                    reply_to=config.reply_to_email,
                    event_code=event_type,
                    idempotency_key=idem_key,
                )

                async def _send_via_profile(prof_mode: str, prof_prov: Optional[str], prof_ep: Optional[str], prof_key: Optional[str], s_host: Optional[str], s_port: Optional[int], s_sec: Optional[str], s_user: Optional[str], s_pwd: Optional[str]) -> ProviderSendResult:
                    adapter = get_email_adapter(prof_mode, prof_prov)
                    if prof_mode == "HTTP_API":
                        return await adapter.send(
                            msg_payload,
                            api_key=decrypt_email_secret(prof_key),
                            api_endpoint=prof_ep,
                        )
                    return await adapter.send(
                        msg_payload,
                        host=s_host or "",
                        port=int(s_port or 587),
                        security=s_sec or "STARTTLS",
                        username=s_user,
                        password=decrypt_email_secret(s_pwd),
                    )

                if not circuit_open:
                    send_res = await _send_via_profile(
                        mode,
                        config.api_provider,
                        config.api_endpoint,
                        config.api_key,
                        config.smtp_host,
                        config.smtp_port,
                        config.security_protocol,
                        config.smtp_username,
                        config.smtp_password,
                    )
                else:
                    send_res = ProviderSendResult(
                        success=False,
                        provider=provider_name,
                        status="FAILED",
                        message="Primary provider circuit breaker is OPEN.",
                        error_classification=ErrorClassification.TEMPORARY_PROVIDER,
                        is_permanent_failure=False,
                    )

                # Controlled failover ONLY on confirmed retryable failure (NEVER on AMBIGUOUS_TIMEOUT)
                if (
                    not send_res.success
                    and secondary_enabled
                    and not send_res.is_permanent_failure
                    and send_res.error_classification != ErrorClassification.AMBIGUOUS_TIMEOUT
                ):
                    primary_attempt_res = send_res
                    sec_mode = (getattr(config, "secondary_delivery_mode", None) or "HTTP_API").upper()
                    failover_attempt_res = await _send_via_profile(
                        sec_mode,
                        getattr(config, "secondary_api_provider", None),
                        getattr(config, "secondary_api_endpoint", None),
                        getattr(config, "secondary_api_key", None),
                        getattr(config, "secondary_smtp_host", None),
                        getattr(config, "secondary_smtp_port", None),
                        getattr(config, "secondary_security_protocol", None),
                        getattr(config, "secondary_smtp_username", None),
                        getattr(config, "secondary_smtp_password", None),
                    )
                    send_res = failover_attempt_res

                # Update primary provider health & circuit breaker metrics
                health_check_res = primary_attempt_res if primary_attempt_res is not None else send_res
                if health_check_res.success:
                    config.provider_health_status = "HEALTHY"
                    config.consecutive_failures = 0
                    config.circuit_open_until = None
                    config.last_success_at = now_dispatch
                elif not circuit_open:
                    config.consecutive_failures = int(getattr(config, "consecutive_failures", 0) or 0) + 1
                    config.last_failure_at = now_dispatch
                    config.last_failure_reason = (health_check_res.message or "Failure")[:500]
                    if config.consecutive_failures >= 5:
                        config.provider_health_status = "CIRCUIT_OPEN"
                        config.circuit_open_until = now_dispatch + timedelta(minutes=5)
                    else:
                        config.provider_health_status = "DEGRADED"
                await cfg_session.commit()

        # 3. Persist attempt result, retry schedule / dead-letter, and deduplicated in-app fallback
        now = datetime.now(timezone.utc)
        async with self.session_factory() as write_session:
            delivery = (
                await write_session.execute(
                    select(NotificationDelivery).where(NotificationDelivery.id == delivery_id)
                )
            ).scalar_one_or_none()
            notif = (
                await write_session.execute(
                    select(Notification).where(Notification.id == notif_id)
                )
            ).scalar_one_or_none()

            if delivery is not None:
                delivery.provider = send_res.provider
                if send_res.provider_message_id:
                    delivery.provider_message_id = send_res.provider_message_id[:255]

                if send_res.success:
                    delivery.delivery_status = DeliveryLifecycleStatus.ACCEPTED.value
                    delivery.accepted_at = now
                    delivery.next_retry_at = None
                    delivery.failure_reason = None
                else:
                    exhausted = send_res.is_permanent_failure or (next_attempt >= self.max_attempts)
                    delivery.failure_reason = (send_res.message or "Email dispatch failed")[:500]
                    if exhausted:
                        delivery.delivery_status = DeliveryLifecycleStatus.FAILED.value
                        delivery.next_retry_at = None
                        await self._record_dead_letter(
                            write_session,
                            source_type="DELIVERY",
                            delivery_id=delivery.id,
                            event_id=uuid.UUID((notif.metadata_payload or {})["event_id"])
                            if notif and (notif.metadata_payload or {}).get("event_id")
                            else None,
                            event_type=event_type,
                            failure_reason=delivery.failure_reason,
                            error_classification=send_res.error_classification,
                            attempt_count=next_attempt,
                            payload_snapshot={
                                "to_email": to_email,
                                "subject": subject,
                                "provider": send_res.provider,
                            },
                        )
                        if fallback_enabled:
                            await self._ensure_in_app_fallback(
                                write_session, delivery, notif, delivery.failure_reason
                            )
                    else:
                        delay = compute_retry_delay_seconds(
                            next_attempt,
                            retry_after_seconds=send_res.retry_after_seconds,
                            schedule=self.retry_schedule,
                        )
                        delivery.delivery_status = DeliveryLifecycleStatus.RETRY_SCHEDULED.value
                        delivery.next_retry_at = now + timedelta(seconds=delay)

                write_session.add(
                    NotificationDeliveryAttempt(
                        id=uuid.uuid4(),
                        delivery_id=delivery.id,
                        attempt_number=next_attempt,
                        provider=send_res.provider,
                        response_status=send_res.status,
                        error_classification=send_res.error_classification,
                        processing_duration_ms=send_res.latency_ms,
                        attempted_at=now,
                    )
                )
            await write_session.commit()

        return {
            "success": send_res.success,
            "delivery_id": str(delivery_id),
            "status": send_res.status,
            "error_classification": send_res.error_classification,
            "permanent": send_res.is_permanent_failure,
        }

    async def process_outbox_event_by_id(self, outbox_id: uuid.UUID) -> Dict[str, Any]:
        """Claim, orchestrate, and dispatch emails for a single outbox event."""
        claimed = await self.claim_pending_events(batch_size=1, outbox_id=outbox_id)
        if not claimed:
            return {"claimed": False, "outbox_id": str(outbox_id)}
        queued_emails = await self._orchestrate_claimed_item(claimed[0])
        dispatched = 0
        for job, ev_type in queued_emails:
            res = await self.dispatch_delivery_by_id(job.delivery_id, ev_type)
            if res.get("success"):
                dispatched += 1
        return {
            "claimed": True,
            "outbox_id": str(outbox_id),
            "queued_emails": len(queued_emails),
            "emails_dispatched": dispatched,
        }

    async def process_batch(self, batch_size: int = 25) -> BatchProcessSummary:
        """Reclaim stale leases, claim pending outbox events, orchestrate, and dispatch."""
        summary = BatchProcessSummary()
        summary.reclaimed_leases = await self.reclaim_abandoned_leases()
        claimed = await self.claim_pending_events(batch_size=batch_size)
        summary.claimed_events = len(claimed)

        queued_emails: List[Tuple[QueuedEmailJob, str]] = []
        for item in claimed:
            jobs = await self._orchestrate_claimed_item(item)
            if jobs is not None:
                summary.processed_events += 1
                queued_emails.extend(jobs)

        for job, event_type in queued_emails:
            try:
                res = await self.dispatch_delivery_by_id(job.delivery_id, event_type)
                if res.get("success"):
                    summary.emails_dispatched += 1
                else:
                    summary.emails_failed += 1
            except Exception as exc:
                logger.exception("Queued email dispatch failed for delivery %s: %s", job.delivery_id, exc)
                summary.emails_failed += 1

        return summary

    async def get_due_retry_deliveries(self, limit: int = 50) -> List[Tuple[uuid.UUID, str]]:
        """Fetch due RETRY_SCHEDULED or stale QUEUED email deliveries from authoritative PostgreSQL."""
        now = datetime.now(timezone.utc)
        stale_cutoff = now - timedelta(seconds=30)
        async with self.session_factory() as session:
            stmt = (
                select(NotificationDelivery.id, Notification.source_event_ref)
                .join(Notification, Notification.id == NotificationDelivery.notification_id)
                .where(
                    NotificationDelivery.channel == NotificationChannel.EMAIL.value,
                    or_(
                        (
                            (NotificationDelivery.delivery_status == DeliveryLifecycleStatus.RETRY_SCHEDULED.value)
                            & (NotificationDelivery.next_retry_at.is_(None) | (NotificationDelivery.next_retry_at <= now))
                        ),
                        (
                            (NotificationDelivery.delivery_status == DeliveryLifecycleStatus.QUEUED.value)
                            & (NotificationDelivery.created_at <= stale_cutoff)
                        ),
                    ),
                )
                .limit(limit)
            )
            rows = (await session.execute(stmt)).all()
            return [(r[0], r[1] or "OPERATIONAL_ADVISORY") for r in rows]

    async def get_backlog_metrics(self) -> Dict[str, int]:
        """Compute PostgreSQL queue backlog counts for monitoring."""
        async with self.session_factory() as session:
            pending_outbox = (
                await session.execute(
                    select(func.count(NotificationOutbox.id)).where(
                        NotificationOutbox.processing_status.in_(
                            [OutboxStatus.PENDING.value, OutboxStatus.RETRY_SCHEDULED.value]
                        )
                    )
                )
            ).scalar() or 0
            queued_deliveries = (
                await session.execute(
                    select(func.count(NotificationDelivery.id)).where(
                        NotificationDelivery.delivery_status.in_(
                            [DeliveryLifecycleStatus.QUEUED.value, DeliveryLifecycleStatus.RETRY_SCHEDULED.value]
                        )
                    )
                )
            ).scalar() or 0
            dead_letters = (
                await session.execute(
                    select(func.count(NotificationDeadLetter.id)).where(
                        NotificationDeadLetter.replay_status == DeadLetterStatus.PENDING_REVIEW.value
                    )
                )
            ).scalar() or 0
            return {
                "pending_outbox": int(pending_outbox),
                "queued_or_retry_deliveries": int(queued_deliveries),
                "pending_dead_letters": int(dead_letters),
            }
