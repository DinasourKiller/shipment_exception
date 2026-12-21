"""Remove ALL QA-seeded data across every module in strict FK dependency order."""
import asyncio
from sqlalchemy import text
from app.database.connection import async_engine

QA_USER_SUBQUERY = "SELECT id FROM users WHERE email ILIKE '%qa_%' OR email ILIKE '%qa-%' OR email ILIKE '%qa-test.example.com%' OR full_name ILIKE 'QA%'"
QA_SHP_SUBQUERY = "SELECT id FROM shipments WHERE carrier_code LIKE 'QA%' OR carrier_name LIKE 'QA%' OR order_number LIKE 'QA%' OR tracking_number LIKE 'QA%'"
QA_EXC_SUBQUERY = f"SELECT id FROM shipment_exceptions WHERE shipment_id IN ({QA_SHP_SUBQUERY}) OR title LIKE 'QA%'"
QA_REC_SUBQUERY = f"SELECT id FROM recovery_plans WHERE carrier_code LIKE 'QA%' OR exception_id IN ({QA_EXC_SUBQUERY})"
QA_NTF_SUBQUERY = f"SELECT id FROM notifications WHERE recipient_id IN ({QA_USER_SUBQUERY}) OR recipient_email ILIKE '%qa_%' OR recipient_email ILIKE '%qa-test%' OR title ILIKE '%QA%' OR message ILIKE '%QA%'"

async def clean_all():
    async with async_engine.begin() as conn:
        # 1. Notifications & SLA reminders
        await conn.execute(text(f"DELETE FROM notification_delivery_attempts WHERE delivery_id IN (SELECT id FROM notification_deliveries WHERE notification_id IN ({QA_NTF_SUBQUERY}) OR external_destination ILIKE '%qa_%' OR external_destination ILIKE '%qa-test%')" ))
        await conn.execute(text(f"DELETE FROM notification_deliveries WHERE notification_id IN ({QA_NTF_SUBQUERY}) OR external_destination ILIKE '%qa_%' OR external_destination ILIKE '%qa-test%'"))
        await conn.execute(text(f"DELETE FROM notification_digest_items WHERE notification_id IN ({QA_NTF_SUBQUERY}) OR user_id IN ({QA_USER_SUBQUERY})"))
        await conn.execute(text(f"DELETE FROM notification_recipients WHERE notification_id IN ({QA_NTF_SUBQUERY}) OR recipient_user_id IN ({QA_USER_SUBQUERY})"))
        await conn.execute(text(f"DELETE FROM sla_reminder_schedules WHERE exception_id IN ({QA_EXC_SUBQUERY})"))
        await conn.execute(text(f"DELETE FROM notification_dead_letters WHERE delivery_id IN (SELECT id FROM notification_deliveries WHERE notification_id IN ({QA_NTF_SUBQUERY}) OR external_destination ILIKE '%qa_%' OR external_destination ILIKE '%qa-test%')"))
        await conn.execute(text(f"DELETE FROM notifications WHERE id IN ({QA_NTF_SUBQUERY})"))
        await conn.execute(text(f"DELETE FROM notification_preferences WHERE user_id IN ({QA_USER_SUBQUERY})"))

        # 2. Claims & Recovery
        await conn.execute(text(f"DELETE FROM claim_audit_events WHERE claim_id IN (SELECT id FROM carrier_claims WHERE carrier_code LIKE 'QA%' OR shipment_id IN ({QA_SHP_SUBQUERY}))"))
        await conn.execute(text(f"DELETE FROM carrier_claims WHERE carrier_code LIKE 'QA%' OR shipment_id IN ({QA_SHP_SUBQUERY})"))
        await conn.execute(text(f"DELETE FROM recovery_audit_logs WHERE recovery_plan_id IN ({QA_REC_SUBQUERY})"))
        await conn.execute(text(f"DELETE FROM recovery_action_items WHERE recovery_plan_id IN ({QA_REC_SUBQUERY})"))
        await conn.execute(text(f"DELETE FROM recovery_plans WHERE id IN ({QA_REC_SUBQUERY})"))

        # 3. Exceptions, Impact & AI
        await conn.execute(text(f"DELETE FROM analysis_feedback WHERE exception_id IN ({QA_EXC_SUBQUERY})"))
        await conn.execute(text(f"DELETE FROM exception_audit_logs WHERE exception_id IN ({QA_EXC_SUBQUERY})"))
        await conn.execute(text(f"DELETE FROM impact_assessments WHERE exception_id IN ({QA_EXC_SUBQUERY})"))
        await conn.execute(text(f"DELETE FROM shipment_exceptions WHERE id IN ({QA_EXC_SUBQUERY})"))
        await conn.execute(text(f"DELETE FROM user_communication_history WHERE user_id IN ({QA_USER_SUBQUERY})"))

        # 4. Shipments, Tracking, Delivery, Dwell
        await conn.execute(text(f"DELETE FROM proof_of_deliveries WHERE shipment_id IN ({QA_SHP_SUBQUERY})"))
        await conn.execute(text(f"DELETE FROM delivery_otps WHERE shipment_id IN ({QA_SHP_SUBQUERY})"))
        await conn.execute(text(f"DELETE FROM delivery_attempts WHERE shipment_id IN ({QA_SHP_SUBQUERY})"))
        await conn.execute(text(f"DELETE FROM shipment_dwell_events WHERE shipment_id IN ({QA_SHP_SUBQUERY})"))
        await conn.execute(text(f"DELETE FROM tracking_events WHERE shipment_id IN ({QA_SHP_SUBQUERY})"))
        await conn.execute(text(f"DELETE FROM shipment_milestones WHERE shipment_id IN ({QA_SHP_SUBQUERY})"))
        await conn.execute(text(f"DELETE FROM cargo_items WHERE shipment_id IN ({QA_SHP_SUBQUERY})"))
        await conn.execute(text(f"DELETE FROM shipment_parties WHERE shipment_id IN ({QA_SHP_SUBQUERY})"))
        await conn.execute(text(f"DELETE FROM shipments WHERE id IN ({QA_SHP_SUBQUERY})"))

        # 5. Master Data (Fleet, SLA, Finance, Geofences)
        await conn.execute(text("DELETE FROM fleet_resources WHERE carrier_name LIKE 'QA%' OR resource_code LIKE 'QA%'"))
        await conn.execute(text("DELETE FROM sla_rules WHERE carrier_code LIKE 'QA%' OR carrier_name LIKE 'QA%' OR rule_code LIKE 'QA%' OR name LIKE 'QA%'"))
        await conn.execute(text("DELETE FROM exchange_rate_records WHERE currency_code = 'QAX' OR source = 'QA_TEST'"))
        await conn.execute(text("DELETE FROM geofence_zones WHERE name LIKE 'QA%'"))

        # 6. Auth, Audit & Users
        await conn.execute(text(f"DELETE FROM refresh_tokens WHERE user_id IN ({QA_USER_SUBQUERY})"))
        await conn.execute(text(f"DELETE FROM password_reset_tokens WHERE user_id IN ({QA_USER_SUBQUERY})"))
        await conn.execute(text(f"DELETE FROM user_roles WHERE user_id IN ({QA_USER_SUBQUERY})"))
        await conn.execute(text("DELETE FROM login_attempts WHERE email ILIKE '%qa_%' OR email ILIKE '%qa-%' OR email ILIKE '%qa-test.example.com%'"))
        await conn.execute(text(f"DELETE FROM system_audit_logs WHERE actor_id IN ({QA_USER_SUBQUERY}) OR actor_email ILIKE '%qa_%' OR actor_email ILIKE '%qa-%' OR actor_email ILIKE '%qa-test.example.com%'"))
        await conn.execute(text(f"DELETE FROM users WHERE id IN ({QA_USER_SUBQUERY})"))
        print("CLEANUP_COMPLETE")
    await async_engine.dispose()

if __name__ == "__main__":
    asyncio.run(clean_all())
