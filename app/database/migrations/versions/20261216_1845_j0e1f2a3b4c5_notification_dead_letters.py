"""Add notification_dead_letters table for dead-letter tracking and controlled replay.

Revision ID: j0e1f2a3b4c5
Revises: i9d0e1f2a3b4
Create Date: 2026-12-16 18:45:00.000000+00:00
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "j0e1f2a3b4c5"
down_revision = "i9d0e1f2a3b4"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "notification_dead_letters",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("source_type", sa.String(length=32), nullable=False),
        sa.Column(
            "outbox_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("notification_outbox.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "delivery_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("notification_deliveries.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("event_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("event_type", sa.String(length=120), nullable=True),
        sa.Column("failure_reason", sa.String(length=1000), nullable=False),
        sa.Column("error_classification", sa.String(length=64), nullable=True),
        sa.Column("attempt_count", sa.Integer(), nullable=False, server_default=sa.text("0")),
        sa.Column(
            "failed_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.Column(
            "replay_status",
            sa.String(length=32),
            nullable=False,
            server_default=sa.text("'PENDING_REVIEW'"),
        ),
        sa.Column("replayed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "replayed_by_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("replay_notes", sa.String(length=500), nullable=True),
        sa.Column(
            "payload_snapshot",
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
    op.create_index("ix_notification_dead_letters_source_type", "notification_dead_letters", ["source_type"])
    op.create_index("ix_notification_dead_letters_outbox_id", "notification_dead_letters", ["outbox_id"])
    op.create_index("ix_notification_dead_letters_delivery_id", "notification_dead_letters", ["delivery_id"])
    op.create_index("ix_notification_dead_letters_event_id", "notification_dead_letters", ["event_id"])
    op.create_index("ix_notification_dead_letters_event_type", "notification_dead_letters", ["event_type"])
    op.create_index(
        "ix_notification_dead_letters_error_classification",
        "notification_dead_letters",
        ["error_classification"],
    )
    op.create_index("ix_notification_dead_letters_failed_at", "notification_dead_letters", ["failed_at"])
    op.create_index("ix_notification_dead_letters_replay_status", "notification_dead_letters", ["replay_status"])
    op.create_index(
        "ix_notif_dead_letters_status_failed",
        "notification_dead_letters",
        ["replay_status", "failed_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_notif_dead_letters_status_failed", table_name="notification_dead_letters")
    op.drop_index("ix_notification_dead_letters_replay_status", table_name="notification_dead_letters")
    op.drop_index("ix_notification_dead_letters_failed_at", table_name="notification_dead_letters")
    op.drop_index("ix_notification_dead_letters_error_classification", table_name="notification_dead_letters")
    op.drop_index("ix_notification_dead_letters_event_type", table_name="notification_dead_letters")
    op.drop_index("ix_notification_dead_letters_event_id", table_name="notification_dead_letters")
    op.drop_index("ix_notification_dead_letters_delivery_id", table_name="notification_dead_letters")
    op.drop_index("ix_notification_dead_letters_outbox_id", table_name="notification_dead_letters")
    op.drop_index("ix_notification_dead_letters_source_type", table_name="notification_dead_letters")
    op.drop_table("notification_dead_letters")
