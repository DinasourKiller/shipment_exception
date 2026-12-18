"""Intelligence Orchestration, Feedback, Model Registry & Monitoring API Endpoints."""

from typing import Any, Dict, List
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.schemas import ApiResponse
from app.core.logging import get_correlation_id
from app.core.object_auth import get_user_roles_set
from app.core.permissions import require_roles
from app.database.connection import get_db_session
from app.dependencies import get_current_user
from app.modules.authentication.models import User
from app.modules.intelligence.models import MLModelRegistry
from app.modules.intelligence.orchestrator import ExceptionIntelligenceOrchestrator
from app.modules.intelligence.schemas import AnalysisFeedbackRequest, StructuredExceptionAnalysis

router = APIRouter()


@router.post(
    "/analyze/{exception_id}",
    response_model=ApiResponse[StructuredExceptionAnalysis],
    status_code=status.HTTP_200_OK,
    summary="Run full predictive, regional, CBR & TOPSIS exception intelligence pipeline",
)
async def run_intelligence_analysis(
    exception_id: uuid.UUID,
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst", "Carrier")),
) -> ApiResponse[StructuredExceptionAnalysis]:
    roles = await get_user_roles_set(session, current_user.id)
    carrier_scope = None
    if "Carrier" in roles and "System Administrator" not in roles and "Control Tower Analyst" not in roles:
        carrier_scope = getattr(current_user, "carrier_code", None)
    user_prefs = {
        "preferred_country": getattr(current_user, "preferred_country", None),
        "preferred_currency": getattr(current_user, "preferred_currency", None),
        "preferred_timezone": getattr(current_user, "preferred_timezone", None),
        "preferred_locale": getattr(current_user, "preferred_locale", None),
        "unit_system": getattr(current_user, "unit_system", None),
    }
    try:
        res = await ExceptionIntelligenceOrchestrator(session).analyze_exception(
            exception_id,
            user_prefs=user_prefs,
            carrier_scope=carrier_scope,
        )
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail=str(exc))
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc))
    return ApiResponse(success=True, data=res, correlation_id=get_correlation_id())


@router.post(
    "/feedback/{exception_id}",
    response_model=ApiResponse[Dict[str, Any]],
    status_code=status.HTTP_201_CREATED,
    summary="Submit verified root-cause confirmation, rejection reason, and actual outcome feedback",
)
async def submit_analysis_feedback(
    exception_id: uuid.UUID,
    payload: AnalysisFeedbackRequest,
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst", "Carrier")),
) -> ApiResponse[Dict[str, Any]]:
    roles = await get_user_roles_set(session, current_user.id)
    fb = await ExceptionIntelligenceOrchestrator(session).submit_feedback(
        exception_id,
        payload,
        user_id=current_user.id,
        user_role=", ".join(sorted(roles)) or "Operator",
    )
    return ApiResponse(
        success=True,
        data={"id": str(fb.id), "exception_id": str(fb.exception_id), "outcome_verified": fb.outcome_verified},
        message="Analysis feedback recorded.",
        correlation_id=get_correlation_id(),
    )


@router.get("/models", response_model=ApiResponse[List[Dict[str, Any]]], status_code=status.HTTP_200_OK)
async def list_registered_models(
    limit: int = Query(100, ge=1, le=500),
    session: AsyncSession = Depends(get_db_session),
    _: User = Depends(require_roles("System Administrator", "Control Tower Analyst")),
) -> ApiResponse[List[Dict[str, Any]]]:
    rows = (await session.execute(select(MLModelRegistry).order_by(MLModelRegistry.created_at.desc()).limit(limit))).scalars().all()
    data = [
        {
            "id": str(m.id),
            "model_name": m.model_name,
            "model_type": m.model_type,
            "model_version": m.model_version,
            "lifecycle_status": m.lifecycle_status,
            "approval_status": m.approval_status,
            "evaluation_metrics": m.evaluation_metrics,
        }
        for m in rows
    ]
    return ApiResponse(success=True, data=data, correlation_id=get_correlation_id())


@router.post("/models/{model_id}/activate", response_model=ApiResponse[Dict[str, Any]], status_code=status.HTTP_200_OK)
async def activate_validated_model(
    model_id: uuid.UUID,
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_roles("System Administrator")),
) -> ApiResponse[Dict[str, Any]]:
    model = (await session.execute(select(MLModelRegistry).where(MLModelRegistry.id == model_id))).scalar_one_or_none()
    if not model:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Model not found.")
    if model.lifecycle_status not in {"VALIDATED", "ACTIVE"}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Model must be VALIDATED before activation (current status: {model.lifecycle_status}).",
        )
    model.lifecycle_status = "ACTIVE"
    model.approval_status = "APPROVED"
    model.approved_by = str(current_user.id)
    await session.commit()
    return ApiResponse(
        success=True,
        data={"id": str(model.id), "lifecycle_status": model.lifecycle_status, "approval_status": model.approval_status},
        message=f"Model {model.model_name} ({model.model_version}) activated.",
        correlation_id=get_correlation_id(),
    )


@router.get("/dataset-readiness", response_model=ApiResponse[Dict[str, Any]], status_code=status.HTTP_200_OK)
async def get_dataset_readiness(
    session: AsyncSession = Depends(get_db_session),
    _: User = Depends(require_roles("System Administrator", "Control Tower Analyst")),
) -> ApiResponse[Dict[str, Any]]:
    data = await ExceptionIntelligenceOrchestrator(session).get_dataset_readiness()
    return ApiResponse(success=True, data=data, correlation_id=get_correlation_id())


@router.get("/metrics", response_model=ApiResponse[Dict[str, Any]], status_code=status.HTTP_200_OK)
async def get_intelligence_metrics(
    _: User = Depends(require_roles("System Administrator", "Control Tower Analyst")),
) -> ApiResponse[Dict[str, Any]]:
    return ApiResponse(
        success=True,
        data=ExceptionIntelligenceOrchestrator.get_runtime_metrics(),
        correlation_id=get_correlation_id(),
    )
