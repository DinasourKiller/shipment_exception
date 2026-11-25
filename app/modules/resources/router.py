"""Fleet Resources REST API Endpoints."""

import uuid
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.schemas import ApiResponse
from app.core.logging import get_correlation_id
from app.core.permissions import require_permissions
from app.database.connection import get_db_session
from app.modules.resources.models import FleetResource
from app.modules.resources.schemas import (
    FleetResourceCreate,
    FleetResourceResponse,
    FleetResourceUpdate,
)

router = APIRouter()


@router.get(
    "",
    response_model=ApiResponse[List[FleetResourceResponse]],
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(require_permissions("shipments:read"))],
    summary="List all fleet vehicles and drivers",
    description="Retrieves all registered fleet vehicles and drivers from PostgreSQL with optional type and status filters.",
)
async def list_resources(
    type: Optional[str] = Query(None, description="Filter by type (Vehicle or Driver)"),
    status_filter: Optional[str] = Query(None, alias="status", description="Filter by status (Active, Maintenance, Inactive)"),
    session: AsyncSession = Depends(get_db_session),
) -> ApiResponse[List[FleetResourceResponse]]:
    stmt = select(FleetResource).order_by(FleetResource.created_at.desc())
    if type and type.upper() != "ALL":
        stmt = stmt.where(FleetResource.type == type)
    if status_filter and status_filter.upper() != "ALL":
        stmt = stmt.where(FleetResource.status == status_filter)
    rows = (await session.execute(stmt)).scalars().all()
    return ApiResponse(
        success=True,
        data=[FleetResourceResponse.model_validate(r) for r in rows],
        correlation_id=get_correlation_id(),
    )


@router.post(
    "",
    response_model=ApiResponse[FleetResourceResponse],
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_permissions("resources:allocate"))],
    summary="Register a new fleet vehicle or driver",
    description="Persists a new fleet vehicle or transport driver asset into PostgreSQL.",
)
async def create_resource(
    payload: FleetResourceCreate,
    session: AsyncSession = Depends(get_db_session),
) -> ApiResponse[FleetResourceResponse]:
    existing = (
        await session.execute(select(FleetResource).where(FleetResource.resource_code == payload.resource_code))
    ).scalar_one_or_none()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Resource with code '{payload.resource_code}' already exists.",
        )
    resource = FleetResource(**payload.model_dump())
    session.add(resource)
    await session.commit()
    await session.refresh(resource)
    return ApiResponse(
        success=True,
        data=FleetResourceResponse.model_validate(resource),
        message=f"Fleet resource '{resource.resource_code}' registered successfully.",
        correlation_id=get_correlation_id(),
    )


@router.patch(
    "/{resource_id}",
    response_model=ApiResponse[FleetResourceResponse],
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(require_permissions("resources:allocate"))],
    summary="Update fleet resource status or assignment",
)
async def update_resource(
    resource_id: uuid.UUID,
    payload: FleetResourceUpdate,
    session: AsyncSession = Depends(get_db_session),
) -> ApiResponse[FleetResourceResponse]:
    resource = (
        await session.execute(select(FleetResource).where(FleetResource.id == resource_id))
    ).scalar_one_or_none()
    if not resource:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Fleet resource not found.")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(resource, k, v)
    await session.commit()
    await session.refresh(resource)
    return ApiResponse(
        success=True,
        data=FleetResourceResponse.model_validate(resource),
        message="Fleet resource updated.",
        correlation_id=get_correlation_id(),
    )


@router.delete(
    "/{resource_id}",
    response_model=ApiResponse[dict],
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(require_permissions("resources:allocate"))],
    summary="Remove a fleet resource",
)
async def delete_resource(
    resource_id: uuid.UUID,
    session: AsyncSession = Depends(get_db_session),
) -> ApiResponse[dict]:
    resource = (
        await session.execute(select(FleetResource).where(FleetResource.id == resource_id))
    ).scalar_one_or_none()
    if not resource:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Fleet resource not found.")
    await session.delete(resource)
    await session.commit()
    return ApiResponse(
        success=True,
        data={"deleted_id": str(resource_id)},
        message="Fleet resource removed.",
        correlation_id=get_correlation_id(),
    )
