"""SLA Rules Pydantic Schemas."""

import uuid
from datetime import datetime
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field


class SLARuleCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    rule_code: str = Field(..., min_length=1, max_length=64, description="Unique SLA rule code (e.g. SLA-RULE-01)")
    name: str = Field(..., min_length=1, max_length=200)
    tier: str = Field(default="Tier 1 Strategic", max_length=64)
    modality: str = Field(default="All", max_length=32)
    pickup_deadline_hours: float = Field(default=2.0, ge=0)
    delivery_deadline_hours: float = Field(default=24.0, ge=0)
    grace_period_minutes: int = Field(default=30, ge=0)
    delay_penalty_per_hour: float = Field(default=500.0, ge=0)
    max_penalty_cap: float = Field(default=10000.0, ge=0)
    target_compliance_pct: float = Field(default=98.0, ge=0, le=100)
    description: Optional[str] = None
    is_active: bool = True


class SLARuleUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: Optional[str] = Field(default=None, max_length=200)
    tier: Optional[str] = Field(default=None, max_length=64)
    modality: Optional[str] = Field(default=None, max_length=32)
    pickup_deadline_hours: Optional[float] = Field(default=None, ge=0)
    delivery_deadline_hours: Optional[float] = Field(default=None, ge=0)
    grace_period_minutes: Optional[int] = Field(default=None, ge=0)
    delay_penalty_per_hour: Optional[float] = Field(default=None, ge=0)
    max_penalty_cap: Optional[float] = Field(default=None, ge=0)
    target_compliance_pct: Optional[float] = Field(default=None, ge=0, le=100)
    description: Optional[str] = None
    is_active: Optional[bool] = None


class SLARuleResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    rule_code: str
    name: str
    tier: str
    modality: str
    pickup_deadline_hours: float
    delivery_deadline_hours: float
    grace_period_minutes: int
    delay_penalty_per_hour: float
    max_penalty_cap: float
    target_compliance_pct: float
    description: Optional[str] = None
    is_active: bool
    created_at: datetime
    updated_at: datetime
