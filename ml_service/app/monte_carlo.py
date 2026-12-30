import hashlib
import numpy as np

from .schemas import RouteFeatures


def _deterministic_seed(route_id: str, base_seed: int = 42) -> int:
    digest = hashlib.sha256(f"{base_seed}:{route_id}".encode("utf-8")).hexdigest()
    return int(digest[:8], 16)


def run_monte_carlo_simulation(
    route: RouteFeatures,
    predicted_travel_time_min: float,
    ensemble_std_min: float,
    minutes_until_deadline: float,
    n_trials: int = 10000,
    base_seed: int = 42,
) -> dict:
    """
    Estimate travel-time distribution and probability of arriving before the user's
    deadline using vectorized Monte Carlo simulation.

    Uncertainty sources modeled:
    1. Right-skewed log-normal traffic & signal variance driven by congestion ratio,
       whether live traffic data is present, and rush hour.
    2. Weather volatility (rain, low visibility, storms).
    3. Random Forest tree ensemble epistemic uncertainty.
    4. Stochastic disruption spikes (accidents/incidents/road closures) proportional
       to live TomTom incidents, closures, and data.gov.in historical accident risk.
    """
    rng = np.random.default_rng(_deterministic_seed(route.route_id, base_seed))

    # Relative volatility grows with congestion, weather, and absence of live traffic feed
    data_uncertainty = 0.04 if route.traffic_data_live else 0.075
    rel_sigma = (
        0.045
        + 0.13 * route.traffic_congestion_ratio
        + 0.10 * route.weather_severity
        + 0.05 * route.historical_accident_risk
        + data_uncertainty
    )
    rel_sigma = float(np.clip(rel_sigma, 0.05, 0.42))

    # Log-normal parameters matching target median/mean around predicted_travel_time_min
    mu_ln = np.log(max(predicted_travel_time_min, 0.5)) - 0.5 * (rel_sigma ** 2)
    base_samples = rng.lognormal(mean=mu_ln, sigma=rel_sigma, size=n_trials)

    # Random Forest ensemble uncertainty
    epistemic_noise = rng.normal(loc=0.0, scale=max(ensemble_std_min * 0.65, 0.35), size=n_trials)

    # Stochastic incident & accident disruption spikes (capped cleanly so many small alerts don't explode tail times)
    effective_incidents = min(route.incident_count, 5)
    effective_major = min(route.major_incident_count, 3)
    incident_prob = float(np.clip(
        0.03
        + 0.04 * effective_incidents
        + 0.08 * effective_major
        + 0.10 * route.historical_accident_risk
        + 0.06 * route.weather_severity,
        0.01,
        0.60,
    ))
    has_spike = rng.random(n_trials) < incident_prob
    spike_factor = float(np.clip(
        0.05 + 0.08 * route.weather_severity + 0.045 * effective_major,
        0.04,
        0.24,
    ))
    spike_scale = min(45.0, max(2.0, predicted_travel_time_min * spike_factor))
    spike_delays = np.where(has_spike, rng.gamma(shape=1.5, scale=spike_scale, size=n_trials), 0.0)

    # Road closure detour risk (bounded to realistic highway detour overhead)
    if route.has_road_closure:
        closure_triggered = rng.random(n_trials) < 0.45
        closure_delay = np.where(
            closure_triggered,
            np.minimum(60.0, rng.uniform(0.08, 0.25, size=n_trials) * predicted_travel_time_min)
            + rng.uniform(4.0, 12.0, size=n_trials),
            0.0,
        )
    else:
        closure_delay = 0.0

    simulated_times = np.maximum(
        route.base_duration_min * 0.88,
        base_samples + epistemic_noise + spike_delays + closure_delay,
    )
    # Soft physical upper cap prevents unphysical multi-day outliers in extreme Gamma tails
    simulated_times = np.minimum(simulated_times, predicted_travel_time_min * 2.4 + 45.0)

    on_time_count = int(np.sum(simulated_times <= minutes_until_deadline))
    on_time_prob = round((on_time_count / n_trials) * 100.0, 1)

    p50 = float(np.percentile(simulated_times, 50))
    p90 = float(np.percentile(simulated_times, 90))
    p95 = float(np.percentile(simulated_times, 95))
    mean_time = float(np.mean(simulated_times))
    buffer_min = float(minutes_until_deadline - predicted_travel_time_min)

    if on_time_prob >= 85.0:
        risk_level = "low"
    elif on_time_prob >= 65.0:
        risk_level = "moderate"
    elif on_time_prob >= 40.0:
        risk_level = "high"
    else:
        risk_level = "critical"

    return {
        "mean_travel_time_min": round(mean_time, 1),
        "p50_travel_time_min": round(p50, 1),
        "p90_travel_time_min": round(p90, 1),
        "p95_travel_time_min": round(p95, 1),
        "on_time_probability": on_time_prob,
        "deadline_buffer_min": round(buffer_min, 1),
        "deadline_risk_level": risk_level,
        "monte_carlo_trials": int(n_trials),
    }
