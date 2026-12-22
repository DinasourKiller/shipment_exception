"""Fleet Resources REST API Endpoints."""

import uuid
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.schemas import ApiResponse
from app.core.logging import get_correlation_id
from app.core.object_auth import (
    _carrier_matches,
    assert_resource_access,
    get_carrier_identity_tokens,
    get_user_roles_set,
    is_global_operator,
)
from app.core.permissions import require_permissions, require_roles
from app.database.connection import get_db_session
from app.modules.authentication.models import User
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
    summary="List all fleet vehicles and drivers",
    description="Retrieves registered fleet vehicles and drivers from PostgreSQL with object-level carrier scoping.",
)
async def list_resources(
    type: Optional[str] = Query(None, description="Filter by type (Vehicle or Driver)"),
    status_filter: Optional[str] = Query(None, alias="status", description="Filter by status (Active, Maintenance, Inactive)"),
    limit: int = Query(500, ge=1, le=1000, description="Maximum number of resources to return"),
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst", "Carrier", "Warehouse Supervisor")),
) -> ApiResponse[List[FleetResourceResponse]]:
    stmt = select(FleetResource).order_by(FleetResource.created_at.desc())
    if type and type.upper() != "ALL":
        stmt = stmt.where(FleetResource.type == type)
    if status_filter and status_filter.upper() != "ALL":
        stmt = stmt.where(FleetResource.status == status_filter)
    rows = (await session.execute(stmt.limit(limit))).scalars().all()
    roles = await get_user_roles_set(session, current_user.id)
    if not is_global_operator(roles) and "Carrier" in roles:
        tokens = await get_carrier_identity_tokens(session, current_user)
        rows = [
            r for r in rows
            if _carrier_matches(
                tokens,
                r.carrier_name,
                r.carrier_id,
                r.model if r.type == "Carrier" else None,
                r.resource_code if r.type == "Carrier" else None,
            )
        ]
    user_rows = []
    carrier_rows = [r for r in rows if r.type == "Carrier"]
    if carrier_rows:
        candidate_emails = sorted({
            (r.plate_number or "").strip().lower()
            for r in carrier_rows
            if (r.plate_number or "").strip()
        })
        candidate_names = sorted({
            (r.carrier_name or r.model or "").strip().lower()
            for r in carrier_rows
            if (r.carrier_name or r.model or "").strip()
        })
        user_filters = []
        if candidate_emails:
            user_filters.append(func.lower(User.email).in_(candidate_emails))
        for cname in candidate_names:
            user_filters.append(func.lower(User.full_name) == cname)
            user_filters.append(func.lower(User.full_name).startswith(f"{cname} (", autoescape=True))
        if user_filters:
            user_rows = (
                await session.execute(
                    select(User.email, User.full_name, User.is_active).where(or_(*user_filters))
                )
            ).all()

    response_items: List[FleetResourceResponse] = []
    for r in rows:
        item = FleetResourceResponse.model_validate(r)
        if r.type == "Carrier":
            c_email = (r.plate_number or "").strip().lower()
            c_name = (r.carrier_name or r.model or "").strip().lower()
            matched = None
            for u_email, u_name, u_active in user_rows:
                ue = (u_email or "").strip().lower()
                un = (u_name or "").strip().lower()
                if (c_email and ue == c_email) or (c_name and (un == c_name or un.startswith(f"{c_name} ("))):
                    matched = (u_email, u_active)
                    break
            item.has_login = matched is not None
            item.login_active = bool(matched[1]) if matched else False
        response_items.append(item)

    return ApiResponse(
        success=True,
        data=response_items,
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
    current_user: User = Depends(require_permissions("resources:allocate")),
) -> ApiResponse[FleetResourceResponse]:
    from app.core.object_auth import get_carrier_identity_tokens, get_user_roles_set, is_global_operator
    roles = await get_user_roles_set(session, current_user.id, current_user)
    carrier_id_val = payload.carrier_id
    carrier_name_val = payload.carrier_name
    if not is_global_operator(roles) and "Carrier" in roles:
        if payload.type == "Carrier":
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Carriers cannot register new Carrier organizations.")
        tokens = await get_carrier_identity_tokens(session, current_user)
        if carrier_name_val and carrier_name_val.strip().lower() not in tokens:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Cannot create fleet resources under another carrier organization.")
        if not carrier_name_val:
            carrier_name_val = current_user.full_name or current_user.email
    if payload.type == "Driver":
        driver_email = (payload.capacity or "").strip() or (payload.plate_number or "").strip()
        if not driver_email or "@" not in driver_email or "." not in driver_email.split("@")[-1]:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Driver email is mandatory (provide a valid email address in capacity).",
            )
    existing = (
        await session.execute(select(FleetResource).where(FleetResource.resource_code == payload.resource_code))
    ).scalar_one_or_none()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Resource with code '{payload.resource_code}' already exists.",
        )
    resource = FleetResource(
        resource_code=payload.resource_code,
        type=payload.type,
        category=payload.category,
        model=payload.model,
        plate_number=payload.plate_number,
        carrier_id=carrier_id_val,
        carrier_name=carrier_name_val,
        capacity=payload.capacity,
        status=payload.status,
        current_location=payload.current_location,
        assigned_driver=payload.assigned_driver,
    )
    session.add(resource)
    await session.flush()
    try:
        from app.modules.audit.service import AuditService

        await AuditService(session).record_event(
            action="CARRIER_CREATED" if resource.type == "Carrier" else "FLEET_RESOURCE_CREATED",
            resource_type="CARRIER" if resource.type == "Carrier" else "FLEET_RESOURCE",
            resource_id=str(resource.resource_code or resource.id),
            actor_id=current_user.id,
            actor_email=current_user.email,
            state_after={
                "resource_code": resource.resource_code,
                "type": resource.type,
                "carrier_name": resource.carrier_name,
                "category": resource.category,
                "email": resource.plate_number if resource.type == "Carrier" else None,
                "status": resource.status,
            },
        )
    except Exception:
        pass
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
    summary="Update fleet resource status or assignment",
)
async def update_resource(
    resource_id: uuid.UUID,
    payload: FleetResourceUpdate,
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_permissions("resources:allocate")),
) -> ApiResponse[FleetResourceResponse]:
    resource = (
        await session.execute(select(FleetResource).where(FleetResource.id == resource_id))
    ).scalar_one_or_none()
    if not resource:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Fleet resource not found.")
    await assert_resource_access(session, current_user, resource)
    from app.core.object_safety import safe_setattr_update

    old_snapshot = {
        "resource_code": resource.resource_code,
        "type": resource.type,
        "carrier_name": resource.carrier_name,
        "category": resource.category,
        "plate_number": resource.plate_number,
        "status": resource.status,
    }
    updates = payload.model_dump(exclude_unset=True)
    old_carrier_email = (resource.plate_number or "").strip().lower() if resource.type == "Carrier" else None
    new_carrier_email = (updates.get("plate_number") or "").strip().lower() if resource.type == "Carrier" and "plate_number" in updates else None

    # Sync linked Carrier primary login email if changed in Carrier Management
    if resource.type == "Carrier" and new_carrier_email and new_carrier_email != old_carrier_email:
        conflict = (await session.execute(select(User).where(User.email == new_carrier_email))).scalar_one_or_none()
        if conflict:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Email '{new_carrier_email}' is already associated with another user account.",
            )
        from sqlalchemy import or_
        conds = []
        if old_carrier_email:
            conds.append(User.email == old_carrier_email)
        if resource.carrier_name:
            conds.append(User.full_name.ilike(f"{resource.carrier_name.strip()} (%"))
        if conds:
            linked_users = (await session.execute(select(User).where(or_(*conds)))).scalars().all()
            for u in linked_users:
                prev_email = u.email
                u.email = new_carrier_email
                try:
                    from app.modules.audit.service import AuditService
                    await AuditService(session).record_event(
                        action="CARRIER_PRIMARY_EMAIL_UPDATED",
                        resource_type="USER",
                        resource_id=str(u.id),
                        actor_id=current_user.id,
                        state_before={"email": prev_email},
                        state_after={"email": new_carrier_email},
                    )
                except Exception:
                    pass
                try:
                    from app.modules.notifications.email_service import EmailService
                    await EmailService(session).send_direct_email(
                        to_email=new_carrier_email,
                        subject="[Account Security] Primary Login Email Updated",
                        body=f"Hello {u.full_name},\n\nYour Carrier primary login email was updated from {prev_email} to {new_carrier_email} by {current_user.full_name or current_user.email}.\nPlease use {new_carrier_email} for future logins.",
                        event_code="ACCOUNT_EMAIL_UPDATED",
                    )
                except Exception:
                    pass

    safe_setattr_update(resource, updates, allowed_fields=updates.keys())

    # Sync linked Carrier user active status when a Carrier resource is activated/deactivated
    if resource.type == "Carrier" and "status" in updates:
        target_active = str(updates["status"]).strip().lower() == "active"
        from sqlalchemy import or_
        conditions = []
        if resource.plate_number:
            conditions.append(User.email == resource.plate_number.strip().lower())
        if resource.carrier_name:
            conditions.append(User.full_name.ilike(f"{resource.carrier_name.strip()} (%"))
        if conditions:
            linked_users = (
                await session.execute(select(User).where(or_(*conditions)))
            ).scalars().all()
            for u in linked_users:
                u.is_active = target_active

    try:
        from app.modules.audit.service import AuditService

        new_snapshot = {
            "resource_code": resource.resource_code,
            "type": resource.type,
            "carrier_name": resource.carrier_name,
            "category": resource.category,
            "plate_number": resource.plate_number,
            "status": resource.status,
        }
        await AuditService(session).record_event(
            action="CARRIER_UPDATED" if resource.type == "Carrier" else "FLEET_RESOURCE_UPDATED",
            resource_type="CARRIER" if resource.type == "Carrier" else "FLEET_RESOURCE",
            resource_id=str(resource.resource_code or resource.id),
            actor_id=current_user.id,
            actor_email=current_user.email,
            state_before=old_snapshot,
            state_after=new_snapshot,
        )
    except Exception:
        pass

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
    summary="Remove a fleet resource",
)
async def delete_resource(
    resource_id: uuid.UUID,
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_permissions("resources:allocate")),
) -> ApiResponse[dict]:
    resource = (
        await session.execute(select(FleetResource).where(FleetResource.id == resource_id))
    ).scalar_one_or_none()
    if not resource:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Fleet resource not found.")
    await assert_resource_access(session, current_user, resource)
    deleted_snapshot = {
        "resource_code": resource.resource_code,
        "type": resource.type,
        "carrier_name": resource.carrier_name,
        "status": resource.status,
    }
    try:
        from app.modules.audit.service import AuditService

        await AuditService(session).record_event(
            action="CARRIER_DELETED" if resource.type == "Carrier" else "FLEET_RESOURCE_DELETED",
            resource_type="CARRIER" if resource.type == "Carrier" else "FLEET_RESOURCE",
            resource_id=str(resource.resource_code or resource.id),
            actor_id=current_user.id,
            actor_email=current_user.email,
            state_before=deleted_snapshot,
        )
    except Exception:
        pass
    await session.delete(resource)
    await session.commit()
    return ApiResponse(
        success=True,
        data={"deleted_id": str(resource_id)},
        message="Fleet resource removed.",
        correlation_id=get_correlation_id(),
    )
