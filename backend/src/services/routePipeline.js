import { fetchOSRMRoutes } from './osrm.js';
import { enrichRoutesWithTomTom } from './tomtom.js';
import { enrichRoutesWithWeather } from './weather.js';
import { enrichRoutesWithAccidentRisk } from './accidentData.js';
import { predictRoutesWithML } from './mlClient.js';
import { rankRoutes } from './ranking.js';

export function getIndiaTimeParts(date = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hour12: false,
  });
  const parts = Object.fromEntries(formatter.formatToParts(date).map((p) => [p.type, p.value]));
  const weekdayMap = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour) % 24,
    minute: Number(parts.minute),
    dayOfWeek: weekdayMap[parts.weekday] ?? 0,
  };
}

export function resolveIndiaDeadlineDate(deadlineTime, deadlineIso) {
  if (deadlineIso) {
    const parsed = new Date(deadlineIso);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  if (!deadlineTime || !/^\d{2}:\d{2}$/.test(deadlineTime)) {
    const err = new Error('Please provide a valid arrival deadline (HH:MM).');
    err.statusCode = 400;
    throw err;
  }

  const now = new Date();
  const ist = getIndiaTimeParts(now);
  const [hours, minutes] = deadlineTime.split(':').map(Number);

  const dateStr = `${ist.year}-${String(ist.month).padStart(2, '0')}-${String(ist.day).padStart(2, '0')}`;
  const target = new Date(
    `${dateStr}T${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:00+05:30`
  );
  if (target.getTime() <= now.getTime() + 60 * 1000) {
    target.setDate(target.getDate() + 1);
  }
  return target;
}

/**
 * Shared route evaluation pipeline used by the Free route planner,
 * Business multi-stop delivery evaluator, and Partner API v1.
 */
export async function evaluateCorridor({
  origin,
  destination,
  deadlineTime,
  deadlineIso,
  preference = 'reliable',
}) {
  const departureTime = new Date();
  const deadlineDate = resolveIndiaDeadlineDate(deadlineTime, deadlineIso);
  const minutesUntilDeadline = Number(
    ((deadlineDate.getTime() - departureTime.getTime()) / 60000).toFixed(1)
  );

  const osrmRoutes = await fetchOSRMRoutes(origin, destination);
  const [trafficResult, weatherResult, accidentResult] = await Promise.all([
    enrichRoutesWithTomTom(osrmRoutes),
    enrichRoutesWithWeather(osrmRoutes),
    enrichRoutesWithAccidentRisk(osrmRoutes, origin, destination),
  ]);

  const istNow = getIndiaTimeParts(departureTime);
  const routeFeatures = osrmRoutes.map((route) => {
    const traffic = trafficResult.byRouteId[route.routeId];
    const weather = weatherResult.byRouteId[route.routeId];
    const accident = accidentResult.byRouteId[route.routeId];

    return {
      route_id: route.routeId,
      distance_km: route.distanceKm,
      base_duration_min: route.baselineDurationMin,
      maneuver_count: route.maneuverCount,
      avg_speed_kmh: route.avgSpeedKmh,
      traffic_congestion_ratio: traffic.congestionRatio,
      traffic_data_live: Boolean(traffic.live),
      incident_count: traffic.incidentCount,
      major_incident_count: traffic.majorIncidentCount,
      has_road_closure: Boolean(traffic.hasRoadClosure),
      weather_severity: weather.severity,
      visibility_km: weather.visibilityKm,
      precipitation_mm: weather.precipitationMm,
      historical_accident_risk: accident.riskScore,
      hour_of_day: istNow.hour,
      day_of_week: istNow.dayOfWeek,
    };
  });

  const mlResult = await predictRoutesWithML({ minutesUntilDeadline, routeFeatures });
  const predById = Object.fromEntries(mlResult.predictions.map((p) => [p.route_id, p]));

  const combinedRoutes = osrmRoutes.map((route) => {
    const pred = predById[route.routeId];
    const traffic = trafficResult.byRouteId[route.routeId];
    const weather = weatherResult.byRouteId[route.routeId];
    const accident = accidentResult.byRouteId[route.routeId];

    const etaDate = new Date(departureTime.getTime() + pred.predicted_travel_time_min * 60000);
    const p95EtaDate = new Date(departureTime.getTime() + pred.p95_travel_time_min * 60000);

    return {
      routeId: route.routeId,
      label: route.label,
      distanceKm: route.distanceKm,
      baselineDurationMin: route.baselineDurationMin,
      predictedTravelTimeMin: pred.predicted_travel_time_min,
      predictedDelayMultiplier: pred.predicted_delay_multiplier,
      p50TravelTimeMin: pred.p50_travel_time_min,
      p90TravelTimeMin: pred.p90_travel_time_min,
      p95TravelTimeMin: pred.p95_travel_time_min,
      ensembleStdMin: pred.ensemble_std_min,
      estimatedArrivalIso: etaDate.toISOString(),
      p95ArrivalIso: p95EtaDate.toISOString(),
      onTimeProbability: pred.on_time_probability,
      deadlineBufferMin: pred.deadline_buffer_min,
      deadlineRiskLevel: pred.deadline_risk_level,
      traffic,
      weather,
      accidentRisk: accident,
      hasRoadClosure: traffic.hasRoadClosure,
      incidentCount: traffic.incidentCount,
      geometry: route.geometry,
      bounds: route.bounds,
      steps: route.steps,
    };
  });

  return {
    origin,
    destination,
    departureTimeIso: departureTime.toISOString(),
    arrivalDeadlineIso: deadlineDate.toISOString(),
    minutesUntilDeadline,
    ...rankRoutes(combinedRoutes, preference),
  };
}
