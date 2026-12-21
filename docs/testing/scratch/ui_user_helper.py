import asyncio, sys, uuid
from sqlalchemy import text
from app.core.security import hash_password
from app.database.connection import async_engine

async def main(action):
    async with async_engine.begin() as conn:
        await conn.execute(text("DELETE FROM system_audit_logs WHERE actor_email='qa_ui_admin@qa-test.example.com'"))
        await conn.execute(text("DELETE FROM login_attempts WHERE email='qa_ui_admin@qa-test.example.com'"))
        await conn.execute(text("DELETE FROM users WHERE email='qa_ui_admin@qa-test.example.com'"))
        if action == "seed":
            hp = hash_password("QaTest!Pass#2026")
            uid = uuid.uuid4()
            await conn.execute(text("""
                INSERT INTO users (id, email, hashed_password, full_name, is_active, is_verified, failed_login_attempts, ui_design_theme, recovery_email_verified, created_at, updated_at)
                VALUES (:id, 'qa_ui_admin@qa-test.example.com', :hp, 'QA UI Admin', true, true, 0, 'default', false, now(), now())
            """), {"id": uid, "hp": hp})
            rid = (await conn.execute(text("SELECT id FROM roles WHERE name='System Administrator'"))).scalar()
            await conn.execute(text("INSERT INTO user_roles (user_id, role_id) VALUES (:u, :r)"), {"u": uid, "r": rid})
            print("SEEDED qa_ui_admin")
        else:
            print("CLEANED qa_ui_admin")
    await async_engine.dispose()

if __name__ == "__main__":
    asyncio.run(main(sys.argv[1] if len(sys.argv) > 1 else "seed"))
