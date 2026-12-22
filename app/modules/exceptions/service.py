"""Shipment Exception Management Service.

Coordinates anomaly detection rules, SLA deadline tracking,
exception lifecycle state transitions, and upstream Mendix synchronization.
"""

import math
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional, Set, Tuple
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import (
    EntityNotFoundException,
    ValidationException,
)
from app.core.logging import get_logger
from app.integrations.mendix.client import MendixClient
from app.modules.exceptions.models import (
    ExceptionAction,
    ExceptionSeverity,
    ExceptionStatus,
    ExceptionType,
    ShipmentException,
)
from app.modules.exceptions.repository import ExceptionRepository
from app.modules.exceptions.schemas import (
    ExceptionAssignRequest,
    ExceptionCloseRequest,
    ExceptionCommentRequest,
    ExceptionCreateRequest,
    ExceptionEscalateRequest,
    ExceptionRecommendRequest,
    ExceptionResolveRequest,
    ExceptionResponse,
    ExceptionStatusUpdateRequest,
    PaginatedExceptionResponse,
)
from app.modules.shipments.models import Shipment
from app.modules.shipments.repository import ShipmentRepository
from app.modules.tracking.repository import TrackingRepository

logger = get_logger("control_tower.exceptions.service")

# Permitted state machine transitions
ALLOWED_TRANSITIONS: Dict[str, Set[str]] = {
    ExceptionStatus.OPEN.value: {
        ExceptionStatus.ACKNOWLEDGED.value,
        ExceptionStatus.UNDER_ANALYSIS.value,
        ExceptionStatus.SOLUTION_PROPOSED.value,
        ExceptionStatus.AWAITING_CARRIER_RESPONSE.value,
        ExceptionStatus.ACTION_RECOMMENDED.value,
        ExceptionStatus.AWAITING_CARRIER_ACTION.value,
        ExceptionStatus.INVESTIGATING.value,
        ExceptionStatus.ESCALATED.value,
        ExceptionStatus.RESOLVING.value,
        ExceptionStatus.RESOLVED.value,
        ExceptionStatus.CLOSED.value,
        ExceptionStatus.DISMISSED.value,
    },
    ExceptionStatus.ACKNOWLEDGED.value: {
        ExceptionStatus.UNDER_ANALYSIS.value,
        ExceptionStatus.SOLUTION_PROPOSED.value,
        ExceptionStatus.AWAITING_CARRIER_RESPONSE.value,
        ExceptionStatus.ACTION_RECOMMENDED.value,
        ExceptionStatus.AWAITING_CARRIER_ACTION.value,
        ExceptionStatus.INVESTIGATING.value,
        ExceptionStatus.ESCALATED.value,
        ExceptionStatus.DISMISSED.value,
    },
    ExceptionStatus.UNDER_ANALYSIS.value: {
        ExceptionStatus.SOLUTION_PROPOSED.value,
        ExceptionStatus.AWAITING_CARRIER_RESPONSE.value,
        ExceptionStatus.ACTION_RECOMMENDED.value,
        ExceptionStatus.AWAITING_CARRIER_ACTION.value,
        ExceptionStatus.ESCALATED.value,
        ExceptionStatus.IN_PROGRESS.value,
    },
    ExceptionStatus.SOLUTION_PROPOSED.value: {
        ExceptionStatus.AWAITING_CARRIER_RESPONSE.value,
        ExceptionStatus.ACCEPTED.value,
        ExceptionStatus.IN_PROGRESS.value,
        ExceptionStatus.UNDER_ANALYSIS.value,
        ExceptionStatus.ESCALATED.value,
        ExceptionStatus.CLOSED.value,
    },
    ExceptionStatus.AWAITING_CARRIER_RESPONSE.value: {
        ExceptionStatus.ACCEPTED.value,
        ExceptionStatus.IN_PROGRESS.value,
        ExceptionStatus.UNDER_VERIFICATION.value,
        ExceptionStatus.RESOLUTION_SUBMITTED.value,
        ExceptionStatus.SOLUTION_PROPOSED.value,
        ExceptionStatus.UNDER_ANALYSIS.value,
        ExceptionStatus.ESCALATED.value,
        ExceptionStatus.CLOSED.value,
    },
    ExceptionStatus.ACCEPTED.value: {
        ExceptionStatus.IN_PROGRESS.value,
        ExceptionStatus.UNDER_VERIFICATION.value,
        ExceptionStatus.SOLUTION_PROPOSED.value,
        ExceptionStatus.ESCALATED.value,
        ExceptionStatus.CLOSED.value,
    },
    ExceptionStatus.ACTION_RECOMMENDED.value: {
        ExceptionStatus.AWAITING_CARRIER_RESPONSE.value,
        ExceptionStatus.AWAITING_CARRIER_ACTION.value,
        ExceptionStatus.ACCEPTED.value,
        ExceptionStatus.IN_PROGRESS.value,
        ExceptionStatus.ESCALATED.value,
        ExceptionStatus.CLOSED.value,
    },
    ExceptionStatus.AWAITING_CARRIER_ACTION.value: {
        ExceptionStatus.ACCEPTED.value,
        ExceptionStatus.IN_PROGRESS.value,
        ExceptionStatus.UNDER_VERIFICATION.value,
        ExceptionStatus.RESOLUTION_SUBMITTED.value,
        ExceptionStatus.RESOLVED.value,
        ExceptionStatus.UNDER_ANALYSIS.value,
        ExceptionStatus.ESCALATED.value,
        ExceptionStatus.CLOSED.value,
    },
    ExceptionStatus.IN_PROGRESS.value: {
        ExceptionStatus.UNDER_VERIFICATION.value,
        ExceptionStatus.RESOLUTION_SUBMITTED.value,
        ExceptionStatus.RESOLVED.value,
        ExceptionStatus.SOLUTION_PROPOSED.value,
        ExceptionStatus.UNDER_ANALYSIS.value,
        ExceptionStatus.ESCALATED.value,
    },
    ExceptionStatus.UNDER_VERIFICATION.value: {
        ExceptionStatus.RESOLVED.value,
        ExceptionStatus.CLOSED.value,
        ExceptionStatus.SOLUTION_PROPOSED.value,
        ExceptionStatus.AWAITING_CARRIER_RESPONSE.value,
        ExceptionStatus.IN_PROGRESS.value,
        ExceptionStatus.UNDER_ANALYSIS.value,
        ExceptionStatus.ESCALATED.value,
    },
    ExceptionStatus.RESOLUTION_SUBMITTED.value: {
        ExceptionStatus.UNDER_VERIFICATION.value,
        ExceptionStatus.RESOLVED.value,
        ExceptionStatus.AWAITING_CARRIER_RESPONSE.value,
        ExceptionStatus.AWAITING_CARRIER_ACTION.value,
        ExceptionStatus.UNDER_ANALYSIS.value,
    },
    ExceptionStatus.INVESTIGATING.value: {
        ExceptionStatus.UNDER_ANALYSIS.value,
        ExceptionStatus.SOLUTION_PROPOSED.value,
        ExceptionStatus.AWAITING_CARRIER_RESPONSE.value,
        ExceptionStatus.ACTION_RECOMMENDED.value,
        ExceptionStatus.AWAITING_CARRIER_ACTION.value,
        ExceptionStatus.ESCALATED.value,
        ExceptionStatus.RESOLVING.value,
        ExceptionStatus.RESOLVED.value,
        ExceptionStatus.CLOSED.value,
    },
    ExceptionStatus.ESCALATED.value: {
        ExceptionStatus.UNDER_ANALYSIS.value,
        ExceptionStatus.SOLUTION_PROPOSED.value,
        ExceptionStatus.AWAITING_CARRIER_RESPONSE.value,
        ExceptionStatus.ACTION_RECOMMENDED.value,
        ExceptionStatus.AWAITING_CARRIER_ACTION.value,
        ExceptionStatus.INVESTIGATING.value,
        ExceptionStatus.IN_PROGRESS.value,
        ExceptionStatus.RESOLVING.value,
        ExceptionStatus.RESOLVED.value,
        ExceptionStatus.CLOSED.value,
    },
    ExceptionStatus.RESOLVING.value: {
        ExceptionStatus.IN_PROGRESS.value,
        ExceptionStatus.UNDER_VERIFICATION.value,
        ExceptionStatus.RESOLUTION_SUBMITTED.value,
        ExceptionStatus.INVESTIGATING.value,
        ExceptionStatus.ESCALATED.value,
        ExceptionStatus.RESOLVED.value,
        ExceptionStatus.CLOSED.value,
    },
    ExceptionStatus.RESOLVED.value: {
        ExceptionStatus.CLOSED.value,
        ExceptionStatus.REOPENED.value,
        ExceptionStatus.UNDER_ANALYSIS.value,
        ExceptionStatus.SOLUTION_PROPOSED.value,
        ExceptionStatus.AWAITING_CARRIER_RESPONSE.value,
        ExceptionStatus.AWAITING_CARRIER_ACTION.value,
        ExceptionStatus.INVESTIGATING.value,  # Reopening for investigation
    },
    ExceptionStatus.CLOSED.value: set(),  # Terminal state in transition matrix; controlled reopen via reopen_exception()
    ExceptionStatus.REOPENED.value: {
        ExceptionStatus.UNDER_ANALYSIS.value,
        ExceptionStatus.SOLUTION_PROPOSED.value,
        ExceptionStatus.AWAITING_CARRIER_RESPONSE.value,
        ExceptionStatus.ACTION_RECOMMENDED.value,
        ExceptionStatus.INVESTIGATING.value,
        ExceptionStatus.ESCALATED.value,
    },
    ExceptionStatus.DISMISSED.value: set(),
}

# SLA resolution windows in hours based on severity
DEFAULT_SLA_HOURS: Dict[str, int] = {
    ExceptionSeverity.CRITICAL.value: 2,
    ExceptionSeverity.HIGH.value: 4,
    ExceptionSeverity.MEDIUM.value: 12,
    ExceptionSeverity.LOW.value: 24,
}


class ExceptionService:
    """Domain service managing shipment exception life cycle and anomaly detection."""

    def __init__(self, session: AsyncSession, mendix_client: Optional[MendixClient] = None):
        self.session = session
        self.repository = ExceptionRepository(session)
        self.shipment_repo = ShipmentRepository(session)
        self.tracking_repo = TrackingRepository(session)
        self.mendix_client = mendix_client or MendixClient()

    @staticmethod
    def calculate_default_sla(severity: str, from_time: Optional[datetime] = None) -> datetime:
        """Calculate SLA deadline based on urgency severity."""
        base_time = from_time or datetime.now(timezone.utc)
        hours = DEFAULT_SLA_HOURS.get(severity, 12)
        return base_time + timedelta(hours=hours)

    async def create_exception(
        self,
        request: ExceptionCreateRequest,
        actor_id: Optional[uuid.UUID] = None,
        deduplicate: bool = False,
    ) -> ShipmentException:
        """Creates a new operational exception (or deduplicates active matching correlation) and logs audit trail."""
        shipment = await self.shipment_repo.get_by_id(request.shipment_id)
        if not shipment:
            raise EntityNotFoundException("Shipment", request.shipment_id)

        allowed_info = await self.get_allowed_exception_types_for_shipment(request.shipment_id)
        if allowed_info.get("has_carrier_sla") and request.exception_type.value not in allowed_info["allowed_types"]:
            allowed_str = ", ".join(allowed_info["allowed_types"]) or "None"
            raise ValidationException(
                f"Exception type '{request.exception_type.value}' is not covered by carrier '{shipment.carrier_name}' SLA agreement. "
                f"Allowed categories: {allowed_str}."
            )

        meta_in = dict(request.metadata_payload or {})
        corr_id = meta_in.get("correlation_id")
        if not corr_id and deduplicate:
            corr_id = f"{request.shipment_id}:{request.exception_type.value}"

        if corr_id:
            from sqlalchemy import select as sa_select
            active_stmt = sa_select(ShipmentException).where(
                ShipmentException.shipment_id == request.shipment_id,
                ShipmentException.correlation_id == str(corr_id),
                ShipmentException.status.notin_(
                    [ExceptionStatus.RESOLVED.value, ExceptionStatus.CLOSED.value, ExceptionStatus.DISMISSED.value]
                ),
            )
            existing_exc = (await self.session.execute(active_stmt)).scalars().first()
            if existing_exc:
                now = datetime.now(timezone.utc)
                existing_exc.occurrence_count = (existing_exc.occurrence_count or 1) + 1
                existing_exc.last_detected_at = now
                ex_meta = dict(existing_exc.metadata_payload or {})
                obs = list(ex_meta.get("observations") or [])
                obs.append(
                    {
                        "observed_at": now.isoformat(),
                        "description": request.description,
                        "severity": request.severity.value,
                        "payload": meta_in,
                    }
                )
                ex_meta["observations"] = obs[-25:]
                existing_exc.metadata_payload = ex_meta
                sev_rank = {"LOW": 1, "MEDIUM": 2, "HIGH": 3, "CRITICAL": 4}
                if sev_rank.get(request.severity.value, 0) > sev_rank.get(existing_exc.severity, 0):
                    existing_exc.severity = request.severity.value
                await self.repository.update(existing_exc)
                await self.repository.add_audit_log(
                    exception_id=existing_exc.id,
                    action=ExceptionAction.DEDUPLICATED.value,
                    actor_id=actor_id,
                    new_state={"occurrence_count": existing_exc.occurrence_count, "severity": existing_exc.severity},
                    comment=f"Deduplicated repeated condition ({corr_id}): {request.description}",
                )
                return await self.repository.get_by_id(existing_exc.id)

        now_ts = datetime.now(timezone.utc)
        sla_rule, sla_snap = await self._resolve_carrier_sla_rule(shipment, request.severity.value)
        if sla_snap:
            meta_in["sla_rule_snapshot"] = sla_snap

        sla_deadline = request.sla_breach_at
        if not sla_deadline:
            if sla_snap and sla_snap.get("delivery_deadline_hours"):
                sla_hours = max(1.0, float(sla_snap["delivery_deadline_hours"]))
            else:
                sla_hours = float(DEFAULT_SLA_HOURS.get(request.severity.value, 12))
            sla_deadline = now_ts + timedelta(hours=sla_hours)

        est_resolve_at = sla_deadline
        exception = ShipmentException(
            id=uuid.uuid4(),
            shipment_id=request.shipment_id,
            exception_type=request.exception_type.value,
            severity=request.severity.value,
            status=ExceptionStatus.OPEN.value,
            title=request.title,
            description=request.description,
            assigned_to_user_id=None,
            sla_breach_at=sla_deadline,
            is_sla_breached=False,
            linked_sla_rule_id=sla_rule.id if sla_rule else None,
            estimated_resolve_at=est_resolve_at,
            resolution_sla_status="ON_TRACK",
            assessed_penalty_currency=(sla_snap.get("contractual_currency") if sla_snap else "USD") or "USD",
            metadata_payload=meta_in,
            correlation_id=str(corr_id) if corr_id else None,
            occurrence_count=1,
            first_detected_at=now_ts,
            last_detected_at=now_ts,
        )

        await self.repository.create(exception)
        if sla_snap:
            await self.repository.add_audit_log(
                exception_id=exception.id,
                action="SLA_RULE_BOUND",
                actor_id=actor_id,
                carrier_code=shipment.carrier_code if shipment else None,
                new_state=sla_snap,
                comment=f"Bound carrier SLA rule {sla_snap.get('rule_code')} (grace {sla_snap.get('grace_period_minutes')}m, penalty {sla_snap.get('contractual_currency')} {sla_snap.get('delay_penalty_per_hour')}/hr).",
            )

        await self.repository.add_audit_log(
            exception_id=exception.id,
            action=ExceptionAction.CREATED.value,
            actor_id=actor_id,
            new_state={
                "status": exception.status,
                "severity": exception.severity,
                "type": exception.exception_type,
                "title": exception.title,
                "sla_breach_at": sla_deadline.isoformat(),
            },
            comment="Exception initialized",
        )

        # Record cryptographically hash-chained system audit log (Phase 15)
        try:
            from app.modules.audit.service import AuditService
            audit_svc = AuditService(self.session)
            await audit_svc.record_event(
                action="EXCEPTION_CREATED",
                resource_type="EXCEPTION",
                resource_id=str(exception.id),
                actor_id=actor_id,
                state_after={
                    "status": exception.status,
                    "severity": exception.severity,
                    "type": exception.exception_type,
                    "title": exception.title,
                },
                diff_summary={"created": True, "type": exception.exception_type, "severity": exception.severity},
            )
        except Exception as audit_err:
            logger.debug("System audit recording skipped: %s", audit_err)

        # Notify Mendix upstream if applicable
        await self._dispatch_upstream_notification(shipment, exception)

        # Broadcast real-time exception trigger to WebSocket subscribers
        try:
            from app.modules.realtime.broadcaster import broadcaster
            from app.modules.realtime.schemas import CHANNEL_ALERTS_ALL, EVENT_EXCEPTION_TRIGGERED
            broadcaster.publish_nowait(
                channel=CHANNEL_ALERTS_ALL,
                event_type=EVENT_EXCEPTION_TRIGGERED,
                payload={
                    "exception_id": str(exception.id),
                    "shipment_id": str(exception.shipment_id),
                    "severity": exception.severity,
                    "exception_type": exception.exception_type,
                    "title": exception.title,
                    "description": exception.description,
                    "status": exception.status,
                    "sla_breach_at": exception.sla_breach_at.isoformat() if exception.sla_breach_at else None,
                },
            )
        except Exception as b_err:
            logger.debug("Real-time broadcast skipped: %s", b_err)

        # Enqueue transactional outbox event (no external I/O inside DB transaction)
        from app.core.domain_events import DomainEvent
        from app.modules.notifications.outbox import enqueue_domain_event

        carrier_email = (
            getattr(shipment.carrier, "contact_email", None)
            if shipment and hasattr(shipment, "carrier") and shipment.carrier
            else None
        )
        await enqueue_domain_event(
            self.session,
            DomainEvent(
                event_type="EXCEPTION_CREATED",
                source_module="exceptions",
                aggregate_type="EXCEPTION",
                aggregate_id=exception.id,
                actor_id=actor_id,
                payload={
                    "exception_id": str(exception.id),
                    "shipment_id": str(exception.shipment_id),
                    "tracking_number": getattr(shipment, "tracking_number", None) if shipment else None,
                    "reference_number": getattr(shipment, "external_reference", None) if shipment else None,
                    "exception_type": exception.exception_type,
                    "severity": exception.severity,
                    "title": exception.title,
                    "description": exception.description,
                    "carrier_email": carrier_email,
                    "customer_email": getattr(shipment, "customer_email", None) if shipment else None,
                },
            ),
        )

        # Schedule deterministic Response & Resolution SLA reminders in same transaction
        from app.modules.notifications.sla_engine import SLANotificationEngine

        await SLANotificationEngine(self.session).schedule_exception_reminders(exception, shipment)

        # Reload with all relationship data
        return await self.repository.get_by_id(exception.id)

    async def get_exception(self, exception_id: uuid.UUID) -> ShipmentException:
        """Retrieve exception by ID with full audit logs and shipment context."""
        exception = await self.repository.get_by_id(exception_id)
        if not exception:
            raise EntityNotFoundException("ShipmentException", exception_id)
        return exception

    async def list_exceptions(
        self,
        page: int = 1,
        page_size: int = 20,
        shipment_id: Optional[uuid.UUID] = None,
        status: Optional[str] = None,
        severity: Optional[str] = None,
        exception_type: Optional[str] = None,
        assigned_to_user_id: Optional[uuid.UUID] = None,
        is_sla_breached: Optional[bool] = None,
        search: Optional[str] = None,
        carrier_tokens: Optional[Set[str]] = None,
    ) -> PaginatedExceptionResponse:
        """Query paginated exceptions with multi-dimensional filtering."""
        # Check and update any newly breached SLAs
        await self.repository.check_and_mark_sla_breaches()

        items, total = await self.repository.list_exceptions(
            page=page,
            page_size=page_size,
            shipment_id=shipment_id,
            status=status,
            severity=severity,
            exception_type=exception_type,
            assigned_to_user_id=assigned_to_user_id,
            is_sla_breached=is_sla_breached,
            search=search,
            carrier_tokens=carrier_tokens,
        )

        total_pages = math.ceil(total / page_size) if total > 0 else 1

        return PaginatedExceptionResponse(
            items=[ExceptionResponse.model_validate(item) for item in items],
            total=total,
            page=page,
            page_size=page_size,
            total_pages=total_pages,
        )

    async def list_by_shipment(self, shipment_id: uuid.UUID) -> List[ShipmentException]:
        """Fetch all exceptions for a given shipment."""
        shipment = await self.shipment_repo.get_by_id(shipment_id)
        if not shipment:
            raise EntityNotFoundException("Shipment", shipment_id)
        return await self.repository.list_by_shipment_id(shipment_id)

    async def update_status(
        self,
        exception_id: uuid.UUID,
        request: ExceptionStatusUpdateRequest,
        actor_id: Optional[uuid.UUID] = None,
    ) -> ShipmentException:
        """Transitions exception lifecycle status enforcing state machine integrity."""
        exception = await self.get_exception(exception_id)
        old_status = exception.status
        new_status = request.status.value

        if old_status == new_status:
            return exception

        allowed = ALLOWED_TRANSITIONS.get(old_status, set())
        if new_status not in allowed:
            raise ValidationException(
                f"Illegal exception lifecycle transition from '{old_status}' to '{new_status}'. "
                f"Permitted transitions: {sorted(list(allowed)) or 'None (Terminal state)'}"
            )

        now = datetime.now(timezone.utc)
        exception.status = new_status
        if new_status == ExceptionStatus.RESOLVED.value and not exception.resolved_at:
            exception.resolved_at = now
        elif new_status == ExceptionStatus.CLOSED.value and not exception.closed_at:
            exception.closed_at = now

        await self.repository.update(exception)

        await self.repository.add_audit_log(
            exception_id=exception.id,
            action=ExceptionAction.STATUS_CHANGED.value,
            actor_id=actor_id,
            previous_state={"status": old_status},
            new_state={"status": new_status},
            comment=request.comment or f"Status changed from {old_status} to {new_status}",
        )

        # Notify upstream if resolved or closed
        if new_status in (ExceptionStatus.RESOLVED.value, ExceptionStatus.CLOSED.value):
            await self._dispatch_upstream_notification(exception.shipment, exception)

        return await self.repository.get_by_id(exception.id)

    async def assign_exception(
        self,
        exception_id: uuid.UUID,
        request: ExceptionAssignRequest,
        actor_id: Optional[uuid.UUID] = None,
    ) -> ShipmentException:
        """Assign or reassign an exception to an operator user."""
        exception = await self.get_exception(exception_id)
        old_assignee = exception.assigned_to_user_id

        exception.assigned_to_user_id = request.assigned_to_user_id
        if exception.status == ExceptionStatus.OPEN.value:
            exception.status = ExceptionStatus.INVESTIGATING.value

        await self.repository.update(exception)

        await self.repository.add_audit_log(
            exception_id=exception.id,
            action=ExceptionAction.ASSIGNED.value,
            actor_id=actor_id,
            previous_state={"assigned_to_user_id": str(old_assignee) if old_assignee else None},
            new_state={
                "assigned_to_user_id": str(request.assigned_to_user_id) if request.assigned_to_user_id else None,
                "status": exception.status,
            },
            comment=request.comment or "Exception reassigned",
        )

        await self._emit_exception_event(exception, "EXCEPTION_ASSIGNED", actor_id=actor_id)
        return await self.repository.get_by_id(exception.id)

    async def _emit_exception_event(
        self,
        exception: ShipmentException,
        event_type: str,
        actor_id: Optional[uuid.UUID] = None,
        extra: Optional[Dict[str, Any]] = None,
    ) -> None:
        from app.core.domain_events import DomainEvent
        from app.modules.notifications.outbox import enqueue_domain_event

        shp = getattr(exception, "shipment", None)
        carrier_obj = getattr(shp, "carrier", None) if shp else None
        payload: Dict[str, Any] = {
            "exception_id": str(exception.id),
            "shipment_id": str(exception.shipment_id),
            "tracking_number": getattr(shp, "tracking_number", None) if shp else None,
            "reference_number": getattr(shp, "external_reference", None) if shp else None,
            "carrier_code": getattr(shp, "carrier_code", None) if shp else None,
            "carrier_email": getattr(carrier_obj, "contact_email", None) if carrier_obj else None,
            "customer_email": getattr(shp, "customer_email", None) if shp else None,
            "assigned_to_user_id": str(getattr(exception, "assigned_to_user_id", None)) if getattr(exception, "assigned_to_user_id", None) else None,
            "exception_type": getattr(exception, "exception_type", None),
            "severity": getattr(exception, "severity", None),
            "title": getattr(exception, "title", None),
            "description": getattr(exception, "description", None),
        }
        if extra:
            payload.update(extra)
        await enqueue_domain_event(
            self.session,
            DomainEvent(
                event_type=event_type,
                source_module="exceptions",
                aggregate_type="EXCEPTION",
                aggregate_id=exception.id,
                actor_id=actor_id,
                payload=payload,
            ),
        )

    async def escalate_exception(
        self,
        exception_id: uuid.UUID,
        request: ExceptionEscalateRequest,
        actor_id: Optional[uuid.UUID] = None,
    ) -> ShipmentException:
        """Escalate an exception to a higher severity and update status."""
        exception = await self.get_exception(exception_id)
        if exception.status == ExceptionStatus.CLOSED.value:
            raise ValidationException("Cannot escalate a closed exception.")

        old_severity = exception.severity
        new_severity = request.severity.value if request.severity else ExceptionSeverity.CRITICAL.value

        old_status = exception.status
        exception.severity = new_severity
        exception.status = ExceptionStatus.ESCALATED.value

        # Tighten SLA if newly elevated to CRITICAL
        now = datetime.now(timezone.utc)
        if new_severity == ExceptionSeverity.CRITICAL.value:
            exception.sla_breach_at = min(
                exception.sla_breach_at or (now + timedelta(hours=2)),
                now + timedelta(hours=2),
            )

        await self.repository.update(exception)

        await self.repository.add_audit_log(
            exception_id=exception.id,
            action=ExceptionAction.ESCALATED.value,
            actor_id=actor_id,
            previous_state={"severity": old_severity, "status": old_status},
            new_state={"severity": new_severity, "status": exception.status, "reason": request.reason},
            comment=f"Escalated: {request.reason}",
        )

        try:
            from app.modules.audit.service import AuditService
            audit_svc = AuditService(self.session)
            await audit_svc.record_event(
                action="EXCEPTION_ESCALATED",
                resource_type="EXCEPTION",
                resource_id=str(exception.id),
                actor_id=actor_id,
                state_before={"severity": old_severity, "status": old_status},
                state_after={"severity": new_severity, "status": exception.status, "reason": request.reason},
                diff_summary={
                    "severity": {"from": old_severity, "to": new_severity},
                    "status": {"from": old_status, "to": exception.status},
                },
            )
        except Exception as audit_err:
            logger.debug("System audit recording skipped: %s", audit_err)

        await self._dispatch_upstream_notification(exception.shipment, exception)
        await self._emit_exception_event(
            exception,
            "EXCEPTION_ESCALATED",
            actor_id=actor_id,
            extra={"old_severity": old_severity, "new_severity": new_severity, "reason": request.reason},
        )
        if old_severity != new_severity:
            await self._emit_exception_event(
                exception,
                "EXCEPTION_SEVERITY_CHANGED",
                actor_id=actor_id,
                extra={"old_severity": old_severity, "new_severity": new_severity},
            )

        # Broadcast real-time exception escalation to WebSocket subscribers
        try:
            from app.modules.realtime.broadcaster import broadcaster
            from app.modules.realtime.schemas import CHANNEL_ALERTS_ALL, EVENT_EXCEPTION_ESCALATED
            broadcaster.publish_nowait(
                channel=CHANNEL_ALERTS_ALL,
                event_type=EVENT_EXCEPTION_ESCALATED,
                payload={
                    "exception_id": str(exception.id),
                    "shipment_id": str(exception.shipment_id),
                    "old_severity": old_severity,
                    "new_severity": new_severity,
                    "reason": request.reason,
                    "status": exception.status,
                },
            )
        except Exception as b_err:
            logger.debug("Real-time broadcast skipped: %s", b_err)

        return await self.repository.get_by_id(exception.id)

    async def resolve_exception(
        self,
        exception_id: uuid.UUID,
        request: ExceptionResolveRequest,
        actor_id: Optional[uuid.UUID] = None,
        actor_name: Optional[str] = None,
        actor_role: Optional[str] = None,
        carrier_code: Optional[str] = None,
    ) -> ShipmentException:
        """Mark an exception RESOLVED and document root cause and resolution actions."""
        exception = await self.get_exception(exception_id)
        if exception.status == ExceptionStatus.CLOSED.value:
            raise ValidationException("Exception is already closed.")

        old_status = exception.status
        now = datetime.now(timezone.utc)

        exception.status = ExceptionStatus.RESOLVED.value
        exception.root_cause = request.root_cause
        exception.resolution_notes = request.resolution_notes
        if getattr(request, "evidence_urls", None):
            exception.resolution_evidence = list(dict.fromkeys([*(exception.resolution_evidence or []), *request.evidence_urls]))
        exception.resolved_by_user_id = actor_id
        exception.resolved_by_name = actor_name
        exception.resolved_by_role = actor_role
        exception.resolved_at = now
        await self.evaluate_resolution_sla(exception, now, actor_id=actor_id, actor_name=actor_name, actor_role=actor_role)

        await self.repository.update(exception)

        await self.repository.add_audit_log(
            exception_id=exception.id,
            action=ExceptionAction.RESOLVED.value,
            actor_id=actor_id,
            actor_name=actor_name,
            actor_role=actor_role,
            carrier_code=carrier_code or (exception.shipment.carrier_code if exception.shipment else None),
            evidence_urls=getattr(request, "evidence_urls", []),
            previous_state={"status": old_status},
            new_state={
                "status": exception.status,
                "root_cause": exception.root_cause,
                "resolution_notes": exception.resolution_notes,
                "resolved_by_name": actor_name,
                "resolved_by_role": actor_role,
                "resolved_at": now.isoformat(),
            },
            comment=f"Resolved by {actor_name or 'Carrier'} ({actor_role or 'Carrier'}): {request.resolution_notes}",
        )

        try:
            from app.modules.audit.service import AuditService
            audit_svc = AuditService(self.session)
            await audit_svc.record_event(
                action="EXCEPTION_RESOLVED",
                resource_type="EXCEPTION",
                resource_id=str(exception.id),
                actor_id=actor_id,
                state_before={"status": old_status},
                state_after={"status": exception.status, "root_cause": exception.root_cause},
                diff_summary={"status": {"from": old_status, "to": exception.status}},
            )
        except Exception as audit_err:
            logger.debug("System audit recording skipped: %s", audit_err)

        await self._dispatch_upstream_notification(exception.shipment, exception)
        await self._emit_exception_event(
            exception,
            "EXCEPTION_RESOLVED",
            actor_id=actor_id,
            extra={"resolution_summary": request.resolution_notes},
        )
        from app.modules.notifications.sla_engine import SLANotificationEngine

        await SLANotificationEngine(self.session).mark_sla_completed(exception, actor_id=actor_id)

        # Broadcast real-time exception resolution to WebSocket subscribers
        try:
            from app.modules.realtime.broadcaster import broadcaster
            from app.modules.realtime.schemas import CHANNEL_ALERTS_ALL, EVENT_EXCEPTION_RESOLVED
            broadcaster.publish_nowait(
                channel=CHANNEL_ALERTS_ALL,
                event_type=EVENT_EXCEPTION_RESOLVED,
                payload={
                    "exception_id": str(exception.id),
                    "shipment_id": str(exception.shipment_id),
                    "status": exception.status,
                    "root_cause": exception.root_cause,
                    "resolution_notes": exception.resolution_notes,
                },
            )
        except Exception as b_err:
            logger.debug("Real-time broadcast skipped: %s", b_err)

        return await self.repository.get_by_id(exception.id)

    async def recommend_action(
        self,
        exception_id: uuid.UUID,
        request: ExceptionRecommendRequest,
        actor_id: Optional[uuid.UUID] = None,
        actor_name: Optional[str] = None,
        actor_role: Optional[str] = None,
    ) -> ShipmentException:
        """Control Tower Analyst records root cause & recommended corrective action for Carrier."""
        exception = await self.get_exception(exception_id)
        old_status = exception.status
        target_status = (
            ExceptionStatus.AWAITING_CARRIER_RESPONSE.value
            if request.move_to_awaiting_carrier
            else ExceptionStatus.SOLUTION_PROPOSED.value
        )

        exception.root_cause = request.root_cause.strip()
        exception.recommended_action = request.recommended_action.strip()
        exception.status = target_status
        await self.repository.update(exception)

        await self.repository.add_audit_log(
            exception_id=exception.id,
            action=ExceptionAction.SOLUTION_PROPOSED.value,
            actor_id=actor_id,
            actor_name=actor_name,
            actor_role=actor_role,
            carrier_code=exception.shipment.carrier_code if exception.shipment else None,
            previous_state={"status": old_status},
            new_state={
                "status": target_status,
                "root_cause": exception.root_cause,
                "recommended_action": exception.recommended_action,
            },
            comment=request.notes or f"Recommended action: {exception.recommended_action}",
        )

        # Notify respective Carrier via Email & In-App Notification (WhatsApp skipped as not configured)
        try:
            from sqlalchemy import or_, select
            from app.modules.notifications.email_service import EmailService
            from app.modules.notifications.models import Notification
            from app.modules.resources.models import FleetResource

            shp = exception.shipment
            carrier_code = getattr(shp, "carrier_code", None)
            carrier_name = getattr(shp, "carrier_name", None)
            tracking_ref = getattr(shp, "tracking_number", None) or getattr(shp, "external_reference", None) or str(exception.shipment_id)

            carrier_email = None
            conds = []
            if carrier_code:
                conds.append(FleetResource.resource_code == carrier_code)
            if carrier_name:
                conds.append(FleetResource.carrier_name.ilike(carrier_name))
            if conds:
                car_res = (
                    await self.session.execute(
                        select(FleetResource).where(FleetResource.type == "Carrier", or_(*conds))
                    )
                ).scalars().first()
                if car_res and car_res.plate_number and "@" in car_res.plate_number:
                    carrier_email = car_res.plate_number.strip().lower()

            notif = Notification(
                title=f"Action Recommended: {tracking_ref} ({exception.exception_type})",
                message=(
                    f"Root Cause: {exception.root_cause}\n"
                    f"Recommended Solution: {exception.recommended_action}"
                ),
                priority=exception.severity or "MEDIUM",
                channel="IN_APP",
                recipient_email=carrier_email,
                entity_type="EXCEPTION",
                entity_id=exception.id,
                status="SENT",
            )
            self.session.add(notif)
            await self.session.flush()

            if carrier_email:
                await EmailService(self.session).send_direct_email(
                    to_email=carrier_email,
                    subject=f"[TransitIQ Control Tower] Solution Proposed for {tracking_ref}",
                    body=(
                        f"Hello {carrier_name or 'Carrier Partner'},\n\n"
                        f"Control Tower Analyst ({actor_name or 'CTA'}) has analyzed an exception on shipment {tracking_ref}.\n\n"
                        f"Exception Type: {exception.exception_type} (Severity: {exception.severity})\n"
                        f"Root Cause Analysis: {exception.root_cause}\n"
                        f"Recommended Solution: {exception.recommended_action}\n\n"
                        f"Please log in to your Carrier Portal to review the analysis, accept the solution, or request an alternative."
                    ),
                    event_code="EXCEPTION_SOLUTION_PROPOSED",
                )
        except Exception as notif_err:
            logger.warning("Carrier notification on recommend_action skipped: %s", notif_err)

        return await self.repository.get_by_id(exception.id)

    async def add_comment_or_progress(
        self,
        exception_id: uuid.UUID,
        request: ExceptionCommentRequest,
        actor_id: Optional[uuid.UUID] = None,
        actor_name: Optional[str] = None,
        actor_role: Optional[str] = None,
        carrier_code: Optional[str] = None,
    ) -> ShipmentException:
        """Append immutable comment, evidence, or workflow progress update on the same exception."""
        exception = await self.get_exception(exception_id)
        old_status = exception.status

        if request.evidence_urls:
            exception.resolution_evidence = list(dict.fromkeys([*(exception.resolution_evidence or []), *request.evidence_urls]))

        if request.target_status and request.target_status.value != old_status:
            new_st = request.target_status.value
            allowed = ALLOWED_TRANSITIONS.get(old_status, set())
            if new_st not in allowed:
                raise ValidationException(
                    f"Illegal transition from '{old_status}' to '{new_st}'. Permitted: {sorted(list(allowed))}"
                )
            exception.status = new_st
            if new_st == ExceptionStatus.RESOLVED.value:
                exception.resolved_at = datetime.now(timezone.utc)
                exception.resolved_by_user_id = actor_id
                exception.resolved_by_name = actor_name
                exception.resolved_by_role = actor_role
            elif new_st == ExceptionStatus.UNDER_ANALYSIS.value:
                ex_meta = dict(exception.metadata_payload or {})
                prev_list = list(ex_meta.get("previous_analyses") or [])
                if exception.ai_analysis_report and not any(
                    p.get("generated_at") == exception.ai_analysis_report.get("generated_at") for p in prev_list
                ):
                    prev_list.append(
                        {
                            "generated_at": exception.ai_analysis_report.get("generated_at"),
                            "primary_strategy": exception.ai_analysis_report.get("primary_strategy"),
                            "primary_summary": exception.ai_analysis_report.get("primary_summary"),
                            "root_cause": exception.ai_analysis_report.get("root_cause"),
                            "estimated_cost_usd": exception.ai_analysis_report.get("estimated_cost_usd"),
                            "carrier_expectation": request.comment,
                        }
                    )
                    ex_meta["previous_analyses"] = prev_list[-10:]
                ex_meta["carrier_alternative_reason"] = request.comment
                ex_meta["carrier_reopen_expectation"] = request.comment
                exception.metadata_payload = ex_meta

                try:
                    from app.modules.notifications.models import Notification
                    shp_ref = (
                        getattr(exception.shipment, "tracking_number", None)
                        or getattr(exception.shipment, "external_reference", None)
                        or str(exception.shipment_id)[:8]
                    )
                    cta_notif = Notification(
                        title=f"Alternative Solution Requested — {shp_ref}",
                        message=f"Carrier ({actor_name or carrier_code or 'Carrier'}) requested re-analysis: {request.comment}",
                        priority="HIGH",
                        channel="IN_APP",
                        entity_type="EXCEPTION",
                        entity_id=exception.id,
                        status="SENT",
                    )
                    self.session.add(cta_notif)
                except Exception:
                    pass

        await self.repository.update(exception)

        action_type = (
            ExceptionAction.RESOLUTION_SUBMITTED.value
            if request.target_status == ExceptionStatus.RESOLUTION_SUBMITTED
            else ExceptionAction.EVIDENCE_UPLOADED.value
            if request.evidence_urls
            else ExceptionAction.COMMENT_ADDED.value
        )
        await self.repository.add_audit_log(
            exception_id=exception.id,
            action=action_type,
            actor_id=actor_id,
            actor_name=actor_name,
            actor_role=actor_role,
            carrier_code=carrier_code or (exception.shipment.carrier_code if exception.shipment else None),
            evidence_urls=request.evidence_urls,
            previous_state={"status": old_status},
            new_state={"status": exception.status},
            comment=request.comment.strip(),
        )
        return await self.repository.get_by_id(exception.id)

    async def _restore_shipment_in_transit_if_clear(self, shipment_id: uuid.UUID) -> None:
        """Restore shipment to IN_TRANSIT when all active exceptions on it are closed/resolved."""
        try:
            from sqlalchemy import select
            from app.modules.shipments.models import Shipment
            shp = (await self.session.execute(select(Shipment).where(Shipment.id == shipment_id))).scalar_one_or_none()
            if not shp or (shp.status or "").upper() not in ("EXCEPTION", "DELAYED"):
                return
            active_other = (
                await self.session.execute(
                    select(ShipmentException.id).where(
                        ShipmentException.shipment_id == shipment_id,
                        ShipmentException.status.notin_([ExceptionStatus.CLOSED.value, ExceptionStatus.RESOLVED.value]),
                    )
                )
            ).scalars().first()
            if not active_other:
                shp.status = "IN_TRANSIT"
                await self.session.flush()
        except Exception as err:
            logger.debug("Restore IN_TRANSIT skipped: %s", err)

    async def _notify_driver_and_customer_on_solution(
        self,
        exception: ShipmentException,
        solution_text: str,
        delay_hours: Optional[float] = None,
    ) -> None:
        """Notify assigned Driver (Issue + Solution via Email) and Customer (Issue + Delay Time ONLY via Email & In-App)."""
        try:
            from sqlalchemy import select
            from app.modules.notifications.email_service import EmailService
            from app.modules.notifications.models import Notification
            from app.modules.resources.models import FleetResource

            shp = exception.shipment
            if not shp:
                return
            tracking_ref = getattr(shp, "tracking_number", None) or getattr(shp, "external_reference", None) or str(shp.id)
            route_str = f"{getattr(shp, 'origin_city', 'Origin')} -> {getattr(shp, 'destination_city', 'Destination')}"
            issue_str = f"{exception.exception_type}: {exception.description or exception.title}"

            # Compute delay time for Customer notice
            rpt = getattr(exception, "ai_analysis_report", None) or {}
            delay_h = delay_hours or (rpt.get("shipment_parameters") or {}).get("delay_hours") or rpt.get("estimated_recovery_hours") or 2.0
            eta_str = shp.estimated_delivery.strftime("%Y-%m-%d %H:%M UTC") if getattr(shp, "estimated_delivery", None) else "Updated shortly"

            email_svc = EmailService(self.session)

            # 1. Assigned Driver Notification via Email (Issue + Solution)
            meta = dict(getattr(shp, "raw_metadata", None) or {})
            drv_id = meta.get("assigned_driver_id")
            driver_email = None
            driver_name = meta.get("assigned_driver_label") or "Assigned Driver"
            if drv_id:
                try:
                    drv = (await self.session.execute(select(FleetResource).where(FleetResource.id == uuid.UUID(str(drv_id))))).scalar_one_or_none()
                    if drv:
                        driver_name = drv.model or driver_name
                        if drv.capacity and "@" in drv.capacity:
                            driver_email = drv.capacity.strip().lower()
                        elif drv.plate_number and "@" in drv.plate_number:
                            driver_email = drv.plate_number.strip().lower()
                except Exception:
                    pass

            if driver_email:
                effective_solution = (solution_text or "").strip()
                if not effective_solution or effective_solution == "Carrier accepted Control Tower proposed solution.":
                    effective_solution = (
                        (getattr(exception, "recommended_action", None) or "").strip()
                        or (rpt.get("primary_summary") or "").strip()
                        or effective_solution
                        or "Follow Control Tower dispatch instructions."
                    )

                route_plan = rpt.get("route_plan") or {}
                route_lines = []
                cur_rt = route_plan.get("current_route")
                if isinstance(cur_rt, dict) and (cur_rt.get("origin") or cur_rt.get("destination")):
                    route_lines.append(
                        f"Disrupted Route: {cur_rt.get('origin', 'Origin')} -> {cur_rt.get('destination', 'Destination')}"
                    )
                alt_rts = route_plan.get("alternative_routes") or []
                if isinstance(alt_rts, list) and alt_rts and "Selected Route:" not in effective_solution:
                    route_lines.append("Alternative Route(s):")
                    for rt in alt_rts:
                        if isinstance(rt, dict):
                            r_name = rt.get("route_name") or "Alternative Corridor"
                            r_via = rt.get("via") or ""
                            r_hrs = rt.get("estimated_additional_hours")
                            hrs_txt = f" (+{r_hrs}h)" if r_hrs is not None else ""
                            via_txt = f" via {r_via}" if r_via else ""
                            rec_tag = " [Recommended]" if rt.get("recommended") else ""
                            route_lines.append(f"  - {r_name}{hrs_txt}{via_txt}{rec_tag}")

                route_block = ("\n" + "\n".join(route_lines)) if route_lines else ""

                await email_svc.send_direct_email(
                    to_email=driver_email,
                    subject=f"[TransitIQ Dispatch] Action Required for {tracking_ref}",
                    body=(
                        f"Hello {driver_name},\n\n"
                        f"Shipment: {tracking_ref} ({route_str})\n"
                        f"Issue Reported: {issue_str}\n"
                        f"Approved Solution / Instructions:\n{effective_solution}"
                        f"{route_block}\n\n"
                        f"Please execute these instructions immediately and keep live GPS tracking active."
                    ),
                    event_code="DRIVER_SOLUTION_DISPATCH",
                )

            # 2. Customer Notification (Issue + Delay Time ONLY — no internal solution details)
            cust_msg = (
                f"Shipment {tracking_ref} ({route_str}) experienced a transit issue: "
                f"{exception.title or exception.exception_type}. "
                f"Estimated Delay: ~{float(delay_h):.1f} hour(s) (Current ETA: {eta_str})."
            )
            cust_email = (getattr(shp, "customer_email", None) or "").strip().lower()
            cust_notif = Notification(
                title=f"Transit Delay Notice: {tracking_ref}",
                message=cust_msg,
                priority=exception.severity or "MEDIUM",
                channel="IN_APP",
                recipient_email=cust_email or None,
                entity_type="SHIPMENT",
                entity_id=shp.id,
                status="SENT",
            )
            self.session.add(cust_notif)
            await self.session.flush()

            if cust_email and "@" in cust_email:
                await email_svc.send_direct_email(
                    to_email=cust_email,
                    subject=f"[TransitIQ] Shipment Delay Update — {tracking_ref}",
                    body=(
                        f"Hello {getattr(shp, 'customer_name', None) or 'Valued Customer'},\n\n"
                        f"We are writing to inform you about a transit update on your shipment {tracking_ref} ({route_str}).\n\n"
                        f"Issue: {exception.title or exception.exception_type}\n"
                        f"Estimated Delay Time: ~{float(delay_h):.1f} hour(s)\n"
                        f"Current Estimated Delivery: {eta_str}\n\n"
                        f"You can track live progress anytime in your TransitIQ Customer Portal."
                    ),
                    event_code="CUSTOMER_DELAY_NOTICE",
                )
        except Exception as notify_err:
            logger.warning("Driver/Customer notification on solution skipped: %s", notify_err)

    async def accept_solution(
        self,
        exception_id: uuid.UUID,
        comment: Optional[str] = None,
        solution_notes: Optional[str] = None,
        actor_id: Optional[uuid.UUID] = None,
        actor_name: Optional[str] = None,
        actor_role: Optional[str] = None,
        carrier_code: Optional[str] = None,
    ) -> ShipmentException:
        """Carrier accepts CTA's solution or provides their own solution, closing the exception and notifying Driver & Customer."""
        exception = await self.get_exception(exception_id)
        if exception.status == ExceptionStatus.CLOSED.value:
            raise ValidationException("Exception is already closed.")

        old_status = exception.status
        now = datetime.now(timezone.utc)
        final_solution = (solution_notes or "").strip() or exception.recommended_action or "Carrier accepted Control Tower proposed solution."
        if solution_notes and solution_notes.strip():
            exception.recommended_action = solution_notes.strip()

        exception.status = ExceptionStatus.CLOSED.value
        exception.resolved_at = now
        exception.closed_at = now
        exception.resolved_by_user_id = actor_id
        exception.resolved_by_name = actor_name
        exception.resolved_by_role = actor_role
        exception.resolution_notes = final_solution
        await self.evaluate_resolution_sla(exception, now, actor_id=actor_id, actor_name=actor_name, actor_role=actor_role)
        await self.repository.update(exception)

        await self.repository.add_audit_log(
            exception_id=exception.id,
            action=ExceptionAction.CARRIER_ACCEPTED.value,
            actor_id=actor_id,
            actor_name=actor_name,
            actor_role=actor_role,
            carrier_code=carrier_code or (exception.shipment.carrier_code if exception.shipment else None),
            previous_state={"status": old_status},
            new_state={"accepted": True, "solution": final_solution, "status": exception.status},
            comment=comment or f"Carrier confirmed solution & closed exception: {final_solution}",
        )
        await self._restore_shipment_in_transit_if_clear(exception.shipment_id)
        await self._notify_driver_and_customer_on_solution(exception, solution_text=final_solution)
        return await self.repository.get_by_id(exception.id)

    async def record_quality_clearance(
        self,
        exception_id: uuid.UUID,
        cargo_disposition: str,
        notes: Optional[str] = None,
        actor_id: Optional[uuid.UUID] = None,
        actor_name: Optional[str] = None,
        actor_role: Optional[str] = None,
    ) -> ShipmentException:
        """UC-03: Record authorized quality clearance & cargo disposition for cold-chain excursions."""
        allowed = {"RELEASED", "QUARANTINED", "CONDITIONAL_RELEASE", "REJECTED_SPOILED"}
        disp = (cargo_disposition or "").strip().upper()
        if disp not in allowed:
            raise ValidationException(
                f"Invalid cargo_disposition '{cargo_disposition}'. Allowed: {', '.join(sorted(allowed))}."
            )

        exception = await self.get_exception(exception_id)
        now = datetime.now(timezone.utc)
        prev_disp = getattr(exception, "cargo_disposition", None)
        exception.quality_cleared_at = now
        exception.quality_cleared_by = actor_id
        exception.cargo_disposition = disp
        await self.repository.update(exception)

        await self.repository.add_audit_log(
            exception_id=exception.id,
            action="QUALITY_CLEARANCE_RECORDED",
            actor_id=actor_id,
            actor_name=actor_name,
            actor_role=actor_role,
            carrier_code=exception.shipment.carrier_code if exception.shipment else None,
            previous_state={"cargo_disposition": prev_disp},
            new_state={"cargo_disposition": disp, "quality_cleared_at": now.isoformat()},
            comment=notes or f"Quality clearance recorded with disposition: {disp}",
        )
        return await self.repository.get_by_id(exception.id)

    async def close_exception(
        self,
        exception_id: uuid.UUID,
        request: ExceptionCloseRequest,
        actor_id: Optional[uuid.UUID] = None,
        actor_name: Optional[str] = None,
        actor_role: Optional[str] = None,
    ) -> ShipmentException:
        """Formally close an exception."""
        exception = await self.get_exception(exception_id)
        if (
            str(getattr(exception, "exception_type", "")).upper() == "TEMPERATURE_EXCURSION"
            and not getattr(exception, "quality_cleared_at", None)
        ):
            raise ValidationException(
                "UC-03 Quality Clearance required before closing a TEMPERATURE_EXCURSION exception."
            )
        old_status = exception.status
        now = datetime.now(timezone.utc)

        exception.status = ExceptionStatus.CLOSED.value
        exception.closed_at = now
        if not getattr(exception, "resolved_at", None):
            exception.resolved_at = now
        if not getattr(exception, "resolution_sla_status", None) or exception.resolution_sla_status in ("ON_TRACK", "EXCEEDED_ESTIMATE"):
            await self.evaluate_resolution_sla(exception, exception.resolved_at, actor_id=actor_id, actor_name=actor_name, actor_role=actor_role)
        if request.resolution_notes:
            exception.resolution_notes = (
                f"{getattr(exception, 'resolution_notes', None) or ''}\nClosing Note: {request.resolution_notes}".strip()
            )

        await self.repository.update(exception)

        await self.repository.add_audit_log(
            exception_id=exception.id,
            action=ExceptionAction.CLOSED.value,
            actor_id=actor_id,
            actor_name=actor_name,
            actor_role=actor_role,
            carrier_code=exception.shipment.carrier_code if exception.shipment else None,
            previous_state={"status": old_status},
            new_state={"status": exception.status, "closed_at": now.isoformat()},
            comment=request.resolution_notes or "Exception closed permanently",
        )

        from app.modules.notifications.sla_engine import SLANotificationEngine

        await SLANotificationEngine(self.session).mark_sla_completed(exception, actor_id=actor_id)

        return await self.repository.get_by_id(exception.id)

    async def get_allowed_exception_types_for_shipment(
        self,
        shipment_id: uuid.UUID,
        shipment: Optional[Shipment] = None,
    ) -> Dict[str, Any]:
        """Return allowed ExceptionType values derived from the shipment carrier's approved SLA rules."""
        from sqlalchemy import or_, select
        from app.modules.sla.models import SLARule

        EXCEPTION_LABELS: Dict[str, str] = {
            ExceptionType.VEHICLE_BREAKDOWN.value: "Mechanical Tractor / Reefer Breakdown",
            ExceptionType.TEMPERATURE_EXCURSION.value: "Cold-Chain Thermal Excursion",
            ExceptionType.DELAY.value: "Highway Closure / Transit Delay",
            ExceptionType.ROUTE_DEVIATION.value: "Unauthorized Route Deviation",
            ExceptionType.WEATHER_DISRUPTION.value: "Extreme Weather / Flash Flood",
            ExceptionType.CUSTOMS_HOLD.value: "Customs / Border Regulatory Hold",
            ExceptionType.COMMUNICATION_LOSS.value: "GPS / Telemetry Communication Loss",
            ExceptionType.GEOFENCE_BREACH.value: "Geofence Breach",
            ExceptionType.UNAUTHORIZED_DWELL.value: "Unauthorized Dwell",
            ExceptionType.CARGO_DISCREPANCY.value: "Cargo Discrepancy / Damage",
            ExceptionType.LOADING_DELAY.value: "Loading / Dock Delay",
            ExceptionType.DOCUMENTATION_MISMATCH.value: "Documentation / e-Way Bill Mismatch",
            ExceptionType.DELIVERY_FAILED.value: "Delivery Attempt Failed",
            ExceptionType.OTHER.value: "Other Operational Disruption",
        }

        if shipment is None:
            shipment = await self.shipment_repo.get_by_id(shipment_id)
        if not shipment:
            return {
                "has_carrier_sla": False,
                "allowed_types": list(EXCEPTION_LABELS.keys()),
                "options": [{"value": k, "label": v} for k, v in EXCEPTION_LABELS.items()],
            }

        c_code = (getattr(shipment, "carrier_code", None) or "").strip()
        c_name = (getattr(shipment, "carrier_name", None) or "").strip()
        conds = []
        if c_code:
            conds.append(SLARule.carrier_code == c_code)
        if c_name:
            conds.append(SLARule.carrier_name.ilike(c_name))

        rules: List[SLARule] = []
        if conds:
            try:
                res = await self.session.execute(
                    select(SLARule).where(
                        SLARule.is_active.is_(True),
                        SLARule.approval_status == "APPROVED",
                        or_(*conds),
                    )
                )
                raw_rows = res.scalars().all()
                if isinstance(raw_rows, list):
                    rules = [r for r in raw_rows if isinstance(r, SLARule)]
            except Exception as exc:
                logger.debug("Allowed exception types SLA lookup skipped: %s", exc)

        if not rules:
            return {
                "has_carrier_sla": False,
                "carrier_name": c_name or c_code,
                "allowed_types": list(EXCEPTION_LABELS.keys()),
                "options": [{"value": k, "label": v} for k, v in EXCEPTION_LABELS.items()],
            }

        allowed: Set[str] = {
            ExceptionType.DELAY.value,
            ExceptionType.VEHICLE_BREAKDOWN.value,
            ExceptionType.ROUTE_DEVIATION.value,
            ExceptionType.WEATHER_DISRUPTION.value,
            ExceptionType.COMMUNICATION_LOSS.value,
            ExceptionType.GEOFENCE_BREACH.value,
            ExceptionType.UNAUTHORIZED_DWELL.value,
            ExceptionType.LOADING_DELAY.value,
            ExceptionType.DELIVERY_FAILED.value,
        }

        for r in rules:
            cat = (r.cargo_category or "").lower()
            fleet = (r.fleet_type or "").lower()
            text_blob = f"{r.name or ''} {r.description or ''} {r.customer_expectations or ''} {cat} {fleet}".lower()

            if any(k in cat or k in text_blob for k in ("cooling", "cold", "temp", "thermal", "reefer", "chilled", "frozen")):
                allowed.add(ExceptionType.TEMPERATURE_EXCURSION.value)
            if any(k in fleet or k in text_blob for k in ("air", "water", "ocean", "customs", "border", "import", "export")):
                allowed.add(ExceptionType.CUSTOMS_HOLD.value)
                allowed.add(ExceptionType.DOCUMENTATION_MISMATCH.value)
            if any(k in cat or k in text_blob for k in ("fragile", "hazard", "damage", "discrepancy", "cargo", "e-way", "eway")):
                allowed.add(ExceptionType.CARGO_DISCREPANCY.value)
                allowed.add(ExceptionType.DOCUMENTATION_MISMATCH.value)

        ordered_types = [k for k in EXCEPTION_LABELS if k in allowed]
        return {
            "has_carrier_sla": True,
            "carrier_name": c_name or c_code,
            "sla_categories": sorted({r.cargo_category for r in rules if r.cargo_category}),
            "allowed_types": ordered_types,
            "options": [{"value": k, "label": EXCEPTION_LABELS[k]} for k in ordered_types],
        }

    async def _resolve_carrier_sla_rule(
        self,
        shipment: Optional[Shipment],
        severity: str,
    ) -> Tuple[Optional[Any], Optional[Dict[str, Any]]]:
        """Resolve the active APPROVED SLARule for the shipment's carrier and severity."""
        if not shipment:
            return None, None
        try:
            from sqlalchemy import or_
            from app.modules.sla.models import SLARule

            c_code = (getattr(shipment, "carrier_code", None) or "").strip()
            c_name = (getattr(shipment, "carrier_name", None) or "").strip()
            if not c_code and not c_name:
                return None, None

            conds = []
            if c_code:
                conds.append(SLARule.carrier_code == c_code)
            if c_name:
                conds.append(SLARule.carrier_name.ilike(c_name))

            rows = (
                await self.session.execute(
                    select(SLARule).where(
                        SLARule.is_active.is_(True),
                        SLARule.approval_status == "APPROVED",
                        or_(*conds),
                    )
                )
            ).scalars().all()
            if not rows:
                return None, None

            sev_u = (severity or "MEDIUM").upper()
            matched = next((r for r in rows if (r.priority or "").upper() == sev_u), None) or rows[0]
            snap = {
                "rule_id": str(matched.id),
                "rule_code": matched.rule_code,
                "name": matched.name,
                "priority": matched.priority,
                "delivery_deadline_hours": float(matched.delivery_deadline_hours),
                "grace_period_minutes": int(matched.grace_period_minutes),
                "delay_penalty_per_hour": float(matched.delay_penalty_per_hour),
                "max_penalty_cap": float(matched.max_penalty_cap),
                "target_compliance_pct": float(matched.target_compliance_pct),
                "contractual_currency": matched.contractual_currency or "USD",
            }
            return matched, snap
        except Exception as exc:
            logger.debug("SLARule lookup skipped: %s", exc)
            return None, None

    async def recalculate_shipment_eta(
        self,
        shipment: Optional[Shipment],
        delay_hours: float,
        reason: str,
        trigger_exception: Optional[ShipmentException] = None,
        actor_id: Optional[uuid.UUID] = None,
        actor_name: Optional[str] = None,
    ) -> Optional[datetime]:
        """Preserve original_estimated_delivery, compute revised_eta, check SLA impact, and append immutable ETA history."""
        if not shipment:
            return None
        now = datetime.now(timezone.utc)
        if not getattr(shipment, "original_estimated_delivery", None):
            shipment.original_estimated_delivery = shipment.estimated_delivery

        orig_eta = shipment.original_estimated_delivery or shipment.estimated_delivery
        if orig_eta.tzinfo is None:
            orig_eta = orig_eta.replace(tzinfo=timezone.utc)

        prev_eta = shipment.revised_eta or shipment.estimated_delivery
        if prev_eta and prev_eta.tzinfo is None:
            prev_eta = prev_eta.replace(tzinfo=timezone.utc)

        base_eta = max(now, orig_eta)
        new_eta = base_eta + timedelta(hours=max(0.0, float(delay_hours or 0.0)))
        total_delay = round(max(0.0, (new_eta - orig_eta).total_seconds() / 3600), 2)
        delta_hrs = round((new_eta - prev_eta).total_seconds() / 3600, 2) if prev_eta else total_delay

        shipment.revised_eta = new_eta
        shipment.total_delay_hours = total_delay

        meta = dict(getattr(shipment, "raw_metadata", None) or {})
        eta_hist = list(meta.get("eta_history") or [])
        eta_hist.append(
            {
                "timestamp": now.isoformat(),
                "previous_eta": prev_eta.isoformat() if prev_eta else None,
                "new_eta": new_eta.isoformat(),
                "original_eta": orig_eta.isoformat(),
                "delay_delta_hours": delta_hrs,
                "total_delay_hours": total_delay,
                "reason": reason,
                "exception_id": str(trigger_exception.id) if trigger_exception else None,
                "actor": actor_name or "Control Tower System",
            }
        )
        meta["eta_history"] = eta_hist[-50:]
        shipment.raw_metadata = meta

        if trigger_exception is not None:
            exc_meta = dict(trigger_exception.metadata_payload or {})
            sla_snap = exc_meta.get("sla_rule_snapshot") or {}
            grace_mins = int(sla_snap.get("grace_period_minutes") or 30)
            pen_hr = float(sla_snap.get("delay_penalty_per_hour") or 500.0)
            pen_cap = float(sla_snap.get("max_penalty_cap") or 10000.0)
            currency = sla_snap.get("contractual_currency") or "USD"

            sla_delivery_cutoff = orig_eta + timedelta(minutes=grace_mins)
            sla_impacted = new_eta > sla_delivery_cutoff
            exceeded_hrs = round(max(0.0, (new_eta - sla_delivery_cutoff).total_seconds() / 3600), 2) if sla_impacted else 0.0
            proj_penalty = min(pen_cap, round(exceeded_hrs * pen_hr, 2)) if sla_impacted else 0.0

            exc_meta["sla_eta_impact"] = {
                "sla_impacted": sla_impacted,
                "original_eta": orig_eta.isoformat(),
                "revised_eta": new_eta.isoformat(),
                "grace_period_minutes": grace_mins,
                "exceeded_delivery_hours": exceeded_hrs,
                "projected_penalty": proj_penalty,
                "currency": currency,
            }
            trigger_exception.metadata_payload = exc_meta

            await self.repository.add_audit_log(
                exception_id=trigger_exception.id,
                action="ETA_RECALCULATED",
                actor_id=actor_id,
                actor_name=actor_name,
                carrier_code=shipment.carrier_code,
                previous_state={"revised_eta": prev_eta.isoformat() if prev_eta else None},
                new_state={
                    "original_eta": orig_eta.isoformat(),
                    "revised_eta": new_eta.isoformat(),
                    "total_delay_hours": total_delay,
                    "sla_impacted": sla_impacted,
                    "projected_penalty": proj_penalty,
                    "currency": currency,
                },
                comment=f"Shipment ETA recalculated to {new_eta.isoformat()} (+{total_delay}h vs original). SLA window {'IMPACTED' if sla_impacted else 'INTACT'}.",
            )
            eta_delta_mins = round((new_eta - prev_eta).total_seconds() / 60.0, 2) if prev_eta else round(delta_hrs * 60.0, 2)
            await self._emit_exception_event(
                trigger_exception,
                "CONFIRMED_ETA_UPDATED",
                actor_id=actor_id,
                extra={
                    "revised_eta": new_eta.isoformat(),
                    "eta_delta_minutes": eta_delta_mins,
                    "reason": reason,
                },
            )

        return new_eta

    async def evaluate_resolution_sla(
        self,
        exception: ShipmentException,
        resolved_at: datetime,
        actor_id: Optional[uuid.UUID] = None,
        actor_name: Optional[str] = None,
        actor_role: Optional[str] = None,
    ) -> None:
        """Compute actual_recovery_hours, variance vs estimated_resolve_at, and contractual SLA breach/penalty."""
        created_at = getattr(exception, "created_at", None) or resolved_at
        if created_at.tzinfo is None:
            created_at = created_at.replace(tzinfo=timezone.utc)
        if resolved_at.tzinfo is None:
            resolved_at = resolved_at.replace(tzinfo=timezone.utc)

        actual_hrs = round(max(0.0, (resolved_at - created_at).total_seconds() / 3600), 2)
        exception.actual_recovery_hours = actual_hrs

        meta = dict(getattr(exception, "metadata_payload", None) or {})
        sla_snap = meta.get("sla_rule_snapshot") or {}
        grace_mins = int(sla_snap.get("grace_period_minutes") or 30)
        pen_hr = float(sla_snap.get("delay_penalty_per_hour") or 500.0)
        pen_cap = float(sla_snap.get("max_penalty_cap") or 10000.0)
        currency = sla_snap.get("contractual_currency") or getattr(exception, "assessed_penalty_currency", None) or "USD"

        est_at = getattr(exception, "estimated_resolve_at", None)
        if est_at and est_at.tzinfo is None:
            est_at = est_at.replace(tzinfo=timezone.utc)

        sla_at = getattr(exception, "sla_breach_at", None)
        if sla_at and sla_at.tzinfo is None:
            sla_at = sla_at.replace(tzinfo=timezone.utc)

        if est_at:
            est_hrs = round(max(0.0, (est_at - created_at).total_seconds() / 3600), 2)
        else:
            est_hrs = float((getattr(exception, "ai_analysis_report", None) or {}).get("estimated_recovery_hours") or DEFAULT_SLA_HOURS.get(getattr(exception, "severity", "MEDIUM"), 12))
            est_at = created_at + timedelta(hours=est_hrs)
            exception.estimated_resolve_at = est_at

        variance_hrs = round(actual_hrs - est_hrs, 2)
        exception.sla_variance_hours = variance_hrs

        if resolved_at <= est_at - timedelta(minutes=15):
            outcome = "RESOLVED_EARLY"
        elif resolved_at <= est_at:
            outcome = "RESOLVED_ON_TIME"
        elif sla_at and resolved_at <= sla_at + timedelta(minutes=grace_mins):
            outcome = "RESOLVED_WITHIN_GRACE"
        elif sla_at and resolved_at > sla_at + timedelta(minutes=grace_mins):
            outcome = "SLA_BREACHED"
            exception.is_sla_breached = True
            exceeded_hrs = max(0.0, (resolved_at - (sla_at + timedelta(minutes=grace_mins))).total_seconds() / 3600)
            exception.assessed_penalty_amount = min(pen_cap, round(max(0.25, exceeded_hrs) * pen_hr, 2))
            exception.assessed_penalty_currency = currency
        else:
            outcome = "EXCEEDED_ESTIMATE"

        exception.resolution_sla_status = outcome
        if outcome != "SLA_BREACHED":
            exception.assessed_penalty_amount = float(getattr(exception, "assessed_penalty_amount", None) or 0.0)
            exception.assessed_penalty_currency = currency

        shipment_obj = getattr(exception, "shipment", None)
        await self.repository.add_audit_log(
            exception_id=exception.id,
            action="SLA_RESOLUTION_EVALUATED",
            actor_id=actor_id,
            actor_name=actor_name,
            actor_role=actor_role,
            carrier_code=shipment_obj.carrier_code if shipment_obj else None,
            new_state={
                "resolution_sla_status": outcome,
                "actual_recovery_hours": actual_hrs,
                "estimated_recovery_hours": est_hrs,
                "sla_variance_hours": variance_hrs,
                "is_sla_breached": bool(getattr(exception, "is_sla_breached", False)),
                "assessed_penalty_amount": getattr(exception, "assessed_penalty_amount", 0.0),
                "assessed_penalty_currency": currency,
            },
            comment=f"Resolution SLA evaluated: {outcome} (actual {actual_hrs}h vs est {est_hrs}h, variance {variance_hrs:+.2f}h).",
        )

    async def acknowledge_exception(
        self,
        exception_id: uuid.UUID,
        remarks: Optional[str] = None,
        actor_id: Optional[uuid.UUID] = None,
        actor_name: Optional[str] = None,
        actor_role: Optional[str] = None,
    ) -> ShipmentException:
        """Acknowledge an OPEN exception, preventing duplicate acknowledgements."""
        exception = await self.get_exception(exception_id)
        if exception.acknowledged_at is not None or exception.status == ExceptionStatus.ACKNOWLEDGED.value:
            raise ValidationException("Exception has already been acknowledged.")
        if exception.status != ExceptionStatus.OPEN.value:
            raise ValidationException(
                f"Cannot acknowledge exception in '{exception.status}' state."
            )
        old_status = exception.status
        now = datetime.now(timezone.utc)
        exception.status = ExceptionStatus.ACKNOWLEDGED.value
        exception.acknowledged_by = actor_name or "Control Tower Analyst"
        exception.acknowledged_at = now
        await self.repository.update(exception)
        await self.repository.add_audit_log(
            exception_id=exception.id,
            action=ExceptionAction.ACKNOWLEDGED.value,
            actor_id=actor_id,
            actor_name=actor_name,
            actor_role=actor_role,
            previous_state={"status": old_status},
            new_state={"status": exception.status, "acknowledged_at": now.isoformat()},
            comment=remarks or "Exception acknowledged by Control Tower.",
        )
        from app.modules.notifications.sla_engine import SLANotificationEngine

        await SLANotificationEngine(self.session).cancel_reminders_for_exception(
            exception.id, reason="Exception acknowledged", sla_type="RESPONSE"
        )
        return await self.repository.get_by_id(exception.id)

    async def reopen_exception(
        self,
        exception_id: uuid.UUID,
        reason: str,
        actor_id: Optional[uuid.UUID] = None,
        actor_name: Optional[str] = None,
        actor_role: Optional[str] = None,
    ) -> ShipmentException:
        """Reopen a RESOLVED or CLOSED exception with a mandatory reason."""
        if not reason or not reason.strip():
            raise ValidationException("A mandatory reason is required to reopen an exception.")
        exception = await self.get_exception(exception_id)
        if exception.status not in {ExceptionStatus.RESOLVED.value, ExceptionStatus.CLOSED.value}:
            raise ValidationException(
                f"Only RESOLVED or CLOSED exceptions can be reopened (current: '{exception.status}')."
            )
        old_status = exception.status
        expectation = reason.strip()
        meta = dict(exception.metadata_payload or {})
        prev_analyses = list(meta.get("previous_analyses") or [])
        if exception.ai_analysis_report:
            prev_analyses.append(
                {
                    "generated_at": exception.ai_analysis_report.get("generated_at"),
                    "primary_strategy": exception.ai_analysis_report.get("primary_strategy"),
                    "primary_summary": exception.ai_analysis_report.get("primary_summary"),
                    "root_cause": exception.ai_analysis_report.get("root_cause"),
                    "estimated_cost_usd": exception.ai_analysis_report.get("estimated_cost_usd"),
                    "carrier_expectation": expectation,
                    "reopened_at": datetime.now(timezone.utc).isoformat(),
                }
            )
            meta["previous_analyses"] = prev_analyses[-10:]
        meta["carrier_reopen_expectation"] = expectation
        exception.metadata_payload = meta
        exception.status = ExceptionStatus.REOPENED.value
        exception.reopen_reason = expectation
        await self.repository.update(exception)
        await self.repository.add_audit_log(
            exception_id=exception.id,
            action=ExceptionAction.REOPENED.value,
            actor_id=actor_id,
            actor_name=actor_name,
            actor_role=actor_role,
            previous_state={"status": old_status},
            new_state={
                "status": exception.status,
                "reopen_reason": expectation,
                "previous_analyses_count": len(prev_analyses),
            },
            comment=f"Reopened with expectation: {expectation}",
        )
        await self._emit_exception_event(
            exception,
            "EXCEPTION_REOPENED",
            actor_id=actor_id,
            extra={"reopen_reason": expectation},
        )
        from app.modules.notifications.sla_engine import SLANotificationEngine

        await SLANotificationEngine(self.session).schedule_exception_reminders(
            exception,
            getattr(exception, "shipment", None),
            reschedule_tag=f"reopen-{int(datetime.now(timezone.utc).timestamp())}",
        )
        return await self.repository.get_by_id(exception.id)

    async def verify_resolution(
        self,
        exception_id: uuid.UUID,
        verified: bool = True,
        verification_notes: Optional[str] = None,
        actor_id: Optional[uuid.UUID] = None,
        actor_name: Optional[str] = None,
        actor_role: Optional[str] = None,
    ) -> ShipmentException:
        """Verify Carrier operational resolution. Moves to RESOLVED if verified, else returns to UNDER_ANALYSIS."""
        exception = await self.get_exception(exception_id)
        if exception.status not in {
            ExceptionStatus.UNDER_VERIFICATION.value,
            ExceptionStatus.RESOLUTION_SUBMITTED.value,
            ExceptionStatus.IN_PROGRESS.value,
        }:
            raise ValidationException(
                f"Cannot verify resolution when exception is in '{exception.status}' status; "
                "Carrier operational confirmation must be submitted first."
            )
        old_status = exception.status
        now = datetime.now(timezone.utc)
        if verified:
            exception.status = ExceptionStatus.RESOLVED.value
            exception.resolved_at = exception.resolved_at or now
            if verification_notes:
                exception.resolution_notes = (
                    f"{exception.resolution_notes or ''}\nVerification: {verification_notes}".strip()
                )
            await self._restore_shipment_in_transit_if_clear(exception.shipment_id)
        else:
            exception.status = ExceptionStatus.UNDER_ANALYSIS.value

        await self.repository.update(exception)
        await self.repository.add_audit_log(
            exception_id=exception.id,
            action=ExceptionAction.RESOLVED.value if verified else ExceptionAction.STATUS_CHANGED.value,
            actor_id=actor_id,
            actor_name=actor_name,
            actor_role=actor_role,
            previous_state={"status": old_status},
            new_state={"status": exception.status, "verified": verified},
            comment=verification_notes or ("Verification passed." if verified else "Verification failed; further recovery required."),
        )
        return await self.repository.get_by_id(exception.id)

    # --------------------------------------------------------------------------
    # ANOMALY DETECTION ENGINE
    # --------------------------------------------------------------------------

    async def detect_milestone_delay_anomalies(
        self,
        shipment_id: uuid.UUID,
        delay_threshold_minutes: Optional[int] = None,
    ) -> List[ShipmentException]:
        """Examines shipment milestones and triggers automated DELAY exceptions for delays exceeding threshold."""
        high_delay_minutes = 180
        if delay_threshold_minutes is None:
            delay_threshold_minutes = 60
            try:
                from app.modules.integrations_config.service import DynamicConfigService
                rules = await DynamicConfigService(self.session).get_rules_map()
                delay_threshold_minutes = int(rules.get("anomaly.delay_threshold_minutes", 60))
                high_delay_minutes = int(rules.get("anomaly.high_delay_minutes", 180))
            except Exception:
                pass
        shipment = await self.shipment_repo.get_by_id(shipment_id)
        if not shipment:
            raise EntityNotFoundException("Shipment", shipment_id)

        # Check existing active delay exceptions
        existing = await self.repository.list_by_shipment_id(shipment_id)
        active_delays = [
            e for e in existing
            if e.exception_type == ExceptionType.DELAY.value
            and e.status not in (ExceptionStatus.RESOLVED.value, ExceptionStatus.CLOSED.value)
        ]

        created_exceptions: List[ShipmentException] = []
        for milestone in shipment.milestones:
            delay_minutes = 0
            if milestone.planned_time and milestone.actual_time:
                planned_utc = milestone.planned_time.astimezone(timezone.utc) if milestone.planned_time.tzinfo else milestone.planned_time.replace(tzinfo=timezone.utc)
                actual_utc = milestone.actual_time.astimezone(timezone.utc) if milestone.actual_time.tzinfo else milestone.actual_time.replace(tzinfo=timezone.utc)
                diff = int((actual_utc - planned_utc).total_seconds() / 60)
                if diff > 0:
                    delay_minutes = diff
            elif milestone.planned_time and not milestone.actual_time:
                planned_utc = milestone.planned_time.astimezone(timezone.utc) if milestone.planned_time.tzinfo else milestone.planned_time.replace(tzinfo=timezone.utc)
                now_utc = datetime.now(timezone.utc)
                if now_utc > planned_utc:
                    delay_minutes = int((now_utc - planned_utc).total_seconds() / 60)
            elif getattr(milestone, "status", None) == "DELAYED":
                delay_minutes = delay_threshold_minutes

            if delay_minutes >= delay_threshold_minutes:
                # Check if this specific milestone delay is already recorded
                already_flagged = any(
                    e.metadata_payload.get("milestone_id") == str(milestone.id)
                    for e in active_delays
                )
                if already_flagged:
                    continue

                severity = ExceptionSeverity.HIGH if delay_minutes >= high_delay_minutes else ExceptionSeverity.MEDIUM
                exc = await self.create_exception(
                    ExceptionCreateRequest(
                        shipment_id=shipment.id,
                        exception_type=ExceptionType.DELAY,
                        severity=severity,
                        title=f"Milestone Delay: {milestone.title} (+{delay_minutes}m)",
                        description=(
                            f"Milestone '{milestone.title}' ({milestone.event_code}) at '{milestone.location_name}' "
                            f"is delayed by {delay_minutes} minutes. Planned: {milestone.planned_time}, "
                            f"Actual/Estimated: {milestone.actual_time or 'Pending'}."
                        ),
                        metadata_payload={
                            "milestone_id": str(milestone.id),
                            "event_code": milestone.event_code,
                            "delay_minutes": delay_minutes,
                            "detection_rule": "MILESTONE_DELAY_THRESHOLD",
                        },
                    ),
                    actor_id=None,  # Automated rule trigger
                )
                created_exceptions.append(exc)

        return created_exceptions

    async def detect_telemetry_silence_anomalies(
        self,
        shipment_id: uuid.UUID,
        max_silence_hours: Optional[float] = None,
    ) -> Optional[ShipmentException]:
        """Detects if an active IN_TRANSIT shipment has stopped broadcasting telemetry pings."""
        if max_silence_hours is None:
            max_silence_hours = 4.0
            try:
                from app.modules.integrations_config.service import DynamicConfigService
                rules = await DynamicConfigService(self.session).get_rules_map()
                max_silence_hours = float(rules.get("anomaly.silence_hours", 4.0))
            except Exception:
                pass
        shipment = await self.shipment_repo.get_by_id(shipment_id)
        if not shipment:
            raise EntityNotFoundException("Shipment", shipment_id)

        if shipment.status not in ("PICKED_UP", "IN_TRANSIT", "OUT_FOR_DELIVERY"):
            return None

        # Check existing active communication loss exceptions
        existing = await self.repository.list_by_shipment_id(shipment_id)
        active_comm_loss = any(
            e.exception_type == ExceptionType.COMMUNICATION_LOSS.value
            and e.status not in (ExceptionStatus.RESOLVED.value, ExceptionStatus.CLOSED.value)
            for e in existing
        )
        if active_comm_loss:
            return None

        latest_event = await self.tracking_repo.get_latest_event(shipment_id)
        now = datetime.now(timezone.utc)

        last_ping_time = latest_event.event_timestamp if latest_event else shipment.updated_at
        if last_ping_time.tzinfo is None:
            last_ping_time = last_ping_time.replace(tzinfo=timezone.utc)

        silence_hours = (now - last_ping_time).total_seconds() / 3600.0
        if silence_hours >= max_silence_hours:
            exc = await self.create_exception(
                ExceptionCreateRequest(
                    shipment_id=shipment.id,
                    exception_type=ExceptionType.COMMUNICATION_LOSS,
                    severity=ExceptionSeverity.HIGH,
                    title=f"Telemetry Silence: Carrier Ping Missing ({round(silence_hours, 1)}h)",
                    description=(
                        f"Shipment {shipment.external_reference} has received no GPS or checkpoint "
                        f"updates for {round(silence_hours, 1)} hours. Last contact: {last_ping_time.isoformat()}."
                    ),
                    metadata_payload={
                        "silence_hours": round(silence_hours, 2),
                        "last_ping_time": last_ping_time.isoformat(),
                        "detection_rule": "TELEMETRY_SILENCE_THRESHOLD",
                    },
                ),
                actor_id=None,
            )
            return exc

        return None

    # --------------------------------------------------------------------------
    # UPSTREAM MENDIX DISPATCH
    # --------------------------------------------------------------------------

    async def _dispatch_upstream_notification(
        self,
        shipment: Optional[Shipment],
        exception: ShipmentException,
    ) -> None:
        """Dispatches exception notifications to Mendix adapter and any active dynamic outbound connectors."""
        # 1. Dynamic outbound webhook connectors
        try:
            from app.modules.integrations_config.service import DynamicConfigService
            event_name = f"EXCEPTION_{exception.status}" if exception.status in ("RESOLVED", "CLOSED", "ESCALATED") else "EXCEPTION_CREATED"
            await DynamicConfigService(self.session).dispatch_outbound_event(
                event_type=event_name,
                payload={
                    "exception_id": str(exception.id),
                    "shipment_id": str(exception.shipment_id),
                    "external_reference": shipment.external_reference if shipment else None,
                    "tracking_number": shipment.tracking_number if shipment else None,
                    "exception_type": exception.exception_type,
                    "severity": exception.severity,
                    "status": exception.status,
                    "title": exception.title,
                },
            )
        except Exception as dyn_err:
            logger.debug("Dynamic outbound dispatch skipped: %s", dyn_err)

        # 2. Legacy Mendix adapter push
        if not shipment or shipment.source_system != "MENDIX":
            return

        try:
            delay_minutes = exception.metadata_payload.get("delay_minutes")
            await self.mendix_client.push_exception_notification(
                external_reference=shipment.external_reference,
                exception_data={
                    "type": exception.exception_type,
                    "severity": exception.severity,
                    "status": exception.status,
                    "delay_minutes": delay_minutes,
                    "summary": exception.title,
                    "recommended_action": exception.resolution_notes or "Review in Control Tower",
                },
            )
            logger.info(
                f"Successfully synced exception {exception.id} to Mendix for shipment {shipment.external_reference}"
            )
        except Exception as exc:
            # Integration notification failure must never crash core transaction
            logger.warning(
                f"Upstream Mendix exception sync failed for {shipment.external_reference}: {exc}"
            )
