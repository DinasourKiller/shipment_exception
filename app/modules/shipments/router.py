"""Shipment Management API Endpoints.

Provides REST endpoints for querying, filtering, Mendix ingestion,
and status transitions, protected by granular RBAC permissions.
"""

import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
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


def _interpolate_curve(lat1: float, lng1: float, lat2: float, lng2: float, steps: int = 18) -> List[List[float]]:
    """Generate a smooth geodesic-like curved arc between two coordinates as an offline fallback."""
    pts: List[List[float]] = []
    dlat = lat2 - lat1
    dlng = lng2 - lng1
    dist = (dlat ** 2 + dlng ** 2) ** 0.5
    curve_offset = min(dist * 0.08, 1.2)
    for i in range(steps + 1):
        t = i / steps
        # Quadratic Bezier arc perpendicular to segment
        perp_lat = -dlng / (dist or 1.0)
        perp_lng = dlat / (dist or 1.0)
        arc = 4 * t * (1 - t) * curve_offset
        pts.append([round(lat1 + dlat * t + perp_lat * arc, 6), round(lng1 + dlng * t + perp_lng * arc, 6)])
    return pts


@router.get(
    "/{shipment_id}/route-path",
    response_model=ApiResponse[Dict[str, Any]],
    status_code=status.HTTP_200_OK,
    summary="Get smooth route path, breadcrumbs, and progress for a shipment",
)
async def get_shipment_route_path(
    shipment_id: uuid.UUID,
    session: AsyncSession = Depends(get_db_session),
    service: ShipmentService = Depends(get_shipment_service),
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst", "Carrier", "Warehouse Supervisor", "Customer Service", "Customer")),
) -> ApiResponse[Dict[str, Any]]:
    import httpx
    from sqlalchemy import select as sa_select
    from app.integrations.geo.adapter import GeocodingAdapter
    from app.modules.tracking.models import TrackingEvent

    shipment = await service.get_shipment_by_id(shipment_id)
    await assert_shipment_access(session, current_user, shipment)

    meta = shipment.raw_metadata or {}
    orig_resolved = GeocodingAdapter.resolve_city_coords(shipment.origin_city)
    dest_resolved = GeocodingAdapter.resolve_city_coords(shipment.destination_city)

    orig_lat = float(orig_resolved[0]) if orig_resolved else float(meta.get("origin_lat") or 20.5937)
    orig_lng = float(orig_resolved[1]) if orig_resolved else float(meta.get("origin_lng") or 78.9629)
    dest_lat = float(dest_resolved[0]) if dest_resolved else float(meta.get("dest_lat") or orig_lat)
    dest_lng = float(dest_resolved[1]) if dest_resolved else float(meta.get("dest_lng") or orig_lng)

    evt_stmt = (
        sa_select(TrackingEvent)
        .where(TrackingEvent.shipment_id == shipment_id)
        .order_by(TrackingEvent.event_timestamp.asc())
    )
    events = (await session.execute(evt_stmt)).scalars().all()
    breadcrumbs: List[Dict[str, Any]] = []
    for ev in events:
        if ev.latitude is not None and ev.longitude is not None:
            breadcrumbs.append({
                "lat": float(ev.latitude),
                "lng": float(ev.longitude),
                "location": getattr(ev, "location_name", None) or getattr(ev, "location_city", None) or "",
                "status": getattr(ev, "event_code", None) or getattr(ev, "event_type", None) or "PING",
                "timestamp": ev.event_timestamp.isoformat() if ev.event_timestamp else None,
            })

    cur_lat = meta.get("lat")
    cur_lng = meta.get("lng")
    if cur_lat is not None and cur_lng is not None:
        cur_lat, cur_lng = float(cur_lat), float(cur_lng)
    elif breadcrumbs:
        cur_lat, cur_lng = breadcrumbs[-1]["lat"], breadcrumbs[-1]["lng"]
    else:
        cur_lat = (orig_lat + dest_lat) / 2.0
        cur_lng = (orig_lng + dest_lng) / 2.0

    completed_path: List[List[float]] = [[orig_lat, orig_lng]]
    for b in breadcrumbs:
        completed_path.append([b["lat"], b["lng"]])
    if len(completed_path) == 1 or (abs(completed_path[-1][0] - cur_lat) > 0.001 or abs(completed_path[-1][1] - cur_lng) > 0.001):
        completed_path.append([cur_lat, cur_lng])

    # Smooth remaining route: try OSRM road geometry with fast timeout, fallback to smooth curve
    remaining_path: List[List[float]] = []
    route_source = "CURVED_CORRIDOR"
    try:
        osrm_url = (
            f"https://router.project-osrm.org/route/v1/driving/"
            f"{cur_lng},{cur_lat};{dest_lng},{dest_lat}?overview=full&geometries=geojson"
        )
        async with httpx.AsyncClient(timeout=1.8) as client:
            resp = await client.get(osrm_url)
            if resp.status_code == 200:
                payload = resp.json()
                routes = payload.get("routes") or []
                if routes and routes[0].get("geometry", {}).get("coordinates"):
                    coords = routes[0]["geometry"]["coordinates"]
                    remaining_path = [[round(float(c[1]), 6), round(float(c[0]), 6)] for c in coords]
                    route_source = "OSRM_ROAD_NETWORK"
    except Exception:
        pass

    if not remaining_path:
        remaining_path = _interpolate_curve(cur_lat, cur_lng, dest_lat, dest_lng, steps=20)

    total_km = GeocodingAdapter.haversine_km(orig_lat, orig_lng, dest_lat, dest_lng) * 1.18
    rem_km = GeocodingAdapter.haversine_km(cur_lat, cur_lng, dest_lat, dest_lng) * 1.18
    comp_km = max(0.0, total_km - rem_km)
    progress_pct = round(min(100.0, max(0.0, (comp_km / total_km) * 100.0)), 1) if total_km > 0.5 else 50.0

    return ApiResponse(
        success=True,
        data={
            "shipment_id": str(shipment.id),
            "tracking_number": shipment.tracking_number or shipment.external_reference or shipment.order_number,
            "carrier_name": shipment.carrier_name,
            "carrier_code": shipment.carrier_code,
            "status": shipment.status,
            "transport_mode": shipment.transport_mode,
            "origin": {"city": shipment.origin_city, "lat": orig_lat, "lng": orig_lng},
            "destination": {"city": shipment.destination_city, "lat": dest_lat, "lng": dest_lng},
            "current": {
                "lat": cur_lat,
                "lng": cur_lng,
                "speed_mph": meta.get("speed_mph"),
                "driver_name": meta.get("driver_name"),
                "temperature_celsius": meta.get("temperature_celsius"),
            },
            "completed_path": completed_path,
            "remaining_path": remaining_path,
            "breadcrumbs": breadcrumbs,
            "distance_km": round(total_km, 1),
            "completed_km": round(comp_km, 1),
            "remaining_km": round(rem_km, 1),
            "progress_pct": progress_pct,
            "route_source": route_source,
            "estimated_delivery_at": (
                (getattr(shipment, "estimated_delivery", None) or getattr(shipment, "estimated_delivery_at", None)).isoformat()
                if (getattr(shipment, "estimated_delivery", None) or getattr(shipment, "estimated_delivery_at", None))
                else None
            ),
        },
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
