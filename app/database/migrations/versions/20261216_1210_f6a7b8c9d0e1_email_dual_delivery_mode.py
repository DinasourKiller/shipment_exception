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
    op.add_column(
        "email_configurations",
        sa.Column("delivery_mode", sa.String(length=32), nullable=False, server_default="SMTP_GATEWAY"),
    )
    op.add_column(
        "email_configurations",
        sa.Column("api_provider", sa.String(length=32), nullable=True, server_default="RESEND"),
    )
    op.add_column(
        "email_configurations",
        sa.Column("api_endpoint", sa.String(length=500), nullable=True),
    )
    op.add_column(
        "email_configurations",
        sa.Column("api_key", sa.String(length=500), nullable=True),
    )
    op.add_column(
        "email_configurations",
        sa.Column("fallback_to_in_app", sa.Boolean(), nullable=False, server_default=sa.text("true")),
    )


def downgrade() -> None:
    op.drop_column("email_configurations", "fallback_to_in_app")
    op.drop_column("email_configurations", "api_key")
    op.drop_column("email_configurations", "api_endpoint")
    op.drop_column("email_configurations", "api_provider")
    op.drop_column("email_configurations", "delivery_mode")
