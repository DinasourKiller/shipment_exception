
"""Regional intelligence, multi-currency, SLA versioning/approval,
and UC-03 quality clearance fields.

Revision ID: b2c3d4e5f6a7
Revises: a1b2c3d4e5f6
Create Date: 2026-12-15 11:30:00+00:00
"""

from typing import Sequence, Union

from alembic import op


revision: str = "b2c3d4e5f6a7"
down_revision: Union[str, None] = "a1b2c3d4e5f6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:

    # ==========================================================
    # 0. Phase 1.2: Create missing historical SLA baseline
    # ==========================================================

    op.execute("""
        CREATE TABLE IF NOT EXISTS sla_rules (
            id UUID PRIMARY KEY,
            rule_code VARCHAR(64) NOT NULL,
            name VARCHAR(200) NOT NULL,
            tier VARCHAR(64) NOT NULL DEFAULT 'Tier 1 Strategic',
            modality VARCHAR(32) NOT NULL DEFAULT 'All',
            priority VARCHAR(32) NOT NULL DEFAULT 'MEDIUM',
            fleet_type VARCHAR(32) NOT NULL DEFAULT 'All',
            cargo_category VARCHAR(64) NOT NULL DEFAULT 'Normal',
            carrier_code VARCHAR(64),
            carrier_name VARCHAR(200),
            customer_tier VARCHAR(64) DEFAULT 'Standard',
            customer_expectations TEXT,
            pickup_deadline_hours DOUBLE PRECISION NOT NULL DEFAULT 2.0,
            delivery_deadline_hours DOUBLE PRECISION NOT NULL DEFAULT 24.0,
            grace_period_minutes INTEGER NOT NULL DEFAULT 30,
            delay_penalty_per_hour DOUBLE PRECISION NOT NULL DEFAULT 500.0,
            max_penalty_cap DOUBLE PRECISION NOT NULL DEFAULT 10000.0,
            target_compliance_pct DOUBLE PRECISION NOT NULL DEFAULT 98.0,
            description TEXT,
            source_document VARCHAR(255),
            rag_extracted BOOLEAN NOT NULL DEFAULT FALSE,
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    """)

    # ==========================================================
    # SLA baseline indexes
    # ==========================================================

    op.execute("""
        CREATE UNIQUE INDEX IF NOT EXISTS ix_sla_rules_rule_code
        ON sla_rules (rule_code)
    """)

    op.execute("""
        CREATE INDEX IF NOT EXISTS ix_sla_rules_id
        ON sla_rules (id)
    """)

    op.execute("""
        CREATE INDEX IF NOT EXISTS ix_sla_rules_priority
        ON sla_rules (priority)
    """)

    op.execute("""
        CREATE INDEX IF NOT EXISTS ix_sla_rules_fleet_type
        ON sla_rules (fleet_type)
    """)

    op.execute("""
        CREATE INDEX IF NOT EXISTS ix_sla_rules_cargo_category
        ON sla_rules (cargo_category)
    """)

    op.execute("""
        CREATE INDEX IF NOT EXISTS ix_sla_rules_carrier_code
        ON sla_rules (carrier_code)
    """)

    # ==========================================================
    # 1. User regional and localization preferences
    # ==========================================================

    op.execute(
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS "
        "preferred_country VARCHAR(8)"
    )

    op.execute(
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS "
        "preferred_currency VARCHAR(10)"
    )

    op.execute(
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS "
        "preferred_timezone VARCHAR(64)"
    )

    op.execute(
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS "
        "preferred_locale VARCHAR(20)"
    )

    op.execute(
        "ALTER TABLE users ADD COLUMN IF NOT EXISTS "
        "unit_system VARCHAR(16)"
    )

    # ==========================================================
    # 2. SLA contractual currency, versioning and approval gate
    # ==========================================================

    op.execute(
        "ALTER TABLE sla_rules ADD COLUMN IF NOT EXISTS "
        "contractual_currency VARCHAR(10) NOT NULL DEFAULT 'USD'"
    )

    op.execute(
        "ALTER TABLE sla_rules ADD COLUMN IF NOT EXISTS "
        "applicable_countries JSON"
    )

    op.execute(
        "ALTER TABLE sla_rules ADD COLUMN IF NOT EXISTS "
        "version INTEGER NOT NULL DEFAULT 1"
    )

    op.execute(
        "ALTER TABLE sla_rules ADD COLUMN IF NOT EXISTS "
        "approval_status VARCHAR(32) NOT NULL DEFAULT 'APPROVED'"
    )

    op.execute(
        "ALTER TABLE sla_rules ADD COLUMN IF NOT EXISTS "
        "approved_by VARCHAR(200)"
    )

    op.execute(
        "ALTER TABLE sla_rules ADD COLUMN IF NOT EXISTS "
        "approved_at TIMESTAMPTZ"
    )

    op.execute(
        "ALTER TABLE sla_rules ADD COLUMN IF NOT EXISTS "
        "effective_from TIMESTAMPTZ"
    )

    op.execute(
        "ALTER TABLE sla_rules ADD COLUMN IF NOT EXISTS "
        "effective_to TIMESTAMPTZ"
    )

    # ==========================================================
    # 3. UC-03 cold-chain quality clearance and cargo disposition
    # ==========================================================

    op.execute(
        "ALTER TABLE shipment_exceptions ADD COLUMN IF NOT EXISTS "
        "quality_cleared_at TIMESTAMPTZ"
    )

    op.execute(
        "ALTER TABLE shipment_exceptions ADD COLUMN IF NOT EXISTS "
        "quality_cleared_by VARCHAR(255)"
    )

    op.execute(
        "ALTER TABLE shipment_exceptions ADD COLUMN IF NOT EXISTS "
        "cargo_disposition VARCHAR(64)"
    )


def downgrade() -> None:

    # Preserve the historical SLA baseline table.
    # Remove only the columns managed by the original migration.

    # ==========================================================
    # 1. Cold-chain quality clearance and cargo disposition
    # ==========================================================

    op.execute(
        "ALTER TABLE shipment_exceptions "
        "DROP COLUMN IF EXISTS cargo_disposition"
    )

    op.execute(
        "ALTER TABLE shipment_exceptions "
        "DROP COLUMN IF EXISTS quality_cleared_by"
    )

    op.execute(
        "ALTER TABLE shipment_exceptions "
        "DROP COLUMN IF EXISTS quality_cleared_at"
    )

    # ==========================================================
    # 2. SLA currency, versioning and approval fields
    # ==========================================================

    op.execute(
        "ALTER TABLE sla_rules DROP COLUMN IF EXISTS effective_to"
    )

    op.execute(
        "ALTER TABLE sla_rules DROP COLUMN IF EXISTS effective_from"
    )

    op.execute(
        "ALTER TABLE sla_rules DROP COLUMN IF EXISTS approved_at"
    )

    op.execute(
        "ALTER TABLE sla_rules DROP COLUMN IF EXISTS approved_by"
    )

    op.execute(
        "ALTER TABLE sla_rules DROP COLUMN IF EXISTS approval_status"
    )

    op.execute(
        "ALTER TABLE sla_rules DROP COLUMN IF EXISTS version"
    )

    op.execute(
        "ALTER TABLE sla_rules DROP COLUMN IF EXISTS applicable_countries"
    )

    op.execute(
        "ALTER TABLE sla_rules DROP COLUMN IF EXISTS contractual_currency"
    )

    # ==========================================================
    # 3. User regional and localization preferences
    # ==========================================================

    op.execute(
        "ALTER TABLE users DROP COLUMN IF EXISTS unit_system"
    )

    op.execute(
        "ALTER TABLE users DROP COLUMN IF EXISTS preferred_locale"
    )

    op.execute(
        "ALTER TABLE users DROP COLUMN IF EXISTS preferred_timezone"
    )

    op.execute(
        "ALTER TABLE users DROP COLUMN IF EXISTS preferred_currency"
    )

    op.execute(
        "ALTER TABLE users DROP COLUMN IF EXISTS preferred_country"
    )
