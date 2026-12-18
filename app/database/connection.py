"""Database Connection & Session Management Module.

Provides SQLAlchemy 2.x asynchronous engine, session factory,
FastAPI dependency injection, and active connection health verification.
"""

import sys
import time
from typing import Any, AsyncGenerator, Dict, Optional, Tuple
from sqlalchemy import text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import AsyncAdaptedQueuePool, NullPool

from app.config import get_settings
from app.core.db_config_store import (
    build_async_db_url,
    build_connect_args,
    load_runtime_db_config,
)
from app.core.logging import get_logger

logger = get_logger("control_tower.database")
settings = get_settings()

# Use NullPool during automated testing to prevent connection leaks across async loops
is_testing = "pytest" in sys.modules or settings.ENVIRONMENT.lower() in ("test", "testing")


def _build_engine_from_config(cfg: Dict[str, Any]) -> AsyncEngine:
    """Create an AsyncEngine from a validated runtime database config dict."""
    db_type = str(cfg.get("db_type") or "postgresql").lower()
    engine_kwargs: Dict[str, Any] = {
        "echo": settings.DEBUG,
        "future": True,
    }
    connect_args = build_connect_args(cfg)
    if connect_args:
        engine_kwargs["connect_args"] = connect_args

    if is_testing or db_type == "sqlite":
        engine_kwargs["poolclass"] = NullPool
    else:
        engine_kwargs.update(
            {
                "poolclass": AsyncAdaptedQueuePool,
                "pool_size": int(cfg.get("pool_size") or settings.DATABASE_POOL_SIZE),
                "max_overflow": int(cfg.get("max_overflow") if cfg.get("max_overflow") is not None else settings.DATABASE_MAX_OVERFLOW),
                "pool_timeout": int(cfg.get("pool_timeout") or settings.DATABASE_POOL_TIMEOUT),
                "pool_pre_ping": True,
            }
        )
    return create_async_engine(build_async_db_url(cfg), **engine_kwargs)


async_engine: AsyncEngine = _build_engine_from_config(load_runtime_db_config())

# Async session factory
AsyncSessionLocal: async_sessionmaker[AsyncSession] = async_sessionmaker(
    bind=async_engine,
    class_=AsyncSession,
    expire_on_commit=False,
    autoflush=False,
    autocommit=False,
)


async def get_db_session() -> AsyncGenerator[AsyncSession, None]:
    """FastAPI dependency yielding an asynchronous database session.

    Enforces transactional boundary: commits on success, rollbacks on exception.
    """
    async with AsyncSessionLocal() as session:
        try:
            yield session
            await session.commit()
        except Exception:
            await session.rollback()
            raise
        finally:
            await session.close()


async def check_database_health() -> Tuple[bool, Optional[str]]:
    """Verify live PostgreSQL connectivity by executing a lightweight query."""
    try:
        async with async_engine.connect() as conn:
            result = await conn.execute(text("SELECT 1"))
            scalar = result.scalar()
            await conn.rollback()
            if scalar == 1:
                return True, "healthy"
            return False, f"Unexpected healthcheck return: {scalar}"
    except Exception as exc:
        logger.error(f"Database health verification failed: {exc}", exc_info=True)
        return False, str(exc)


async def test_database_connection(cfg: Dict[str, Any]) -> Tuple[bool, float, str]:
    """Probe connectivity against a candidate PostgreSQL config without mutating the active pool."""
    start = time.perf_counter()
    connect_args = build_connect_args(cfg)
    probe_engine = create_async_engine(
        build_async_db_url(cfg),
        poolclass=NullPool,
        connect_args=connect_args,
    )
    try:
        async with probe_engine.connect() as conn:
            val = (await conn.execute(text("SELECT 1"))).scalar()
            await conn.rollback()
        latency_ms = round((time.perf_counter() - start) * 1000, 1)
        if val == 1:
            return True, latency_ms, f"PostgreSQL handshake succeeded in {latency_ms}ms."
        return False, latency_ms, "Unexpected database probe response."
    except Exception as exc:
        latency_ms = round((time.perf_counter() - start) * 1000, 1)
        # Sanitize error message so credentials/DSNs are never exposed
        logger.warning("Database connection test failed: %s", type(exc).__name__)
        return False, latency_ms, f"Connection failed ({type(exc).__name__}). Verify host, port, credentials, and SSL mode."
    finally:
        await probe_engine.dispose()


async def reconfigure_database_engine(
    cfg: Dict[str, Any],
) -> None:
    """Prevent runtime database engine switching.

    Database configuration changes must be applied through
    a controlled application restart after validating the
    target database.
    """

    raise RuntimeError(
        "Runtime database engine switching is disabled. "
        "Validate the target database configuration and "
        "schema, then restart the application and all "
        "background workers to activate the new database."
    )


async def validate_target_database_for_activation(cfg: Dict[str, Any]):
    """Validate target PostgreSQL connectivity, Alembic revision, and schema readiness using NullPool."""
    from app.database.schema_readiness import assert_schema_ready

    db_type = str(cfg.get("db_type") or "").strip().lower()
    if db_type != "postgresql":
        raise ValueError(f"Unsupported database engine '{db_type}' for activation. Only PostgreSQL is supported.")

    probe_engine = create_async_engine(
        build_async_db_url(cfg),
        poolclass=NullPool,
        connect_args=build_connect_args(cfg),
    )
    try:
        return await assert_schema_ready(probe_engine)
    finally:
        await probe_engine.dispose()


async def check_target_writes_since(cfg: Dict[str, Any], since_iso: str) -> int:
    """Count audit or business writes recorded in target DB since activation timestamp."""
    from datetime import datetime

    since_dt = datetime.fromisoformat(since_iso)
    probe_engine = create_async_engine(
        build_async_db_url(cfg),
        poolclass=NullPool,
        connect_args=build_connect_args(cfg),
    )
    try:
        async with probe_engine.connect() as conn:
            cnt = (
                await conn.execute(
                    text("SELECT COUNT(*) FROM public.system_audit_logs WHERE timestamp >= :since_dt"),
                    {"since_dt": since_dt},
                )
            ).scalar()
            return int(cnt or 0)
    finally:
        await probe_engine.dispose()
