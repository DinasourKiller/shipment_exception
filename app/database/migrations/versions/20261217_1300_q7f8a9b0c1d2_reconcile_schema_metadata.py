"""Reconcile PostgreSQL column metadata with SQLAlchemy ORM models.

Revision ID: q7f8a9b0c1d2
Revises: p6e7f8a9b0c1
Create Date: 2026-12-17 13:00:00+00:00

Phase 1.2.5C - Final schema metadata reconciliation.

Responsibilities:
- Synchronize notification dead-letter comments.
- Synchronize notification preference comments.
- Synchronize notification event metadata comments.
- Synchronize recovery plan comments.
- Synchronize SLA reminder comments.

This migration does not modify business data, foreign keys,
indexes, column types, or table structures.
"""

from typing import Sequence, Union

from alembic import op


revision: str = "q7f8a9b0c1d2"
down_revision: Union[str, None] = "p6e7f8a9b0c1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:

    # ---------------------------------------------------------
    # 1. Notification dead-letter metadata
    # ---------------------------------------------------------

    op.execute("""
        COMMENT ON COLUMN notification_dead_letters.source_type
        IS 'OUTBOX or DELIVERY'
    """)

    # ---------------------------------------------------------
    # 2. Notification preference metadata
    # ---------------------------------------------------------

    op.execute("""
        COMMENT ON COLUMN notification_preferences.category_preferences
        IS 'Per-category toggles (OPERATIONAL, EXCEPTION, RECOVERY, SLA, AI_INTELLIGENCE, BROADCAST)'
    """)

    op.execute("""
        COMMENT ON COLUMN notification_preferences.delivery_frequency
        IS 'IMMEDIATE, HOURLY_DIGEST, DAILY_DIGEST'
    """)

    # ---------------------------------------------------------
    # 3. Notification event metadata
    # ---------------------------------------------------------

    op.execute("""
        COMMENT ON COLUMN notifications.source_event_ref
        IS 'Source event reference (e.g. EXCEPTION_CREATED, BROADCAST)'
    """)

    op.execute("""
        COMMENT ON COLUMN notifications.category
        IS 'Notification category (OPERATIONAL, EXCEPTION, RECOVERY, SLA, SECURITY, BROADCAST)'
    """)

    op.execute("""
        COMMENT ON COLUMN notifications.action_url
        IS 'Target action URL or frontend route'
    """)

    op.execute("""
        COMMENT ON COLUMN notifications.action_required
        IS 'Indicates whether recipient action is required'
    """)

    op.execute("""
        COMMENT ON COLUMN notifications.expires_at
        IS 'Optional expiration timestamp'
    """)

    # ---------------------------------------------------------
    # 4. Recovery plan metadata
    # ---------------------------------------------------------

    op.execute("""
        COMMENT ON COLUMN recovery_plans.actual_cost_usd
        IS 'Actual incurred cost recorded after execution or failed attempt'
    """)

    op.execute("""
        COMMENT ON COLUMN recovery_plans.failure_reason
        IS 'Recorded failure reason if recovery execution failed'
    """)

    # ---------------------------------------------------------
    # 5. SLA reminder metadata
    # ---------------------------------------------------------

    op.execute("""
        COMMENT ON COLUMN sla_reminder_schedules.sla_type
        IS 'RESPONSE or RESOLUTION'
    """)


def downgrade() -> None:
    """Prevent automatic removal of potentially pre-existing metadata."""

    raise NotImplementedError(
        "Automatic downgrade is intentionally disabled for "
        "this schema metadata reconciliation migration. "
        "Existing database comments may have been present "
        "before this revision."
    )