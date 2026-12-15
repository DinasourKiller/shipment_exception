"""Add backward-compatible multi-currency snapshot fields to impact_assessments and carrier_claims.

Revision ID: d4e5f6a7b8c9
Revises: c3d4e5f6a7b8
Create Date: 2026-12-15 13:15:00.000000
"""

from alembic import op
import sqlalchemy as sa

revision = "d4e5f6a7b8c9"
down_revision = "c3d4e5f6a7b8"
branch_labels = None
depends_on = None


def upgrade() -> None:
    for table_name in ("impact_assessments", "carrier_claims"):
        op.add_column(table_name, sa.Column("original_amount", sa.Numeric(18, 4), nullable=True))
        op.add_column(table_name, sa.Column("original_currency", sa.String(length=8), nullable=False, server_default="USD"))
        op.add_column(table_name, sa.Column("reporting_currency", sa.String(length=8), nullable=False, server_default="USD"))
        op.add_column(table_name, sa.Column("exchange_rate_used", sa.Numeric(18, 8), nullable=True))
        op.add_column(table_name, sa.Column("exchange_rate_source", sa.String(length=64), nullable=True))
        op.add_column(table_name, sa.Column("exchange_rate_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    for table_name in ("carrier_claims", "impact_assessments"):
        op.drop_column(table_name, "exchange_rate_at")
        op.drop_column(table_name, "exchange_rate_source")
        op.drop_column(table_name, "exchange_rate_used")
        op.drop_column(table_name, "reporting_currency")
        op.drop_column(table_name, "original_currency")
        op.drop_column(table_name, "original_amount")
