"""Provider-Independent Geocoding & Routing Adapter with Caching and Explicit Approximations."""

import math
from typing import Any, Dict, List, Optional, Tuple


# Reference coordinates and state codes for major logistics hubs (used when GPS coordinates are absent)
CITY_COORDS_AND_STATE: Dict[str, Tuple[float, float, str, str]] = {
    "visakhapatnam": (17.6868, 83.2185, "IN", "AP"),
    "vizag": (17.6868, 83.2185, "IN", "AP"),
    "vijayawada": (16.5062, 80.6480, "IN", "AP"),
    "hyderabad": (17.3850, 78.4867, "IN", "TS"),
    "mumbai": (19.0760, 72.8777, "IN", "MH"),
    "pune": (18.5204, 73.8567, "IN", "MH"),
    "nagpur": (21.1458, 79.0882, "IN", "MH"),
    "bengaluru": (12.9716, 77.5946, "IN", "KA"),
    "bangalore": (12.9716, 77.5946, "IN", "KA"),
    "chennai": (13.0827, 80.2707, "IN", "TN"),
    "coimbatore": (11.0168, 76.9558, "IN", "TN"),
    "delhi": (28.7041, 77.1025, "IN", "DL"),
    "new delhi": (28.6139, 77.2090, "IN", "DL"),
    "gurugram": (28.4595, 77.0266, "IN", "HR"),
    "noida": (28.5355, 77.3910, "IN", "UP"),
    "kolkata": (22.5726, 88.3639, "IN", "WB"),
    "ahmedabad": (23.0225, 72.5714, "IN", "GJ"),
    "surat": (21.1702, 72.8311, "IN", "GJ"),
    "bhubaneswar": (20.2961, 85.8245, "IN", "OD"),
    "jajpur": (20.8378, 86.3377, "IN", "OD"),
    "jaipur": (26.9124, 75.7873, "IN", "RJ"),
    "lucknow": (26.8467, 80.9462, "IN", "UP"),
    "kochi": (9.9312, 76.2673, "IN", "KL"),
}

# Approximate road-circuitry multiplier over straight-line Haversine distance
ROAD_CIRCUITRY_FACTOR = 1.25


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
    def resolve_city_coords(cls, city_name: Optional[str]) -> Optional[Tuple[float, float, str, str]]:
        """Resolve (lat, lon, country_code, state_code) from a city name if known."""
        if not city_name:
            return None
        clean = city_name.strip().lower()
        for key, val in CITY_COORDS_AND_STATE.items():
            if key in clean:
                return val
        return None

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

    @classmethod
    def estimate_road_route_distance(
        cls,
        lat1: Optional[float],
        lon1: Optional[float],
        lat2: Optional[float],
        lon2: Optional[float],
        origin_city: Optional[str] = None,
        destination_city: Optional[str] = None,
    ) -> Dict[str, Any]:
        """Return road distance estimate using GPS coordinates or city hub fallback."""
        states: List[str] = []
        method = "GPS_ROAD_CIRCUITRY"
        if None in (lat1, lon1):
            resolved_orig = cls.resolve_city_coords(origin_city)
            if resolved_orig:
                lat1, lon1, _, st1 = resolved_orig
                states.append(st1)
                method = "HUB_CITY_ROAD_CIRCUITRY"
        if None in (lat2, lon2):
            resolved_dest = cls.resolve_city_coords(destination_city)
            if resolved_dest:
                lat2, lon2, _, st2 = resolved_dest
                if st2 not in states:
                    states.append(st2)
                method = "HUB_CITY_ROAD_CIRCUITRY"

        if None in (lat1, lon1, lat2, lon2):
            return {
                "distance_km": None,
                "straight_line_km": None,
                "states_crossed": states,
                "is_approximation": True,
                "method": "UNAVAILABLE",
            }
        straight_km = cls.haversine_km(float(lat1), float(lon1), float(lat2), float(lon2))
        road_km = round(max(15.0, straight_km * ROAD_CIRCUITRY_FACTOR), 2)
        return {
            "distance_km": road_km,
            "straight_line_km": straight_km,
            "states_crossed": states,
            "is_approximation": True,
            "method": method,
        }
