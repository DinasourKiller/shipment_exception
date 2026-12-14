"""FastAPI Router for Carrier Operational Schedules with strict Carrier Isolation."""

import uuid
from typing import List, Optional

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.schemas import ApiResponse
from app.core.exceptions import EntityNotFoundException, ForbiddenException
from app.core.logging import get_correlation_id
from app.core.object_auth import (
    _carrier_matches,
    assert_shipment_access,
    get_carrier_identity_tokens,
    get_user_roles_set,
    is_global_operator,
)
from app.core.permissions import require_roles
from app.database.connection import get_db_session
from app.dependencies import get_current_user
from app.modules.audit.service import AuditService
from app.modules.authentication.models import User
from app.modules.schedules.models import CarrierSchedule
from app.modules.schedules.schemas import (
    ScheduleCreateRequest,
    ScheduleResponse,
    ScheduleUpdateRequest,
)
from app.modules.shipments.repository import ShipmentRepository

router = APIRouter(prefix="/schedules", tags=["Carrier Schedules"])


@router.get("", response_model=ApiResponse[List[ScheduleResponse]])
async def list_schedules(
    shipment_id: Optional[uuid.UUID] = Query(None),
    exception_id: Optional[uuid.UUID] = Query(None),
    status_filter: Optional[str] = Query(None, alias="status"),
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst", "Carrier", "Warehouse Supervisor")),
) -> ApiResponse[List[ScheduleResponse]]:
    roles = await get_user_roles_set(session, current_user.id)
    stmt = select(CarrierSchedule).order_by(CarrierSchedule.schedule_date.asc(), CarrierSchedule.start_time.asc())
    if shipment_id:
        stmt = stmt.where(CarrierSchedule.shipment_id == shipment_id)
    if exception_id:
        stmt = stmt.where(CarrierSchedule.exception_id == exception_id)
    if status_filter:
        stmt = stmt.where(CarrierSchedule.status == status_filter.upper())

    rows = (await session.execute(stmt)).scalars().all()
    if not is_global_operator(roles) and "Carrier" in roles:
        tokens = await get_carrier_identity_tokens(session, current_user)
        rows = [r for r in rows if _carrier_matches(tokens, r.carrier_code)]

    return ApiResponse(
        success=True,
        data=[ScheduleResponse.model_validate(r) for r in rows],
        correlation_id=get_correlation_id(),
    )


@router.post("", response_model=ApiResponse[ScheduleResponse], status_code=status.HTTP_201_CREATED)
async def create_schedule(
    payload: ScheduleCreateRequest,
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst", "Carrier")),
) -> ApiResponse[ScheduleResponse]:
    ship_repo = ShipmentRepository(session)
    shipment = await ship_repo.get_by_id(payload.shipment_id)
    if not shipment:
        raise EntityNotFoundException("Shipment", payload.shipment_id)
    await assert_shipment_access(session, current_user, shipment)

    roles = await get_user_roles_set(session, current_user.id)
    role_label = ", ".join(sorted(roles)) or "User"

    schedule = CarrierSchedule(
        id=uuid.uuid4(),
        carrier_code=(shipment.carrier_code or "UNASSIGNED").strip().upper(),
        shipment_id=shipment.id,
        exception_id=payload.exception_id,
        schedule_date=payload.schedule_date,
        start_time=payload.start_time.strip(),
        expected_completion_time=payload.expected_completion_time.strip(),
        activity_type=payload.activity_type.strip(),
        assigned_user_id=current_user.id,
        assigned_person_name=payload.assigned_person_name.strip(),
        description=payload.description,
        instructions=payload.instructions,
        status="SCHEDULED",
        remarks=payload.remarks,
        created_by_id=current_user.id,
        created_by_name=current_user.full_name or current_user.email,
        created_by_role=role_label,
    )
    session.add(schedule)
    await session.flush()

    await AuditService(session).record_event(
        action="CARRIER_SCHEDULE_CREATED",
        resource_type="CARRIER_SCHEDULE",
        resource_id=str(schedule.id),
        actor_id=current_user.id,
        state_after={
            "shipment_id": str(schedule.shipment_id),
            "exception_id": str(schedule.exception_id) if schedule.exception_id else None,
            "activity_type": schedule.activity_type,
            "schedule_date": schedule.schedule_date.isoformat(),
            "status": schedule.status,
            "actor_name": schedule.created_by_name,
            "actor_role": role_label,
        },
    )
    await session.commit()
    await session.refresh(schedule)
    return ApiResponse(
        success=True,
        data=ScheduleResponse.model_validate(schedule),
        message="Operational activity scheduled.",
        correlation_id=get_correlation_id(),
    )


@router.patch("/{schedule_id}", response_model=ApiResponse[ScheduleResponse])
async def update_schedule(
    schedule_id: uuid.UUID,
    payload: ScheduleUpdateRequest,
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst", "Carrier")),
) -> ApiResponse[ScheduleResponse]:
    schedule = (await session.execute(select(CarrierSchedule).where(CarrierSchedule.id == schedule_id))).scalar_one_or_none()
    if not schedule:
        raise EntityNotFoundException("CarrierSchedule", schedule_id)

    roles = await get_user_roles_set(session, current_user.id)
    if not is_global_operator(roles) and "Carrier" in roles:
        tokens = await get_carrier_identity_tokens(session, current_user)
        if not _carrier_matches(tokens, schedule.carrier_code):
            raise ForbiddenException("Access denied: schedule belongs to another carrier organization.")

    prev_status = schedule.status
    data = payload.model_dump(exclude_unset=True)
    allowed_schedule_transitions = {
        "SCHEDULED": {"IN_PROGRESS", "COMPLETED", "CANCELLED"},
        "IN_PROGRESS": {"COMPLETED", "CANCELLED"},
        "COMPLETED": set(),
        "CANCELLED": set(),
    }
    if "status" in data and data["status"] != prev_status:
        new_st = str(data["status"]).upper()
        if new_st not in allowed_schedule_transitions.get(prev_status, set()):
            from app.core.exceptions import ValidationException
            raise ValidationException(f"Invalid schedule transition: '{prev_status}' -> '{new_st}'.")
        data["status"] = new_st
    from app.core.object_safety import safe_setattr_update
    safe_setattr_update(schedule, data, allowed_fields={"schedule_date", "start_time", "expected_completion_time", "activity_type", "assigned_person_name", "description", "status", "remarks"})
    await session.flush()

    await AuditService(session).record_event(
        action="CARRIER_SCHEDULE_UPDATED",
        resource_type="CARRIER_SCHEDULE",
        resource_id=str(schedule.id),
        actor_id=current_user.id,
        state_before={"status": prev_status},
        state_after={"status": schedule.status, "remarks": schedule.remarks},
    )
    await session.commit()
    await session.refresh(schedule)
    return ApiResponse(
        success=True,
        data=ScheduleResponse.model_validate(schedule),
        message=f"Schedule updated to {schedule.status}.",
        correlation_id=get_correlation_id(),
    )
