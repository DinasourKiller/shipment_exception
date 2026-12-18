"""Transactional Outbox enqueueing helpers for Domain Events.

Persists NotificationOutbox records inside the caller's active database transaction
so business state changes and event emissions succeed or roll back atomically.
Registers a post-commit hook to nudge Celery workers only after PostgreSQL commits.
"""

import inspect
import uuid
from datetime import datetime, timezone
from typing import Optional

from sqlalchemy import event as sa_event
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session

from app.core.domain_events import DomainEvent
from app.modules.notifications.models import NotificationOutbox, OutboxStatus


@sa_event.listens_for(Session, "after_commit")
def _dispatch_outbox_after_commit(sync_session: Session) -> None:
    """Best-effort publish of committed outbox events to Celery after DB commit."""
    pending = sync_session.info.pop("_pending_outbox_events", None)
    if not pending:
        return
    try:
        from app.workers.notification_tasks import dispatch_outbox_event_async

        for outbox_id, event_type, severity in pending:
            dispatch_outbox_event_async(outbox_id, event_type, severity)
    except Exception:
        # PostgreSQL outbox remains authoritative; Beat sweep will pick up pending rows
        pass


@sa_event.listens_for(Session, "after_rollback")
def _clear_outbox_after_rollback(sync_session: Session) -> None:
    """Discard queued broker nudges if the database transaction rolled back."""
    sync_session.info.pop("_pending_outbox_events", None)


async def enqueue_domain_event(
    session: AsyncSession,
    event: DomainEvent,
    available_at: Optional[datetime] = None,
) -> NotificationOutbox:
    """Add a DomainEvent to the transactional outbox within the caller's DB session.

    Does NOT commit the session and does NOT execute any external network I/O.
    """
    record = NotificationOutbox(
        id=uuid.uuid4(),
        event_id=event.event_id,
        event_type=event.event_type,
        event_version=event.event_version,
        source_module=event.source_module,
        aggregate_type=event.aggregate_type,
        aggregate_id=event.aggregate_id,
        actor_id=event.actor_id,
        correlation_id=event.correlation_id,
        event_payload=event.payload,
        occurred_at=event.occurred_at,
        processing_status=OutboxStatus.PENDING.value,
        attempt_count=0,
        available_at=available_at or datetime.now(timezone.utc),
    )
    session.add(record)
    flush_fn = getattr(session, "flush", None)
    if flush_fn is not None:
        flush_res = flush_fn()
        if inspect.isawaitable(flush_res):
            await flush_res

    severity = (event.payload or {}).get("severity")
    sync_session = getattr(session, "sync_session", None)
    info = getattr(sync_session, "info", None)
    if isinstance(info, dict):
        pending = info.setdefault("_pending_outbox_events", [])
        pending.append((record.id, record.event_type, severity))
    return record
