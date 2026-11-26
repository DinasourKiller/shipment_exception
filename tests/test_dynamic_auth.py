"""Tests for Dynamic Authentication & DB Role Provisioning."""

import pytest
from httpx import ASGITransport, AsyncClient
from app.main import app


@pytest.mark.asyncio
async def test_get_auth_roles():
    """Verify that publicly available enterprise roles can be dynamically loaded from DB."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as client:
        resp = await client.get("/api/v1/auth/roles")
        assert resp.status_code == 200
        data = resp.json()
        assert data["success"] is True
        assert isinstance(data["data"], list)
        assert len(data["data"]) > 0
        assert "Control Tower Analyst" in data["data"]
        assert "System Administrator" in data["data"]


@pytest.mark.asyncio
async def test_analyst_login_and_get_me():
    """Verify authentic DB user login and /me profile extraction with cleanup."""
    import uuid
    from app.database import get_db_session
    from app.modules.authentication.models import RefreshToken, User as DBUser
    from app.modules.roles.models import user_roles
    from sqlalchemy import delete, select

    email = f"dyn_me_{uuid.uuid4().hex[:8]}@controltower.corp"
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as client:
        reg_resp = await client.post(
            "/api/v1/auth/register",
            json={
                "email": email,
                "password": "Password123!",
                "full_name": "Dynamic Auth Tester",
                "role_name": "Carrier",
            },
        )
        assert reg_resp.status_code == 201

        login_resp = await client.post(
            "/api/v1/auth/login",
            json={"email": email, "password": "Password123!"},
        )
        assert login_resp.status_code == 200
        login_data = login_resp.json()
        assert login_data["success"] is True
        token = login_data["data"]["access_token"]
        assert token

        me_resp = await client.get(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert me_resp.status_code == 200
        me_data = me_resp.json()
        assert me_data["success"] is True
        assert me_data["data"]["email"] == email

    async for session in get_db_session():
        u = (await session.execute(select(DBUser).where(DBUser.email == email))).scalar_one_or_none()
        if u:
            await session.execute(delete(RefreshToken).where(RefreshToken.user_id == u.id))
            await session.execute(delete(user_roles).where(user_roles.c.user_id == u.id))
            await session.delete(u)
            await session.commit()


@pytest.mark.asyncio
async def test_dynamic_user_registration_and_login():
    """Verify dynamic account registration and immediate login against DB."""
    import uuid
    random_suffix = uuid.uuid4().hex[:6]
    new_email = f"dynamic_user_{random_suffix}@controltower.corp"

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as client:
        reg_resp = await client.post(
            "/api/v1/auth/register",
            json={
                "email": new_email,
                "password": "Password123!",
                "full_name": "Elena Rostova",
                "role_name": "Carrier",
            },
        )
        assert reg_resp.status_code == 201
        reg_data = reg_resp.json()
        assert reg_data["success"] is True
        assert reg_data["data"]["email"] == new_email

        # Authenticate with the new credentials
        login_resp = await client.post(
            "/api/v1/auth/login",
            json={"email": new_email, "password": "Password123!"},
        )
        assert login_resp.status_code == 200
        token = login_resp.json()["data"]["access_token"]

        # Validate /me
        me_resp = await client.get(
            "/api/v1/auth/me",
            headers={"Authorization": f"Bearer {token}"},
        )
        assert me_resp.status_code == 200
        user = me_resp.json()["data"]
        assert user["full_name"] == "Elena Rostova"
        assert "Carrier" in user["roles"]

        # Clean up test user to preserve database hygiene
        from app.database import get_db_session
        from app.modules.authentication.models import User as DBUser
        from app.modules.roles.models import user_roles
        from sqlalchemy import delete
        async for session in get_db_session():
            del_user_res = await session.execute(delete(DBUser).where(DBUser.email == new_email).returning(DBUser.id))
            del_ids = del_user_res.scalars().all()
            if del_ids:
                await session.execute(delete(user_roles).where(user_roles.c.user_id.in_(del_ids)))
            await session.commit()
            break


@pytest.mark.asyncio
async def test_invalid_credentials_rejected():
    """Verify invalid credentials return 401 Unauthorized."""
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://testserver") as client:
        resp = await client.post(
            "/api/v1/auth/login",
            json={"email": "analyst@controltower.corp", "password": "WrongPassword!"},
        )
        assert resp.status_code == 401
        data = resp.json()
        assert data["success"] is False
