"""Normalize notification architecture: Notification enhancements, NotificationRecipient, NotificationDelivery, DeliveryAttempt.

Revision ID: h8c9d0e1f2a3
Revises: g7b8c9d0e1f2
Create Date: 2026-12-16 17:50:00.000000
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "h8c9d0e1f2a3"
down_revision = "g7b8c9d0e1f2"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # 1. Enhance notifications table in-place (preserving all existing records)
    op.add_column("notifications", sa.Column("source_event_ref", sa.String(length=120), nullable=True))
    op.add_column("notifications", sa.Column("category", sa.String(length=64), nullable=False, server_default="OPERATIONAL"))
    op.add_column("notifications", sa.Column("action_url", sa.String(length=500), nullable=True))
    op.add_column("notifications", sa.Column("action_required", sa.Boolean(), nullable=False, server_default=sa.text("false")))
    op.add_column("notifications", sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True))
    op.create_index("ix_notifications_source_event_ref", "notifications", ["source_event_ref"])
    op.create_index("ix_notifications_category", "notifications", ["category"])
    op.create_index("ix_notifications_created_at", "notifications", ["created_at"])

    # 2. Create notification_recipients table
    op.create_table(
        "notification_recipients",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("notification_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("notifications.id", ondelete="CASCADE"), nullable=False),
        sa.Column("recipient_user_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("audience_type", sa.String(length=32), nullable=False, server_default="DIRECT"),
        sa.Column("read_state", sa.String(length=20), nullable=False, server_default="UNREAD"),
        sa.Column("read_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("archived_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.UniqueConstraint("notification_id", "recipient_user_id", name="uq_notification_recipient_user"),
    )
    op.create_index("ix_notification_recipients_notification_id", "notification_recipients", ["notification_id"])
    op.create_index("ix_notification_recipients_recipient_user_id", "notification_recipients", ["recipient_user_id"])
    op.create_index("ix_notification_recipients_read_state", "notification_recipients", ["read_state"])
    op.create_index("ix_notif_recipients_user_unread", "notification_recipients", ["recipient_user_id", "read_state", "created_at"])

    # 3. Create notification_deliveries table
    op.create_table(
        "notification_deliveries",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("notification_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("notifications.id", ondelete="CASCADE"), nullable=False),
        sa.Column("notification_recipient_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("notification_recipients.id", ondelete="SET NULL"), nullable=True),
        sa.Column("external_destination", sa.String(length=255), nullable=True),
        sa.Column("channel", sa.String(length=20), nullable=False),
        sa.Column("provider", sa.String(length=64), nullable=True),
        sa.Column("delivery_status", sa.String(length=32), nullable=False, server_default="QUEUED"),
        sa.Column("provider_message_id", sa.String(length=255), nullable=True),
        sa.Column("idempotency_key", sa.String(length=128), nullable=True, unique=True),
        sa.Column("attempt_count", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("next_retry_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("accepted_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("delivered_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("failure_reason", sa.String(length=500), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.CheckConstraint(
            "notification_recipient_id IS NOT NULL OR external_destination IS NOT NULL",
            name="ck_notif_delivery_target_present",
        ),
    )
    op.create_index("ix_notification_deliveries_notification_id", "notification_deliveries", ["notification_id"])
    op.create_index("ix_notification_deliveries_notification_recipient_id", "notification_deliveries", ["notification_recipient_id"])
    op.create_index("ix_notification_deliveries_channel", "notification_deliveries", ["channel"])
    op.create_index("ix_notification_deliveries_delivery_status", "notification_deliveries", ["delivery_status"])
    op.create_index("ix_notification_deliveries_next_retry_at", "notification_deliveries", ["next_retry_at"])
    op.create_index("ix_notif_deliveries_status_retry", "notification_deliveries", ["delivery_status", "next_retry_at"])

    # 4. Create notification_delivery_attempts table
    op.create_table(
        "notification_delivery_attempts",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("delivery_id", postgresql.UUID(as_uuid=True), sa.ForeignKey("notification_deliveries.id", ondelete="CASCADE"), nullable=False),
        sa.Column("attempt_number", sa.Integer(), nullable=False),
        sa.Column("provider", sa.String(length=64), nullable=True),
        sa.Column("response_status", sa.String(length=64), nullable=True),
        sa.Column("error_classification", sa.String(length=64), nullable=True),
        sa.Column("processing_duration_ms", sa.Float(), nullable=True),
        sa.Column("attempted_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.text("now()")),
        sa.UniqueConstraint("delivery_id", "attempt_number", name="uq_notif_delivery_attempt_number"),
    )
    op.create_index("ix_notification_delivery_attempts_delivery_id", "notification_delivery_attempts", ["delivery_id"])
    op.create_index("ix_notif_delivery_attempts_delivery_ts", "notification_delivery_attempts", ["delivery_id", "attempted_at"])

    # 5. Backfill NotificationRecipient ONLY where ownership (recipient_id) is reliably known
    op.execute(
        """
        INSERT INTO notification_recipients (id, notification_id, recipient_user_id, audience_type, read_state, read_at, created_at)
        SELECT
            gen_random_uuid(),
            n.id,
            n.recipient_id,
            'DIRECT',
            CASE WHEN n.status = 'READ' THEN 'READ' ELSE 'UNREAD' END,
            n.read_at,
            n.created_at
        FROM notifications n
        WHERE n.recipient_id IS NOT NULL
        ON CONFLICT (notification_id, recipient_user_id) DO NOTHING
        """
    )

    # 6. Backfill NotificationDelivery for records with a known recipient or external destination
    op.execute(
        """
        INSERT INTO notification_deliveries (
            id, notification_id, notification_recipient_id, external_destination,
            channel, provider, delivery_status, attempt_count, accepted_at, delivered_at, failure_reason, created_at, updated_at
        )
        SELECT
            gen_random_uuid(),
            n.id,
            nr.id,
            n.recipient_email,
            n.channel,
            CASE WHEN n.channel = 'IN_APP' THEN 'IN_APP' ELSE 'LEGACY_EMAIL' END,
            CASE
                WHEN n.status = 'FAILED' THEN 'FAILED'
                WHEN n.channel = 'IN_APP' AND n.status IN ('SENT', 'READ') THEN 'DELIVERED'
                WHEN n.status IN ('SENT', 'READ') THEN 'ACCEPTED'
                ELSE 'QUEUED'
            END,
            1,
            CASE WHEN n.status IN ('SENT', 'READ') THEN n.sent_at ELSE NULL END,
            CASE WHEN n.channel = 'IN_APP' AND n.status IN ('SENT', 'READ') THEN n.sent_at ELSE NULL END,
            n.failed_reason,
            n.created_at,
            n.updated_at
        FROM notifications n
        LEFT JOIN notification_recipients nr
            ON nr.notification_id = n.id AND nr.recipient_user_id = n.recipient_id
        WHERE nr.id IS NOT NULL OR (n.recipient_email IS NOT NULL AND n.recipient_email <> '')
        """
    )


def downgrade() -> None:
    op.drop_index("ix_notif_delivery_attempts_delivery_ts", table_name="notification_delivery_attempts")
    op.drop_index("ix_notification_delivery_attempts_delivery_id", table_name="notification_delivery_attempts")
    op.drop_table("notification_delivery_attempts")

    op.drop_index("ix_notif_deliveries_status_retry", table_name="notification_deliveries")
    op.drop_index("ix_notification_deliveries_next_retry_at", table_name="notification_deliveries")
    op.drop_index("ix_notification_deliveries_delivery_status", table_name="notification_deliveries")
    op.drop_index("ix_notification_deliveries_channel", table_name="notification_deliveries")
    op.drop_index("ix_notification_deliveries_notification_recipient_id", table_name="notification_deliveries")
    op.drop_index("ix_notification_deliveries_notification_id", table_name="notification_deliveries")
    op.drop_table("notification_deliveries")

    op.drop_index("ix_notif_recipients_user_unread", table_name="notification_recipients")
    op.drop_index("ix_notification_recipients_read_state", table_name="notification_recipients")
    op.drop_index("ix_notification_recipients_recipient_user_id", table_name="notification_recipients")
    op.drop_index("ix_notification_recipients_notification_id", table_name="notification_recipients")
    op.drop_table("notification_recipients")

    op.drop_index("ix_notifications_created_at", table_name="notifications")
    op.drop_index("ix_notifications_category", table_name="notifications")
    op.drop_index("ix_notifications_source_event_ref", table_name="notifications")
    op.drop_column("notifications", "expires_at")
    op.drop_column("notifications", "action_required")
    op.drop_column("notifications", "action_url")
    op.drop_column("notifications", "category")
    op.drop_column("notifications", "source_event_ref")
