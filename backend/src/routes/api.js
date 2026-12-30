import express from 'express';
import { config } from '../config/env.js';
import { isDBConnected } from '../config/db.js';
import { RouteSearch } from '../models/RouteSearch.js';
import {
  resolveIndianLocation,
  reverseGeocode,
  searchLocations,
} from '../services/nominatim.js';
import { fetchOSRMRoutes, snapToNearestRoad } from '../services/osrm.js';
import { enrichRoutesWithTomTom } from '../services/tomtom.js';
import { enrichRoutesWithWeather } from '../services/weather.js';
import { enrichRoutesWithAccidentRisk } from '../services/accidentData.js';
import { checkMLHealth, predictRoutesWithML } from '../services/mlClient.js';
import { rankRoutes, VALID_PREFERENCES } from '../services/ranking.js';
import { isValidCoordinate, isWithinIndia } from '../services/geo.js';
import {
  autocompleteWithGeoapify,
  isGeoapifyConfigured,
  reverseGeocodeGeoapify,
} from '../services/geoapify.js';

const router = express.Router();

/**
 * Resolve current date/time parts in Asia/Kolkata (IST, UTC+05:30).
 */
function getIndiaTimeParts(date = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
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

/**
 * Resolve user's HH:MM deadline clock time strictly in Asia/Kolkata (IST).
 */
function resolveIndiaDeadlineDate(deadlineTime, deadlineIso) {
  if (deadlineIso) {
    const parsed = new Date(deadlineIso);
    if (!Number.isNaN(parsed.getTime())) return parsed;
  }
  if (!deadlineTime || !/^\d{2}:\d{2}$/.test(deadlineTime)) {
    const err = new Error('Please provide a valid arrival deadline.');
    err.statusCode = 400;
    throw err;
  }

  const now = new Date();
  const ist = getIndiaTimeParts(now);
  const [hours, minutes] = deadlineTime.split(':').map(Number);

  // Build IST ISO string explicitly (+05:30)
  const dateStr = `${ist.year}-${String(ist.month).padStart(2, '0')}-${String(ist.day).padStart(2, '0')}`;
  const target = new Date(
    `${dateStr}T${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:00+05:30`
  );

  // If the selected time already passed today in IST, roll to tomorrow
  if (target.getTime() <= now.getTime() + 60 * 1000) {
    target.setDate(target.getDate() + 1);
  }
  return target;
}

function validateIndiaCoordsObj(coords, label) {
  const lat = Number(coords.lat);
  const lon = Number(coords.lon);
  if (!isValidCoordinate(lat, lon) || !isWithinIndia(lat, lon)) {
    const err = new Error(`${label} must be located within India.`);
    err.statusCode = 400;
    throw err;
  }
  return {
    displayName: coords.displayName || label,
    shortName: coords.shortName || label,
    lat,
    lon,
    state: coords.state || '',
    district: coords.district || '',
    country: 'India',
  };
}

router.get('/health', async (_req, res) => {
  let ml = { status: 'unreachable' };
  try {
    ml = await checkMLHealth();
  } catch (err) {
    ml = { status: 'unreachable', error: err.message };
  }

  res.json({
    status: 'ok',
    service: 'routesense-backend',
    region: 'India',
    timezone: 'Asia/Kolkata',
    database: isDBConnected() ? 'connected' : 'disconnected',
    mlService: ml,
    integrations: {
      osrm: config.osrmBaseUrl,
      nominatim: config.nominatimBaseUrl,
      tomtomConfigured: Boolean(config.tomtomApiKey),
      openWeatherConfigured: Boolean(config.openWeatherApiKey),
      dataGovInConfigured: Boolean(config.dataGovInApiKey && config.dataGovInResourceId),
    },
  });
});

router.get('/locations/autocomplete', async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 3) return res.json({ results: [] });
    if (!isGeoapifyConfigured()) {
      console.warn('[Geoapify] GEOAPIFY_API_KEY not configured.');
      return res.status(503).json({
        error: 'Location search is unavailable right now.',
        results: [],
      });
    }
    const lat = req.query.lat !== undefined ? Number(req.query.lat) : NaN;
    const lon = req.query.lon !== undefined ? Number(req.query.lon) : NaN;
    const results = await autocompleteWithGeoapify({
      query: q,
      lat,
      lon,
      limit: 5,
    });
    res.json({ results });
  } catch (err) {
    if (err.code === 'GEOAPIFY_NOT_CONFIGURED') {
      return res.status(503).json({ error: err.message, results: [] });
    }
    console.warn('[Geoapify] Autocomplete failed:', err.message);
    return res.status(502).json({
      error: 'Location search is unavailable right now.',
      results: [],
    });
  }
});

router.get('/locations/search', async (req, res, next) => {
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) return res.json({ results: [] });
    const results = await searchLocations(q, 6);
    res.json({ results });
  } catch (err) {
    next(err);
  }
});

router.get('/locations/reverse', async (req, res, next) => {
  try {
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return res.status(400).json({ error: 'Valid coordinates are required.' });
    }
    let location;
    if (isGeoapifyConfigured()) {
      try {
        location = await reverseGeocodeGeoapify(lat, lon);
      } catch (err) {
        if (err.statusCode === 400) throw err;
        console.warn('[Geoapify] Reverse geocode failed, trying Nominatim:', err.message);
        location = await reverseGeocode(lat, lon);
      }
    } else {
      location = await reverseGeocode(lat, lon);
    }
    res.json({ location });
  } catch (err) {
    next(err);
  }
});

router.get('/locations/nearest', async (req, res, next) => {
  try {
    const lat = Number(req.query.lat);
    const lon = Number(req.query.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
      return res.status(400).json({ error: 'Valid latitude and longitude are required.' });
    }
    const snapped = await snapToNearestRoad(lat, lon);
    res.json(snapped);
  } catch (err) {
    next(err);
  }
});

router.post('/routes/find', async (req, res, next) => {
  try {
    const {
      originQuery,
      destinationQuery,
      originCoords,
      destinationCoords,
      arrivalDeadlineTime,
      arrivalDeadlineIso,
      preference,
    } = req.body || {};

    if (!preference || !VALID_PREFERENCES.includes(preference)) {
      return res.status(400).json({
        error: 'Please select a route preference (Fastest, Shortest, or Most Reliable) before finding routes.',
      });
    }

    if (!originQuery && !originCoords) {
      return res.status(400).json({ error: 'Please enter a starting location.' });
    }
    if (!destinationQuery && !destinationCoords) {
      return res.status(400).json({ error: 'Please enter a destination.' });
    }

    // 1. Resolve & strictly validate India coordinates (ask user to confirm ambiguous matches)
    const [originRes, destRes] = await Promise.all([
      originCoords
        ? Promise.resolve({
            location: validateIndiaCoordsObj(originCoords, 'Starting location'),
            needsConfirmation: false,
            candidates: [],
          })
        : resolveIndianLocation(originQuery),
      destinationCoords
        ? Promise.resolve({
            location: validateIndiaCoordsObj(destinationCoords, 'Destination'),
            needsConfirmation: false,
            candidates: [],
          })
        : resolveIndianLocation(destinationQuery),
    ]);

    if (originRes.needsConfirmation || destRes.needsConfirmation) {
      return res.status(409).json({
        needsConfirmation: true,
        error: 'Multiple locations in India matched your search. Please confirm the exact location.',
        originCandidates: originRes.needsConfirmation ? originRes.candidates : [],
        destinationCandidates: destRes.needsConfirmation ? destRes.candidates : [],
        resolvedOrigin: originRes.location,
        resolvedDestination: destRes.location,
      });
    }

    const origin = originRes.location;
    const destination = destRes.location;

    const departureTime = new Date();
    const deadlineDate = resolveIndiaDeadlineDate(arrivalDeadlineTime, arrivalDeadlineIso);
    const minutesUntilDeadline = Number(
      ((deadlineDate.getTime() - departureTime.getTime()) / 60000).toFixed(1)
    );

    // 2. Fetch and validate domestic India-only routes from OSRM
    const osrmRoutes = await fetchOSRMRoutes(origin, destination);

    // 3. Enrich routes with live TomTom, OpenWeather, and state/district accident data
    const [trafficResult, weatherResult, accidentResult] = await Promise.all([
      enrichRoutesWithTomTom(osrmRoutes),
      enrichRoutesWithWeather(osrmRoutes),
      enrichRoutesWithAccidentRisk(osrmRoutes, origin, destination),
    ]);

    console.log(
      `[RouteFind] ${origin.shortName} (${origin.lat.toFixed(4)},${origin.lon.toFixed(4)}) -> ${destination.shortName} (${destination.lat.toFixed(4)},${destination.lon.toFixed(4)}) | routes=${osrmRoutes.length} | traffic=${trafficResult.source} | weather=${weatherResult.source} | accidents=${accidentResult.source}`
    );

    // 4. Invoke Python FastAPI ML service (Random Forest + Monte Carlo >= 10,000 trials)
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

    const mlResult = await predictRoutesWithML({
      minutesUntilDeadline,
      routeFeatures,
    });

    console.log(
      `[ML] model=${mlResult.model_version} trials=${mlResult.monte_carlo_trials} routes=${mlResult.predictions.length}`
    );

    const predById = Object.fromEntries(mlResult.predictions.map((p) => [p.route_id, p]));

    // 5. Merge predictions & enrichment data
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

    // 6. Rank according to user preference (never replaces user's choice)
    const ranked = rankRoutes(combinedRoutes, preference);

    // 7. Persist anonymized route search to MongoDB Atlas (best-effort)
    if (isDBConnected()) {
      try {
        await RouteSearch.create({
          origin: {
            query: originQuery || origin.displayName,
            displayName: origin.displayName,
            lat: origin.lat,
            lon: origin.lon,
          },
          destination: {
            query: destinationQuery || destination.displayName,
            displayName: destination.displayName,
            lat: destination.lat,
            lon: destination.lon,
          },
          arrivalDeadlineIso: deadlineDate.toISOString(),
          selectedPreference: preference,
          routeCount: ranked.routes.length,
          routes: ranked.routes.map((r) => ({
            routeId: r.routeId,
            label: r.label,
            distanceKm: r.distanceKm,
            baselineDurationMin: r.baselineDurationMin,
            predictedTravelTimeMin: r.predictedTravelTimeMin,
            estimatedArrivalIso: r.estimatedArrivalIso,
            onTimeProbability: r.onTimeProbability,
            deadlineRiskLevel: r.deadlineRiskLevel,
            trafficCondition: r.traffic.condition,
            weatherCondition: r.weather.description,
            incidentCount: r.traffic.incidentCount,
            hasRoadClosure: r.traffic.hasRoadClosure,
          })),
          dataSources: {
            osrm: config.osrmBaseUrl,
            traffic: trafficResult.source,
            weather: weatherResult.source,
            accidents: accidentResult.source,
            mlModelVersion: mlResult.model_version,
          },
        });
      } catch (err) {
        console.warn('[MongoDB] Failed to save RouteSearch:', err.message);
      }
    }

    res.json({
      origin,
      destination,
      departureTimeIso: departureTime.toISOString(),
      arrivalDeadlineIso: deadlineDate.toISOString(),
      minutesUntilDeadline,
      timezone: 'Asia/Kolkata',
      locale: 'en-IN',
      ...ranked,
    });
  } catch (err) {
    next(err);
  }
});

router.post('/routes/rank', (req, res, next) => {
  try {
    const { routes, preference } = req.body || {};
    if (!Array.isArray(routes) || !routes.length) {
      return res.status(400).json({ error: 'Routes array is required for re-ranking.' });
    }
    const ranked = rankRoutes(routes, preference);
    res.json(ranked);
  } catch (err) {
    next(err);
  }
});

export default router;
