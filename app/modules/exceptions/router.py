"""Shipment Exception Management API Endpoints.

Provides REST endpoints for querying, creating, escalating, assigning,
and resolving shipment disruptions with granular RBAC authorization.
"""

import uuid
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.schemas import ApiResponse
from app.core.exceptions import ForbiddenException
from app.core.logging import get_correlation_id
from app.core.object_auth import (
    assert_shipment_access,
    get_carrier_identity_tokens,
    get_user_roles_set,
    is_global_operator,
)
from app.core.permissions import require_permissions, require_roles
from app.database.connection import get_db_session
from app.dependencies import get_current_user
from app.integrations.mendix.client import MendixClient
from app.modules.authentication.models import User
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
from app.modules.exceptions.service import ExceptionService

router = APIRouter()


def get_exception_service(
    session: AsyncSession = Depends(get_db_session),
) -> ExceptionService:
    """Dependency producing initialized ExceptionService."""
    return ExceptionService(session=session, mendix_client=MendixClient())


@router.post(
    "",
    response_model=ApiResponse[ExceptionResponse],
    status_code=status.HTTP_201_CREATED,
    summary="Log a shipment exception",
    description="Creates an operational disruption record with automated SLA computation and Mendix synchronization.",
)
async def create_exception(
    payload: ExceptionCreateRequest,
    session: AsyncSession = Depends(get_db_session),
    service: ExceptionService = Depends(get_exception_service),
    current_user: User = Depends(require_permissions("exceptions:manage")),
) -> ApiResponse[ExceptionResponse]:
    from app.modules.shipments.repository import ShipmentRepository

    shipment = await ShipmentRepository(session).get_by_id(payload.shipment_id)
    if shipment:
        await assert_shipment_access(session, current_user, shipment)
    exception = await service.create_exception(request=payload, actor_id=current_user.id)
    return ApiResponse(
        success=True,
        data=ExceptionResponse.model_validate(exception),
        message="Shipment exception logged successfully.",
        correlation_id=get_correlation_id(),
    )


@router.get(
    "/allowed-types",
    response_model=ApiResponse[Dict[str, Any]],
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(require_permissions("exceptions:read"))],
    summary="Get allowed exception categories for a shipment's carrier SLA",
)
async def get_allowed_exception_types(
    shipment_id: uuid.UUID = Query(..., description="Shipment UUID"),
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
    service: ExceptionService = Depends(get_exception_service),
) -> ApiResponse[Dict[str, Any]]:
    from app.modules.shipments.repository import ShipmentRepository

    shipment = await ShipmentRepository(session).get_by_id(shipment_id)
    if shipment:
        await assert_shipment_access(session, current_user, shipment)
    data = await service.get_allowed_exception_types_for_shipment(shipment_id)
    return ApiResponse(success=True, data=data, correlation_id=get_correlation_id())


@router.get(
    "",
    response_model=ApiResponse[PaginatedExceptionResponse],
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(require_permissions("exceptions:read"))],
    summary="List shipment exceptions",
    description="Retrieves a paginated collection of exceptions with filtering on status, severity, type, and SLA breach.",
)
async def list_exceptions(
    page: int = Query(1, ge=1, description="Page number"),
    page_size: int = Query(20, ge=1, le=500, description="Items per page"),
    shipment_id: Optional[uuid.UUID] = Query(None, description="Filter by shipment UUID"),
    status: Optional[str] = Query(None, description="Filter by lifecycle status"),
    severity: Optional[str] = Query(None, description="Filter by impact severity"),
    exception_type: Optional[str] = Query(None, description="Filter by category"),
    assigned_to_user_id: Optional[uuid.UUID] = Query(None, description="Filter by assigned operator"),
    is_sla_breached: Optional[bool] = Query(None, description="Filter by SLA violation status"),
    search: Optional[str] = Query(None, description="Keyword search across title, description, and shipment"),
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
    service: ExceptionService = Depends(get_exception_service),
) -> ApiResponse[PaginatedExceptionResponse]:
    roles = await get_user_roles_set(session, current_user.id, current_user)
    carrier_tokens = None
    if not is_global_operator(roles):
        if "Carrier" in roles:
            carrier_tokens = await get_carrier_identity_tokens(session, current_user)
        else:
            carrier_tokens = set()

    data = await service.list_exceptions(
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
    return ApiResponse(
        success=True,
        data=data,
        correlation_id=get_correlation_id(),
    )


@router.get(
    "/shipment/{shipment_id}",
    response_model=ApiResponse[List[ExceptionResponse]],
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(require_permissions("exceptions:read"))],
    summary="Get all exceptions for a shipment",
    description="Returns all active and resolved exceptions associated with a specific shipment.",
)
async def list_shipment_exceptions(
    shipment_id: uuid.UUID,
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
    service: ExceptionService = Depends(get_exception_service),
) -> ApiResponse[List[ExceptionResponse]]:
    from app.core.exceptions import ForbiddenException
    from app.modules.shipments.repository import ShipmentRepository
    shipment = await ShipmentRepository(session).get_by_id(shipment_id)
    if shipment:
        await assert_shipment_access(session, current_user, shipment)
    else:
        roles = await get_user_roles_set(session, current_user.id, current_user)
        if not is_global_operator(roles):
            raise ForbiddenException("Access denied: shipment not found or inaccessible.")
    exceptions = await service.list_by_shipment(shipment_id)
    return ApiResponse(
        success=True,
        data=[ExceptionResponse.model_validate(e) for e in exceptions],
        correlation_id=get_correlation_id(),
    )


@router.get(
    "/{exception_id}",
    response_model=ApiResponse[ExceptionResponse],
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(require_permissions("exceptions:read"))],
    summary="Get exception details and audit history",
    description="Retrieves a single exception by UUID along with complete audit log timeline and shipment context.",
)
async def get_exception_detail(
    exception_id: uuid.UUID,
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
    service: ExceptionService = Depends(get_exception_service),
) -> ApiResponse[ExceptionResponse]:
    exception = await service.get_exception(exception_id)
    if exception.shipment:
        await assert_shipment_access(session, current_user, exception.shipment)
    else:
        roles = await get_user_roles_set(session, current_user.id, current_user)
        if not is_global_operator(roles):
            from app.core.exceptions import ForbiddenException
            raise ForbiddenException("Access denied: exception has no accessible shipment.")
    return ApiResponse(
        success=True,
        data=ExceptionResponse.model_validate(exception),
        correlation_id=get_correlation_id(),
    )


@router.patch(
    "/{exception_id}/status",
    response_model=ApiResponse[ExceptionResponse],
    status_code=status.HTTP_200_OK,
    summary="Transition exception lifecycle status",
    description="Advances or transitions the exception through its lifecycle state machine.",
)
async def update_exception_status(
    exception_id: uuid.UUID,
    payload: ExceptionStatusUpdateRequest,
    session: AsyncSession = Depends(get_db_session),
    service: ExceptionService = Depends(get_exception_service),
    current_user: User = Depends(require_permissions("exceptions:manage")),
) -> ApiResponse[ExceptionResponse]:
    roles = await get_user_roles_set(session, current_user.id)
    target_status = payload.status.value if hasattr(payload.status, "value") else str(payload.status)
    if target_status in {"RESOLVED", "CLOSED"} and "System Administrator" not in roles:
        raise ForbiddenException(
            "Control Tower Analysts cannot directly mark exceptions as RESOLVED or CLOSED; "
            "Carrier operational confirmation and formal closure workflow are required."
        )
    updated = await service.update_status(
        exception_id=exception_id,
        request=payload,
        actor_id=current_user.id,
    )
    return ApiResponse(
        success=True,
        data=ExceptionResponse.model_validate(updated),
        message=f"Exception status transitioned to '{updated.status}'.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/{exception_id}/assign",
    response_model=ApiResponse[ExceptionResponse],
    status_code=status.HTTP_200_OK,
    summary="Assign exception to operator",
    description="Assigns or reassigns ownership of an exception to an operator user.",
)
async def assign_exception(
    exception_id: uuid.UUID,
    payload: ExceptionAssignRequest,
    service: ExceptionService = Depends(get_exception_service),
    current_user: User = Depends(require_permissions("exceptions:manage")),
) -> ApiResponse[ExceptionResponse]:
    updated = await service.assign_exception(
        exception_id=exception_id,
        request=payload,
        actor_id=current_user.id,
    )
    return ApiResponse(
        success=True,
        data=ExceptionResponse.model_validate(updated),
        message="Exception assignment updated successfully.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/{exception_id}/escalate",
    response_model=ApiResponse[ExceptionResponse],
    status_code=status.HTTP_200_OK,
    summary="Escalate an exception",
    description="Elevates urgency to HIGH or CRITICAL, tightens resolution SLA, and notifies managers.",
)
async def escalate_exception(
    exception_id: uuid.UUID,
    payload: ExceptionEscalateRequest,
    service: ExceptionService = Depends(get_exception_service),
    current_user: User = Depends(require_permissions("exceptions:escalate")),
) -> ApiResponse[ExceptionResponse]:
    updated = await service.escalate_exception(
        exception_id=exception_id,
        request=payload,
        actor_id=current_user.id,
    )
    return ApiResponse(
        success=True,
        data=ExceptionResponse.model_validate(updated),
        message=f"Exception escalated to {updated.severity} with status ESCALATED.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/{exception_id}/recommend",
    response_model=ApiResponse[ExceptionResponse],
    status_code=status.HTTP_200_OK,
    summary="Analyst recommends corrective action",
    description="Control Tower Analyst records root cause and recommended corrective action for Carrier.",
)
async def recommend_exception_action(
    exception_id: uuid.UUID,
    payload: ExceptionRecommendRequest,
    session: AsyncSession = Depends(get_db_session),
    service: ExceptionService = Depends(get_exception_service),
    current_user: User = Depends(require_permissions("exceptions:recommend")),
) -> ApiResponse[ExceptionResponse]:
    roles = await get_user_roles_set(session, current_user.id)
    updated = await service.recommend_action(
        exception_id=exception_id,
        request=payload,
        actor_id=current_user.id,
        actor_name=current_user.full_name or current_user.email,
        actor_role=", ".join(sorted(roles)) or "Control Tower Analyst",
    )
    return ApiResponse(
        success=True,
        data=ExceptionResponse.model_validate(updated),
        message="Corrective action recommended to Carrier.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/{exception_id}/comments",
    response_model=ApiResponse[ExceptionResponse],
    status_code=status.HTTP_200_OK,
    summary="Add comment, evidence, or carrier progress update",
)
async def add_exception_comment(
    exception_id: uuid.UUID,
    payload: ExceptionCommentRequest,
    session: AsyncSession = Depends(get_db_session),
    service: ExceptionService = Depends(get_exception_service),
    current_user: User = Depends(require_permissions("exceptions:comment")),
) -> ApiResponse[ExceptionResponse]:
    exc = await service.get_exception(exception_id)
    if exc.shipment:
        await assert_shipment_access(session, current_user, exc.shipment)
    roles = await get_user_roles_set(session, current_user.id)
    if "Control Tower Analyst" in roles and "System Administrator" not in roles:
        if payload.target_status and payload.target_status.value in ("RESOLVED", "CLOSED"):
            raise ForbiddenException("Control Tower Analysts cannot resolve or close exceptions on behalf of the Carrier.")
    updated = await service.add_comment_or_progress(
        exception_id=exception_id,
        request=payload,
        actor_id=current_user.id,
        actor_name=current_user.full_name or current_user.email,
        actor_role=", ".join(sorted(roles)) or "User",
        carrier_code=exc.shipment.carrier_code if exc.shipment else None,
    )
    return ApiResponse(
        success=True,
        data=ExceptionResponse.model_validate(updated),
        message="Activity recorded in exception audit history.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/{exception_id}/accept",
    response_model=ApiResponse[ExceptionResponse],
    status_code=status.HTTP_200_OK,
    summary="Carrier accepts proposed solution or provides own solution",
    description="Carrier accepts CTA's proposed solution or submits their own solution, closing the exception and notifying Driver & Customer.",
)
async def accept_exception_solution(
    exception_id: uuid.UUID,
    payload: Optional[Dict[str, Any]] = None,
    session: AsyncSession = Depends(get_db_session),
    service: ExceptionService = Depends(get_exception_service),
    current_user: User = Depends(require_permissions("exceptions:comment")),
) -> ApiResponse[ExceptionResponse]:
    exc = await service.get_exception(exception_id)
    if exc.shipment:
        await assert_shipment_access(session, current_user, exc.shipment)
    roles = await get_user_roles_set(session, current_user.id)
    sol_notes = (payload or {}).get("solution_notes") if isinstance(payload, dict) else None
    updated = await service.accept_solution(
        exception_id=exception_id,
        solution_notes=sol_notes,
        actor_id=current_user.id,
        actor_name=current_user.full_name or current_user.email,
        actor_role=", ".join(sorted(roles)) or "Carrier",
        carrier_code=exc.shipment.carrier_code if exc.shipment else None,
    )
    return ApiResponse(
        success=True,
        data=ExceptionResponse.model_validate(updated),
        message="Solution confirmed and exception closed. Driver & Customer notified.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/{exception_id}/resolve",
    response_model=ApiResponse[ExceptionResponse],
    status_code=status.HTTP_200_OK,
    summary="Resolve an exception",
    description="Marks exception as RESOLVED with mandatory root cause classification and recovery action notes. Only the associated Carrier (or System Admin) can confirm resolution.",
)
async def resolve_exception(
    exception_id: uuid.UUID,
    payload: ExceptionResolveRequest,
    session: AsyncSession = Depends(get_db_session),
    service: ExceptionService = Depends(get_exception_service),
    current_user: User = Depends(require_permissions("exceptions:resolve")),
) -> ApiResponse[ExceptionResponse]:
    exc = await service.get_exception(exception_id)
    roles = await get_user_roles_set(session, current_user.id)
    if "Carrier" not in roles:
        if exc.status not in ("UNDER_VERIFICATION", "RESOLUTION_SUBMITTED", "IN_PROGRESS"):
            raise ForbiddenException(
                "Only the assigned Carrier can confirm operational resolution before Carrier execution & verification."
            )
    if exc.shipment:
        await assert_shipment_access(session, current_user, exc.shipment)
    updated = await service.resolve_exception(
        exception_id=exception_id,
        request=payload,
        actor_id=current_user.id,
        actor_name=current_user.full_name or current_user.email,
        actor_role=", ".join(sorted(roles)) or "Carrier",
        carrier_code=exc.shipment.carrier_code if exc.shipment else None,
    )
    return ApiResponse(
        success=True,
        data=ExceptionResponse.model_validate(updated),
        message="Exception marked as RESOLVED.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/{exception_id}/close",
    response_model=ApiResponse[ExceptionResponse],
    status_code=status.HTTP_200_OK,
    summary="Close an exception",
    description="Formally closes an exception into terminal status.",
)
async def close_exception(
    exception_id: uuid.UUID,
    payload: ExceptionCloseRequest,
    session: AsyncSession = Depends(get_db_session),
    service: ExceptionService = Depends(get_exception_service),
    current_user: User = Depends(require_permissions("exceptions:close")),
) -> ApiResponse[ExceptionResponse]:
    exc = await service.get_exception(exception_id)
    roles = await get_user_roles_set(session, current_user.id)
    if "System Administrator" not in roles and exc.status != "RESOLVED":
        raise ForbiddenException("Exceptions must be RESOLVED before closure by Control Tower Analyst.")
    updated = await service.close_exception(
        exception_id=exception_id,
        request=payload,
        actor_id=current_user.id,
        actor_name=current_user.full_name or current_user.email,
        actor_role=", ".join(sorted(roles)) or "Control Tower Analyst",
    )
    return ApiResponse(
        success=True,
        data=ExceptionResponse.model_validate(updated),
        message="Exception closed permanently.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/{exception_id}/acknowledge",
    response_model=ApiResponse[ExceptionResponse],
    status_code=status.HTTP_200_OK,
    summary="Acknowledge an OPEN exception",
)
async def acknowledge_exception_endpoint(
    exception_id: uuid.UUID,
    payload: Optional[Dict[str, Any]] = None,
    session: AsyncSession = Depends(get_db_session),
    service: ExceptionService = Depends(get_exception_service),
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst")),
) -> ApiResponse[ExceptionResponse]:
    roles = await get_user_roles_set(session, current_user.id)
    updated = await service.acknowledge_exception(
        exception_id=exception_id,
        remarks=(payload or {}).get("remarks"),
        actor_id=current_user.id,
        actor_name=current_user.full_name or current_user.email,
        actor_role=", ".join(sorted(roles)) or "Control Tower Analyst",
    )
    return ApiResponse(
        success=True,
        data=ExceptionResponse.model_validate(updated),
        message="Exception acknowledged.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/{exception_id}/reopen",
    response_model=ApiResponse[ExceptionResponse],
    status_code=status.HTTP_200_OK,
    summary="Reopen a resolved or closed exception with mandatory carrier/admin expectation",
)
async def reopen_exception_endpoint(
    exception_id: uuid.UUID,
    payload: Dict[str, Any],
    session: AsyncSession = Depends(get_db_session),
    service: ExceptionService = Depends(get_exception_service),
    current_user: User = Depends(require_roles("System Administrator", "Carrier")),
) -> ApiResponse[ExceptionResponse]:
    exc = await service.get_exception(exception_id)
    if exc.shipment:
        await assert_shipment_access(session, current_user, exc.shipment)
    roles = await get_user_roles_set(session, current_user.id)
    expectation_text = str(payload.get("expectation") or payload.get("reason") or "").strip()
    updated = await service.reopen_exception(
        exception_id=exception_id,
        reason=expectation_text,
        actor_id=current_user.id,
        actor_name=current_user.full_name or current_user.email,
        actor_role=", ".join(sorted(roles)) or "Carrier",
    )
    return ApiResponse(
        success=True,
        data=ExceptionResponse.model_validate(updated),
        message="Exception reopened with expectation for fresh AI analysis.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/{exception_id}/verify-resolution",
    response_model=ApiResponse[ExceptionResponse],
    status_code=status.HTTP_200_OK,
    summary="Verify operational resolution submitted by Carrier",
)
async def verify_exception_resolution(
    exception_id: uuid.UUID,
    payload: Dict[str, Any],
    session: AsyncSession = Depends(get_db_session),
    service: ExceptionService = Depends(get_exception_service),
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst")),
) -> ApiResponse[ExceptionResponse]:
    roles = await get_user_roles_set(session, current_user.id)
    verified = bool(payload.get("verified", True))
    notes = str(payload.get("verification_notes") or payload.get("notes") or "")
    updated = await service.verify_resolution(
        exception_id=exception_id,
        verified=verified,
        verification_notes=notes,
        actor_id=current_user.id,
        actor_name=current_user.full_name or current_user.email,
        actor_role=", ".join(sorted(roles)) or "Control Tower Analyst",
    )
    return ApiResponse(
        success=True,
        data=ExceptionResponse.model_validate(updated),
        message="Resolution verified and exception marked RESOLVED." if verified else "Verification failed; exception returned to UNDER_ANALYSIS.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/{exception_id}/quality-clearance",
    response_model=ApiResponse[ExceptionResponse],
    status_code=status.HTTP_200_OK,
    summary="Record UC-03 quality clearance & cargo disposition",
)
async def record_quality_clearance(
    exception_id: uuid.UUID,
    payload: Dict[str, Any],
    session: AsyncSession = Depends(get_db_session),
    service: ExceptionService = Depends(get_exception_service),
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst", "Warehouse Supervisor")),
) -> ApiResponse[ExceptionResponse]:
    roles = await get_user_roles_set(session, current_user.id)
    disposition = str(payload.get("cargo_disposition") or "")
    notes = payload.get("notes") or payload.get("comment")
    updated = await service.record_quality_clearance(
        exception_id=exception_id,
        cargo_disposition=disposition,
        notes=str(notes) if notes is not None else None,
        actor_id=current_user.id,
        actor_name=current_user.full_name or current_user.email,
        actor_role=", ".join(sorted(roles)) or "Quality Personnel",
    )
    return ApiResponse(
        success=True,
        data=ExceptionResponse.model_validate(updated),
        message=f"Quality clearance recorded ({updated.cargo_disposition}).",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/detect-anomalies/{shipment_id}",
    response_model=ApiResponse[List[ExceptionResponse]],
    status_code=status.HTTP_200_OK,
    summary="Run automated anomaly detection on a shipment",
    description="Executes rule-based anomaly detection engines against milestones and telemetry pings for the target shipment.",
)
async def detect_shipment_anomalies(
    shipment_id: uuid.UUID,
    delay_threshold: int = Query(60, ge=15, le=1440, description="Delay threshold in minutes"),
    session: AsyncSession = Depends(get_db_session),
    service: ExceptionService = Depends(get_exception_service),
    current_user: User = Depends(require_permissions("exceptions:manage")),
) -> ApiResponse[List[ExceptionResponse]]:
    from app.modules.shipments.repository import ShipmentRepository

    shipment = await ShipmentRepository(session).get_by_id(shipment_id)
    if shipment:
        await assert_shipment_access(session, current_user, shipment)
    delay_exceptions = await service.detect_milestone_delay_anomalies(
        shipment_id=shipment_id,
        delay_threshold_minutes=delay_threshold,
    )
    comm_loss = await service.detect_telemetry_silence_anomalies(shipment_id=shipment_id)
    all_triggered = list(delay_exceptions)
    if comm_loss:
        all_triggered.append(comm_loss)

    return ApiResponse(
        success=True,
        data=[ExceptionResponse.model_validate(e) for e in all_triggered],
        message=f"Anomaly detection complete. Triggered {len(all_triggered)} new exception(s).",
        correlation_id=get_correlation_id(),
    )
