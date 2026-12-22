"""Centralized Regional Context Resolver & ISO Country/Currency/Timezone Metadata."""

from dataclasses import dataclass, field
from typing import Any, Dict, Optional

# Maintained ISO 3166-1 alpha-2 -> ISO 4217 currency, default IANA timezone, locale, and unit system
COUNTRY_METADATA: Dict[str, Dict[str, str]] = {
    "IN": {"currency": "INR", "timezone": "Asia/Kolkata", "locale": "en-IN", "units": "METRIC", "name": "India"},
    "US": {"currency": "USD", "timezone": "America/New_York", "locale": "en-US", "units": "IMPERIAL", "name": "United States"},
    "GB": {"currency": "GBP", "timezone": "Europe/London", "locale": "en-GB", "units": "METRIC", "name": "United Kingdom"},
    "DE": {"currency": "EUR", "timezone": "Europe/Berlin", "locale": "de-DE", "units": "METRIC", "name": "Germany"},
    "FR": {"currency": "EUR", "timezone": "Europe/Paris", "locale": "fr-FR", "units": "METRIC", "name": "France"},
    "NL": {"currency": "EUR", "timezone": "Europe/Amsterdam", "locale": "nl-NL", "units": "METRIC", "name": "Netherlands"},
    "IT": {"currency": "EUR", "timezone": "Europe/Rome", "locale": "it-IT", "units": "METRIC", "name": "Italy"},
    "ES": {"currency": "EUR", "timezone": "Europe/Madrid", "locale": "es-ES", "units": "METRIC", "name": "Spain"},
    "CH": {"currency": "CHF", "timezone": "Europe/Zurich", "locale": "de-CH", "units": "METRIC", "name": "Switzerland"},
    "AE": {"currency": "AED", "timezone": "Asia/Dubai", "locale": "en-AE", "units": "METRIC", "name": "United Arab Emirates"},
    "SA": {"currency": "SAR", "timezone": "Asia/Riyadh", "locale": "ar-SA", "units": "METRIC", "name": "Saudi Arabia"},
    "JP": {"currency": "JPY", "timezone": "Asia/Tokyo", "locale": "ja-JP", "units": "METRIC", "name": "Japan"},
    "SG": {"currency": "SGD", "timezone": "Asia/Singapore", "locale": "en-SG", "units": "METRIC", "name": "Singapore"},
    "AU": {"currency": "AUD", "timezone": "Australia/Sydney", "locale": "en-AU", "units": "METRIC", "name": "Australia"},
    "CA": {"currency": "CAD", "timezone": "America/Toronto", "locale": "en-CA", "units": "METRIC", "name": "Canada"},
    "CN": {"currency": "CNY", "timezone": "Asia/Shanghai", "locale": "zh-CN", "units": "METRIC", "name": "China"},
    "BR": {"currency": "BRL", "timezone": "America/Sao_Paulo", "locale": "pt-BR", "units": "METRIC", "name": "Brazil"},
    "MX": {"currency": "MXN", "timezone": "America/Mexico_City", "locale": "es-MX", "units": "METRIC", "name": "Mexico"},
}

CITY_COUNTRY_HINTS: Dict[str, str] = {
    "mumbai": "IN", "delhi": "IN", "new delhi": "IN", "bengaluru": "IN", "bangalore": "IN",
    "chennai": "IN", "hyderabad": "IN", "visakhapatnam": "IN", "vizag": "IN", "jajpur": "IN",
    "bhubaneswar": "IN", "kolkata": "IN", "pune": "IN", "ahmedabad": "IN",
    "chicago": "US", "dallas": "US", "austin": "US", "boston": "US", "seattle": "US",
    "new york": "US", "los angeles": "US", "houston": "US", "miami": "US", "atlanta": "US",
    "london": "GB", "manchester": "GB", "berlin": "DE", "munich": "DE", "frankfurt": "DE",
    "hamburg": "DE", "paris": "FR", "zurich": "CH", "geneva": "CH", "dubai": "AE",
    "riyadh": "SA", "tokyo": "JP", "singapore": "SG", "sydney": "AU", "toronto": "CA",
}


@dataclass
class ResolvedRegionalContext:
    user_country: str = "US"
    user_locale: str = "en-US"
    user_timezone: str = "UTC"
    display_currency: str = "USD"
    organization_currency: str = "USD"
    shipment_origin_country: Optional[str] = None
    shipment_destination_country: Optional[str] = None
    current_shipment_country: Optional[str] = None
    exception_country: Optional[str] = None
    exception_region: Optional[str] = None
    exception_city: Optional[str] = None
    operational_currency: str = "USD"
    contractual_currency: Optional[str] = None
    operational_timezone: str = "UTC"
    unit_system: str = "METRIC"
    context_source: str = "FALLBACK_DEFAULT"
    confidence: float = 0.6

    def to_dict(self) -> Dict[str, Any]:
        return {
            "user_country": self.user_country,
            "user_locale": self.user_locale,
            "user_timezone": self.user_timezone,
            "display_currency": self.display_currency,
            "organization_currency": self.organization_currency,
            "shipment_origin_country": self.shipment_origin_country,
            "shipment_destination_country": self.shipment_destination_country,
            "current_shipment_country": self.current_shipment_country,
            "exception_country": self.exception_country,
            "exception_region": self.exception_region,
            "exception_city": self.exception_city,
            "operational_currency": self.operational_currency,
            "contractual_currency": self.contractual_currency,
            "operational_timezone": self.operational_timezone,
            "unit_system": self.unit_system,
            "context_source": self.context_source,
            "confidence": self.confidence,
        }


class RegionalContextResolver:
    """Resolves independent geographical, timezone, unit, and currency contexts."""

    @staticmethod
    def infer_country_from_city_or_code(city: Optional[str], country_code: Optional[str] = None) -> Optional[str]:
        if city:
            c_clean = city.strip().lower()
            for hint, cc in CITY_COUNTRY_HINTS.items():
                if hint in c_clean:
                    return cc
        if country_code:
            raw_cc = country_code.strip().upper()
            if raw_cc == "USA":
                raw_cc = "US"
            elif raw_cc == "IND":
                raw_cc = "IN"
            if len(raw_cc) == 2 and raw_cc in COUNTRY_METADATA:
                return raw_cc
        return None

    @staticmethod
    def get_country_defaults(country_code: Optional[str]) -> Dict[str, str]:
        cc = (country_code or "US").strip().upper()
        return COUNTRY_METADATA.get(cc, COUNTRY_METADATA["US"])

    @classmethod
    def resolve(
        cls,
        *,
        user_prefs: Optional[Dict[str, Any]] = None,
        org_country: Optional[str] = None,
        org_currency: Optional[str] = None,
        origin_city: Optional[str] = None,
        origin_country: Optional[str] = None,
        destination_city: Optional[str] = None,
        destination_country: Optional[str] = None,
        current_city: Optional[str] = None,
        current_country: Optional[str] = None,
        exception_city: Optional[str] = None,
        exception_region: Optional[str] = None,
        exception_country: Optional[str] = None,
        contractual_currency: Optional[str] = None,
        location_source: Optional[str] = None,
    ) -> ResolvedRegionalContext:
        prefs = user_prefs or {}
        u_country = (prefs.get("preferred_country") or org_country or "US").strip().upper()
        u_meta = cls.get_country_defaults(u_country)

        display_curr = (prefs.get("preferred_currency") or u_meta["currency"]).strip().upper()
        u_tz = (prefs.get("preferred_timezone") or u_meta["timezone"]).strip()
        u_loc = (prefs.get("preferred_locale") or u_meta["locale"]).strip()
        unit_sys = (prefs.get("unit_system") or u_meta["units"]).strip().upper()

        org_meta = cls.get_country_defaults(org_country or u_country)
        org_curr = (org_currency or org_meta["currency"]).strip().upper()

        orig_cc = cls.infer_country_from_city_or_code(origin_city, origin_country)
        dest_cc = cls.infer_country_from_city_or_code(destination_city, destination_country)
        curr_cc = cls.infer_country_from_city_or_code(current_city, current_country)
        exc_cc = cls.infer_country_from_city_or_code(exception_city, exception_country) or curr_cc or dest_cc or orig_cc or u_country

        exc_meta = cls.get_country_defaults(exc_cc)
        op_curr = exc_meta["currency"]
        op_tz = exc_meta["timezone"]

        source = location_source or (
            "SHIPMENT_GPS" if curr_cc or exception_country
            else "SHIPMENT_CORRIDOR" if (orig_cc or dest_cc)
            else "USER_PREFERENCES" if prefs.get("preferred_country")
            else "FALLBACK_DEFAULT"
        )
        conf = 0.95 if source == "SHIPMENT_GPS" else 0.85 if source == "SHIPMENT_CORRIDOR" else 0.7

        return ResolvedRegionalContext(
            user_country=u_country,
            user_locale=u_loc,
            user_timezone=u_tz,
            display_currency=display_curr,
            organization_currency=org_curr,
            shipment_origin_country=orig_cc,
            shipment_destination_country=dest_cc,
            current_shipment_country=curr_cc,
            exception_country=exc_cc,
            exception_region=exception_region,
            exception_city=exception_city or current_city or destination_city or origin_city,
            operational_currency=op_curr,
            contractual_currency=contractual_currency.strip().upper() if contractual_currency else None,
            operational_timezone=op_tz,
            unit_system=unit_sys,
            context_source=source,
            confidence=conf,
        )
