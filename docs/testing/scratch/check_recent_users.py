import asyncio
from sqlalchemy import text
from app.database.connection import async_engine

async def chk():
    async with async_engine.connect() as conn:
        rows = (await conn.execute(text("""
            SELECT email, full_name, created_at FROM users
            WHERE created_at >= '2026-12-21 00:00:00+00'
            ORDER BY created_at DESC
        """))).fetchall()
        print(f"USERS_CREATED_TODAY={len(rows)}")
        for r in rows[:20]:
            print(r[0], "|", r[1], "|", r[2])
        # Also check shipments, exceptions, claims, roles created today
        for tbl in ["shipments", "shipment_exceptions", "recovery_plans", "carrier_claims", "roles", "geofence_zones", "fleet_resources", "sla_rules"]:
            c = (await conn.execute(text(f"SELECT COUNT(*) FROM {tbl} WHERE created_at >= '2026-12-21 00:00:00+00'"))).scalar()
            print(f"{tbl} created today: {c}")
    await async_engine.dispose()

if __name__ == "__main__":
    asyncio.run(chk())
