"""Read-only database schema readiness validation for TransitIQ.

Responsibilities:
- Validate PostgreSQL database compatibility.
- Verify the connected database identity.
- Verify the active PostgreSQL schema.
- Discover the required Alembic migration heads.
- Verify the current database migration revision.
- Verify required application tables.
- Verify required application columns.
- Return structured readiness diagnostics.

This module does not execute migrations, create tables,
alter columns, or modify business data.
"""

from dataclasses import dataclass, field
from importlib import import_module
from pathlib import Path
from typing import List, Optional, Tuple

from alembic.migration import MigrationContext
from alembic.script import ScriptDirectory

from sqlalchemy import inspect, text
from sqlalchemy.engine import Connection
from sqlalchemy.ext.asyncio import AsyncEngine

from app.core.logging import get_logger
from app.database.base import Base


logger = get_logger("control_tower.schema_readiness")


SUPPORTED_DATABASE_TYPE = "postgresql"
SUPPORTED_SCHEMA = "public"


MODEL_MODULES: Tuple[str, ...] = (
    "app.modules.authentication.models",
    "app.modules.roles.models",
    "app.modules.shipments.models",
    "app.modules.tracking.models",
    "app.modules.exceptions.models",
    "app.modules.impact.models",
    "app.modules.recovery.models",
    "app.modules.notifications.models",
    "app.modules.audit.models",
    "app.modules.delivery.models",
    "app.modules.claims.models",
    "app.modules.geofence.models",
    "app.modules.sla.models",
    "app.modules.finance.models",
    "app.modules.resources.models",
    "app.modules.schedules.models",
    "app.modules.documents.models",
    "app.modules.ai.models",
    "app.modules.integrations_config.models",
    "app.modules.intelligence.models",
)


class SchemaNotReadyError(RuntimeError):
    """Raised when a database is not ready for TransitIQ."""


@dataclass
class SchemaReadinessResult:
    """Structured database readiness result."""

    ready: bool = False

    database_type: Optional[str] = None

    database_name: Optional[str] = None

    schema_name: Optional[str] = None

    expected_revisions: Tuple[str, ...] = field(
        default_factory=tuple
    )

    current_revisions: Tuple[str, ...] = field(
        default_factory=tuple
    )

    expected_table_count: int = 0

    existing_table_count: int = 0

    missing_tables: List[str] = field(
        default_factory=list
    )

    missing_columns: List[str] = field(
        default_factory=list
    )

    unexpected_tables: List[str] = field(
        default_factory=list
    )

    issues: List[str] = field(
        default_factory=list
    )


def register_all_models() -> None:
    """Register all TransitIQ ORM domain models."""

    for module_name in MODEL_MODULES:
        import_module(module_name)


def get_expected_migration_heads() -> Tuple[str, ...]:
    """Discover the migration heads from the Alembic scripts."""

    migrations_directory = (
        Path(__file__).resolve().parent / "migrations"
    )

    if not migrations_directory.is_dir():
        raise SchemaNotReadyError(
            "Alembic migration directory was not found."
        )

    script_directory = ScriptDirectory(
        str(migrations_directory)
    )

    heads = tuple(
        sorted(script_directory.get_heads())
    )

    if not heads:
        raise SchemaNotReadyError(
            "No Alembic migration heads were found."
        )

    if len(heads) != 1:
        raise SchemaNotReadyError(
            "Unexpected multiple Alembic migration heads."
        )

    return heads


def _inspect_schema(
    connection: Connection,
    expected_database: Optional[str] = None,
) -> SchemaReadinessResult:
    """Inspect the connected database without changing its schema."""

    result = SchemaReadinessResult(
        database_type=connection.dialect.name
    )

    if result.database_type != SUPPORTED_DATABASE_TYPE:

        result.issues.append(
            "Operational database validation currently requires "
            "PostgreSQL."
        )

        return result

    register_all_models()

    result.expected_revisions = (
        get_expected_migration_heads()
    )

    # ---------------------------------------------------------
    # 1. Verify actual connected database identity
    # ---------------------------------------------------------

    identity = connection.execute(
        text(
            "SELECT current_database(), current_schema()"
        )
    ).one()

    result.database_name = identity[0]
    result.schema_name = identity[1]

    if (
        expected_database is not None
        and result.database_name != expected_database
    ):

        result.issues.append(
            "Connected database does not match the expected "
            "database name."
        )

    if result.schema_name != SUPPORTED_SCHEMA:

        result.issues.append(
            "Active database schema must be public."
        )

        return result

    # ---------------------------------------------------------
    # 2. Verify Alembic revision
    # ---------------------------------------------------------

    migration_context = MigrationContext.configure(
        connection=connection,
        opts={
            "version_table": "alembic_version",
            "version_table_schema": SUPPORTED_SCHEMA,
        },
    )

    result.current_revisions = tuple(
        sorted(migration_context.get_current_heads())
    )

    if not result.current_revisions:

        result.issues.append(
            "Database has no recorded Alembic migration revision."
        )

    elif (
        result.current_revisions
        != result.expected_revisions
    ):

        result.issues.append(
            "Database migration revision does not match "
            "the application migration head."
        )

    # ---------------------------------------------------------
    # 3. Inspect required database tables
    # ---------------------------------------------------------

    inspector = inspect(connection)

    expected_tables = {}

    for table in Base.metadata.tables.values():

        if table.schema not in (
            None,
            SUPPORTED_SCHEMA,
        ):
            raise SchemaNotReadyError(
                "An ORM model uses an unsupported database schema."
            )

        expected_tables[table.name] = table

    actual_tables = set(
        inspector.get_table_names(
            schema=SUPPORTED_SCHEMA
        )
    )

    application_tables = (
        actual_tables - {"alembic_version"}
    )

    result.expected_table_count = len(
        expected_tables
    )

    result.existing_table_count = len(
        application_tables
    )

    result.missing_tables = sorted(
        set(expected_tables) - application_tables
    )

    result.unexpected_tables = sorted(
        application_tables - set(expected_tables)
    )

    if result.missing_tables:

        result.issues.append(
            f"Missing required database tables: "
            f"{len(result.missing_tables)}."
        )

    # ---------------------------------------------------------
    # 4. Verify required database columns
    # ---------------------------------------------------------

    available_tables = sorted(
        set(expected_tables) & application_tables
    )

    if available_tables:

        reflected_columns = inspector.get_multi_columns(
            schema=SUPPORTED_SCHEMA,
            filter_names=available_tables,
        )

        for table_name in available_tables:

            model_table = expected_tables[table_name]

            expected_columns = {
                column.name
                for column in model_table.columns
            }

            database_columns = {
                column["name"]
                for column in reflected_columns.get(
                    (SUPPORTED_SCHEMA, table_name),
                    [],
                )
            }

            missing_columns = (
                expected_columns - database_columns
            )

            for column_name in sorted(missing_columns):

                result.missing_columns.append(
                    f"{table_name}.{column_name}"
                )

    if result.missing_columns:

        result.issues.append(
            f"Missing required database columns: "
            f"{len(result.missing_columns)}."
        )

    # ---------------------------------------------------------
    # 5. Final readiness result
    # ---------------------------------------------------------

    result.ready = not result.issues

    return result


async def check_schema_readiness(
    engine: AsyncEngine,
    expected_database: Optional[str] = None,
) -> SchemaReadinessResult:
    """Perform read-only database readiness validation."""

    if engine.dialect.name != SUPPORTED_DATABASE_TYPE:

        return SchemaReadinessResult(
            ready=False,
            database_type=engine.dialect.name,
            issues=[
                "Operational database validation currently "
                "requires PostgreSQL."
            ],
        )

    target_database = (
        expected_database
        if expected_database is not None
        else engine.url.database
    )

    try:

        async with engine.connect() as connection:

            async with connection.begin():

                # Enforce read-only validation at transaction level.
                await connection.execute(
                    text("SET TRANSACTION READ ONLY")
                )

                result = await connection.run_sync(
                    _inspect_schema,
                    target_database,
                )

        if result.ready:

            logger.info(
                "Database schema readiness validation passed."
            )

        else:

            logger.warning(
                "Database schema readiness validation failed "
                "with %d issue(s).",
                len(result.issues),
            )

        return result

    except Exception as exc:

        logger.error(
            "Database schema inspection failed (%s).",
            type(exc).__name__,
        )

        return SchemaReadinessResult(
            ready=False,
            database_type=engine.dialect.name,
            issues=[
                "Database schema inspection failed. "
                "Verify connectivity, permissions, "
                "configuration and migration history."
            ],
        )


async def assert_schema_ready(
    engine: AsyncEngine,
    expected_database: Optional[str] = None,
) -> SchemaReadinessResult:
    """Require successful database schema validation."""

    result = await check_schema_readiness(
        engine=engine,
        expected_database=expected_database,
    )

    if not result.ready:

        raise SchemaNotReadyError(
            "Database is not ready for TransitIQ. "
            + " ".join(result.issues)
        )

    return result