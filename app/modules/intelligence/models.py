"""Database Models for Lightweight ML Model Registry & Continuous Analysis Feedback."""

from datetime import datetime, timezone
from typing import Any, Dict, Optional
import uuid

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    JSON,
    Numeric,
    String,
    Text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import (
    Base,
    TimestampMixin,
    UUIDPrimaryKeyOnlyMixin,
)


class MLModelRegistry(
    Base,
    UUIDPrimaryKeyOnlyMixin,
    TimestampMixin,
):
    """Stores metadata, validation metrics, SHA-256 artifact checksum, and activation state."""

    __tablename__ = "ml_model_registry"

    model_name: Mapped[str] = mapped_column(
        String(100),
        index=True,
        nullable=False,
    )

    # ISOLATION_FOREST | ETA_REGRESSOR |
    # DELAY_CLASSIFIER | BREAKDOWN_CLASSIFIER
    model_type: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
    )

    model_version: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
    )

    dataset_version: Mapped[Optional[str]] = mapped_column(
        String(64),
        nullable=True,
    )

    feature_schema_version: Mapped[str] = mapped_column(
        String(16),
        nullable=False,
        default="1.0",
    )

    training_params: Mapped[Optional[Dict[str, Any]]] = mapped_column(
        JSON,
        nullable=True,
    )

    evaluation_metrics: Mapped[Optional[Dict[str, Any]]] = mapped_column(
        JSON,
        nullable=True,
    )

    artifact_path: Mapped[Optional[str]] = mapped_column(
        String(500),
        nullable=True,
    )

    artifact_checksum_sha256: Mapped[Optional[str]] = mapped_column(
        String(64),
        nullable=True,
    )

    # DRAFT | TRAINED | VALIDATED | ACTIVE | INACTIVE | RETIRED
    lifecycle_status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="DRAFT",
    )

    # PENDING | APPROVED | REJECTED
    approval_status: Mapped[str] = mapped_column(
        String(32),
        nullable=False,
        default="PENDING",
    )

    approved_by: Mapped[Optional[str]] = mapped_column(
        String(200),
        nullable=True,
    )

    operational_scope: Mapped[str] = mapped_column(
        String(64),
        nullable=False,
        default="GLOBAL",
    )

    known_limitations: Mapped[Optional[str]] = mapped_column(
        Text,
        nullable=True,
    )


class AnalysisFeedback(
    Base,
    UUIDPrimaryKeyOnlyMixin,
    TimestampMixin,
):
    """Captures verified human decisions, root-cause confirmations, and actual outcomes for CBR/ML."""

    __tablename__ = "analysis_feedback"

    exception_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey(
            "shipment_exceptions.id",
            ondelete="CASCADE",
        ),
        index=True,
        nullable=False,
    )

    submitted_by_user_id: Mapped[Optional[uuid.UUID]] = mapped_column(
        UUID(as_uuid=True),
        nullable=True,
    )

    submitted_by_role: Mapped[Optional[str]] = mapped_column(
        String(64),
        nullable=True,
    )

    confirmed_root_cause: Mapped[Optional[str]] = mapped_column(
        Text,
        nullable=True,
    )

    selected_option_id: Mapped[Optional[str]] = mapped_column(
        String(64),
        nullable=True,
    )

    rejected_option_ids: Mapped[Optional[list]] = mapped_column(
        JSON,
        nullable=True,
    )

    rejection_reason: Mapped[Optional[str]] = mapped_column(
        Text,
        nullable=True,
    )

    actual_cost: Mapped[Optional[float]] = mapped_column(
        Numeric(14, 2),
        nullable=True,
    )

    currency: Mapped[str] = mapped_column(
        String(8),
        nullable=False,
        default="USD",
    )

    actual_resolution_hours: Mapped[Optional[float]] = mapped_column(
        Float,
        nullable=True,
    )

    outcome_verified: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
    )

    notes: Mapped[Optional[str]] = mapped_column(
        Text,
        nullable=True,
    )