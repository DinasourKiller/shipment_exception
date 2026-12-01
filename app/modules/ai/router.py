"""AI Module API Endpoints.

Provides REST endpoints for AI-driven root cause diagnosis, recovery recommendations,
proactive customer communications, and Ollama subsystem health checks.
"""

from typing import List, Optional
import uuid
from fastapi import APIRouter, Depends, Query, status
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
