"""Add ml_model_registry and analysis_feedback tables.

Revision ID: e5f6a7b8c9d0
Revises: d4e5f6a7b8c9
Create Date: 2026-12-15 15:30:00.000000
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "e5f6a7b8c9d0"
down_revision = "d4e5f6a7b8c9"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "ml_model_registry",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("model_name", sa.String(length=100), nullable=False),
        sa.Column("model_type", sa.String(length=64), nullable=False),
        sa.Column("model_version", sa.String(length=32), nullable=False),
        sa.Column("dataset_version", sa.String(length=64), nullable=True),
        sa.Column("feature_schema_version", sa.String(length=16), nullable=False, server_default="1.0"),
        sa.Column("training_params", sa.JSON(), nullable=True),
        sa.Column("evaluation_metrics", sa.JSON(), nullable=True),
        sa.Column("artifact_path", sa.String(length=500), nullable=True),
        sa.Column("artifact_checksum_sha256", sa.String(length=64), nullable=True),
        sa.Column("lifecycle_status", sa.String(length=32), nullable=False, server_default="DRAFT"),
        sa.Column("approval_status", sa.String(length=32), nullable=False, server_default="PENDING"),
        sa.Column("approved_by", sa.String(length=200), nullable=True),
        sa.Column("operational_scope", sa.String(length=64), nullable=False, server_default="GLOBAL"),
        sa.Column("known_limitations", sa.Text(), nullable=True),
    )
    op.create_index("ix_ml_model_registry_model_name", "ml_model_registry", ["model_name"], unique=False)

    op.create_table(
        "analysis_feedback",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("exception_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("shipment_exceptions.id", ondelete="CASCADE"), nullable=False),
        sa.Column("submitted_by_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("submitted_by_role", sa.String(length=64), nullable=True),
        sa.Column("confirmed_root_cause", sa.Text(), nullable=True),
        sa.Column("selected_option_id", sa.String(length=64), nullable=True),
        sa.Column("rejected_option_ids", sa.JSON(), nullable=True),
        sa.Column("rejection_reason", sa.Text(), nullable=True),
        sa.Column("actual_cost", sa.Numeric(14, 2), nullable=True),
        sa.Column("currency", sa.String(length=8), nullable=False, server_default="USD"),
        sa.Column("actual_resolution_hours", sa.Float(), nullable=True),
        sa.Column("outcome_verified", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("notes", sa.Text(), nullable=True),
    )
    op.create_index("ix_analysis_feedback_exception_id", "analysis_feedback", ["exception_id"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_analysis_feedback_exception_id", table_name="analysis_feedback")
    op.drop_table("analysis_feedback")
    op.drop_index("ix_ml_model_registry_model_name", table_name="ml_model_registry")
    op.drop_table("ml_model_registry")
