"""Pydantic schemas for AI-powered Root Cause, Recovery, and Customer Communication."""

from datetime import datetime
from typing import Any, Dict, List, Optional
import uuid
from pydantic import BaseModel, ConfigDict, Field

from app.modules.recovery.models import RecoveryStrategy


class AIRootCauseResponse(BaseModel):
    """Structured AI output for root cause synthesis."""
    model_config = ConfigDict(from_attributes=True)

    exception_id: uuid.UUID = Field(..., description="ID of evaluated shipment exception")
    synthesized_cause: str = Field(..., description="Clear diagnostic explanation of why exception occurred")
    contributing_factors: List[str] = Field(default_factory=list, description="List of primary and secondary factors")
    severity_assessment: str = Field(..., description="Risk and severity evaluation (LOW, MEDIUM, HIGH, CRITICAL)")
    confidence_score: float = Field(..., ge=0.0, le=1.0, description="Confidence rating between 0.0 and 1.0")
    provider: str = Field(..., description="Model / inference provider that produced analysis")
    generated_at: datetime = Field(default_factory=datetime.utcnow, description="Generation timestamp")

    # High-fidelity operational fields for UI consumption and interoperability
    root_cause: Optional[str] = Field(default=None, description="Direct root cause summary alias")
    telemetry_evidence: Optional[str] = Field(default=None, description="Detailed telemetry and sensor evidence log")
    suggested_playbook: Optional[str] = Field(default=None, description="Assigned standard resolution playbook")
    carrier_fault_attribution: Optional[str] = Field(default=None, description="Contractual liability & SLA clause verdict")


class AIRecoveryRecommendationResponse(BaseModel):
    """Structured AI output for tactical recovery proposal."""
    model_config = ConfigDict(from_attributes=True)

    exception_id: uuid.UUID = Field(..., description="ID of evaluated shipment exception")
    recommended_strategy: RecoveryStrategy = Field(..., description="Optimal tactical recovery strategy")
    suggested_action_type: str = Field(..., description="Action category (e.g. VEHICLE_REPLACEMENT, CROSS_DOCK)")
    rationale: str = Field(..., description="Operational justification for recommended action")
    estimated_cost_usd: float = Field(..., ge=0.0, description="Projected recovery cost")
    estimated_turnaround_hours: float = Field(..., ge=0.0, description="Estimated time to complete recovery")
    risk_tradeoffs: List[str] = Field(default_factory=list, description="Identified risk trade-offs")
    confidence_score: float = Field(..., ge=0.0, le=1.0, description="Confidence rating")
    alternative_strategy: Optional[RecoveryStrategy] = Field(default=None, description="Context-aware secondary recovery strategy")
    alternative_summary: Optional[str] = Field(default=None, description="Summary of secondary recovery option")
    alternative_cost_usd: Optional[float] = Field(default=None, ge=0.0, description="Estimated cost of secondary option")
    alternative_turnaround_hours: Optional[float] = Field(default=None, ge=0.0, description="Estimated hours for secondary option")
    route_options: List[Dict[str, Any]] = Field(default_factory=list, description="Proposed alternative route options for carrier selection")
    provider: str = Field(..., description="Inference engine provider")
    generated_at: datetime = Field(default_factory=datetime.utcnow, description="Generation timestamp")


class AICustomerCommunicationResponse(BaseModel):
    """Structured AI output for proactive customer notification draft."""
    model_config = ConfigDict(from_attributes=True)

    exception_id: uuid.UUID = Field(..., description="ID of evaluated shipment exception")
    customer_email: str = Field(..., description="Recipient email address")
    customer_name: str = Field(..., description="Customer / recipient name")
    email_subject: str = Field(..., description="Polished, transparent email subject line")
    email_body: str = Field(..., description="Empathetic, clear status explanation and mitigation steps")
    tone: str = Field(default="Empathetic & Professional", description="Communication tone")
    estimated_delay_hours: Optional[float] = Field(default=None, description="Projected delay in hours")
    provider: str = Field(..., description="Inference engine provider")
    generated_at: datetime = Field(default_factory=datetime.utcnow, description="Generation timestamp")


class AIHealthResponse(BaseModel):
    """AI Subsystem health and connectivity state."""
    status: str = Field(..., description="online, degraded, or offline")
    model_configured: str = Field(..., description="Configured model name (e.g. gemma2:2b)")
    model_available: bool = Field(default=False, description="Whether configured model is downloaded locally")
    installed_models: List[str] = Field(default_factory=list, description="List of local models in Ollama")
    active_provider: str = Field(..., description="ollama or deterministic_fallback")


class CSAssistantRequest(BaseModel):
    """Request payload for Customer Service AI Support Assistant."""
    question: str = Field(..., min_length=1, max_length=2000)
    shipment_ref: Optional[str] = Field(default=None, max_length=120)
    tone: str = Field(default="Empathetic", max_length=32)
    mode: str = Field(default="chat", description="chat, draft, or summary")
    session_id: Optional[str] = Field(default=None, max_length=64)
    session_title: Optional[str] = Field(default=None, max_length=160)


class CSAssistantResponse(BaseModel):
    """Response payload from Customer Service AI Support Assistant."""
    reply: str
    suggested_response: Optional[str] = None
    shipment_summary: Optional[str] = None
    provider: str
    from_cache: bool = False
    session_id: Optional[str] = None


class CommunicationHistoryCreate(BaseModel):
    """Payload for persisting a user-scoped communication entry."""
    model_config = ConfigDict(extra="forbid")

    channel: str = Field(default="EMAIL", max_length=32)
    shipment_ref: Optional[str] = Field(default=None, max_length=120)
    recipient: Optional[str] = Field(default=None, max_length=255)
    question_or_subject: str = Field(..., min_length=1, max_length=500)
    response_or_content: str = Field(..., min_length=1, max_length=5000)
    tone: Optional[str] = Field(default=None, max_length=32)
    status: str = Field(default="SENT", max_length=32)


class CommunicationHistoryResponse(BaseModel):
    """User-scoped communication history entry."""
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    user_id: uuid.UUID
    user_email: Optional[str] = None
    session_id: Optional[str] = None
    session_title: Optional[str] = None
    channel: str
    shipment_ref: Optional[str] = None
    recipient: Optional[str] = None
    question_or_subject: str
    response_or_content: str
    tone: Optional[str] = None
    provider: Optional[str] = None
    from_cache: bool = False
    status: str
    created_at: datetime


class ChatSessionSummary(BaseModel):
    """Active or expired chat session metadata (7-day active TTL)."""
    session_id: str
    title: str
    message_count: int
    last_message_at: datetime
    expires_at: datetime
    is_expired: bool = False
    days_remaining: int = 7


class SupportTicketCreate(BaseModel):
    """Request to submit a Customer Support ticket/query."""
    subject: str = Field(..., min_length=2, max_length=250)
    category: str = Field(default="General Inquiry", max_length=120)
    shipment_ref: Optional[str] = Field(default=None, max_length=120)
    message: Optional[str] = Field(default="", max_length=4000)


class SupportTicketUpdate(BaseModel):
    """Request to update Support Ticket status or resolution note."""
    status: str = Field(..., min_length=2, max_length=32)
    resolution_note: Optional[str] = Field(default=None, max_length=2000)
