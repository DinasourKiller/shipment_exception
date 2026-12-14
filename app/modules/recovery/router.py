"""Carrier Recovery & Resource Dispatch API Endpoints.

Provides REST endpoints for drafting recovery plans, carrier quoting and acceptance,
driver/vehicle dispatching, and resolution tracking with granular RBAC permissions.
"""

import uuid
from typing import List, Optional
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
from app.core.permissions import require_permissions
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
