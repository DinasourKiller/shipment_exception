"""Tracking & Milestones REST API Endpoints.

Provides endpoints for tracking event telemetry ingestion, real-time timeline auditing,
milestone progress updates, and dynamic ETA recalculations.
"""

import uuid
from typing import List, Optional
from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.schemas import ApiResponse
from app.core.exceptions import EntityNotFoundException
from app.core.logging import get_correlation_id
from app.core.object_auth import (
    _carrier_matches,
    assert_shipment_access,
    get_carrier_identity_tokens,
    get_user_roles_set,
    is_global_operator,
)
from app.core.permissions import require_permissions
from app.database.connection import get_db_session
from app.modules.authentication.models import User
from app.modules.shipments.models import Shipment, ShipmentMilestone
from app.modules.shipments.repository import ShipmentRepository
from app.modules.tracking.models import TrackingEvent
from app.modules.tracking.repository import TrackingRepository
from app.modules.tracking.schemas import (
    EtaRecalculationResponse,
    MilestoneProgressItem,
    MilestoneUpdateRequest,
    ShipmentTrackingTimelineResponse,
    TrackingEventCreateRequest,
    TrackingEventResponse,
)
from app.modules.tracking.service import TrackingService

router = APIRouter()


async def _assert_tracking_shipment_access(
    session: AsyncSession,
    current_user: User,
    shipment_id: uuid.UUID,
) -> None:
    shipment = await ShipmentRepository(session).get_by_id(shipment_id)
    if not shipment:
        raise EntityNotFoundException("Shipment", str(shipment_id))
    await assert_shipment_access(session, current_user, shipment)


@router.get(
    "/events",
    response_model=ApiResponse[List[TrackingEventResponse]],
    status_code=status.HTTP_200_OK,
    summary="List recent tracking events across authorized shipments",
    description="Retrieves recent GPS telemetry pings and carrier scan events from PostgreSQL.",
)
async def list_all_tracking_events(
    limit: int = Query(100, ge=1, le=500, description="Max events to return"),
    current_user: User = Depends(require_permissions("shipments:read")),
    session: AsyncSession = Depends(get_db_session),
) -> ApiResponse[List[TrackingEventResponse]]:
    roles = await get_user_roles_set(session, current_user.id)
    if is_global_operator(roles):
        stmt = select(TrackingEvent).order_by(TrackingEvent.event_timestamp.desc()).limit(limit)
        rows = (await session.execute(stmt)).scalars().all()
    else:
        stmt = (
            select(TrackingEvent, Shipment)
            .join(Shipment, Shipment.id == TrackingEvent.shipment_id)
            .order_by(TrackingEvent.event_timestamp.desc())
            .limit(limit * 3)
        )
        pairs = (await session.execute(stmt)).all()
        tokens = await get_carrier_identity_tokens(session, current_user) if "Carrier" in roles else set()
        user_email = (current_user.email or "").strip().lower()
        rows = []
        for ev, shp in pairs:
            if "Carrier" in roles and _carrier_matches(tokens, shp.carrier_name, shp.carrier_code):
                rows.append(ev)
            elif "Customer" in roles and (shp.customer_email or "").strip().lower() == user_email:
                rows.append(ev)
            if len(rows) >= limit:
                break
    return ApiResponse(
        success=True,
        data=[TrackingEventResponse.model_validate(r) for r in rows],
        correlation_id=get_correlation_id(),
    )


def get_tracking_service(
    session: AsyncSession = Depends(get_db_session),
) -> TrackingService:
    tracking_repo = TrackingRepository(session)
    shipment_repo = ShipmentRepository(session)
    return TrackingService(tracking_repo=tracking_repo, shipment_repo=shipment_repo)


@router.post(
    "/{shipment_id}/events",
    response_model=ApiResponse[TrackingEventResponse],
    status_code=status.HTTP_201_CREATED,
    summary="Record tracking event / telemetry ping and advance milestone progress",
)
async def record_tracking_event(
    shipment_id: uuid.UUID,
    payload: TrackingEventCreateRequest,
    current_user: User = Depends(require_permissions("shipments:write")),
    session: AsyncSession = Depends(get_db_session),
    service: TrackingService = Depends(get_tracking_service),
) -> ApiResponse[TrackingEventResponse]:
    """Ingests a telemetry ping or scan event, updates matched milestone, and evaluates ETA impact."""
    await _assert_tracking_shipment_access(session, current_user, shipment_id)
    event = await service.record_event(shipment_id=shipment_id, request=payload)
    return ApiResponse(
        success=True,
        data=event,
        message=f"Tracking event '{payload.event_code}' recorded successfully",
        correlation_id=get_correlation_id(),
    )


@router.get(
    "/{shipment_id}/timeline",
    response_model=ApiResponse[ShipmentTrackingTimelineResponse],
    status_code=status.HTTP_200_OK,
    summary="Get complete chronological tracking timeline and milestone progress",
)
async def get_tracking_timeline(
    shipment_id: uuid.UUID,
    limit: int = Query(50, ge=1, le=100, description="Max tracking events to return"),
    offset: int = Query(0, ge=0, description="Offset for pagination"),
    current_user: User = Depends(require_permissions("shipments:read")),
    session: AsyncSession = Depends(get_db_session),
    service: TrackingService = Depends(get_tracking_service),
) -> ApiResponse[ShipmentTrackingTimelineResponse]:
    """Retrieves full tracking audit trail, milestones, and delay indicators for a shipment."""
    await _assert_tracking_shipment_access(session, current_user, shipment_id)
    timeline = await service.get_shipment_timeline(shipment_id=shipment_id, limit=limit, offset=offset)
    return ApiResponse(
        success=True,
        data=timeline,
        correlation_id=get_correlation_id(),
    )


@router.get(
    "/{shipment_id}/latest",
    response_model=ApiResponse[Optional[TrackingEventResponse]],
    status_code=status.HTTP_200_OK,
    summary="Get the most recent tracking event or GPS coordinate",
)
async def get_latest_tracking_event(
    shipment_id: uuid.UUID,
    current_user: User = Depends(require_permissions("shipments:read")),
    session: AsyncSession = Depends(get_db_session),
    service: TrackingService = Depends(get_tracking_service),
) -> ApiResponse[Optional[TrackingEventResponse]]:
    """Retrieves the latest physical telemetry event recorded for a shipment."""
    await _assert_tracking_shipment_access(session, current_user, shipment_id)
    latest = await service.get_latest_event(shipment_id=shipment_id)
    return ApiResponse(
        success=True,
        data=latest,
        correlation_id=get_correlation_id(),
    )


@router.patch(
    "/milestones/{milestone_id}",
    response_model=ApiResponse[MilestoneProgressItem],
    status_code=status.HTTP_200_OK,
    summary="Manually update milestone status and completion time",
)
async def update_milestone(
    milestone_id: uuid.UUID,
    payload: MilestoneUpdateRequest,
    current_user: User = Depends(require_permissions("shipments:write")),
    session: AsyncSession = Depends(get_db_session),
    service: TrackingService = Depends(get_tracking_service),
) -> ApiResponse[MilestoneProgressItem]:
    """Updates milestone status (e.g. COMPLETED, DELAYED) and recalculates shipment delivery ETA."""
    ms = (await session.execute(select(ShipmentMilestone).where(ShipmentMilestone.id == milestone_id))).scalar_one_or_none()
    if not ms:
        raise EntityNotFoundException("ShipmentMilestone", str(milestone_id))
    await _assert_tracking_shipment_access(session, current_user, ms.shipment_id)
    updated = await service.update_milestone_status(milestone_id=milestone_id, request=payload)
    return ApiResponse(
        success=True,
        data=updated,
        message=f"Milestone status updated to {payload.status.upper()}",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/{shipment_id}/recalculate-eta",
    response_model=ApiResponse[EtaRecalculationResponse],
    status_code=status.HTTP_200_OK,
    summary="Recalculate dynamic delivery ETA based on milestone progress",
)
async def recalculate_shipment_eta(
    shipment_id: uuid.UUID,
    current_user: User = Depends(require_permissions("shipments:write")),
    session: AsyncSession = Depends(get_db_session),
    service: TrackingService = Depends(get_tracking_service),
) -> ApiResponse[EtaRecalculationResponse]:
    """Performs dynamic ETA projection by calculating milestone delays and updating estimated delivery."""
    await _assert_tracking_shipment_access(session, current_user, shipment_id)
    result = await service.recalculate_eta(shipment_id=shipment_id)
    return ApiResponse(
        success=True,
        data=result,
        correlation_id=get_correlation_id(),
    )
