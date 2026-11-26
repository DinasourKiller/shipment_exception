"""SLA Rules REST API Endpoints."""

import uuid
from typing import List
from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.schemas import ApiResponse
from app.core.logging import get_correlation_id
from app.core.permissions import require_permissions
from app.database.connection import get_db_session
from app.modules.sla.models import SLARule
from app.modules.sla.schemas import SLARuleCreate, SLARuleResponse, SLARuleUpdate

router = APIRouter()


@router.get(
    "",
    response_model=ApiResponse[List[SLARuleResponse]],
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(require_permissions("exceptions:read"))],
    summary="List all SLA policy rules",
    description="Retrieves all configured Service Level Agreement thresholds and penalty rules from PostgreSQL.",
)
async def list_sla_rules(
    session: AsyncSession = Depends(get_db_session),
) -> ApiResponse[List[SLARuleResponse]]:
    rows = (await session.execute(select(SLARule).order_by(SLARule.created_at.desc()))).scalars().all()
    return ApiResponse(
        success=True,
        data=[SLARuleResponse.model_validate(r) for r in rows],
        correlation_id=get_correlation_id(),
    )


@router.post(
    "",
    response_model=ApiResponse[SLARuleResponse],
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_permissions("exceptions:manage"))],
    summary="Create a new SLA policy rule",
    description="Creates a new SLA threshold and penalty configuration record in PostgreSQL.",
)
async def create_sla_rule(
    payload: SLARuleCreate,
    session: AsyncSession = Depends(get_db_session),
) -> ApiResponse[SLARuleResponse]:
    existing = (
        await session.execute(select(SLARule).where(SLARule.rule_code == payload.rule_code))
    ).scalar_one_or_none()
    if existing:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"SLA rule '{payload.rule_code}' already exists.",
        )
    rule = SLARule(
        rule_code=payload.rule_code,
        name=payload.name,
        tier=payload.tier,
        modality=payload.modality,
        pickup_deadline_hours=payload.pickup_deadline_hours,
        delivery_deadline_hours=payload.delivery_deadline_hours,
        grace_period_minutes=payload.grace_period_minutes,
        delay_penalty_per_hour=payload.delay_penalty_per_hour,
        max_penalty_cap=payload.max_penalty_cap,
        target_compliance_pct=payload.target_compliance_pct,
        description=payload.description,
        is_active=payload.is_active,
    )
    session.add(rule)
    await session.commit()
    await session.refresh(rule)
    return ApiResponse(
        success=True,
        data=SLARuleResponse.model_validate(rule),
        message=f"SLA rule '{rule.rule_code}' created successfully.",
        correlation_id=get_correlation_id(),
    )


@router.patch(
    "/{rule_id}",
    response_model=ApiResponse[SLARuleResponse],
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(require_permissions("exceptions:manage"))],
    summary="Update an existing SLA policy rule",
)
async def update_sla_rule(
    rule_id: uuid.UUID,
    payload: SLARuleUpdate,
    session: AsyncSession = Depends(get_db_session),
) -> ApiResponse[SLARuleResponse]:
    rule = (await session.execute(select(SLARule).where(SLARule.id == rule_id))).scalar_one_or_none()
    if not rule:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="SLA rule not found.")
    from app.core.object_safety import safe_setattr_update

    updates = payload.model_dump(exclude_unset=True)
    safe_setattr_update(rule, updates, allowed_fields=updates.keys())
    await session.commit()
    await session.refresh(rule)
    return ApiResponse(
        success=True,
        data=SLARuleResponse.model_validate(rule),
        message="SLA rule updated successfully.",
        correlation_id=get_correlation_id(),
    )


@router.delete(
    "/{rule_id}",
    response_model=ApiResponse[dict],
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(require_permissions("exceptions:manage"))],
    summary="Delete an SLA policy rule",
)
async def delete_sla_rule(
    rule_id: uuid.UUID,
    session: AsyncSession = Depends(get_db_session),
) -> ApiResponse[dict]:
    rule = (await session.execute(select(SLARule).where(SLARule.id == rule_id))).scalar_one_or_none()
    if not rule:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="SLA rule not found.")
    await session.delete(rule)
    await session.commit()
    return ApiResponse(
        success=True,
        data={"deleted_id": str(rule_id)},
        message="SLA rule deleted.",
        correlation_id=get_correlation_id(),
    )
