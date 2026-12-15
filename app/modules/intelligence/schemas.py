"""Validated Pydantic v2 schemas for TransitIQ Structured Intelligence & Decisioning."""

from datetime import datetime
from typing import Any, Dict, List, Literal, Optional
import uuid
from pydantic import BaseModel, ConfigDict, Field


class ObservedFact(BaseModel):
    fact_id: str
    category: str
    description: str
    source: str
    observed_at: Optional[datetime] = None
    verified: bool = True


class RootCauseBreakdown(BaseModel):
    confirmed_cause: Optional[str] = None
    probable_causes: List[str] = Field(default_factory=list)
    alternative_causes: List[str] = Field(default_factory=list)
    supporting_evidence: List[str] = Field(default_factory=list)
    contradictory_evidence: List[str] = Field(default_factory=list)
    missing_information: List[str] = Field(default_factory=list)
    requires_operational_confirmation: bool = True


class RiskAssessmentSummary(BaseModel):
    severity: Literal["LOW", "MEDIUM", "HIGH", "CRITICAL"] = "MEDIUM"
    delay_probability: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    probability_source: str = "RULE_BASED_DETERMINISTIC"  # RULE_BASED_DETERMINISTIC | ML_CLASSIFIER | UNAVAILABLE
    predicted_delay_minutes: Optional[float] = None
    anomaly_score: Optional[float] = None
    safety_risks: List[str] = Field(default_factory=list)
    sla_risks: List[str] = Field(default_factory=list)
    financial_risks: List[str] = Field(default_factory=list)
    contributing_factors: List[str] = Field(default_factory=list)
    safety_override_applied: bool = False


class ConstraintValidationResult(BaseModel):
    option_id: str
    status: Literal["FEASIBLE", "CONDITIONALLY_FEASIBLE", "INFEASIBLE", "INSUFFICIENT_DATA"]
    satisfied_constraints: List[str] = Field(default_factory=list)
    violated_constraints: List[str] = Field(default_factory=list)
    required_confirmations: List[str] = Field(default_factory=list)


class RecoveryOptionAnalysis(BaseModel):
    option_id: str
    strategy: str
    title: str
    description: str
    operational_justification: str
    responsible_role: str = "Carrier"
    required_resources: List[str] = Field(default_factory=list)
    resource_availability_status: str = "UNVERIFIED_REQUIRES_CONFIRMATION"
    estimated_duration_hours: Optional[float] = None
    estimated_cost: Optional[float] = None
    currency: str = "USD"
    financial_source: str = "REGIONAL_RATE_REQUIRED"
    estimated_delivery_impact_hours: Optional[float] = None
    sla_implications: Optional[str] = None
    operational_risks: List[str] = Field(default_factory=list)
    safety_constraints: List[str] = Field(default_factory=list)
    regulatory_constraints: List[str] = Field(default_factory=list)
    required_approvals: List[str] = Field(default_factory=list)
    verification_criteria: List[str] = Field(default_factory=list)
    feasibility: ConstraintValidationResult
    topsis_score: Optional[float] = None
    rank: Optional[int] = None


class TopsisCriterion(BaseModel):
    name: str
    weight: float = Field(..., gt=0.0, le=1.0)
    criterion_type: Literal["benefit", "cost"]


class TopsisRankedOption(BaseModel):
    option_id: str
    relative_closeness_score: float
    rank: int
    explanation: str


class TopsisResult(BaseModel):
    score_type: str = "RELATIVE_DECISION_SCORE"
    weights_used: Dict[str, float]
    ranked_options: List[TopsisRankedOption]
    missing_criteria_handled: List[str] = Field(default_factory=list)
    sensitivity_notes: Optional[str] = None


class HistoricalCaseSummary(BaseModel):
    exception_id: str
    exception_type: str
    country: Optional[str] = None
    root_cause: Optional[str] = None
    action_taken: Optional[str] = None
    outcome: str  # SUCCESSFUL | FAILED | PARTIAL
    actual_cost: Optional[float] = None
    currency: str = "USD"
    resolution_hours: Optional[float] = None
    similarity_score: float = Field(default=0.0, ge=0.0, le=1.0)


class StructuredExceptionAnalysis(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    exception_id: str
    analysis_version: str = "2.0"
    analysis_status: Literal["PENDING", "PROCESSING", "COMPLETED", "PARTIAL", "FAILED", "FALLBACK_COMPLETED"] = "COMPLETED"
    regional_context: Dict[str, Any] = Field(default_factory=dict)
    observed_facts: List[ObservedFact] = Field(default_factory=list)
    root_cause_analysis: RootCauseBreakdown
    risk_assessment: RiskAssessmentSummary
    predictive_context: Dict[str, Any] = Field(default_factory=dict)
    historical_cases: List[HistoricalCaseSummary] = Field(default_factory=list)
    applicable_regulations: List[Dict[str, Any]] = Field(default_factory=list)
    applicable_sla_clauses: List[Dict[str, Any]] = Field(default_factory=list)
    recovery_options: List[RecoveryOptionAnalysis] = Field(default_factory=list)
    topsis_ranking: Optional[TopsisResult] = None
    financial_assessment: Dict[str, Any] = Field(default_factory=dict)
    data_sources: List[str] = Field(default_factory=list)
    data_limitations: List[str] = Field(default_factory=list)
    model_version: str = "deterministic-hybrid-v2"
    prompt_version: str = "v2.0"
    requires_human_review: bool = True
    generated_at: datetime


class AnalysisFeedbackRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    confirmed_root_cause: Optional[str] = Field(default=None, max_length=2000)
    selected_option_id: Optional[str] = Field(default=None, max_length=64)
    rejected_option_ids: List[str] = Field(default_factory=list)
    rejection_reason: Optional[str] = Field(default=None, max_length=1000)
    actual_cost: Optional[float] = Field(default=None, ge=0)
    currency: Optional[str] = Field(default=None, max_length=8)
    actual_resolution_hours: Optional[float] = Field(default=None, ge=0)
    outcome_verified: bool = False
    notes: Optional[str] = Field(default=None, max_length=2000)
