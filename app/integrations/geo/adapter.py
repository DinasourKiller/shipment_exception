"""Provider-Independent Geocoding & Routing Adapter with Caching and Explicit Approximations."""

import math
from typing import Any, Dict, Optional, Tuple


class GeocodingAdapter:
    """Reverse geocoding & distance calculation adapter with deterministic Haversine fallback."""

    _cache: Dict[Tuple[float, float], Dict[str, Any]] = {}

    @staticmethod
    def haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
        """Compute great-circle distance in kilometers (explicit straight-line approximation)."""
        r = 6371.0
        p1, p2 = math.radians(lat1), math.radians(lat2)
        dp = math.radians(lat2 - lat1)
        dl = math.radians(lon2 - lon1)
        a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
        return round(2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a)), 2)

    @classmethod
    def reverse_geocode_coords(cls, lat: Optional[float], lon: Optional[float]) -> Dict[str, Any]:
        """Resolve coarse country/region from valid coordinates without fabricating external API calls."""
        if lat is None or lon is None or not (-90.0 <= float(lat) <= 90.0 and -180.0 <= float(lon) <= 180.0):
            return {
                "valid": False,
                "country_code": None,
                "region": None,
                "city": None,
                "source": "INVALID_COORDINATES",
            }
        key = (round(float(lat), 2), round(float(lon), 2))
        if key in cls._cache:
            return cls._cache[key]

        lat_f, lon_f = float(lat), float(lon)
        cc = None
        if 6.0 <= lat_f <= 36.0 and 68.0 <= lon_f <= 97.5:
            cc = "IN"
        elif 24.0 <= lat_f <= 49.5 and -125.0 <= lon_f <= -66.0:
            cc = "US"
        elif 47.2 <= lat_f <= 55.1 and 5.8 <= lon_f <= 15.1:
            cc = "DE"
        elif 45.8 <= lat_f <= 47.9 and 5.9 <= lon_f <= 10.5:
            cc = "CH"
        elif 49.9 <= lat_f <= 59.0 and -8.2 <= lon_f <= 1.8:
            cc = "GB"
        elif 22.0 <= lat_f <= 26.5 and 51.0 <= lon_f <= 56.5:
            cc = "AE"

        res = {
            "valid": True,
            "country_code": cc,
            "region": None,
            "city": None,
            "source": "COORDINATE_BOUNDING_BOX" if cc else "COORDINATE_UNRESOLVED",
        }
        cls._cache[key] = res
        return res

    @classmethod
    def estimate_route_distance(
        cls,
        lat1: Optional[float],
        lon1: Optional[float],
        lat2: Optional[float],
        lon2: Optional[float],
    ) -> Dict[str, Any]:
        """Return distance estimate, explicitly marking straight-line Haversine approximation."""
        if None in (lat1, lon1, lat2, lon2):
            return {"distance_km": None, "is_approximation": True, "method": "UNAVAILABLE"}
        straight_km = cls.haversine_km(float(lat1), float(lon1), float(lat2), float(lon2))
        return {
            "distance_km": straight_km,
            "is_approximation": True,
            "method": "STRAIGHT_LINE_HAVERSINE_APPROXIMATION",
        }
