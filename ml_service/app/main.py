import os
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from .model import TravelTimeModel
from .monte_carlo import run_monte_carlo_simulation
from .schemas import (
    PredictRequest,
    PredictResponse,
    RetrainRequest,
    RetrainResponse,
    RoutePrediction,
)

MODEL_PATH = Path(os.getenv("MODEL_PATH", str(Path(__file__).resolve().parent.parent / "models" / "rf_travel_time.joblib")))
DEFAULT_TRIALS = max(10000, int(os.getenv("MONTE_CARLO_TRIALS", "10000")))
RANDOM_SEED = int(os.getenv("RANDOM_SEED", "42"))

app = FastAPI(
    title="RouteSense AI ML Service",
    description="Random Forest travel-time prediction and Monte Carlo on-time arrival probability service.",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

travel_model = TravelTimeModel(model_path=MODEL_PATH)


@app.get("/health")
def health_check():
    return {
        "status": "ok",
        "service": "routesense-ml-service",
        "model_type": "RandomForestRegressor",
        "model_version": travel_model.version,
        "total_training_samples": travel_model.total_samples,
        "observed_samples": travel_model.observed_samples,
        "r2_score": travel_model.r2,
        "mae_multiplier": travel_model.mae,
        "default_monte_carlo_trials": DEFAULT_TRIALS,
    }


@app.post("/predict", response_model=PredictResponse)
def predict_routes(payload: PredictRequest):
    if not payload.routes:
        raise HTTPException(status_code=400, detail="At least one route is required.")

    trials = payload.monte_carlo_trials or DEFAULT_TRIALS
    predictions = []

    for route in payload.routes:
        rf_out = travel_model.predict_route(route)
        mc_out = run_monte_carlo_simulation(
            route=route,
            predicted_travel_time_min=rf_out["predicted_travel_time_min"],
            ensemble_std_min=rf_out["ensemble_std_min"],
            minutes_until_deadline=payload.minutes_until_deadline,
            n_trials=trials,
            base_seed=RANDOM_SEED,
        )

        predictions.append(
            RoutePrediction(
                route_id=route.route_id,
                predicted_travel_time_min=round(rf_out["predicted_travel_time_min"], 1),
                predicted_delay_multiplier=round(rf_out["predicted_delay_multiplier"], 3),
                baseline_duration_min=round(route.base_duration_min, 1),
                ensemble_std_min=round(rf_out["ensemble_std_min"], 2),
                mean_travel_time_min=mc_out["mean_travel_time_min"],
                p50_travel_time_min=mc_out["p50_travel_time_min"],
                p90_travel_time_min=mc_out["p90_travel_time_min"],
                p95_travel_time_min=mc_out["p95_travel_time_min"],
                on_time_probability=mc_out["on_time_probability"],
                deadline_buffer_min=mc_out["deadline_buffer_min"],
                deadline_risk_level=mc_out["deadline_risk_level"],
                monte_carlo_trials=mc_out["monte_carlo_trials"],
                feature_contributions=rf_out["feature_contributions"],
            )
        )

    return PredictResponse(
        model_version=travel_model.version,
        model_type="RandomForestRegressor + MonteCarlo",
        monte_carlo_trials=trials,
        minutes_until_deadline=round(payload.minutes_until_deadline, 1),
        predictions=predictions,
    )


@app.post("/retrain", response_model=RetrainResponse)
def retrain_model(payload: RetrainRequest):
    metrics = travel_model.train(observed_samples=payload.samples, seed=RANDOM_SEED)
    return RetrainResponse(
        status="retrained",
        model_version=metrics["version"],
        total_training_samples=metrics["total_training_samples"],
        observed_samples_used=metrics["observed_samples_used"],
        r2_score=metrics["r2_score"],
        mae_multiplier=metrics["mae_multiplier"],
    )
