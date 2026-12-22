"""Pydantic Schemas for Analytics, Reporting & Trend Engine."""

import uuid
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class CarrierPerformanceMetric(BaseModel):
    """Operational KPI scorecard for a freight carrier."""

    carrier_code: str
    carrier_name: str
    total_shipments: int
    exceptions_count: int
    exception_rate_pct: float = Field(..., description="Percentage of shipments with exceptions")
    on_time_delivery_pct: Optional[float] = Field(None, description="Percentage of delivered shipments arrived on time")
    avg_recovery_hours: float = Field(..., description="Average turnaround duration on recovery plans")
    actual_avg_recovery_hours: Optional[float] = Field(default=None, description="Actual average exception resolution hours")
    avg_variance_hours: Optional[float] = Field(default=None, description="Actual minus estimated resolution hours")
    resolved_early_count: int = Field(default=0, description="Exceptions resolved ahead of estimated time")
    resolved_on_time_count: int = Field(default=0, description="Exceptions resolved within estimated/grace window")
    exceeded_estimate_count: int = Field(default=0, description="Exceptions that exceeded estimated resolve time")
    sla_breach_count: int = Field(default=0, description="Exceptions that breached contractual SLA")
    sla_compliance_pct: Optional[float] = Field(default=None, description="Percentage of exceptions resolved without SLA breach")
    improvement_areas: List[str] = Field(default_factory=list, description="Data-driven carrier improvement areas")
    performance_score: float = Field(..., description="Normalized 0-100 composite scorecard rating")
    rating_grade: str = Field(..., description="Rating tier: A, B, C, or D")


class CarrierPerformanceResponse(BaseModel):
    """Rollup of carrier performance scorecards."""

    carriers: List[CarrierPerformanceMetric]
    total_carriers: int


class RootCauseItem(BaseModel):
    """Categorized exception frequency and monetary impact."""

    exception_type: str
    count: int
    percentage: float
    total_financial_loss_usd: float


class RootCauseDistributionResponse(BaseModel):
    """Pareto distribution breakdown of shipment disruption categories."""

    items: List[RootCauseItem]
    total_exceptions: int
    most_frequent_type: str


class SLAComplianceMetric(BaseModel):
    """SLA resolution performance indicators."""

    total_exceptions: int
    resolved_within_sla: int
    breached_sla: int
    compliance_rate_pct: float
    avg_resolution_hours: float
    critical_compliance_rate_pct: float


class FinancialExposureSummary(BaseModel):
    """Cumulative exposure breakdown across all analyzed disruptions."""

    total_exposure_usd: float
    delay_costs_usd: float
    cargo_damage_usd: float
    contractual_penalties_usd: float
    auto_escalated_exposure_usd: float
    currency: str = "INR"
    assessments_count: int


class PilotBusinessValueMetric(BaseModel):
    """Configurable UC-01 / UC-05 recovered staff capacity and productivity value."""

    exceptions_count: int
    minutes_saved_per_exception: float
    recovered_hours: float
    regional_labor_cost_per_hour: Optional[float] = None
    currency: str
    productivity_value: Optional[float] = None
    is_verified: bool = False
    assumption_note: str
