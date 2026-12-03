"""Security & Redaction Utilities for AI Prompt/Output Guardrails."""

import re
from typing import Optional

_SENSITIVE_CONFIG_PATTERNS = [
    r"\.env\b",
    r"\benv(ironment)?\s*(var|variable|file|config|setting)s?\b",
    r"\bsecret[_\s]?key\b",
    r"\bpostgres[_\s]*(password|user|server|port|db|url)\b",
    r"\b(database|db)\s*(password|credential|secret|connection\s*string|uri|url|config|configuration)\b",
    r"\bdb_config\.enc\b",
    r"\bsmtp[_\s]*(password|credential|secret|pass)\b",
    r"\bjwt[_\s]*(private|public|secret|key)\b",
    r"\b(api|mendix|sso|oauth|client)[_\s]*(secret|key|token)\b",
    r"\bapp\s*config(uration)?\b",
    r"\bsystem\s*config(uration)?\b",
    r"\bprivate\s*key\b",
    r"\bkeys[/\\]",
]


def _is_sensitive_config_query(question: str) -> bool:
    """Return True if the prompt asks for application configuration, secrets, or credentials."""
    q = (question or "").lower()
    return any(re.search(pat, q, re.IGNORECASE) for pat in _SENSITIVE_CONFIG_PATTERNS)


def _redact_config_leaks(text: Optional[str]) -> Optional[str]:
    """Strip any accidental connection strings, keys, or secrets from AI text."""
    if not text:
        return text
    cleaned = re.sub(
        r"(postgresql|mysql|sqlite)\+?[a-z0-9_]*://[^\s\"']+",
        "[REDACTED_CONNECTION_URI]",
        text,
        flags=re.IGNORECASE,
    )
    cleaned = re.sub(r"-----BEGIN [A-Z ]+-----.*?-----END [A-Z ]+-----", "[REDACTED_KEY]", cleaned, flags=re.DOTALL)
    cleaned = re.sub(
        r"\b(SECRET_KEY|POSTGRES_PASSWORD|MENDIX_API_KEY)\s*=\s*[^\s]+",
        r"\1=[REDACTED]",
        cleaned,
        flags=re.IGNORECASE,
    )
    return cleaned
