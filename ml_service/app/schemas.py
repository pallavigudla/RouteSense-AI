from typing import List, Optional
from pydantic import BaseModel, Field


class RouteFeatures(BaseModel):
    route_id: str = Field(..., description="Unique identifier for the candidate route")
    distance_km: float = Field(..., gt=0, description="OSRM route distance in kilometers")
    base_duration_min: float = Field(..., gt=0, description="OSRM baseline duration in minutes")
    maneuver_count: int = Field(0, ge=0, description="Number of turns/maneuvers from OSRM steps")
    avg_speed_kmh: Optional[float] = Field(None, gt=0, description="Baseline average speed in km/h")
    traffic_congestion_ratio: float = Field(
        0.0, ge=0.0, le=1.0,
        description="0.0 = free flow, 1.0 = severe gridlock (from TomTom Flow API)"
    )
    traffic_data_live: bool = Field(False, description="True when live TomTom traffic flow was fetched")
    incident_count: int = Field(0, ge=0, description="Active traffic incidents/accidents on route")
    major_incident_count: int = Field(0, ge=0, description="High-severity incidents on route")
    has_road_closure: bool = Field(False, description="True if a road closure intersects the route")
    weather_severity: float = Field(
        0.0, ge=0.0, le=1.0,
        description="0.0 = clear, 1.0 = extreme storm/flooding (from OpenWeather)"
    )
    visibility_km: float = Field(10.0, ge=0.0, le=50.0, description="Current visibility in km")
    precipitation_mm: float = Field(0.0, ge=0.0, description="Rainfall/snowfall mm/hr")
    historical_accident_risk: float = Field(
        0.15, ge=0.0, le=1.0,
        description="Normalized corridor accident risk score (from data.gov.in / MongoDB)"
    )
    hour_of_day: int = Field(..., ge=0, le=23, description="Departure hour in 24h local time")
    day_of_week: int = Field(..., ge=0, le=6, description="0=Monday .. 6=Sunday")


class PredictRequest(BaseModel):
    minutes_until_deadline: float = Field(
        ..., description="Minutes remaining from departure time until user arrival deadline"
    )
    monte_carlo_trials: Optional[int] = Field(
        None, ge=10000, le=50000, description="Override default Monte Carlo trial count (minimum 10,000)"
    )
    routes: List[RouteFeatures] = Field(..., min_length=1)


class RoutePrediction(BaseModel):
    route_id: str
    predicted_travel_time_min: float
    predicted_delay_multiplier: float
    baseline_duration_min: float
    ensemble_std_min: float
    mean_travel_time_min: float
    p50_travel_time_min: float
    p90_travel_time_min: float
    p95_travel_time_min: float
    on_time_probability: float
    deadline_buffer_min: float
    deadline_risk_level: str
    monte_carlo_trials: int
    feature_contributions: dict


class PredictResponse(BaseModel):
    model_version: str
    model_type: str
    monte_carlo_trials: int
    minutes_until_deadline: float
    predictions: List[RoutePrediction]


class RetrainSample(BaseModel):
    distance_km: float = Field(..., gt=0)
    base_duration_min: float = Field(..., gt=0)
    maneuver_count: int = Field(0, ge=0)
    traffic_congestion_ratio: float = Field(0.0, ge=0.0, le=1.0)
    incident_count: int = Field(0, ge=0)
    major_incident_count: int = Field(0, ge=0)
    has_road_closure: bool = False
    weather_severity: float = Field(0.0, ge=0.0, le=1.0)
    visibility_km: float = Field(10.0, ge=0.0, le=50.0)
    precipitation_mm: float = Field(0.0, ge=0.0)
    historical_accident_risk: float = Field(0.15, ge=0.0, le=1.0)
    hour_of_day: int = Field(..., ge=0, le=23)
    day_of_week: int = Field(..., ge=0, le=6)
    actual_travel_time_min: float = Field(..., gt=0)


class RetrainRequest(BaseModel):
    samples: List[RetrainSample] = Field(default_factory=list)


class RetrainResponse(BaseModel):
    status: str
    model_version: str
    total_training_samples: int
    observed_samples_used: int
    r2_score: float
    mae_multiplier: float
