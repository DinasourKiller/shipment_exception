"""Celery Background Tasks for Outbox Processing, Email Delivery, Retries & Monitoring."""

import asyncio
import uuid
from typing import Any, Dict, Optional

from app.core.logging import get_logger
from app.modules.notifications.event_processor import OutboxEventProcessor
from app.workers.celery_app import celery_app

logger = get_logger("control_tower.workers.notifications")


def _run_async(coro: Any) -> Any:
    """Execute an async coroutine safely inside a synchronous Celery worker task."""
    return asyncio.run(coro)


def resolve_outbox_queue(event_type: str, severity: Optional[str] = None) -> str:
    """Route critical events to notifications.critical and others to notifications.standard."""
    sev = (severity or "").strip().upper()
    if event_type == "SLA_BREACHED" or sev == "CRITICAL":
        return "notifications.critical"
    return "notifications.standard"


def _is_broker_reachable(timeout_seconds: float = 0.15) -> bool:
    """Fast non-blocking reachability check for Redis broker to avoid multi-second Kombu stalls."""
    import socket
    from urllib.parse import urlparse

    broker_url = str(celery_app.conf.broker_url or "")
    parsed = urlparse(broker_url)
    if parsed.scheme in {"redis", "rediss"} and parsed.hostname:
        port = parsed.port or 6379
        try:
            with socket.create_connection((parsed.hostname, port), timeout=timeout_seconds):
                return True
        except OSError:
            return False
    return True


def dispatch_outbox_event_async(
    outbox_id: uuid.UUID,
    event_type: str,
    severity: Optional[str] = None,
) -> bool:
    """Best-effort publish of a newly committed outbox event to Celery.

    Never raises if Redis/broker is temporarily unavailable because PostgreSQL
    remains authoritative and periodic beat sweeps recover pending events.
    """
    if not _is_broker_reachable():
        logger.debug("Broker unreachable; outbox %s queued in PostgreSQL for sweep.", outbox_id)
        return False
    try:
        queue = resolve_outbox_queue(event_type, severity)
        process_outbox_event_task.apply_async(
            args=[str(outbox_id)],
            queue=queue,
            retry=False,
            retry_policy={"max_retries": 0},
        )
        return True
    except Exception as exc:
        logger.debug("Broker nudge skipped for outbox %s (DB sweep will recover): %s", outbox_id, exc)
        return False


@celery_app.task(
    name="app.workers.notification_tasks.process_outbox_event_task",
    bind=True,
    acks_late=True,
)
def process_outbox_event_task(self: Any, outbox_id: str) -> Dict[str, Any]:
    """Claim and orchestrate a single outbox event, then queue email deliveries."""
    processor = OutboxEventProcessor()
    oid = uuid.UUID(outbox_id)

    async def _run() -> Dict[str, Any]:
        claimed = await processor.claim_pending_events(batch_size=1, outbox_id=oid)
        if not claimed:
            return {"claimed": False, "outbox_id": outbox_id}
        queued_emails = await processor._orchestrate_claimed_item(claimed[0])
        enqueued = 0
        for job, ev_type in queued_emails:
            try:
                deliver_email_task.apply_async(
                    args=[str(job.delivery_id), ev_type],
                    queue="notifications.email",
                    retry=False,
                )
                enqueued += 1
            except Exception:
                # Fallback to inline execution in worker if broker publish fails
                await processor.dispatch_delivery_by_id(job.delivery_id, ev_type)
        return {
            "claimed": True,
            "outbox_id": outbox_id,
            "queued_emails": len(queued_emails),
            "broker_enqueued": enqueued,
        }

    return _run_async(_run())


@celery_app.task(
    name="app.workers.notification_tasks.deliver_email_task",
    bind=True,
    acks_late=True,
)
def deliver_email_task(self: Any, delivery_id: str, event_type: str = "OPERATIONAL_ADVISORY") -> Dict[str, Any]:
    """Execute asynchronous email delivery for a single NotificationDelivery record."""
    processor = OutboxEventProcessor()
    return _run_async(processor.dispatch_delivery_by_id(uuid.UUID(delivery_id), event_type))


@celery_app.task(
    name="app.workers.notification_tasks.sweep_pending_outbox_task",
    bind=True,
)
def sweep_pending_outbox_task(self: Any, batch_size: int = 50) -> Dict[str, Any]:
    """Periodic PostgreSQL sweep to recover pending/lost outbox events onto logical queues."""
    processor = OutboxEventProcessor()

    async def _run() -> Dict[str, Any]:
        reclaimed = await processor.reclaim_abandoned_leases()
        claimed = await processor.claim_pending_events(batch_size=batch_size)
        enqueued_emails = 0
        processed = 0
        for item in claimed:
            jobs = await processor._orchestrate_claimed_item(item)
            processed += 1
            for job, ev_type in jobs:
                try:
                    deliver_email_task.apply_async(
                        args=[str(job.delivery_id), ev_type],
                        queue="notifications.email",
                        retry=False,
                    )
                    enqueued_emails += 1
                except Exception:
                    await processor.dispatch_delivery_by_id(job.delivery_id, ev_type)
        return {
            "reclaimed_leases": reclaimed,
            "claimed_events": len(claimed),
            "processed_events": processed,
            "enqueued_emails": enqueued_emails,
        }

    return _run_async(_run())


@celery_app.task(
    name="app.workers.notification_tasks.sweep_due_retries_task",
    bind=True,
)
def sweep_due_retries_task(self: Any, limit: int = 50) -> Dict[str, Any]:
    """Periodic PostgreSQL sweep for due RETRY_SCHEDULED and stale QUEUED email deliveries."""
    processor = OutboxEventProcessor()

    async def _run() -> Dict[str, Any]:
        due = await processor.get_due_retry_deliveries(limit=limit)
        dispatched = 0
        for delivery_id, ev_type in due:
            try:
                deliver_email_task.apply_async(
                    args=[str(delivery_id), ev_type],
                    queue="notifications.retry",
                    retry=False,
                )
                dispatched += 1
            except Exception:
                await processor.dispatch_delivery_by_id(delivery_id, ev_type)
        return {"due_retries_found": len(due), "dispatched_to_retry_queue": dispatched}

    return _run_async(_run())


@celery_app.task(
    name="app.workers.notification_tasks.monitor_notification_backlog_task",
    bind=True,
)
def monitor_notification_backlog_task(self: Any) -> Dict[str, int]:
    """Log authoritative PostgreSQL outbox, delivery, and dead-letter backlog metrics."""
    processor = OutboxEventProcessor()
    metrics = _run_async(processor.get_backlog_metrics())
    logger.info("Notification backlog metrics: %s", metrics)
    return metrics


@celery_app.task(
    name="app.workers.notification_tasks.sweep_sla_reminders_task",
    bind=True,
)
def sweep_sla_reminders_task(self: Any, batch_size: int = 50) -> Dict[str, int]:
    """Periodic deterministic sweep of persistent SLA reminder & escalation schedules."""
    from app.database.connection import AsyncSessionLocal
    from app.modules.notifications.sla_engine import SLANotificationEngine

    async def _run() -> Dict[str, int]:
        async with AsyncSessionLocal() as session:
            engine = SLANotificationEngine(session)
            stats = await engine.process_due_reminders(batch_size=batch_size)
            await session.commit()
            return stats

    return _run_async(_run())


@celery_app.task(
    name="app.workers.notification_tasks.process_digest_task",
    bind=True,
)
def process_digest_task(self: Any, frequency: str = "HOURLY_DIGEST") -> Dict[str, int]:
    """Aggregate and send scheduled Hourly or Daily notification digests."""
    from app.database.connection import AsyncSessionLocal
    from app.modules.notifications.digest import DigestProcessor

    async def _run() -> Dict[str, int]:
        async with AsyncSessionLocal() as session:
            proc = DigestProcessor(session)
            stats = await proc.process_frequency(frequency)
            await session.commit()
            return stats

    return _run_async(_run())


@celery_app.task(
    name="app.workers.notification_tasks.sweep_notification_retention_task",
    bind=True,
)
def sweep_notification_retention_task(self: Any) -> Dict[str, int]:
    """Daily retention & archival sweep preserving active, unresolved, and audit records."""
    from app.database.connection import AsyncSessionLocal
    from app.modules.notifications.retention import NotificationRetentionService

    async def _run() -> Dict[str, int]:
        async with AsyncSessionLocal() as session:
            stats = await NotificationRetentionService(session).run_retention_sweep()
            await session.commit()
            return stats

    return _run_async(_run())
