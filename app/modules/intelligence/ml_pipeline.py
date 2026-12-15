"""Predictive ML Pipeline, Isolation Forest Anomaly Detection, ETA/Delay Fallbacks & Dataset Readiness."""

from datetime import datetime, timedelta, timezone
import hashlib
from pathlib import Path
from typing import Any, Dict, List, Optional

import joblib
import numpy as np
from sklearn.ensemble import IsolationForest


def compute_file_sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


class IsolationForestAnomalyDetector:
    """Optional Scikit-learn Isolation Forest anomaly detector with deterministic fallback."""

    def __init__(self, contamination: float = 0.05, random_state: int = 42) -> None:
        self.contamination = contamination
        self.random_state = random_state
        self.model: Optional[IsolationForest] = None
        self.model_version: str = "untrained"

    def train(self, feature_rows: List[List[float]], version: str = "iforest-v1") -> Dict[str, Any]:
        if len(feature_rows) < 10:
            raise ValueError("At least 10 historical feature vectors are required to fit Isolation Forest.")
        arr = np.asarray(feature_rows, dtype=float)
        self.model = IsolationForest(
            contamination=self.contamination,
            random_state=self.random_state,
            n_estimators=100,
        )
        self.model.fit(arr)
        self.model_version = version
        scores = self.model.decision_function(arr)
        preds = self.model.predict(arr)
        return {
            "model_version": version,
            "samples_trained": len(feature_rows),
            "anomaly_rate": round(float(np.mean(preds == -1)), 4),
            "mean_decision_score": round(float(np.mean(scores)), 4),
        }

    def save_artifact(self, path: Path) -> str:
        if self.model is None:
            raise ValueError("Cannot save an untrained Isolation Forest model.")
        path.parent.mkdir(parents=True, exist_ok=True)
        joblib.dump({"model": self.model, "version": self.model_version}, path)
        return compute_file_sha256(path)

    def load_artifact(self, path: Path, expected_sha256: str) -> None:
        """Load model artifact ONLY after verifying SHA-256 checksum to prevent tampering."""
        actual = compute_file_sha256(path)
        if actual != expected_sha256:
            raise SecurityError(f"Model artifact checksum mismatch: expected {expected_sha256}, got {actual}")
        payload = joblib.load(path)
        self.model = payload["model"]
        self.model_version = payload.get("version", "loaded")

    def score(self, vector: Optional[List[float]]) -> Dict[str, Any]:
        if self.model is None or not vector:
            return {
                "anomaly_detected": False,
                "anomaly_score": None,
                "model_version": self.model_version,
                "source": "DETERMINISTIC_RULE_FALLBACK",
                "is_active_model": False,
            }
        arr = np.asarray([vector], dtype=float)
        pred = int(self.model.predict(arr)[0])  # -1 anomaly, 1 normal
        raw_score = float(self.model.decision_function(arr)[0])
        return {
            "anomaly_detected": pred == -1,
            "anomaly_score": round(raw_score, 4),
            "model_version": self.model_version,
            "source": "ISOLATION_FOREST",
            "is_active_model": True,
        }


class SecurityError(Exception):
    """Raised when a model artifact fails integrity verification."""


class ETAPredictionService:
    """ETA predictor with deterministic heuristic baseline and optional validated ML model slot."""

    @staticmethod
    def predict_eta(
        *,
        remaining_distance_km: Optional[float],
        current_speed_kmh: Optional[float],
        historical_route_speed_kmh: Optional[float] = None,
        dwell_minutes: float = 0.0,
        as_of: Optional[datetime] = None,
    ) -> Dict[str, Any]:
        now = as_of or datetime.now(timezone.utc)
        missing: List[str] = []
        if remaining_distance_km is None or remaining_distance_km < 0:
            missing.append("remaining_distance_km")

        speed = None
        if current_speed_kmh is not None and current_speed_kmh > 5.0:
            speed = float(current_speed_kmh)
        elif historical_route_speed_kmh is not None and historical_route_speed_kmh > 5.0:
            speed = float(historical_route_speed_kmh)
        else:
            missing.append("active_speed_kmh")

        if remaining_distance_km is None or speed is None:
            return {
                "predicted_remaining_hours": None,
                "predicted_arrival_at": None,
                "model_version": "heuristic-eta-v1",
                "prediction_source": "UNAVAILABLE",
                "data_quality": "INSUFFICIENT_DATA",
                "missing_features": missing,
                "fallback_status": "AWAITING_TELEMETRY_OR_ROUTE",
            }

        travel_hrs = float(remaining_distance_km) / speed + (max(0.0, dwell_minutes) / 60.0)
        eta = now + timedelta(hours=travel_hrs)
        return {
            "predicted_remaining_hours": round(travel_hrs, 2),
            "predicted_arrival_at": eta.isoformat(),
            "model_version": "heuristic-eta-v1",
            "prediction_source": "HEURISTIC_BASELINE",
            "data_quality": "COMPLETE" if not missing else "PARTIAL",
            "missing_features": missing,
            "fallback_status": "ACTIVE_BASELINE",
        }


class DatasetReadinessAssessor:
    """Evaluates whether sufficient labelled historical data exists to activate ML models."""

    @staticmethod
    def assess(
        *,
        shipment_count: int,
        telemetry_count: int,
        labelled_exception_count: int,
        min_shipments_for_eta: int = 100,
        min_telemetry_for_iforest: int = 500,
        min_exceptions_for_classifier: int = 100,
    ) -> Dict[str, Any]:
        eta_ready = shipment_count >= min_shipments_for_eta
        iforest_ready = telemetry_count >= min_telemetry_for_iforest
        clf_ready = labelled_exception_count >= min_exceptions_for_classifier
        return {
            "shipment_count": shipment_count,
            "telemetry_count": telemetry_count,
            "labelled_exception_count": labelled_exception_count,
            "readiness": {
                "isolation_forest": {
                    "ready": iforest_ready,
                    "status": "READY_FOR_TRAINING" if iforest_ready else "INSUFFICIENT_DATA_KEEP_FALLBACK",
                    "required_telemetry": min_telemetry_for_iforest,
                },
                "eta_regressor": {
                    "ready": eta_ready,
                    "status": "READY_FOR_TRAINING" if eta_ready else "INSUFFICIENT_DATA_KEEP_BASELINE",
                    "required_shipments": min_shipments_for_eta,
                },
                "delay_classifier": {
                    "ready": clf_ready,
                    "status": "READY_FOR_TRAINING" if clf_ready else "INSUFFICIENT_DATA_KEEP_RULES",
                    "required_labelled_exceptions": min_exceptions_for_classifier,
                },
                "breakdown_classifier": {
                    "ready": False,
                    "status": "INACTIVE_AWAITING_MAINTENANCE_TELEMETRY",
                    "required_labelled_exceptions": min_exceptions_for_classifier,
                },
            },
        }
