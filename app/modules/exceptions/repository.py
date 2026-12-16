"""Shipment Exception Database Repository.

Provides data access routines, filtering, pagination, and audit logging
for the Exception Management domain.
"""

import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Set, Tuple
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.modules.exceptions.models import (
    ExceptionAuditLog,
    ExceptionStatus,
    ShipmentException,
)
from app.modules.shipments.models import Shipment


class ExceptionRepository:
    """Async repository for ShipmentException and ExceptionAuditLog persistence."""

    def __init__(self, session: AsyncSession):
        self.session = session

    async def get_by_id(self, exception_id: uuid.UUID) -> Optional[ShipmentException]:
        """Fetch a single exception with associated shipment, assignee, and audit logs."""
        query = (
            select(ShipmentException)
            .options(
                selectinload(ShipmentException.shipment),
                selectinload(ShipmentException.assigned_to),
                selectinload(ShipmentException.audit_logs).selectinload(ExceptionAuditLog.actor),
            )
            .where(ShipmentException.id == exception_id)
        )
        result = await self.session.execute(query)
        return result.scalar_one_or_none()

    async def list_by_shipment_id(self, shipment_id: uuid.UUID) -> List[ShipmentException]:
        """Fetch all exceptions for a given shipment, sorted by created_at descending."""
        query = (
            select(ShipmentException)
            .options(
                selectinload(ShipmentException.shipment),
                selectinload(ShipmentException.assigned_to),
                selectinload(ShipmentException.audit_logs).selectinload(ExceptionAuditLog.actor),
            )
            .where(ShipmentException.shipment_id == shipment_id)
            .order_by(ShipmentException.created_at.desc())
        )
        result = await self.session.execute(query)
        return list(result.scalars().all())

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
    ) -> Tuple[List[ShipmentException], int]:
        """Query paginated exceptions with multi-dimensional filtering."""
        query = select(ShipmentException).options(
            selectinload(ShipmentException.shipment),
            selectinload(ShipmentException.assigned_to),
            selectinload(ShipmentException.audit_logs).selectinload(ExceptionAuditLog.actor),
        )
        count_query = select(func.count(ShipmentException.id))

        filters = []
        joined_shipment = False
        if carrier_tokens is not None:
            if not carrier_tokens:
                return [], 0
            query = query.join(Shipment, ShipmentException.shipment_id == Shipment.id)
            count_query = count_query.join(Shipment, ShipmentException.shipment_id == Shipment.id)
            joined_shipment = True
            filters.append(
                or_(
                    func.lower(Shipment.carrier_code).in_(carrier_tokens),
                    func.lower(Shipment.carrier_name).in_(carrier_tokens),
                )
            )
        if shipment_id:
            filters.append(ShipmentException.shipment_id == shipment_id)
        if status:
            filters.append(ShipmentException.status == status)
        if severity:
            filters.append(ShipmentException.severity == severity)
        if exception_type:
            filters.append(ShipmentException.exception_type == exception_type)
        if assigned_to_user_id:
            filters.append(ShipmentException.assigned_to_user_id == assigned_to_user_id)
        if is_sla_breached is not None:
            filters.append(ShipmentException.is_sla_breached == is_sla_breached)

        if search:
            from app.core.sql_safety import build_ilike_pattern

            search_term = build_ilike_pattern(search.strip())
            if not joined_shipment:
                query = query.join(Shipment, ShipmentException.shipment_id == Shipment.id, isouter=True)
                count_query = count_query.join(Shipment, ShipmentException.shipment_id == Shipment.id, isouter=True)
            search_clause = or_(
                ShipmentException.title.ilike(search_term, escape="\\"),
                ShipmentException.description.ilike(search_term, escape="\\"),
                Shipment.external_reference.ilike(search_term, escape="\\"),
                Shipment.order_number.ilike(search_term, escape="\\"),
                Shipment.carrier_code.ilike(search_term, escape="\\"),
            )
            filters.append(search_clause)

        if filters:
            query = query.where(*filters)
            count_query = count_query.where(*filters)

        total_result = await self.session.execute(count_query)
        total_count = total_result.scalar() or 0

        offset = (page - 1) * page_size
        query = query.order_by(ShipmentException.created_at.desc()).offset(offset).limit(page_size)

        result = await self.session.execute(query)
        items = list(result.scalars().all())

        return items, total_count

    async def create(self, exception: ShipmentException) -> ShipmentException:
        """Persist a new exception entity."""
        self.session.add(exception)
        await self.session.flush()
        return exception

    async def update(self, exception: ShipmentException) -> ShipmentException:
        """Mark modified entity for commit."""
        self.session.add(exception)
        await self.session.flush()
        return exception

    async def add_audit_log(
        self,
        exception_id: uuid.UUID,
        action: str,
        actor_id: Optional[uuid.UUID] = None,
        previous_state: Optional[Dict[str, Any]] = None,
        new_state: Optional[Dict[str, Any]] = None,
        comment: Optional[str] = None,
        actor_name: Optional[str] = None,
        actor_role: Optional[str] = None,
        carrier_code: Optional[str] = None,
        evidence_urls: Optional[List[str]] = None,
    ) -> ExceptionAuditLog:
        """Append an audit record to the exception lifecycle history."""
        log = ExceptionAuditLog(
            id=uuid.uuid4(),
            exception_id=exception_id,
            actor_id=actor_id,
            actor_name=actor_name,
            actor_role=actor_role,
            carrier_code=carrier_code,
            evidence_urls=evidence_urls or [],
            action=action,
            previous_state=previous_state,
            new_state=new_state,
            comment=comment,
            created_at=datetime.now(timezone.utc),
        )
        self.session.add(log)
        await self.session.flush()
        return log

    async def check_and_mark_sla_breaches(self) -> int:
        """Identify overdue unresolved exceptions (both SLA breach and exceeded resolve estimate) and audit them."""
        from datetime import timedelta

        now = datetime.now(timezone.utc)
        active_statuses = [
            ExceptionStatus.OPEN.value,
            ExceptionStatus.INVESTIGATING.value,
            ExceptionStatus.UNDER_ANALYSIS.value,
            ExceptionStatus.SOLUTION_PROPOSED.value,
            ExceptionStatus.AWAITING_CARRIER_RESPONSE.value,
            ExceptionStatus.ACCEPTED.value,
            ExceptionStatus.IN_PROGRESS.value,
            ExceptionStatus.UNDER_VERIFICATION.value,
            ExceptionStatus.REOPENED.value,
            ExceptionStatus.ESCALATED.value,
            ExceptionStatus.RESOLVING.value,
        ]

        query = select(ShipmentException).where(
            ShipmentException.status.in_(active_statuses),
        )
        result = await self.session.execute(query)
        active_exceptions = list(result.scalars().all())

        count = 0
        for exc in active_exceptions:
            meta = dict(exc.metadata_payload or {})
            sla_snap = meta.get("sla_rule_snapshot") or {}
            grace_mins = int(sla_snap.get("grace_period_minutes") or 0)

            # 1. Check SLA deadline (+ grace period)
            if not exc.is_sla_breached and exc.sla_breach_at is not None:
                sla_at = exc.sla_breach_at
                if sla_at.tzinfo is None:
                    sla_at = sla_at.replace(tzinfo=timezone.utc)
                effective_sla_deadline = sla_at + timedelta(minutes=grace_mins)
                if effective_sla_deadline <= now:
                    exc.is_sla_breached = True
                    exc.resolution_sla_status = "SLA_BREACHED"
                    await self.add_audit_log(
                        exception_id=exc.id,
                        action="SLA_BREACHED",
                        actor_id=None,
                        previous_state={"is_sla_breached": False, "resolution_sla_status": exc.resolution_sla_status},
                        new_state={
                            "is_sla_breached": True,
                            "resolution_sla_status": "SLA_BREACHED",
                            "breached_at": now.isoformat(),
                            "grace_period_minutes": grace_mins,
                        },
                        comment=f"SLA deadline ({effective_sla_deadline.isoformat()}) violated while in {exc.status} state.",
                    )
                    from app.core.domain_events import DomainEvent
                    from app.modules.notifications.outbox import enqueue_domain_event

                    shp = getattr(exc, "shipment", None)
                    carrier_obj = getattr(shp, "carrier", None) if shp else None
                    await enqueue_domain_event(
                        self.session,
                        DomainEvent(
                            event_type="SLA_BREACHED",
                            source_module="exceptions",
                            aggregate_type="EXCEPTION",
                            aggregate_id=exc.id,
                            actor_id=None,
                            payload={
                                "exception_id": str(exc.id),
                                "shipment_id": str(exc.shipment_id),
                                "tracking_number": getattr(shp, "tracking_number", None) if shp else None,
                                "exception_type": exc.exception_type,
                                "severity": exc.severity,
                                "carrier_email": getattr(carrier_obj, "contact_email", None) if carrier_obj else None,
                                "customer_email": getattr(shp, "customer_email", None) if shp else None,
                                "breached_at": now.isoformat(),
                            },
                        ),
                    )
                    count += 1
                    continue

            # 2. Check Estimated Resolve Time overrun (before full SLA breach)
            if (
                not exc.is_sla_breached
                and exc.estimated_resolve_at is not None
                and exc.resolution_sla_status not in ("EXCEEDED_ESTIMATE", "SLA_BREACHED")
            ):
                est_at = exc.estimated_resolve_at
                if est_at.tzinfo is None:
                    est_at = est_at.replace(tzinfo=timezone.utc)
                if est_at <= now:
                    prev_sla_st = exc.resolution_sla_status or "ON_TRACK"
                    exc.resolution_sla_status = "EXCEEDED_ESTIMATE"
                    await self.add_audit_log(
                        exception_id=exc.id,
                        action="ESTIMATE_EXCEEDED",
                        actor_id=None,
                        previous_state={"resolution_sla_status": prev_sla_st},
                        new_state={
                            "resolution_sla_status": "EXCEEDED_ESTIMATE",
                            "estimated_resolve_at": est_at.isoformat(),
                            "detected_at": now.isoformat(),
                        },
                        comment=f"Estimated resolve time ({est_at.isoformat()}) exceeded while in {exc.status} state.",
                    )
                    count += 1

        if count > 0:
            await self.session.flush()

        return count
