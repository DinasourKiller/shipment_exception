"""SLA Rules & RAG Extraction REST API Endpoints."""

import asyncio
import json
import uuid
from typing import List, Optional
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, UploadFile, status
from fastapi.responses import StreamingResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.schemas import ApiResponse
from app.core.file_security import save_isolated_upload, validate_uploaded_file
from app.core.logging import get_correlation_id, get_logger
from app.core.object_auth import (
    _carrier_matches,
    get_carrier_identity_tokens,
    get_user_roles_set,
    is_global_operator,
)
from app.core.permissions import require_permissions, require_roles
from app.database.connection import AsyncSessionLocal, get_db_session
from app.modules.authentication.models import User
from app.modules.documents.models import EntityDocument
from app.modules.sla.models import SLARule
from app.modules.sla.rag_service import SLARagService, normalize_selected_modes
from app.modules.sla.schemas import (
    SLARagAskRequest,
    SLARagAskResponse,
    SLARagExtractResponse,
    SLARuleBatchCreateRequest,
    SLARuleCreate,
    SLARuleResponse,
    SLARuleUpdate,
)

logger = get_logger("control_tower.modules.sla.router")
router = APIRouter()


@router.get(
    "",
    response_model=ApiResponse[List[SLARuleResponse]],
    status_code=status.HTTP_200_OK,
    summary="List all SLA policy rules",
    description="Retrieves configured Service Level Agreement thresholds by priority, transport mode, category, customer, and carrier.",
)
async def list_sla_rules(
    priority: Optional[str] = Query(None),
    fleet_type: Optional[str] = Query(None),
    cargo_category: Optional[str] = Query(None),
    carrier_code: Optional[str] = Query(None),
    limit: int = Query(200, ge=1, le=1000),
    current_user: User = Depends(require_permissions("exceptions:read")),
    session: AsyncSession = Depends(get_db_session),
) -> ApiResponse[List[SLARuleResponse]]:
    stmt = select(SLARule)
    if priority:
        stmt = stmt.where(SLARule.priority == priority.upper())
    if fleet_type:
        stmt = stmt.where(SLARule.fleet_type == fleet_type)
    if cargo_category:
        stmt = stmt.where(SLARule.cargo_category == cargo_category)
    if carrier_code:
        stmt = stmt.where(SLARule.carrier_code == carrier_code)
    rows = (await session.execute(stmt.order_by(SLARule.created_at.desc()).limit(limit))).scalars().all()
    roles = await get_user_roles_set(session, current_user.id)
    if not is_global_operator(roles) and "Carrier" in roles:
        tokens = await get_carrier_identity_tokens(session, current_user)
        rows = [
            r for r in rows
            if (not r.carrier_code and not r.carrier_name)
            or _carrier_matches(tokens, r.carrier_name, r.carrier_code)
        ]
    return ApiResponse(
        success=True,
        data=[SLARuleResponse.model_validate(r) for r in rows],
        correlation_id=get_correlation_id(),
    )


@router.get(
    "/resolve",
    response_model=ApiResponse[Optional[SLARuleResponse]],
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(require_permissions("shipments:read"))],
    summary="Resolve best matching SLA rule for shipment parameters",
)
async def resolve_sla_rule(
    priority: str = Query("MEDIUM"),
    fleet_type: str = Query("Ground"),
    cargo_category: str = Query("Normal"),
    carrier_code: Optional[str] = Query(None),
    customer_tier: Optional[str] = Query(None),
    session: AsyncSession = Depends(get_db_session),
) -> ApiResponse[Optional[SLARuleResponse]]:
    from datetime import datetime, timezone

    now_utc = datetime.now(timezone.utc)
    rows = (
        await session.execute(
            select(SLARule).where(
                SLARule.is_active.is_(True),
                SLARule.approval_status == "APPROVED",
            )
        )
    ).scalars().all()
    rows = [
        r for r in rows
        if (r.effective_from is None or r.effective_from <= now_utc)
        and (r.effective_to is None or r.effective_to >= now_utc)
    ]
    prio_u = priority.strip().upper()
    mode_norm = normalize_selected_modes([fleet_type])[0] if fleet_type.lower() != "all" else "All"
    cat_l = cargo_category.strip().lower()
    cc_l = (carrier_code or "").strip().lower()
    ct_l = (customer_tier or "").strip().lower()

    best_rule = None
    best_score = -1
    for r in rows:
        score = 0
        if cc_l and (r.carrier_code or "").strip().lower() == cc_l:
            score += 16
        elif not r.carrier_code:
            score += 2
        if (r.priority or "").upper() == prio_u:
            score += 8
        if (r.fleet_type or "") == mode_norm or (r.modality or "") == mode_norm:
            score += 4
        elif (r.fleet_type or "All") == "All":
            score += 1
        if (r.cargo_category or "").strip().lower() == cat_l:
            score += 4
        if ct_l and (r.customer_tier or "").strip().lower() == ct_l:
            score += 2
        if score > best_score:
            best_score = score
            best_rule = r

    return ApiResponse(
        success=True,
        data=SLARuleResponse.model_validate(best_rule) if best_rule else None,
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/extract-rag",
    response_model=ApiResponse[SLARagExtractResponse],
    status_code=status.HTTP_200_OK,
    summary="Extract SLA rules from an uploaded agreement using local RAG (qwen3-embedding:0.6b + gemma2:2b)",
)
async def extract_sla_via_rag(
    file: UploadFile = File(...),
    selected_modes: str = Form("Ground", description="Comma-separated transport modes: Ground, Air, Water"),
    carrier_code: Optional[str] = Form(None),
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst")),
    session: AsyncSession = Depends(get_db_session),
) -> ApiResponse[SLARagExtractResponse]:
    content = await file.read()
    modes = normalize_selected_modes([selected_modes])
    rag = SLARagService(session)
    result = await rag.extract_from_document(
        filename=file.filename or "sla_agreement.txt",
        content_bytes=content,
        selected_modes=modes,
        carrier_code=carrier_code,
    )

    doc_id_str: Optional[str] = None
    try:
        safe_name, ext = validate_uploaded_file(
            file.filename or "sla_agreement.pdf",
            content,
            allowed_extensions=(".pdf", ".docx", ".txt", ".md", ".csv"),
        )
        stored_path = save_isolated_upload(content, ext)
        doc = EntityDocument(
            entity_type="carrier",
            entity_id=(carrier_code or "PENDING").strip(),
            document_type="SLA",
            original_filename=safe_name,
            content_type=file.content_type or "application/octet-stream",
            file_size=len(content),
            storage_path=str(stored_path),
            status="Active",
            uploaded_by_user_id=str(current_user.id),
            uploaded_by_name=current_user.full_name or current_user.email,
        )
        session.add(doc)
        await session.commit()
        await session.refresh(doc)
        doc_id_str = str(doc.id)
    except Exception as doc_err:
        logger.warning("Failed to persist SLA EntityDocument metadata: %s", doc_err)
        await session.rollback()
        doc_id_str = None

    return ApiResponse(
        success=True,
        data=SLARagExtractResponse(**result, document_id=doc_id_str),
        message=f"Extracted {len(result['rules'])} SLA condition(s) scoped to {', '.join(modes)}.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/extract-rag/stream",
    status_code=status.HTTP_200_OK,
    summary="Extract SLA rules from an uploaded agreement with live SSE progress updates",
)
async def extract_sla_via_rag_stream(
    file: UploadFile = File(...),
    selected_modes: str = Form("Ground", description="Comma-separated transport modes: Ground, Air, Water"),
    carrier_code: Optional[str] = Form(None),
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst")),
) -> StreamingResponse:
    content = await file.read()
    filename = file.filename or "sla_agreement.txt"
    content_type = file.content_type or "application/octet-stream"
    modes = normalize_selected_modes([selected_modes])
    user_id_str = str(current_user.id)
    user_name = current_user.full_name or current_user.email

    async def event_generator():
        queue: asyncio.Queue = asyncio.Queue()

        async def _progress(step_idx: int, pct: int, title: str, detail: str) -> None:
            await queue.put({
                "type": "progress",
                "step": step_idx,
                "progress": pct,
                "title": title,
                "detail": detail,
            })

        async def _runner() -> None:
            try:
                async with AsyncSessionLocal() as stream_session:
                    rag = SLARagService(stream_session)
                    result = await rag.extract_from_document(
                        filename=filename,
                        content_bytes=content,
                        selected_modes=modes,
                        carrier_code=carrier_code,
                        on_progress=_progress,
                    )

                    doc_id_str: Optional[str] = None
                    try:
                        safe_name, ext = validate_uploaded_file(
                            filename or "sla_agreement.pdf",
                            content,
                            allowed_extensions=(".pdf", ".docx", ".txt", ".md", ".csv"),
                        )
                        stored_path = save_isolated_upload(content, ext)
                        doc = EntityDocument(
                            entity_type="carrier",
                            entity_id=(carrier_code or "PENDING").strip(),
                            document_type="SLA",
                            original_filename=safe_name,
                            content_type=content_type,
                            file_size=len(content),
                            storage_path=str(stored_path),
                            status="Active",
                            uploaded_by_user_id=user_id_str,
                            uploaded_by_name=user_name,
                        )
                        stream_session.add(doc)
                        await stream_session.commit()
                        await stream_session.refresh(doc)
                        doc_id_str = str(doc.id)
                    except Exception as doc_err:
                        logger.warning("Failed to persist streamed SLA EntityDocument metadata: %s", doc_err)
                        await stream_session.rollback()
                        doc_id_str = None

                payload = SLARagExtractResponse(**result, document_id=doc_id_str).model_dump(mode="json")
                await queue.put({
                    "type": "done",
                    "progress": 100,
                    "data": payload,
                    "message": f"Extracted {len(result['rules'])} SLA condition(s) scoped to {', '.join(modes)}.",
                })
            except Exception as exc:
                detail = getattr(exc, "detail", None) or getattr(exc, "message", None) or str(exc)
                await queue.put({"type": "error", "message": str(detail)})
            finally:
                await queue.put(None)

        task = asyncio.create_task(_runner())
        try:
            while True:
                evt = await queue.get()
                if evt is None:
                    break
                yield f"data: {json.dumps(evt, ensure_ascii=False)}\n\n"
        finally:
            if not task.done():
                task.cancel()

    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.post(
    "/ask-rag",
    response_model=ApiResponse[SLARagAskResponse],
    status_code=status.HTTP_200_OK,
    dependencies=[Depends(require_permissions("exceptions:read"))],
    summary="Ask natural-language questions against indexed SLA agreements",
)
async def ask_sla_rag(
    payload: SLARagAskRequest,
    session: AsyncSession = Depends(get_db_session),
) -> ApiResponse[SLARagAskResponse]:
    rag = SLARagService(session)
    res = await rag.ask_sla_question(
        question=payload.question,
        carrier_code=payload.carrier_code,
        selected_modes=payload.selected_modes,
    )
    return ApiResponse(
        success=True,
        data=SLARagAskResponse(**res),
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/batch",
    response_model=ApiResponse[List[SLARuleResponse]],
    status_code=status.HTTP_201_CREATED,
    summary="Batch-create SLA rules (e.g. during Carrier onboarding)",
)
async def batch_create_sla_rules(
    payload: SLARuleBatchCreateRequest,
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst")),
    session: AsyncSession = Depends(get_db_session),
) -> ApiResponse[List[SLARuleResponse]]:
    created: List[SLARule] = []
    for item in payload.rules:
        code = item.rule_code
        existing = (
            await session.execute(select(SLARule).where(SLARule.rule_code == code))
        ).scalar_one_or_none()
        if existing:
            code = f"{code[:55]}-{uuid.uuid4().hex[:6].upper()}"
        is_rag_draft = bool(item.rag_extracted) and (item.approval_status or "").upper() != "APPROVED"
        rule = SLARule(
            rule_code=code,
            name=item.name,
            tier=item.tier,
            modality=item.fleet_type if item.fleet_type in ("Ground", "Air", "Water") else item.modality,
            priority=item.priority.upper(),
            fleet_type=item.fleet_type,
            cargo_category=item.cargo_category,
            carrier_code=item.carrier_code,
            carrier_name=item.carrier_name,
            customer_tier=item.customer_tier,
            customer_expectations=item.customer_expectations,
            pickup_deadline_hours=item.pickup_deadline_hours,
            delivery_deadline_hours=item.delivery_deadline_hours,
            grace_period_minutes=item.grace_period_minutes,
            delay_penalty_per_hour=item.delay_penalty_per_hour,
            max_penalty_cap=item.max_penalty_cap,
            target_compliance_pct=item.target_compliance_pct,
            description=item.description,
            source_document=item.source_document,
            rag_extracted=item.rag_extracted,
            contractual_currency=(item.contractual_currency or "USD").upper(),
            applicable_countries=item.applicable_countries or [],
            version=item.version or 1,
            approval_status="DRAFT" if is_rag_draft else (item.approval_status or "APPROVED").upper(),
            is_active=False if is_rag_draft else item.is_active,
        )
        session.add(rule)
        created.append(rule)
    await session.commit()
    for r in created:
        await session.refresh(r)
    return ApiResponse(
        success=True,
        data=[SLARuleResponse.model_validate(r) for r in created],
        message=f"Saved {len(created)} SLA rule(s) successfully.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/{rule_id}/approve",
    response_model=ApiResponse[SLARuleResponse],
    status_code=status.HTTP_200_OK,
    summary="Approve a draft SLA rule (UC-05 human review gate)",
)
async def approve_sla_rule(
    rule_id: uuid.UUID,
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst")),
    session: AsyncSession = Depends(get_db_session),
) -> ApiResponse[SLARuleResponse]:
    from datetime import datetime, timezone

    rule = (
        await session.execute(select(SLARule).where(SLARule.id == rule_id))
    ).scalar_one_or_none()
    if not rule:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"SLA rule '{rule_id}' not found.",
        )
    rule.approval_status = "APPROVED"
    rule.is_active = True
    rule.approved_by = str(current_user.id)
    rule.approved_at = datetime.now(timezone.utc)
    await session.commit()
    await session.refresh(rule)
    return ApiResponse(
        success=True,
        data=SLARuleResponse.model_validate(rule),
        message=f"SLA rule '{rule.rule_code}' approved and activated.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "",
    response_model=ApiResponse[SLARuleResponse],
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_roles("System Administrator"))],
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
    is_rag_draft = bool(payload.rag_extracted) and (getattr(payload, "approval_status", None) or "").upper() != "APPROVED"
    rule = SLARule(
        rule_code=payload.rule_code,
        name=payload.name,
        tier=payload.tier,
        modality=payload.fleet_type if payload.fleet_type in ("Ground", "Air", "Water") else payload.modality,
        priority=payload.priority.upper(),
        fleet_type=payload.fleet_type,
        cargo_category=payload.cargo_category,
        carrier_code=payload.carrier_code,
        carrier_name=payload.carrier_name,
        customer_tier=payload.customer_tier,
        customer_expectations=payload.customer_expectations,
        pickup_deadline_hours=payload.pickup_deadline_hours,
        delivery_deadline_hours=payload.delivery_deadline_hours,
        grace_period_minutes=payload.grace_period_minutes,
        delay_penalty_per_hour=payload.delay_penalty_per_hour,
        max_penalty_cap=payload.max_penalty_cap,
        target_compliance_pct=payload.target_compliance_pct,
        description=payload.description,
        source_document=payload.source_document,
        rag_extracted=payload.rag_extracted,
        approval_status="DRAFT" if is_rag_draft else "APPROVED",
        is_active=False if is_rag_draft else payload.is_active,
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


_ALLOWED_SLA_UPDATE_FIELDS = frozenset({
    "name",
    "tier",
    "modality",
    "priority",
    "fleet_type",
    "cargo_category",
    "carrier_code",
    "carrier_name",
    "customer_tier",
    "customer_expectations",
    "pickup_deadline_hours",
    "delivery_deadline_hours",
    "grace_period_minutes",
    "delay_penalty_per_hour",
    "max_penalty_cap",
    "target_compliance_pct",
    "description",
    "is_active",
    "contractual_currency",
    "applicable_countries",
    "approval_status",
    "effective_from",
    "effective_to",
})


@router.patch(
    "/{rule_id}",
    response_model=ApiResponse[SLARuleResponse],
    status_code=status.HTTP_200_OK,
    summary="Update an existing SLA policy rule",
)
async def update_sla_rule(
    rule_id: uuid.UUID,
    payload: SLARuleUpdate,
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst")),
    session: AsyncSession = Depends(get_db_session),
) -> ApiResponse[SLARuleResponse]:
    from datetime import datetime, timezone
    from app.core.object_safety import safe_setattr_update

    rule = (await session.execute(select(SLARule).where(SLARule.id == rule_id))).scalar_one_or_none()
    if not rule:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="SLA rule not found.")

    updates = payload.model_dump(exclude_unset=True)
    if "priority" in updates and updates["priority"]:
        updates["priority"] = str(updates["priority"]).strip().upper()
    if "contractual_currency" in updates and updates["contractual_currency"]:
        updates["contractual_currency"] = str(updates["contractual_currency"]).strip().upper()
    if "approval_status" in updates and updates["approval_status"]:
        status_u = str(updates["approval_status"]).strip().upper()
        updates["approval_status"] = status_u
        if status_u == "APPROVED":
            rule.approved_by = str(current_user.id)
            rule.approved_at = datetime.now(timezone.utc)

    safe_setattr_update(rule, updates, allowed_fields=_ALLOWED_SLA_UPDATE_FIELDS)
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
    dependencies=[Depends(require_roles("System Administrator", "Control Tower Analyst"))],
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
