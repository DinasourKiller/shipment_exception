"""Remove ALL test-seeded records created during today's test session (since 2026-12-21 07:00:00 UTC) across all modules."""
import asyncio
from sqlalchemy import text
from app.database.connection import async_engine

CUTOFF = "2026-12-21 07:00:00+00"

# Strict child-to-parent order across all 55 domain tables
DELETE_ORDER = [
    "notification_delivery_attempts",
    "notification_dead_letters",
    "notification_deliveries",
    "notification_digest_items",
    "notification_recipients",
    "sla_reminder_schedules",
    "notifications",
    "notification_outbox",
    "notification_preferences",
    "notification_templates",
    "action_email_rules",
    "claim_audit_events",
    "carrier_claims",
    "recovery_audit_logs",
    "recovery_action_items",
    "recovery_plans",
    "analysis_feedback",
    "exception_audit_logs",
    "impact_assessments",
    "shipment_exceptions",
    "user_communication_history",
    "ai_response_cache",
    "proof_of_deliveries",
    "delivery_otps",
    "delivery_attempts",
    "delivery_callback_events",
    "shipment_dwell_events",
    "tracking_events",
    "shipment_milestones",
    "cargo_items",
    "shipment_parties",
    "carrier_schedules",
    "shipments",
    "fleet_resources",
    "geofence_zones",
    "sla_document_chunks",
    "sla_escalation_policies",
    "sla_rules",
    "exchange_rate_records",
    "regional_rate_configs",
    "entity_documents",
    "connector_field_mappings",
    "integration_connectors",
    "operational_rule_configs",
    "ml_model_registry",
    "refresh_tokens",
    "password_reset_tokens",
    "login_attempts",
    "system_audit_logs",
    "users",
    "roles",
    "permissions",
]

async def restore():
    async with async_engine.begin() as conn:
        # First clear join tables referencing users/roles/permissions created since CUTOFF
        await conn.execute(text(f"DELETE FROM user_roles WHERE user_id IN (SELECT id FROM users WHERE created_at >= '{CUTOFF}') OR role_id IN (SELECT id FROM roles WHERE created_at >= '{CUTOFF}')"))
        await conn.execute(text(f"DELETE FROM role_permissions WHERE role_id IN (SELECT id FROM roles WHERE created_at >= '{CUTOFF}') OR permission_id IN (SELECT id FROM permissions WHERE created_at >= '{CUTOFF}')"))

        for tbl in DELETE_ORDER:
            # Check if table has created_at column
            has_col = (await conn.execute(text("""
                SELECT 1 FROM information_schema.columns
                WHERE table_schema='public' AND table_name=:t AND column_name='created_at'
            """), {"t": tbl})).scalar()
            if not has_col:
                continue
            res = await conn.execute(text(f'DELETE FROM "{tbl}" WHERE created_at >= \'{CUTOFF}\''))
            if res.rowcount:
                print(f"Deleted {res.rowcount:4} rows from {tbl}")

        # Verify baseline counts
        print("\n=== POST-CLEANUP VERIFICATION ===")
        for tbl in ["users", "roles", "shipments", "shipment_exceptions", "recovery_plans", "sla_rules", "carrier_claims", "fleet_resources", "geofence_zones", "notifications"]:
            c = (await conn.execute(text(f'SELECT COUNT(*) FROM "{tbl}"'))).scalar()
            print(f"{tbl:25}: {c}")

    await async_engine.dispose()

if __name__ == "__main__":
    asyncio.run(restore())
