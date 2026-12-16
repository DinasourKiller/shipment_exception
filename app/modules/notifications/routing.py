"""Centralized Recipient Resolution Engine, Default Routing Table, and Audience Content Builder.

Resolves scoped recipients across:
- System Administrator (Super Admin)
- Control Tower Analyst (assigned analyst first, or active analysts when unassigned)
- Carrier (strictly scoped by carrier_code / carrier_email / FleetResource identity)
- Customer Service / Customer Support
- Customer (strictly scoped by shipment customer_email & account active status)

Enforces ActionEmailRule overrides and audience-specific content redaction.
"""

from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Set, Tuple
import uuid

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.domain_events import DomainEvent
from app.core.object_auth import get_carrier_identity_tokens
from app.modules.authentication.models import User
from app.modules.notifications.models import ActionEmailRule, NotificationPriority
from app.modules.roles.models import Role


@dataclass(frozen=True)
class RoutePolicy:
    """Default routing specification for a domain event."""

    audiences: Tuple[str, ...]  # ADMIN, ANALYST, CARRIER, CUSTOMER_SERVICE, CUSTOMER, DRIVER
    channels: Tuple[str, ...]  # EMAIL, IN_APP
    priority: NotificationPriority = NotificationPriority.MEDIUM
    category: str = "OPERATIONAL"
    action_required: bool = False
    cooldown_eligible: bool = False


# Configurable default routing table aligned with Phase 5 requirements.
# ActionEmailRule rows in PostgreSQL override active status, recipient_roles, and custom_emails.
DEFAULT_ROUTING_TABLE: Dict[str, RoutePolicy] = {
    # --- Shipment Lifecycle Events ---
    "SHIPMENT_CREATED": RoutePolicy(("ANALYST",), ("IN_APP",), NotificationPriority.LOW, "OPERATIONAL"),
    "SHIPMENT_BOOKED": RoutePolicy(("ANALYST", "CARRIER"), ("IN_APP",), NotificationPriority.LOW, "OPERATIONAL"),
    "SHIPMENT_ASSIGNED": RoutePolicy(("CARRIER", "DRIVER"), ("EMAIL", "IN_APP"), NotificationPriority.MEDIUM, "OPERATIONAL", True),
    "SHIPMENT_ASSIGNMENT_ACCEPTED": RoutePolicy(("ANALYST",), ("IN_APP",), NotificationPriority.LOW, "OPERATIONAL"),
    "SHIPMENT_ASSIGNMENT_REJECTED": RoutePolicy(("ANALYST",), ("EMAIL", "IN_APP"), NotificationPriority.HIGH, "OPERATIONAL", True),
    "SHIPMENT_SCHEDULED": RoutePolicy(("CARRIER", "CUSTOMER"), ("IN_APP",), NotificationPriority.LOW, "OPERATIONAL"),
    "SHIPMENT_PICKED_UP": RoutePolicy(("CUSTOMER",), ("IN_APP",), NotificationPriority.LOW, "OPERATIONAL"),
    "SHIPMENT_IN_TRANSIT": RoutePolicy(("CUSTOMER",), ("IN_APP",), NotificationPriority.LOW, "OPERATIONAL", cooldown_eligible=True),
    "SHIPMENT_DELAY_PREDICTED": RoutePolicy(("ANALYST", "CARRIER"), ("IN_APP",), NotificationPriority.HIGH, "OPERATIONAL", cooldown_eligible=True),
    "CONFIRMED_ETA_UPDATED": RoutePolicy(("CUSTOMER", "CUSTOMER_SERVICE"), ("EMAIL", "IN_APP"), NotificationPriority.MEDIUM, "OPERATIONAL", cooldown_eligible=True),
    "SHIPMENT_ARRIVED": RoutePolicy(("ANALYST", "CUSTOMER"), ("IN_APP",), NotificationPriority.LOW, "OPERATIONAL"),
    "SHIPMENT_OUT_FOR_DELIVERY": RoutePolicy(("CUSTOMER",), ("IN_APP",), NotificationPriority.LOW, "OPERATIONAL"),
    "SHIPMENT_DELIVERED": RoutePolicy(("CUSTOMER",), ("EMAIL", "IN_APP"), NotificationPriority.MEDIUM, "OPERATIONAL"),
    "SHIPMENT_DELIVERY_FAILED": RoutePolicy(("ANALYST", "CARRIER", "CUSTOMER_SERVICE"), ("EMAIL", "IN_APP"), NotificationPriority.HIGH, "EXCEPTION", True),
    "SHIPMENT_CANCELLED": RoutePolicy(("ANALYST", "CARRIER", "CUSTOMER"), ("EMAIL", "IN_APP"), NotificationPriority.HIGH, "OPERATIONAL"),
    "SHIPMENT_RETURNED": RoutePolicy(("ANALYST", "CUSTOMER_SERVICE", "CUSTOMER"), ("EMAIL", "IN_APP"), NotificationPriority.HIGH, "OPERATIONAL"),
    "SHIPMENT_CLOSED": RoutePolicy(("ANALYST",), ("IN_APP",), NotificationPriority.LOW, "OPERATIONAL"),
    # --- Exception Lifecycle Events ---
    "EXCEPTION_PREDICTED": RoutePolicy(("ANALYST",), ("IN_APP",), NotificationPriority.MEDIUM, "EXCEPTION", cooldown_eligible=True),
    "EXCEPTION_DETECTED": RoutePolicy(("ANALYST",), ("IN_APP",), NotificationPriority.MEDIUM, "EXCEPTION", cooldown_eligible=True),
    "EXCEPTION_CREATED": RoutePolicy(("ANALYST", "CARRIER"), ("EMAIL", "IN_APP"), NotificationPriority.HIGH, "EXCEPTION", True),
    "EXCEPTION_HIGH": RoutePolicy(("ANALYST", "CARRIER"), ("EMAIL", "IN_APP"), NotificationPriority.HIGH, "EXCEPTION", True),
    "EXCEPTION_CRITICAL": RoutePolicy(("ADMIN", "ANALYST", "CARRIER"), ("EMAIL", "IN_APP"), NotificationPriority.URGENT, "EXCEPTION", True),
    "EXCEPTION_ASSIGNED": RoutePolicy(("ANALYST",), ("IN_APP",), NotificationPriority.MEDIUM, "EXCEPTION", True),
    "EXCEPTION_SEVERITY_CHANGED": RoutePolicy(("ADMIN", "ANALYST", "CARRIER"), ("EMAIL", "IN_APP"), NotificationPriority.HIGH, "EXCEPTION", True),
    "EXCEPTION_ESCALATED": RoutePolicy(("ADMIN", "ANALYST", "CARRIER"), ("EMAIL", "IN_APP"), NotificationPriority.URGENT, "EXCEPTION", True),
    "EXCEPTION_REOPENED": RoutePolicy(("ANALYST", "CARRIER"), ("EMAIL", "IN_APP"), NotificationPriority.HIGH, "EXCEPTION", True),
    "EXCEPTION_RESOLVED": RoutePolicy(("ANALYST", "CARRIER", "CUSTOMER_SERVICE", "CUSTOMER"), ("EMAIL", "IN_APP"), NotificationPriority.MEDIUM, "EXCEPTION"),
    "SLA_BREACHED": RoutePolicy(("ADMIN", "ANALYST", "CARRIER"), ("EMAIL", "IN_APP"), NotificationPriority.URGENT, "SLA", True),
    "SLA_RESPONSE_WARNING": RoutePolicy(("ANALYST", "CARRIER"), ("EMAIL", "IN_APP"), NotificationPriority.HIGH, "SLA", True),
    "SLA_RESPONSE_BREACHED": RoutePolicy(("ADMIN", "ANALYST", "CARRIER"), ("EMAIL", "IN_APP"), NotificationPriority.URGENT, "SLA", True),
    "SLA_RESOLUTION_WARNING": RoutePolicy(("ANALYST", "CARRIER"), ("EMAIL", "IN_APP"), NotificationPriority.HIGH, "SLA", True),
    "SLA_RESOLUTION_BREACHED": RoutePolicy(("ADMIN", "ANALYST", "CARRIER"), ("EMAIL", "IN_APP"), NotificationPriority.URGENT, "SLA", True),
    "SLA_ESCALATED": RoutePolicy(("ADMIN", "ANALYST", "CARRIER", "CUSTOMER_SERVICE"), ("EMAIL", "IN_APP"), NotificationPriority.URGENT, "SLA", True),
    "SLA_COMPLETED": RoutePolicy(("ANALYST", "CARRIER"), ("IN_APP",), NotificationPriority.LOW, "SLA"),
    # --- AI & Recovery Events ---
    "AI_ANALYSIS_COMPLETED": RoutePolicy(("ANALYST",), ("IN_APP",), NotificationPriority.MEDIUM, "AI_INTELLIGENCE"),
    "AI_ANALYSIS_FAILED": RoutePolicy(("ANALYST",), ("IN_APP",), NotificationPriority.HIGH, "AI_INTELLIGENCE", True),
    "RECOVERY_PLAN_PROPOSED": RoutePolicy(("CARRIER", "DRIVER"), ("EMAIL", "IN_APP"), NotificationPriority.HIGH, "RECOVERY", True),
    "RECOVERY_APPROVAL_REQUIRED": RoutePolicy(("CARRIER",), ("EMAIL", "IN_APP"), NotificationPriority.HIGH, "RECOVERY", True),
    "RECOVERY_DECISION_SUBMITTED": RoutePolicy(("ANALYST",), ("IN_APP",), NotificationPriority.MEDIUM, "RECOVERY"),
    "RECOVERY_PLAN_APPROVED": RoutePolicy(("ANALYST", "CARRIER"), ("IN_APP",), NotificationPriority.MEDIUM, "RECOVERY"),
    "RECOVERY_PLAN_REJECTED": RoutePolicy(("ANALYST",), ("EMAIL", "IN_APP"), NotificationPriority.HIGH, "RECOVERY", True),
    "ALTERNATIVE_RECOVERY_PROPOSED": RoutePolicy(("ANALYST",), ("EMAIL", "IN_APP"), NotificationPriority.HIGH, "RECOVERY", True),
    "RECOVERY_PLAN_STARTED": RoutePolicy(("ANALYST",), ("IN_APP",), NotificationPriority.LOW, "RECOVERY"),
    "RECOVERY_PLAN_FAILED": RoutePolicy(("ANALYST", "CARRIER"), ("EMAIL", "IN_APP"), NotificationPriority.HIGH, "RECOVERY", True),
    "RECOVERY_PLAN_COMPLETED": RoutePolicy(("ANALYST", "CARRIER"), ("IN_APP",), NotificationPriority.MEDIUM, "RECOVERY"),
}


@dataclass
class ResolvedRecipient:
    """Authorized, active recipient target for notification delivery."""

    recipient_key: str
    user_id: Optional[uuid.UUID] = None
    email: Optional[str] = None
    audience_type: str = "DIRECT"  # ADMIN, ANALYST, CARRIER, CUSTOMER_SERVICE, CUSTOMER, DRIVER
    allowed_channels: Tuple[str, ...] = ("IN_APP",)


class RecipientResolutionEngine:
    """Resolves authorized recipients using roles, carrier identity, customer ownership, and assignments."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def _find_active_user_by_id(self, user_id_val: Any) -> Optional[User]:
        if not user_id_val:
            return None
        try:
            uid = user_id_val if isinstance(user_id_val, uuid.UUID) else uuid.UUID(str(user_id_val))
        except Exception:
            return None
        stmt = select(User).where(User.id == uid, User.is_active.is_(True))
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def _find_active_user_by_email(self, email: Optional[str]) -> Optional[User]:
        clean = (email or "").strip().lower()
        if not clean:
            return None
        stmt = select(User).where(
            func.lower(func.trim(User.email)) == clean,
            User.is_active.is_(True),
        )
        return (await self.session.execute(stmt)).scalar_one_or_none()

    async def _find_active_users_by_role_names(self, role_names: List[str]) -> List[User]:
        if not role_names:
            return []
        stmt = (
            select(User)
            .join(User.roles)
            .where(
                Role.name.in_(role_names),
                User.is_active.is_(True),
            )
            .distinct()
        )
        return list((await self.session.execute(stmt)).scalars().all())

    async def _resolve_carrier_recipients(
        self, carrier_code: Optional[str], carrier_email: Optional[str], channels: Tuple[str, ...]
    ) -> List[ResolvedRecipient]:
        results: List[ResolvedRecipient] = []
        seen_ids: Set[uuid.UUID] = set()

        if carrier_email:
            u = await self._find_active_user_by_email(carrier_email)
            if u is not None:
                seen_ids.add(u.id)
                results.append(
                    ResolvedRecipient(
                        recipient_key=f"user:{u.id}",
                        user_id=u.id,
                        email=u.email,
                        audience_type="CARRIER",
                        allowed_channels=channels,
                    )
                )
            else:
                results.append(
                    ResolvedRecipient(
                        recipient_key=f"email:{carrier_email.strip().lower()}",
                        user_id=None,
                        email=carrier_email.strip(),
                        audience_type="CARRIER",
                        allowed_channels=tuple(c for c in channels if c == "EMAIL"),
                    )
                )

        # Also match active Carrier users whose FleetResource identity tokens match carrier_code
        code_norm = (carrier_code or "").strip().lower()
        if code_norm:
            carrier_users = await self._find_active_users_by_role_names(["Carrier"])
            for cu in carrier_users:
                if cu.id in seen_ids:
                    continue
                tokens = await get_carrier_identity_tokens(self.session, cu)
                if code_norm in tokens:
                    seen_ids.add(cu.id)
                    results.append(
                        ResolvedRecipient(
                            recipient_key=f"user:{cu.id}",
                            user_id=cu.id,
                            email=cu.email,
                            audience_type="CARRIER",
                            allowed_channels=channels,
                        )
                    )
        return results

    async def get_effective_policy(self, event: DomainEvent) -> Tuple[RoutePolicy, bool]:
        """Resolve default policy + ActionEmailRule overrides."""
        p = event.payload or {}
        lookup_type = event.event_type
        if event.event_type == "EXCEPTION_CREATED":
            sev = str(p.get("severity") or "").upper()
            if sev == "CRITICAL":
                lookup_type = "EXCEPTION_CRITICAL"
            elif sev == "HIGH":
                lookup_type = "EXCEPTION_HIGH"

        policy = DEFAULT_ROUTING_TABLE.get(
            lookup_type,
            RoutePolicy(("ANALYST",), ("IN_APP",), NotificationPriority.MEDIUM, "OPERATIONAL"),
        )

        # Check ActionEmailRule in DB for dynamic configuration
        rule = (
            await self.session.execute(
                select(ActionEmailRule).where(ActionEmailRule.action_event == lookup_type)
            )
        ).scalar_one_or_none()
        if rule is not None:
            if not rule.is_active:
                # Rule explicitly disabled email channel; preserve IN_APP if configured
                non_email = tuple(c for c in policy.channels if c != "EMAIL")
                return (
                    RoutePolicy(
                        audiences=policy.audiences,
                        channels=non_email,
                        priority=policy.priority,
                        category=policy.category,
                        action_required=policy.action_required,
                        cooldown_eligible=policy.cooldown_eligible,
                    ),
                    False,
                )
        return policy, True

    async def resolve(self, event: DomainEvent) -> Tuple[List[ResolvedRecipient], RoutePolicy, bool]:
        """Resolve scoped, active recipients for a DomainEvent."""
        policy, email_rule_active = await self.get_effective_policy(event)
        p = event.payload or {}
        targets: List[ResolvedRecipient] = []
        seen_keys: Set[str] = set()

        def add_target(rec: ResolvedRecipient) -> None:
            if not rec.allowed_channels:
                return
            if rec.recipient_key not in seen_keys:
                seen_keys.add(rec.recipient_key)
                targets.append(rec)

        audiences = set(policy.audiences)

        if "ADMIN" in audiences:
            admins = await self._find_active_users_by_role_names(["System Administrator", "Super Admin"])
            for u in admins:
                add_target(
                    ResolvedRecipient(
                        recipient_key=f"user:{u.id}",
                        user_id=u.id,
                        email=u.email,
                        audience_type="ADMIN",
                        allowed_channels=policy.channels,
                    )
                )

        if "ANALYST" in audiences:
            assigned_analyst = await self._find_active_user_by_id(p.get("assigned_to_user_id"))
            if assigned_analyst is not None:
                add_target(
                    ResolvedRecipient(
                        recipient_key=f"user:{assigned_analyst.id}",
                        user_id=assigned_analyst.id,
                        email=assigned_analyst.email,
                        audience_type="ANALYST",
                        allowed_channels=policy.channels,
                    )
                )
            else:
                analysts = await self._find_active_users_by_role_names(["Control Tower Analyst"])
                for u in analysts:
                    add_target(
                        ResolvedRecipient(
                            recipient_key=f"user:{u.id}",
                            user_id=u.id,
                            email=u.email,
                            audience_type="ANALYST",
                            allowed_channels=policy.channels,
                        )
                    )

        if "CARRIER" in audiences:
            carrier_targets = await self._resolve_carrier_recipients(
                p.get("carrier_code"),
                p.get("carrier_email"),
                policy.channels,
            )
            for ct in carrier_targets:
                add_target(ct)

        if "DRIVER" in audiences and p.get("driver_email"):
            d_email = str(p["driver_email"]).strip()
            du = await self._find_active_user_by_email(d_email)
            add_target(
                ResolvedRecipient(
                    recipient_key=f"user:{du.id}" if du else f"email:{d_email.lower()}",
                    user_id=du.id if du else None,
                    email=du.email if du else d_email,
                    audience_type="DRIVER",
                    allowed_channels=policy.channels if du else tuple(c for c in policy.channels if c == "EMAIL"),
                )
            )

        if "CUSTOMER_SERVICE" in audiences:
            cs_users = await self._find_active_users_by_role_names(["Customer Service", "Customer Support"])
            for u in cs_users:
                add_target(
                    ResolvedRecipient(
                        recipient_key=f"user:{u.id}",
                        user_id=u.id,
                        email=u.email,
                        audience_type="CUSTOMER_SERVICE",
                        allowed_channels=policy.channels,
                    )
                )

        if "CUSTOMER" in audiences and p.get("customer_email"):
            c_email = str(p["customer_email"]).strip()
            cu = await self._find_active_user_by_email(c_email)
            add_target(
                ResolvedRecipient(
                    recipient_key=f"user:{cu.id}" if cu else f"email:{c_email.lower()}",
                    user_id=cu.id if cu else None,
                    email=cu.email if cu else c_email,
                    audience_type="CUSTOMER",
                    allowed_channels=policy.channels if cu else tuple(c for c in policy.channels if c == "EMAIL"),
                )
            )

        return targets, policy, email_rule_active


def build_audience_content(
    event: DomainEvent,
    target: ResolvedRecipient,
    policy: RoutePolicy,
) -> Tuple[str, str, Optional[str]]:
    """Build (title, message, action_url) tailored to audience, strictly redacting internal data for Customers."""
    p = event.payload or {}
    ref = p.get("tracking_number") or p.get("reference_number") or str(event.aggregate_id)[:8]
    ev = event.event_type

    # --- Strict Customer Redaction & Confirmation Distinction ---
    if target.audience_type == "CUSTOMER":
        shp_id = p.get("shipment_id", event.aggregate_id)
        action_url = f"/shipments/{shp_id}"
        if ev == "SHIPMENT_PICKED_UP":
            return f"Shipment Picked Up: {ref}", f"Your shipment {ref} has been picked up and is underway.", action_url
        if ev == "SHIPMENT_IN_TRANSIT":
            return f"Shipment In Transit: {ref}", f"Your shipment {ref} is currently in transit.", action_url
        if ev == "SHIPMENT_SCHEDULED":
            return f"Shipment Scheduled: {ref}", f"Your shipment {ref} has been scheduled.", action_url
        if ev == "SHIPMENT_ARRIVED":
            return f"Shipment Arrived: {ref}", f"Your shipment {ref} has arrived at its destination facility.", action_url
        if ev == "SHIPMENT_OUT_FOR_DELIVERY":
            return f"Out for Delivery: {ref}", f"Your shipment {ref} is out for delivery.", action_url
        if ev == "SHIPMENT_DELIVERED":
            return f"Shipment Delivered: {ref}", f"Your shipment {ref} has been delivered.", action_url
        if ev == "SHIPMENT_CANCELLED":
            return f"Shipment Cancelled: {ref}", f"Your shipment {ref} has been cancelled.", action_url
        if ev == "SHIPMENT_RETURNED":
            return f"Shipment Returned: {ref}", f"Your shipment {ref} is being returned.", action_url
        if ev == "CONFIRMED_ETA_UPDATED":
            eta_val = p.get("revised_eta") or p.get("estimated_delivery") or "updated schedule"
            return (
                f"Confirmed Delivery Schedule Update: {ref}",
                f"Confirmed ETA for shipment {ref} has been updated to {eta_val}.",
                action_url,
            )
        if ev == "EXCEPTION_RESOLVED":
            return (
                f"Shipment Issue Resolved: {ref}",
                f"The operational issue affecting your shipment {ref} has been resolved.",
                action_url,
            )
        # Generic safe fallback for customer (never includes AI reasoning, costs, penalties, or internal notes)
        return (
            f"Shipment Status Update: {ref}",
            f"There is a confirmed status update for your shipment {ref}.",
            action_url,
        )

    # --- Operational Audiences (ADMIN, ANALYST, CARRIER, DRIVER, CUSTOMER_SERVICE) ---
    if ev.startswith("SHIPMENT_"):
        action_url = f"/shipments/{p.get('shipment_id', event.aggregate_id)}"
    elif ev.startswith("RECOVERY_"):
        action_url = f"/exceptions/{p.get('exception_id', event.aggregate_id)}"
    else:
        action_url = f"/exceptions/{p.get('exception_id', event.aggregate_id)}"

    if ev == "SHIPMENT_ASSIGNED":
        return (
            f"Shipment Assigned: {ref}",
            f"Shipment {ref} ({p.get('origin', 'Origin')} -> {p.get('destination', 'Destination')}) has been assigned.",
            action_url,
        )
    if ev == "SHIPMENT_ASSIGNMENT_REJECTED":
        return (
            f"Carrier Rejected Assignment: {ref}",
            f"Carrier rejected assignment for shipment {ref}. Reason: {p.get('reason', 'Not specified')}.",
            action_url,
        )
    if ev == "SHIPMENT_DELAY_PREDICTED":
        return (
            f"[AI Prediction — Unconfirmed] Delay Predicted on {ref}",
            f"Predictive telemetry flagged potential delay on {ref}: {p.get('reason', 'Transit slowdown detected')}.",
            action_url,
        )
    if ev == "CONFIRMED_ETA_UPDATED":
        return (
            f"Confirmed ETA Updated: {ref}",
            f"Confirmed ETA for {ref} updated to {p.get('revised_eta', 'N/A')} ({p.get('reason', 'Operational update')}).",
            action_url,
        )
    if ev in {"EXCEPTION_PREDICTED", "EXCEPTION_DETECTED"}:
        label = "AI Prediction (Unconfirmed)" if ev == "EXCEPTION_PREDICTED" else "Detected"
        return (
            f"[{label}] {p.get('exception_type', 'Anomaly')} on {ref}",
            p.get("description") or f"Telemetry anomaly flagged on shipment {ref}.",
            action_url,
        )
    if ev in {"EXCEPTION_CREATED", "EXCEPTION_ESCALATED", "EXCEPTION_REOPENED", "EXCEPTION_SEVERITY_CHANGED"}:
        sev = str(p.get("severity") or policy.priority.value).upper()
        return (
            f"[{sev}] {ev.replace('_', ' ').title()}: {ref}",
            p.get("description") or p.get("title") or f"Exception update on shipment {ref}.",
            action_url,
        )
    if ev == "EXCEPTION_RESOLVED":
        return (
            f"Exception Resolved: {ref}",
            f"Exception on shipment {ref} has been resolved ({p.get('resolution_summary', 'Confirmed')}).",
            action_url,
        )
    if ev == "SLA_BREACHED":
        return (
            f"SLA Breach Detected: {ref}",
            f"Resolution SLA breached for shipment {ref} ({p.get('exception_type', 'OPERATIONAL')}).",
            action_url,
        )
    if ev in {
        "SLA_RESPONSE_WARNING",
        "SLA_RESPONSE_BREACHED",
        "SLA_RESOLUTION_WARNING",
        "SLA_RESOLUTION_BREACHED",
        "SLA_ESCALATED",
        "SLA_COMPLETED",
    }:
        shp_num = p.get("shipment_number") or ref
        exc_ref = p.get("exception_reference") or str(event.aggregate_id)[:8].upper()
        sev = p.get("severity") or policy.priority.value
        sla_type = p.get("sla_type") or "RESOLUTION"
        deadline = p.get("sla_deadline") or "N/A"
        remaining = p.get("remaining_duration") or "N/A"
        breach_status = p.get("breach_status") or ("BREACHED" if "BREACHED" in ev or ev == "SLA_ESCALATED" else "AT_RISK")
        req_action = p.get("required_action") or "Review exception and update operational status."
        entity_url = p.get("entity_url") or action_url
        if ev == "SLA_COMPLETED":
            return (
                f"SLA Completed: {shp_num} (Exc {exc_ref})",
                f"Shipment: {shp_num} | Exception: {exc_ref} | Severity: {sev} | SLA Type: {sla_type} | Status: {breach_status}",
                entity_url,
            )
        pct = p.get("threshold_pct")
        pct_lbl = f" ({pct}%)" if pct else ""
        return (
            f"[{sev}] {ev.replace('_', ' ')}{pct_lbl}: {shp_num}",
            (
                f"Shipment: {shp_num} | Exception: {exc_ref} | Severity: {sev} | SLA Type: {sla_type} | "
                f"Deadline: {deadline} | Remaining: {remaining} | Status: {breach_status} | Action: {req_action}"
            ),
            entity_url,
        )
    if ev == "AI_ANALYSIS_COMPLETED":
        return (
            f"[AI Prediction — Unconfirmed] Analysis Ready for {ref}",
            f"AI root-cause analysis completed for {ref} (confidence: {p.get('confidence', 'N/A')}). Review before confirming recovery.",
            action_url,
        )
    if ev == "AI_ANALYSIS_FAILED":
        return (
            f"AI Analysis Failed for {ref}",
            f"Automated AI analysis failed for {ref}: {p.get('error', 'Manual analyst review required')}.",
            action_url,
        )
    if ev in {"RECOVERY_PLAN_PROPOSED", "RECOVERY_APPROVAL_REQUIRED"}:
        return (
            f"Recovery Action Required ({p.get('strategy', 'RECOVERY')}): {ref}",
            p.get("summary") or f"Recovery plan proposed for {ref} requiring carrier review/approval.",
            action_url,
        )
    if ev in {
        "RECOVERY_DECISION_SUBMITTED",
        "RECOVERY_PLAN_APPROVED",
        "RECOVERY_PLAN_REJECTED",
        "ALTERNATIVE_RECOVERY_PROPOSED",
        "RECOVERY_PLAN_STARTED",
        "RECOVERY_PLAN_FAILED",
        "RECOVERY_PLAN_COMPLETED",
    }:
        return (
            f"{ev.replace('_', ' ').title()}: {ref}",
            p.get("summary") or f"Recovery workflow update ({ev}) for shipment {ref}.",
            action_url,
        )

    return (
        f"{ev.replace('_', ' ').title()}: {ref}",
        p.get("summary") or p.get("description") or f"Operational event {ev} for {ref}.",
        action_url,
    )
