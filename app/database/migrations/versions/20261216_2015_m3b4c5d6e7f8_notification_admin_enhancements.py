
"""Phase 9: Add failover/health columns to email_configurations,
routing columns to action_email_rules, and notification_templates,
sla_escalation_policies, delivery_callback_events tables.

Revision ID: m3b4c5d6e7f8
Revises: l2a3b4c5d6e7
Create Date: 2026-12-16 20:15:00.000000+00:00
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql


revision = "m3b4c5d6e7f8"
down_revision = "l2a3b4c5d6e7"
branch_labels = None
depends_on = None


def upgrade() -> None:

    # ==========================================================
    # 0. Phase 1.2: Create missing historical action email rules
    # ==========================================================

    op.execute("""
        CREATE TABLE IF NOT EXISTS action_email_rules (
            id UUID PRIMARY KEY,
            action_event VARCHAR(80) NOT NULL,
            event_label VARCHAR(150) NOT NULL,
            description TEXT NOT NULL,
            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            recipient_roles JSONB NOT NULL DEFAULT '[]'::jsonb,
            custom_emails JSONB NOT NULL DEFAULT '[]'::jsonb,
            subject_template VARCHAR(255) NOT NULL,
            body_template TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    """)

    op.execute("""
        CREATE UNIQUE INDEX IF NOT EXISTS ix_action_email_rules_action_event
        ON action_email_rules (action_event)
    """)

    op.execute("""
        CREATE INDEX IF NOT EXISTS ix_action_email_rules_id
        ON action_email_rules (id)
    """)

    # ==========================================================
    # 1. EmailConfiguration failover, health and rate limits
    # ==========================================================

    op.add_column(
        "email_configurations",
        sa.Column(
            "secondary_enabled",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )

    op.add_column(
        "email_configurations",
        sa.Column("secondary_delivery_mode", sa.String(length=32), nullable=True),
    )

    op.add_column(
        "email_configurations",
        sa.Column("secondary_api_provider", sa.String(length=32), nullable=True),
    )

    op.add_column(
        "email_configurations",
        sa.Column("secondary_api_endpoint", sa.String(length=500), nullable=True),
    )

    op.add_column(
        "email_configurations",
        sa.Column("secondary_api_key", sa.String(length=500), nullable=True),
    )

    op.add_column(
        "email_configurations",
        sa.Column("secondary_smtp_host", sa.String(length=255), nullable=True),
    )

    op.add_column(
        "email_configurations",
        sa.Column("secondary_smtp_port", sa.Integer(), nullable=True),
    )

    op.add_column(
        "email_configurations",
        sa.Column("secondary_security_protocol", sa.String(length=20), nullable=True),
    )

    op.add_column(
        "email_configurations",
        sa.Column("secondary_smtp_username", sa.String(length=255), nullable=True),
    )

    op.add_column(
        "email_configurations",
        sa.Column("secondary_smtp_password", sa.String(length=255), nullable=True),
    )

    op.add_column(
        "email_configurations",
        sa.Column(
            "provider_health_status",
            sa.String(length=32),
            nullable=False,
            server_default=sa.text("'HEALTHY'"),
        ),
    )

    op.add_column(
        "email_configurations",
        sa.Column(
            "consecutive_failures",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("0"),
        ),
    )

    op.add_column(
        "email_configurations",
        sa.Column("circuit_open_until", sa.DateTime(timezone=True), nullable=True),
    )

    op.add_column(
        "email_configurations",
        sa.Column("last_success_at", sa.DateTime(timezone=True), nullable=True),
    )

    op.add_column(
        "email_configurations",
        sa.Column("last_failure_at", sa.DateTime(timezone=True), nullable=True),
    )

    op.add_column(
        "email_configurations",
        sa.Column("last_failure_reason", sa.String(length=500), nullable=True),
    )

    op.add_column(
        "email_configurations",
        sa.Column(
            "rate_limit_per_minute",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("60"),
        ),
    )

    # ==========================================================
    # 2. ActionEmailRule routing extensions
    # ==========================================================

    op.add_column(
        "action_email_rules",
        sa.Column(
            "recipient_audience",
            sa.String(length=64),
            nullable=False,
            server_default=sa.text("'OPERATIONAL'"),
        ),
    )

    op.add_column(
        "action_email_rules",
        sa.Column(
            "delivery_channel",
            sa.String(length=32),
            nullable=False,
            server_default=sa.text("'EMAIL_AND_IN_APP'"),
        ),
    )

    op.add_column(
        "action_email_rules",
        sa.Column(
            "min_priority",
            sa.String(length=20),
            nullable=False,
            server_default=sa.text("'LOW'"),
        ),
    )

    op.add_column(
        "action_email_rules",
        sa.Column(
            "is_mandatory",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )

    op.add_column(
        "action_email_rules",
        sa.Column(
            "cooldown_minutes",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("0"),
        ),
    )

    # ==========================================================
    # 3. Versioned notification templates
    # ==========================================================

    op.create_table(
        "notification_templates",

        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            nullable=False,
        ),

        sa.Column("template_key", sa.String(length=80), nullable=False),

        sa.Column(
            "channel",
            sa.String(length=20),
            nullable=False,
            server_default=sa.text("'EMAIL'"),
        ),

        sa.Column(
            "role_scope",
            sa.String(length=64),
            nullable=False,
            server_default=sa.text("'ALL'"),
        ),

        sa.Column(
            "locale",
            sa.String(length=16),
            nullable=False,
            server_default=sa.text("'en'"),
        ),

        sa.Column(
            "version",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("1"),
        ),

        sa.Column(
            "status",
            sa.String(length=20),
            nullable=False,
            server_default=sa.text("'DRAFT'"),
        ),

        sa.Column(
            "subject_template",
            sa.String(length=255),
            nullable=False,
        ),

        sa.Column("body_template", sa.Text(), nullable=False),

        sa.Column(
            "allowed_variables",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[]'::jsonb"),
        ),

        sa.Column(
            "created_by_id",
            postgresql.UUID(as_uuid=True),
            nullable=True,
        ),

        sa.Column(
            "published_at",
            sa.DateTime(timezone=True),
            nullable=True,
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

        sa.UniqueConstraint(
            "template_key",
            "channel",
            "role_scope",
            "locale",
            "version",
            name="uq_notif_template_ver",
        ),
    )

    op.create_index(
        "ix_notification_templates_template_key",
        "notification_templates",
        ["template_key"],
    )

    op.create_index(
        "ix_notification_templates_status",
        "notification_templates",
        ["status"],
    )

    # ==========================================================
    # 4. SLA escalation policies
    # ==========================================================

    op.create_table(
        "sla_escalation_policies",

        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            nullable=False,
        ),

        sa.Column(
            "policy_code",
            sa.String(length=64),
            nullable=False,
            unique=True,
        ),

        sa.Column("name", sa.String(length=150), nullable=False),

        sa.Column(
            "warning_thresholds",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[50, 75, 90, 100, 125]'::jsonb"),
        ),

        sa.Column(
            "escalation_roles",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text(
                "'[\"System Administrator\", "
                "\"Control Tower Analyst\", "
                "\"Carrier\"]'::jsonb"
            ),
        ),

        sa.Column(
            "reminder_interval_minutes",
            sa.Integer(),
            nullable=False,
            server_default=sa.text("30"),
        ),

        sa.Column(
            "channels",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'[\"EMAIL\", \"IN_APP\"]'::jsonb"),
        ),

        sa.Column(
            "is_active",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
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

    # ==========================================================
    # 5. Delivery callback events
    # ==========================================================

    op.create_table(
        "delivery_callback_events",

        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            primary_key=True,
            nullable=False,
        ),

        sa.Column(
            "provider",
            sa.String(length=32),
            nullable=False,
        ),

        sa.Column(
            "provider_message_id",
            sa.String(length=255),
            nullable=False,
        ),

        sa.Column(
            "callback_event_id",
            sa.String(length=255),
            nullable=False,
            unique=True,
        ),

        sa.Column(
            "event_type",
            sa.String(length=32),
            nullable=False,
        ),

        sa.Column(
            "payload",
            postgresql.JSONB(astext_type=sa.Text()),
            nullable=False,
            server_default=sa.text("'{}'::jsonb"),
        ),

        sa.Column(
            "received_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
    )

    op.create_index(
        "ix_delivery_callback_events_provider",
        "delivery_callback_events",
        ["provider"],
    )

    op.create_index(
        "ix_delivery_callback_events_provider_message_id",
        "delivery_callback_events",
        ["provider_message_id"],
    )

    op.create_index(
        "ix_delivery_callback_events_event_type",
        "delivery_callback_events",
        ["event_type"],
    )


def downgrade() -> None:

    # ==========================================================
    # 1. Delivery callback events
    # ==========================================================

    op.drop_index(
        "ix_delivery_callback_events_event_type",
        table_name="delivery_callback_events",
    )

    op.drop_index(
        "ix_delivery_callback_events_provider_message_id",
        table_name="delivery_callback_events",
    )

    op.drop_index(
        "ix_delivery_callback_events_provider",
        table_name="delivery_callback_events",
    )

    op.drop_table("delivery_callback_events")

    # ==========================================================
    # 2. SLA escalation policies
    # ==========================================================

    op.drop_table("sla_escalation_policies")

    # ==========================================================
    # 3. Notification templates
    # ==========================================================

    op.drop_index(
        "ix_notification_templates_status",
        table_name="notification_templates",
    )

    op.drop_index(
        "ix_notification_templates_template_key",
        table_name="notification_templates",
    )

    op.drop_table("notification_templates")

    # ==========================================================
    # 4. Remove action email rule routing extensions
    # Preserve the historical baseline table and records
    # ==========================================================

    for col in (
        "cooldown_minutes",
        "is_mandatory",
        "min_priority",
        "delivery_channel",
        "recipient_audience",
    ):
        op.drop_column("action_email_rules", col)

    # ==========================================================
    # 5. Remove email configuration extensions
    # ==========================================================

    for col in (
        "rate_limit_per_minute",
        "last_failure_reason",
        "last_failure_at",
        "last_success_at",
        "circuit_open_until",
        "consecutive_failures",
        "provider_health_status",
        "secondary_smtp_password",
        "secondary_smtp_username",
        "secondary_security_protocol",
        "secondary_smtp_port",
        "secondary_smtp_host",
        "secondary_api_key",
        "secondary_api_endpoint",
        "secondary_api_provider",
        "secondary_delivery_mode",
        "secondary_enabled",
    ):
        op.drop_column("email_configurations", col)
