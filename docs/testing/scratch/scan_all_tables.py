"""Scan all 55 PostgreSQL tables for any leftover QA test records."""
import asyncio
from sqlalchemy import text
from app.database.connection import async_engine

async def scan():
    async with async_engine.connect() as conn:
        tables = (await conn.execute(text("""
            SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY tablename
        """))).scalars().all()
        print(f"TOTAL_TABLES={len(tables)}")
        for t in tables:
            cnt = (await conn.execute(text(f'SELECT COUNT(*) FROM "{t}"'))).scalar()
            if cnt == 0:
                continue
            # Check text/varchar columns for QA markers
            cols = (await conn.execute(text("""
                SELECT column_name FROM information_schema.columns
                WHERE table_schema='public' AND table_name=:t
                AND data_type IN ('character varying', 'text', 'character')
            """), {"t": t})).scalars().all()
            qa_hits = 0
            if cols:
                conds = " OR ".join([f'"{c}"::text ILIKE \'%qa_%\' OR "{c}"::text ILIKE \'%qa-%\' OR "{c}"::text ILIKE \'%qa-test.example.com%\' OR "{c}"::text ILIKE \'%QAX%\' OR "{c}"::text ILIKE \'%QAC%\' OR "{c}"::text ILIKE \'%QAE%\'' for c in cols])
                qa_hits = (await conn.execute(text(f'SELECT COUNT(*) FROM "{t}" WHERE {conds}'))).scalar()
            print(f"{t:38} total={cnt:5}  qa_matches={qa_hits}")
    await async_engine.dispose()

if __name__ == "__main__":
    asyncio.run(scan())
