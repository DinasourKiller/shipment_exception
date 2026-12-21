"""Phases 3, 4 & 5: Master Data, Shipment Lifecycle & Exception Management Live QA Suite."""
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
    ("System Administrator", "qa_p345_admin@qa-test.example.com"),
    ("Control Tower Analyst", "qa_p345_analyst@qa-test.example.com"),
    ("Carrier", "qa_p345_carrier@qa-test.example.com"),
    ("Warehouse Supervisor", "qa_p345_warehouse@qa-test.example.com"),
]

results = []

def record(tc_id, phase, desc, status, detail=""):
    results.append({"id": tc_id, "phase": phase, "desc": desc, "status": status, "detail": detail})
    print(f"[{status}] {tc_id} ({phase}): {desc} | {detail}")

async def setup_users():
    pwd_hash = hash_password(QA_PASS)
    async with async_engine.begin() as conn:
        await conn.execute(text("DELETE FROM users WHERE email LIKE 'qa_p345_%@qa-test.example.com'"))
        for role_name, email in ROLES:
            uid = uuid.uuid4()
            full_name = "QA_CARRIER_CO" if role_name == "Carrier" else f"QA {role_name}"
            await conn.execute(text("""
                INSERT INTO users (id, email, hashed_password, full_name, is_active, is_verified, failed_login_attempts, ui_design_theme, recovery_email_verified, created_at, updated_at)
                VALUES (:id, :email, :hp, :fn, true, true, 0, 'default', false, now(), now())
            """), {"id": uid, "email": email, "hp": pwd_hash, "fn": full_name})
            rid = (await conn.execute(text("SELECT id FROM roles WHERE name=:rn"), {"rn": role_name})).scalar()
            await conn.execute(text("INSERT INTO user_roles (user_id, role_id) VALUES (:u, :r)"), {"u": uid, "r": rid})

async def cleanup_all(created_shipments, created_resources, created_sla_ids):
    async with async_engine.begin() as conn:
        for sid in created_shipments:
            await conn.execute(text("DELETE FROM recovery_action_items WHERE plan_id IN (SELECT id FROM recovery_plans WHERE shipment_id = :s)"), {"s": sid})
            await conn.execute(text("DELETE FROM recovery_plans WHERE shipment_id = :s"), {"s": sid})
            await conn.execute(text("DELETE FROM exception_audit_logs WHERE exception_id IN (SELECT id FROM shipment_exceptions WHERE shipment_id = :s)"), {"s": sid})
            await conn.execute(text("DELETE FROM impact_assessments WHERE shipment_id = :s"), {"s": sid})
            await conn.execute(text("DELETE FROM shipment_exceptions WHERE shipment_id = :s"), {"s": sid})
            await conn.execute(text("DELETE FROM tracking_events WHERE shipment_id = :s"), {"s": sid})
            await conn.execute(text("DELETE FROM shipment_milestones WHERE shipment_id = :s"), {"s": sid})
            await conn.execute(text("DELETE FROM shipments WHERE id = :s"), {"s": sid})
        for rid in created_resources:
            await conn.execute(text("DELETE FROM fleet_resources WHERE id = :r"), {"r": rid})
        for sla_id in created_sla_ids:
            await conn.execute(text("DELETE FROM sla_rules WHERE id = :s"), {"s": sla_id})
        await conn.execute(text("DELETE FROM exception_audit_logs WHERE exception_id IN (SELECT id FROM shipment_exceptions WHERE shipment_id IN (SELECT id FROM shipments WHERE carrier_code='QACAR'))"))
        await conn.execute(text("DELETE FROM shipment_exceptions WHERE shipment_id IN (SELECT id FROM shipments WHERE carrier_code='QACAR')"))
        await conn.execute(text("DELETE FROM tracking_events WHERE shipment_id IN (SELECT id FROM shipments WHERE carrier_code='QACAR')"))
        await conn.execute(text("DELETE FROM shipments WHERE carrier_code='QACAR'"))
        await conn.execute(text("DELETE FROM fleet_resources WHERE carrier_name='QA_CARRIER_CO'"))
        await conn.execute(text("DELETE FROM sla_rules WHERE carrier_name='QA_CARRIER_CO'"))
        await conn.execute(text("DELETE FROM exchange_rate_records WHERE currency_code = 'QAX'"))
        await conn.execute(text("DELETE FROM system_audit_logs WHERE actor_email LIKE 'qa_p345_%@qa-test.example.com'"))
        await conn.execute(text("DELETE FROM login_attempts WHERE email LIKE 'qa_p345_%@qa-test.example.com'"))
        await conn.execute(text("DELETE FROM users WHERE email LIKE 'qa_p345_%@qa-test.example.com' OR email = 'qa_p345_newuser@qa-test.example.com'"))

async def run():
    await setup_users()
    created_shipments = []
    created_resources = []
    created_sla_ids = []
    try:
        async with httpx.AsyncClient(timeout=20.0) as client:
            tokens = {}
            for role_name, email in ROLES:
                r = await client.post(f"{BASE_URL}/auth/login", json={"email": email, "password": QA_PASS})
                tokens[role_name] = r.json()["data"]["access_token"]

            h_admin = {"Authorization": f"Bearer {tokens['System Administrator']}"}
            h_analyst = {"Authorization": f"Bearer {tokens['Control Tower Analyst']}"}
            h_carrier = {"Authorization": f"Bearer {tokens['Carrier']}"}
            h_wh = {"Authorization": f"Bearer {tokens['Warehouse Supervisor']}"}

            # === PHASE 3: MASTER DATA & ADMIN ===
            # TC-MD-01: Create user + duplicate email check
            role_id_cust = (await client.get(f"{BASE_URL}/roles", headers=h_admin)).json()["data"][0]["id"]
            u_create = await client.post(f"{BASE_URL}/users", json={
                "email": "qa_p345_newuser@qa-test.example.com",
                "full_name": "QA Created User",
                "password": QA_PASS,
                "role_ids": [role_id_cust]
            }, headers=h_admin)
            u_dup = await client.post(f"{BASE_URL}/users", json={
                "email": "qa_p345_newuser@qa-test.example.com",
                "full_name": "QA Dup User",
                "password": QA_PASS,
                "role_ids": [role_id_cust]
            }, headers=h_admin)
            record("TC-MD-01", "Phase 3", "Create user & reject duplicate email", "PASS" if u_create.status_code in (200, 201) and u_dup.status_code in (400, 409) else "FAIL", f"create={u_create.status_code}, dup={u_dup.status_code}")

            # TC-MD-02: Fleet Resource CRUD (Vehicle & Driver)
            veh = await client.post(f"{BASE_URL}/resources", json={
                "resource_code": f"QA-VEH-{uuid.uuid4().hex[:6].upper()}",
                "type": "Vehicle",
                "category": "REFRIGERATED_TRUCK",
                "model": "Volvo FH16 Reefer",
                "carrier_name": "QA_CARRIER_CO",
                "status": "AVAILABLE"
            }, headers=h_admin)
            drv = await client.post(f"{BASE_URL}/resources", json={
                "resource_code": f"QA-DRV-{uuid.uuid4().hex[:6].upper()}",
                "type": "Driver",
                "category": "HEAVY_TRUCK_DRIVER",
                "model": "QA Driver One",
                "carrier_name": "QA_CARRIER_CO",
                "status": "AVAILABLE"
            }, headers=h_admin)
            veh_id = veh.json().get("data", {}).get("id") if veh.status_code in (200, 201) else None
            drv_id = drv.json().get("data", {}).get("id") if drv.status_code in (200, 201) else None
            if veh_id: created_resources.append(veh_id)
            if drv_id: created_resources.append(drv_id)
            record("TC-MD-02", "Phase 3", "Create Fleet Vehicle & Driver resources", "PASS" if veh_id and drv_id else "FAIL", f"veh={veh.status_code}, drv={drv.status_code}")

            # TC-MD-03: Exchange Rate & Negative rate rejection & Decimal conversion
            ex_ok = await client.post(f"{BASE_URL}/finance/exchange-rates", json={
                "currency_code": "QAX",
                "rate_per_usd": "1.2500",
                "source": "QA_TEST"
            }, headers=h_admin)
            ex_bad = await client.post(f"{BASE_URL}/finance/exchange-rates", json={
                "currency_code": "QAX",
                "rate_per_usd": "-5.0",
                "source": "QA_TEST"
            }, headers=h_admin)
            conv = await client.post(f"{BASE_URL}/finance/convert", json={"amount": "100.00", "from_currency": "QAX", "to_currency": "USD"}, headers=h_admin)
            conv_val = conv.json().get("data", {}).get("converted_amount") if conv.status_code == 200 else None
            record("TC-MD-03", "Phase 3", "Exchange rate upsert, negative rejection & decimal conversion", "PASS" if ex_ok.status_code in (200, 201) and ex_bad.status_code in (400, 422) and conv.status_code == 200 else "FAIL", f"ok={ex_ok.status_code}, neg={ex_bad.status_code}, conv={conv.status_code} ({conv_val})")

            # TC-MD-04: SLA Rule creation, DRAFT->APPROVED & invalid negative duration
            sla_ok = await client.post(f"{BASE_URL}/sla-rules", json={
                "rule_code": f"QA-SLA-{uuid.uuid4().hex[:6].upper()}",
                "name": "QA_TEST_SLA_RULE",
                "carrier_name": "QA_CARRIER_CO",
                "pickup_deadline_hours": 4.0,
                "delivery_deadline_hours": 24.0,
                "grace_period_minutes": 30,
                "rag_extracted": True
            }, headers=h_admin)
            sla_id = sla_ok.json().get("data", {}).get("id") if sla_ok.status_code in (200, 201) else None
            if sla_id: created_sla_ids.append(sla_id)
            sla_status = sla_ok.json().get("data", {}).get("approval_status") if sla_id else None
            sla_app = await client.post(f"{BASE_URL}/sla-rules/{sla_id}/approve", headers=h_admin) if sla_id else None
            sla_bad = await client.post(f"{BASE_URL}/sla-rules", json={
                "rule_code": f"QA-BAD-{uuid.uuid4().hex[:4]}",
                "name": "QA_BAD_SLA",
                "pickup_deadline_hours": -10.0,
                "delivery_deadline_hours": 0.0
            }, headers=h_admin)
            record("TC-MD-04", "Phase 3", "SLA rule RAG DRAFT gate, approval & negative SLA rejection", "PASS" if sla_status == "DRAFT" and sla_app and sla_app.status_code == 200 and sla_bad.status_code in (400, 422) else "FAIL", f"draft={sla_status}, approve={sla_app.status_code if sla_app else None}, neg={sla_bad.status_code}")

            # TC-MD-05: System AI, Integrations & Operational Rules read
            ai_cfg = await client.get(f"{BASE_URL}/system/ai-config", headers=h_admin)
            int_cfg = await client.get(f"{BASE_URL}/system/integrations", headers=h_admin)
            rules_cfg = await client.get(f"{BASE_URL}/system/rules", headers=h_admin)
            record("TC-MD-05", "Phase 3", "Read AI config, Integrations & Operational Rules", "PASS" if ai_cfg.status_code == 200 and int_cfg.status_code == 200 and rules_cfg.status_code == 200 else "FAIL", f"ai={ai_cfg.status_code}, int={int_cfg.status_code}, rules={rules_cfg.status_code}")

            # === PHASE 4: SHIPMENT LIFECYCLE ===
            # TC-SHP-01: Create valid shipment & reject invalid shipment
            shp_bad = await client.post(f"{BASE_URL}/shipments", json={"order_number": ""}, headers=h_analyst)
            now_iso = datetime.now(timezone.utc)
            shp_ok = await client.post(f"{BASE_URL}/shipments", json={
                "order_number": f"QA-ORD-{uuid.uuid4().hex[:6].upper()}",
                "tracking_number": f"QA-SHP-{uuid.uuid4().hex[:6].upper()}",
                "carrier_name": "QA_CARRIER_CO",
                "carrier_code": "QACAR",
                "transport_mode": "ROAD",
                "origin_city": "Chicago",
                "origin_country": "US",
                "destination_city": "Dallas",
                "destination_country": "US",
                "pickup_time_planned": (now_iso + timedelta(hours=2)).isoformat(),
                "estimated_delivery": (now_iso + timedelta(days=2)).isoformat(),
                "total_weight_kg": 1500.0,
                "total_packages": 10
            }, headers=h_analyst)
            shp_id = shp_ok.json().get("data", {}).get("id") if shp_ok.status_code in (200, 201) else None
            if shp_id: created_shipments.append(shp_id)
            record("TC-SHP-01", "Phase 4", "Create shipment & reject invalid payload", "PASS" if shp_id and shp_bad.status_code in (400, 422) else "FAIL", f"create={shp_ok.status_code}, bad={shp_bad.status_code}")

            if shp_id:
                # TC-SHP-02: Prohibited status jump CREATED -> DELIVERED
                jump = await client.patch(f"{BASE_URL}/shipments/{shp_id}/status", json={"status": "DELIVERED", "reason": "Skip all"}, headers=h_analyst)
                record("TC-SHP-02", "Phase 4", "Prohibited transition CREATED -> DELIVERED blocked", "PASS" if jump.status_code in (400, 409, 422) else "FAIL", f"status={jump.status_code}")

                # TC-SHP-03: Assign carrier/vehicle/driver -> Carrier reject without reason fails -> reject with reason succeeds -> reassign -> accept
                asg1 = await client.post(f"{BASE_URL}/shipments/{shp_id}/assign", json={
                    "vehicle_id": veh_id,
                    "driver_id": drv_id
                }, headers=h_analyst)
                rej_no_reason = await client.post(f"{BASE_URL}/shipments/{shp_id}/assignment-response", json={"accept": False}, headers=h_carrier)
                rej_ok = await client.post(f"{BASE_URL}/shipments/{shp_id}/assignment-response", json={"accept": False, "reason": "Driver unavailable"}, headers=h_carrier)
                asg2 = await client.post(f"{BASE_URL}/shipments/{shp_id}/assign", json={
                    "vehicle_id": veh_id,
                    "driver_id": drv_id
                }, headers=h_analyst)
                acc_ok = await client.post(f"{BASE_URL}/shipments/{shp_id}/assignment-response", json={"accept": True}, headers=h_carrier)
                record("TC-SHP-03", "Phase 4", "Carrier assign -> reject (reason required) -> reassign -> accept", "PASS" if asg1.status_code == 200 and rej_no_reason.status_code in (400, 422) and rej_ok.status_code == 200 and asg2.status_code == 200 and acc_ok.status_code == 200 else "FAIL", f"asg1={asg1.status_code}, rej_no={rej_no_reason.status_code}, rej_ok={rej_ok.status_code}, asg2={asg2.status_code}, acc={acc_ok.status_code}")

                # TC-SHP-04: Warehouse prepare -> Confirm pickup -> Start transit
                wh_prep = await client.post(f"{BASE_URL}/shipments/{shp_id}/warehouse-prepare", json={"ready": True, "notes": "Dock 4 ready"}, headers=h_wh)
                pickup = await client.post(f"{BASE_URL}/shipments/{shp_id}/confirm-pickup", json={"notes": "Picked up"}, headers=h_carrier)
                transit = await client.post(f"{BASE_URL}/shipments/{shp_id}/start", json={"notes": "Departed"}, headers=h_carrier)
                record("TC-SHP-04", "Phase 4", "Warehouse prep -> Confirm pickup -> Start transit", "PASS" if wh_prep.status_code == 200 and pickup.status_code == 200 and transit.status_code == 200 else "FAIL", f"wh={wh_prep.status_code}, pickup={pickup.status_code}, transit={transit.status_code}")

                # === PHASE 5: EXCEPTION MANAGEMENT ===
                # TC-EXC-01: Create Exception #1 + Deduplication check + Exception #2 (different type)
                exc1 = await client.post(f"{BASE_URL}/exceptions", json={
                    "shipment_id": shp_id,
                    "exception_type": "DELAY",
                    "severity": "HIGH",
                    "title": "QA Traffic Delay",
                    "description": "Highway closure"
                }, headers=h_analyst)
                exc1_id = exc1.json().get("data", {}).get("id") if exc1.status_code in (200, 201) else None
                exc1_dup = await client.post(f"{BASE_URL}/exceptions", json={
                    "shipment_id": shp_id,
                    "exception_type": "DELAY",
                    "severity": "HIGH",
                    "title": "QA Traffic Delay Duplicate",
                    "description": "Duplicate check"
                }, headers=h_analyst)
                exc2 = await client.post(f"{BASE_URL}/exceptions", json={
                    "shipment_id": shp_id,
                    "exception_type": "TEMPERATURE_EXCURSION",
                    "severity": "HIGH",
                    "title": "QA Temp Excursion",
                    "description": "Reefer +8C"
                }, headers=h_analyst)
                exc2_id = exc2.json().get("data", {}).get("id") if exc2.status_code in (200, 201) else None
                record("TC-EXC-01", "Phase 5", "Exception creation, deduplication & multi-exception", "PASS" if exc1_id and exc2_id and exc1_dup.status_code in (200, 409) else "FAIL", f"exc1={exc1.status_code}, dup={exc1_dup.status_code}, exc2={exc2.status_code}")

                if exc1_id and exc2_id:
                    # TC-EXC-02: Shipment close blocked while exceptions open
                    close_blk = await client.post(f"{BASE_URL}/shipments/{shp_id}/close", json={"reason": "Try premature close"}, headers=h_analyst)
                    record("TC-EXC-02", "Phase 4/5", "Shipment closure blocked by open exceptions", "PASS" if close_blk.status_code in (400, 409, 422) else "FAIL", f"close_status={close_blk.status_code}")

                    # TC-EXC-03: Analyst cannot resolve exception (Carrier-only rule), Carrier resolves exc1, exc2 stays OPEN
                    res_analyst = await client.post(f"{BASE_URL}/exceptions/{exc1_id}/resolve", json={"root_cause": "Traffic", "resolution_notes": "Analyst bypass attempt"}, headers=h_analyst)
                    ack1 = await client.post(f"{BASE_URL}/exceptions/{exc1_id}/acknowledge", json={"notes": "Acknowledged"}, headers=h_analyst)
                    res_carrier = await client.post(f"{BASE_URL}/exceptions/{exc1_id}/resolve", json={"root_cause": "Traffic", "resolution_notes": "Carrier rerouted around closure"}, headers=h_carrier)
                    exc2_get = await client.get(f"{BASE_URL}/exceptions/{exc2_id}", headers=h_analyst)
                    exc2_status = exc2_get.json().get("data", {}).get("status") if exc2_get.status_code == 200 else None
                    record("TC-EXC-03", "Phase 5", "Carrier-only resolution & multi-exception isolation", "PASS" if res_analyst.status_code == 403 and res_carrier.status_code == 200 and exc2_status == "OPEN" else "FAIL", f"analyst_resolve={res_analyst.status_code}, ack={ack1.status_code}, carrier_resolve={res_carrier.status_code}, exc2_status={exc2_status}")

                    # TC-EXC-04: Verify resolution -> Close -> Reopen
                    ver1 = await client.post(f"{BASE_URL}/exceptions/{exc1_id}/verify-resolution", json={"approved": True, "notes": "Verified"}, headers=h_analyst)
                    cls1 = await client.post(f"{BASE_URL}/exceptions/{exc1_id}/close", json={"notes": "Closing"}, headers=h_analyst)
                    reo1 = await client.post(f"{BASE_URL}/exceptions/{exc1_id}/reopen", json={"reason": "Issue recurred"}, headers=h_analyst)
                    record("TC-EXC-04", "Phase 5", "Exception verify -> close -> reopen lifecycle", "PASS" if ver1.status_code == 200 and cls1.status_code == 200 and reo1.status_code == 200 else "FAIL", f"ver={ver1.status_code}, close={cls1.status_code}, reopen={reo1.status_code}")

        with open("docs/testing/evidence/phase3_4_5_results.json", "w") as f:
            json.dump(results, f, indent=2)
    finally:
        await cleanup_all(created_shipments, created_resources, created_sla_ids)
        await async_engine.dispose()

if __name__ == "__main__":
    asyncio.run(run())
