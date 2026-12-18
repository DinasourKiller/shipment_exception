"""Deterministic SLA Notification and Escalation Engine.

Computes independent Response and Resolution SLA timelines using validated
contractual SLA snapshots (never LLM), persists idempotent SLAReminderSchedule
records in PostgreSQL, revalidates eligibility immediately before dispatch,
and routes SLA events through the transactional outbox.
"""

import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional
from zoneinfo import ZoneInfo

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.domain_events import DomainEvent
from app.core.logging import get_logger
from app.modules.exceptions.models import ExceptionStatus, ShipmentException
from app.modules.notifications.models import SLAReminderSchedule, SLAReminderStatus
from app.modules.notifications.outbox import enqueue_domain_event
from app.modules.shipments.models import Shipment

logger = get_logger("control_tower.notifications.sla_engine")

DEFAULT_SLA_THRESHOLDS: List[int] = [50, 75, 90, 100, 125]
DEFAULT_RESPONSE_HOURS_BY_SEVERITY: Dict[str, float] = {
    "CRITICAL": 0.5,
    "HIGH": 1.0,
    "MEDIUM": 2.0,
    "LOW": 4.0,
}


def format_contractual_timestamp(dt: datetime, tz_name: str = "UTC") -> str:
    """Format a UTC datetime into the contractual timezone string deterministically."""
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    try:
        tz = ZoneInfo(tz_name or "UTC")
    except Exception:
        tz = timezone.utc
        tz_name = "UTC"
    local_dt = dt.astimezone(tz)
    return f"{local_dt.strftime('%Y-%m-%d %H:%M:%S')} ({tz_name})"


def format_remaining_duration(now: datetime, deadline: datetime) -> str:
    """Return human-readable remaining or overdue duration string."""
    delta_sec = int((deadline - now).total_seconds())
    if delta_sec <= 0:
        overdue_mins = max(1, abs(delta_sec) // 60)
        hrs, mins = divmod(overdue_mins, 60)
        return f"Overdue by {hrs}h {mins}m" if hrs else f"Overdue by {mins}m"
    rem_mins = max(1, delta_sec // 60)
    hrs, mins = divmod(rem_mins, 60)
    return f"{hrs}h {mins}m remaining" if hrs else f"{mins}m remaining"


class SLANotificationEngine:
    """Deterministic SLA reminder scheduler, evaluator, and cancellation engine."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    @staticmethod
    def _resolve_sla_context(exception: ShipmentException, shipment: Optional[Shipment]) -> Dict[str, Any]:
        meta = dict(exception.metadata_payload or {})
        sla_snap = dict(meta.get("sla_rule_snapshot") or {})
        tz_name = (
            sla_snap.get("contractual_timezone")
            or (shipment.raw_metadata or {}).get("contractual_timezone") if shipment else None
        ) or "UTC"
        grace_mins = int(sla_snap.get("grace_period_minutes") or 0)
        sla_version = int(sla_snap.get("version") or 1)
        thresholds = sla_snap.get("warning_thresholds") or DEFAULT_SLA_THRESHOLDS
        return {
            "sla_snap": sla_snap,
            "tz_name": str(tz_name),
            "grace_mins": grace_mins,
            "sla_version": sla_version,
            "thresholds": [int(t) for t in thresholds],
        }

    async def schedule_exception_reminders(
        self,
        exception: ShipmentException,
        shipment: Optional[Shipment] = None,
        reschedule_tag: str = "",
    ) -> int:
        """Persist deterministic Response & Resolution SLA reminders inside the active transaction."""
        now = datetime.now(timezone.utc)
        start_at = exception.created_at or now
        if start_at.tzinfo is None:
            start_at = start_at.replace(tzinfo=timezone.utc)

        ctx = self._resolve_sla_context(exception, shipment)
        sla_snap = ctx["sla_snap"]
        tz_name = ctx["tz_name"]
        grace_mins = ctx["grace_mins"]
        sla_version = ctx["sla_version"]
        thresholds = ctx["thresholds"]

        res_deadline = exception.sla_breach_at or (start_at + timedelta(hours=12))
        if res_deadline.tzinfo is None:
            res_deadline = res_deadline.replace(tzinfo=timezone.utc)
        res_effective_deadline = res_deadline + timedelta(minutes=grace_mins)
        res_total_secs = max(60.0, (res_effective_deadline - start_at).total_seconds())

        # Independent Response SLA timeline
        sev = str(exception.severity or "MEDIUM").upper()
        resp_hours = float(
            sla_snap.get("response_sla_hours")
            or sla_snap.get("pickup_deadline_hours")
            or DEFAULT_RESPONSE_HOURS_BY_SEVERITY.get(sev, 2.0)
        )
        # Ensure response deadline never exceeds half of resolution deadline
        resp_secs = min(resp_hours * 3600.0, res_total_secs * 0.5)
        resp_secs = max(300.0, resp_secs)
        resp_deadline = start_at + timedelta(seconds=resp_secs)

        timelines = [
            ("RESPONSE", resp_deadline, resp_secs),
            ("RESOLUTION", res_effective_deadline, res_total_secs),
        ]

        created_count = 0
        for sla_type, deadline, total_secs in timelines:
            for pct in thresholds:
                if pct <= 0:
                    continue
                if pct < 100:
                    event_type = f"SLA_{sla_type}_WARNING"
                elif pct == 100:
                    event_type = f"SLA_{sla_type}_BREACHED"
                else:
                    event_type = "SLA_ESCALATED"

                suffix = f":{reschedule_tag}" if reschedule_tag else ""
                reminder_key = f"{exception.id}:{sla_type}:{pct}:v{sla_version}{suffix}"[:128]
                existing = (
                    await self.session.execute(
                        select(SLAReminderSchedule.id).where(
                            SLAReminderSchedule.reminder_key == reminder_key
                        )
                    )
                ).scalar_one_or_none()
                if existing is not None:
                    continue

                scheduled_at = start_at + timedelta(seconds=(total_secs * (pct / 100.0)))
                row = SLAReminderSchedule(
                    id=uuid.uuid4(),
                    exception_id=exception.id,
                    shipment_id=exception.shipment_id,
                    sla_rule_id=exception.linked_sla_rule_id,
                    sla_type=sla_type,
                    threshold_pct=pct,
                    event_type=event_type,
                    reminder_key=reminder_key,
                    scheduled_at=scheduled_at,
                    sla_deadline_at=deadline,
                    contractual_timezone=tz_name,
                    status=SLAReminderStatus.SCHEDULED.value,
                    metadata_payload={
                        "severity": sev,
                        "rule_code": sla_snap.get("rule_code"),
                        "sla_version": sla_version,
                    },
                )
                self.session.add(row)
                created_count += 1

        if created_count:
            await self.session.flush()
        return created_count

    async def cancel_reminders_for_exception(
        self,
        exception_id: uuid.UUID,
        reason: str,
        sla_type: Optional[str] = None,
    ) -> int:
        """Cancel pending SCHEDULED reminders while preserving TRIGGERED history."""
        now = datetime.now(timezone.utc)
        filters = [
            SLAReminderSchedule.exception_id == exception_id,
            SLAReminderSchedule.status == SLAReminderStatus.SCHEDULED.value,
        ]
        if sla_type:
            filters.append(SLAReminderSchedule.sla_type == sla_type)

        stmt = (
            update(SLAReminderSchedule)
            .where(*filters)
            .values(
                status=SLAReminderStatus.CANCELLED.value,
                cancelled_at=now,
                cancellation_reason=reason[:255],
            )
        )
        res = await self.session.execute(stmt)
        return int(res.rowcount or 0)

    async def mark_sla_completed(
        self,
        exception: ShipmentException,
        actor_id: Optional[uuid.UUID] = None,
    ) -> None:
        """Cancel pending SLA reminders and emit SLA_COMPLETED through the transactional outbox."""
        await self.cancel_reminders_for_exception(
            exception.id, reason="Exception resolved or closed"
        )
        shp = getattr(exception, "shipment", None)
        carrier_obj = getattr(shp, "carrier", None) if shp else None
        await enqueue_domain_event(
            self.session,
            DomainEvent(
                event_type="SLA_COMPLETED",
                source_module="exceptions",
                aggregate_type="EXCEPTION",
                aggregate_id=exception.id,
                actor_id=actor_id,
                payload={
                    "exception_id": str(exception.id),
                    "shipment_id": str(exception.shipment_id),
                    "tracking_number": getattr(shp, "tracking_number", None) if shp else None,
                    "reference_number": getattr(shp, "external_reference", None) if shp else None,
                    "carrier_code": getattr(shp, "carrier_code", None) if shp else None,
                    "carrier_email": getattr(carrier_obj, "contact_email", None) if carrier_obj else None,
                    "assigned_to_user_id": str(getattr(exception, "assigned_to_user_id", None)) if getattr(exception, "assigned_to_user_id", None) else None,
                    "severity": getattr(exception, "severity", None),
                    "sla_type": "RESOLUTION",
                    "breach_status": getattr(exception, "resolution_sla_status", None) or "MET_SLA",
                    "summary": f"SLA completed for exception {getattr(exception, 'title', exception.id)}.",
                },
            ),
        )

    async def process_due_reminders(self, batch_size: int = 50) -> Dict[str, int]:
        """Claim due SCHEDULED reminders, revalidate exception state, and emit outbox events."""
        now = datetime.now(timezone.utc)
        stmt = (
            select(SLAReminderSchedule)
            .where(
                SLAReminderSchedule.status == SLAReminderStatus.SCHEDULED.value,
                SLAReminderSchedule.scheduled_at <= now,
            )
            .order_by(SLAReminderSchedule.scheduled_at.asc())
            .limit(batch_size)
            .with_for_update(skip_locked=True)
        )
        due_rows = list((await self.session.execute(stmt)).scalars().all())
        stats = {"claimed": len(due_rows), "triggered": 0, "cancelled": 0, "suppressed": 0}

        terminal_exc_statuses = {
            ExceptionStatus.RESOLVED.value,
            ExceptionStatus.CLOSED.value,
            ExceptionStatus.DISMISSED.value,
        }
        for rem in due_rows:
            exc = (
                await self.session.execute(
                    select(ShipmentException).where(ShipmentException.id == rem.exception_id)
                )
            ).scalar_one_or_none()
            shp = (
                await self.session.execute(
                    select(Shipment).where(Shipment.id == rem.shipment_id)
                )
            ).scalar_one_or_none()

            if exc is None or (exc.status or "").upper() in terminal_exc_statuses:
                rem.status = SLAReminderStatus.CANCELLED.value
                rem.cancelled_at = now
                rem.cancellation_reason = f"Exception status is {exc.status if exc else 'MISSING'}"
                stats["cancelled"] += 1
                continue

            if shp is not None and (shp.status or "").upper() in {"DELIVERED", "CANCELLED", "CLOSED"}:
                rem.status = SLAReminderStatus.CANCELLED.value
                rem.cancelled_at = now
                rem.cancellation_reason = f"Shipment status is {shp.status}"
                stats["cancelled"] += 1
                continue

            exc_meta = dict(exc.metadata_payload or {})
            if exc_meta.get("sla_paused") or (shp and (shp.status or "").upper() == "ON_HOLD"):
                rem.status = SLAReminderStatus.SUPPRESSED.value
                rem.cancelled_at = now
                rem.cancellation_reason = "SLA paused or shipment on hold"
                stats["suppressed"] += 1
                continue

            if rem.sla_type == "RESPONSE" and (exc.status or "").upper() != ExceptionStatus.OPEN.value:
                rem.status = SLAReminderStatus.CANCELLED.value
                rem.cancelled_at = now
                rem.cancellation_reason = f"Response SLA satisfied (status: {exc.status})"
                stats["cancelled"] += 1
                continue

            # Update exception breach flag deterministically if 100% RESOLUTION breached
            if rem.event_type == "SLA_RESOLUTION_BREACHED" and not exc.is_sla_breached:
                exc.is_sla_breached = True
                exc.resolution_sla_status = "SLA_BREACHED"

            deadline_str = format_contractual_timestamp(rem.sla_deadline_at, rem.contractual_timezone)
            remaining_str = format_remaining_duration(now, rem.sla_deadline_at)
            ref = (
                getattr(shp, "tracking_number", None)
                or getattr(shp, "external_reference", None)
                or str(rem.shipment_id)[:8]
            )
            carrier_obj = getattr(shp, "carrier", None) if shp else None
            required_action = (
                "Acknowledge and assign recovery owner immediately."
                if rem.sla_type == "RESPONSE"
                else "Complete carrier recovery and confirm operational resolution."
            )
            if rem.event_type == "SLA_ESCALATED":
                required_action = "Management escalation: intervene immediately to mitigate SLA exposure."

            outbox_rec = await enqueue_domain_event(
                self.session,
                DomainEvent(
                    event_type=rem.event_type,
                    source_module="notifications.sla_engine",
                    aggregate_type="EXCEPTION",
                    aggregate_id=exc.id,
                    actor_id=None,
                    payload={
                        "exception_id": str(exc.id),
                        "exception_reference": str(exc.id)[:8].upper(),
                        "shipment_id": str(rem.shipment_id),
                        "shipment_number": ref,
                        "tracking_number": getattr(shp, "tracking_number", None) if shp else None,
                        "reference_number": getattr(shp, "external_reference", None) if shp else None,
                        "carrier_code": getattr(shp, "carrier_code", None) if shp else None,
                        "carrier_email": getattr(carrier_obj, "contact_email", None) if carrier_obj else None,
                        "customer_email": getattr(shp, "customer_email", None) if shp else None,
                        "assigned_to_user_id": str(exc.assigned_to_user_id) if exc.assigned_to_user_id else None,
                        "severity": exc.severity,
                        "sla_type": rem.sla_type,
                        "threshold_pct": rem.threshold_pct,
                        "sla_deadline": deadline_str,
                        "contractual_timezone": rem.contractual_timezone,
                        "remaining_duration": remaining_str,
                        "breach_status": "BREACHED" if rem.threshold_pct >= 100 else "AT_RISK",
                        "required_action": required_action,
                        "entity_url": f"/exceptions/{exc.id}",
                    },
                ),
            )
            rem.status = SLAReminderStatus.TRIGGERED.value
            rem.triggered_at = now
            rem.outbox_event_id = outbox_rec.id
            stats["triggered"] += 1

        await self.session.flush()
        return stats
