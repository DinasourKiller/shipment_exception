
"""Complete missing TransitIQ domain table migrations.

Revision ID: n4c5d6e7f8a9
Revises: m3b4c5d6e7f8
Create Date: 2026-12-17 10:00:00+00:00

Phase 1.2.3:
Create missing domain tables required by the existing SQLAlchemy
models. Preserve all previously existing tables and records.
"""

from alembic import op
import sqlalchemy as sa


revision = "n4c5d6e7f8a9"
down_revision = "m3b4c5d6e7f8"
branch_labels = None
depends_on = None


def _create_missing_table(
    table_name: str,
    create_sql: str,
    indexes: tuple[str, ...] = (),
) -> None:
    """Create a table and its indexes only if the table is absent."""

    connection = op.get_bind()
    inspector = sa.inspect(connection)

    if inspector.has_table(table_name):
        # Preserve existing tables. Schema differences will be
        # reconciled separately in Phase 1.2.5.
        return

    op.execute(create_sql)

    for index_sql in indexes:
        op.execute(index_sql)


def upgrade() -> None:

    # ==========================================================
    # 1. SLA Document Chunks
    # Model: SLADocumentChunk
    # ==========================================================

    _create_missing_table(
        "sla_document_chunks",
        """
        CREATE TABLE sla_document_chunks (
            id UUID PRIMARY KEY,
            carrier_code VARCHAR(64),
            document_name VARCHAR(255) NOT NULL,
            selected_modes JSON NOT NULL DEFAULT '[]'::json,
            chunk_index INTEGER NOT NULL DEFAULT 0,
            chunk_text TEXT NOT NULL,
            embedding JSON NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """,
        (
            """
            CREATE INDEX ix_sla_document_chunks_id
            ON sla_document_chunks (id)
            """,
            """
            CREATE INDEX ix_sla_document_chunks_carrier_code
            ON sla_document_chunks (carrier_code)
            """,
        ),
    )

    # ==========================================================
    # 2. Fleet Resources
    # Model: FleetResource
    # ==========================================================

    _create_missing_table(
        "fleet_resources",
        """
        CREATE TABLE fleet_resources (
            id UUID PRIMARY KEY,
            resource_code VARCHAR(64) NOT NULL,
            type VARCHAR(32) NOT NULL DEFAULT 'Vehicle',
            category VARCHAR(64) NOT NULL DEFAULT 'Ground Unit',
            model VARCHAR(200) NOT NULL,
            plate_number VARCHAR(100),
            carrier_id VARCHAR(64),
            carrier_name VARCHAR(200),
            capacity VARCHAR(120),
            status VARCHAR(32) NOT NULL DEFAULT 'Active',
            current_location VARCHAR(200),
            assigned_driver VARCHAR(200),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """,
        (
            """
            CREATE INDEX ix_fleet_resources_id
            ON fleet_resources (id)
            """,
            """
            CREATE UNIQUE INDEX ix_fleet_resources_resource_code
            ON fleet_resources (resource_code)
            """,
            """
            CREATE INDEX ix_fleet_resources_type
            ON fleet_resources (type)
            """,
            """
            CREATE INDEX ix_fleet_resources_status
            ON fleet_resources (status)
            """,
        ),
    )

    # ==========================================================
    # 3. Carrier Schedules
    # Model: CarrierSchedule
    # ==========================================================

    _create_missing_table(
        "carrier_schedules",
        """
        CREATE TABLE carrier_schedules (
            id UUID PRIMARY KEY,
            carrier_code VARCHAR(50) NOT NULL,
            shipment_id UUID NOT NULL,
            exception_id UUID,
            schedule_date DATE NOT NULL,
            start_time VARCHAR(20) NOT NULL,
            expected_completion_time VARCHAR(20) NOT NULL,
            activity_type VARCHAR(80) NOT NULL,
            assigned_user_id UUID,
            assigned_person_name VARCHAR(150) NOT NULL,
            description TEXT,
            instructions TEXT,
            status VARCHAR(30) NOT NULL DEFAULT 'SCHEDULED',
            remarks TEXT,
            created_by_id UUID,
            created_by_name VARCHAR(150),
            created_by_role VARCHAR(100),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

            CONSTRAINT fk_carrier_schedules_shipment
                FOREIGN KEY (shipment_id)
                REFERENCES shipments(id)
                ON DELETE CASCADE,

            CONSTRAINT fk_carrier_schedules_exception
                FOREIGN KEY (exception_id)
                REFERENCES shipment_exceptions(id)
                ON DELETE SET NULL,

            CONSTRAINT fk_carrier_schedules_assigned_user
                FOREIGN KEY (assigned_user_id)
                REFERENCES users(id)
                ON DELETE SET NULL
        )
        """,
        (
            """
            CREATE INDEX ix_carrier_schedules_id
            ON carrier_schedules (id)
            """,
            """
            CREATE INDEX ix_carrier_schedules_carrier_code
            ON carrier_schedules (carrier_code)
            """,
            """
            CREATE INDEX ix_carrier_schedules_shipment_id
            ON carrier_schedules (shipment_id)
            """,
            """
            CREATE INDEX ix_carrier_schedules_exception_id
            ON carrier_schedules (exception_id)
            """,
            """
            CREATE INDEX ix_carrier_schedules_schedule_date
            ON carrier_schedules (schedule_date)
            """,
            """
            CREATE INDEX ix_carrier_schedules_status
            ON carrier_schedules (status)
            """,
        ),
    )

    # ==========================================================
    # 4. AI Response Cache
    # Model: AIResponseCache
    # ==========================================================

    _create_missing_table(
        "ai_response_cache",
        """
        CREATE TABLE ai_response_cache (
            id UUID PRIMARY KEY,
            cache_key VARCHAR(64) NOT NULL,
            mode VARCHAR(32) NOT NULL DEFAULT 'chat',
            tone VARCHAR(32) NOT NULL DEFAULT 'Empathetic',
            shipment_ref VARCHAR(120),
            question_normalized TEXT NOT NULL,
            reply TEXT NOT NULL,
            suggested_response TEXT,
            shipment_summary TEXT,
            provider VARCHAR(120) NOT NULL DEFAULT 'ollama',
            hit_count INTEGER NOT NULL DEFAULT 1,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """,
        (
            """
            CREATE INDEX ix_ai_response_cache_id
            ON ai_response_cache (id)
            """,
            """
            CREATE UNIQUE INDEX ix_ai_response_cache_cache_key
            ON ai_response_cache (cache_key)
            """,
        ),
    )

    # ==========================================================
    # 5. User Communication History
    # Model: UserCommunicationHistory
    # ==========================================================

    _create_missing_table(
        "user_communication_history",
        """
        CREATE TABLE user_communication_history (
            id UUID PRIMARY KEY,
            user_id UUID NOT NULL,
            user_email VARCHAR(255),
            session_id VARCHAR(64),
            session_title VARCHAR(160),
            channel VARCHAR(32) NOT NULL DEFAULT 'AI_CHAT',
            shipment_ref VARCHAR(120),
            recipient VARCHAR(255),
            question_or_subject TEXT NOT NULL,
            response_or_content TEXT NOT NULL,
            tone VARCHAR(32),
            provider VARCHAR(120),
            from_cache BOOLEAN NOT NULL DEFAULT FALSE,
            status VARCHAR(32) NOT NULL DEFAULT 'RECORDED',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

            CONSTRAINT fk_user_communication_history_user
                FOREIGN KEY (user_id)
                REFERENCES users(id)
                ON DELETE CASCADE
        )
        """,
        (
            """
            CREATE INDEX ix_user_communication_history_id
            ON user_communication_history (id)
            """,
            """
            CREATE INDEX ix_user_communication_history_user_id
            ON user_communication_history (user_id)
            """,
            """
            CREATE INDEX ix_user_communication_history_session_id
            ON user_communication_history (session_id)
            """,
        ),
    )

    # ==========================================================
    # 6. Integration Connectors
    # Model: IntegrationConnector
    # ==========================================================

    _create_missing_table(
        "integration_connectors",
        """
        CREATE TABLE integration_connectors (
            id UUID PRIMARY KEY,
            slug VARCHAR(80) NOT NULL,
            name VARCHAR(120) NOT NULL,
            description TEXT,
            connector_type VARCHAR(40) NOT NULL DEFAULT 'ERP_TMS',
            provider_preset VARCHAR(40) NOT NULL DEFAULT 'GENERIC_REST',

            base_url VARCHAR(500),
            auth_type VARCHAR(40) NOT NULL DEFAULT 'API_KEY',
            auth_header_name VARCHAR(80) NOT NULL DEFAULT 'X-API-Key',
            encrypted_credentials TEXT,

            sync_mode VARCHAR(30) NOT NULL DEFAULT 'BIDIRECTIONAL',
            pull_endpoint VARCHAR(255) DEFAULT '/shipments/{ref}',
            batch_endpoint VARCHAR(255) DEFAULT '/shipments',
            health_endpoint VARCHAR(255) DEFAULT '/health',
            poll_interval_seconds INTEGER NOT NULL DEFAULT 300,
            timeout_seconds INTEGER NOT NULL DEFAULT 10,
            max_retries INTEGER NOT NULL DEFAULT 3,

            outbound_enabled BOOLEAN NOT NULL DEFAULT FALSE,
            outbound_url VARCHAR(500),
            outbound_events JSONB NOT NULL DEFAULT '[]'::jsonb,

            is_active BOOLEAN NOT NULL DEFAULT TRUE,
            last_health_status VARCHAR(30),
            last_health_checked_at TIMESTAMPTZ,
            last_synced_at TIMESTAMPTZ,

            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """,
        (
            """
            CREATE INDEX ix_integration_connectors_id
            ON integration_connectors (id)
            """,
            """
            CREATE UNIQUE INDEX ix_integration_connectors_slug
            ON integration_connectors (slug)
            """,
            """
            CREATE INDEX ix_integration_connectors_is_active
            ON integration_connectors (is_active)
            """,
        ),
    )

    # ==========================================================
    # 7. Connector Field Mappings
    # Model: ConnectorFieldMapping
    # Depends on: integration_connectors
    # ==========================================================

    _create_missing_table(
        "connector_field_mappings",
        """
        CREATE TABLE connector_field_mappings (
            id UUID PRIMARY KEY,
            connector_id UUID NOT NULL,
            entity_type VARCHAR(40) NOT NULL DEFAULT 'SHIPMENT',
            field_map JSONB NOT NULL DEFAULT '{}'::jsonb,
            status_map JSONB NOT NULL DEFAULT '{}'::jsonb,
            transport_map JSONB NOT NULL DEFAULT '{}'::jsonb,
            unit_conversions JSONB NOT NULL DEFAULT '{}'::jsonb,
            sample_payload JSONB,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

            CONSTRAINT fk_connector_field_mappings_connector
                FOREIGN KEY (connector_id)
                REFERENCES integration_connectors(id)
                ON DELETE CASCADE,

            CONSTRAINT uq_connector_entity_mapping
                UNIQUE (connector_id, entity_type)
        )
        """,
        (
            """
            CREATE INDEX ix_connector_field_mappings_id
            ON connector_field_mappings (id)
            """,
            """
            CREATE INDEX ix_connector_field_mappings_connector_id
            ON connector_field_mappings (connector_id)
            """,
        ),
    )

    # ==========================================================
    # 8. Operational Rule Configurations
    # Model: OperationalRuleConfig
    # ==========================================================

    _create_missing_table(
        "operational_rule_configs",
        """
        CREATE TABLE operational_rule_configs (
            id UUID PRIMARY KEY,
            rule_key VARCHAR(100) NOT NULL,
            category VARCHAR(40) NOT NULL,
            label VARCHAR(120) NOT NULL,
            description TEXT,
            value_type VARCHAR(20) NOT NULL DEFAULT 'NUMBER',
            value_json JSONB NOT NULL,
            default_value_json JSONB NOT NULL,
            unit VARCHAR(30),
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        )
        """,
        (
            """
            CREATE INDEX ix_operational_rule_configs_id
            ON operational_rule_configs (id)
            """,
            """
            CREATE UNIQUE INDEX ix_operational_rule_configs_rule_key
            ON operational_rule_configs (rule_key)
            """,
            """
            CREATE INDEX ix_operational_rule_configs_category
            ON operational_rule_configs (category)
            """,
        ),
    )


def downgrade() -> None:
    """
    Protect existing domain data.

    This migration may encounter tables that existed before it was
    executed. Automatically dropping those tables on downgrade
    could permanently destroy historical application records.
    """

    raise RuntimeError(
        "Automatic downgrade is disabled for this migration to "
        "prevent loss of existing TransitIQ domain records. "
        "Use an approved database backup and recovery procedure."
    )
