"""Controlled PostgreSQL database migration verification.

Database transfers must be performed using PostgreSQL-native
backup and restore utilities.

This module provides read-only database snapshot collection
and migration verification. Runtime database migration and
live database switching are intentionally disabled.
"""

from dataclasses import dataclass
from typing import Any

from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncEngine

from app.database.base import Base
from app.database.schema_readiness import (
    assert_schema_ready,
    register_all_models,
)


@dataclass(frozen=True)
class DatabaseMigrationSnapshot:
    """Read-only representation of database migration state."""

    database_name: str
    revisions: tuple[str, ...]
    row_counts: dict[str, int]
    sequences: dict[str, tuple[int, bool]]

    @property
    def table_count(self) -> int:
        """Return the number of application tables."""
        return len(self.row_counts)

    @property
    def total_rows(self) -> int:
        """Return the total number of application records."""
        return sum(self.row_counts.values())


@dataclass(frozen=True)
class DatabaseMigrationVerification:
    """Result of comparing two database snapshots."""

    source_database: str
    target_database: str
    matched: bool
    differences: tuple[str, ...]


async def collect_migration_snapshot(
    engine: AsyncEngine,
) -> DatabaseMigrationSnapshot:
    """Collect schema revision, table counts and sequence states.

    This function performs only read operations.

    Database writes must be stopped externally when collecting
    snapshots for a controlled migration.
    """

    register_all_models()

    await assert_schema_ready(engine)

    row_counts: dict[str, int] = {}
    sequences: dict[str, tuple[int, bool]] = {}

    async with engine.connect() as connection:
        async with connection.begin():

            await connection.execute(
                text(
                    "SET TRANSACTION ISOLATION LEVEL "
                    "REPEATABLE READ, READ ONLY"
                )
            )

            database_name = (
                await connection.execute(
                    text("SELECT current_database()")
                )
            ).scalar_one()

            revision_result = await connection.execute(
                text(
                    """
                    SELECT version_num
                    FROM public.alembic_version
                    ORDER BY version_num
                    """
                )
            )

            revisions = tuple(revision_result.scalars().all())

            # Collect exact row counts for every mapped table.
            tables = sorted(
                Base.metadata.tables.values(),
                key=lambda table: table.fullname,
            )

            for table in tables:
                result = await connection.execute(
                    select(func.count()).select_from(table)
                )

                row_counts[table.fullname] = int(
                    result.scalar_one()
                )

            # Discover PostgreSQL sequences in the public schema.
            sequence_result = await connection.execute(
                text(
                    """
                    SELECT c.relname
                    FROM pg_catalog.pg_class AS c
                    JOIN pg_catalog.pg_namespace AS n
                        ON n.oid = c.relnamespace
                    WHERE n.nspname = 'public'
                      AND c.relkind = 'S'
                    ORDER BY c.relname
                    """
                )
            )

            sequence_names = sequence_result.scalars().all()

            identifier_preparer = (
                connection.dialect.identifier_preparer
            )

            for sequence_name in sequence_names:

                quoted_name = (
                    identifier_preparer.quote_identifier(
                        sequence_name
                    )
                )

                sequence_state = (
                    await connection.execute(
                        text(
                            "SELECT last_value, is_called "
                            f"FROM public.{quoted_name}"
                        )
                    )
                ).one()

                sequences[sequence_name] = (
                    int(sequence_state.last_value),
                    bool(sequence_state.is_called),
                )

    return DatabaseMigrationSnapshot(
        database_name=database_name,
        revisions=revisions,
        row_counts=row_counts,
        sequences=sequences,
    )


def compare_migration_snapshots(
    source: DatabaseMigrationSnapshot,
    target: DatabaseMigrationSnapshot,
) -> DatabaseMigrationVerification:
    """Compare source and target database snapshots."""

    differences: list[str] = []

    # Compare Alembic revisions.
    if source.revisions != target.revisions:
        differences.append(
            "Alembic revision mismatch: "
            f"source={source.revisions}, "
            f"target={target.revisions}"
        )

    # Compare application tables and row counts.
    all_tables = sorted(
        set(source.row_counts) | set(target.row_counts)
    )

    for table_name in all_tables:

        source_count = source.row_counts.get(table_name)
        target_count = target.row_counts.get(table_name)

        if source_count != target_count:
            differences.append(
                f"Table '{table_name}' mismatch: "
                f"source={source_count}, "
                f"target={target_count}"
            )

    # Compare sequence states.
    all_sequences = sorted(
        set(source.sequences) | set(target.sequences)
    )

    for sequence_name in all_sequences:

        source_state = source.sequences.get(sequence_name)
        target_state = target.sequences.get(sequence_name)

        if source_state != target_state:
            differences.append(
                f"Sequence '{sequence_name}' mismatch: "
                f"source={source_state}, "
                f"target={target_state}"
            )

    return DatabaseMigrationVerification(
        source_database=source.database_name,
        target_database=target.database_name,
        matched=not differences,
        differences=tuple(differences),
    )


async def verify_database_migration(
    source_engine: AsyncEngine,
    target_engine: AsyncEngine,
) -> DatabaseMigrationVerification:
    """Verify database migration without modifying either database."""

    source_snapshot = await collect_migration_snapshot(
        source_engine
    )

    target_snapshot = await collect_migration_snapshot(
        target_engine
    )

    return compare_migration_snapshots(
        source_snapshot,
        target_snapshot,
    )


async def migrate_database_data(
    source_engine: AsyncEngine,
    target_cfg: Any,
) -> None:
    """Prevent legacy runtime database migration calls."""

    raise RuntimeError(
        "Runtime database migration is disabled. "
        "Use PostgreSQL pg_dump and pg_restore during a "
        "controlled maintenance window, validate the target "
        "database, and restart the application explicitly."
    )