"""Safe Object Merging, Protected Property Guards, and Bounded Attribute Updates."""

from typing import Any, Dict, Iterable, Set

from app.core.exceptions import ValidationException

PROHIBITED_OBJECT_KEYS: Set[str] = {
    "__proto__",
    "constructor",
    "prototype",
    "__class__",
    "__dict__",
    "__globals__",
    "__builtins__",
    "__subclasses__",
    "__mro__",
}


def assert_safe_key(key: str) -> None:
    """Reject prototype-pollution and Python dunder attribute-injection keys."""
    if not isinstance(key, str) or key in PROHIBITED_OBJECT_KEYS or key.startswith("__"):
        raise ValidationException(f"Prohibited object property name: '{key}'.")


def safe_deep_merge(
    target: Dict[str, Any],
    source: Dict[str, Any],
    max_depth: int = 8,
    _depth: int = 0,
) -> Dict[str, Any]:
    """Recursively merge dictionaries while blocking prototype/dunder keys and bounding depth."""
    if _depth > max_depth:
        raise ValidationException("Object nesting depth exceeds permitted limit.")
    result = dict(target)
    for k, v in source.items():
        assert_safe_key(k)
        if isinstance(v, dict) and isinstance(result.get(k), dict):
            result[k] = safe_deep_merge(result[k], v, max_depth=max_depth, _depth=_depth + 1)
        elif isinstance(v, dict):
            result[k] = safe_deep_merge({}, v, max_depth=max_depth, _depth=_depth + 1)
        else:
            result[k] = v
    return result


def safe_setattr_update(
    obj: Any,
    updates: Dict[str, Any],
    allowed_fields: Iterable[str],
) -> None:
    """Safely update ORM attributes from a strict field allowlist."""
    allowset = set(allowed_fields)
    for k, v in updates.items():
        assert_safe_key(k)
        if k not in allowset:
            raise ValidationException(f"Field '{k}' is not permitted for update.")
        setattr(obj, k, v)
