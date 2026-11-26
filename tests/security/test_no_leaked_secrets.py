"""Regression Tests Preventing Secret & Credential Leakage.

Scans frontend source, frontend production build, and tracked config files
to ensure no API keys, private keys, or hardcoded passwords are exposed.
"""

import re
from pathlib import Path
import pytest

from app.config import Settings

REPO_ROOT = Path(__file__).resolve().parents[2]

SECRET_PATTERNS = [
    ("Google API Key", re.compile(r"AIza[0-9A-Za-z\-_]{35}")),
    ("OpenAI / Anthropic Key", re.compile(r"sk-[0-9A-Za-z]{20,}")),
    ("SendGrid API Key", re.compile(r"SG\.[0-9A-Za-z\-_]{10,}")),
    ("GitHub Token", re.compile(r"ghp_[0-9A-Za-z]{20,}")),
    ("AWS Access Key", re.compile(r"AKIA[0-9A-Z]{16}")),
    ("PEM Private Key", re.compile(r"-----BEGIN (?:RSA |EC )?PRIVATE KEY-----")),
    ("Exposed Gmail App Password", re.compile(r"huqyfmtlpotsigwr")),
]


def test_frontend_source_and_dist_have_no_leaked_secrets():
    """Frontend source and compiled production bundle must contain zero secret keys."""
    targets = list((REPO_ROOT / "frontend" / "src").rglob("*.js"))
    targets.extend((REPO_ROOT / "frontend" / "src").rglob("*.jsx"))
    dist_assets = REPO_ROOT / "frontend" / "dist" / "assets"
    if dist_assets.exists():
        targets.extend(dist_assets.glob("*.js"))

    assert len(targets) > 0
    for path in targets:
        content = path.read_text(encoding="utf-8", errors="ignore")
        for label, pattern in SECRET_PATTERNS:
            assert not pattern.search(content), f"{label} leaked in {path}"


def test_alembic_ini_has_no_real_password():
    """alembic.ini must not contain a hardcoded real database password like :root@."""
    alembic_ini = (REPO_ROOT / "alembic.ini").read_text(encoding="utf-8")
    assert ":root@" not in alembic_ini


def test_production_settings_reject_default_secrets():
    """Settings in production mode must fail fast if insecure default secrets are used."""
    with pytest.raises(ValueError):
        Settings(
            ENVIRONMENT="production",
            SECRET_KEY="dev-insecure-secret-key-change-in-production-must-be-min-32-chars",
            POSTGRES_PASSWORD="root",
            MENDIX_API_KEY="mendix-placeholder-key",
        )
