"""Security regression tests for object merging, ReDoS bounds, WebSockets, and email templates."""

import time
import pytest
from pydantic import ValidationError
from starlette.testclient import TestClient

from app.core.exceptions import ValidationException
from app.core.jwt import create_access_token
from app.core.object_safety import safe_deep_merge, safe_setattr_update
from app.main import app
from app.modules.ai.service import AIService
from app.modules.delivery.schemas import PodSubmissionRequest
from app.modules.notifications.email_service import render_corporate_html_email
from app.modules.realtime.connection_manager import ConnectionManager
from app.modules.realtime.schemas import (
    CHANNEL_ALERTS_ALL,
    CHANNEL_AUDIT_LIVE,
    CHANNEL_TELEMETRY_ALL,
)


# ---------------------------------------------------------------------------
# 1. Object Merging & Prototype Pollution / Dunder Protection
# ---------------------------------------------------------------------------


@pytest.mark.parametrize("bad_key", ["__proto__", "constructor", "prototype", "__class__", "__dict__", "__globals__"])
def test_safe_deep_merge_blocks_prohibited_keys(bad_key: str):
    """safe_deep_merge must reject prototype-pollution and dunder keys."""
    with pytest.raises(ValidationException):
        safe_deep_merge({"a": 1}, {bad_key: {"polluted": True}})


def test_safe_deep_merge_bounds_recursion_depth():
    """safe_deep_merge must reject deeply nested objects exceeding max_depth."""
    nested = {"x": 1}
    for _ in range(12):
        nested = {"nest": nested}
    with pytest.raises(ValidationException):
        safe_deep_merge({}, nested, max_depth=8)


def test_safe_setattr_update_enforces_allowlist():
    """safe_setattr_update must only allow explicitly permitted fields."""
    class Dummy:
        name = "old"
        is_admin = False

    d = Dummy()
    safe_setattr_update(d, {"name": "new"}, allowed_fields=["name"])
    assert d.name == "new"

    with pytest.raises(ValidationException):
        safe_setattr_update(d, {"is_admin": True}, allowed_fields=["name"])


# ---------------------------------------------------------------------------
# 2. ReDoS & Bounded Regex Tests
# ---------------------------------------------------------------------------


def test_ai_sanitization_and_json_extraction_resist_redos():
    """Adversarial 50KB inputs must be processed quickly without catastrophic backtracking."""
    evil_script = "<script " + ("a" * 50000)
    t0 = time.perf_counter()
    AIService._sanitize_llm_output(evil_script)
    elapsed_ms = (time.perf_counter() - t0) * 1000
    assert elapsed_ms < 200

    evil_braces = "{" * 50000
    t1 = time.perf_counter()
    assert AIService._extract_json_from_llm(evil_braces) is None
    assert (time.perf_counter() - t1) * 1000 < 200


def test_pod_signature_enforces_max_length():
    """Excessively large signature payloads must be rejected by schema bounds."""
    with pytest.raises(ValidationError):
        PodSubmissionRequest(
            recipient_name="Test Recipient",
            recipient_signature_svg="<svg>" + ("A" * 100005) + "</svg>",
        )


# ---------------------------------------------------------------------------
# 3. WebSocket Security Tests (Origin, Auth, Channel AuthZ)
# ---------------------------------------------------------------------------


def test_websocket_channel_authorization_matrix():
    """Carrier/Customer cannot access audit:live or global all-tenant channels."""
    assert ConnectionManager.is_channel_authorized(["Carrier"], CHANNEL_AUDIT_LIVE) is False
    assert ConnectionManager.is_channel_authorized(["Carrier"], CHANNEL_ALERTS_ALL) is False
    assert ConnectionManager.is_channel_authorized(["Customer"], CHANNEL_TELEMETRY_ALL) is False
    assert ConnectionManager.is_channel_authorized(["Control Tower Analyst"], CHANNEL_ALERTS_ALL) is True
    assert ConnectionManager.is_channel_authorized(["System Administrator"], CHANNEL_AUDIT_LIVE) is True


@pytest.mark.asyncio
async def test_websocket_rejects_untrusted_origin_and_missing_token():
    """WebSocket must reject missing tokens and untrusted Origin headers."""
    import uuid
    from app.core.security import hash_password
    from app.database.connection import get_db_session
    from app.modules.authentication.models import User
    from app.modules.authentication.repository import AuthenticationRepository
    from app.modules.roles.repository import RoleRepository

    async for session in get_db_session():
        auth_repo = AuthenticationRepository(session)
        role_repo = RoleRepository(session)
        user = User(
            email=f"ws_sec_{uuid.uuid4().hex[:6]}@controltower.corp",
            hashed_password=hash_password("WsPass123!"),
            full_name="WebSocket Security User",
            is_active=True,
            is_verified=True,
        )
        await auth_repo.create_user(user)
        admin_role = await role_repo.get_role_by_name("System Administrator")
        if admin_role:
            await role_repo.assign_role_to_user(user.id, admin_role.id)
        await session.commit()
        token = create_access_token(
            user_id=user.id,
            email=user.email,
            roles=["System Administrator"],
        )
        break

    client = TestClient(app)

    # Untrusted Origin
    with pytest.raises(Exception):
        with client.websocket_connect(
            f"/api/v1/ws/stream?token={token}",
            headers={"Origin": "https://evil-cswsh.example"},
        ):
            pass

    # Missing token
    with pytest.raises(Exception):
        with client.websocket_connect("/api/v1/ws/stream"):
            pass

    # Valid Origin + Valid Token
    with client.websocket_connect(
        f"/api/v1/ws/stream?token={token}",
        headers={"Origin": "http://localhost:3000"},
    ) as ws:
        hello = ws.receive_json()
        assert hello["event_type"] == "CONNECTED"
        ws.send_json({"action": "ping", "timestamp": "2026-11-26T00:00:00Z"})
        pong = ws.receive_json()
        assert pong["event_type"] == "PONG"


# ---------------------------------------------------------------------------
# 4. Server-Side Email Template Escaping & URL Validation
# ---------------------------------------------------------------------------


def test_email_template_escapes_html_and_blocks_javascript_cta_url():
    """render_corporate_html_email must escape HTML payloads and block javascript: CTA URLs."""
    rendered = render_corporate_html_email(
        title='<script>alert("xss")</script>',
        body_text='Body <img src=x onerror="alert(1)">',
        action_event="CRITICAL_ALERT",
        context={
            "shipmentId": '<b>SHP-1</b>',
            "actionUrl": 'javascript:alert(document.cookie)',
        },
    )
    assert "<script>" not in rendered
    assert "&lt;script&gt;" in rendered
    assert "&lt;b&gt;SHP-1&lt;/b&gt;" in rendered
    assert "javascript:alert" not in rendered
    assert 'href="http://localhost:3000"' in rendered
