"""Add dual email delivery mode (SMTP Gateway vs HTTPS Email API) and in-app fallback.

Revision ID: f6a7b8c9d0e1
Revises: e5f6a7b8c9d0
Create Date: 2026-12-16 12:10:00.000000
"""

from alembic import op
import sqlalchemy as sa


revision = "f6a7b8c9d0e1"
down_revision = "e5f6a7b8c9d0"
branch_labels = None
depends_on = None


def upgrade() -> None:

    # Phase 1.2: Create missing historical email configuration baseline
    op.execute("""
        CREATE TABLE IF NOT EXISTS email_configurations (
            id UUID PRIMARY KEY,
            is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
            smtp_host VARCHAR(255) NOT NULL DEFAULT 'smtp.sendgrid.net',
            smtp_port INTEGER NOT NULL DEFAULT 587,
            security_protocol VARCHAR(20) NOT NULL DEFAULT 'STARTTLS',
            smtp_username VARCHAR(255),
            smtp_password VARCHAR(255),
            sender_name VARCHAR(255) NOT NULL
                DEFAULT 'BRIDGES Control Tower Alert',
            sender_email VARCHAR(255) NOT NULL
                DEFAULT 'alerts@controltower.corp',
            reply_to_email VARCHAR(255),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
    """)

    op.execute("""
        CREATE INDEX IF NOT EXISTS ix_email_configurations_id
        ON email_configurations (id)
    """)

    # Email delivery mode
    op.add_column(
        "email_configurations",
        sa.Column(
            "delivery_mode",
            sa.String(length=32),
            nullable=False,
            server_default="SMTP_GATEWAY",
        ),
    )

    # Email API provider
    op.add_column(
        "email_configurations",
        sa.Column(
            "api_provider",
            sa.String(length=32),
            nullable=True,
            server_default="RESEND",
        ),
    )

    # Email API endpoint
    op.add_column(
        "email_configurations",
        sa.Column(
            "api_endpoint",
            sa.String(length=500),
            nullable=True,
        ),
    )

    # Email API key
    op.add_column(
        "email_configurations",
        sa.Column(
            "api_key",
            sa.String(length=500),
            nullable=True,
        ),
    )

    # In-app notification fallback
    op.add_column(
        "email_configurations",
        sa.Column(
            "fallback_to_in_app",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
    )
    # op.add_column(
    #     "email_configurations",
    #     sa.Column("delivery_mode", sa.String(length=32), nullable=False, server_default="SMTP_GATEWAY"),
    # )
    # op.add_column(
    #     "email_configurations",
    #     sa.Column("api_provider", sa.String(length=32), nullable=True, server_default="RESEND"),
    # )
    # op.add_column(
    #     "email_configurations",
    #     sa.Column("api_endpoint", sa.String(length=500), nullable=True),
    # )
    # op.add_column(
    #     "email_configurations",
    #     sa.Column("api_key", sa.String(length=500), nullable=True),
    # )
    # op.add_column(
    #     "email_configurations",
    #     sa.Column("fallback_to_in_app", sa.Boolean(), nullable=False, server_default=sa.text("true")),
    # )


def downgrade() -> None:
    op.drop_column("email_configurations", "fallback_to_in_app")
    op.drop_column("email_configurations", "api_key")
    op.drop_column("email_configurations", "api_endpoint")
    op.drop_column("email_configurations", "api_provider")
    op.drop_column("email_configurations", "delivery_mode")
