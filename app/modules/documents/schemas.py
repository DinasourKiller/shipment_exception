"""Document Management Pydantic Schemas."""

from datetime import datetime
from typing import Optional
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field


class EntityDocumentResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    entity_type: str
    entity_id: str
    document_type: str
    original_filename: str
    content_type: str
    file_size: int
    status: str
    valid_until: Optional[str] = None
    uploaded_by_user_id: Optional[str] = None
    uploaded_by_name: Optional[str] = None
    created_at: datetime
    updated_at: datetime


class EntityDocumentLinkRequest(BaseModel):
    entity_type: str = Field(..., min_length=1, max_length=50)
    entity_id: str = Field(..., min_length=1, max_length=120)
    document_type: Optional[str] = Field(None, max_length=64)
    valid_until: Optional[str] = Field(None, max_length=32)


class EntityDocumentRenewRequest(BaseModel):
    valid_until: str = Field("2028-12-31", min_length=4, max_length=32)
