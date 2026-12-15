"""Carrier Recovery & Resource Dispatch API Endpoints.

Provides REST endpoints for drafting recovery plans, carrier quoting and acceptance,
driver/vehicle dispatching, and resolution tracking with granular RBAC permissions.
"""

import uuid
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.schemas import ApiResponse
from app.core.logging import get_correlation_id
from app.core.object_auth import (
    assert_recovery_access,
    assert_shipment_access,
    get_carrier_identity_tokens,
    get_user_roles_set,
    is_global_operator,
)
from app.core.permissions import require_permissions, require_roles
from app.database.connection import get_db_session
from app.modules.authentication.models import User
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
from app.modules.recovery.service import RecoveryService

router = APIRouter()


def get_recovery_service(session: AsyncSession = Depends(get_db_session)) -> RecoveryService:
    """Dependency producing initialized RecoveryService."""
    return RecoveryService(session=session)


@router.post(
    "",
    response_model=ApiResponse[RecoveryPlanResponse],
    status_code=status.HTTP_201_CREATED,
    summary="Draft a recovery plan",
    description="Creates a new operational recovery plan linked to an exception.",
)
async def create_recovery_plan(
    payload: RecoveryPlanCreateRequest,
    service: RecoveryService = Depends(get_recovery_service),
    current_user: User = Depends(require_permissions("recovery:request")),
) -> ApiResponse[RecoveryPlanResponse]:
    plan = await service.create_plan(request=payload, actor_id=current_user.id)
    return ApiResponse(
        success=True,
        data=RecoveryPlanResponse.model_validate(plan),
        message="Recovery plan drafted successfully.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/smart-propose",
    response_model=ApiResponse[RecoveryPlanResponse],
    status_code=status.HTTP_201_CREATED,
    summary="Severity-aware recovery proposal & dispatch",
    description="Auto-dispatches LOW severity to assigned Driver (with Carrier tracking) or sends MEDIUM/HIGH/CRITICAL to Carrier for confirmation.",
)
async def smart_propose_recovery(
    payload: RecoverySmartDispatchRequest,
    service: RecoveryService = Depends(get_recovery_service),
    current_user: User = Depends(require_permissions("recovery:request")),
) -> ApiResponse[RecoveryPlanResponse]:
    plan = await service.smart_propose_and_route(request=payload, actor_id=current_user.id)
    msg = (
        f"LOW severity: Auto-dispatched to Driver {plan.driver_name} & logged for Carrier tracking."
        if plan.status == "DISPATCHED"
        else f"Recovery proposal transmitted to {plan.carrier_name} via App & Email."
    )
    return ApiResponse(
        success=True,
        data=RecoveryPlanResponse.model_validate(plan),
        message=msg,
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/{plan_id}/revise-alternative",
    response_model=ApiResponse[RecoveryPlanResponse],
    status_code=status.HTTP_200_OK,
    summary="Revise and send alternative proposal to carrier",
    description="Updates a rejected or alternative-requested plan with a new strategy, cost, and instructions, and sends to Carrier via App & Email.",
)
async def revise_alternative_proposal(
    plan_id: uuid.UUID,
    payload: RecoveryReviseRequest,
    service: RecoveryService = Depends(get_recovery_service),
    current_user: User = Depends(require_permissions("recovery:request")),
) -> ApiResponse[RecoveryPlanResponse]:
    plan = await service.revise_and_send_alternative(plan_id=plan_id, request=payload, actor_id=current_user.id)
    return ApiResponse(
        success=True,
        data=RecoveryPlanResponse.model_validate(plan),
        message=f"Alternative proposal ({plan.plan_type}) sent to {plan.carrier_name}.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/{plan_id}/request-carrier",
    response_model=ApiResponse[RecoveryPlanResponse],
    status_code=status.HTTP_200_OK,
    summary="Request carrier recovery proposal",
    description="Transmits recovery proposal to the assigned carrier.",
)
async def request_carrier_proposal(
    plan_id: uuid.UUID,
    service: RecoveryService = Depends(get_recovery_service),
    current_user: User = Depends(require_permissions("recovery:request")),
) -> ApiResponse[RecoveryPlanResponse]:
    plan = await service.request_carrier(plan_id=plan_id, actor_id=current_user.id)
    return ApiResponse(
        success=True,
        data=RecoveryPlanResponse.model_validate(plan),
        message=f"Recovery request transmitted to carrier {plan.carrier_name}.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/{plan_id}/carrier-respond",
    response_model=ApiResponse[RecoveryPlanResponse],
    status_code=status.HTTP_200_OK,
    summary="Carrier response to recovery request",
    description="Allows carrier to accept or reject the recovery proposal with revised terms.",
)
async def carrier_response(
    plan_id: uuid.UUID,
    payload: RecoveryPlanCarrierResponseRequest,
    session: AsyncSession = Depends(get_db_session),
    service: RecoveryService = Depends(get_recovery_service),
    current_user: User = Depends(require_permissions("carriers:respond")),
) -> ApiResponse[RecoveryPlanResponse]:
    existing_plan = await service.get_plan(plan_id)
    await assert_recovery_access(session, current_user, existing_plan)
    plan = await service.carrier_respond(plan_id=plan_id, request=payload, actor_id=current_user.id)
    status_label = "accepted" if payload.accepted else "rejected"
    return ApiResponse(
        success=True,
        data=RecoveryPlanResponse.model_validate(plan),
        message=f"Carrier recovery request {status_label}.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/{plan_id}/counter-proposal",
    response_model=ApiResponse[RecoveryPlanResponse],
    status_code=status.HTTP_200_OK,
    summary="Carrier submits custom recovery solution",
    description="Allows carrier to propose their own recovery solution and send it to Driver or Warehouse Manager.",
)
async def carrier_counter_proposal(
    plan_id: uuid.UUID,
    payload: CarrierCounterProposalRequest,
    session: AsyncSession = Depends(get_db_session),
    service: RecoveryService = Depends(get_recovery_service),
    current_user: User = Depends(require_permissions("carriers:respond")),
) -> ApiResponse[RecoveryPlanResponse]:
    existing_plan = await service.get_plan(plan_id)
    await assert_recovery_access(session, current_user, existing_plan)
    plan = await service.submit_counter_proposal(plan_id=plan_id, request=payload, actor_id=current_user.id)
    return ApiResponse(
        success=True,
        data=RecoveryPlanResponse.model_validate(plan),
        message=f"Carrier solution submitted and routed to {payload.target_recipient}.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/{plan_id}/request-alternative",
    response_model=ApiResponse[RecoveryPlanResponse],
    status_code=status.HTTP_200_OK,
    summary="Carrier requests alternative recovery proposal",
    description="Flags the recovery plan for an alternative proposal from Control Tower.",
)
async def carrier_request_alternative(
    plan_id: uuid.UUID,
    payload: CarrierAlternativeRequest,
    session: AsyncSession = Depends(get_db_session),
    service: RecoveryService = Depends(get_recovery_service),
    current_user: User = Depends(require_permissions("carriers:respond")),
) -> ApiResponse[RecoveryPlanResponse]:
    existing_plan = await service.get_plan(plan_id)
    await assert_recovery_access(session, current_user, existing_plan)
    plan = await service.request_alternative_proposal(plan_id=plan_id, request=payload, actor_id=current_user.id)
    return ApiResponse(
        success=True,
        data=RecoveryPlanResponse.model_validate(plan),
        message="Alternative proposal requested from Control Tower.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/{plan_id}/dispatch",
    response_model=ApiResponse[RecoveryPlanResponse],
    status_code=status.HTTP_200_OK,
    summary="Dispatch resources for recovery",
    description="Allocates driver/vehicle and transitions underlying exception to RESOLVING.",
)
async def dispatch_recovery_resources(
    plan_id: uuid.UUID,
    payload: RecoveryPlanDispatchRequest,
    service: RecoveryService = Depends(get_recovery_service),
    current_user: User = Depends(require_permissions("recovery:dispatch")),
) -> ApiResponse[RecoveryPlanResponse]:
    plan = await service.dispatch_resources(plan_id=plan_id, request=payload, actor_id=current_user.id)
    return ApiResponse(
        success=True,
        data=RecoveryPlanResponse.model_validate(plan),
        message=f"Recovery dispatched: Driver {plan.driver_name} (Vehicle: {plan.vehicle_plate}).",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/{plan_id}/complete",
    response_model=ApiResponse[RecoveryPlanResponse],
    status_code=status.HTTP_200_OK,
    summary="Complete recovery operation",
    description="Confirms completion of recovery and optionally resolves the underlying exception.",
)
async def complete_recovery_plan(
    plan_id: uuid.UUID,
    payload: RecoveryPlanCompleteRequest,
    service: RecoveryService = Depends(get_recovery_service),
    current_user: User = Depends(require_permissions("recovery:approve")),
) -> ApiResponse[RecoveryPlanResponse]:
    plan = await service.complete_recovery(plan_id=plan_id, request=payload, actor_id=current_user.id)
    return ApiResponse(
        success=True,
        data=RecoveryPlanResponse.model_validate(plan),
        message="Recovery operation completed successfully.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/{plan_id}/cancel",
    response_model=ApiResponse[RecoveryPlanResponse],
    status_code=status.HTTP_200_OK,
    summary="Cancel recovery plan",
    description="Aborts or cancels an in-progress recovery plan.",
)
async def cancel_recovery_plan(
    plan_id: uuid.UUID,
    reason: Optional[str] = Query(default=None),
    service: RecoveryService = Depends(get_recovery_service),
    current_user: User = Depends(require_permissions("recovery:approve")),
) -> ApiResponse[RecoveryPlanResponse]:
    plan = await service.cancel_plan(plan_id=plan_id, reason=reason, actor_id=current_user.id)
    return ApiResponse(
        success=True,
        data=RecoveryPlanResponse.model_validate(plan),
        message="Recovery plan cancelled.",
        correlation_id=get_correlation_id(),
    )


@router.get(
    "/exception/{exception_id}",
    response_model=ApiResponse[List[RecoveryPlanResponse]],
    status_code=status.HTTP_200_OK,
    summary="List recovery plans for an exception",
    description="Retrieves all recovery plans and proposals associated with a specific exception.",
)
async def get_plans_by_exception(
    exception_id: uuid.UUID,
    session: AsyncSession = Depends(get_db_session),
    service: RecoveryService = Depends(get_recovery_service),
    current_user: User = Depends(require_permissions("recovery:read")),
) -> ApiResponse[List[RecoveryPlanResponse]]:
    from sqlalchemy import select
    from app.modules.exceptions.models import ShipmentException
    from app.modules.shipments.models import Shipment
    exc = (await session.execute(select(ShipmentException).where(ShipmentException.id == exception_id))).scalar_one_or_none()
    if exc:
        shp = (await session.execute(select(Shipment).where(Shipment.id == exc.shipment_id))).scalar_one_or_none()
        if shp:
            await assert_shipment_access(session, current_user, shp)
    plans = await service.list_by_exception(exception_id)
    roles = await get_user_roles_set(session, current_user.id)
    if not is_global_operator(roles):
        for p in plans:
            await assert_recovery_access(session, current_user, p)
    return ApiResponse(
        success=True,
        data=[RecoveryPlanResponse.model_validate(p) for p in plans],
        message=f"Retrieved {len(plans)} recovery plans.",
        correlation_id=get_correlation_id(),
    )


@router.get(
    "/{plan_id}",
    response_model=ApiResponse[RecoveryPlanResponse],
    status_code=status.HTTP_200_OK,
    summary="Get recovery plan by ID",
    description="Retrieves full recovery plan operational details and lifecycle audit trail.",
)
async def get_recovery_plan(
    plan_id: uuid.UUID,
    session: AsyncSession = Depends(get_db_session),
    service: RecoveryService = Depends(get_recovery_service),
    current_user: User = Depends(require_permissions("recovery:read")),
) -> ApiResponse[RecoveryPlanResponse]:
    plan = await service.get_plan(plan_id)
    await assert_recovery_access(session, current_user, plan)
    return ApiResponse(
        success=True,
        data=RecoveryPlanResponse.model_validate(plan),
        message="Recovery plan retrieved successfully.",
        correlation_id=get_correlation_id(),
    )


@router.get(
    "",
    response_model=ApiResponse[PaginatedRecoveryResponse],
    status_code=status.HTTP_200_OK,
    summary="List recovery plans",
    description="Returns paginated recovery plans with filtering by status, carrier, and plan type.",
)
async def list_recovery_plans(
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20, ge=1, le=100),
    status: Optional[str] = Query(default=None),
    carrier_code: Optional[str] = Query(default=None),
    plan_type: Optional[str] = Query(default=None),
    exception_id: Optional[uuid.UUID] = Query(default=None),
    session: AsyncSession = Depends(get_db_session),
    service: RecoveryService = Depends(get_recovery_service),
    current_user: User = Depends(require_permissions("recovery:read")),
) -> ApiResponse[PaginatedRecoveryResponse]:
    roles = await get_user_roles_set(session, current_user.id)
    carrier_tokens = None
    if not is_global_operator(roles):
        carrier_tokens = await get_carrier_identity_tokens(session, current_user)
    result = await service.list_plans(
        page=page,
        page_size=page_size,
        status=status,
        carrier_code=carrier_code,
        plan_type=plan_type,
        exception_id=exception_id,
        carrier_tokens=carrier_tokens,
    )
    return ApiResponse(
        success=True,
        data=result,
        message=f"Retrieved {len(result.items)} recovery plans.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/{plan_id}/fail",
    response_model=ApiResponse[RecoveryPlanResponse],
    status_code=status.HTTP_200_OK,
    summary="Record failed recovery execution attempt",
)
async def fail_recovery_plan(
    plan_id: uuid.UUID,
    payload: Dict[str, Any],
    session: AsyncSession = Depends(get_db_session),
    service: RecoveryService = Depends(get_recovery_service),
    current_user: User = Depends(require_roles("Carrier", "Control Tower Analyst", "System Administrator")),
) -> ApiResponse[RecoveryPlanResponse]:
    existing_plan = await service.get_plan(plan_id)
    if existing_plan.exception and existing_plan.exception.shipment:
        await assert_shipment_access(session, current_user, existing_plan.exception.shipment)
    plan = await service.fail_plan(
        plan_id=plan_id,
        reason=str(payload.get("reason") or payload.get("failure_reason") or ""),
        actual_cost_usd=payload.get("actual_cost_usd"),
        actor_id=current_user.id,
    )
    return ApiResponse(
        success=True,
        data=RecoveryPlanResponse.model_validate(plan),
        message="Recovery failure recorded; exception returned to UNDER_ANALYSIS for alternate plan.",
        correlation_id=get_correlation_id(),
    )


ACTION_ITEM_TRANSITIONS = {
    "PROPOSED": {"APPROVED", "ASSIGNED", "REJECTED", "CANCELLED"},
    "APPROVED": {"ASSIGNED", "ACCEPTED", "REJECTED", "CANCELLED"},
    "ASSIGNED": {"ACCEPTED", "IN_PROGRESS", "REJECTED", "CANCELLED", "EXPIRED"},
    "ACCEPTED": {"IN_PROGRESS", "COMPLETED", "FAILED", "CANCELLED"},
    "IN_PROGRESS": {"COMPLETED", "FAILED", "CANCELLED", "EXPIRED"},
    "COMPLETED": {"VERIFIED", "FAILED"},
    "VERIFIED": set(),
    "FAILED": set(),
    "REJECTED": set(),
    "CANCELLED": set(),
    "EXPIRED": set(),
}


def _serialize_action_item(item) -> Dict[str, Any]:
    return {
        "id": str(item.id),
        "recovery_plan_id": str(item.recovery_plan_id),
        "exception_id": str(item.exception_id),
        "action_description": item.action_description,
        "status": item.status,
        "proposed_by": item.proposed_by,
        "approved_by": item.approved_by,
        "assigned_by": item.assigned_by,
        "assigned_user_id": str(item.assigned_user_id) if item.assigned_user_id else None,
        "assigned_role": item.assigned_role,
        "assigned_organization": item.assigned_organization,
        "due_date": item.due_date.isoformat() if item.due_date else None,
        "accepted_at": item.accepted_at.isoformat() if item.accepted_at else None,
        "started_at": item.started_at.isoformat() if item.started_at else None,
        "completed_at": item.completed_at.isoformat() if item.completed_at else None,
        "verified_at": item.verified_at.isoformat() if item.verified_at else None,
        "actual_cost": item.actual_cost,
        "currency": item.currency,
        "supporting_evidence": item.supporting_evidence,
        "failure_reason": item.failure_reason,
        "execution_outcome": item.execution_outcome,
        "verification_status": item.verification_status,
        "created_at": item.created_at.isoformat() if item.created_at else None,
    }


@router.get(
    "/{plan_id}/actions",
    response_model=ApiResponse[List[Dict[str, Any]]],
    status_code=status.HTTP_200_OK,
    summary="List recovery action items for a recovery plan",
)
async def list_recovery_action_items(
    plan_id: uuid.UUID,
    session: AsyncSession = Depends(get_db_session),
    service: RecoveryService = Depends(get_recovery_service),
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst", "Carrier", "Warehouse Supervisor", "Customer Service")),
) -> ApiResponse[List[Dict[str, Any]]]:
    from sqlalchemy import select
    from app.modules.recovery.models import RecoveryActionItem

    plan = await service.get_plan(plan_id)
    if plan.exception and plan.exception.shipment:
        await assert_shipment_access(session, current_user, plan.exception.shipment)

    rows = (
        await session.execute(
            select(RecoveryActionItem)
            .where(RecoveryActionItem.recovery_plan_id == plan_id)
            .order_by(RecoveryActionItem.created_at.asc())
        )
    ).scalars().all()
    return ApiResponse(
        success=True,
        data=[_serialize_action_item(r) for r in rows],
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/{plan_id}/actions",
    response_model=ApiResponse[Dict[str, Any]],
    status_code=status.HTTP_201_CREATED,
    summary="Create and assign an operational recovery action under a plan",
)
async def create_recovery_action_item(
    plan_id: uuid.UUID,
    payload: Dict[str, Any],
    session: AsyncSession = Depends(get_db_session),
    service: RecoveryService = Depends(get_recovery_service),
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst")),
) -> ApiResponse[Dict[str, Any]]:
    from datetime import datetime
    from app.core.exceptions import ValidationException
    from app.modules.recovery.models import RecoveryActionItem, RecoveryActionItemStatus

    plan = await service.get_plan(plan_id)
    desc = str(payload.get("action_description") or "").strip()
    if not desc:
        raise ValidationException("action_description is required.")

    actor_name = current_user.full_name or current_user.email
    initial_status = str(payload.get("status") or RecoveryActionItemStatus.ASSIGNED.value).upper()
    if initial_status not in ACTION_ITEM_TRANSITIONS:
        initial_status = RecoveryActionItemStatus.ASSIGNED.value

    due_dt = None
    if payload.get("due_date"):
        due_dt = datetime.fromisoformat(str(payload["due_date"]).replace("Z", "+00:00"))

    item = RecoveryActionItem(
        recovery_plan_id=plan.id,
        exception_id=plan.exception_id,
        action_description=desc,
        status=initial_status,
        proposed_by=payload.get("proposed_by") or actor_name,
        approved_by=actor_name if initial_status in {"APPROVED", "ASSIGNED"} else None,
        assigned_by=actor_name if initial_status == "ASSIGNED" else None,
        assigned_role=str(payload.get("assigned_role") or "Carrier"),
        assigned_organization=payload.get("assigned_organization") or plan.carrier_name,
        due_date=due_dt,
        currency=str(payload.get("currency") or "USD"),
    )
    session.add(item)
    await session.flush()
    await session.refresh(item)
    return ApiResponse(
        success=True,
        data=_serialize_action_item(item),
        message="Recovery action item created.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/actions/{action_id}/transition",
    response_model=ApiResponse[Dict[str, Any]],
    status_code=status.HTTP_200_OK,
    summary="Transition a recovery action item through its operational lifecycle",
)
async def transition_recovery_action_item(
    action_id: uuid.UUID,
    payload: Dict[str, Any],
    session: AsyncSession = Depends(get_db_session),
    service: RecoveryService = Depends(get_recovery_service),
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst", "Carrier", "Warehouse Supervisor", "Customer Service")),
) -> ApiResponse[Dict[str, Any]]:
    from datetime import datetime, timezone
    from sqlalchemy import select
    from app.core.exceptions import EntityNotFoundException, ForbiddenException, ValidationException
    from app.modules.recovery.models import RecoveryActionItem

    item = (await session.execute(select(RecoveryActionItem).where(RecoveryActionItem.id == action_id))).scalar_one_or_none()
    if not item:
        raise EntityNotFoundException("RecoveryActionItem", action_id)

    plan = await service.get_plan(item.recovery_plan_id)
    if plan.exception and plan.exception.shipment:
        await assert_shipment_access(session, current_user, plan.exception.shipment)

    target = str(payload.get("status") or "").strip().upper()
    allowed = ACTION_ITEM_TRANSITIONS.get(item.status, set())
    if target not in allowed:
        raise ValidationException(
            f"Invalid recovery action transition '{item.status}' -> '{target}'. Permitted: {sorted(allowed)}"
        )

    roles = await get_user_roles_set(session, current_user.id)
    if target == "VERIFIED" and not ("Control Tower Analyst" in roles or "System Administrator" in roles):
        raise ForbiddenException("Only Control Tower Analyst or System Administrator can mark an action VERIFIED.")
    if target == "FAILED" and not (payload.get("failure_reason") or payload.get("reason")):
        raise ValidationException("failure_reason is required when marking a recovery action FAILED.")
    if target == "REJECTED" and not (payload.get("failure_reason") or payload.get("reason")):
        raise ValidationException("reason is required when rejecting a recovery action.")

    now = datetime.now(timezone.utc)
    item.status = target
    if target == "APPROVED":
        item.approved_by = current_user.full_name or current_user.email
    elif target == "ASSIGNED":
        item.assigned_by = current_user.full_name or current_user.email
    elif target == "ACCEPTED":
        item.accepted_at = now
    elif target == "IN_PROGRESS":
        item.started_at = item.started_at or now
    elif target == "COMPLETED":
        item.completed_at = now
        item.execution_outcome = payload.get("execution_outcome") or payload.get("outcome") or "Completed"
        item.supporting_evidence = payload.get("supporting_evidence") or item.supporting_evidence
        if payload.get("actual_cost") is not None:
            item.actual_cost = float(payload["actual_cost"])
        if payload.get("currency"):
            item.currency = str(payload["currency"])
    elif target == "VERIFIED":
        item.verified_at = now
        item.verification_status = "VERIFIED"
    elif target in {"FAILED", "REJECTED"}:
        item.completed_at = now
        item.failure_reason = str(payload.get("failure_reason") or payload.get("reason"))
        item.execution_outcome = target
        if payload.get("actual_cost") is not None:
            item.actual_cost = float(payload["actual_cost"])

    await session.flush()
    await session.refresh(item)
    return ApiResponse(
        success=True,
        data=_serialize_action_item(item),
        message=f"Recovery action transitioned to {target}.",
        correlation_id=get_correlation_id(),
    )
