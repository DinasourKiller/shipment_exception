"""Security regression tests for dependency scanning, mass assignment, and production hardening."""

from pathlib import Path
import pytest
from httpx import AsyncClient
from pydantic import ValidationError

from app.config import Settings
from app.modules.authentication.schemas import RegisterRequest
from app.modules.resources.schemas import FleetResourceCreate, FleetResourceUpdate
from app.modules.sla.schemas import SLARuleCreate, SLARuleUpdate
from app.modules.users.schemas import UserCreateRequest, UserUpdateRequest


# ---------------------------------------------------------------------------
# 1. Dependency Manifests & CI Automated Scanning
# ---------------------------------------------------------------------------


def test_ci_dependency_audit_and_pinned_bounds_configured():
    """Verify CI workflow runs pip-audit and npm audit, and requirements.txt has upper bounds."""
    workflow = Path(".github/workflows/security-scan.yml").read_text(encoding="utf-8")
    assert "pip-audit" in workflow
    assert "npm --prefix frontend audit --omit=dev" in workflow

    reqs = Path("requirements.txt").read_text(encoding="utf-8").strip().splitlines()
    assert len(reqs) > 0
    for line in reqs:
        if line and not line.startswith("#"):
            assert "<" in line, f"Dependency '{line}' should declare an upper-bound version constraint."


# ---------------------------------------------------------------------------
# 2. Mass Assignment & Strict Schema Protection
# ---------------------------------------------------------------------------


def test_strict_schemas_reject_unpermitted_extra_fields():
    """Create/update schemas must reject unpermitted extra fields (extra='forbid')."""
    with pytest.raises(ValidationError):
        RegisterRequest(
            email="test@controltower.corp",
            password="StrongPassword123!",
            full_name="Tester",
            is_verified=True,
        )

    with pytest.raises(ValidationError):
        UserUpdateRequest(full_name="Updated", is_verified=True)

    with pytest.raises(ValidationError):
        UserCreateRequest(
            email="u@controltower.corp",
            password="StrongPassword123!",
            full_name="User",
            failed_login_attempts=99,
        )

    with pytest.raises(ValidationError):
        FleetResourceCreate(resource_code="TRK-1", model="Volvo", id="00000000-0000-0000-0000-000000000001")

    with pytest.raises(ValidationError):
        FleetResourceUpdate(status="Active", resource_code="HACKED")

    with pytest.raises(ValidationError):
        SLARuleCreate(rule_code="SLA-1", name="Rule", id="00000000-0000-0000-0000-000000000001")

    with pytest.raises(ValidationError):
        SLARuleUpdate(name="Rule", rule_code="HACKED")


async def test_register_endpoint_rejects_extra_privileged_fields(async_client: AsyncClient):
    """POST /api/v1/auth/register must return 422 when extra fields like is_active or roles are injected."""
    resp = await async_client.post(
        "/api/v1/auth/register",
        json={
            "email": "mass_assign@controltower.corp",
            "password": "StrongPassword123!",
            "full_name": "Mass Assign Tester",
            "role_name": "Carrier",
            "is_verified": True,
            "roles": ["System Administrator"],
        },
    )
    assert resp.status_code == 422


# ---------------------------------------------------------------------------
# 3. Production Configuration & Error Sanitization
# ---------------------------------------------------------------------------


def test_production_settings_enforce_debug_false_and_secure_cookies():
    """Production settings must reject DEBUG=True and COOKIE_SECURE=False."""
    with pytest.raises(ValueError):
        Settings(
            ENVIRONMENT="production",
            DEBUG=True,
            COOKIE_SECURE=True,
            SECRET_KEY="A" * 40,
            POSTGRES_PASSWORD="StrongProdPassword!2026",
            MENDIX_API_KEY="real-prod-mendix-api-key-123456",
            ALLOWED_ORIGINS=["https://controltower.example.com"],
        )

    with pytest.raises(ValueError):
        Settings(
            ENVIRONMENT="production",
            DEBUG=False,
            COOKIE_SECURE=False,
            SECRET_KEY="A" * 40,
            POSTGRES_PASSWORD="StrongProdPassword!2026",
            MENDIX_API_KEY="real-prod-mendix-api-key-123456",
            ALLOWED_ORIGINS=["https://controltower.example.com"],
        )

    prod = Settings(
        ENVIRONMENT="production",
        DEBUG=False,
        COOKIE_SECURE=True,
        SECRET_KEY="A" * 40,
        POSTGRES_PASSWORD="StrongProdPassword!2026",
        MENDIX_API_KEY="real-prod-mendix-api-key-123456",
        ALLOWED_ORIGINS=["https://controltower.example.com"],
    )
    assert prod.is_production is True
