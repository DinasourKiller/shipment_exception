"""Carrier Recovery & Resource Dispatch Service.

Coordinates recovery plan creation, carrier quote/proposal acceptance,
vehicle/driver resource dispatching, and synchronization with exception lifecycle.
"""

import math
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Set, Tuple
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import EntityNotFoundException, ValidationException
from app.core.logging import get_logger
from app.modules.exceptions.models import (
    ExceptionAction,
    ExceptionStatus,
    ShipmentException,
)
from app.modules.exceptions.repository import ExceptionRepository
from app.modules.exceptions.schemas import (
    ExceptionResolveRequest,
    ExceptionStatusUpdateRequest,
)
from app.modules.exceptions.service import ExceptionService
from app.modules.recovery.models import (
    RecoveryAction,
    RecoveryPlan,
    RecoveryPlanType,
    RecoveryStatus,
)
from app.modules.recovery.repository import RecoveryRepository
from app.modules.recovery.schemas import (
    CarrierAlternativeRequest,
    CarrierCounterProposalRequest,
    PaginatedRecoveryResponse,
    RecoveryPlanCarrierResponseRequest,
    RecoveryPlanCompleteRequest,
    RecoveryPlanCreateRequest,
    RecoveryPlanDispatchRequest,
    RecoveryPlanResponse,
    RecoveryReviseRequest,
    RecoverySmartDispatchRequest,
)

logger = get_logger("control_tower.recovery.service")

# Permitted recovery lifecycle transitions
RECOVERY_ALLOWED_TRANSITIONS: Dict[str, Set[str]] = {
    RecoveryStatus.DRAFT.value: {
        RecoveryStatus.REQUESTED.value,
        RecoveryStatus.CANCELLED.value,
    },
    RecoveryStatus.REQUESTED.value: {
        RecoveryStatus.ACCEPTED.value,
        RecoveryStatus.REJECTED.value,
        RecoveryStatus.COUNTER_PROPOSED.value,
        RecoveryStatus.ALTERNATIVE_REQUESTED.value,
        RecoveryStatus.DISPATCHED.value,  # Direct expedite override
        RecoveryStatus.CANCELLED.value,
    },
    RecoveryStatus.ACCEPTED.value: {
        RecoveryStatus.DISPATCHED.value,
        RecoveryStatus.CANCELLED.value,
    },
    RecoveryStatus.REJECTED.value: {
        RecoveryStatus.REQUESTED.value,  # Re-request with revised terms
        RecoveryStatus.CANCELLED.value,
    },
    RecoveryStatus.COUNTER_PROPOSED.value: {
        RecoveryStatus.REQUESTED.value,
        RecoveryStatus.ACCEPTED.value,
        RecoveryStatus.DISPATCHED.value,
        RecoveryStatus.CANCELLED.value,
    },
    RecoveryStatus.ALTERNATIVE_REQUESTED.value: {
        RecoveryStatus.REQUESTED.value,
        RecoveryStatus.CANCELLED.value,
    },
    RecoveryStatus.DISPATCHED.value: {
        RecoveryStatus.COMPLETED.value,
        RecoveryStatus.CANCELLED.value,
    },
    RecoveryStatus.COMPLETED.value: set(),
    RecoveryStatus.CANCELLED.value: set(),
}


class RecoveryService:
    """Core domain service for orchestrating carrier recovery and resource dispatch."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.recovery_repo = RecoveryRepository(session)
        self.exception_repo = ExceptionRepository(session)
        self.exception_service = ExceptionService(session)

    async def create_plan(
        self,
        request: RecoveryPlanCreateRequest,
        actor_id: Optional[uuid.UUID] = None,
    ) -> RecoveryPlan:
        """Draft a new recovery plan linked to an active exception."""
        exception = await self.exception_repo.get_by_id(request.exception_id)
        if not exception:
            raise EntityNotFoundException("ShipmentException", request.exception_id)

        if exception.status == ExceptionStatus.CLOSED.value:
            raise ValidationException("Cannot initiate recovery for a closed exception.")

        if float(request.estimated_cost) < 0:
            raise ValidationException("Estimated recovery cost cannot be negative.")
        if float(request.estimated_recovery_hours) <= 0:
            raise ValidationException("Estimated recovery hours must be greater than zero.")

        from datetime import timedelta as _td
        now_ts = datetime.now(timezone.utc)
        plan = RecoveryPlan(
            id=uuid.uuid4(),
            exception_id=exception.id,
            plan_type=request.plan_type.value,
            status=RecoveryStatus.DRAFT.value,
            carrier_code=request.carrier_code.strip().upper(),
            carrier_name=request.carrier_name.strip(),
            estimated_cost=round(float(request.estimated_cost), 2),
            estimated_recovery_hours=round(float(request.estimated_recovery_hours), 2),
            estimated_resolve_at=now_ts + _td(hours=float(request.estimated_recovery_hours or 2.0)),
            instructions=request.instructions,
            created_by_id=actor_id,
        )

        saved = await self.recovery_repo.create(plan)

        await self.recovery_repo.add_audit_log(
            recovery_plan_id=saved.id,
            action=RecoveryAction.CREATED.value,
            actor_id=actor_id,
            previous_state={},
            new_state={
                "status": saved.status,
                "plan_type": saved.plan_type,
                "carrier_code": saved.carrier_code,
                "estimated_cost": saved.estimated_cost,
            },
            comment=f"Drafted recovery plan ({saved.plan_type}) with carrier {saved.carrier_name}",
        )

        try:
            from app.modules.audit.service import AuditService
            audit_svc = AuditService(self.session)
            await audit_svc.record_event(
                action="RECOVERY_PLAN_CREATED",
                resource_type="RECOVERY_PLAN",
                resource_id=str(saved.id),
                actor_id=actor_id,
                state_after={
                    "status": saved.status,
                    "plan_type": saved.plan_type,
                    "carrier_code": saved.carrier_code,
                    "estimated_cost": saved.estimated_cost,
                },
                diff_summary={"created": True, "plan_type": saved.plan_type, "carrier": saved.carrier_code},
            )
        except Exception as audit_err:
            logger.debug("System audit recording skipped: %s", audit_err)

        logger.info("Created recovery plan %s for exception %s", saved.id, exception.id)
        return saved

    async def request_carrier(
        self,
        plan_id: uuid.UUID,
        actor_id: Optional[uuid.UUID] = None,
    ) -> RecoveryPlan:
        """Transmit recovery request proposal to assigned carrier."""
        plan = await self.get_plan(plan_id)
        self._validate_transition(plan.status, RecoveryStatus.REQUESTED.value)

        old_status = plan.status
        plan.status = RecoveryStatus.REQUESTED.value
        plan.requested_at = datetime.now(timezone.utc)
        await self.recovery_repo.update(plan)

        await self.recovery_repo.add_audit_log(
            recovery_plan_id=plan.id,
            action=RecoveryAction.REQUESTED.value,
            actor_id=actor_id,
            previous_state={"status": old_status},
            new_state={"status": plan.status, "requested_at": plan.requested_at.isoformat()},
            comment=f"Transmitted recovery dispatch request to {plan.carrier_name} ({plan.carrier_code})",
        )
        return plan

    async def carrier_respond(
        self,
        plan_id: uuid.UUID,
        request: RecoveryPlanCarrierResponseRequest,
        actor_id: Optional[uuid.UUID] = None,
    ) -> RecoveryPlan:
        """Record carrier acceptance or rejection with optional revised terms."""
        plan = await self.get_plan(plan_id)
        target_status = RecoveryStatus.ACCEPTED.value if request.accepted else RecoveryStatus.REJECTED.value
        self._validate_transition(plan.status, target_status)

        old_status = plan.status
        plan.status = target_status
        plan.responded_at = datetime.now(timezone.utc)

        if request.carrier_notes:
            plan.carrier_notes = request.carrier_notes

        action = RecoveryAction.CARRIER_ACCEPTED.value if request.accepted else RecoveryAction.CARRIER_REJECTED.value
        comment = ""

        if request.accepted:
            if request.revised_estimated_cost is not None:
                revised_cost = round(float(request.revised_estimated_cost), 2)
                if revised_cost < 0:
                    raise ValidationException("Revised recovery cost cannot be negative.")
                max_allowed = round(float(plan.estimated_cost) * 1.25, 2) if plan.estimated_cost > 0 else 0.0
                if plan.estimated_cost > 0 and revised_cost > max_allowed:
                    raise ValidationException(
                        f"Unauthorized pricing change: revised cost (${revised_cost:,.2f}) exceeds authorized +25% ceiling (${max_allowed:,.2f})."
                    )
                plan.estimated_cost = revised_cost
            if request.revised_recovery_hours is not None:
                if float(request.revised_recovery_hours) <= 0:
                    raise ValidationException("Revised recovery hours must be greater than zero.")
                plan.estimated_recovery_hours = round(float(request.revised_recovery_hours), 2)
            comment = f"Carrier {plan.carrier_name} accepted recovery request."
        else:
            plan.rejection_reason = request.rejection_reason or "Carrier unable to fulfill recovery SLA."
            comment = f"Carrier {plan.carrier_name} rejected request: {plan.rejection_reason}"

        await self.recovery_repo.update(plan)

        await self.recovery_repo.add_audit_log(
            recovery_plan_id=plan.id,
            action=action,
            actor_id=actor_id,
            previous_state={"status": old_status},
            new_state={
                "status": plan.status,
                "accepted": request.accepted,
                "estimated_cost": plan.estimated_cost,
                "rejection_reason": plan.rejection_reason,
            },
            comment=comment,
        )

        # Accepting a recovery proposal closes the linked exception and notifies Driver & Customer
        if request.accepted and plan.exception_id:
            try:
                exc = await self.exception_service.get_exception(plan.exception_id)
                if exc.status != ExceptionStatus.CLOSED.value:
                    rpt = getattr(exc, "ai_analysis_report", None) or {}
                    base_instr = (
                        (plan.instructions or "").strip()
                        or (exc.recommended_action or "").strip()
                        or (rpt.get("primary_summary") or "").strip()
                    )
                    c_note = (request.carrier_notes or "").strip()
                    if base_instr and c_note and c_note not in base_instr:
                        combined_solution = f"{base_instr}\n\nCarrier Dispatch Notes: {c_note}"
                    else:
                        combined_solution = base_instr or c_note or None

                    await self.exception_service.accept_solution(
                        exception_id=exc.id,
                        comment=f"Carrier {plan.carrier_name} accepted recovery plan {plan.id} — exception closed.",
                        solution_notes=combined_solution,
                        actor_id=actor_id,
                        actor_name=plan.carrier_name,
                        actor_role="Carrier",
                        carrier_code=plan.carrier_code,
                    )
            except Exception as exc_err:
                logger.warning("Could not transition linked exception on plan accept: %s", exc_err)

        await self._emit_recovery_event(
            plan,
            "RECOVERY_PLAN_APPROVED" if request.accepted else "RECOVERY_PLAN_REJECTED",
            actor_id=actor_id,
            extra={"accepted": request.accepted, "rejection_reason": plan.rejection_reason},
        )
        await self._emit_recovery_event(
            plan,
            "RECOVERY_DECISION_SUBMITTED",
            actor_id=actor_id,
            extra={"decision": "APPROVED" if request.accepted else "REJECTED"},
        )

        return plan

    async def _emit_recovery_event(
        self,
        plan: RecoveryPlan,
        event_type: str,
        actor_id: Optional[uuid.UUID] = None,
        extra: Optional[Dict[str, Any]] = None,
    ) -> None:
        import inspect
        from app.core.domain_events import DomainEvent
        from app.modules.notifications.outbox import enqueue_domain_event

        exc = await self.exception_repo.get_by_id(plan.exception_id) if plan.exception_id else None
        if inspect.iscoroutine(exc):
            exc.close()
            exc = None
        shp = getattr(exc, "shipment", None) if exc else None
        carrier_obj = getattr(shp, "carrier", None) if shp else None
        payload: Dict[str, Any] = {
            "recovery_plan_id": str(plan.id),
            "exception_id": str(plan.exception_id) if plan.exception_id else None,
            "shipment_id": str(exc.shipment_id) if exc else None,
            "tracking_number": getattr(shp, "tracking_number", None) if shp else None,
            "carrier_code": plan.carrier_code,
            "carrier_email": getattr(carrier_obj, "contact_email", None) if carrier_obj else None,
            "assigned_to_user_id": str(exc.assigned_to_user_id) if exc and exc.assigned_to_user_id else None,
            "strategy": plan.plan_type,
            "status": plan.status,
        }
        if extra:
            payload.update(extra)
        await enqueue_domain_event(
            self.session,
            DomainEvent(
                event_type=event_type,
                source_module="recovery",
                aggregate_type="RECOVERY",
                aggregate_id=plan.id,
                actor_id=actor_id,
                payload=payload,
            ),
        )

    async def submit_counter_proposal(
        self,
        plan_id: uuid.UUID,
        request: CarrierCounterProposalRequest,
        actor_id: Optional[uuid.UUID] = None,
    ) -> RecoveryPlan:
        """Record carrier's custom recovery solution and route to Driver and/or Warehouse Manager."""
        plan = await self.get_plan(plan_id)
        self._validate_transition(plan.status, RecoveryStatus.COUNTER_PROPOSED.value)

        old_status = plan.status
        plan.status = RecoveryStatus.COUNTER_PROPOSED.value
        plan.responded_at = datetime.now(timezone.utc)
        plan.carrier_notes = (
            f"[Carrier Solution: {request.proposed_strategy}] {request.solution_notes} "
            f"(Routed to: {request.target_recipient})"
        )
        if request.driver_name:
            plan.driver_name = request.driver_name.strip()
        if request.vehicle_plate:
            plan.vehicle_plate = request.vehicle_plate.strip().upper()
        if request.revised_estimated_cost is not None:
            plan.estimated_cost = round(float(request.revised_estimated_cost), 2)
        if request.revised_recovery_hours is not None:
            plan.estimated_recovery_hours = round(float(request.revised_recovery_hours), 2)

        await self.recovery_repo.update(plan)

        await self.recovery_repo.add_audit_log(
            recovery_plan_id=plan.id,
            action=RecoveryAction.CARRIER_COUNTER_PROPOSED.value,
            actor_id=actor_id,
            previous_state={"status": old_status},
            new_state={
                "status": plan.status,
                "proposed_strategy": request.proposed_strategy,
                "target_recipient": request.target_recipient,
            },
            comment=plan.carrier_notes,
        )

        # Log dedicated routing audit entries for Driver / Warehouse Manager
        if request.target_recipient in ("DRIVER", "BOTH"):
            await self.recovery_repo.add_audit_log(
                recovery_plan_id=plan.id,
                action=RecoveryAction.SENT_TO_DRIVER.value,
                actor_id=actor_id,
                new_state={"recipient": "DRIVER", "driver_name": plan.driver_name, "vehicle_plate": plan.vehicle_plate},
                comment=f"Carrier solution dispatched to Driver: {request.solution_notes}",
            )
        if request.target_recipient in ("WAREHOUSE_MANAGER", "BOTH"):
            await self.recovery_repo.add_audit_log(
                recovery_plan_id=plan.id,
                action=RecoveryAction.SENT_TO_WAREHOUSE.value,
                actor_id=actor_id,
                new_state={"recipient": "WAREHOUSE_MANAGER"},
                comment=f"Carrier solution dispatched to Warehouse Manager: {request.solution_notes}",
            )

        # Optional email dispatch to target recipient
        if request.recipient_email:
            try:
                from app.modules.notifications.email_service import EmailService
                email_svc = EmailService(self.session)
                await email_svc.send_direct_email(
                    to_email=request.recipient_email,
                    subject=f"[Carrier Recovery Solution] {request.proposed_strategy} — Plan {str(plan.id)[:8]}",
                    body=(
                        f"Carrier {plan.carrier_name} submitted a recovery solution for {request.target_recipient}:\n\n"
                        f"Strategy: {request.proposed_strategy}\n"
                        f"Instructions: {request.solution_notes}\n"
                        f"Driver/Vehicle: {plan.driver_name or 'N/A'} / {plan.vehicle_plate or 'N/A'}\n"
                    ),
                    event_code="CARRIER_COUNTER_PROPOSAL",
                )
            except Exception as email_err:
                logger.debug("Counter-proposal email skipped: %s", email_err)

        # Close parent exception & notify Driver (issue + solution) and Customer (issue + delay time)
        if request.target_recipient in ("DRIVER", "BOTH"):
            try:
                exc = await self.exception_repo.get_by_id(plan.exception_id)
                if exc and exc.status != ExceptionStatus.CLOSED.value:
                    await self.exception_service.accept_solution(
                        exception_id=exc.id,
                        comment=f"Carrier solution dispatched to Driver: {request.solution_notes}",
                        solution_notes=request.solution_notes,
                        actor_id=actor_id,
                        actor_name=plan.carrier_name,
                        actor_role="Carrier",
                    )
            except Exception as close_err:
                logger.warning("Failed to close exception after dispatching solution to driver: %s", close_err)

        try:
            from app.modules.audit.service import AuditService
            await AuditService(self.session).record_event(
                action="RECOVERY_COUNTER_PROPOSED",
                resource_type="RECOVERY_PLAN",
                resource_id=str(plan.id),
                actor_id=actor_id,
                state_after={"status": plan.status, "target_recipient": request.target_recipient},
            )
        except Exception:
            pass

        await self._emit_recovery_event(
            plan,
            "ALTERNATIVE_RECOVERY_PROPOSED",
            actor_id=actor_id,
            extra={
                "target_recipient": request.target_recipient,
                "summary": f"Carrier {plan.carrier_name} proposed alternative recovery solution.",
            },
        )

        return await self.get_plan(plan.id)

    async def _lookup_carrier_email_and_driver(
        self, shipment: Optional[Any], carrier_code: str
    ) -> Tuple[Optional[str], str, str, str]:
        """Resolve carrier contact email and shipment-assigned driver/vehicle from fleet_resources."""
        carrier_email = None
        driver_name = "Assigned Fleet Driver"
        driver_phone = "On File"
        vehicle_plate = "ASSIGNED-UNIT"

        raw_meta = (getattr(shipment, "raw_metadata", None) or {}) if shipment else {}
        if raw_meta.get("driver_name"):
            driver_name = str(raw_meta["driver_name"])
        if raw_meta.get("driver_phone"):
            driver_phone = str(raw_meta["driver_phone"])
        if raw_meta.get("vehicle_plate"):
            vehicle_plate = str(raw_meta["vehicle_plate"])

        try:
            from sqlalchemy import select
            from app.modules.resources.models import FleetResource
            rows = (await self.session.execute(select(FleetResource))).scalars().all()
            code_l = (carrier_code or "").strip().lower()
            for r in rows:
                if (r.carrier_id or "").strip().lower() == code_l:
                    if r.type == "Carrier" and r.plate_number and "@" in r.plate_number:
                        carrier_email = r.plate_number.strip()
                    elif r.type == "Driver" and driver_name == "Assigned Fleet Driver":
                        driver_name = r.model or r.resource_code or driver_name
                        if r.assigned_driver:
                            driver_phone = r.assigned_driver
                    elif r.type == "Vehicle" and vehicle_plate == "ASSIGNED-UNIT":
                        vehicle_plate = r.plate_number or r.resource_code or vehicle_plate
        except Exception:
            pass
        return carrier_email, driver_name, driver_phone, vehicle_plate

    async def _send_recovery_email(
        self,
        to_email: Optional[str],
        subject: str,
        body: str,
        event_code: str,
    ) -> bool:
        if not to_email or "@" not in to_email:
            return False
        try:
            from app.modules.notifications.email_service import EmailService
            res = await EmailService(self.session).send_direct_email(
                to_email=to_email,
                subject=subject,
                body=body,
                event_code=event_code,
            )
            return bool(res.get("success"))
        except Exception as exc:
            logger.debug("Recovery email skipped: %s", exc)
            return False

    async def smart_propose_and_route(
        self,
        request: RecoverySmartDispatchRequest,
        actor_id: Optional[uuid.UUID] = None,
    ) -> RecoveryPlan:
        """Route recovery automatically based on exception severity:
        - LOW: Auto-dispatch directly to assigned Driver + track for Carrier (no Carrier confirmation needed)
        - MEDIUM/HIGH/CRITICAL: Transmit proposal to Carrier for confirmation + Email + In-App
        """
        exception = await self.exception_repo.get_by_id(request.exception_id)
        if not exception:
            raise EntityNotFoundException("ShipmentException", request.exception_id)

        shipment = getattr(exception, "shipment", None)
        severity = (exception.severity or "MEDIUM").upper()
        carrier_email, driver_name, driver_phone, vehicle_plate = await self._lookup_carrier_email_and_driver(
            shipment, request.carrier_code
        )
        target_email = request.carrier_email or carrier_email

        full_instructions = (request.instructions or "").strip()
        resolved_currency = self._resolve_shipment_currency(shipment)
        sym = self._currency_symbol(resolved_currency)
        if request.alternative_summary:
            alt_cost_txt = f" (Est. {sym}{request.alternative_cost:,.2f})" if request.alternative_cost is not None else ""
            full_instructions = f"{full_instructions}\n\nAlternative Option{alt_cost_txt}: {request.alternative_summary}".strip()

        now = datetime.now(timezone.utc)
        is_low = severity == "LOW"

        from datetime import timedelta as _td
        est_resolve_ts = now + _td(hours=float(request.estimated_recovery_hours or 2.0))
        plan = RecoveryPlan(
            id=uuid.uuid4(),
            exception_id=request.exception_id,
            plan_type=request.plan_type.value,
            status=RecoveryStatus.DISPATCHED.value if is_low else RecoveryStatus.REQUESTED.value,
            carrier_code=request.carrier_code.strip().upper(),
            carrier_name=request.carrier_name.strip(),
            estimated_cost=round(float(request.estimated_cost), 2),
            currency=self._resolve_shipment_currency(shipment),
            estimated_recovery_hours=round(float(request.estimated_recovery_hours), 2),
            estimated_resolve_at=est_resolve_ts,
            instructions=full_instructions or None,
            driver_name=driver_name if is_low else None,
            driver_phone=driver_phone if is_low else None,
            vehicle_plate=vehicle_plate if is_low else None,
            requested_at=now,
            dispatched_at=now if is_low else None,
            created_by_id=actor_id,
            carrier_notes=(
                "LOW severity exception: Auto-dispatched directly to assigned Driver (Carrier tracking enabled; no confirmation required)."
                if is_low
                else None
            ),
        )
        await self.recovery_repo.create(plan)
        if exception:
            exception.estimated_resolve_at = est_resolve_ts
            if shipment is not None:
                await self.exception_service.recalculate_shipment_eta(
                    shipment=shipment,
                    delay_hours=float(request.estimated_recovery_hours or 2.0),
                    reason=f"Recovery Plan ({request.plan_type.value}) proposed with {request.estimated_recovery_hours}h estimate",
                    trigger_exception=exception,
                    actor_id=actor_id,
                )

        if is_low:
            await self.recovery_repo.add_audit_log(
                recovery_plan_id=plan.id,
                action=RecoveryAction.LOW_SEVERITY_AUTO_DISPATCHED.value,
                actor_id=actor_id,
                new_state={"status": plan.status, "severity": severity, "driver_name": driver_name, "vehicle_plate": vehicle_plate},
                comment=f"LOW severity: Auto-dispatched directly to assigned Driver ({driver_name}, {vehicle_plate}) without Carrier confirmation.",
            )
            await self.recovery_repo.add_audit_log(
                recovery_plan_id=plan.id,
                action=RecoveryAction.SENT_TO_DRIVER.value,
                actor_id=actor_id,
                new_state={"driver_name": driver_name, "driver_phone": driver_phone},
                comment=f"Solution sent to assigned Driver: {full_instructions[:200]}",
            )
            if exception.status in (ExceptionStatus.OPEN.value, ExceptionStatus.INVESTIGATING.value, ExceptionStatus.ESCALATED.value):
                await self.exception_service.update_status(
                    exception.id,
                    ExceptionStatusUpdateRequest(
                        status=ExceptionStatus.RESOLVING,
                        comment=f"LOW severity auto-dispatched to Driver {driver_name} (Plan {plan.id})",
                    ),
                    actor_id=actor_id,
                )
        else:
            await self.recovery_repo.add_audit_log(
                recovery_plan_id=plan.id,
                action=RecoveryAction.REQUESTED.value,
                actor_id=actor_id,
                new_state={"status": plan.status, "severity": severity, "estimated_cost": plan.estimated_cost},
                comment=f"Proposal ({sym}{plan.estimated_cost:,.2f}, {plan.estimated_recovery_hours}h) sent to {plan.carrier_name} for confirmation.",
            )
            if exception.status in (
                ExceptionStatus.OPEN.value,
                ExceptionStatus.UNDER_ANALYSIS.value,
                ExceptionStatus.INVESTIGATING.value,
                ExceptionStatus.ESCALATED.value,
            ):
                await self.exception_service.update_status(
                    exception.id,
                    ExceptionStatusUpdateRequest(
                        status=ExceptionStatus.AWAITING_CARRIER_RESPONSE,
                        comment=f"Recovery proposal ({sym}{plan.estimated_cost:,.2f}, {plan.estimated_recovery_hours}h) sent to {plan.carrier_name} for review.",
                    ),
                    actor_id=actor_id,
                )

        inline_sent = False
        if request.send_email and target_email:
            ref = getattr(shipment, "tracking_number", None) or str(exception.shipment_id)[:8]
            subj = (
                f"[Tracking Notice — Low Severity] Auto-Dispatched Solution for {ref}"
                if is_low
                else f"[Action Required — {severity}] Recovery Proposal & Cost for {ref}"
            )
            body = (
                f"Shipment: {ref} | Severity: {severity}\n"
                f"Exception Issue: {exception.title}\n"
                f"Strategy: {plan.plan_type} | Est. Cost: ${plan.estimated_cost:,.2f} | Turnaround: {plan.estimated_recovery_hours}h\n\n"
                f"Solution:\n{full_instructions}\n\n"
                + (
                    f"Auto-Dispatched to Assigned Driver: {driver_name} ({vehicle_plate}). Tracked in your Carrier Portal (no confirmation required)."
                    if is_low
                    else "Please Accept, Reject, Propose Your Solution, or Ask for an Alternative in the Carrier Portal."
                )
            )
            await self._send_recovery_email(target_email, subj, body, "RECOVERY_PROPOSAL")
            inline_sent = True

        from app.core.domain_events import DomainEvent
        from app.modules.notifications.outbox import enqueue_domain_event

        await enqueue_domain_event(
            self.session,
            DomainEvent(
                event_type="RECOVERY_PLAN_PROPOSED",
                source_module="recovery",
                aggregate_type="RECOVERY",
                aggregate_id=plan.id,
                actor_id=actor_id,
                payload={
                    "recovery_plan_id": str(plan.id),
                    "exception_id": str(exception.id),
                    "shipment_id": str(exception.shipment_id),
                    "tracking_number": getattr(shipment, "tracking_number", None),
                    "strategy": plan.plan_type,
                    "severity": severity,
                    "estimated_cost": plan.estimated_cost,
                    "estimated_recovery_hours": plan.estimated_recovery_hours,
                    "carrier_email": target_email if not is_low else None,
                    "driver_email": target_email if is_low else None,
                    "summary": f"Recovery plan ({plan.plan_type}) proposed for {getattr(shipment, 'tracking_number', None) or str(exception.shipment_id)[:8]}.",
                    "inline_email_sent": inline_sent,
                },
            ),
        )
        await self.session.flush()

        return await self.get_plan(plan.id)

    async def revise_and_send_alternative(
        self,
        plan_id: uuid.UUID,
        request: RecoveryReviseRequest,
        actor_id: Optional[uuid.UUID] = None,
    ) -> RecoveryPlan:
        """Revise a rejected/alternative-requested plan with a new proposal & send to Carrier."""
        plan = await self.get_plan(plan_id)
        if plan.status not in (
            RecoveryStatus.REJECTED.value,
            RecoveryStatus.ALTERNATIVE_REQUESTED.value,
            RecoveryStatus.COUNTER_PROPOSED.value,
            RecoveryStatus.DRAFT.value,
        ):
            raise ValidationException(f"Cannot send alternative proposal when plan status is '{plan.status}'.")

        old_status = plan.status
        sym = self._currency_symbol(getattr(plan, "currency", None) or "INR")
        full_instructions = request.instructions.strip()
        if request.alternative_summary:
            alt_cost_txt = f" (Est. {sym}{request.alternative_cost:,.2f})" if request.alternative_cost is not None else ""
            full_instructions = f"{full_instructions}\n\nSecondary Alternative{alt_cost_txt}: {request.alternative_summary}".strip()

        plan.plan_type = request.plan_type.value
        plan.estimated_cost = round(float(request.estimated_cost), 2)
        plan.estimated_recovery_hours = round(float(request.estimated_recovery_hours), 2)
        plan.instructions = full_instructions
        plan.rejection_reason = None
        plan.status = RecoveryStatus.REQUESTED.value
        plan.requested_at = datetime.now(timezone.utc)

        await self.recovery_repo.update(plan)
        await self.recovery_repo.add_audit_log(
            recovery_plan_id=plan.id,
            action=RecoveryAction.REVISED_ALTERNATIVE_SENT.value,
            actor_id=actor_id,
            previous_state={"status": old_status},
            new_state={"status": plan.status, "plan_type": plan.plan_type, "estimated_cost": plan.estimated_cost},
            comment=f"Revised alternative proposal ({plan.plan_type}, {sym}{plan.estimated_cost:,.2f}) sent to {plan.carrier_name}.",
        )

        if request.send_email:
            exception = await self.exception_repo.get_by_id(plan.exception_id)
            shipment = getattr(exception, "shipment", None) if exception else None
            carrier_email, _, _, _ = await self._lookup_carrier_email_and_driver(shipment, plan.carrier_code)
            target_email = request.carrier_email or carrier_email
            if target_email:
                ref = getattr(shipment, "tracking_number", None) or str(plan.exception_id)[:8]
                await self._send_recovery_email(
                    target_email,
                    f"[Alternative Recovery Proposal] {ref}: {plan.plan_type}",
                    (
                        f"Control Tower has prepared an alternative recovery proposal for {ref}:\n\n"
                        f"New Strategy: {plan.plan_type} | Est. Cost: ${plan.estimated_cost:,.2f} | Turnaround: {plan.estimated_recovery_hours}h\n"
                        f"Instructions & Options:\n{full_instructions}\n\n"
                        f"Please review and respond in the Carrier Portal."
                    ),
                    "RECOVERY_ALTERNATIVE_PROPOSAL",
                )

        return await self.get_plan(plan.id)

    async def request_alternative_proposal(
        self,
        plan_id: uuid.UUID,
        request: CarrierAlternativeRequest,
        actor_id: Optional[uuid.UUID] = None,
    ) -> RecoveryPlan:
        """Record carrier request for an alternative recovery proposal from Control Tower."""
        plan = await self.get_plan(plan_id)
        self._validate_transition(plan.status, RecoveryStatus.ALTERNATIVE_REQUESTED.value)

        old_status = plan.status
        plan.status = RecoveryStatus.ALTERNATIVE_REQUESTED.value
        plan.responded_at = datetime.now(timezone.utc)
        pref = f" (Preferred: {request.preferred_strategy})" if request.preferred_strategy else ""
        plan.carrier_notes = f"[Alternative Requested]{pref} {request.reason}"

        await self.recovery_repo.update(plan)
        await self.recovery_repo.add_audit_log(
            recovery_plan_id=plan.id,
            action=RecoveryAction.CARRIER_REQUESTED_ALTERNATIVE.value,
            actor_id=actor_id,
            previous_state={"status": old_status},
            new_state={"status": plan.status, "preferred_strategy": request.preferred_strategy},
            comment=plan.carrier_notes,
        )

        # Transition parent exception to UNDER_ANALYSIS, archive previous AI analysis, and notify Control Tower Analyst
        try:
            from app.modules.exceptions.models import ExceptionAction, ExceptionStatus
            from app.modules.notifications.models import Notification
            exc = await self.exception_repo.get_by_id(plan.exception_id)
            if exc and exc.status not in {ExceptionStatus.RESOLVED.value, ExceptionStatus.CLOSED.value}:
                prev_exc_status = exc.status
                ex_meta = dict(exc.metadata_payload or {})
                prev_list = list(ex_meta.get("previous_analyses") or [])
                if exc.ai_analysis_report and not any(
                    p.get("generated_at") == exc.ai_analysis_report.get("generated_at") for p in prev_list
                ):
                    prev_list.append(
                        {
                            "generated_at": exc.ai_analysis_report.get("generated_at"),
                            "primary_strategy": exc.ai_analysis_report.get("primary_strategy"),
                            "primary_summary": exc.ai_analysis_report.get("primary_summary"),
                            "root_cause": exc.ai_analysis_report.get("root_cause"),
                            "estimated_cost_usd": exc.ai_analysis_report.get("estimated_cost_usd"),
                            "carrier_expectation": request.reason,
                        }
                    )
                    ex_meta["previous_analyses"] = prev_list[-10:]
                ex_meta["carrier_alternative_reason"] = request.reason
                ex_meta["carrier_reopen_expectation"] = request.reason
                if request.preferred_strategy:
                    ex_meta["carrier_preferred_strategy"] = request.preferred_strategy
                exc.metadata_payload = ex_meta
                exc.status = ExceptionStatus.UNDER_ANALYSIS.value
                await self.exception_repo.update(exc)
                await self.exception_repo.add_audit_log(
                    exception_id=exc.id,
                    action=ExceptionAction.STATUS_CHANGED.value,
                    actor_id=actor_id,
                    previous_state={"status": prev_exc_status},
                    new_state={"status": exc.status, "carrier_alternative_reason": request.reason},
                    comment=f"Carrier requested alternative solution: {request.reason}",
                )
                shp_ref = (
                    getattr(exc.shipment, "tracking_number", None)
                    or getattr(exc.shipment, "external_reference", None)
                    or str(exc.shipment_id)[:8]
                )
                self.session.add(
                    Notification(
                        title=f"Alternative Solution Requested — {shp_ref}",
                        message=f"Carrier ({plan.carrier_name}) requested re-analysis: {request.reason}",
                        priority="HIGH",
                        channel="IN_APP",
                        entity_type="EXCEPTION",
                        entity_id=exc.id,
                        status="SENT",
                    )
                )
        except Exception as alt_err:
            logger.warning("Failed to notify CTA on carrier alternative request: %s", alt_err)

        try:
            from app.modules.audit.service import AuditService
            await AuditService(self.session).record_event(
                action="RECOVERY_ALTERNATIVE_REQUESTED",
                resource_type="RECOVERY_PLAN",
                resource_id=str(plan.id),
                actor_id=actor_id,
                state_after={"status": plan.status, "reason": request.reason},
            )
        except Exception:
            pass

        await self._emit_recovery_event(
            plan,
            "ALTERNATIVE_RECOVERY_REQUESTED",
            actor_id=actor_id,
            extra={
                "target_recipient": getattr(request, "target_recipient", None) or "Control Tower Analyst",
                "preferred_strategy": request.preferred_strategy,
                "reason": request.reason,
                "summary": f"Carrier {plan.carrier_name} requested an alternative recovery proposal: {request.reason}",
            },
        )

        return await self.get_plan(plan.id)

    async def _lookup_carrier_email_and_driver(
        self, shipment: Optional[Any], carrier_code: str
    ) -> Tuple[Optional[str], str, str, str]:
        """Resolve carrier contact email and shipment-assigned driver/vehicle from fleet_resources."""
        carrier_email = None
        driver_name = "Assigned Fleet Driver"
        driver_phone = "On File"
        vehicle_plate = "ASSIGNED-UNIT"

        raw_meta = (getattr(shipment, "raw_metadata", None) or {}) if shipment else {}
        if raw_meta.get("driver_name"):
            driver_name = str(raw_meta["driver_name"])
        if raw_meta.get("driver_phone"):
            driver_phone = str(raw_meta["driver_phone"])
        if raw_meta.get("vehicle_plate"):
            vehicle_plate = str(raw_meta["vehicle_plate"])

        try:
            from sqlalchemy import select
            from app.modules.resources.models import FleetResource
            rows = (await self.session.execute(select(FleetResource))).scalars().all()
            code_l = (carrier_code or "").strip().lower()
            for r in rows:
                if (r.carrier_id or "").strip().lower() == code_l:
                    if r.type == "Carrier" and r.plate_number and "@" in r.plate_number:
                        carrier_email = r.plate_number.strip()
                    elif r.type == "Driver" and driver_name == "Assigned Fleet Driver":
                        driver_name = r.model or r.resource_code or driver_name
                        if r.assigned_driver:
                            driver_phone = r.assigned_driver
                    elif r.type == "Vehicle" and vehicle_plate == "ASSIGNED-UNIT":
                        vehicle_plate = r.plate_number or r.resource_code or vehicle_plate
        except Exception:
            pass
        return carrier_email, driver_name, driver_phone, vehicle_plate

    async def _send_recovery_email(
        self,
        to_email: Optional[str],
        subject: str,
        body: str,
        event_code: str,
    ) -> bool:
        if not to_email or "@" not in to_email:
            return False
        try:
            from app.modules.notifications.email_service import EmailService
            res = await EmailService(self.session).send_direct_email(
                to_email=to_email,
                subject=subject,
                body=body,
                event_code=event_code,
            )
            return bool(res.get("success"))
        except Exception as exc:
            logger.debug("Recovery email skipped: %s", exc)
            return False

    async def smart_propose_and_route(
        self,
        request: RecoverySmartDispatchRequest,
        actor_id: Optional[uuid.UUID] = None,
    ) -> RecoveryPlan:
        """Route recovery automatically based on exception severity:
        - LOW: Auto-dispatch directly to assigned Driver + track for Carrier (no Carrier confirmation needed)
        - MEDIUM/HIGH/CRITICAL: Transmit proposal to Carrier for confirmation + Email + In-App
        """
        exception = await self.exception_repo.get_by_id(request.exception_id)
        if not exception:
            raise EntityNotFoundException("ShipmentException", request.exception_id)

        shipment = getattr(exception, "shipment", None)
        severity = (exception.severity or "MEDIUM").upper()
        carrier_email, driver_name, driver_phone, vehicle_plate = await self._lookup_carrier_email_and_driver(
            shipment, request.carrier_code
        )
        target_email = request.carrier_email or carrier_email

        full_instructions = (request.instructions or "").strip()
        resolved_currency = self._resolve_shipment_currency(shipment)
        sym = self._currency_symbol(resolved_currency)
        if request.alternative_summary:
            alt_cost_txt = f" (Est. {sym}{request.alternative_cost:,.2f})" if request.alternative_cost is not None else ""
            full_instructions = f"{full_instructions}\n\nAlternative Option{alt_cost_txt}: {request.alternative_summary}".strip()

        now = datetime.now(timezone.utc)
        is_low = severity == "LOW"

        from datetime import timedelta as _td
        est_resolve_ts = now + _td(hours=float(request.estimated_recovery_hours or 2.0))
        plan = RecoveryPlan(
            id=uuid.uuid4(),
            exception_id=request.exception_id,
            plan_type=request.plan_type.value,
            status=RecoveryStatus.DISPATCHED.value if is_low else RecoveryStatus.REQUESTED.value,
            carrier_code=request.carrier_code.strip().upper(),
            carrier_name=request.carrier_name.strip(),
            estimated_cost=round(float(request.estimated_cost), 2),
            currency=self._resolve_shipment_currency(shipment),
            estimated_recovery_hours=round(float(request.estimated_recovery_hours), 2),
            estimated_resolve_at=est_resolve_ts,
            instructions=full_instructions or None,
            driver_name=driver_name if is_low else None,
            driver_phone=driver_phone if is_low else None,
            vehicle_plate=vehicle_plate if is_low else None,
            requested_at=now,
            dispatched_at=now if is_low else None,
            created_by_id=actor_id,
            carrier_notes=(
                "LOW severity exception: Auto-dispatched directly to assigned Driver (Carrier tracking enabled; no confirmation required)."
                if is_low
                else None
            ),
        )
        await self.recovery_repo.create(plan)
        if exception:
            exception.estimated_resolve_at = est_resolve_ts
            if shipment is not None:
                await self.exception_service.recalculate_shipment_eta(
                    shipment=shipment,
                    delay_hours=float(request.estimated_recovery_hours or 2.0),
                    reason=f"Recovery Plan ({request.plan_type.value}) proposed with {request.estimated_recovery_hours}h estimate",
                    trigger_exception=exception,
                    actor_id=actor_id,
                )

        if is_low:
            await self.recovery_repo.add_audit_log(
                recovery_plan_id=plan.id,
                action=RecoveryAction.LOW_SEVERITY_AUTO_DISPATCHED.value,
                actor_id=actor_id,
                new_state={"status": plan.status, "severity": severity, "driver_name": driver_name, "vehicle_plate": vehicle_plate},
                comment=f"LOW severity: Auto-dispatched directly to assigned Driver ({driver_name}, {vehicle_plate}) without Carrier confirmation.",
            )
            await self.recovery_repo.add_audit_log(
                recovery_plan_id=plan.id,
                action=RecoveryAction.SENT_TO_DRIVER.value,
                actor_id=actor_id,
                new_state={"driver_name": driver_name, "driver_phone": driver_phone},
                comment=f"Solution sent to assigned Driver: {full_instructions[:200]}",
            )
            if exception.status in (ExceptionStatus.OPEN.value, ExceptionStatus.INVESTIGATING.value, ExceptionStatus.ESCALATED.value):
                await self.exception_service.update_status(
                    exception.id,
                    ExceptionStatusUpdateRequest(
                        status=ExceptionStatus.RESOLVING,
                        comment=f"LOW severity auto-dispatched to Driver {driver_name} (Plan {plan.id})",
                    ),
                    actor_id=actor_id,
                )
        else:
            await self.recovery_repo.add_audit_log(
                recovery_plan_id=plan.id,
                action=RecoveryAction.REQUESTED.value,
                actor_id=actor_id,
                new_state={"status": plan.status, "severity": severity, "estimated_cost": plan.estimated_cost},
                comment=f"Proposal ({sym}{plan.estimated_cost:,.2f}, {plan.estimated_recovery_hours}h) sent to {plan.carrier_name} for confirmation.",
            )
            if exception.status in (
                ExceptionStatus.OPEN.value,
                ExceptionStatus.UNDER_ANALYSIS.value,
                ExceptionStatus.INVESTIGATING.value,
                ExceptionStatus.ESCALATED.value,
            ):
                await self.exception_service.update_status(
                    exception.id,
                    ExceptionStatusUpdateRequest(
                        status=ExceptionStatus.AWAITING_CARRIER_RESPONSE,
                        comment=f"Recovery proposal ({sym}{plan.estimated_cost:,.2f}, {plan.estimated_recovery_hours}h) sent to {plan.carrier_name} for review.",
                    ),
                    actor_id=actor_id,
                )

        inline_sent = False
        if request.send_email and target_email:
            ref = getattr(shipment, "tracking_number", None) or str(exception.shipment_id)[:8]
            subj = (
                f"[Tracking Notice — Low Severity] Auto-Dispatched Solution for {ref}"
                if is_low
                else f"[Action Required — {severity}] Recovery Proposal & Cost for {ref}"
            )
            body = (
                f"Shipment: {ref} | Severity: {severity}\n"
                f"Exception Issue: {exception.title}\n"
                f"Strategy: {plan.plan_type} | Est. Cost: ${plan.estimated_cost:,.2f} | Turnaround: {plan.estimated_recovery_hours}h\n\n"
                f"Solution:\n{full_instructions}\n\n"
                + (
                    f"Auto-Dispatched to Assigned Driver: {driver_name} ({vehicle_plate}). Tracked in your Carrier Portal (no confirmation required)."
                    if is_low
                    else "Please Accept, Reject, Propose Your Solution, or Ask for an Alternative in the Carrier Portal."
                )
            )
            await self._send_recovery_email(target_email, subj, body, "RECOVERY_PROPOSAL")
            inline_sent = True

        from app.core.domain_events import DomainEvent
        from app.modules.notifications.outbox import enqueue_domain_event

        await enqueue_domain_event(
            self.session,
            DomainEvent(
                event_type="RECOVERY_PLAN_PROPOSED",
                source_module="recovery",
                aggregate_type="RECOVERY",
                aggregate_id=plan.id,
                actor_id=actor_id,
                payload={
                    "recovery_plan_id": str(plan.id),
                    "exception_id": str(exception.id),
                    "shipment_id": str(exception.shipment_id),
                    "tracking_number": getattr(shipment, "tracking_number", None),
                    "strategy": plan.plan_type,
                    "severity": severity,
                    "estimated_cost": plan.estimated_cost,
                    "estimated_recovery_hours": plan.estimated_recovery_hours,
                    "carrier_email": target_email if not is_low else None,
                    "driver_email": target_email if is_low else None,
                    "summary": f"Recovery plan ({plan.plan_type}) proposed for {getattr(shipment, 'tracking_number', None) or str(exception.shipment_id)[:8]}.",
                    "inline_email_sent": inline_sent,
                },
            ),
        )
        await self.session.flush()

        return await self.get_plan(plan.id)

    async def revise_and_send_alternative(
        self,
        plan_id: uuid.UUID,
        request: RecoveryReviseRequest,
        actor_id: Optional[uuid.UUID] = None,
    ) -> RecoveryPlan:
        """Revise a rejected/alternative-requested plan with a new proposal & send to Carrier."""
        plan = await self.get_plan(plan_id)
        if plan.status not in (
            RecoveryStatus.REJECTED.value,
            RecoveryStatus.ALTERNATIVE_REQUESTED.value,
            RecoveryStatus.COUNTER_PROPOSED.value,
            RecoveryStatus.DRAFT.value,
        ):
            raise ValidationException(f"Cannot send alternative proposal when plan status is '{plan.status}'.")

        old_status = plan.status
        sym = self._currency_symbol(getattr(plan, "currency", None) or "INR")
        full_instructions = request.instructions.strip()
        if request.alternative_summary:
            alt_cost_txt = f" (Est. {sym}{request.alternative_cost:,.2f})" if request.alternative_cost is not None else ""
            full_instructions = f"{full_instructions}\n\nSecondary Alternative{alt_cost_txt}: {request.alternative_summary}".strip()

        plan.plan_type = request.plan_type.value
        plan.estimated_cost = round(float(request.estimated_cost), 2)
        plan.estimated_recovery_hours = round(float(request.estimated_recovery_hours), 2)
        plan.instructions = full_instructions
        plan.rejection_reason = None
        plan.status = RecoveryStatus.REQUESTED.value
        plan.requested_at = datetime.now(timezone.utc)

        await self.recovery_repo.update(plan)
        await self.recovery_repo.add_audit_log(
            recovery_plan_id=plan.id,
            action=RecoveryAction.REVISED_ALTERNATIVE_SENT.value,
            actor_id=actor_id,
            previous_state={"status": old_status},
            new_state={"status": plan.status, "plan_type": plan.plan_type, "estimated_cost": plan.estimated_cost},
            comment=f"Revised alternative proposal ({plan.plan_type}, {sym}{plan.estimated_cost:,.2f}) sent to {plan.carrier_name}.",
        )

        if request.send_email:
            exception = await self.exception_repo.get_by_id(plan.exception_id)
            shipment = getattr(exception, "shipment", None) if exception else None
            carrier_email, _, _, _ = await self._lookup_carrier_email_and_driver(shipment, plan.carrier_code)
            target_email = request.carrier_email or carrier_email
            if target_email:
                ref = getattr(shipment, "tracking_number", None) or str(plan.exception_id)[:8]
                await self._send_recovery_email(
                    target_email,
                    f"[Alternative Recovery Proposal] {ref}: {plan.plan_type}",
                    (
                        f"Control Tower has prepared an alternative recovery proposal for {ref}:\n\n"
                        f"New Strategy: {plan.plan_type} | Est. Cost: ${plan.estimated_cost:,.2f} | Turnaround: {plan.estimated_recovery_hours}h\n"
                        f"Instructions & Options:\n{full_instructions}\n\n"
                        f"Please review and respond in the Carrier Portal."
                    ),
                    "RECOVERY_ALTERNATIVE_PROPOSAL",
                )

        return await self.get_plan(plan.id)

    async def dispatch_resources(
        self,
        plan_id: uuid.UUID,
        request: RecoveryPlanDispatchRequest,
        actor_id: Optional[uuid.UUID] = None,
    ) -> RecoveryPlan:
        """Confirm driver/vehicle resources and dispatch recovery action."""
        plan = await self.get_plan(plan_id)
        self._validate_transition(plan.status, RecoveryStatus.DISPATCHED.value)

        old_status = plan.status
        plan.status = RecoveryStatus.DISPATCHED.value
        plan.driver_name = request.driver_name.strip()
        plan.driver_phone = request.driver_phone.strip()
        plan.vehicle_plate = request.vehicle_plate.strip().upper()
        plan.dispatched_at = datetime.now(timezone.utc)

        await self.recovery_repo.update(plan)

        await self.recovery_repo.add_audit_log(
            recovery_plan_id=plan.id,
            action=RecoveryAction.DISPATCHED.value,
            actor_id=actor_id,
            previous_state={"status": old_status},
            new_state={
                "status": plan.status,
                "driver_name": plan.driver_name,
                "vehicle_plate": plan.vehicle_plate,
                "dispatched_at": plan.dispatched_at.isoformat(),
            },
            comment=f"Dispatched driver {plan.driver_name} (Plate: {plan.vehicle_plate})",
        )

        try:
            from app.modules.audit.service import AuditService
            audit_svc = AuditService(self.session)
            await audit_svc.record_event(
                action="RECOVERY_DISPATCHED",
                resource_type="RECOVERY_PLAN",
                resource_id=str(plan.id),
                actor_id=actor_id,
                state_before={"status": old_status},
                state_after={"status": plan.status, "driver": plan.driver_name, "plate": plan.vehicle_plate},
                diff_summary={"status": {"from": old_status, "to": plan.status}, "driver": plan.driver_name},
            )
        except Exception as audit_err:
            logger.debug("System audit recording skipped: %s", audit_err)

        # Hook: Advance underlying exception to RESOLVING
        try:
            exception = await self.exception_repo.get_by_id(plan.exception_id)
            if exception and exception.status in (
                ExceptionStatus.OPEN.value,
                ExceptionStatus.INVESTIGATING.value,
                ExceptionStatus.ESCALATED.value,
            ):
                await self.exception_service.update_status(
                    exception_id=exception.id,
                    request=ExceptionStatusUpdateRequest(
                        status=ExceptionStatus.RESOLVING,
                        comment=f"Recovery plan {plan.id} dispatched: driver {plan.driver_name}, plate {plan.vehicle_plate}",
                    ),
                    actor_id=actor_id,
                )
                logger.info("Exception %s automatically transitioned to RESOLVING upon recovery dispatch", exception.id)
        except Exception as err:
            logger.warning("Failed to auto-update exception status on dispatch: %s", err)

        # Broadcast real-time recovery dispatch to WebSocket subscribers
        try:
            from app.modules.realtime.broadcaster import broadcaster
            from app.modules.realtime.schemas import CHANNEL_ALERTS_ALL, EVENT_RECOVERY_DISPATCHED
            broadcaster.publish_nowait(
                channel=CHANNEL_ALERTS_ALL,
                event_type=EVENT_RECOVERY_DISPATCHED,
                payload={
                    "plan_id": str(plan.id),
                    "exception_id": str(plan.exception_id),
                    "carrier_name": plan.carrier_name,
                    "driver_name": plan.driver_name,
                    "vehicle_plate": plan.vehicle_plate,
                    "estimated_arrival": plan.estimated_arrival.isoformat() if plan.estimated_arrival else None,
                    "status": plan.status,
                },
            )
        except Exception as b_err:
            logger.debug("Real-time broadcast skipped: %s", b_err)

        await self._emit_recovery_event(
            plan,
            "RECOVERY_PLAN_STARTED",
            actor_id=actor_id,
            extra={"driver_name": plan.driver_name, "vehicle_plate": plan.vehicle_plate},
        )
        return plan

    async def complete_recovery(
        self,
        plan_id: uuid.UUID,
        request: RecoveryPlanCompleteRequest,
        actor_id: Optional[uuid.UUID] = None,
    ) -> RecoveryPlan:
        """Mark recovery completed and optionally resolve the associated exception."""
        plan = await self.get_plan(plan_id)
        self._validate_transition(plan.status, RecoveryStatus.COMPLETED.value)

        old_status = plan.status
        plan.status = RecoveryStatus.COMPLETED.value
        plan.completed_at = datetime.now(timezone.utc)
        plan.approved_by_id = actor_id
        start_ref = plan.requested_at or plan.created_at
        if start_ref:
            if start_ref.tzinfo is None:
                start_ref = start_ref.replace(tzinfo=timezone.utc)
            plan.actual_recovery_hours = round(max(0.0, (plan.completed_at - start_ref).total_seconds() / 3600), 2)

        await self.recovery_repo.update(plan)

        await self.recovery_repo.add_audit_log(
            recovery_plan_id=plan.id,
            action=RecoveryAction.COMPLETED.value,
            actor_id=actor_id,
            previous_state={"status": old_status},
            new_state={"status": plan.status, "completed_at": plan.completed_at.isoformat()},
            comment=request.completion_notes or "Recovery operation completed and confirmed.",
        )

        # Option: Auto-resolve underlying exception
        if request.resolve_exception:
            try:
                exception = await self.exception_repo.get_by_id(plan.exception_id)
                if exception and exception.status != ExceptionStatus.CLOSED.value:
                    await self.exception_service.resolve_exception(
                        exception_id=exception.id,
                        request=ExceptionResolveRequest(
                            root_cause=f"Resolved via {plan.plan_type} recovery dispatch.",
                            resolution_notes=request.completion_notes or "Driver handover and delivery completed.",
                        ),
                        actor_id=actor_id,
                    )
            except Exception as err:
                logger.warning("Failed to auto-resolve exception on recovery completion: %s", err)

        await self._emit_recovery_event(
            plan,
            "RECOVERY_PLAN_COMPLETED",
            actor_id=actor_id,
            extra={"completion_notes": request.completion_notes},
        )
        return plan

    async def cancel_plan(
        self,
        plan_id: uuid.UUID,
        reason: Optional[str] = None,
        actor_id: Optional[uuid.UUID] = None,
    ) -> RecoveryPlan:
        """Cancel an in-flight or drafted recovery plan."""
        plan = await self.get_plan(plan_id)
        self._validate_transition(plan.status, RecoveryStatus.CANCELLED.value)

        old_status = plan.status
        plan.status = RecoveryStatus.CANCELLED.value
        plan.cancelled_at = datetime.now(timezone.utc)

        await self.recovery_repo.update(plan)

        await self.recovery_repo.add_audit_log(
            recovery_plan_id=plan.id,
            action=RecoveryAction.CANCELLED.value,
            actor_id=actor_id,
            previous_state={"status": old_status},
            new_state={"status": plan.status},
            comment=reason or "Recovery plan cancelled by operator.",
        )
        return plan

    async def fail_plan(
        self,
        plan_id: uuid.UUID,
        reason: str,
        actual_cost_usd: Optional[float] = None,
        actor_id: Optional[uuid.UUID] = None,
    ) -> RecoveryPlan:
        """Record a failed recovery attempt, preserving history and returning exception to UNDER_ANALYSIS."""
        if not reason or not reason.strip():
            raise ValidationException("A failure reason is required.")
        plan = await self.get_plan(plan_id)
        old_status = plan.status
        plan.status = RecoveryStatus.FAILED.value
        plan.failure_reason = reason.strip()
        if actual_cost_usd is not None:
            plan.actual_cost_usd = float(actual_cost_usd)
        plan.completed_at = datetime.now(timezone.utc)

        await self.recovery_repo.update(plan)
        await self.recovery_repo.add_audit_log(
            recovery_plan_id=plan.id,
            action="FAILED",
            actor_id=actor_id,
            previous_state={"status": old_status},
            new_state={
                "status": plan.status,
                "failure_reason": plan.failure_reason,
                "actual_cost_usd": plan.actual_cost_usd,
            },
            comment=f"Recovery attempt failed: {reason.strip()}",
        )

        # Return parent exception to UNDER_ANALYSIS so an alternate plan can be created on the same exception
        try:
            from app.modules.exceptions.models import ExceptionAction, ExceptionStatus
            exc = await self.exception_repo.get_by_id(plan.exception_id)
            if exc and exc.status not in {ExceptionStatus.RESOLVED.value, ExceptionStatus.CLOSED.value}:
                prev_exc_status = exc.status
                exc.status = ExceptionStatus.UNDER_ANALYSIS.value
                await self.exception_repo.update(exc)
                await self.exception_repo.add_audit_log(
                    exception_id=exc.id,
                    action=ExceptionAction.STATUS_CHANGED.value,
                    actor_id=actor_id,
                    previous_state={"status": prev_exc_status},
                    new_state={"status": exc.status, "failed_plan_id": str(plan.id)},
                    comment=f"Recovery plan {plan.id} failed ({reason.strip()}); exception returned to UNDER_ANALYSIS.",
                )
        except Exception as exc_err:
            logger.warning("Failed to return exception to UNDER_ANALYSIS after plan failure: %s", exc_err)

        await self._emit_recovery_event(
            plan,
            "RECOVERY_PLAN_FAILED",
            actor_id=actor_id,
            extra={"failure_reason": plan.failure_reason, "summary": f"Recovery plan failed: {plan.failure_reason}"},
        )
        return plan

    async def get_plan(self, plan_id: uuid.UUID) -> RecoveryPlan:
        """Fetch recovery plan by ID or raise 404."""
        plan = await self.recovery_repo.get_by_id(plan_id)
        if not plan:
            raise EntityNotFoundException("RecoveryPlan", plan_id)
        return plan

    async def list_by_exception(self, exception_id: uuid.UUID) -> List[RecoveryPlan]:
        """Fetch all recovery plans associated with an exception."""
        return await self.recovery_repo.list_by_exception_id(exception_id)

    async def list_plans(
        self,
        page: int = 1,
        page_size: int = 20,
        status: Optional[str] = None,
        carrier_code: Optional[str] = None,
        plan_type: Optional[str] = None,
        exception_id: Optional[uuid.UUID] = None,
        carrier_tokens: Optional[set] = None,
    ) -> PaginatedRecoveryResponse:
        """List recovery plans with filtering and pagination."""
        items, total = await self.recovery_repo.list_plans(
            page=page,
            page_size=page_size,
            status=status,
            carrier_code=carrier_code,
            plan_type=plan_type,
            exception_id=exception_id,
            carrier_tokens=carrier_tokens,
        )
        total_pages = math.ceil(total / page_size) if total > 0 else 0
        return PaginatedRecoveryResponse(
            items=[RecoveryPlanResponse.model_validate(p) for p in items],
            total=total,
            page=page,
            page_size=page_size,
            total_pages=total_pages,
        )

    # -------------------------------------------------------------------------
    # Helper Validation
    # -------------------------------------------------------------------------

    @staticmethod
    def _currency_symbol(currency: Optional[str]) -> str:
        code = (currency or "INR").strip().upper()
        return {"INR": "₹", "USD": "$", "EUR": "€", "GBP": "£", "AED": "AED ", "SGD": "S$", "JPY": "¥"}.get(code, f"{code} ")

    @staticmethod
    def _resolve_shipment_currency(shipment: Optional[Any]) -> str:
        """Resolve operational currency from shipment origin/destination cities/countries."""
        if not shipment:
            return "INR"
        from app.core.regional_context import RegionalContextResolver
        ctx = RegionalContextResolver.resolve(
            origin_city=getattr(shipment, "origin_city", None),
            origin_country=getattr(shipment, "origin_country", None),
            destination_city=getattr(shipment, "destination_city", None),
            destination_country=getattr(shipment, "destination_country", None),
            current_city=getattr(shipment, "current_location_city", None),
        )
        return ctx.operational_currency or "INR"

    def _validate_transition(self, current_status: str, target_status: str) -> None:
        """Enforce recovery state machine transitions."""
        if current_status == target_status:
            return

        allowed = RECOVERY_ALLOWED_TRANSITIONS.get(current_status, set())
        if target_status not in allowed:
            raise ValidationException(
                f"Illegal recovery lifecycle transition from '{current_status}' to '{target_status}'. "
                f"Allowed transitions: {sorted(list(allowed)) or 'None (Terminal state)'}"
            )
