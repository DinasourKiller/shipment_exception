"""Pydantic Schemas for Carrier Operational Scheduling."""

import uuid
from datetime import date, datetime
from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field


class ScheduleCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    shipment_id: uuid.UUID
    exception_id: Optional[uuid.UUID] = None
    schedule_date: date
    start_time: str = Field(..., min_length=2, max_length=20)
    expected_completion_time: str = Field(..., min_length=2, max_length=20)
    activity_type: str = Field(..., min_length=2, max_length=80)
    assigned_person_name: str = Field(..., min_length=2, max_length=150)
    description: Optional[str] = Field(default=None, max_length=1000)
    instructions: Optional[str] = Field(default=None, max_length=1000)
    remarks: Optional[str] = Field(default=None, max_length=500)


class ScheduleUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Optional[Literal["SCHEDULED", "IN_PROGRESS", "COMPLETED", "CANCELLED"]] = None
    remarks: Optional[str] = Field(default=None, max_length=500)
    start_time: Optional[str] = Field(default=None, max_length=20)
    expected_completion_time: Optional[str] = Field(default=None, max_length=20)
    assigned_person_name: Optional[str] = Field(default=None, max_length=150)


class ScheduleResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    carrier_code: str
    shipment_id: uuid.UUID
    exception_id: Optional[uuid.UUID] = None
    schedule_date: date
    start_time: str
    expected_completion_time: str
    activity_type: str
    assigned_user_id: Optional[uuid.UUID] = None
    assigned_person_name: str
    description: Optional[str] = None
    instructions: Optional[str] = None
    status: str
    remarks: Optional[str] = None
    created_by_id: Optional[uuid.UUID] = None
    created_by_name: Optional[str] = None
    created_by_role: Optional[str] = None
    created_at: datetime
    updated_at: Optional[datetime] = None
