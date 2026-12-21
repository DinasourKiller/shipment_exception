"""Phase 2: Live Authentication, Session, SSO & RBAC QA Test Suite."""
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

ROLES_TO_TEST = [
    ("System Administrator", "qa_test_admin@qa-test.example.com"),
    ("Control Tower Analyst", "qa_test_analyst@qa-test.example.com"),
    ("Carrier", "qa_test_carrier@qa-test.example.com"),
    ("Warehouse Supervisor", "qa_test_warehouse@qa-test.example.com"),
    ("Customer Service", "qa_test_cs@qa-test.example.com"),
    ("Customer", "qa_test_customer@qa-test.example.com"),
]

results = []

def record(tc_id, desc, status, detail=""):
    results.append({"id": tc_id, "desc": desc, "status": status, "detail": detail})
    print(f"[{status}] {tc_id}: {desc} | {detail}")

async def setup_qa_users():
    pwd_hash = hash_password(QA_PASS)
    created_ids = []
    async with async_engine.begin() as conn:
        # Clean any leftover QA users first
        await conn.execute(text("DELETE FROM login_attempts WHERE email LIKE 'qa_test_%@qa-test.example.com'"))
        await conn.execute(text("DELETE FROM users WHERE email LIKE 'qa_test_%@qa-test.example.com'"))

        for role_name, email in ROLES_TO_TEST:
            uid = uuid.uuid4()
            await conn.execute(text("""
                INSERT INTO users (id, email, hashed_password, full_name, is_active, is_verified, failed_login_attempts, ui_design_theme, recovery_email_verified, created_at, updated_at)
                VALUES (:id, :email, :hp, :fn, true, true, 0, 'default', false, now(), now())
            """), {"id": uid, "email": email, "hp": pwd_hash, "fn": f"QA Test {role_name}"})
            role_id = (await conn.execute(text("SELECT id FROM roles WHERE name = :rn"), {"rn": role_name})).scalar()
            if role_id:
                await conn.execute(text("INSERT INTO user_roles (user_id, role_id) VALUES (:uid, :rid)"), {"uid": uid, "rid": role_id})
            created_ids.append(uid)

        # Inactive user
        uid_inact = uuid.uuid4()
        await conn.execute(text("""
            INSERT INTO users (id, email, hashed_password, full_name, is_active, is_verified, failed_login_attempts, ui_design_theme, recovery_email_verified, created_at, updated_at)
            VALUES (:id, 'qa_test_inactive@qa-test.example.com', :hp, 'QA Inactive', false, true, 0, 'default', false, now(), now())
        """), {"id": uid_inact, "hp": pwd_hash})
        created_ids.append(uid_inact)

        # Locked user
        uid_lock = uuid.uuid4()
        await conn.execute(text("""
            INSERT INTO users (id, email, hashed_password, full_name, is_active, is_verified, failed_login_attempts, locked_until, ui_design_theme, recovery_email_verified, created_at, updated_at)
            VALUES (:id, 'qa_test_locked@qa-test.example.com', :hp, 'QA Locked', true, true, 5, :lu, 'default', false, now(), now())
        """), {"id": uid_lock, "hp": pwd_hash, "lu": datetime.now(timezone.utc) + timedelta(minutes=30)})
        created_ids.append(uid_lock)
    return created_ids

async def cleanup_qa_users():
    async with async_engine.begin() as conn:
        await conn.execute(text("DELETE FROM system_audit_logs WHERE actor_email LIKE 'qa_test_%@qa-test.example.com' OR actor_email = 'qa_test_reg@qa-test.example.com'"))
        await conn.execute(text("DELETE FROM login_attempts WHERE email LIKE 'qa_test_%@qa-test.example.com' OR email = 'qa_test_reg@qa-test.example.com'"))
        await conn.execute(text("DELETE FROM users WHERE email LIKE 'qa_test_%@qa-test.example.com' OR email = 'qa_test_reg@qa-test.example.com'"))

async def run_tests():
    await setup_qa_users()
    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            # TC-AUTH-01: Valid login + /auth/me
            r = await client.post(f"{BASE_URL}/auth/login", json={"email": "qa_test_admin@qa-test.example.com", "password": QA_PASS})
            admin_token = r.json().get("data", {}).get("access_token") if r.status_code == 200 else None
            has_cookie = "refresh_token" in r.cookies
            if r.status_code == 200 and admin_token and has_cookie:
                me = await client.get(f"{BASE_URL}/auth/me", headers={"Authorization": f"Bearer {admin_token}"})
                record("TC-AUTH-01", "Valid admin login & /auth/me", "PASS" if me.status_code == 200 else "FAIL", f"login={r.status_code}, cookie={has_cookie}, me={me.status_code}")
            else:
                record("TC-AUTH-01", "Valid admin login & /auth/me", "FAIL", f"status={r.status_code}, body={r.text[:150]}")

            # TC-AUTH-02: Empty login fields
            r2 = await client.post(f"{BASE_URL}/auth/login", json={"email": "", "password": ""})
            record("TC-AUTH-02", "Empty login fields rejected", "PASS" if r2.status_code in (400, 422) else "FAIL", f"status={r2.status_code}")

            # TC-AUTH-03: Non-existent user
            r3 = await client.post(f"{BASE_URL}/auth/login", json={"email": "qa_nonexistent@qa-test.example.com", "password": QA_PASS})
            record("TC-AUTH-03", "Non-existent email rejected", "PASS" if r3.status_code == 401 else "FAIL", f"status={r3.status_code}")

            # TC-AUTH-04: Wrong password + DB failed_login_attempts increment
            r4 = await client.post(f"{BASE_URL}/auth/login", json={"email": "qa_test_analyst@qa-test.example.com", "password": "WrongPassword!99"})
            async with async_engine.connect() as conn:
                fla = (await conn.execute(text("SELECT failed_login_attempts FROM users WHERE email='qa_test_analyst@qa-test.example.com'"))).scalar()
            record("TC-AUTH-04", "Wrong password rejected & increments failed_login_attempts", "PASS" if r4.status_code == 401 and fla == 1 else "FAIL", f"status={r4.status_code}, failed_login_attempts={fla}")

            # TC-AUTH-05: Inactive account login
            r5 = await client.post(f"{BASE_URL}/auth/login", json={"email": "qa_test_inactive@qa-test.example.com", "password": QA_PASS})
            record("TC-AUTH-05", "Inactive account login blocked", "PASS" if r5.status_code in (401, 403) else "FAIL", f"status={r5.status_code}")

            # TC-AUTH-06: Locked account login
            r6 = await client.post(f"{BASE_URL}/auth/login", json={"email": "qa_test_locked@qa-test.example.com", "password": QA_PASS})
            record("TC-AUTH-06", "Locked account login blocked", "PASS" if r6.status_code in (401, 403, 423, 429) else "FAIL", f"status={r6.status_code}")

            # TC-AUTH-07: Malformed & tampered JWT
            r7a = await client.get(f"{BASE_URL}/auth/me", headers={"Authorization": "Bearer not.a.jwt"})
            r7b = await client.get(f"{BASE_URL}/shipments")
            record("TC-AUTH-07", "Malformed & missing JWT rejected", "PASS" if r7a.status_code == 401 and r7b.status_code == 401 else "FAIL", f"malformed={r7a.status_code}, missing={r7b.status_code}")

            # TC-AUTH-08 & TC-AUTH-09: Refresh token rotation + reuse detection
            async with httpx.AsyncClient(timeout=15.0) as c_rot:
                lr = await c_rot.post(f"{BASE_URL}/auth/login", json={"email": "qa_test_carrier@qa-test.example.com", "password": QA_PASS})
                old_cookie = lr.cookies.get("refresh_token")
                rr = await c_rot.post(f"{BASE_URL}/auth/refresh")
                new_cookie = rr.cookies.get("refresh_token")
                rotated_ok = (rr.status_code == 200 and new_cookie and new_cookie != old_cookie)
                record("TC-AUTH-08", "Refresh token rotation issues new token", "PASS" if rotated_ok else "FAIL", f"status={rr.status_code}, rotated={new_cookie != old_cookie}")

                # Reuse old token
                c_reuse = httpx.AsyncClient(timeout=15.0, cookies={"refresh_token": old_cookie})
                reuse_r = await c_reuse.post(f"{BASE_URL}/auth/refresh")
                await c_reuse.aclose()
                # Verify new token was also revoked due to reuse detection
                after_reuse = await c_rot.post(f"{BASE_URL}/auth/refresh")
                record("TC-AUTH-09", "Refresh token reuse detected & revokes family", "PASS" if reuse_r.status_code == 401 and after_reuse.status_code == 401 else "FAIL", f"reuse={reuse_r.status_code}, subsequent={after_reuse.status_code}")

            # TC-AUTH-10: Logout invalidates session
            async with httpx.AsyncClient(timeout=15.0) as c_out:
                await c_out.post(f"{BASE_URL}/auth/login", json={"email": "qa_test_cs@qa-test.example.com", "password": QA_PASS})
                lo = await c_out.post(f"{BASE_URL}/auth/logout")
                post_lo = await c_out.post(f"{BASE_URL}/auth/refresh")
                record("TC-AUTH-10", "Logout revokes refresh session", "PASS" if lo.status_code == 200 and post_lo.status_code == 401 else "FAIL", f"logout={lo.status_code}, post_refresh={post_lo.status_code}")

            # TC-AUTH-11: Disabling user during active session invalidates access
            r_cus = await client.post(f"{BASE_URL}/auth/login", json={"email": "qa_test_customer@qa-test.example.com", "password": QA_PASS})
            cus_tok = r_cus.json()["data"]["access_token"]
            cus_me = await client.get(f"{BASE_URL}/auth/me", headers={"Authorization": f"Bearer {cus_tok}"})
            cus_id = cus_me.json()["data"]["id"]
            dis = await client.patch(f"{BASE_URL}/users/{cus_id}/status", json={"is_active": False}, headers={"Authorization": f"Bearer {admin_token}"})
            me_after_dis = await client.get(f"{BASE_URL}/auth/me", headers={"Authorization": f"Bearer {cus_tok}"})
            # Re-enable for RBAC tests
            await client.patch(f"{BASE_URL}/users/{cus_id}/status", json={"is_active": True}, headers={"Authorization": f"Bearer {admin_token}"})
            record("TC-AUTH-11", "Disabling user immediately blocks active JWT", "PASS" if dis.status_code == 200 and me_after_dis.status_code in (401, 403) else "FAIL", f"disable={dis.status_code}, me_after={me_after_dis.status_code}")

            # TC-AUTH-12: Public registration privilege escalation check
            reg = await client.post(f"{BASE_URL}/auth/register", json={
                "email": "qa_test_reg@qa-test.example.com",
                "password": QA_PASS,
                "full_name": "QA Registered User",
                "role": "System Administrator"
            })
            reg_role = reg.json().get("data", {}).get("role") if reg.status_code in (200, 201) else None
            # Check DB role of registered user
            async with async_engine.connect() as conn:
                db_roles = (await conn.execute(text("""
                    SELECT r.name FROM users u JOIN user_roles ur ON u.id=ur.user_id JOIN roles r ON ur.role_id=r.id
                    WHERE u.email='qa_test_reg@qa-test.example.com'
                """))).scalars().all()
            esc_blocked = ("System Administrator" not in db_roles)
            record("TC-AUTH-12", "Public registration blocks System Administrator escalation", "PASS" if esc_blocked else "FAIL", f"status={reg.status_code}, db_roles={db_roles}")

            # TC-AUTH-13: Forgot password & invalid reset token
            fp = await client.post(f"{BASE_URL}/auth/forgot-password", json={"email": "qa_test_customer@qa-test.example.com"})
            rp = await client.post(f"{BASE_URL}/auth/reset-password", json={"token": "invalid-reset-token-123", "new_password": QA_PASS})
            record("TC-AUTH-13", "Forgot password & invalid reset token handling", "PASS" if fp.status_code == 200 and rp.status_code in (400, 401, 404) else "FAIL", f"forgot={fp.status_code}, bad_reset={rp.status_code}")

            # TC-AUTH-14: Change password CAPTCHA generation & wrong answer rejection
            cap = await client.get(f"{BASE_URL}/auth/captcha", headers={"Authorization": f"Bearer {admin_token}"})
            cap_id = cap.json().get("data", {}).get("captcha_id", "") if cap.status_code == 200 else ""
            cp_bad = await client.post(f"{BASE_URL}/auth/change-password", json={
                "current_password": QA_PASS,
                "new_password": "QaNew!Pass#2026",
                "captcha_id": cap_id,
                "captcha_answer": "WRONG0"
            }, headers={"Authorization": f"Bearer {admin_token}"})
            record("TC-AUTH-14", "Change-password CAPTCHA rejects wrong answer", "PASS" if cap.status_code == 200 and cp_bad.status_code in (400, 422) else "FAIL", f"captcha={cap.status_code}, wrong_ans={cp_bad.status_code}")

            # TC-AUTH-15: Google SSO providers & redirect_uri allowlist
            sso_p = await client.get(f"{BASE_URL}/auth/sso/providers")
            sso_bad = await client.post(f"{BASE_URL}/auth/sso/authorize", json={"provider": "google", "redirect_uri": "https://evil.example.com/cb"})
            record("TC-AUTH-15", "SSO providers & open-redirect rejection", "PASS" if sso_p.status_code == 200 and sso_bad.status_code in (400, 403, 422) else "FAIL", f"providers={sso_p.status_code}, bad_redir={sso_bad.status_code}")

            # Login all 6 roles for RBAC matrix
            role_tokens = {}
            for role_name, email in ROLES_TO_TEST:
                lr = await client.post(f"{BASE_URL}/auth/login", json={"email": email, "password": QA_PASS})
                role_tokens[role_name] = lr.json()["data"]["access_token"]

            # TC-RBAC-01..06: Role-Permission Enforcement Matrix
            rbac_checks = [
                ("GET", "/users", {"System Administrator", "Control Tower Analyst"}),
                ("GET", "/roles", {"System Administrator", "Control Tower Analyst"}),
                ("GET", "/system/ai-config", {"System Administrator"}),
                ("GET", "/system/database-config", {"System Administrator"}),
                ("GET", "/audit", {"System Administrator", "Control Tower Analyst"}),
                ("GET", "/claims", {"System Administrator", "Control Tower Analyst", "Carrier"}),
                ("GET", "/shipments", {"System Administrator", "Control Tower Analyst", "Carrier", "Warehouse Supervisor", "Customer Service", "Customer"}),
                ("POST", "/shipments", {"System Administrator", "Control Tower Analyst"}),
                ("GET", "/notifications/email-config", {"System Administrator"}),
            ]
            mismatches = []
            matrix_rows = []
            for method, path, expected_allow in rbac_checks:
                row = {"endpoint": f"{method} {path}"}
                for role_name, tok in role_tokens.items():
                    hdrs = {"Authorization": f"Bearer {tok}"}
                    if method == "GET":
                        resp = await client.get(f"{BASE_URL}{path}", headers=hdrs)
                    else:
                        # send empty body; 422 means allowed past RBAC, 403 means denied
                        resp = await client.post(f"{BASE_URL}{path}", json={}, headers=hdrs)
                    allowed_actual = resp.status_code != 403
                    allowed_exp = role_name in expected_allow
                    row[role_name] = f"{resp.status_code} ({'ALLOW' if allowed_actual else 'DENY'})"
                    if allowed_actual != allowed_exp:
                        mismatches.append(f"{method} {path} for {role_name}: got {resp.status_code}, expected {'ALLOW' if allowed_exp else '403'}")
                matrix_rows.append(row)

            record("TC-RBAC-01", "6-Role RBAC matrix across 9 core endpoints", "PASS" if not mismatches else "FAIL", f"mismatches={mismatches}")

            # Save matrix for report
            with open("docs/testing/evidence/phase2_rbac_matrix.json", "w") as f:
                json.dump({"results": results, "matrix": matrix_rows}, f, indent=2)

    finally:
        await cleanup_qa_users()
        await async_engine.dispose()

if __name__ == "__main__":
    asyncio.run(run_tests())
