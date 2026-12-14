"""SSRF Protection and Outbound URL Destination Validation."""

import ipaddress
import socket
from typing import Set
from urllib.parse import urlparse

from app.core.exceptions import ValidationException

METADATA_HOSTS: Set[str] = {
    "169.254.169.254",
    "metadata.google.internal",
    "metadata.goog",
    "100.100.100.200",
    "fd00:ec2::254",
}


def _is_blocked_ip(ip_obj: ipaddress._BaseAddress, allow_private_dev: bool = False) -> bool:
    """Return True if IP is a cloud metadata address or (unless opted-in) private/loopback/link-local."""
    if isinstance(ip_obj, ipaddress.IPv6Address) and ip_obj.ipv4_mapped is not None:
        ip_obj = ip_obj.ipv4_mapped
    if str(ip_obj) in METADATA_HOSTS or ip_obj.is_link_local or ip_obj.is_multicast or ip_obj.is_unspecified:
        return True
    if not allow_private_dev and (ip_obj.is_private or ip_obj.is_loopback or ip_obj.is_reserved):
        return True
    return False


def validate_outbound_url(url: str, allow_private_dev: bool = False) -> str:
    """Validate an outbound HTTP(S) URL against SSRF and cloud metadata targets."""
    if not url or not isinstance(url, str):
        raise ValidationException("Outbound URL is required.")

    parsed = urlparse(url.strip())
    if parsed.scheme.lower() not in ("http", "https"):
        raise ValidationException("Only http:// and https:// outbound URLs are permitted.")

    hostname = (parsed.hostname or "").strip().lower()
    if not hostname:
        raise ValidationException("Outbound URL must include a valid hostname.")

    if hostname in METADATA_HOSTS:
        raise ValidationException("Outbound requests to cloud metadata endpoints are forbidden.")

    # Direct IP literal check
    try:
        ip_obj = ipaddress.ip_address(hostname)
        if _is_blocked_ip(ip_obj, allow_private_dev=allow_private_dev):
            raise ValidationException("Outbound requests to restricted or internal IP ranges are forbidden.")
        return url.strip()
    except ValueError:
        pass

    # DNS resolution check (if resolvable)
    try:
        addr_infos = socket.getaddrinfo(hostname, parsed.port or (443 if parsed.scheme == "https" else 80))
        for info in addr_infos:
            resolved_ip = info[4][0]
            ip_obj = ipaddress.ip_address(resolved_ip)
            if _is_blocked_ip(ip_obj, allow_private_dev=allow_private_dev):
                raise ValidationException("Outbound URL resolves to a restricted internal or metadata IP.")
    except socket.gaierror:
        if not allow_private_dev:
            raise ValidationException("Outbound URL hostname could not be resolved safely.")

    return url.strip()
