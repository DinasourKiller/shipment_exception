"""Shared Domain Event Infrastructure for Event-Driven Workflows.

Provides versioned, immutable domain event schemas used across modules
to emit transactional outbox events without tight coupling or sensitive payload leaks.
"""

import uuid
from datetime import datetime, timezone
from typing import Any, Dict, Optional

from pydantic import BaseModel, ConfigDict, Field


class DomainEvent(BaseModel):
    """Canonical structured domain event envelope."""

    model_config = ConfigDict(frozen=True)

    event_id: uuid.UUID = Field(default_factory=uuid.uuid4, description="Unique domain event identifier")
    event_type: str = Field(..., min_length=2, max_length=120, description="Canonical event type name")
    event_version: int = Field(default=1, ge=1, description="Schema version of the event payload")
    source_module: str = Field(..., min_length=2, max_length=80, description="Originating domain module")
    aggregate_type: str = Field(..., min_length=2, max_length=80, description="Aggregate entity type (SHIPMENT, EXCEPTION, RECOVERY)")
    aggregate_id: uuid.UUID = Field(..., description="Aggregate entity UUID")
    actor_id: Optional[uuid.UUID] = Field(default=None, description="Authenticated actor user UUID if applicable")
    correlation_id: Optional[str] = Field(default=None, max_length=128, description="Request or workflow correlation ID")
    payload: Dict[str, Any] = Field(default_factory=dict, description="Sanitized domain event payload")
    occurred_at: datetime = Field(
        default_factory=lambda: datetime.now(timezone.utc),
        description="UTC timestamp when the domain event occurred",
    )
