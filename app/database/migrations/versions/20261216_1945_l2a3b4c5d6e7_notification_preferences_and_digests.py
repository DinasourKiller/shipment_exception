"""Extend notification_preferences with categories, quiet hours, timezone, and digest frequency; add notification_digest_items.

Revision ID: l2a3b4c5d6e7
Revises: k1f2a3b4c5d6
Create Date: 2026-12-16 19:45:00.000000+00:00
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "l2a3b4c5d6e7"
down_revision = "k1f2a3b4c5d6"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "notification_preferences",
        sa.Column(
            "category_preferences",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),
    )
    op.add_column(
        "notification_preferences",
        sa.Column("quiet_hours_enabled", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    )
    op.add_column(
        "notification_preferences",
        sa.Column("quiet_hours_start", sa.String(length=5), nullable=True, server_default=sa.text("'22:00'")),
    )
    op.add_column(
        "notification_preferences",
        sa.Column("quiet_hours_end", sa.String(length=5), nullable=True, server_default=sa.text("'07:00'")),
    )
    op.add_column(
        "notification_preferences",
        sa.Column("timezone", sa.String(length=64), nullable=False, server_default=sa.text("'UTC'")),
    )
    op.add_column(
        "notification_preferences",
        sa.Column("delivery_frequency", sa.String(length=24), nullable=False, server_default=sa.text("'IMMEDIATE'")),
    )

    op.create_table(
        "notification_digest_items",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "notification_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("notifications.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("frequency", sa.String(length=24), nullable=False),
        sa.Column("digest_key", sa.String(length=128), nullable=False, unique=True),
        sa.Column("status", sa.String(length=20), nullable=False, server_default=sa.text("'PENDING'")),
        sa.Column("sent_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
    )
    op.create_index("ix_notification_digest_items_user_id", "notification_digest_items", ["user_id"])
    op.create_index("ix_notification_digest_items_notification_id", "notification_digest_items", ["notification_id"])
    op.create_index("ix_notification_digest_items_frequency", "notification_digest_items", ["frequency"])
    op.create_index("ix_notification_digest_items_status", "notification_digest_items", ["status"])
    op.create_index("ix_notif_digest_pending", "notification_digest_items", ["status", "frequency", "user_id"])


def downgrade() -> None:
    op.drop_index("ix_notif_digest_pending", table_name="notification_digest_items")
    op.drop_index("ix_notification_digest_items_status", table_name="notification_digest_items")
    op.drop_index("ix_notification_digest_items_frequency", table_name="notification_digest_items")
    op.drop_index("ix_notification_digest_items_notification_id", table_name="notification_digest_items")
    op.drop_index("ix_notification_digest_items_user_id", table_name="notification_digest_items")
    op.drop_table("notification_digest_items")

    op.drop_column("notification_preferences", "delivery_frequency")
    op.drop_column("notification_preferences", "timezone")
    op.drop_column("notification_preferences", "quiet_hours_end")
    op.drop_column("notification_preferences", "quiet_hours_start")
    op.drop_column("notification_preferences", "quiet_hours_enabled")
    op.drop_column("notification_preferences", "category_preferences")
