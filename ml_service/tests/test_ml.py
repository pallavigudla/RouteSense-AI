from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_health_endpoint():
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["model_type"] == "RandomForestRegressor"
    assert body["r2_score"] > 0.7
    assert body["default_monte_carlo_trials"] >= 10000


def test_predict_sensitive_to_traffic_weather_and_closures():
    payload = {
        "minutes_until_deadline": 50.0,
        "monte_carlo_trials": 10000,
        "routes": [
            {
                "route_id": "clear-route",
                "distance_km": 32.0,
                "base_duration_min": 36.0,
                "maneuver_count": 8,
                "traffic_congestion_ratio": 0.05,
                "traffic_data_live": True,
                "incident_count": 0,
                "major_incident_count": 0,
                "has_road_closure": False,
                "weather_severity": 0.0,
                "visibility_km": 10.0,
                "precipitation_mm": 0.0,
                "historical_accident_risk": 0.1,
                "hour_of_day": 11,
                "day_of_week": 2,
            },
            {
                "route_id": "disrupted-route",
                "distance_km": 32.0,
                "base_duration_min": 36.0,
                "maneuver_count": 8,
                "traffic_congestion_ratio": 0.85,
                "traffic_data_live": True,
                "incident_count": 3,
                "major_incident_count": 2,
                "has_road_closure": True,
                "weather_severity": 0.75,
                "visibility_km": 2.5,
                "precipitation_mm": 18.0,
                "historical_accident_risk": 0.75,
                "hour_of_day": 9,
                "day_of_week": 1,
            },
        ],
    }
    res = client.post("/predict", json=payload)
    assert res.status_code == 200
    preds = {p["route_id"]: p for p in res.json()["predictions"]}
    assert preds["disrupted-route"]["predicted_travel_time_min"] > preds["clear-route"]["predicted_travel_time_min"]
    assert preds["clear-route"]["on_time_probability"] > preds["disrupted-route"]["on_time_probability"]
    assert 0.0 <= preds["clear-route"]["on_time_probability"] <= 100.0
    assert 0.0 <= preds["disrupted-route"]["on_time_probability"] <= 100.0


def test_predict_sensitive_to_deadline():
    base_route = {
        "route_id": "r1",
        "distance_km": 25.0,
        "base_duration_min": 30.0,
        "maneuver_count": 10,
        "traffic_congestion_ratio": 0.25,
        "traffic_data_live": False,
        "incident_count": 0,
        "major_incident_count": 0,
        "has_road_closure": False,
        "weather_severity": 0.1,
        "visibility_km": 9.0,
        "precipitation_mm": 0.0,
        "historical_accident_risk": 0.2,
        "hour_of_day": 8,
        "day_of_week": 3,
    }
    tight = client.post("/predict", json={"minutes_until_deadline": 22.0, "monte_carlo_trials": 10000, "routes": [base_route]}).json()["predictions"][0]
    generous = client.post("/predict", json={"minutes_until_deadline": 80.0, "monte_carlo_trials": 10000, "routes": [base_route]}).json()["predictions"][0]
    assert generous["on_time_probability"] > tight["on_time_probability"]
    assert generous["p95_travel_time_min"] >= generous["p50_travel_time_min"]
    assert generous["monte_carlo_trials"] >= 10000
