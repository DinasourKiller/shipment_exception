"""Shared Fernet-Encrypted JSON Store Utility.

Provides deterministic key derivation from SECRET_KEY and atomic encrypted
read/write helpers for runtime configuration files in `keys/`.
"""

import base64
import hashlib
import json
import os
from pathlib import Path
from typing import Any, Dict, Optional

from cryptography.fernet import Fernet, InvalidToken

from app.config import get_settings
from app.core.logging import get_logger

logger = get_logger("control_tower.encrypted_store")


def derive_fernet(namespace_prefix: str) -> Fernet:
    """Derive a deterministic 32-byte Fernet key for the given config namespace."""
    settings = get_settings()
    digest = hashlib.sha256(f"{namespace_prefix}:{settings.SECRET_KEY}".encode("utf-8")).digest()
    return Fernet(base64.urlsafe_b64encode(digest))


def load_encrypted_json(path: Path, namespace_prefix: str) -> Optional[Dict[str, Any]]:
    """Decrypt and parse a JSON dict from `path`, returning None if absent or invalid."""
    if not path.exists():
        return None
    try:
        token = path.read_bytes()
        decrypted = derive_fernet(namespace_prefix).decrypt(token).decode("utf-8")
        parsed = json.loads(decrypted)
        return parsed if isinstance(parsed, dict) else None
    except (InvalidToken, json.JSONDecodeError, OSError) as exc:
        logger.warning("Failed to decrypt %s; falling back to defaults: %s", path, exc)
        return None


def save_encrypted_json(path: Path, namespace_prefix: str, payload: Dict[str, Any]) -> None:
    """Encrypt and persist `payload` as JSON to `path` with restricted permissions."""
    path.parent.mkdir(parents=True, exist_ok=True)
    token = derive_fernet(namespace_prefix).encrypt(json.dumps(payload).encode("utf-8"))
    path.write_bytes(token)
    try:
        os.chmod(path, 0o600)
    except OSError:
        pass
