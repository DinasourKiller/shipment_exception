"""Alembic environment configuration for async SQLAlchemy migrations.

TransitIQ Phase 1.2.4:
Explicitly register all ORM model modules and enable reliable
database schema comparisons.
"""

import asyncio
from logging.config import fileConfig

from alembic import context
from sqlalchemy import pool
from sqlalchemy.engine import Connection
from sqlalchemy.ext.asyncio import create_async_engine

from app.core.db_config_store import (
    build_async_db_url,
    build_connect_args,
    load_runtime_db_config,
)
from app.database.base import Base


# ==============================================================
# 1. Register all TransitIQ ORM models
# ==============================================================

# Authentication
from app.modules.authentication import models as authentication_models  # noqa: F401

# Roles, Permissions and Association Tables
from app.modules.roles import models as roles_models  # noqa: F401

# Shipment Management
from app.modules.shipments import models as shipments_models  # noqa: F401

# Shipment Tracking and Telemetry
from app.modules.tracking import models as tracking_models  # noqa: F401

# Exception Management
from app.modules.exceptions import models as exceptions_models  # noqa: F401

# Impact Assessment
from app.modules.impact import models as impact_models  # noqa: F401

# Recovery Management
from app.modules.recovery import models as recovery_models  # noqa: F401

# Notifications and Transactional Outbox
from app.modules.notifications import models as notifications_models  # noqa: F401

# System Audit Logs
from app.modules.audit import models as audit_models  # noqa: F401

# Delivery Management
from app.modules.delivery import models as delivery_models  # noqa: F401

# Carrier Claims
from app.modules.claims import models as claims_models  # noqa: F401

# Geofencing and Dwell Monitoring
from app.modules.geofence import models as geofence_models  # noqa: F401

# Service Level Agreements and RAG
from app.modules.sla import models as sla_models  # noqa: F401

# Regional Finance and Exchange Rates
from app.modules.finance import models as finance_models  # noqa: F401

# Fleet and Carrier Resources
from app.modules.resources import models as resources_models  # noqa: F401

# Carrier Operational Schedules
from app.modules.schedules import models as schedules_models  # noqa: F401

# Entity Document Management
from app.modules.documents import models as documents_models  # noqa: F401

# AI Response Cache and Communication History
from app.modules.ai import models as ai_models  # noqa: F401

# Dynamic Integration Configuration
from app.modules.integrations_config import models as integrations_config_models  # noqa: F401

# Intelligence Platform
from app.modules.intelligence import models as intelligence_models  # noqa: F401


# ==============================================================
# 2. Alembic configuration
# ==============================================================

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)


# ==============================================================
# 3. SQLAlchemy target metadata
# ==============================================================

target_metadata = Base.metadata


# ==============================================================
# 4. Database connection configuration
# ==============================================================

database_config = load_runtime_db_config()

# Historical migrations are validated for PostgreSQL/public only.
if database_config["db_type"] != "postgresql":
    raise RuntimeError(
        "TransitIQ Alembic migrations require PostgreSQL."
    )

if database_config["schema_name"] != "public":
    raise RuntimeError(
        "TransitIQ migration history is validated only for the public schema."
    )

database_url = build_async_db_url(database_config)


# ==============================================================
# 5. Offline migration configuration
# ==============================================================

def run_migrations_offline() -> None:
    """Run migration operations without a database connection.

    Not all historical migrations support offline execution.
    Migrations requiring database inspection must run online.
    """


    context.configure(
        url=database_url,
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
        compare_type=True,
        compare_server_default=False,
    )

    with context.begin_transaction():
        context.run_migrations()


# ==============================================================
# 6. Online migration execution
# ==============================================================

def do_run_migrations(connection: Connection) -> None:
    """Execute Alembic migrations using a synchronous connection
    provided by the SQLAlchemy asynchronous engine.
    """

    context.configure(
        connection=connection,
        target_metadata=target_metadata,
        compare_type=True,
        compare_server_default=False,
    )

    with context.begin_transaction():
        context.run_migrations()


# ==============================================================
# 7. Async database connection lifecycle
# ==============================================================

async def run_async_migrations() -> None:
    """Create the migration connection and release it safely."""

    connectable = create_async_engine(
        database_url,
        poolclass=pool.NullPool,
        connect_args=build_connect_args(database_config),
    )

    try:
        async with connectable.connect() as connection:
            await connection.run_sync(do_run_migrations)
    finally:
        await connectable.dispose()


# ==============================================================
# 8. Online migration entry point
# ==============================================================

def run_migrations_online() -> None:
    """Run migrations using the asynchronous database engine."""

    asyncio.run(run_async_migrations())


# ==============================================================
# 9. Select migration execution mode
# ==============================================================

if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
