"""SLA Rules & RAG Extraction Pydantic Schemas."""

import uuid
from datetime import datetime
from typing import List, Optional
from pydantic import BaseModel, ConfigDict, Field


class SLARuleBaseFields(BaseModel):
    tier: str = Field(default="Tier 1 Strategic", max_length=64)
    modality: str = Field(default="All", max_length=32)
    priority: str = Field(default="MEDIUM", max_length=32, description="CRITICAL | HIGH | MEDIUM | LOW")
    fleet_type: str = Field(default="All", max_length=32, description="Ground | Air | Water | All")
    cargo_category: str = Field(default="Normal", max_length=64, description="Cooling Chamber | Normal | Cold-Chain | Hazardous | Fragile")
    carrier_code: Optional[str] = Field(default=None, max_length=64)
    carrier_name: Optional[str] = Field(default=None, max_length=200)
    customer_tier: Optional[str] = Field(default="Standard", max_length=64)
    customer_expectations: Optional[str] = None
    pickup_deadline_hours: float = Field(default=2.0, ge=0)
    delivery_deadline_hours: float = Field(default=24.0, ge=0)
    grace_period_minutes: int = Field(default=30, ge=0)
    delay_penalty_per_hour: float = Field(default=500.0, ge=0)
    max_penalty_cap: float = Field(default=10000.0, ge=0)
    target_compliance_pct: float = Field(default=98.0, ge=0, le=100)
    description: Optional[str] = None
    source_document: Optional[str] = Field(default=None, max_length=255)
    rag_extracted: bool = False
    is_active: bool = True
    contractual_currency: Optional[str] = Field(default="USD", max_length=8)
    applicable_countries: Optional[List[str]] = Field(default_factory=list)
    version: int = Field(default=1, ge=1)
    approval_status: str = Field(default="APPROVED", max_length=32)
    approved_by: Optional[str] = None
    approved_at: Optional[datetime] = None
    effective_from: Optional[datetime] = None
    effective_to: Optional[datetime] = None


class SLARuleCreate(SLARuleBaseFields):
    model_config = ConfigDict(extra="forbid")

    rule_code: str = Field(..., min_length=1, max_length=64, description="Unique SLA rule code (e.g. SLA-RULE-01)")
    name: str = Field(..., min_length=1, max_length=200)


class SLARuleUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Optional[str] = Field(default=None, max_length=200)
    tier: Optional[str] = Field(default=None, max_length=64)
    modality: Optional[str] = Field(default=None, max_length=32)
    priority: Optional[str] = Field(default=None, max_length=32)
    fleet_type: Optional[str] = Field(default=None, max_length=32)
    cargo_category: Optional[str] = Field(default=None, max_length=64)
    carrier_code: Optional[str] = Field(default=None, max_length=64)
    carrier_name: Optional[str] = Field(default=None, max_length=200)
    customer_tier: Optional[str] = Field(default=None, max_length=64)
    customer_expectations: Optional[str] = None
    pickup_deadline_hours: Optional[float] = Field(default=None, ge=0)
    delivery_deadline_hours: Optional[float] = Field(default=None, ge=0)
    grace_period_minutes: Optional[int] = Field(default=None, ge=0)
    delay_penalty_per_hour: Optional[float] = Field(default=None, ge=0)
    max_penalty_cap: Optional[float] = Field(default=None, ge=0)
    target_compliance_pct: Optional[float] = Field(default=None, ge=0, le=100)
    description: Optional[str] = None
    source_document: Optional[str] = Field(default=None, max_length=255)
    rag_extracted: Optional[bool] = None
    is_active: Optional[bool] = None


class SLARuleResponse(SLARuleBaseFields):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    rule_code: str
    name: str
    created_at: datetime
    updated_at: datetime


class SLARuleBatchCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rules: List[SLARuleCreate] = Field(..., min_length=1, max_length=50)


class SLARagCandidate(BaseModel):
    rule_code: str
    name: str
    priority: str
    fleet_type: str
    cargo_category: str
    customer_tier: str = "Standard"
    customer_expectations: Optional[str] = None
    pickup_deadline_hours: float
    delivery_deadline_hours: float
    grace_period_minutes: int
    delay_penalty_per_hour: float
    max_penalty_cap: float
    contractual_currency: str = "INR"
    target_compliance_pct: float
    description: Optional[str] = None


class SLARagExtractResponse(BaseModel):
    document_name: str
    document_id: Optional[str] = None
    selected_modes: List[str]
    chunks_indexed: int
    embedding_model: str
    llm_model: str
    provider: str
    rules: List[SLARagCandidate]


class SLARagAskRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    question: str = Field(..., min_length=2, max_length=1000)
    carrier_code: Optional[str] = Field(default=None, max_length=64)
    selected_modes: Optional[List[str]] = None


class SLARagAskResponse(BaseModel):
    answer: str
    sources: List[str]
    embedding_model: str
    llm_model: str
