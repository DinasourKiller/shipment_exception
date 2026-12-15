"""TransitIQ stabilization schema: documents, recovery actions, exception deduplication & constraints.

Revision ID: a1b2c3d4e5f6
Revises: 50d339c84685
Create Date: 2026-12-14 17:00:00+00:00
"""

from typing import Sequence, Union
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision: str = "a1b2c3d4e5f6"
down_revision: Union[str, None] = "50d339c84685"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # 1. Forward-compatible columns on shipment_exceptions
    op.execute("ALTER TABLE shipment_exceptions ADD COLUMN IF NOT EXISTS correlation_id VARCHAR(120)")
    op.execute("ALTER TABLE shipment_exceptions ADD COLUMN IF NOT EXISTS occurrence_count INTEGER NOT NULL DEFAULT 1")
    op.execute("ALTER TABLE shipment_exceptions ADD COLUMN IF NOT EXISTS first_detected_at TIMESTAMPTZ")
    op.execute("ALTER TABLE shipment_exceptions ADD COLUMN IF NOT EXISTS last_detected_at TIMESTAMPTZ")
    op.execute("ALTER TABLE shipment_exceptions ADD COLUMN IF NOT EXISTS acknowledged_by VARCHAR(255)")
    op.execute("ALTER TABLE shipment_exceptions ADD COLUMN IF NOT EXISTS acknowledged_at TIMESTAMPTZ")
    op.execute("ALTER TABLE shipment_exceptions ADD COLUMN IF NOT EXISTS reopen_reason TEXT")
    op.execute("CREATE INDEX IF NOT EXISTS ix_shipment_exceptions_correlation_id ON shipment_exceptions (correlation_id)")
    op.execute(
        """
        CREATE UNIQUE INDEX IF NOT EXISTS uq_active_exception_correlation
        ON shipment_exceptions (shipment_id, correlation_id)
        WHERE correlation_id IS NOT NULL AND status NOT IN ('RESOLVED', 'CLOSED', 'DISMISSED')
        """
    )

    # 2. Forward-compatible columns on recovery_plans
    op.execute("ALTER TABLE recovery_plans ADD COLUMN IF NOT EXISTS actual_cost_usd DOUBLE PRECISION")
    op.execute("ALTER TABLE recovery_plans ADD COLUMN IF NOT EXISTS failure_reason TEXT")

    # 3. Independent recovery_action_items table
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS recovery_action_items (
            id UUID PRIMARY KEY,
            recovery_plan_id UUID NOT NULL REFERENCES recovery_plans(id) ON DELETE CASCADE,
            exception_id UUID NOT NULL REFERENCES shipment_exceptions(id) ON DELETE CASCADE,
            action_description TEXT NOT NULL,
            status VARCHAR(32) NOT NULL DEFAULT 'PROPOSED',
            proposed_by VARCHAR(200),
            approved_by VARCHAR(200),
            assigned_by VARCHAR(200),
            assigned_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
            assigned_role VARCHAR(80) NOT NULL DEFAULT 'Carrier',
            assigned_organization VARCHAR(200),
            due_date TIMESTAMPTZ,
            accepted_at TIMESTAMPTZ,
            started_at TIMESTAMPTZ,
            completed_at TIMESTAMPTZ,
            verified_at TIMESTAMPTZ,
            actual_cost DOUBLE PRECISION,
            currency VARCHAR(10) NOT NULL DEFAULT 'USD',
            supporting_evidence TEXT,
            failure_reason TEXT,
            execution_outcome TEXT,
            verification_status VARCHAR(32) NOT NULL DEFAULT 'PENDING',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
    )
    op.execute("CREATE INDEX IF NOT EXISTS ix_recovery_action_items_plan_id ON recovery_action_items (recovery_plan_id)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_recovery_action_items_exception_id ON recovery_action_items (exception_id)")
    op.execute("CREATE INDEX IF NOT EXISTS ix_recovery_action_items_status ON recovery_action_items (status)")

    # 4. Reusable entity_documents table
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS entity_documents (
            id UUID PRIMARY KEY,
            entity_type VARCHAR(50) NOT NULL,
            entity_id VARCHAR(120) NOT NULL,
            document_type VARCHAR(64) NOT NULL DEFAULT 'OTHER',
            original_filename VARCHAR(255) NOT NULL,
            content_type VARCHAR(120) NOT NULL DEFAULT 'application/octet-stream',
            file_size INTEGER NOT NULL DEFAULT 0,
            storage_path TEXT NOT NULL,
            status VARCHAR(32) NOT NULL DEFAULT 'Active',
            valid_until VARCHAR(32),
            uploaded_by_user_id VARCHAR(64),
            uploaded_by_name VARCHAR(150),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """
    )
    op.execute("CREATE INDEX IF NOT EXISTS ix_entity_documents_entity ON entity_documents (entity_type, entity_id)")


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS uq_active_exception_correlation")
    op.execute("DROP TABLE IF EXISTS recovery_action_items")
    op.execute("DROP TABLE IF EXISTS entity_documents")
