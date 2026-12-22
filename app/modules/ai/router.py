"""AI Module API Endpoints.

Provides REST endpoints for AI-driven root cause diagnosis, recovery recommendations,
proactive customer communications, and Ollama subsystem health checks.
"""

from typing import List, Optional
import uuid
from fastapi import APIRouter, Depends, Query, status
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.common.schemas import ApiResponse
from app.core.logging import get_correlation_id
from app.core.permissions import require_permissions, require_roles
from app.database.connection import get_db_session
from app.dependencies import get_current_user
from app.modules.ai.schemas import (
    AICustomerCommunicationResponse,
    AIHealthResponse,
    AIRecoveryRecommendationResponse,
    AIRootCauseResponse,
    ChatSessionSummary,
    CommunicationHistoryCreate,
    CommunicationHistoryResponse,
    CSAssistantRequest,
    CSAssistantResponse,
    SupportTicketCreate,
    SupportTicketUpdate,
)
from app.modules.ai.service import AIService
from app.modules.authentication.models import User

router = APIRouter()


def get_ai_service(session: AsyncSession = Depends(get_db_session)) -> AIService:
    """Dependency producing initialized AIService."""
    return AIService(db=session)


@router.get(
    "/health",
    response_model=ApiResponse[AIHealthResponse],
    status_code=status.HTTP_200_OK,
    summary="AI Subsystem Health & Diagnostics",
    description="Inspects local Ollama runtime connectivity and installed model availability.",
)
async def get_ai_health(
    service: AIService = Depends(get_ai_service),
    current_user: User = Depends(require_roles("System Administrator", "Control Tower Analyst")),
) -> ApiResponse[AIHealthResponse]:
    health_data = await service.check_health()
    return ApiResponse(
        success=True,
        data=health_data,
        message="AI subsystem status retrieved successfully.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/root-cause/{exception_id}",
    response_model=ApiResponse[AIRootCauseResponse],
    status_code=status.HTTP_200_OK,
    summary="AI Root Cause Analysis",
    description="Synthesizes incident diagnostics, contributing factors, and severity using Ollama/Gemma 2.",
)
async def analyze_root_cause(
    exception_id: uuid.UUID,
    service: AIService = Depends(get_ai_service),
    current_user: User = Depends(require_permissions("exceptions:manage")),
) -> ApiResponse[AIRootCauseResponse]:
    result = await service.analyze_root_cause(exception_id=exception_id)
    return ApiResponse(
        success=True,
        data=result,
        message="AI root cause analysis completed successfully.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/recommend-recovery/{exception_id}",
    response_model=ApiResponse[AIRecoveryRecommendationResponse],
    status_code=status.HTTP_200_OK,
    summary="AI Tactical Recovery Recommendation",
    description="Recommends optimal recovery action, cost, turnaround time, and risk trade-offs.",
)
async def recommend_recovery(
    exception_id: uuid.UUID,
    service: AIService = Depends(get_ai_service),
    current_user: User = Depends(require_permissions("recovery:request")),
) -> ApiResponse[AIRecoveryRecommendationResponse]:
    result = await service.recommend_recovery(exception_id=exception_id)
    return ApiResponse(
        success=True,
        data=result,
        message="AI recovery recommendation generated successfully.",
        correlation_id=get_correlation_id(),
    )


from pydantic import BaseModel, EmailStr, Field
from typing import Dict, Any, Optional


class SendDiagnosisEmailRequest(BaseModel):
    recipient_email: EmailStr
    subject: Optional[str] = Field(default=None, max_length=200)
    root_cause: Optional[str] = Field(default=None, max_length=2000)
    recommended_solution: str = Field(..., min_length=3, max_length=3000)
    additional_notes: Optional[str] = Field(default=None, max_length=2000)


@router.post(
    "/send-solution-email/{exception_id}",
    response_model=ApiResponse[Dict[str, Any]],
    status_code=status.HTTP_200_OK,
    summary="Email AI Diagnosis & Recovery Solution to Carrier",
    description="Dispatches the forensic root-cause diagnosis and recommended solution to the carrier via Email and records audit history.",
)
async def send_diagnosis_solution_email(
    exception_id: uuid.UUID,
    payload: SendDiagnosisEmailRequest,
    session: AsyncSession = Depends(get_db_session),
    current_user: User = Depends(require_permissions("exceptions:manage")),
) -> ApiResponse[Dict[str, Any]]:
    from app.modules.exceptions.models import ExceptionAction
    from app.modules.exceptions.repository import ExceptionRepository
    from app.modules.notifications.email_service import EmailService
    from app.modules.audit.service import AuditService

    exc_repo = ExceptionRepository(session)
    exc = await exc_repo.get_by_id(exception_id)
    if not exc:
        from app.core.exceptions import EntityNotFoundException
        raise EntityNotFoundException("ShipmentException", exception_id)

    shipment = exc.shipment
    ref_num = getattr(shipment, "tracking_number", None) or getattr(shipment, "external_reference", None) or str(exc.shipment_id)[:8]
    carrier_name = getattr(shipment, "carrier_name", None) or "Assigned Carrier"
    corridor = f"{getattr(shipment, 'origin_city', 'Origin')} -> {getattr(shipment, 'destination_city', 'Destination')}"

    subject = payload.subject or f"[Control Tower Action] Solution for {ref_num}: {exc.title}"
    body = (
        f"Hello {carrier_name} Dispatch Team,\n\n"
        f"Our Control Tower Forensic Investigation has diagnosed the active exception on shipment {ref_num} ({corridor}):\n\n"
        f"Root Cause:\n{payload.root_cause or exc.description or exc.title}\n\n"
        f"Recommended Recovery Solution:\n{payload.recommended_solution}\n\n"
        f"{('Additional Notes:\n' + payload.additional_notes + '\n\n') if payload.additional_notes else ''}"
        f"Please review and respond in the Carrier Portal (Assignment Requests).\n"
    )

    email_svc = EmailService(session)
    dispatch_res = await email_svc.send_direct_email(
        to_email=str(payload.recipient_email),
        subject=subject,
        body=body,
        event_code="DIAGNOSIS_SOLUTION_ADVISORY",
        context={
            "shipmentId": ref_num,
            "carrierName": carrier_name,
            "exceptionTitle": exc.title,
            "severity": exc.severity,
            "corridor": corridor,
        },
    )

    await exc_repo.add_audit_log(
        exception_id=exc.id,
        action=ExceptionAction.COMMENT_ADDED.value,
        actor_id=current_user.id,
        new_state={"emailed_to": str(payload.recipient_email), "email_sent": dispatch_res.get("success", False)},
        comment=f"AI diagnosis solution emailed to {payload.recipient_email}: {payload.recommended_solution[:180]}",
    )

    try:
        await AuditService(session).record_event(
            action="DIAGNOSIS_SOLUTION_EMAILED",
            resource_type="EXCEPTION",
            resource_id=str(exc.id),
            actor_id=current_user.id,
            state_after={"recipient_email": str(payload.recipient_email), "success": dispatch_res.get("success", False)},
        )
    except Exception:
        pass

    await session.commit()
    return ApiResponse(
        success=True,
        data=dispatch_res,
        message=(
            f"Diagnosis solution emailed to {payload.recipient_email}."
            if dispatch_res.get("success")
            else f"Audit logged; SMTP delivery note: {dispatch_res.get('message', 'SMTP not configured')}"
        ),
        correlation_id=get_correlation_id(),
    )


class SolutionPackageRequest(BaseModel):
    excluded_strategies: Optional[list[str]] = None
    carrier_feedback: Optional[str] = Field(default=None, max_length=1000)
    force_regenerate: bool = False


@router.post(
    "/solution-package/{exception_id}",
    response_model=ApiResponse[Dict[str, Any]],
    status_code=status.HTTP_200_OK,
    summary="AI Solution & Alternative Proposal Package",
    description="Analyzes the exception and generates a primary solution, estimated cost, and an alternative option.",
)
async def generate_solution_package(
    exception_id: uuid.UUID,
    payload: Optional[SolutionPackageRequest] = None,
    session: AsyncSession = Depends(get_db_session),
    service: AIService = Depends(get_ai_service),
    current_user: User = Depends(require_permissions("exceptions:read")),
) -> ApiResponse[Dict[str, Any]]:
    from sqlalchemy import select
    from app.core.object_auth import assert_shipment_access
    from app.modules.exceptions.models import ShipmentException
    from app.modules.shipments.models import Shipment
    exc = (await session.execute(select(ShipmentException).where(ShipmentException.id == exception_id))).scalar_one_or_none()
    if exc and exc.shipment_id:
        shp = (await session.execute(select(Shipment).where(Shipment.id == exc.shipment_id))).scalar_one_or_none()
        if shp:
            await assert_shipment_access(session, current_user, shp)
    result = await service.generate_solution_package(
        exception_id=exception_id,
        excluded_strategies=payload.excluded_strategies if payload else None,
        carrier_feedback=payload.carrier_feedback if payload else None,
        force_regenerate=payload.force_regenerate if payload else False,
    )
    return ApiResponse(
        success=True,
        data=result,
        message="AI solution & alternative proposal package generated.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/draft-communication/{exception_id}",
    response_model=ApiResponse[AICustomerCommunicationResponse],
    status_code=status.HTTP_200_OK,
    summary="AI Proactive Customer Communication",
    description="Drafts empathetic, transparent customer advisory email.",
)
async def draft_customer_communication(
    exception_id: uuid.UUID,
    service: AIService = Depends(get_ai_service),
    current_user: User = Depends(require_permissions("exceptions:manage")),
) -> ApiResponse[AICustomerCommunicationResponse]:
    result = await service.draft_customer_communication(exception_id=exception_id)
    return ApiResponse(
        success=True,
        data=result,
        message="Customer advisory communication drafted successfully.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/cs-assistant",
    response_model=ApiResponse[CSAssistantResponse],
    status_code=status.HTTP_200_OK,
    summary="Customer Service AI Support Assistant",
    description="Answers shipment/exception/ETA questions and drafts tone-adjusted customer responses using live PostgreSQL context.",
)
async def cs_support_assistant(
    payload: CSAssistantRequest,
    service: AIService = Depends(get_ai_service),
    current_user: User = Depends(require_permissions("exceptions:read")),
) -> ApiResponse[CSAssistantResponse]:
    result = await service.answer_cs_query(payload, current_user=current_user)
    return ApiResponse(
        success=True,
        data=result,
        message="AI Support Assistant response generated.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/cs-assistant/stream",
    status_code=status.HTTP_200_OK,
    summary="Streaming Customer Service AI Support Assistant (SSE)",
    description="Streams AI assistant responses token-by-token over Server-Sent Events using live PostgreSQL context.",
)
async def cs_support_assistant_stream(
    payload: CSAssistantRequest,
    service: AIService = Depends(get_ai_service),
    current_user: User = Depends(require_permissions("exceptions:read")),
) -> StreamingResponse:
    return StreamingResponse(
        service.stream_cs_query(payload, current_user=current_user),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.get(
    "/communication-history",
    response_model=ApiResponse[List[CommunicationHistoryResponse]],
    status_code=status.HTTP_200_OK,
    summary="List user-wise communication and AI support history",
)
async def list_communication_history(
    search: Optional[str] = Query(default=None, max_length=200),
    limit: int = Query(default=100, ge=1, le=200),
    service: AIService = Depends(get_ai_service),
    current_user: User = Depends(get_current_user),
) -> ApiResponse[List[CommunicationHistoryResponse]]:
    rows = await service.list_user_communication_history(
        user_id=current_user.id,
        search=search,
        limit=limit,
    )
    return ApiResponse(
        success=True,
        data=[CommunicationHistoryResponse.model_validate(r) for r in rows],
        message="User communication history retrieved.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/communication-history",
    response_model=ApiResponse[CommunicationHistoryResponse],
    status_code=status.HTTP_201_CREATED,
    summary="Persist a user-wise communication entry",
)
async def create_communication_history(
    payload: CommunicationHistoryCreate,
    service: AIService = Depends(get_ai_service),
    current_user: User = Depends(get_current_user),
) -> ApiResponse[CommunicationHistoryResponse]:
    saved = await service.create_user_communication_history(
        current_user=current_user,
        payload=payload,
    )
    return ApiResponse(
        success=True,
        data=CommunicationHistoryResponse.model_validate(saved),
        message="Communication history recorded.",
        correlation_id=get_correlation_id(),
    )


@router.get(
    "/chat-sessions",
    response_model=ApiResponse[List[ChatSessionSummary]],
    status_code=status.HTTP_200_OK,
    summary="List active AI chat sessions from the last 7 days",
)
async def list_chat_sessions(
    service: AIService = Depends(get_ai_service),
    current_user: User = Depends(get_current_user),
) -> ApiResponse[List[ChatSessionSummary]]:
    sessions = await service.list_user_chat_sessions(user_id=current_user.id)
    return ApiResponse(
        success=True,
        data=sessions,
        message="Active chat sessions retrieved.",
        correlation_id=get_correlation_id(),
    )


@router.get(
    "/chat-sessions/{session_id}",
    response_model=ApiResponse[List[CommunicationHistoryResponse]],
    status_code=status.HTTP_200_OK,
    summary="Get messages for a specific active chat session",
)
async def get_chat_session_messages(
    session_id: str,
    service: AIService = Depends(get_ai_service),
    current_user: User = Depends(get_current_user),
) -> ApiResponse[List[CommunicationHistoryResponse]]:
    rows = await service.get_user_chat_session_messages(
        user_id=current_user.id,
        session_id=session_id,
    )
    return ApiResponse(
        success=True,
        data=[CommunicationHistoryResponse.model_validate(r) for r in rows],
        message="Chat session messages retrieved.",
        correlation_id=get_correlation_id(),
    )


@router.get(
    "/support-tickets",
    response_model=ApiResponse[List[CommunicationHistoryResponse]],
    status_code=status.HTTP_200_OK,
    summary="List customer support tickets (all for CS/Operators, own for Customers)",
)
async def list_support_tickets(
    limit: int = Query(default=100, ge=1, le=200),
    service: AIService = Depends(get_ai_service),
    current_user: User = Depends(get_current_user),
) -> ApiResponse[List[CommunicationHistoryResponse]]:
    rows = await service.list_support_tickets(current_user=current_user, limit=limit)
    return ApiResponse(
        success=True,
        data=[CommunicationHistoryResponse.model_validate(r) for r in rows],
        message="Support tickets retrieved.",
        correlation_id=get_correlation_id(),
    )


@router.post(
    "/support-tickets",
    response_model=ApiResponse[CommunicationHistoryResponse],
    status_code=status.HTTP_201_CREATED,
    summary="Create a new customer support ticket",
)
async def create_support_ticket(
    payload: SupportTicketCreate,
    service: AIService = Depends(get_ai_service),
    current_user: User = Depends(get_current_user),
) -> ApiResponse[CommunicationHistoryResponse]:
    saved = await service.create_support_ticket(current_user=current_user, payload=payload)
    return ApiResponse(
        success=True,
        data=CommunicationHistoryResponse.model_validate(saved),
        message="Support ticket submitted successfully.",
        correlation_id=get_correlation_id(),
    )


@router.patch(
    "/support-tickets/{ticket_id}",
    response_model=ApiResponse[CommunicationHistoryResponse],
    status_code=status.HTTP_200_OK,
    summary="Update support ticket status or resolution note",
)
async def update_support_ticket(
    ticket_id: uuid.UUID,
    payload: SupportTicketUpdate,
    service: AIService = Depends(get_ai_service),
    current_user: User = Depends(get_current_user),
) -> ApiResponse[CommunicationHistoryResponse]:
    updated = await service.update_support_ticket(
        current_user=current_user,
        ticket_id=ticket_id,
        payload=payload,
    )
    return ApiResponse(
        success=True,
        data=CommunicationHistoryResponse.model_validate(updated),
        message="Support ticket updated.",
        correlation_id=get_correlation_id(),
    )
