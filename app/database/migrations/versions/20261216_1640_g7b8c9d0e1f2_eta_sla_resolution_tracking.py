"""Add shipment original/revised ETA, exception SLA resolution outcome, and recovery tracking fields.

Revision ID: g7b8c9d0e1f2
Revises: f6a7b8c9d0e1
Create Date: 2026-12-16 16:40:00.000000
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "g7b8c9d0e1f2"
down_revision = "f6a7b8c9d0e1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # 1. Shipments: immutable original ETA, dynamic revised ETA, cumulative delay
    op.add_column("shipments", sa.Column("original_estimated_delivery", sa.DateTime(timezone=True), nullable=True))
    op.add_column("shipments", sa.Column("revised_eta", sa.DateTime(timezone=True), nullable=True))
    op.add_column("shipments", sa.Column("total_delay_hours", sa.Float(), nullable=False, server_default="0.0"))
    op.execute("UPDATE shipments SET original_estimated_delivery = estimated_delivery WHERE original_estimated_delivery IS NULL")

    # 2. Shipment Exceptions: linked SLARule, estimated resolve deadline, actual turnaround & SLA outcome
    op.add_column("shipment_exceptions", sa.Column("linked_sla_rule_id", postgresql.UUID(as_uuid=True), nullable=True))
    op.add_column("shipment_exceptions", sa.Column("estimated_resolve_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("shipment_exceptions", sa.Column("actual_recovery_hours", sa.Float(), nullable=True))
    op.add_column("shipment_exceptions", sa.Column("resolution_sla_status", sa.String(length=32), nullable=True))
    op.add_column("shipment_exceptions", sa.Column("sla_variance_hours", sa.Float(), nullable=True))
    op.add_column("shipment_exceptions", sa.Column("assessed_penalty_amount", sa.Float(), nullable=False, server_default="0.0"))
    op.add_column("shipment_exceptions", sa.Column("assessed_penalty_currency", sa.String(length=10), nullable=False, server_default="USD"))

    # 3. Recovery Plans: target resolve timestamp & actual turnaround hours
    op.add_column("recovery_plans", sa.Column("estimated_resolve_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("recovery_plans", sa.Column("actual_recovery_hours", sa.Float(), nullable=True))


def downgrade() -> None:
    op.drop_column("recovery_plans", "actual_recovery_hours")
    op.drop_column("recovery_plans", "estimated_resolve_at")

    op.drop_column("shipment_exceptions", "assessed_penalty_currency")
    op.drop_column("shipment_exceptions", "assessed_penalty_amount")
    op.drop_column("shipment_exceptions", "sla_variance_hours")
    op.drop_column("shipment_exceptions", "resolution_sla_status")
    op.drop_column("shipment_exceptions", "actual_recovery_hours")
    op.drop_column("shipment_exceptions", "estimated_resolve_at")
    op.drop_column("shipment_exceptions", "linked_sla_rule_id")

    op.drop_column("shipments", "total_delay_hours")
    op.drop_column("shipments", "revised_eta")
    op.drop_column("shipments", "original_estimated_delivery")
