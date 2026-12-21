"""Phase 15: End-to-End Cross-Role Business Scenarios (Scenarios A, B, C, D, F, H)."""
import asyncio
import json
import uuid
from datetime import datetime, timedelta, timezone
import httpx
from sqlalchemy import text

from app.core.security import hash_password
from app.database.connection import async_engine

BASE_URL = "http://127.0.0.1:8000/api/v1"
QA_PASS = "QaTest!Pass#2026"

ROLES = [
    ("System Administrator", "qa_p15_admin@qa-test.example.com", "QA P15 Admin"),
    ("Control Tower Analyst", "qa_p15_analyst@qa-test.example.com", "QA P15 Analyst"),
    ("Carrier", "qa_p15_c1@qa-test.example.com", "QA_E2E_CAR1"),
    ("Carrier", "qa_p15_c2@qa-test.example.com", "QA_E2E_CAR2"),
    ("Warehouse Supervisor", "qa_p15_wh@qa-test.example.com", "QA P15 Warehouse"),
]

results = []

def record(sc_id, desc, status, detail=""):
    results.append({"id": sc_id, "desc": desc, "status": status, "detail": detail})
    print(f"[{status}] {sc_id}: {desc} | {detail}")

async def setup_users():
    pwd_hash = hash_password(QA_PASS)
    async with async_engine.begin() as conn:
        await conn.execute(text("DELETE FROM users WHERE email LIKE 'qa_p15_%@qa-test.example.com'"))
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
        await conn.execute(text("DELETE FROM proof_of_deliveries WHERE shipment_id IN (SELECT id FROM shipments WHERE carrier_code IN ('QAE1','QAE2'))"))
        await conn.execute(text("DELETE FROM recovery_audit_logs WHERE recovery_plan_id IN (SELECT id FROM recovery_plans WHERE carrier_code IN ('QAE1','QAE2'))"))
        await conn.execute(text("DELETE FROM recovery_action_items WHERE recovery_plan_id IN (SELECT id FROM recovery_plans WHERE carrier_code IN ('QAE1','QAE2'))"))
        await conn.execute(text("DELETE FROM recovery_plans WHERE carrier_code IN ('QAE1','QAE2')"))
        await conn.execute(text("DELETE FROM exception_audit_logs WHERE exception_id IN (SELECT id FROM shipment_exceptions WHERE shipment_id IN (SELECT id FROM shipments WHERE carrier_code IN ('QAE1','QAE2')))"))
        await conn.execute(text("DELETE FROM shipment_exceptions WHERE shipment_id IN (SELECT id FROM shipments WHERE carrier_code IN ('QAE1','QAE2'))"))
        await conn.execute(text("DELETE FROM tracking_events WHERE shipment_id IN (SELECT id FROM shipments WHERE carrier_code IN ('QAE1','QAE2'))"))
        await conn.execute(text("DELETE FROM shipments WHERE carrier_code IN ('QAE1','QAE2')"))
        await conn.execute(text("DELETE FROM system_audit_logs WHERE actor_email LIKE 'qa_p15_%@qa-test.example.com'"))
        await conn.execute(text("DELETE FROM login_attempts WHERE email LIKE 'qa_p15_%@qa-test.example.com'"))
        await conn.execute(text("DELETE FROM users WHERE email LIKE 'qa_p15_%@qa-test.example.com'"))

async def create_shp(client, h_analyst, code="QAE1", name="QA_E2E_CAR1"):
    now_iso = datetime.now(timezone.utc)
    r = await client.post(f"{BASE_URL}/shipments", json={
        "order_number": f"QA-E2E-{uuid.uuid4().hex[:6].upper()}",
        "tracking_number": f"QA-TRK-{uuid.uuid4().hex[:6].upper()}",
        "carrier_name": name,
        "carrier_code": code,
        "transport_mode": "ROAD",
        "origin_city": "Chicago",
        "origin_country": "US",
        "destination_city": "Dallas",
        "destination_country": "US",
        "pickup_time_planned": (now_iso + timedelta(hours=1)).isoformat(),
        "estimated_delivery": (now_iso + timedelta(days=2)).isoformat(),
    }, headers=h_analyst)
    return r.json()["data"]["id"]

async def run():
    await setup_users()
    try:
        async with httpx.AsyncClient(timeout=30.0) as client:
            tokens = {}
            for _, email, fn in ROLES:
                r = await client.post(f"{BASE_URL}/auth/login", json={"email": email, "password": QA_PASS})
                tokens[fn] = r.json()["data"]["access_token"]

            h_analyst = {"Authorization": f"Bearer {tokens['QA P15 Analyst']}"}
            h_c1 = {"Authorization": f"Bearer {tokens['QA_E2E_CAR1']}"}
            h_c2 = {"Authorization": f"Bearer {tokens['QA_E2E_CAR2']}"}
            h_wh = {"Authorization": f"Bearer {tokens['QA P15 Warehouse']}"}

            # Scenario A: Successful Shipment Lifecycle
            sA = await create_shp(client, h_analyst)
            r1 = await client.post(f"{BASE_URL}/shipments/{sA}/assignment-response", json={"accept": True}, headers=h_c1)
            r2 = await client.post(f"{BASE_URL}/shipments/{sA}/warehouse-prepare", json={"ready": True, "notes": "Ready"}, headers=h_wh)
            r3 = await client.post(f"{BASE_URL}/shipments/{sA}/confirm-pickup", json={"notes": "Picked up"}, headers=h_c1)
            r4 = await client.post(f"{BASE_URL}/shipments/{sA}/start", json={"notes": "In transit"}, headers=h_c1)
            r5 = await client.post(f"{BASE_URL}/shipments/{sA}/confirm-arrival", json={"notes": "Arrived"}, headers=h_c1)
            r6 = await client.post(f"{BASE_URL}/deliveries/shipments/{sA}/pod", json={
                "recipient_name": "QA Receiver",
                "signature_data": "qa_sig_hash_123",
                "notes": "Delivered cleanly"
            }, headers=h_c1)
            r7 = await client.post(f"{BASE_URL}/shipments/{sA}/close", json={"reason": "Completed"}, headers=h_analyst)
            final_st = (await client.get(f"{BASE_URL}/shipments/{sA}", headers=h_analyst)).json()["data"]["status"]
            record("Scenario-A", "Successful Shipment E2E (Created -> Closed)", "PASS" if final_st == "CLOSED" else "FAIL", f"steps={[r1.status_code,r2.status_code,r3.status_code,r4.status_code,r5.status_code,r6.status_code,r7.status_code]}, final={final_st}")

            # Scenario B: Carrier Rejection -> Reassignment
            sB = await create_shp(client, h_analyst)
            rej = await client.post(f"{BASE_URL}/shipments/{sB}/assignment-response", json={"accept": False, "reason": "No capacity"}, headers=h_c1)
            st_rej = (await client.get(f"{BASE_URL}/shipments/{sB}", headers=h_analyst)).json()["data"]["status"]
            acc = await client.post(f"{BASE_URL}/shipments/{sB}/assignment-response", json={"accept": True}, headers=h_c1)
            st_acc = (await client.get(f"{BASE_URL}/shipments/{sB}", headers=h_analyst)).json()["data"]["status"]
            record("Scenario-B", "Carrier Rejection -> Accept", "PASS" if rej.status_code == 200 and st_rej == "ASSIGNMENT_REJECTED" and acc.status_code == 200 and st_acc == "BOOKED" else "FAIL", f"st_rej={st_rej}, st_acc={st_acc}")

            # Scenario C: Exception Recovery E2E
            sC = await create_shp(client, h_analyst)
            await client.post(f"{BASE_URL}/shipments/{sC}/assignment-response", json={"accept": True}, headers=h_c1)
            await client.post(f"{BASE_URL}/shipments/{sC}/confirm-pickup", json={"notes": "Picked"}, headers=h_c1)
            await client.post(f"{BASE_URL}/shipments/{sC}/start", json={"notes": "In transit"}, headers=h_c1)
            eC = await client.post(f"{BASE_URL}/exceptions", json={"shipment_id": sC, "exception_type": "DELAY", "severity": "HIGH", "title": "E2E Delay", "description": "Port congestion"}, headers=h_analyst)
            eC_id = eC.json()["data"]["id"]
            ai_rc = await client.post(f"{BASE_URL}/ai/root-cause/{eC_id}", headers=h_analyst)
            recC = await client.post(f"{BASE_URL}/recovery", json={"exception_id": eC_id, "plan_type": "ROUTE_REDIRECT", "carrier_code": "QAE1", "carrier_name": "QA_E2E_CAR1", "estimated_cost": 500.0, "estimated_recovery_hours": 4.0}, headers=h_analyst)
            pC_id = recC.json()["data"]["id"]
            await client.post(f"{BASE_URL}/recovery/{pC_id}/request-carrier", json={"notes": "Go"}, headers=h_analyst)
            await client.post(f"{BASE_URL}/recovery/{pC_id}/carrier-respond", json={"accepted": True}, headers=h_c1)
            clsC = await client.post(f"{BASE_URL}/shipments/{sC}/close", json={"reason": "Recovered & closed"}, headers=h_analyst)
            record("Scenario-C", "Exception -> AI -> Recovery -> Close Shipment", "PASS" if ai_rc.status_code == 200 and clsC.status_code == 200 else "FAIL", f"ai={ai_rc.status_code}, close={clsC.status_code}")

            # Scenario D: Recovery Failure -> Alternative Recovery (Documents DEF-005)
            sD = await create_shp(client, h_analyst)
            eD = (await client.post(f"{BASE_URL}/exceptions", json={"shipment_id": sD, "exception_type": "DELAY", "severity": "HIGH", "title": "E2E Fail Test", "description": "Truck down"}, headers=h_analyst)).json()["data"]["id"]
            pD = (await client.post(f"{BASE_URL}/recovery", json={"exception_id": eD, "plan_type": "AIR_EXPEDITE", "carrier_code": "QAE1", "carrier_name": "QA_E2E_CAR1", "estimated_cost": 900.0, "estimated_recovery_hours": 3.0}, headers=h_analyst)).json()["data"]["id"]
            await client.post(f"{BASE_URL}/recovery/{pD}/request-carrier", json={"notes": "Go"}, headers=h_analyst)
            await client.post(f"{BASE_URL}/recovery/{pD}/carrier-respond", json={"accepted": True}, headers=h_c1)
            await client.post(f"{BASE_URL}/recovery/{pD}/fail", json={"failure_reason": "Flight cancelled"}, headers=h_analyst)
            altD = await client.post(f"{BASE_URL}/recovery", json={"exception_id": eD, "plan_type": "ROUTE_REDIRECT", "carrier_code": "QAE1", "carrier_name": "QA_E2E_CAR1", "estimated_cost": 400.0, "estimated_recovery_hours": 5.0}, headers=h_analyst)
            record("Scenario-D", "Recovery Failure -> Initiate Alternative Recovery", "PASS" if altD.status_code in (200, 201) else "FAIL", f"alt_status={altD.status_code} (blocked by DEF-005: exception closed on accept)")

            # Scenario F: Cross-Carrier Isolation
            sF1 = await create_shp(client, h_analyst, "QAE1", "QA_E2E_CAR1")
            sF2 = await create_shp(client, h_analyst, "QAE2", "QA_E2E_CAR2")
            c2_read_1 = await client.get(f"{BASE_URL}/shipments/{sF1}", headers=h_c2)
            c1_read_2 = await client.get(f"{BASE_URL}/shipments/{sF2}", headers=h_c1)
            record("Scenario-F", "Cross-Carrier Isolation", "PASS" if c2_read_1.status_code == 403 and c1_read_2.status_code == 403 else "FAIL", f"c2->c1={c2_read_1.status_code}, c1->c2={c1_read_2.status_code}")

            # Scenario H: Multiple Concurrent Exceptions -> Closure Guard
            sH = await create_shp(client, h_analyst)
            eH1 = (await client.post(f"{BASE_URL}/exceptions", json={"shipment_id": sH, "exception_type": "DELAY", "severity": "MEDIUM", "title": "Exc 1", "description": "Delay"}, headers=h_analyst)).json()["data"]["id"]
            eH2 = (await client.post(f"{BASE_URL}/exceptions", json={"shipment_id": sH, "exception_type": "TEMPERATURE_EXCURSION", "severity": "HIGH", "title": "Exc 2", "description": "Temp"}, headers=h_analyst)).json()["data"]["id"]
            await client.post(f"{BASE_URL}/exceptions/{eH1}/resolve", json={"root_cause": "Traffic", "resolution_notes": "Cleared"}, headers=h_c1)
            blk_close = await client.post(f"{BASE_URL}/shipments/{sH}/close", json={"reason": "Premature"}, headers=h_analyst)
            await client.post(f"{BASE_URL}/exceptions/{eH2}/resolve", json={"root_cause": "Reefer reset", "resolution_notes": "Normal"}, headers=h_c1)
            ok_close = await client.post(f"{BASE_URL}/shipments/{sH}/close", json={"reason": "All resolved"}, headers=h_analyst)
            record("Scenario-H", "Multi-Exception Isolation & Closure Guard", "PASS" if blk_close.status_code == 400 and ok_close.status_code == 200 else "FAIL", f"blocked={blk_close.status_code}, final_close={ok_close.status_code}")

        with open("docs/testing/evidence/phase15_e2e_results.json", "w") as f:
            json.dump(results, f, indent=2)
    finally:
        await cleanup()
        await async_engine.dispose()

if __name__ == "__main__":
    asyncio.run(run())
