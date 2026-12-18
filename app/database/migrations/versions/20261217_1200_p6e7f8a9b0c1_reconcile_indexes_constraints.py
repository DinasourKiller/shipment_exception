"""Reconcile database indexes and uniqueness constraints.

Revision ID: p6e7f8a9b0c1
Revises: o5d6e7f8a9b0
Create Date: 2026-12-17 12:00:00+00:00

Phase 1.2.5B - Database index and constraint stabilization.

Responsibilities:
- Preserve active exception deduplication.
- Preserve document entity lookup indexes.
- Add missing document secondary indexes.
- Preserve historical recovery action indexes.
- Preserve exchange rate uniqueness.
- Preserve notification outbox event uniqueness.
- Remove verified redundant standalone unique indexes.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "p6e7f8a9b0c1"
down_revision: Union[str, None] = "o5d6e7f8a9b0"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _ensure_unique_constraint(
    table_name: str,
    column_name: str,
    constraint_name: str,
) -> None:
    """Ensure the required named unique constraint exists."""

    inspector = sa.inspect(op.get_bind())

    constraints = inspector.get_unique_constraints(
        table_name
    )

    for constraint in constraints:

        existing_name = constraint.get("name")

        existing_columns = constraint.get("column_names")

        if existing_name == constraint_name:

            if existing_columns != [column_name]:
                raise RuntimeError(
                    f"Unexpected column definition for "
                    f"constraint {constraint_name}."
                )

            return

        if existing_columns == [column_name]:
            raise RuntimeError(
                f"An equivalent unique constraint with a "
                f"different name already exists on "
                f"{table_name}.{column_name}. "
                f"Manual review is required."
            )

    op.create_unique_constraint(
        constraint_name,
        table_name,
        [column_name],
    )


def _drop_redundant_unique_index(
    table_name: str,
    column_name: str,
    index_name: str,
    protected_constraint: str,
) -> None:
    """Remove a standalone duplicate index only when uniqueness is preserved."""

    inspector = sa.inspect(op.get_bind())

    constraints = inspector.get_unique_constraints(
        table_name
    )

    constraint_exists = any(
        constraint.get("name") == protected_constraint
        and constraint.get("column_names") == [column_name]
        for constraint in constraints
    )

    if not constraint_exists:
        raise RuntimeError(
            f"Cannot remove index {index_name}. "
            f"Protected constraint "
            f"{protected_constraint} was not found."
        )

    indexes = inspector.get_indexes(table_name)

    for index in indexes:

        if index.get("name") != index_name:
            continue

        # Never remove an index supporting a constraint.
        if index.get("duplicates_constraint"):
            raise RuntimeError(
                f"Index {index_name} supports a database "
                f"constraint and must not be removed."
            )

        # Ensure the index is actually unique.
        if not index.get("unique"):
            raise RuntimeError(
                f"Index {index_name} has an unexpected "
                f"non-unique definition."
            )

        # Ensure the index uses the expected column.
        if index.get("column_names") != [column_name]:
            raise RuntimeError(
                f"Index {index_name} has unexpected columns."
            )

        options = index.get("dialect_options") or {}

        # Do not remove partial indexes.
        if options.get("postgresql_where") is not None:
            raise RuntimeError(
                f"Index {index_name} is a partial index. "
                f"Manual review is required."
            )

        # Do not remove indexes with additional included columns.
        if (
            index.get("include_columns")
            or options.get("postgresql_include")
        ):
            raise RuntimeError(
                f"Index {index_name} includes additional "
                f"columns. Manual review is required."
            )

        # Do not remove expression-based indexes.
        expressions = index.get("expressions")

        if expressions and expressions != [column_name]:
            raise RuntimeError(
                f"Index {index_name} contains expressions. "
                f"Manual review is required."
            )

        # Do not remove indexes with custom sorting or operator classes.
        if (
            index.get("column_sorting")
            or options.get("postgresql_ops")
        ):
            raise RuntimeError(
                f"Index {index_name} contains custom "
                f"index options. Manual review is required."
            )

        # Only remove the redundant standalone index.
        op.drop_index(
            index_name,
            table_name=table_name,
        )

        return


def upgrade() -> None:

    # ---------------------------------------------------------
    # 1. Preserve active exception deduplication
    # ---------------------------------------------------------

    op.execute("""
        CREATE UNIQUE INDEX IF NOT EXISTS
            uq_active_exception_correlation
        ON shipment_exceptions (
            shipment_id,
            correlation_id
        )
        WHERE correlation_id IS NOT NULL
        AND status NOT IN (
            'RESOLVED',
            'CLOSED',
            'DISMISSED'
        )
    """)

    # ---------------------------------------------------------
    # 2. Preserve document entity composite index
    # ---------------------------------------------------------

    op.execute("""
        CREATE INDEX IF NOT EXISTS
            ix_entity_documents_entity
        ON entity_documents (
            entity_type,
            entity_id
        )
    """)

    # ---------------------------------------------------------
    # 3. Add missing document secondary indexes
    # ---------------------------------------------------------

    op.execute("""
        CREATE INDEX IF NOT EXISTS
            ix_entity_documents_entity_type
        ON entity_documents (
            entity_type
        )
    """)

    op.execute("""
        CREATE INDEX IF NOT EXISTS
            ix_entity_documents_entity_id
        ON entity_documents (
            entity_id
        )
    """)

    op.execute("""
        CREATE INDEX IF NOT EXISTS
            ix_entity_documents_document_type
        ON entity_documents (
            document_type
        )
    """)

    # ---------------------------------------------------------
    # 4. Preserve historical recovery action index
    # ---------------------------------------------------------

    op.execute("""
        CREATE INDEX IF NOT EXISTS
            ix_recovery_action_items_plan_id
        ON recovery_action_items (
            recovery_plan_id
        )
    """)

    # ---------------------------------------------------------
    # 5. Preserve exchange rate uniqueness
    # ---------------------------------------------------------

    _ensure_unique_constraint(
        table_name="exchange_rate_records",
        column_name="currency_code",
        constraint_name="uq_exchange_rate_currency_code",
    )

    _drop_redundant_unique_index(
        table_name="exchange_rate_records",
        column_name="currency_code",
        index_name="ix_exchange_rate_records_currency_code",
        protected_constraint="uq_exchange_rate_currency_code",
    )

    # ---------------------------------------------------------
    # 6. Preserve notification outbox event uniqueness
    # ---------------------------------------------------------

    _ensure_unique_constraint(
        table_name="notification_outbox",
        column_name="event_id",
        constraint_name="notification_outbox_event_id_key",
    )

    _drop_redundant_unique_index(
        table_name="notification_outbox",
        column_name="event_id",
        index_name="ix_notification_outbox_event_id",
        protected_constraint="notification_outbox_event_id_key",
    )


def downgrade() -> None:
    """Prevent destructive rollback of historical schema objects."""

    raise NotImplementedError(
        "Automatic downgrade is intentionally disabled for "
        "this schema compatibility migration. Existing "
        "database indexes and constraints must be preserved. "
        "Restore a verified database backup if rollback "
        "is required."
    )