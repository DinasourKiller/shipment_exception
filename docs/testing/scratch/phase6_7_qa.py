"""Phases 6 & 7: Recovery Planning, Action Items, SLA Resolution & Claims Live QA Suite."""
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
    ("System Administrator", "qa_p67_admin@qa-test.example.com", "QA Admin"),
    ("Control Tower Analyst", "qa_p67_analyst@qa-test.example.com", "QA Analyst"),
    ("Carrier", "qa_p67_carrier1@qa-test.example.com", "QA_CARRIER_1"),
    ("Carrier", "qa_p67_carrier2@qa-test.example.com", "QA_CARRIER_2"),
]

results = []

def record(tc_id, phase, desc, status, detail=""):
    results.append({"id": tc_id, "phase": phase, "desc": desc, "status": status, "detail": detail})
    print(f"[{status}] {tc_id} ({phase}): {desc} | {detail}")

async def setup_users():
    pwd_hash = hash_password(QA_PASS)
    async with async_engine.begin() as conn:
        await conn.execute(text("DELETE FROM users WHERE email LIKE 'qa_p67_%@qa-test.example.com'"))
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
        await conn.execute(text("DELETE FROM claim_audit_events WHERE claim_id IN (SELECT id FROM carrier_claims WHERE carrier_code='QAC1')"))
        await conn.execute(text("DELETE FROM carrier_claims WHERE carrier_code='QAC1'"))
        await conn.execute(text("DELETE FROM recovery_audit_logs WHERE recovery_plan_id IN (SELECT id FROM recovery_plans WHERE carrier_code='QAC1')"))
        await conn.execute(text("DELETE FROM recovery_action_items WHERE recovery_plan_id IN (SELECT id FROM recovery_plans WHERE carrier_code='QAC1')"))
        await conn.execute(text("DELETE FROM recovery_plans WHERE carrier_code='QAC1'"))
        await conn.execute(text("DELETE FROM exception_audit_logs WHERE exception_id IN (SELECT id FROM shipment_exceptions WHERE shipment_id IN (SELECT id FROM shipments WHERE carrier_code='QAC1'))"))
        await conn.execute(text("DELETE FROM shipment_exceptions WHERE shipment_id IN (SELECT id FROM shipments WHERE carrier_code='QAC1')"))
        await conn.execute(text("DELETE FROM shipments WHERE carrier_code='QAC1'"))
        await conn.execute(text("DELETE FROM sla_rules WHERE carrier_code='QAC1'"))
        await conn.execute(text("DELETE FROM system_audit_logs WHERE actor_email LIKE 'qa_p67_%@qa-test.example.com'"))
        await conn.execute(text("DELETE FROM login_attempts WHERE email LIKE 'qa_p67_%@qa-test.example.com'"))
        await conn.execute(text("DELETE FROM users WHERE email LIKE 'qa_p67_%@qa-test.example.com'"))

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
            h_c1 = {"Authorization": f"Bearer {tokens['QA_CARRIER_1']}"}
            h_c2 = {"Authorization": f"Bearer {tokens['QA_CARRIER_2']}"}

            # Setup shipment + exception for QA_CARRIER_1
            now_iso = datetime.now(timezone.utc)
            shp = await client.post(f"{BASE_URL}/shipments", json={
                "order_number": f"QA-ORD-{uuid.uuid4().hex[:6].upper()}",
                "tracking_number": f"QA-SHP-{uuid.uuid4().hex[:6].upper()}",
                "carrier_name": "QA_CARRIER_1",
                "carrier_code": "QAC1",
                "transport_mode": "ROAD",
                "origin_city": "Chicago",
                "origin_country": "US",
                "destination_city": "Dallas",
                "destination_country": "US",
                "pickup_time_planned": (now_iso + timedelta(hours=1)).isoformat(),
                "estimated_delivery": (now_iso + timedelta(days=2)).isoformat(),
            }, headers=h_analyst)
            shp_id = shp.json()["data"]["id"]

            exc = await client.post(f"{BASE_URL}/exceptions", json={
                "shipment_id": shp_id,
                "exception_type": "DELAY",
                "severity": "HIGH",
                "title": "QA Recovery Delay",
                "description": "Breakdown on I-55"
            }, headers=h_analyst)
            exc_id = exc.json()["data"]["id"]

            # === PHASE 6: RECOVERY ===
            # TC-REC-01: Create recovery plan + negative cost rejection
            rec_bad = await client.post(f"{BASE_URL}/recovery", json={
                "exception_id": exc_id,
                "plan_type": "AIR_EXPEDITE",
                "carrier_code": "QAC1",
                "carrier_name": "QA_CARRIER_1",
                "estimated_cost": -100.0,
                "estimated_recovery_hours": 4.0
            }, headers=h_analyst)
            rec_ok = await client.post(f"{BASE_URL}/recovery", json={
                "exception_id": exc_id,
                "plan_type": "AIR_EXPEDITE",
                "carrier_code": "QAC1",
                "carrier_name": "QA_CARRIER_1",
                "estimated_cost": 450.0,
                "estimated_recovery_hours": 6.0,
                "instructions": "Dispatch spare tractor"
            }, headers=h_analyst)
            plan_id = rec_ok.json().get("data", {}).get("id") if rec_ok.status_code in (200, 201) else None
            record("TC-REC-01", "Phase 6", "Create recovery plan & reject negative cost", "PASS" if plan_id and rec_bad.status_code in (400, 422) else "FAIL", f"create={rec_ok.status_code}, neg={rec_bad.status_code}")

            if plan_id:
                # TC-REC-02: Request carrier -> Unauthorized Carrier 2 blocked -> Carrier 1 accepts -> Dispatch -> Fail -> Exception returns to UNDER_ANALYSIS
                req_c = await client.post(f"{BASE_URL}/recovery/{plan_id}/request-carrier", json={"notes": "Please accept"}, headers=h_analyst)
                c2_resp = await client.post(f"{BASE_URL}/recovery/{plan_id}/carrier-respond", json={"accepted": True}, headers=h_c2)
                c1_resp = await client.post(f"{BASE_URL}/recovery/{plan_id}/carrier-respond", json={"accepted": True, "notes": "Accepted by QAC1"}, headers=h_c1)
                disp = await client.post(f"{BASE_URL}/recovery/{plan_id}/dispatch", json={"notes": "Dispatched"}, headers=h_analyst)
                fail_r = await client.post(f"{BASE_URL}/recovery/{plan_id}/fail", json={"failure_reason": "Spare tractor broke down"}, headers=h_analyst)
                exc_after_fail = (await client.get(f"{BASE_URL}/exceptions/{exc_id}", headers=h_analyst)).json()["data"]["status"]
                record("TC-REC-02", "Phase 6", "Recovery request -> cross-carrier block -> accept -> dispatch -> fail", "PASS" if req_c.status_code == 200 and c2_resp.status_code == 403 and c1_resp.status_code == 200 and disp.status_code == 200 and fail_r.status_code == 200 and exc_after_fail == "UNDER_ANALYSIS" else "FAIL", f"req={req_c.status_code}, c2={c2_resp.status_code}, c1={c1_resp.status_code}, disp={disp.status_code}, fail={fail_r.status_code}, exc_status={exc_after_fail}")

                # TC-REC-03: Action items lifecycle on a new plan
                rec2 = await client.post(f"{BASE_URL}/recovery", json={
                    "exception_id": exc_id,
                    "plan_type": "ROUTE_REDIRECT",
                    "carrier_code": "QAC1",
                    "carrier_name": "QA_CARRIER_1",
                    "estimated_cost": 300.0,
                    "estimated_recovery_hours": 3.0
                }, headers=h_analyst)
                p2_id = rec2.json()["data"]["id"]
                act = await client.post(f"{BASE_URL}/recovery/{p2_id}/actions", json={
                    "action_description": "QA Reroute Action",
                    "assigned_role": "Carrier",
                    "assigned_organization": "QA_CARRIER_1"
                }, headers=h_analyst)
                act_id = act.json().get("data", {}).get("id") if act.status_code in (200, 201) else None
                t1 = await client.post(f"{BASE_URL}/recovery/actions/{act_id}/transition", json={"target_status": "ASSIGNED"}, headers=h_analyst) if act_id else None
                t2 = await client.post(f"{BASE_URL}/recovery/actions/{act_id}/transition", json={"target_status": "ACCEPTED"}, headers=h_c1) if act_id else None
                record("TC-REC-03", "Phase 6", "Recovery action item creation & state transitions", "PASS" if act_id and t1.status_code == 200 and t2.status_code == 200 else "FAIL", f"act={act.status_code}, t1={t1.status_code if t1 else None}, t2={t2.status_code if t2 else None}")

            # === PHASE 7: SLA & CLAIMS ===
            # TC-SLA-01: DRAFT SLA excluded from resolution, APPROVED SLA resolved
            sla_draft = await client.post(f"{BASE_URL}/sla-rules", json={
                "rule_code": f"QA-DRF-{uuid.uuid4().hex[:5].upper()}",
                "name": "QA Draft Rule",
                "carrier_code": "QAC1",
                "carrier_name": "QA_CARRIER_1",
                "approval_status": "DRAFT",
                "rag_extracted": True,
                "pickup_deadline_hours": 2.0,
                "delivery_deadline_hours": 12.0
            }, headers=h_admin)
            sla_id = sla_draft.json()["data"]["id"]
            res_before = await client.get(f"{BASE_URL}/sla-rules/resolve", params={"carrier_code": "QAC1"}, headers=h_analyst)
            matched_before = res_before.json().get("data", {}).get("rule_code") if res_before.status_code == 200 else None
            await client.post(f"{BASE_URL}/sla-rules/{sla_id}/approve", headers=h_admin)
            res_after = await client.get(f"{BASE_URL}/sla-rules/resolve", params={"carrier_code": "QAC1"}, headers=h_analyst)
            matched_after = res_after.json().get("data", {}).get("rule_code") if res_after.status_code == 200 else None
            record("TC-SLA-01", "Phase 7", "DRAFT SLA excluded from resolve; APPROVED SLA selected", "PASS" if matched_before != sla_draft.json()["data"]["rule_code"] and matched_after == sla_draft.json()["data"]["rule_code"] else "FAIL", f"before={matched_before}, after={matched_after}")

            # TC-CLM-01: Claims create -> Carrier 2 blocked -> Carrier 1 disputes -> Analyst settles -> Terminal guard blocks re-dispute
            clm = await client.post(f"{BASE_URL}/claims", json={
                "shipment_id": shp_id,
                "exception_id": exc_id,
                "carrier_code": "QAC1",
                "carrier_name": "QA_CARRIER_1",
                "claimed_amount_usd": 1200.0,
                "incident_description": "SLA breach delay"
            }, headers=h_analyst)
            clm_id = clm.json().get("data", {}).get("id") if clm.status_code in (200, 201) else None
            c2_clm = await client.post(f"{BASE_URL}/claims/{clm_id}/dispute", json={"dispute_reason": "Not ours"}, headers=h_c2) if clm_id else None
            c1_clm = await client.post(f"{BASE_URL}/claims/{clm_id}/dispute", json={"dispute_reason": "Weather force majeure"}, headers=h_c1) if clm_id else None
            settle = await client.post(f"{BASE_URL}/claims/{clm_id}/settle", json={"settled_amount_usd": 800.0, "settlement_notes": "Agreed 800"}, headers=h_analyst) if clm_id else None
            post_settle = await client.post(f"{BASE_URL}/claims/{clm_id}/dispute", json={"dispute_reason": "Re-dispute"}, headers=h_c1) if clm_id else None
            record("TC-CLM-01", "Phase 7", "Claims lifecycle, cross-carrier isolation & terminal guard", "PASS" if clm_id and c2_clm.status_code == 403 and c1_clm.status_code == 200 and settle.status_code == 200 and post_settle.status_code in (400, 409) else "FAIL", f"create={clm.status_code}, c2={c2_clm.status_code if c2_clm else None}, c1={c1_clm.status_code if c1_clm else None}, settle={settle.status_code if settle else None}, post={post_settle.status_code if post_settle else None}")

        with open("docs/testing/evidence/phase6_7_results.json", "w") as f:
            json.dump(results, f, indent=2)
    finally:
        await cleanup()
        await async_engine.dispose()

if __name__ == "__main__":
    asyncio.run(run())
