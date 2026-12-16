"""Add sla_reminder_schedules table for persistent deterministic SLA reminders & escalations.

Revision ID: k1f2a3b4c5d6
Revises: j0e1f2a3b4c5
Create Date: 2026-12-16 19:15:00.000000+00:00
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "k1f2a3b4c5d6"
down_revision = "j0e1f2a3b4c5"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "sla_reminder_schedules",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "exception_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("shipment_exceptions.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "shipment_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("shipments.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("sla_rule_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("sla_type", sa.String(length=24), nullable=False),
        sa.Column("threshold_pct", sa.Integer(), nullable=False),
        sa.Column("event_type", sa.String(length=64), nullable=False),
        sa.Column("reminder_key", sa.String(length=128), nullable=False, unique=True),
        sa.Column("scheduled_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("sla_deadline_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column(
            "contractual_timezone",
            sa.String(length=64),
            nullable=False,
            server_default=sa.text("'UTC'"),
        ),
        sa.Column(
            "status",
            sa.String(length=24),
            nullable=False,
            server_default=sa.text("'SCHEDULED'"),
        ),
        sa.Column("triggered_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("cancelled_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("cancellation_reason", sa.String(length=255), nullable=True),
        sa.Column("outbox_event_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column(
            "metadata_payload",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
    )
    op.create_index("ix_sla_reminder_schedules_exception_id", "sla_reminder_schedules", ["exception_id"])
    op.create_index("ix_sla_reminder_schedules_shipment_id", "sla_reminder_schedules", ["shipment_id"])
    op.create_index("ix_sla_reminder_schedules_sla_type", "sla_reminder_schedules", ["sla_type"])
    op.create_index("ix_sla_reminder_schedules_scheduled_at", "sla_reminder_schedules", ["scheduled_at"])
    op.create_index("ix_sla_reminder_schedules_status", "sla_reminder_schedules", ["status"])
    op.create_index("ix_sla_reminders_due", "sla_reminder_schedules", ["status", "scheduled_at"])


def downgrade() -> None:
    op.drop_index("ix_sla_reminders_due", table_name="sla_reminder_schedules")
    op.drop_index("ix_sla_reminder_schedules_status", table_name="sla_reminder_schedules")
    op.drop_index("ix_sla_reminder_schedules_scheduled_at", table_name="sla_reminder_schedules")
    op.drop_index("ix_sla_reminder_schedules_sla_type", table_name="sla_reminder_schedules")
    op.drop_index("ix_sla_reminder_schedules_shipment_id", table_name="sla_reminder_schedules")
    op.drop_index("ix_sla_reminder_schedules_exception_id", table_name="sla_reminder_schedules")
    op.drop_table("sla_reminder_schedules")
