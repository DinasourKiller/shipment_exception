"""Fleet Resources Pydantic Schemas."""

import uuid
from datetime import datetime
from typing import Optional
from pydantic import BaseModel, ConfigDict, Field


class FleetResourceCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    resource_code: str = Field(..., min_length=1, max_length=64, description="Unique asset or driver identifier")
    type: str = Field(default="Vehicle", description="Asset type: Vehicle or Driver")
    category: str = Field(default="Ground Unit", description="Category (Ground Unit, Air Unit, Sea Unit, Transport Driver)")
    model: str = Field(..., min_length=1, max_length=200, description="Vehicle model or driver full name")
    plate_number: Optional[str] = Field(default=None, max_length=100)
    carrier_id: Optional[str] = Field(default=None, max_length=64)
    carrier_name: Optional[str] = Field(default=None, max_length=200)
    capacity: Optional[str] = Field(default=None, max_length=120)
    status: str = Field(default="Active", description="Operational status (Active, Maintenance, Inactive)")
    current_location: Optional[str] = Field(default=None, max_length=200)
    assigned_driver: Optional[str] = Field(default=None, max_length=200)


class FleetResourceUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    status: Optional[str] = Field(default=None, max_length=32)
    category: Optional[str] = Field(default=None, max_length=64)
    model: Optional[str] = Field(default=None, min_length=1, max_length=200)
    plate_number: Optional[str] = Field(default=None, max_length=100)
    current_location: Optional[str] = Field(default=None, max_length=200)
    assigned_driver: Optional[str] = Field(default=None, max_length=200)
    capacity: Optional[str] = Field(default=None, max_length=120)
    carrier_id: Optional[str] = Field(default=None, max_length=64)
    carrier_name: Optional[str] = Field(default=None, max_length=200)


class FleetResourceResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    resource_code: str
    type: str
    category: str
    model: str
    plate_number: Optional[str] = None
    carrier_id: Optional[str] = None
    carrier_name: Optional[str] = None
    capacity: Optional[str] = None
    status: str
    current_location: Optional[str] = None
    assigned_driver: Optional[str] = None
    has_login: Optional[bool] = None
    login_active: Optional[bool] = None
    created_at: datetime
    updated_at: datetime
