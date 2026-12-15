"""Reusable Telemetry Feature Engineering Pipeline for Statistical & ML Models."""

from datetime import datetime, timezone
from typing import Any, Dict, List, Optional
import numpy as np


class TelemetryFeatureEngineer:
    """Extracts rolling-window features while handling missing, duplicate, stale & out-of-order pings."""

    FEATURE_SCHEMA_VERSION = "1.0"

    @staticmethod
    def extract_features(
        pings: List[Dict[str, Any]],
        *,
        temp_min_c: Optional[float] = None,
        temp_max_c: Optional[float] = None,
        stale_threshold_seconds: float = 1800.0,
        as_of: Optional[datetime] = None,
    ) -> Dict[str, Any]:
        now = as_of or datetime.now(timezone.utc)
        seen_keys = set()
        cleaned: List[Dict[str, Any]] = []

        for p in pings or []:
            ts_raw = p.get("timestamp") or p.get("recorded_at")
            if isinstance(ts_raw, str):
                try:
                    ts = datetime.fromisoformat(ts_raw.replace("Z", "+00:00"))
                except ValueError:
                    continue
            elif isinstance(ts_raw, datetime):
                ts = ts_raw if ts_raw.tzinfo else ts_raw.replace(tzinfo=timezone.utc)
            else:
                continue

            # Deduplicate identical timestamp + coordinate pings
            key = (ts.isoformat(), p.get("latitude"), p.get("longitude"), p.get("temperature_c"))
            if key in seen_keys:
                continue
            seen_keys.add(key)

            lat = p.get("latitude")
            lon = p.get("longitude")
            if lat is not None and not (-90.0 <= float(lat) <= 90.0):
                lat = None
            if lon is not None and not (-180.0 <= float(lon) <= 180.0):
                lon = None

            cleaned.append(
                {
                    "ts": ts,
                    "speed_kmh": float(p["speed_kmh"]) if p.get("speed_kmh") is not None and float(p["speed_kmh"]) >= 0 else None,
                    "temperature_c": float(p["temperature_c"]) if p.get("temperature_c") is not None else None,
                    "humidity_pct": float(p["humidity_pct"]) if p.get("humidity_pct") is not None else None,
                    "vibration_g": float(p["vibration_g"]) if p.get("vibration_g") is not None else None,
                    "lat": float(lat) if lat is not None else None,
                    "lon": float(lon) if lon is not None else None,
                }
            )

        # Sort chronologically to handle out-of-order telemetry
        cleaned.sort(key=lambda x: x["ts"])

        if not cleaned:
            return {
                "feature_schema_version": TelemetryFeatureEngineer.FEATURE_SCHEMA_VERSION,
                "observation_count": 0,
                "is_stale": True,
                "missing_features": ["speed_kmh", "temperature_c", "gps_coordinates"],
                "data_quality": "UNAVAILABLE",
            }

        latest_ts = cleaned[-1]["ts"]
        age_seconds = max(0.0, (now - latest_ts).total_seconds())
        is_stale = age_seconds > stale_threshold_seconds

        speeds = [c["speed_kmh"] for c in cleaned if c["speed_kmh"] is not None]
        temps = [c["temperature_c"] for c in cleaned if c["temperature_c"] is not None]

        missing: List[str] = []
        if not speeds:
            missing.append("speed_kmh")
        if not temps:
            missing.append("temperature_c")

        # Dwell & consecutive thermal excursion tracking
        dwell_seconds = 0.0
        excursion_count = 0
        consecutive_excursions = 0
        max_consecutive_excursions = 0
        excursion_duration_sec = 0.0

        for idx, c in enumerate(cleaned):
            dt_sec = (c["ts"] - cleaned[idx - 1]["ts"]).total_seconds() if idx > 0 else 0.0
            if c["speed_kmh"] is not None and c["speed_kmh"] < 2.0:
                dwell_seconds += max(0.0, dt_sec)

            t = c["temperature_c"]
            is_exc = False
            if t is not None and ((temp_max_c is not None and t > temp_max_c) or (temp_min_c is not None and t < temp_min_c)):
                is_exc = True
            if is_exc:
                excursion_count += 1
                consecutive_excursions += 1
                max_consecutive_excursions = max(max_consecutive_excursions, consecutive_excursions)
                excursion_duration_sec += max(0.0, dt_sec)
            else:
                consecutive_excursions = 0

        temp_roc = None
        if len(temps) >= 2:
            dt_total = (cleaned[-1]["ts"] - cleaned[0]["ts"]).total_seconds()
            if dt_total > 0:
                temp_roc = round((temps[-1] - temps[0]) / (dt_total / 3600.0), 4)

        return {
            "feature_schema_version": TelemetryFeatureEngineer.FEATURE_SCHEMA_VERSION,
            "observation_count": len(cleaned),
            "latest_timestamp": latest_ts.isoformat(),
            "telemetry_age_seconds": round(age_seconds, 1),
            "is_stale": is_stale,
            "current_speed_kmh": speeds[-1] if speeds else None,
            "avg_speed_kmh": round(float(np.mean(speeds)), 2) if speeds else None,
            "speed_std_kmh": round(float(np.std(speeds)), 2) if speeds else None,
            "dwell_minutes": round(dwell_seconds / 60.0, 2),
            "current_temp_c": temps[-1] if temps else None,
            "avg_temp_c": round(float(np.mean(temps)), 2) if temps else None,
            "min_temp_c": round(float(np.min(temps)), 2) if temps else None,
            "max_temp_c": round(float(np.max(temps)), 2) if temps else None,
            "temp_std_c": round(float(np.std(temps)), 2) if temps else None,
            "temp_rate_of_change_c_per_hr": temp_roc,
            "temp_excursion_count": excursion_count,
            "max_consecutive_temp_excursions": max_consecutive_excursions,
            "temp_excursion_duration_minutes": round(excursion_duration_sec / 60.0, 2),
            "missing_features": missing,
            "data_quality": "STALE" if is_stale else ("PARTIAL" if missing else "COMPLETE"),
        }
