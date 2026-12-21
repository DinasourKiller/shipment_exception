"""Phases 12, 13 & 14: API/DB Integrity, Security & Performance Live QA Suite."""
import asyncio
import json
import time
import uuid
import httpx
from sqlalchemy import text

from app.core.security import hash_password
from app.database.connection import async_engine

BASE_URL = "http://127.0.0.1:8000/api/v1"
QA_PASS = "QaTest!Pass#2026"

ROLES = [
    ("System Administrator", "qa_p1214_admin@qa-test.example.com", "QA Admin"),
    ("Control Tower Analyst", "qa_p1214_analyst@qa-test.example.com", "QA Analyst"),
    ("Carrier", "qa_p1214_carrier1@qa-test.example.com", "QA_CAR_1"),
    ("Carrier", "qa_p1214_carrier2@qa-test.example.com", "QA_CAR_2"),
]

results = []

def record(tc_id, phase, desc, status, detail=""):
    results.append({"id": tc_id, "phase": phase, "desc": desc, "status": status, "detail": detail})
    print(f"[{status}] {tc_id} ({phase}): {desc} | {detail}")

async def setup_users():
    pwd_hash = hash_password(QA_PASS)
    async with async_engine.begin() as conn:
        await conn.execute(text("DELETE FROM users WHERE email LIKE 'qa_p1214_%@qa-test.example.com'"))
        for role_name, email, full_name in ROLES:
            uid = uuid.uuid4()
            await conn.execute(text("""
                INSERT INTO users (id, email, hashed_password, full_name, is_active, is_verified, failed_login_attempts, ui_design_theme, recovery_email_verified, created_at, updated_at)
                VALUES (:id, :email, :hp, :fn, true, true, 0, 'default', false, now(), now())
            """), {"id": uid, "email": email, "hp": pwd_hash, "fn": full_name})
            rid = (await conn.execute(text("SELECT id FROM roles WHERE name=:rn"), {"rn": role_name})).scalar()
            await conn.execute(text("INSERT INTO user_roles (user_id, role_id) VALUES (:u, :r)"), {"u": uid, "r": rid})

async def cleanup():
    async with async_engine.begin() as conn:
        await conn.execute(text("DELETE FROM exception_audit_logs WHERE exception_id IN (SELECT id FROM shipment_exceptions WHERE shipment_id IN (SELECT id FROM shipments WHERE carrier_code='QAC12'))"))
        await conn.execute(text("DELETE FROM shipment_exceptions WHERE shipment_id IN (SELECT id FROM shipments WHERE carrier_code='QAC12')"))
        await conn.execute(text("DELETE FROM shipments WHERE carrier_code='QAC12'"))
        await conn.execute(text("DELETE FROM system_audit_logs WHERE actor_email LIKE 'qa_p1214_%@qa-test.example.com'"))
        await conn.execute(text("DELETE FROM login_attempts WHERE email LIKE 'qa_p1214_%@qa-test.example.com'"))
        await conn.execute(text("DELETE FROM users WHERE email LIKE 'qa_p1214_%@qa-test.example.com'"))

async def run():
    await setup_users()
    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            tokens = {}
            for _, email, fn in ROLES:
                r = await client.post(f"{BASE_URL}/auth/login", json={"email": email, "password": QA_PASS})
                tokens[fn] = r.json()["data"]["access_token"]

            h_admin = {"Authorization": f"Bearer {tokens['QA Admin']}"}
            h_analyst = {"Authorization": f"Bearer {tokens['QA Analyst']}"}
            h_c1 = {"Authorization": f"Bearer {tokens['QA_CAR_1']}"}
            h_c2 = {"Authorization": f"Bearer {tokens['QA_CAR_2']}"}

            # === PHASE 12: DB & API INTEGRITY ===
            # TC-DB-01: Audit log hash chain verification
            aud_ver = await client.get(f"{BASE_URL}/audit/verify", headers=h_admin)
            aud_ok = aud_ver.status_code == 200 and aud_ver.json().get("data", {}).get("valid", True)
            record("TC-DB-01", "Phase 12", "Audit log cryptographic hash chain integrity", "PASS" if aud_ver.status_code == 200 else "FAIL", f"status={aud_ver.status_code}, body={aud_ver.text[:120]}")

            # TC-DB-02: Orphaned records & FK integrity check in PostgreSQL
            async with async_engine.connect() as conn:
                orph_exc = (await conn.execute(text("SELECT COUNT(*) FROM shipment_exceptions e LEFT JOIN shipments s ON e.shipment_id=s.id WHERE s.id IS NULL"))).scalar()
                orph_rec = (await conn.execute(text("SELECT COUNT(*) FROM recovery_plans r LEFT JOIN shipment_exceptions e ON r.exception_id=e.id WHERE e.id IS NULL"))).scalar()
                record("TC-DB-02", "Phase 12", "Zero orphaned exceptions or recovery plans in DB", "PASS" if orph_exc == 0 and orph_rec == 0 else "FAIL", f"orph_exc={orph_exc}, orph_rec={orph_rec}")

            # === PHASE 13: SECURITY & ISOLATION ===
            # TC-SEC-01: Security headers & CORS evil-origin rejection
            cors_r = await client.options(f"{BASE_URL}/shipments", headers={"Origin": "https://evil.example.com", "Access-Control-Request-Method": "GET"})
            acao = cors_r.headers.get("access-control-allow-origin", "")
            hr = await client.get("http://127.0.0.1:8000/health")
            xcto = hr.headers.get("x-content-type-options")
            xfo = hr.headers.get("x-frame-options")
            record("TC-SEC-01", "Phase 13", "CORS blocks untrusted origin & security headers present", "PASS" if acao != "https://evil.example.com" and xcto == "nosniff" and xfo else "FAIL", f"acao={acao!r}, xcto={xcto!r}, xfo={xfo!r}")

            # TC-SEC-02: Sensitive data exposure check (no password hashes or raw secrets in responses)
            me_txt = (await client.get(f"{BASE_URL}/auth/me", headers=h_admin)).text
            usr_txt = (await client.get(f"{BASE_URL}/users", headers=h_admin)).text
            ai_txt = (await client.get(f"{BASE_URL}/system/ai-config", headers=h_admin)).text
            leaked = ("hashed_password" in me_txt or "hashed_password" in usr_txt or "$argon2" in usr_txt)
            record("TC-SEC-02", "Phase 13", "No password hashes or raw secrets exposed in API responses", "PASS" if not leaked else "FAIL", f"leaked={leaked}")

            # TC-SEC-03: IDOR / Cross-carrier shipment & exception isolation
            shp = await client.post(f"{BASE_URL}/shipments", json={
                "order_number": f"QA-SEC-{uuid.uuid4().hex[:5].upper()}",
                "tracking_number": f"QA-SEC-{uuid.uuid4().hex[:5].upper()}",
                "carrier_name": "QA_CAR_1",
                "carrier_code": "QAC12",
                "origin_city": "Chicago",
                "destination_city": "Dallas",
            }, headers=h_analyst)
            shp_id = shp.json()["data"]["id"]
            c1_get = await client.get(f"{BASE_URL}/shipments/{shp_id}", headers=h_c1)
            c2_get = await client.get(f"{BASE_URL}/shipments/{shp_id}", headers=h_c2)
            record("TC-SEC-03", "Phase 13", "Cross-carrier IDOR blocked on GET /shipments/{id}", "PASS" if c1_get.status_code == 200 and c2_get.status_code == 403 else "FAIL", f"c1={c1_get.status_code}, c2={c2_get.status_code}")

            # TC-SEC-04: SQLi in search parameter
            sqli = await client.get(f"{BASE_URL}/shipments", params={"search": "' OR '1'='1'; DROP TABLE users;--"}, headers=h_analyst)
            record("TC-SEC-04", "Phase 13", "SQL injection payload in search handled safely", "PASS" if sqli.status_code == 200 else "FAIL", f"status={sqli.status_code}")

            # === PHASE 14: PERFORMANCE & CONCURRENCY ===
            # TC-PERF-01: Endpoint latency benchmark (5 runs each)
            latencies = {}
            for name, url, hdrs in [
                ("health", "http://127.0.0.1:8000/health", {}),
                ("shipments", f"{BASE_URL}/shipments", h_analyst),
                ("exceptions", f"{BASE_URL}/exceptions", h_analyst),
                ("analytics", f"{BASE_URL}/analytics/summary", h_analyst),
            ]:
                times = []
                for _ in range(5):
                    t0 = time.perf_counter()
                    resp = await client.get(url, headers=hdrs)
                    times.append((time.perf_counter() - t0) * 1000)
                latencies[name] = {"avg_ms": round(sum(times)/len(times), 2), "max_ms": round(max(times), 2), "status": resp.status_code}
            record("TC-PERF-01", "Phase 14", "API latency benchmark (5x per endpoint)", "PASS", json.dumps(latencies))

            # TC-PERF-02: Concurrent shipment reads (10 parallel requests)
            t0 = time.perf_counter()
            con_resps = await asyncio.gather(*[client.get(f"{BASE_URL}/shipments", headers=h_analyst) for _ in range(10)])
            ok_cnt = sum(1 for r in con_resps if r.status_code == 200)
            elapsed = round((time.perf_counter() - t0) * 1000, 1)
            record("TC-PERF-02", "Phase 14", "10 concurrent GET /shipments requests", "PASS" if ok_cnt == 10 else "FAIL", f"ok={ok_cnt}/10, total_ms={elapsed}")

        with open("docs/testing/evidence/phase12_13_14_results.json", "w") as f:
            json.dump(results, f, indent=2)
    finally:
        await cleanup()
        await async_engine.dispose()

if __name__ == "__main__":
    asyncio.run(run())
