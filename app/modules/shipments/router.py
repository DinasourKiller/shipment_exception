"""Shipment Management API Endpoints.

Provides REST endpoints for querying, filtering, Mendix ingestion,
and status transitions, protected by granular RBAC permissions.
"""

import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Optional
from fastapi import APIRouter, Body, Depends, Query, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.schemas import ApiResponse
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
from app.modules.shipments.models import Shipment
from app.modules.shipments.repository import ShipmentRepository
from app.modules.shipments.schemas import (
    ManualShipmentCreateRequest,
    ManualShipmentUpdateRequest,
    ShipmentAssignRequest,
    ShipmentDetailResponse,
    ShipmentListResponse,
    ShipmentStatusUpdateRequest,
    ShipmentSummaryResponse,
    ShipmentSyncResponse,
)
from app.modules.shipments.service import ShipmentService

router = APIRouter()


def get_mendix_client() -> MendixClient:
    """Dependency producing Mendix REST adapter client."""
    return MendixClient()


def get_shipment_service(
    session: AsyncSession = Depends(get_db_session),
    mendix_client: MendixClient = Depends(get_mendix_client),
) -> ShipmentService:
    repo = ShipmentRepository(session)
    return ShipmentService(repository=repo, mendix_client=mendix_client)


@router.get(
    "",
    response_model=ApiResponse[ShipmentListResponse],
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(require_permissions("shipments:read"))],
    summary="List shipments with search, filtering, and pagination",
)
async def list_shipments(
    page: int = Query(1, ge=1, description="Page number"),
    page_size: int = Query(20, ge=1, le=500, description="Page size"),
    status: Optional[str] = Query(None, description="Filter by status (CREATED, BOOKED, IN_TRANSIT, etc.)"),
    carrier_code: Optional[str] = Query(None, description="Filter by carrier code"),
    transport_mode: Optional[str] = Query(None, description="Filter by mode (ROAD, AIR, OCEAN, RAIL)"),
    origin_city: Optional[str] = Query(None, description="Filter by origin city"),
    destination_city: Optional[str] = Query(None, description="Filter by destination city"),
    search: Optional[str] = Query(None, description="Search by order, tracking number, or external ID"),
    start_date: Optional[datetime] = Query(None, description="Earliest estimated delivery"),
    end_date: Optional[datetime] = Query(None, description="Latest estimated delivery"),
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(get_current_user),
    service: ShipmentService = Depends(get_shipment_service),
) -> ApiResponse[ShipmentListResponse]:
    """Retrieves paginated shipments matching specified criteria."""
    roles = await get_user_roles_set(session, current_user.id)
    scoped_customer_email: Optional[str] = None
    scoped_carrier_tokens = None
    if not is_global_operator(roles):
        if "Carrier" in roles:
            scoped_carrier_tokens = await get_carrier_identity_tokens(session, current_user)
        elif "Customer" in roles:
            scoped_customer_email = current_user.email

    items, total, total_pages = await service.list_shipments(
        page=page,
        page_size=page_size,
        status=status,
        carrier_code=carrier_code,
        transport_mode=transport_mode,
        origin_city=origin_city,
        destination_city=destination_city,
        search=search,
        start_date=start_date,
        end_date=end_date,
        customer_email=scoped_customer_email,
        carrier_tokens=scoped_carrier_tokens,
    )

    summaries = [ShipmentSummaryResponse.model_validate(s) for s in items]
    data = ShipmentListResponse(
        items=summaries,
        total=total,
        page=page,
        page_size=page_size,
        total_pages=total_pages,
    )

    return ApiResponse(
        success=True,
        data=data,
        correlation_id=get_correlation_id(),
    )


@router.get(
    "/{shipment_id}",
    response_model=ApiResponse[ShipmentDetailResponse],
    status_code=status.HTTP_200_OK,
    summary="Get full shipment details by UUID",
)
async def get_shipment_by_id(
    shipment_id: uuid.UUID,
    session: AsyncSession = Depends(get_db_session),
    service: ShipmentService = Depends(get_shipment_service),
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst", "Carrier", "Warehouse Supervisor", "Customer Service", "Customer")),
) -> ApiResponse[ShipmentDetailResponse]:
    """Retrieves complete details for a single shipment including cargo items, parties, and milestones."""
    shipment = await service.get_shipment_by_id(shipment_id)
    await assert_shipment_access(session, current_user, shipment)
    return ApiResponse(
        success=True,
        data=ShipmentDetailResponse.model_validate(shipment),
        correlation_id=get_correlation_id(),
    )


@router.post(
    "",
    response_model=ApiResponse[ShipmentDetailResponse],
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_permissions("shipments:write"))],
    summary="Create shipment manually when TMS is offline (fallback mechanism)",
)
async def create_manual_shipment(
    payload: ManualShipmentCreateRequest,
    service: ShipmentService = Depends(get_shipment_service),
) -> ApiResponse[ShipmentDetailResponse]:
    """Manually creates a shipment when external TMS integration is unavailable."""
    shipment = await service.create_manual_shipment(payload)
    return ApiResponse(
        success=True,
        data=ShipmentDetailResponse.model_validate(shipment),
        message=f"Manual shipment '{shipment.tracking_number}' created successfully (TMS Fallback Mode)",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/sync/{external_reference}",
    response_model=ApiResponse[ShipmentDetailResponse],
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(require_permissions("shipments:write"))],
    summary="Trigger on-demand ingestion/sync for a shipment from Mendix",
)
async def sync_single_shipment(
    external_reference: str,
    service: ShipmentService = Depends(get_shipment_service),
) -> ApiResponse[ShipmentDetailResponse]:
    """Fetches a shipment from Mendix by reference ID, transforms it to Canonical model, and upserts locally."""
    shipment = await service.ingest_from_mendix(external_reference)
    return ApiResponse(
        success=True,
        data=ShipmentDetailResponse.model_validate(shipment),
        message=f"Shipment '{external_reference}' successfully synchronized from Mendix",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/sync",
    response_model=ApiResponse[ShipmentSyncResponse],
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(require_permissions("shipments:write"))],
    summary="Trigger batch synchronization of updated shipments from Mendix",
)
async def sync_batch_shipments(
    since: Optional[datetime] = Query(None, description="Sync shipments updated since this timestamp"),
    limit: int = Query(50, ge=1, le=100, description="Max shipments to fetch"),
    service: ShipmentService = Depends(get_shipment_service),
) -> ApiResponse[ShipmentSyncResponse]:
    """Polls Mendix for all updated shipments and upserts them into the database."""
    from_date = since or datetime(2026, 1, 1, tzinfo=timezone.utc)
    synced = await service.sync_batch_from_mendix(since=from_date, limit=limit)

    return ApiResponse(
        success=True,
        data=ShipmentSyncResponse(
            synced_count=len(synced),
            message=f"Successfully synchronized {len(synced)} shipments from Mendix",
            shipment_ids=[s.id for s in synced],
        ),
        correlation_id=get_correlation_id(),
    )


@router.patch(
    "/{shipment_id}/status",
    response_model=ApiResponse[ShipmentDetailResponse],
    status_code=status.HTTP_200_OK,
    summary="Update shipment operational status with state machine enforcement",
)
async def update_shipment_status(
    shipment_id: uuid.UUID,
    payload: ShipmentStatusUpdateRequest,
    session: AsyncSession = Depends(get_db_session),
    service: ShipmentService = Depends(get_shipment_service),
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst", "Carrier", "Warehouse Supervisor")),
) -> ApiResponse[ShipmentDetailResponse]:
    """Transitions shipment lifecycle status validating against legal state transitions."""
    existing = await service.get_shipment_by_id(shipment_id)
    await assert_shipment_access(session, current_user, existing)
    updated = await service.update_status(
        shipment_id=shipment_id,
        target_status=payload.status,
        notes=payload.notes,
        actual_delivery=payload.actual_delivery,
    )
    return ApiResponse(
        success=True,
        data=ShipmentDetailResponse.model_validate(updated),
        message=f"Shipment status transitioned to {payload.status.upper()}",
        correlation_id=get_correlation_id(),
    )


@router.patch(
    "/{shipment_id}",
    response_model=ApiResponse[ShipmentDetailResponse],
    status_code=status.HTTP_200_OK,
    summary="Update shipment details",
)
async def update_shipment_details(
    shipment_id: uuid.UUID,
    payload: ManualShipmentUpdateRequest,
    session: AsyncSession = Depends(get_db_session),
    service: ShipmentService = Depends(get_shipment_service),
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst", "Carrier", "Warehouse Supervisor", "Customer Service")),
) -> ApiResponse[ShipmentDetailResponse]:
    """Updates editable operational fields of an existing shipment."""
    existing = await service.get_shipment_by_id(shipment_id)
    await assert_shipment_access(session, current_user, existing)
    from app.core.object_auth import get_user_roles_set, is_global_operator
    roles = await get_user_roles_set(session, current_user.id, current_user)
    if not is_global_operator(roles) and "Carrier" in roles:
        if payload.customer_email is not None or payload.customer_name is not None:
            from app.core.exceptions import ForbiddenException
            raise ForbiddenException("Carriers cannot alter customer identity or access email on a shipment.")
    updated = await service.update_manual_shipment(shipment_id=shipment_id, payload=payload)
    return ApiResponse(
        success=True,
        data=ShipmentDetailResponse.model_validate(updated),
        message=f"Shipment '{updated.tracking_number or shipment_id}' updated successfully",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/{shipment_id}/assign",
    response_model=ApiResponse[ShipmentDetailResponse],
    status_code=status.HTTP_200_OK,
    summary="Assign available Vehicle and Driver to a shipment (CREATED -> ASSIGNED)",
)
async def assign_shipment_resources(
    shipment_id: uuid.UUID,
    payload: ShipmentAssignRequest,
    session: AsyncSession = Depends(get_db_session),
    service: ShipmentService = Depends(get_shipment_service),
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst", "Carrier", "Warehouse Supervisor")),
) -> ApiResponse[ShipmentDetailResponse]:
    """Assigns an available Vehicle and Driver to the shipment and transitions status to ASSIGNED."""
    existing = await service.get_shipment_by_id(shipment_id)
    await assert_shipment_access(session, current_user, existing)
    updated = await service.assign_resources(
        shipment_id=shipment_id,
        vehicle_id=payload.vehicle_id,
        driver_id=payload.driver_id,
        current_user=current_user,
    )
    return ApiResponse(
        success=True,
        data=ShipmentDetailResponse.model_validate(updated),
        message=f"Vehicle & Driver assigned to shipment '{updated.tracking_number or shipment_id}'",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/{shipment_id}/start",
    response_model=ApiResponse[ShipmentDetailResponse],
    status_code=status.HTTP_200_OK,
    summary="Start shipment transit (Pre-Transit -> IN_TRANSIT)",
)
async def start_shipment_transit(
    shipment_id: uuid.UUID,
    session: AsyncSession = Depends(get_db_session),
    service: ShipmentService = Depends(get_shipment_service),
    current_user: User = Depends(require_roles("Carrier", "System Administrator")),
) -> ApiResponse[ShipmentDetailResponse]:
    """Starts a pre-transit shipment, preventing duplicate start events."""
    existing = await service.get_shipment_by_id(shipment_id)
    await assert_shipment_access(session, current_user, existing)
    roles = await get_user_roles_set(session, current_user.id)
    updated = await service.start_shipment(
        shipment_id=shipment_id,
        actor_id=current_user.id,
        actor_name=current_user.full_name or current_user.email,
        actor_role=", ".join(sorted(roles)) or "Carrier",
    )
    return ApiResponse(
        success=True,
        data=ShipmentDetailResponse.model_validate(updated),
        message=f"Shipment '{updated.tracking_number or shipment_id}' is now IN_TRANSIT.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/{shipment_id}/assignment-response",
    response_model=ApiResponse[ShipmentDetailResponse],
    status_code=status.HTTP_200_OK,
    summary="Carrier accepts or rejects a shipment assignment",
)
async def respond_to_shipment_assignment(
    shipment_id: uuid.UUID,
    payload: Dict[str, Any] = Body(...),
    session: AsyncSession = Depends(get_db_session),
    service: ShipmentService = Depends(get_shipment_service),
    current_user: User = Depends(require_roles("Carrier", "System Administrator")),
) -> ApiResponse[ShipmentDetailResponse]:
    existing = await service.get_shipment_by_id(shipment_id)
    await assert_shipment_access(session, current_user, existing)
    roles = await get_user_roles_set(session, current_user.id)
    updated = await service.respond_to_assignment(
        shipment_id=shipment_id,
        accept=bool(payload.get("accept", True)),
        reason=payload.get("reason"),
        actor_id=current_user.id,
        actor_name=current_user.full_name or current_user.email,
        actor_role=", ".join(sorted(roles)) or "Carrier",
    )
    return ApiResponse(
        success=True,
        data=ShipmentDetailResponse.model_validate(updated),
        message=f"Assignment {'accepted' if payload.get('accept', True) else 'rejected'}.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/{shipment_id}/warehouse-prepare",
    response_model=ApiResponse[ShipmentDetailResponse],
    status_code=status.HTTP_200_OK,
    summary="Warehouse Supervisor confirms cargo readiness or flags discrepancy",
)
async def confirm_warehouse_prep(
    shipment_id: uuid.UUID,
    payload: Dict[str, Any] = Body(default_factory=dict),
    session: AsyncSession = Depends(get_db_session),
    service: ShipmentService = Depends(get_shipment_service),
    current_user: User = Depends(require_roles("Warehouse Supervisor", "System Administrator", "Control Tower Analyst")),
) -> ApiResponse[ShipmentDetailResponse]:
    roles = await get_user_roles_set(session, current_user.id)
    updated = await service.confirm_warehouse_preparation(
        shipment_id=shipment_id,
        cargo_available=bool(payload.get("cargo_available", True)),
        quantity_verified=bool(payload.get("quantity_verified", True)),
        condition_verified=bool(payload.get("condition_verified", True)),
        packaging_verified=bool(payload.get("packaging_verified", True)),
        notes=payload.get("notes"),
        actor_id=current_user.id,
        actor_name=current_user.full_name or current_user.email,
        actor_role=", ".join(sorted(roles)) or "Warehouse Supervisor",
    )
    return ApiResponse(
        success=True,
        data=ShipmentDetailResponse.model_validate(updated),
        message=f"Warehouse preparation recorded (status: {updated.status}).",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/{shipment_id}/confirm-pickup",
    response_model=ApiResponse[ShipmentDetailResponse],
    status_code=status.HTTP_200_OK,
    summary="Carrier confirms physical pickup completion",
)
async def confirm_shipment_pickup(
    shipment_id: uuid.UUID,
    payload: Optional[Dict[str, Any]] = Body(default=None),
    session: AsyncSession = Depends(get_db_session),
    service: ShipmentService = Depends(get_shipment_service),
    current_user: User = Depends(require_roles("Carrier", "System Administrator")),
) -> ApiResponse[ShipmentDetailResponse]:
    existing = await service.get_shipment_by_id(shipment_id)
    await assert_shipment_access(session, current_user, existing)
    roles = await get_user_roles_set(session, current_user.id)
    updated = await service.confirm_pickup(
        shipment_id=shipment_id,
        notes=(payload or {}).get("notes"),
        actor_id=current_user.id,
        actor_name=current_user.full_name or current_user.email,
        actor_role=", ".join(sorted(roles)) or "Carrier",
    )
    return ApiResponse(
        success=True,
        data=ShipmentDetailResponse.model_validate(updated),
        message="Pickup confirmed.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/{shipment_id}/confirm-arrival",
    response_model=ApiResponse[ShipmentDetailResponse],
    status_code=status.HTTP_200_OK,
    summary="Carrier confirms destination arrival",
)
async def confirm_shipment_arrival(
    shipment_id: uuid.UUID,
    payload: Optional[Dict[str, Any]] = Body(default=None),
    session: AsyncSession = Depends(get_db_session),
    service: ShipmentService = Depends(get_shipment_service),
    current_user: User = Depends(require_roles("Carrier", "System Administrator")),
) -> ApiResponse[ShipmentDetailResponse]:
    existing = await service.get_shipment_by_id(shipment_id)
    await assert_shipment_access(session, current_user, existing)
    roles = await get_user_roles_set(session, current_user.id)
    updated = await service.confirm_arrival(
        shipment_id=shipment_id,
        notes=(payload or {}).get("notes"),
        actor_id=current_user.id,
        actor_name=current_user.full_name or current_user.email,
        actor_role=", ".join(sorted(roles)) or "Carrier",
    )
    return ApiResponse(
        success=True,
        data=ShipmentDetailResponse.model_validate(updated),
        message="Destination arrival confirmed.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/{shipment_id}/close",
    response_model=ApiResponse[ShipmentDetailResponse],
    status_code=status.HTTP_200_OK,
    summary="Close a delivered shipment after verifying no open exceptions remain",
)
async def close_delivered_shipment(
    shipment_id: uuid.UUID,
    payload: Optional[Dict[str, Any]] = Body(default=None),
    session: AsyncSession = Depends(get_db_session),
    service: ShipmentService = Depends(get_shipment_service),
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst")),
) -> ApiResponse[ShipmentDetailResponse]:
    roles = await get_user_roles_set(session, current_user.id)
    updated = await service.close_shipment(
        shipment_id=shipment_id,
        notes=(payload or {}).get("notes"),
        actor_id=current_user.id,
        actor_name=current_user.full_name or current_user.email,
        actor_role=", ".join(sorted(roles)) or "Control Tower Analyst",
    )
    return ApiResponse(
        success=True,
        data=ShipmentDetailResponse.model_validate(updated),
        message="Shipment formally closed.",
        correlation_id=get_correlation_id(),
    )
