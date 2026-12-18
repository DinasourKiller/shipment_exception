"""Reconcile remaining index names, unique indexes, and timestamp nullability with ORM models.

Revision ID: r8a9b0c1d2e3
Revises: q7f8a9b0c1d2
Create Date: 2026-12-18 10:00:00.000000+00:00
"""

from alembic import op
import sqlalchemy as sa

revision = "r8a9b0c1d2e3"
down_revision = "q7f8a9b0c1d2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # 1. Backfill & enforce NOT NULL on action_email_rules timestamps
    op.execute(sa.text("UPDATE action_email_rules SET created_at = CURRENT_TIMESTAMP WHERE created_at IS NULL"))
    op.execute(sa.text("UPDATE action_email_rules SET updated_at = CURRENT_TIMESTAMP WHERE updated_at IS NULL"))
    op.alter_column("action_email_rules", "created_at", existing_type=sa.DateTime(timezone=True), nullable=False)
    op.alter_column("action_email_rules", "updated_at", existing_type=sa.DateTime(timezone=True), nullable=False)

    # 2. Reconcile action_email_rules indexes/unique constraint
    op.execute(sa.text("ALTER TABLE action_email_rules DROP CONSTRAINT IF EXISTS action_email_rules_action_event_key"))
    op.execute(sa.text("CREATE UNIQUE INDEX IF NOT EXISTS ix_action_email_rules_action_event ON action_email_rules (action_event)"))
    op.execute(sa.text("CREATE INDEX IF NOT EXISTS ix_action_email_rules_id ON action_email_rules (id)"))

    # 3. Backfill & enforce NOT NULL on email_configurations.updated_at + index
    op.execute(sa.text("UPDATE email_configurations SET updated_at = CURRENT_TIMESTAMP WHERE updated_at IS NULL"))
    op.alter_column("email_configurations", "updated_at", existing_type=sa.DateTime(timezone=True), nullable=False)
    op.execute(sa.text("CREATE INDEX IF NOT EXISTS ix_email_configurations_id ON email_configurations (id)"))

    # 4. Drop extra index on entity_documents not declared in ORM
    op.execute(sa.text("DROP INDEX IF EXISTS ix_entity_documents_id"))

    # 5. Add missing sla_rules indexes
    op.execute(sa.text("CREATE INDEX IF NOT EXISTS ix_sla_rules_cargo_category ON sla_rules (cargo_category)"))
    op.execute(sa.text("CREATE INDEX IF NOT EXISTS ix_sla_rules_carrier_code ON sla_rules (carrier_code)"))
    op.execute(sa.text("CREATE INDEX IF NOT EXISTS ix_sla_rules_fleet_type ON sla_rules (fleet_type)"))
    op.execute(sa.text("CREATE INDEX IF NOT EXISTS ix_sla_rules_priority ON sla_rules (priority)"))

    # 6. Align user_communication_history session_id index name with ORM
    op.execute(sa.text("DROP INDEX IF EXISTS ix_user_comm_hist_session_id"))
    op.execute(sa.text("CREATE INDEX IF NOT EXISTS ix_user_communication_history_session_id ON user_communication_history (session_id)"))


def downgrade() -> None:
    op.execute(sa.text("DROP INDEX IF EXISTS ix_user_communication_history_session_id"))
    op.execute(sa.text("CREATE INDEX IF NOT EXISTS ix_user_comm_hist_session_id ON user_communication_history (session_id)"))
    op.execute(sa.text("DROP INDEX IF EXISTS ix_sla_rules_priority"))
    op.execute(sa.text("DROP INDEX IF EXISTS ix_sla_rules_fleet_type"))
    op.execute(sa.text("DROP INDEX IF EXISTS ix_sla_rules_carrier_code"))
    op.execute(sa.text("DROP INDEX IF EXISTS ix_sla_rules_cargo_category"))
    op.execute(sa.text("CREATE INDEX IF NOT EXISTS ix_entity_documents_id ON entity_documents (id)"))
    op.execute(sa.text("DROP INDEX IF EXISTS ix_email_configurations_id"))
    op.alter_column("email_configurations", "updated_at", existing_type=sa.DateTime(timezone=True), nullable=True)
    op.execute(sa.text("DROP INDEX IF EXISTS ix_action_email_rules_id"))
    op.execute(sa.text("DROP INDEX IF EXISTS ix_action_email_rules_action_event"))
    op.create_unique_constraint("action_email_rules_action_event_key", "action_email_rules", ["action_event"])
    op.alter_column("action_email_rules", "updated_at", existing_type=sa.DateTime(timezone=True), nullable=True)
    op.alter_column("action_email_rules", "created_at", existing_type=sa.DateTime(timezone=True), nullable=True)
