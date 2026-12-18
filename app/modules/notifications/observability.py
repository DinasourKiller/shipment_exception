"""Notification Structured Audit Logging & Prometheus-Compatible Operational Metrics."""

from datetime import datetime, timezone
from typing import Any, Dict, Optional
import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.logging import get_correlation_id, get_logger
from app.modules.notifications.models import (
    DeadLetterStatus,
    DeliveryLifecycleStatus,
    EmailConfiguration,
    NotificationDeadLetter,
    NotificationDelivery,
    NotificationOutbox,
    OutboxStatus,
    SLAReminderSchedule,
    SLAReminderStatus,
)

logger = get_logger("control_tower.notifications.observability")


class _InProcessCounters:
    outbox_processed_total: int = 0
    outbox_latency_sum_ms: float = 0.0
    delivery_attempts_total: int = 0
    delivery_latency_sum_ms: float = 0.0
    duplicate_suppressed_total: int = 0
    failover_total: int = 0


_counters = _InProcessCounters()


def observe_outbox_latency(ms: float) -> None:
    _counters.outbox_processed_total += 1
    _counters.outbox_latency_sum_ms += max(0.0, ms)


def observe_delivery_latency(ms: float) -> None:
    _counters.delivery_attempts_total += 1
    _counters.delivery_latency_sum_ms += max(0.0, ms)


def inc_duplicate_suppressed(count: int = 1) -> None:
    _counters.duplicate_suppressed_total += max(0, count)


def inc_provider_failover() -> None:
    _counters.failover_total += 1


async def record_notification_audit(
    session: AsyncSession,
    *,
    action: str,
    resource_type: str,
    resource_id: str,
    actor_id: Optional[uuid.UUID] = None,
    correlation_id: Optional[str] = None,
    summary: Optional[Dict[str, Any]] = None,
) -> None:
    """Persist sanitized notification audit event using AuditService (no secrets or raw bodies)."""
    try:
        from app.modules.audit.service import AuditService

        await AuditService(session).record_event(
            action=action,
            resource_type=resource_type,
            resource_id=resource_id,
            actor_id=actor_id,
            state_after=summary or {},
            diff_summary={"correlation_id": correlation_id or get_correlation_id()},
        )
    except Exception as exc:
        logger.debug("Notification audit log skipped (%s): %s", action, exc)


async def collect_prometheus_metrics(session: AsyncSession) -> str:
    """Render Prometheus text exposition metrics for the notification subsystem."""
    from app.modules.notifications.ws_realtime import user_ws_manager

    outbox_backlog = int(
        (
            await session.execute(
                select(func.count(NotificationOutbox.id)).where(
                    NotificationOutbox.processing_status.in_([OutboxStatus.PENDING.value, OutboxStatus.RETRY_SCHEDULED.value])
                )
            )
        ).scalar()
        or 0
    )
    delivery_backlog = int(
        (
            await session.execute(
                select(func.count(NotificationDelivery.id)).where(
                    NotificationDelivery.delivery_status.in_(
                        [DeliveryLifecycleStatus.QUEUED.value, DeliveryLifecycleStatus.RETRY_SCHEDULED.value]
                    )
                )
            )
        ).scalar()
        or 0
    )
    retry_count = int(
        (
            await session.execute(
                select(func.count(NotificationDelivery.id)).where(
                    NotificationDelivery.delivery_status == DeliveryLifecycleStatus.RETRY_SCHEDULED.value
                )
            )
        ).scalar()
        or 0
    )
    dead_letters = int(
        (
            await session.execute(
                select(func.count(NotificationDeadLetter.id)).where(
                    NotificationDeadLetter.replay_status == DeadLetterStatus.PENDING_REVIEW.value
                )
            )
        ).scalar()
        or 0
    )
    accepted_or_delivered = int(
        (
            await session.execute(
                select(func.count(NotificationDelivery.id)).where(
                    NotificationDelivery.delivery_status.in_(
                        [DeliveryLifecycleStatus.ACCEPTED.value, DeliveryLifecycleStatus.DELIVERED.value]
                    )
                )
            )
        ).scalar()
        or 0
    )
    failed_total = int(
        (
            await session.execute(
                select(func.count(NotificationDelivery.id)).where(
                    NotificationDelivery.delivery_status.in_(
                        [DeliveryLifecycleStatus.FAILED.value, DeliveryLifecycleStatus.BOUNCED.value]
                    )
                )
            )
        ).scalar()
        or 0
    )
    attempted = accepted_or_delivered + failed_total
    success_rate = round((accepted_or_delivered / attempted) * 100.0, 2) if attempted > 0 else 100.0
    failure_rate = round((failed_total / attempted) * 100.0, 2) if attempted > 0 else 0.0

    # Active WebSocket connections
    ws_active = sum(len(conns) for conns in user_ws_manager._connections.values())

    # Provider availability
    cfg = (await session.execute(select(EmailConfiguration).limit(1))).scalar_one_or_none()
    provider_up = 0 if (cfg and getattr(cfg, "provider_health_status", "HEALTHY") == "CIRCUIT_OPEN") else 1

    # SLA processing delay (overdue pending reminders in seconds)
    now = datetime.now(timezone.utc)
    oldest_due = (
        await session.execute(
            select(func.min(SLAReminderSchedule.scheduled_at)).where(
                SLAReminderSchedule.status == SLAReminderStatus.SCHEDULED.value,
                SLAReminderSchedule.scheduled_at < now,
            )
        )
    ).scalar_one_or_none()
    sla_delay_sec = max(0.0, (now - oldest_due).total_seconds()) if oldest_due else 0.0

    avg_outbox_ms = (
        round(_counters.outbox_latency_sum_ms / _counters.outbox_processed_total, 2)
        if _counters.outbox_processed_total
        else 0.0
    )
    avg_delivery_ms = (
        round(_counters.delivery_latency_sum_ms / _counters.delivery_attempts_total, 2)
        if _counters.delivery_attempts_total
        else 0.0
    )

    lines = [
        "# HELP transitiq_notifications_outbox_backlog Pending and retryable outbox events",
        "# TYPE transitiq_notifications_outbox_backlog gauge",
        f"transitiq_notifications_outbox_backlog {outbox_backlog}",
        "# HELP transitiq_notifications_delivery_queue_backlog Queued and retryable delivery jobs",
        "# TYPE transitiq_notifications_delivery_queue_backlog gauge",
        f"transitiq_notifications_delivery_queue_backlog {delivery_backlog}",
        "# HELP transitiq_notifications_retry_count Deliveries currently scheduled for retry",
        "# TYPE transitiq_notifications_retry_count gauge",
        f"transitiq_notifications_retry_count {retry_count}",
        "# HELP transitiq_notifications_dead_letters_pending Dead letters pending review",
        "# TYPE transitiq_notifications_dead_letters_pending gauge",
        f"transitiq_notifications_dead_letters_pending {dead_letters}",
        "# HELP transitiq_notifications_delivery_success_rate_pct Delivery acceptance/confirmation percentage",
        "# TYPE transitiq_notifications_delivery_success_rate_pct gauge",
        f"transitiq_notifications_delivery_success_rate_pct {success_rate}",
        "# HELP transitiq_notifications_delivery_failure_rate_pct Delivery failure percentage",
        "# TYPE transitiq_notifications_delivery_failure_rate_pct gauge",
        f"transitiq_notifications_delivery_failure_rate_pct {failure_rate}",
        "# HELP transitiq_notifications_ws_active_connections Active notification WebSocket sessions",
        "# TYPE transitiq_notifications_ws_active_connections gauge",
        f"transitiq_notifications_ws_active_connections {ws_active}",
        "# HELP transitiq_notifications_provider_available Primary email provider availability (1=up, 0=circuit_open)",
        "# TYPE transitiq_notifications_provider_available gauge",
        f"transitiq_notifications_provider_available {provider_up}",
        "# HELP transitiq_notifications_sla_processing_delay_seconds Lag of oldest due SLA reminder",
        "# TYPE transitiq_notifications_sla_processing_delay_seconds gauge",
        f"transitiq_notifications_sla_processing_delay_seconds {round(sla_delay_sec, 2)}",
        "# HELP transitiq_notifications_outbox_avg_latency_ms Average outbox processing latency in ms",
        "# TYPE transitiq_notifications_outbox_avg_latency_ms gauge",
        f"transitiq_notifications_outbox_avg_latency_ms {avg_outbox_ms}",
        "# HELP transitiq_notifications_delivery_avg_latency_ms Average email delivery latency in ms",
        "# TYPE transitiq_notifications_delivery_avg_latency_ms gauge",
        f"transitiq_notifications_delivery_avg_latency_ms {avg_delivery_ms}",
        "# HELP transitiq_notifications_duplicate_suppressed_total Suppressed duplicate/cooldown notifications",
        "# TYPE transitiq_notifications_duplicate_suppressed_total counter",
        f"transitiq_notifications_duplicate_suppressed_total {_counters.duplicate_suppressed_total}",
        "# HELP transitiq_notifications_failover_total Controlled secondary provider failovers",
        "# TYPE transitiq_notifications_failover_total counter",
        f"transitiq_notifications_failover_total {_counters.failover_total}",
    ]
    return "\n".join(lines) + "\n"
