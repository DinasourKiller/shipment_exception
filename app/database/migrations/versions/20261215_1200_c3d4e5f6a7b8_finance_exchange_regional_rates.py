"""Add exchange_rate_records and regional_rate_configs tables.

Revision ID: c3d4e5f6a7b8
Revises: b2c3d4e5f6a7
Create Date: 2026-12-15 12:00:00.000000
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "c3d4e5f6a7b8"
down_revision = "b2c3d4e5f6a7"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "exchange_rate_records",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("currency_code", sa.String(length=8), nullable=False),
        sa.Column("rate_per_usd", sa.Numeric(18, 8), nullable=False),
        sa.Column("source", sa.String(length=64), nullable=False, server_default="ADMIN_CONFIGURED"),
        sa.Column("fetched_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.UniqueConstraint("currency_code", name="uq_exchange_rate_currency_code"),
    )
    op.create_index("ix_exchange_rate_records_currency_code", "exchange_rate_records", ["currency_code"], unique=True)

    op.create_table(
        "regional_rate_configs",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
        sa.Column("country_code", sa.String(length=4), nullable=False),
        sa.Column("region", sa.String(length=64), nullable=False, server_default="DEFAULT"),
        sa.Column("currency", sa.String(length=8), nullable=False),
        sa.Column("fuel_price_per_liter", sa.Numeric(14, 4), nullable=True),
        sa.Column("fuel_efficiency_km_per_liter", sa.Numeric(10, 4), nullable=True),
        sa.Column("labor_rate_per_hour", sa.Numeric(14, 4), nullable=True),
        sa.Column("dispatch_or_towing_fee", sa.Numeric(14, 4), nullable=True),
        sa.Column("refrigerated_surcharge_per_hour", sa.Numeric(14, 4), nullable=True),
        sa.Column("toll_per_km", sa.Numeric(14, 4), nullable=True),
        sa.Column("source", sa.String(length=128), nullable=False, server_default="ADMIN_CONFIGURED"),
        sa.Column("is_verified", sa.Boolean(), nullable=False, server_default=sa.text("true")),
        sa.Column("notes", sa.Text(), nullable=True),
        sa.UniqueConstraint("country_code", "region", name="uq_regional_rate_country_region"),
    )
    op.create_index("ix_regional_rate_configs_country_code", "regional_rate_configs", ["country_code"], unique=False)


def downgrade() -> None:
    op.drop_index("ix_regional_rate_configs_country_code", table_name="regional_rate_configs")
    op.drop_table("regional_rate_configs")
    op.drop_index("ix_exchange_rate_records_currency_code", table_name="exchange_rate_records")
    op.drop_table("exchange_rate_records")
