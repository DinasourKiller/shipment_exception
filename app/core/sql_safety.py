"""SQL and ORM Query Safety Utilities."""


def escape_like(value: str, escape_char: str = "\\") -> str:
    """Escape SQL LIKE/ILIKE wildcard characters (%, _, \\) in user-controlled search terms."""
    if not value:
        return ""
    return (
        value.replace(escape_char, escape_char + escape_char)
        .replace("%", f"{escape_char}%")
        .replace("_", f"{escape_char}_")
    )


def build_ilike_pattern(value: str, escape_char: str = "\\") -> str:
    """Return a safe substring ILIKE pattern '%escaped%' for parameterized ORM queries."""
    return f"%{escape_like(value, escape_char=escape_char)}%"
