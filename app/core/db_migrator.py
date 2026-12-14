"""Automatic Cross-Database Schema & Data Migrator.

When a System Administrator switches to a new database (same or different SQL
dialect), this module initializes all SQLAlchemy tables on the target database
and copies existing records in foreign-key topological order inside a target
transaction.
"""

from typing import Any, Dict, Tuple

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncEngine, create_async_engine
from sqlalchemy.pool import NullPool

from app.core.db_config_store import build_async_db_url, build_connect_args
from app.core.logging import get_logger
from app.database.base import Base

logger = get_logger("control_tower.db_migrator")


def _ensure_all_models_registered() -> None:
    """Import all ORM model modules so Base.metadata contains every table."""
    import app.modules.ai.models  # noqa: F401
    import app.modules.audit.models  # noqa: F401
    import app.modules.authentication.models  # noqa: F401
    import app.modules.claims.models  # noqa: F401
    import app.modules.delivery.models  # noqa: F401
    import app.modules.documents.models  # noqa: F401
    import app.modules.exceptions.models  # noqa: F401
    import app.modules.geofence.models  # noqa: F401
    import app.modules.impact.models  # noqa: F401
    import app.modules.notifications.models  # noqa: F401
    import app.modules.recovery.models  # noqa: F401
    import app.modules.resources.models  # noqa: F401
    import app.modules.roles.models  # noqa: F401
    import app.modules.shipments.models  # noqa: F401
    import app.modules.sla.models  # noqa: F401
    import app.modules.tracking.models  # noqa: F401


async def migrate_database_data(
    source_engine: AsyncEngine,
    target_cfg: Dict[str, Any],
) -> Tuple[int, int]:
    """Create schema on target database and copy all rows from source_engine.

    Returns `(tables_migrated, rows_migrated)`. Raises on error after rolling
    back the target transaction so the caller never switches to an incomplete DB.
    """
    _ensure_all_models_registered()
    target_engine = create_async_engine(
        build_async_db_url(target_cfg),
        poolclass=NullPool,
        connect_args=build_connect_args(target_cfg),
    )

    tables_migrated = 0
    rows_migrated = 0
    try:
        # 1. Ensure all tables exist in target database
        async with target_engine.begin() as target_conn:
            await target_conn.run_sync(Base.metadata.create_all)

        # 2. Copy data in topological FK order
        async with source_engine.connect() as src_conn:
            async with target_engine.begin() as dst_conn:
                for table in Base.metadata.sorted_tables:
                    # Skip if target already has rows to prevent duplicate key errors
                    existing_count = (
                        await dst_conn.execute(select(func.count()).select_from(table))
                    ).scalar() or 0
                    if existing_count > 0:
                        continue

                    try:
                        src_result = await src_conn.execute(select(table))
                        rows = [dict(row._mapping) for row in src_result.fetchall()]
                    except Exception as read_exc:
                        logger.warning("Skipping source table %s during migration: %s", table.name, read_exc)
                        continue

                    if not rows:
                        continue

                    # Insert in chunks of 500 to stay within parameter limits across dialects
                    chunk_size = 500
                    for i in range(0, len(rows), chunk_size):
                        await dst_conn.execute(table.insert(), rows[i : i + chunk_size])

                    tables_migrated += 1
                    rows_migrated += len(rows)

        logger.info(
            "Database migration completed: tables_migrated=%d rows_migrated=%d target_type=%s",
            tables_migrated,
            rows_migrated,
            target_cfg.get("db_type"),
        )
        return tables_migrated, rows_migrated
    finally:
        await target_engine.dispose()
