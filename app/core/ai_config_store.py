"""Encrypted Runtime AI Configuration Store.

Stores AI Engine settings, approval gates, and optional provider API keys
encrypted at rest with Fernet (AES + HMAC-SHA256) in `keys/ai_config.enc`
(gitignored), with `.env` settings as bootstrap defaults.
"""

import base64
import hashlib
import json
import os
from pathlib import Path
from typing import Any, Dict

from cryptography.fernet import Fernet, InvalidToken

from app.config import get_settings
from app.core.logging import get_logger

logger = get_logger("control_tower.ai_config")

_ROOT_DIR = Path(__file__).resolve().parent.parent.parent
_ENC_AI_CONFIG_PATH = _ROOT_DIR / "keys" / "ai_config.enc"

DEFAULT_APPROVAL_GATES: Dict[str, bool] = {
    "carrier_swap": True,
    "route_diversion_gt_50mi": True,
    "delivery_window_reschedule": True,
    "split_shipment": True,
    "air_charter_dispatch": True,
}


def _get_fernet() -> Fernet:
    """Derive a deterministic 32-byte Fernet key from application SECRET_KEY."""
    settings = get_settings()
    digest = hashlib.sha256(f"bridges-ai-cfg-v1:{settings.SECRET_KEY}".encode("utf-8")).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def _default_ai_config() -> Dict[str, Any]:
    settings = get_settings()
    return {
        "model_engine": "Local Gemma-2 Neural Diagnostic Engine (Ollama 8B FP16)",
        "ollama_base_url": settings.OLLAMA_BASE_URL,
        "ollama_model": settings.OLLAMA_MODEL,
        "timeout_seconds": int(settings.OLLAMA_TIMEOUT_SECONDS),
        "optimization_strategy": "Cold-Chain Integrity First (Biopharmaceutical Safe)",
        "confidence_threshold": 0.85,
        "prediction_horizon_hours": 4,
        "autonomous_reroute": False,
        "human_approval_gates": dict(DEFAULT_APPROVAL_GATES),
        "api_key": "",
        "source": "env",
    }


def load_runtime_ai_config() -> Dict[str, Any]:
    """Load AI configuration from encrypted store if present, else `.env` defaults."""
    defaults = _default_ai_config()
    if _ENC_AI_CONFIG_PATH.exists():
        try:
            token = _ENC_AI_CONFIG_PATH.read_bytes()
            decrypted = _get_fernet().decrypt(token).decode("utf-8")
            parsed = json.loads(decrypted)
            if isinstance(parsed, dict):
                merged = {**defaults, **parsed}
                gates = dict(DEFAULT_APPROVAL_GATES)
                if isinstance(parsed.get("human_approval_gates"), dict):
                    gates.update({k: bool(v) for k, v in parsed["human_approval_gates"].items() if k in gates})
                merged["human_approval_gates"] = gates
                merged["source"] = "encrypted_store"
                return merged
        except (InvalidToken, json.JSONDecodeError, OSError) as exc:
            logger.warning("Failed to decrypt ai_config.enc, falling back to env defaults: %s", exc)
    return defaults


def apply_ai_config_to_settings(cfg: Dict[str, Any]) -> None:
    """Hot-update in-memory settings so OllamaClient picks up changes immediately."""
    settings = get_settings()
    if cfg.get("ollama_base_url"):
        settings.OLLAMA_BASE_URL = str(cfg["ollama_base_url"])
    if cfg.get("ollama_model"):
        settings.OLLAMA_MODEL = str(cfg["ollama_model"])
    if cfg.get("timeout_seconds"):
        settings.OLLAMA_TIMEOUT_SECONDS = int(cfg["timeout_seconds"])


def save_runtime_ai_config(cfg: Dict[str, Any]) -> Dict[str, Any]:
    """Encrypt and persist AI configuration to `keys/ai_config.enc`."""
    current = load_runtime_ai_config()
    updated = {**current, **cfg}

    # Preserve existing encrypted API key if caller did not submit a new one
    if not cfg.get("api_key"):
        updated["api_key"] = current.get("api_key", "")

    _ENC_AI_CONFIG_PATH.parent.mkdir(parents=True, exist_ok=True)
    payload_bytes = json.dumps(updated).encode("utf-8")
    encrypted = _get_fernet().encrypt(payload_bytes)
    _ENC_AI_CONFIG_PATH.write_bytes(encrypted)
    try:
        os.chmod(_ENC_AI_CONFIG_PATH, 0o600)
    except OSError:
        pass

    apply_ai_config_to_settings(updated)
    updated["source"] = "encrypted_store"
    return updated
