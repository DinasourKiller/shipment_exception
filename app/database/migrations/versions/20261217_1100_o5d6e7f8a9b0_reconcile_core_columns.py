"""Reconcile core database columns with SQLAlchemy domain models.

Revision ID: o5d6e7f8a9b0
Revises: n4c5d6e7f8a9
Create Date: 2026-12-17 11:00:00+00:00

Phase 1.2.5A - Database schema reconciliation.

Responsibilities:
- Add missing exception audit fields.
- Preserve recovery plan tracking fields.
- Add recovery action tracking fields.
- Add exception analysis and resolution fields.
- Extend exception lifecycle status length.
- Add resolution user foreign key.
- Add shipment customer association fields.
- Add user UI and recovery email preferences.
- Preserve existing data and historical schema.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "o5d6e7f8a9b0"
down_revision: Union[str, None] = "n4c5d6e7f8a9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _reconcile_exception_status() -> None:
    """Safely extend the exception status column."""

    inspector = sa.inspect(op.get_bind())

    columns = inspector.get_columns("shipment_exceptions")

    status_column = next(
        (
            column
            for column in columns
            if column["name"] == "status"
        ),
        None,
    )

    if status_column is None:
        raise RuntimeError(
            "shipment_exceptions.status column does not exist."
        )

    column_type = status_column["type"]

    if not isinstance(column_type, sa.String):
        raise RuntimeError(
            "Unexpected data type for shipment_exceptions.status."
        )

    current_length = getattr(column_type, "length", None)

    if current_length is not None and current_length < 40:
        op.execute("""
            ALTER TABLE shipment_exceptions
            ALTER COLUMN status TYPE VARCHAR(40)
        """)

    elif current_length != 40:
        raise RuntimeError(
            "Unexpected status column length. "
            "Manual schema review is required before continuing."
        )

    op.execute("""
        COMMENT ON COLUMN shipment_exceptions.status IS
        'Lifecycle status (OPEN, SOLUTION_PROPOSED, AWAITING_CARRIER_RESPONSE, ACCEPTED, IN_PROGRESS, UNDER_VERIFICATION, RESOLVED, CLOSED)'
    """)


def _ensure_resolution_user_foreign_key() -> None:
    """Ensure the exception resolution user reference exists."""

    inspector = sa.inspect(op.get_bind())

    foreign_keys = inspector.get_foreign_keys(
        "shipment_exceptions"
    )

    for foreign_key in foreign_keys:

        if foreign_key.get("constrained_columns") != [
            "resolved_by_user_id"
        ]:
            continue

        options = foreign_key.get("options") or {}

        on_delete = str(
            options.get("ondelete", "")
        ).upper()

        if (
            foreign_key.get("referred_table") == "users"
            and foreign_key.get("referred_columns") == ["id"]
            and on_delete == "SET NULL"
        ):
            return

        raise RuntimeError(
            "An incompatible foreign key already exists "
            "for shipment_exceptions.resolved_by_user_id."
        )

    op.create_foreign_key(
        "fk_shipment_exceptions_resolved_by_user_id_users",
        "shipment_exceptions",
        "users",
        ["resolved_by_user_id"],
        ["id"],
        ondelete="SET NULL",
    )


def upgrade() -> None:

    # ---------------------------------------------------------
    # 1. Exception audit logs
    # ---------------------------------------------------------

    op.execute("""
        ALTER TABLE exception_audit_logs
        ADD COLUMN IF NOT EXISTS actor_name VARCHAR(255)
    """)

    op.execute("""
        ALTER TABLE exception_audit_logs
        ADD COLUMN IF NOT EXISTS actor_role VARCHAR(100)
    """)

    op.execute("""
        ALTER TABLE exception_audit_logs
        ADD COLUMN IF NOT EXISTS carrier_code VARCHAR(50)
    """)

    op.execute("""
        ALTER TABLE exception_audit_logs
        ADD COLUMN IF NOT EXISTS evidence_urls
        JSONB NOT NULL DEFAULT '[]'::jsonb
    """)

    # ---------------------------------------------------------
    # 2. Recovery plan tracking
    # Preserve fields created by historical migrations.
    # ---------------------------------------------------------

    op.execute("""
        ALTER TABLE recovery_plans
        ADD COLUMN IF NOT EXISTS estimated_resolve_at
        TIMESTAMPTZ
    """)

    op.execute("""
        ALTER TABLE recovery_plans
        ADD COLUMN IF NOT EXISTS actual_recovery_hours
        DOUBLE PRECISION
    """)

    # ---------------------------------------------------------
    # 3. Recovery action item tracking
    # ---------------------------------------------------------

    op.execute("""
        ALTER TABLE recovery_action_items
        ADD COLUMN IF NOT EXISTS estimated_resolve_at
        TIMESTAMPTZ
    """)

    op.execute("""
        ALTER TABLE recovery_action_items
        ADD COLUMN IF NOT EXISTS actual_recovery_hours
        DOUBLE PRECISION
    """)

    # ---------------------------------------------------------
    # 4. Shipment exception analysis and resolution
    # ---------------------------------------------------------

    op.execute("""
        ALTER TABLE shipment_exceptions
        ADD COLUMN IF NOT EXISTS ai_analysis_report JSONB
    """)

    op.execute("""
        COMMENT ON COLUMN shipment_exceptions.ai_analysis_report IS
        'Persisted detailed AI analysis report (one per exception until carrier requests alternative)'
    """)

    op.execute("""
        ALTER TABLE shipment_exceptions
        ADD COLUMN IF NOT EXISTS recommended_action TEXT
    """)

    op.execute("""
        COMMENT ON COLUMN shipment_exceptions.recommended_action IS
        'Corrective action recommended by Control Tower Analyst'
    """)

    op.execute("""
        ALTER TABLE shipment_exceptions
        ADD COLUMN IF NOT EXISTS resolution_evidence
        JSONB NOT NULL DEFAULT '[]'::jsonb
    """)

    op.execute("""
        COMMENT ON COLUMN shipment_exceptions.resolution_evidence IS
        'Supporting evidence references/URLs submitted by Carrier'
    """)

    op.execute("""
        ALTER TABLE shipment_exceptions
        ADD COLUMN IF NOT EXISTS resolved_by_user_id UUID
    """)

    op.execute("""
        ALTER TABLE shipment_exceptions
        ADD COLUMN IF NOT EXISTS resolved_by_name VARCHAR(255)
    """)

    op.execute("""
        ALTER TABLE shipment_exceptions
        ADD COLUMN IF NOT EXISTS resolved_by_role VARCHAR(100)
    """)

    _reconcile_exception_status()

    _ensure_resolution_user_foreign_key()

    # ---------------------------------------------------------
    # 5. Shipment customer association
    # ---------------------------------------------------------

    op.execute("""
        ALTER TABLE shipments
        ADD COLUMN IF NOT EXISTS customer_name VARCHAR(200)
    """)

    op.execute("""
        COMMENT ON COLUMN shipments.customer_name IS
        'Associated customer full name or account'
    """)

    op.execute("""
        ALTER TABLE shipments
        ADD COLUMN IF NOT EXISTS customer_email VARCHAR(255)
    """)

    op.execute("""
        COMMENT ON COLUMN shipments.customer_email IS
        'Associated customer email for portal & AI scoping'
    """)

    op.execute("""
        CREATE INDEX IF NOT EXISTS ix_shipments_customer_email
        ON shipments (customer_email)
    """)

    # ---------------------------------------------------------
    # 6. User preferences and recovery email
    # ---------------------------------------------------------

    op.execute("""
        ALTER TABLE users
        ADD COLUMN IF NOT EXISTS ui_design_theme
        VARCHAR(32) NOT NULL DEFAULT 'default'
    """)

    op.execute("""
        ALTER TABLE users
        ADD COLUMN IF NOT EXISTS recovery_email VARCHAR(255)
    """)

    op.execute("""
        ALTER TABLE users
        ADD COLUMN IF NOT EXISTS recovery_email_verified
        BOOLEAN NOT NULL DEFAULT FALSE
    """)

    op.execute("""
        ALTER TABLE users
        ADD COLUMN IF NOT EXISTS recovery_email_otp_hash VARCHAR(64)
    """)

    op.execute("""
        ALTER TABLE users
        ADD COLUMN IF NOT EXISTS recovery_email_otp_expires_at
        TIMESTAMPTZ
    """)

    op.execute("""
        CREATE INDEX IF NOT EXISTS ix_users_recovery_email
        ON users (recovery_email)
    """)


def downgrade() -> None:
    """Prevent destructive rollback of compatibility fields."""

    raise NotImplementedError(
        "Automatic downgrade is intentionally disabled for "
        "this schema reconciliation migration. Some fields "
        "may have existed before this revision and may contain "
        "business-critical data. Restore a verified database "
        "backup if rollback is required."
    )