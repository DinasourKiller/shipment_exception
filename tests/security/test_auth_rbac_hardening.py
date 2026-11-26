"""Security regression tests for registration, RBAC, lockout, token replay, and OTP hardening."""

import uuid
from datetime import datetime, timezone
import pytest
from httpx import AsyncClient
from sqlalchemy import delete, select

from app.common.constants import REFRESH_TOKEN_COOKIE_NAME
from app.core.exceptions import ValidationException
from app.core.security import generate_opaque_token, hash_password, hash_token
from app.database.connection import get_db_session
from app.modules.authentication.models import PasswordResetToken, RefreshToken, User
from app.modules.roles.models import Role, user_roles
from app.modules.authentication.repository import AuthenticationRepository
from app.modules.delivery.models import DeliveryOtp, ProofOfDelivery
from app.modules.delivery.schemas import PodSubmissionRequest
from app.modules.delivery.service import DeliveryService
from app.modules.shipments.models import Shipment


async def _create_temp_user(role_name: str = "Carrier", password: str = "StrongPass123!") -> User:
    email = f"sec_hardening_{uuid.uuid4().hex[:10]}@controltower.corp"
    async for session in get_db_session():
        role_res = await session.execute(select(Role).where(Role.name == role_name))
        role = role_res.scalar_one_or_none()
        user = User(
            email=email,
            hashed_password=hash_password(password),
            full_name="Security Test User",
            is_active=True,
            is_verified=True,
        )
        if role:
            user.roles = [role]
        session.add(user)
        await session.commit()
        await session.refresh(user)
        return user


async def _delete_temp_user_by_email(email: str) -> None:
    async for session in get_db_session():
        res = await session.execute(select(User).where(User.email == email))
        user = res.scalar_one_or_none()
        if user:
            await session.execute(delete(RefreshToken).where(RefreshToken.user_id == user.id))
            await session.execute(delete(PasswordResetToken).where(PasswordResetToken.user_id == user.id))
            await session.execute(delete(user_roles).where(user_roles.c.user_id == user.id))
            await session.delete(user)
            await session.commit()


@pytest.mark.parametrize("privileged_role", ["System Administrator", "Control Tower Analyst", "Operations Manager"])
async def test_public_register_rejects_privileged_roles(async_client: AsyncClient, privileged_role: str):
    """Self-registration must reject any privileged role with 403 Forbidden."""
    email = f"privesc_{uuid.uuid4().hex[:8]}@controltower.corp"
    try:
        response = await async_client.post(
            "/api/v1/auth/register",
            json={
                "email": email,
                "password": "StrongPassword123!",
                "full_name": "Privilege Escalation Tester",
                "role_name": privileged_role,
            },
        )
        assert response.status_code == 403
        payload = response.json()
        assert payload["success"] is False
    finally:
        await _delete_temp_user_by_email(email)


async def test_public_register_allows_carrier_role(async_client: AsyncClient):
    """Self-registration with standard Carrier role succeeds with 201 Created."""
    email = f"carrier_reg_{uuid.uuid4().hex[:8]}@controltower.corp"
    try:
        response = await async_client.post(
            "/api/v1/auth/register",
            json={
                "email": email,
                "password": "StrongPassword123!",
                "full_name": "Legitimate Carrier",
                "role_name": "Carrier",
            },
        )
        assert response.status_code == 201
        payload = response.json()
        assert payload["success"] is True
        assert payload["data"]["email"] == email
    finally:
        await _delete_temp_user_by_email(email)


async def test_non_admin_blocked_from_user_and_role_management(async_client: AsyncClient):
    """Carrier user must receive 403 Forbidden on all admin user/role endpoints."""
    carrier = await _create_temp_user(role_name="Carrier", password="CarrierPass123!")
    target = await _create_temp_user(role_name="Customer", password="CustomerPass123!")
    try:
        login_resp = await async_client.post(
            "/api/v1/auth/login",
            json={"email": carrier.email, "password": "CarrierPass123!"},
        )
        assert login_resp.status_code == 200
        token = login_resp.json()["data"]["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        res_update = await async_client.put(
            f"/api/v1/users/{target.id}",
            json={"full_name": "Tampered Name"},
            headers=headers,
        )
        assert res_update.status_code == 403

        res_sync = await async_client.put(
            f"/api/v1/users/{target.id}/roles",
            json={"role_ids": []},
            headers=headers,
        )
        assert res_sync.status_code == 403

        res_create_role = await async_client.post(
            "/api/v1/roles",
            json={"name": "RogueAdmin", "description": "Unauthorized", "permission_ids": []},
            headers=headers,
        )
        assert res_create_role.status_code == 403

        res_assign = await async_client.post(
            f"/api/v1/roles/assign/{target.id}",
            json={"role_ids": []},
            headers=headers,
        )
        assert res_assign.status_code == 403
    finally:
        await _delete_temp_user_by_email(carrier.email)
        await _delete_temp_user_by_email(target.email)


async def test_login_brute_force_lockout_after_five_failures(async_client: AsyncClient):
    """Five consecutive failed logins must lock the account for subsequent attempts."""
    user = await _create_temp_user(role_name="Carrier", password="CorrectPassword123!")
    try:
        for _ in range(5):
            resp = await async_client.post(
                "/api/v1/auth/login",
                json={"email": user.email, "password": "WrongPassword999!"},
            )
            assert resp.status_code == 401

        # 6th attempt even with correct password must be blocked by lockout
        locked_resp = await async_client.post(
            "/api/v1/auth/login",
            json={"email": user.email, "password": "CorrectPassword123!"},
        )
        assert locked_resp.status_code == 401
        assert "locked" in locked_resp.json()["error"]["message"].lower()
    finally:
        await _delete_temp_user_by_email(user.email)


async def test_refresh_token_single_use_and_replay_revokes_family(async_client: AsyncClient):
    """Replaying a rotated refresh token must fail (401) and revoke the entire token family."""
    user = await _create_temp_user(role_name="Carrier", password="RefreshPassword123!")
    try:
        login_resp = await async_client.post(
            "/api/v1/auth/login",
            json={"email": user.email, "password": "RefreshPassword123!"},
        )
        assert login_resp.status_code == 200
        old_cookie = login_resp.cookies.get(REFRESH_TOKEN_COOKIE_NAME)
        assert old_cookie

        # First rotation succeeds and issues a new cookie
        rotate_resp = await async_client.post(
            "/api/v1/auth/refresh",
            cookies={REFRESH_TOKEN_COOKIE_NAME: old_cookie},
        )
        assert rotate_resp.status_code == 200
        new_cookie = rotate_resp.cookies.get(REFRESH_TOKEN_COOKIE_NAME)
        assert new_cookie and new_cookie != old_cookie

        # Replay of the already-rotated old cookie must fail with 401
        replay_resp = await async_client.post(
            "/api/v1/auth/refresh",
            cookies={REFRESH_TOKEN_COOKIE_NAME: old_cookie},
        )
        assert replay_resp.status_code == 401

        # Family revocation: the newer cookie is now also revoked
        subsequent_resp = await async_client.post(
            "/api/v1/auth/refresh",
            cookies={REFRESH_TOKEN_COOKIE_NAME: new_cookie},
        )
        assert subsequent_resp.status_code == 401
    finally:
        await _delete_temp_user_by_email(user.email)


async def test_delivery_otp_expiry_attempt_limit_and_single_use():
    """Verify OTP has 10-min TTL, locks out after 5 wrong guesses, and cannot be replayed."""
    tracking_num = f"SEC-OTP-{uuid.uuid4().hex[:8]}"
    shipment_id = None
    try:
        async for session in get_db_session():
            shipment = Shipment(
                external_reference=f"EXT-{tracking_num}",
                order_number=f"ORD-{tracking_num}",
                tracking_number=tracking_num,
                status="OUT_FOR_DELIVERY",
                carrier_code="TEST-CARRIER",
                carrier_name="Test Carrier",
                total_weight_kg=10.0,
                total_packages=1,
                origin_city="New York",
                origin_country="US",
                destination_city="Chicago",
                destination_country="US",
                estimated_delivery=datetime.now(timezone.utc),
            )
            session.add(shipment)
            await session.commit()
            await session.refresh(shipment)
            shipment_id = shipment.id

            service = DeliveryService(session=session)
            otp_info = await service.generate_otp(shipment_id)
            assert otp_info.expires_in_minutes == 10
            assert len(otp_info.otp_code) == 6

            # Fetch the real plaintext? We only have hash in DB, so test wrong attempts first
            for _ in range(5):
                with pytest.raises(ValidationException):
                    await service.submit_pod(
                        shipment_id=shipment_id,
                        request=PodSubmissionRequest(
                            recipient_name="Test Recipient",
                            otp_code="000000",
                        ),
                    )

            # After 5 failed attempts, the active OTP must be invalidated (is_used=True)
            res = await session.execute(
                select(DeliveryOtp).where(DeliveryOtp.shipment_id == shipment_id)
            )
            otp_record = res.scalar_one()
            assert otp_record.is_used is True

            # Generating a fresh OTP works and can be used once, then cannot be replayed
            otp_info_2 = await service.generate_otp(shipment_id)
            assert otp_info_2.expires_in_minutes == 10
            # Verify via known hash replacement for deterministic single-use replay test
            res2 = await session.execute(
                select(DeliveryOtp)
                .where(DeliveryOtp.shipment_id == shipment_id, DeliveryOtp.is_used == False)
            )
            active_otp = res2.scalar_one()
            active_otp.otp_hash = DeliveryService._hash_otp(shipment_id, "654321")
            await session.commit()

            pod = await service.submit_pod(
                shipment_id=shipment_id,
                request=PodSubmissionRequest(
                    recipient_name="Verified Recipient",
                    otp_code="654321",
                ),
            )
            assert pod.recipient_name == "Verified Recipient"

            # Replaying the same OTP must fail
            with pytest.raises(ValidationException):
                await service.submit_pod(
                    shipment_id=shipment_id,
                    request=PodSubmissionRequest(
                        recipient_name="Replay Attacker",
                        otp_code="654321",
                    ),
                )
    finally:
        if shipment_id:
            async for session in get_db_session():
                await session.execute(delete(ProofOfDelivery).where(ProofOfDelivery.shipment_id == shipment_id))
                await session.execute(delete(DeliveryOtp).where(DeliveryOtp.shipment_id == shipment_id))
                await session.execute(delete(Shipment).where(Shipment.id == shipment_id))
                await session.commit()


async def test_forgot_and_reset_password_single_use_and_session_revocation(async_client: AsyncClient):
    """Forgot-password issues hashed single-use token; reset-password updates password and revokes sessions."""
    user = await _create_temp_user(role_name="Carrier", password="OldPassword123!")
    try:
        # Login first to get an active refresh cookie
        login_resp = await async_client.post(
            "/api/v1/auth/login",
            json={"email": user.email, "password": "OldPassword123!"},
        )
        assert login_resp.status_code == 200
        old_cookie = login_resp.cookies.get(REFRESH_TOKEN_COOKIE_NAME)

        # Request password reset (returns generic non-enumerating success)
        forgot_resp = await async_client.post(
            "/api/v1/auth/forgot-password",
            json={"email": user.email, "reset_base_url": "http://localhost:3000"},
        )
        assert forgot_resp.status_code == 200

        # Non-existent email also returns generic 200 (no user enumeration)
        enum_resp = await async_client.post(
            "/api/v1/auth/forgot-password",
            json={"email": "nobody_here@controltower.corp"},
        )
        assert enum_resp.status_code == 200

        # Replace DB token hash with a known test token for deterministic end-to-end verification
        known_raw = generate_opaque_token(32)
        async for session in get_db_session():
            res = await session.execute(
                select(PasswordResetToken).where(
                    PasswordResetToken.user_id == user.id,
                    PasswordResetToken.is_used == False,  # noqa: E712
                )
            )
            prt = res.scalar_one()
            prt.token_hash = hash_token(known_raw)
            await session.commit()

        # Complete reset
        reset_resp = await async_client.post(
            "/api/v1/auth/reset-password",
            json={"token": known_raw, "new_password": "NewStrongPassword456!"},
        )
        assert reset_resp.status_code == 200

        # Replaying the same reset token must fail with 401
        replay_resp = await async_client.post(
            "/api/v1/auth/reset-password",
            json={"token": known_raw, "new_password": "AnotherPassword789!"},
        )
        assert replay_resp.status_code == 401

        # Prior refresh token session must be revoked
        refresh_resp = await async_client.post(
            "/api/v1/auth/refresh",
            cookies={REFRESH_TOKEN_COOKIE_NAME: old_cookie},
        )
        assert refresh_resp.status_code == 401

        # New password works
        new_login = await async_client.post(
            "/api/v1/auth/login",
            json={"email": user.email, "password": "NewStrongPassword456!"},
        )
        assert new_login.status_code == 200
    finally:
        await _delete_temp_user_by_email(user.email)
