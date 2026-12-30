import os
from datetime import datetime, timezone
from pathlib import Path
from typing import List, Optional, Tuple

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestRegressor
from sklearn.metrics import mean_absolute_error, r2_score
from sklearn.model_selection import train_test_split

from .schemas import RetrainSample, RouteFeatures

FEATURE_COLUMNS = [
    "distance_km",
    "avg_speed_kmh",
    "maneuver_density",
    "traffic_congestion_ratio",
    "incident_count",
    "major_incident_count",
    "has_road_closure",
    "weather_severity",
    "visibility_penalty",
    "precipitation_mm",
    "historical_accident_risk",
    "hour_sin",
    "hour_cos",
    "is_rush_hour",
    "is_weekend",
]

DEFAULT_MODEL_PATH = Path(os.getenv("MODEL_PATH", "models/rf_travel_time.joblib"))


def _compute_feature_dict(
    distance_km: float,
    base_duration_min: float,
    maneuver_count: int,
    avg_speed_kmh: Optional[float],
    traffic_congestion_ratio: float,
    incident_count: int,
    major_incident_count: int,
    has_road_closure: bool,
    weather_severity: float,
    visibility_km: float,
    precipitation_mm: float,
    historical_accident_risk: float,
    hour_of_day: int,
    day_of_week: int,
) -> dict:
    speed = avg_speed_kmh if avg_speed_kmh and avg_speed_kmh > 0 else (
        distance_km / max(base_duration_min / 60.0, 1e-3)
    )
    speed = float(np.clip(speed, 5.0, 140.0))
    maneuver_density = float(np.clip(maneuver_count / max(distance_km, 0.5), 0.0, 20.0))
    visibility_penalty = float(np.clip((10.0 - min(visibility_km, 10.0)) / 10.0, 0.0, 1.0))
    angle = 2.0 * np.pi * hour_of_day / 24.0
    is_weekend = 1.0 if day_of_week >= 5 else 0.0
    is_rush_hour = 1.0 if (
        is_weekend == 0.0 and ((7 <= hour_of_day <= 10) or (17 <= hour_of_day <= 20))
    ) else 0.0

    return {
        "distance_km": float(distance_km),
        "avg_speed_kmh": speed,
        "maneuver_density": maneuver_density,
        "traffic_congestion_ratio": float(np.clip(traffic_congestion_ratio, 0.0, 1.0)),
        "incident_count": float(max(incident_count, 0)),
        "major_incident_count": float(max(major_incident_count, 0)),
        "has_road_closure": 1.0 if has_road_closure else 0.0,
        "weather_severity": float(np.clip(weather_severity, 0.0, 1.0)),
        "visibility_penalty": visibility_penalty,
        "precipitation_mm": float(np.clip(precipitation_mm, 0.0, 100.0)),
        "historical_accident_risk": float(np.clip(historical_accident_risk, 0.0, 1.0)),
        "hour_sin": float(np.sin(angle)),
        "hour_cos": float(np.cos(angle)),
        "is_rush_hour": is_rush_hour,
        "is_weekend": is_weekend,
    }


def _generate_training_corpus(n_samples: int = 3200, seed: int = 42) -> Tuple[pd.DataFrame, np.ndarray]:
    """
    Generate a diverse, physics-grounded training corpus spanning short urban hops
    to intercity highways so the Random Forest learns generalizable delay multipliers
    (actual_travel_time / osrm_baseline_duration) across traffic, weather, incident,
    closure, road-complexity, and time-of-day regimes.
    """
    rng = np.random.default_rng(seed)

    distances = rng.lognormal(mean=2.7, sigma=0.95, size=n_samples)
    distances = np.clip(distances, 1.2, 450.0)
    avg_speeds = rng.uniform(18.0, 95.0, size=n_samples)
    base_durations = (distances / avg_speeds) * 60.0

    # Urban routes have higher maneuver density than expressways
    maneuver_density = np.clip(
        rng.gamma(shape=2.0, scale=1.2, size=n_samples) * (55.0 / (avg_speeds + 20.0)),
        0.1,
        14.0,
    )
    maneuver_counts = np.round(maneuver_density * distances).astype(int)

    hours = rng.integers(0, 24, size=n_samples)
    days = rng.integers(0, 7, size=n_samples)
    is_weekend = (days >= 5).astype(float)
    is_rush = ((is_weekend == 0) & (((hours >= 7) & (hours <= 10)) | ((hours >= 17) & (hours <= 20)))).astype(float)

    # Traffic congestion correlates with rush hour and urban density
    base_cong = rng.beta(1.8, 4.0, size=n_samples) + 0.24 * is_rush - 0.08 * is_weekend
    traffic = np.clip(base_cong + rng.normal(0.0, 0.08, size=n_samples), 0.0, 1.0)

    # Weather conditions
    weather_sev = np.where(
        rng.random(n_samples) < 0.62,
        rng.uniform(0.0, 0.12, size=n_samples),
        rng.beta(2.2, 2.2, size=n_samples),
    )
    precip = np.where(
        weather_sev > 0.2,
        rng.exponential(scale=8.0 * weather_sev, size=n_samples),
        rng.uniform(0.0, 0.3, size=n_samples),
    )
    precip = np.clip(precip, 0.0, 60.0)
    visibility = np.clip(10.0 - 7.5 * weather_sev + rng.normal(0.0, 1.0, size=n_samples), 0.3, 15.0)

    # Incidents, closures & historical accident risk
    hist_risk = np.clip(rng.beta(2.0, 4.5, size=n_samples) + 0.08 * (maneuver_density > 2.5), 0.02, 0.98)
    incident_lam = 0.25 + 1.8 * traffic + 0.9 * weather_sev + 1.2 * hist_risk
    incidents = np.clip(rng.poisson(incident_lam), 0, 8)
    major_incidents = np.array([rng.binomial(int(c), 0.28) if c > 0 else 0 for c in incidents])
    closures = (rng.random(n_samples) < (0.02 + 0.08 * major_incidents)).astype(float)

    rows = []
    targets = []
    for i in range(n_samples):
        f = _compute_feature_dict(
            distance_km=float(distances[i]),
            base_duration_min=float(base_durations[i]),
            maneuver_count=int(maneuver_counts[i]),
            avg_speed_kmh=float(avg_speeds[i]),
            traffic_congestion_ratio=float(traffic[i]),
            incident_count=int(incidents[i]),
            major_incident_count=int(major_incidents[i]),
            has_road_closure=bool(closures[i] > 0.5),
            weather_severity=float(weather_sev[i]),
            visibility_km=float(visibility[i]),
            precipitation_mm=float(precip[i]),
            historical_accident_risk=float(hist_risk[i]),
            hour_of_day=int(hours[i]),
            day_of_week=int(days[i]),
        )
        rows.append(f)

        # Nonlinear travel time delay multiplier reflecting real road-network physics
        cong_drag = 0.62 * (f["traffic_congestion_ratio"] ** 1.35)
        rush_drag = 0.09 * f["is_rush_hour"] * (0.4 + 0.6 * (1.0 - f["traffic_congestion_ratio"]))
        signal_drag = 0.018 * min(f["maneuver_density"], 8.0) * (1.0 + 0.65 * f["traffic_congestion_ratio"])
        weather_drag = 0.26 * (f["weather_severity"] ** 1.2) + 0.008 * min(f["precipitation_mm"], 30.0)
        vis_drag = 0.14 * (f["visibility_penalty"] ** 1.4)
        incident_drag = 0.055 * min(f["incident_count"], 6.0) + 0.14 * min(f["major_incident_count"], 4.0)
        closure_drag = 0.34 * f["has_road_closure"]
        accident_drag = 0.12 * (f["historical_accident_risk"] ** 1.3) * (0.6 + 0.4 * f["weather_severity"])

        interaction = 0.14 * f["traffic_congestion_ratio"] * f["weather_severity"]
        noise = rng.normal(0.0, 0.04 + 0.05 * f["traffic_congestion_ratio"] + 0.04 * f["weather_severity"])

        multiplier = 1.0 + cong_drag + rush_drag + signal_drag + weather_drag + vis_drag + incident_drag + closure_drag + accident_drag + interaction + noise
        targets.append(float(np.clip(multiplier, 0.90, 3.50)))

    return pd.DataFrame(rows, columns=FEATURE_COLUMNS), np.array(targets, dtype=float)


class TravelTimeModel:
    def __init__(self, model_path: Optional[Path] = None):
        self.model_path = Path(model_path) if model_path else DEFAULT_MODEL_PATH
        self.model: Optional[RandomForestRegressor] = None
        self.version: str = "uninitialized"
        self.total_samples: int = 0
        self.observed_samples: int = 0
        self.r2: float = 0.0
        self.mae: float = 0.0
        self.load_or_train()

    def load_or_train(self) -> None:
        if self.model_path.exists():
            try:
                bundle = joblib.load(self.model_path)
                self.model = bundle["model"]
                self.version = bundle.get("version", "loaded")
                self.total_samples = bundle.get("total_samples", 0)
                self.observed_samples = bundle.get("observed_samples", 0)
                self.r2 = bundle.get("r2", 0.0)
                self.mae = bundle.get("mae", 0.0)
                return
            except Exception:
                pass
        self.train(observed_samples=[])

    def train(self, observed_samples: Optional[List[RetrainSample]] = None, seed: int = 42) -> dict:
        X_df, y = _generate_training_corpus(n_samples=3200, seed=seed)
        obs_count = 0

        if observed_samples:
            obs_rows = []
            obs_targets = []
            for s in observed_samples:
                obs_rows.append(
                    _compute_feature_dict(
                        distance_km=s.distance_km,
                        base_duration_min=s.base_duration_min,
                        maneuver_count=s.maneuver_count,
                        avg_speed_kmh=None,
                        traffic_congestion_ratio=s.traffic_congestion_ratio,
                        incident_count=s.incident_count,
                        major_incident_count=s.major_incident_count,
                        has_road_closure=s.has_road_closure,
                        weather_severity=s.weather_severity,
                        visibility_km=s.visibility_km,
                        precipitation_mm=s.precipitation_mm,
                        historical_accident_risk=s.historical_accident_risk,
                        hour_of_day=s.hour_of_day,
                        day_of_week=s.day_of_week,
                    )
                )
                obs_targets.append(float(np.clip(s.actual_travel_time_min / max(s.base_duration_min, 0.5), 0.75, 4.0)))
            obs_count = len(obs_rows)
            # Upweight real observed trips modestly so model adapts to corridor behavior
            obs_df = pd.DataFrame(obs_rows, columns=FEATURE_COLUMNS)
            X_df = pd.concat([X_df, obs_df, obs_df], ignore_index=True)
            y = np.concatenate([y, np.array(obs_targets), np.array(obs_targets)])

        X_train, X_test, y_train, y_test = train_test_split(
            X_df, y, test_size=0.18, random_state=seed
        )
        rf = RandomForestRegressor(
            n_estimators=160,
            max_depth=16,
            min_samples_leaf=3,
            random_state=seed,
            n_jobs=-1,
        )
        rf.fit(X_train, y_train)
        preds = rf.predict(X_test)
        r2 = float(r2_score(y_test, preds))
        mae = float(mean_absolute_error(y_test, preds))

        self.model = rf
        self.total_samples = int(len(X_df))
        self.observed_samples = int(obs_count)
        self.r2 = round(r2, 4)
        self.mae = round(mae, 4)
        self.version = f"rf-{datetime.now(timezone.utc).strftime('%Y%m%d%H%M%S')}"

        self.model_path.parent.mkdir(parents=True, exist_ok=True)
        joblib.dump(
            {
                "model": self.model,
                "version": self.version,
                "total_samples": self.total_samples,
                "observed_samples": self.observed_samples,
                "r2": self.r2,
                "mae": self.mae,
            },
            self.model_path,
        )
        return {
            "version": self.version,
            "total_training_samples": self.total_samples,
            "observed_samples_used": self.observed_samples,
            "r2_score": self.r2,
            "mae_multiplier": self.mae,
        }

    def predict_route(self, route: RouteFeatures) -> dict:
        if self.model is None:
            self.load_or_train()

        feat = _compute_feature_dict(
            distance_km=route.distance_km,
            base_duration_min=route.base_duration_min,
            maneuver_count=route.maneuver_count,
            avg_speed_kmh=route.avg_speed_kmh,
            traffic_congestion_ratio=route.traffic_congestion_ratio,
            incident_count=route.incident_count,
            major_incident_count=route.major_incident_count,
            has_road_closure=route.has_road_closure,
            weather_severity=route.weather_severity,
            visibility_km=route.visibility_km,
            precipitation_mm=route.precipitation_mm,
            historical_accident_risk=route.historical_accident_risk,
            hour_of_day=route.hour_of_day,
            day_of_week=route.day_of_week,
        )
        X = pd.DataFrame([feat], columns=FEATURE_COLUMNS)

        tree_preds = np.array([tree.predict(X.values)[0] for tree in self.model.estimators_], dtype=float)
        mean_multiplier = float(np.clip(np.mean(tree_preds), 0.90, 3.80))
        std_multiplier = float(np.std(tree_preds))

        predicted_min = route.base_duration_min * mean_multiplier
        ensemble_std_min = max(route.base_duration_min * std_multiplier, 0.5)

        # Informative factor breakdown relative to free-flow baseline
        contributions = {
            "traffic_delay_pct": round(float(feat["traffic_congestion_ratio"] * 100.0), 1),
            "weather_impact_pct": round(float(feat["weather_severity"] * 100.0), 1),
            "accident_risk_pct": round(float(feat["historical_accident_risk"] * 100.0), 1),
            "incident_count": int(route.incident_count),
            "has_road_closure": bool(route.has_road_closure),
            "rush_hour": bool(feat["is_rush_hour"] > 0.5),
            "maneuver_density_per_km": round(float(feat["maneuver_density"]), 2),
        }

        return {
            "predicted_travel_time_min": float(predicted_min),
            "predicted_delay_multiplier": float(mean_multiplier),
            "ensemble_std_min": float(ensemble_std_min),
            "feature_contributions": contributions,
        }
