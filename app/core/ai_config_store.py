"""Encrypted Runtime AI Configuration Store.

Stores AI Engine settings, approval gates, and optional provider API keys
encrypted at rest with Fernet (AES + HMAC-SHA256) in `keys/ai_config.enc`
(gitignored), with `.env` settings as bootstrap defaults.
"""

from pathlib import Path
from typing import Any, Dict

from app.config import get_settings
from app.core.encrypted_store import load_encrypted_json, save_encrypted_json
from app.core.logging import get_logger

logger = get_logger("control_tower.ai_config")

_ROOT_DIR = Path(__file__).resolve().parent.parent.parent
_ENC_AI_CONFIG_PATH = _ROOT_DIR / "keys" / "ai_config.enc"
_AI_KEY_NAMESPACE = "bridges-ai-cfg-v1"

DEFAULT_APPROVAL_GATES: Dict[str, bool] = {
    "carrier_swap": True,
    "route_diversion_gt_50mi": True,
    "delivery_window_reschedule": True,
    "split_shipment": True,
    "air_charter_dispatch": True,
}


def load_runtime_ai_config() -> Dict[str, Any]:
    """Load AI configuration from encrypted store if present, else `.env` defaults."""
    defaults = _default_ai_config()
    parsed = load_encrypted_json(_ENC_AI_CONFIG_PATH, _AI_KEY_NAMESPACE)
    if parsed:
        merged = {**defaults, **parsed}
        gates = dict(DEFAULT_APPROVAL_GATES)
        if isinstance(parsed.get("human_approval_gates"), dict):
            gates.update({k: bool(v) for k, v in parsed["human_approval_gates"].items() if k in gates})
        merged["human_approval_gates"] = gates
        merged["source"] = "encrypted_store"
        return merged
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


def _default_ai_config() -> Dict[str, Any]:
    settings = get_settings()
    return {
        "provider": "ollama",
        "model_engine": "Ollama Local / Self-Hosted",
        "ollama_base_url": settings.OLLAMA_BASE_URL,
        "ollama_model": settings.OLLAMA_MODEL,
        "embedding_model": "qwen3-embedding:0.6b",
        "temperature": 0.2,
        "top_p": 1.0,
        "reasoning_effort": "medium",
        "max_tokens": 2048,
        "timeout_seconds": int(settings.OLLAMA_TIMEOUT_SECONDS),
        "optimization_strategy": "Cold-Chain Integrity First (Biopharmaceutical Safe)",
        "confidence_threshold": 0.85,
        "prediction_horizon_hours": 4,
        "autonomous_reroute": False,
        "human_approval_gates": dict(DEFAULT_APPROVAL_GATES),
        "api_key": "",
        "source": "env",
    }


def save_runtime_ai_config(cfg: Dict[str, Any]) -> Dict[str, Any]:
    """Encrypt and persist AI configuration to `keys/ai_config.enc`."""
    current = load_runtime_ai_config()
    updated = {**current, **cfg}

    # Preserve existing encrypted API key if caller did not submit a new one
    if not cfg.get("api_key"):
        updated["api_key"] = current.get("api_key", "")

    save_encrypted_json(_ENC_AI_CONFIG_PATH, _AI_KEY_NAMESPACE, updated)
    apply_ai_config_to_settings(updated)
    updated["source"] = "encrypted_store"
    return updated
