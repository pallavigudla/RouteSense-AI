import axios from 'axios';
import { config } from '../config/env.js';
import { isWithinIndia, validateRouteInsideIndia } from './geo.js';
import { enrichRoutesWithTomTom } from './tomtom.js';
import { enrichRoutesWithWeather } from './weather.js';
import { enrichRoutesWithAccidentRisk } from './accidentData.js';
import { predictRoutesWithML } from './mlClient.js';
import { getIndiaTimeParts, resolveIndiaDeadlineDate } from './routePipeline.js';

const osrmHttp = axios.create({
  baseURL: config.osrmBaseUrl,
  timeout: 18000,
});

const PRIORITY_WEIGHT = {
  High: 5.0,
  Medium: 2.5,
  Low: 1.0,
};

// Deterministic seeded PRNG (Mulberry32) so re-evaluation for the same inputs is stable
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function boxMullerPair(rand) {
  let u1 = 0;
  let u2 = 0;
  while (u1 === 0) u1 = rand();
  while (u2 === 0) u2 = rand();
  const mag = Math.sqrt(-2.0 * Math.log(u1));
  return mag * Math.cos(2.0 * Math.PI * u2);
}

/**
 * Fetch OSRM travel distance (meters) and duration (seconds) matrix for all nodes.
 * Node 0 = starting location (warehouse or last completed stop); 1..N = stops.
 */
async function fetchOSRMMatrix(nodes) {
  const coordStr = nodes.map((n) => `${n.lon},${n.lat}`).join(';');
  const { data } = await osrmHttp.get(`/table/v1/driving/${coordStr}`, {
    params: { annotations: 'distance,duration' },
  });

  if (!data || data.code !== 'Ok' || !Array.isArray(data.durations) || !Array.isArray(data.distances)) {
    const err = new Error('OSRM could not compute the delivery travel-time matrix.');
    err.statusCode = 502;
    throw err;
  }

  return {
    distancesKm: data.distances.map((row) =>
      row.map((m) => (m === null || m === undefined ? 9999 : Number((m / 1000).toFixed(2))))
    ),
    durationsMin: data.durations.map((row) =>
      row.map((s) => (s === null || s === undefined ? 9999 : Number((s / 60).toFixed(2))))
    ),
  };
}

/**
 * Fetch continuous multi-stop route geometry from OSRM for a confirmed sequence.
 */
async function fetchMultiStopGeometry(orderedNodes) {
  const coordStr = orderedNodes.map((n) => `${n.lon},${n.lat}`).join(';');
  const { data } = await osrmHttp.get(`/route/v1/driving/${coordStr}`, {
    params: {
      overview: 'full',
      geometries: 'geojson',
      steps: false,
    },
  });
  if (!data || data.code !== 'Ok' || !Array.isArray(data.routes) || !data.routes.length) {
    const err = new Error('OSRM could not generate the continuous multi-stop route geometry.');
    err.statusCode = 502;
    throw err;
  }

  const route = data.routes[0];
  if (!validateRouteInsideIndia(route.geometry).valid) {
    const err = new Error('Multi-stop delivery route exits India. Please verify all stop locations.');
    err.statusCode = 422;
    throw err;
  }

  return {
    geometry: route.geometry,
    distanceKm: Number(((route.distance || 0) / 1000).toFixed(2)),
    durationMin: Number(((route.duration || 0) / 60).toFixed(1)),
    legs: (route.legs || []).map((l) => ({
      distanceKm: Number(((l.distance || 0) / 1000).toFixed(2)),
      durationMin: Number(((l.duration || 0) / 60).toFixed(1)),
    })),
  };
}

/**
 * Predict every directed leg (i -> j) using the existing FastAPI Random Forest model.
 */
async function predictAllLegsWithRF({
  nodes,
  matrix,
  corridorContext,
  istNow,
}) {
  const routeFeatures = [];
  const legMap = new Map();

  for (let i = 0; i < nodes.length; i++) {
    for (let j = 0; j < nodes.length; j++) {
      if (i === j) continue;
      const distKm = Math.max(0.2, matrix.distancesKm[i][j]);
      const baseMin = Math.max(1.0, matrix.durationsMin[i][j]);
      const legId = `leg_${i}_${j}`;
      const avgSpeed = Math.min(110, Math.max(12, distKm / (baseMin / 60)));

      routeFeatures.push({
        route_id: legId,
        distance_km: distKm,
        base_duration_min: baseMin,
        maneuver_count: Math.max(2, Math.round(distKm * 1.4)),
        avg_speed_kmh: Number(avgSpeed.toFixed(1)),
        traffic_congestion_ratio: corridorContext.congestionRatio,
        traffic_data_live: corridorContext.trafficLive,
        incident_count: corridorContext.incidentCount,
        major_incident_count: corridorContext.majorIncidentCount,
        has_road_closure: corridorContext.hasRoadClosure,
        weather_severity: corridorContext.weatherSeverity,
        visibility_km: corridorContext.visibilityKm,
        precipitation_mm: corridorContext.precipitationMm,
        historical_accident_risk: corridorContext.accidentRisk,
        hour_of_day: istNow.hour,
        day_of_week: istNow.dayOfWeek,
      });
      legMap.set(legId, { i, j, distKm, baseMin });
    }
  }

  const mlRes = await predictRoutesWithML({
    minutesUntilDeadline: 180,
    routeFeatures,
  });

  const rfMatrix = Array.from({ length: nodes.length }, () => Array(nodes.length).fill(0));
  const stdMatrix = Array.from({ length: nodes.length }, () => Array(nodes.length).fill(0));

  for (const pred of mlRes.predictions) {
    const meta = legMap.get(pred.route_id);
    if (!meta) continue;
    rfMatrix[meta.i][meta.j] = pred.predicted_travel_time_min;
    stdMatrix[meta.i][meta.j] = pred.ensemble_std_min;
  }

  return { rfMatrix, stdMatrix };
}

/**
 * Evaluate a delivery stop sequence using **cumulative, correlated Monte Carlo simulation**.
 * Unlike independent trip calculations, each trial shares a corridor weather/traffic
 * factor across all legs and accumulates arrival + unloading duration across stops.
 */
export function evaluateSequenceCumulative({
  sequence, // array of stop indices (1..N)
  stops, // array indexed 0..N-1 corresponding to matrix index - 1
  matrix,
  rfMatrix,
  stdMatrix,
  corridorContext,
  departureTimeMs,
  returnToWarehouse = false,
  trials = 2500,
  seed = 2026,
}) {
  const rand = mulberry32(seed);
  const k = sequence.length;
  const arrTimes = Array.from({ length: k }, () => new Float64Array(trials));
  const onTimeCounts = new Int32Array(k);

  const relSigma = Math.min(
    0.34,
    0.05 +
      0.14 * corridorContext.congestionRatio +
      0.10 * corridorContext.weatherSeverity +
      0.04 * corridorContext.accidentRisk +
      (corridorContext.trafficLive ? 0.02 : 0.06)
  );
  const corrWeight = 0.62; // Shared corridor weather/traffic correlation
  const indWeight = Math.sqrt(1 - corrWeight * corrWeight);
  const incidentProb = Math.min(
    0.45,
    0.02 + 0.04 * Math.min(corridorContext.incidentCount, 4) + 0.07 * corridorContext.weatherSeverity
  );

  // Precompute minutes-until-deadline for each stop
  const deadlineOffsets = sequence.map(
    (nodeIdx) => (new Date(stops[nodeIdx - 1].deadlineIso).getTime() - departureTimeMs) / 60000
  );

  for (let t = 0; t < trials; t++) {
    // Shared city-wide congestion/weather shock for this trial
    const zCorr = boxMullerPair(rand);
    let cumMin = 0;
    let prevNode = 0;

    for (let s = 0; s < k; s++) {
      const currNode = sequence[s];
      const stop = stops[currNode - 1];
      const rfMean = Math.max(1.0, rfMatrix[prevNode][currNode]);
      const baseMin = Math.max(0.8, matrix.durationsMin[prevNode][currNode]);
      const ensStd = Math.max(0.3, stdMatrix[prevNode][currNode] * 0.45);
      const zInd = boxMullerPair(rand);

      const shocked =
        rfMean * (1 + relSigma * (corrWeight * zCorr + indWeight * zInd)) +
        ensStd * 0.25 * zInd;
      const spike = rand() < incidentProb ? (2.5 + rand() * 8.0 * (1 + corridorContext.weatherSeverity)) : 0;
      const legMin = Math.min(rfMean * 2.1 + 25, Math.max(baseMin * 0.85, shocked + spike));

      cumMin += legMin;
      arrTimes[s][t] = cumMin;

      if (cumMin <= deadlineOffsets[s]) {
        onTimeCounts[s] += 1;
      }

      // Cumulative unloading / service duration before leaving for next stop
      cumMin += Math.max(0, Number(stop.unloadingMin || 0));
      prevNode = currNode;
    }
  }

  let totalDistanceKm = 0;
  let totalTravelMin = 0;
  let weightedMissPenalty = 0;
  let prevNode = 0;
  const stopResults = [];

  for (let s = 0; s < k; s++) {
    const currNode = sequence[s];
    const stop = stops[currNode - 1];
    const legDist = matrix.distancesKm[prevNode][currNode];
    const legMin = rfMatrix[prevNode][currNode];
    totalDistanceKm += legDist;
    totalTravelMin += legMin;

    const sortedArr = Array.from(arrTimes[s]).sort((a, b) => a - b);
    const meanMin = sortedArr.reduce((sum, v) => sum + v, 0) / trials;
    const p95Min = sortedArr[Math.min(trials - 1, Math.floor(trials * 0.95))];
    const prob = Number(((onTimeCounts[s] / trials) * 100).toFixed(1));
    const weight = PRIORITY_WEIGHT[stop.priority] || 2.5;

    weightedMissPenalty += weight * (100 - prob) * 0.45;
    if (meanMin > deadlineOffsets[s]) {
      weightedMissPenalty += weight * Math.min(80, meanMin - deadlineOffsets[s]) * 1.4;
    }

    const predArrDate = new Date(departureTimeMs + meanMin * 60000);
    const p95ArrDate = new Date(departureTimeMs + p95Min * 60000);
    const deadlineMs = new Date(stop.deadlineIso).getTime();

    let status = 'On track';
    if (predArrDate.getTime() > deadlineMs) status = 'Delayed';
    else if (prob < 60) status = 'At risk';
    else if (prob < 80) status = 'At risk';

    stopResults.push({
      orderId: stop.orderId,
      nodeIdx: currNode,
      sequenceOrder: s + 1,
      destination: stop.destination.displayName || stop.destination.shortName,
      shortName: stop.destination.shortName || stop.destination.displayName,
      coordinates: { lat: stop.destination.lat, lon: stop.destination.lon },
      deadline: stop.deadlineIso,
      deadlineTime: stop.deadlineTime,
      priority: stop.priority,
      unloadingMin: stop.unloadingMin,
      legDistanceKm: Number(legDist.toFixed(2)),
      legTravelTimeMin: Number(legMin.toFixed(1)),
      predictedArrival: predArrDate.toISOString(),
      p95Arrival: p95ArrDate.toISOString(),
      arrivalProbability: prob,
      status,
    });

    prevNode = currNode;
  }

  if (returnToWarehouse && k > 0) {
    totalDistanceKm += matrix.distancesKm[prevNode][0];
    totalTravelMin += rfMatrix[prevNode][0];
  }

  const totalCost = weightedMissPenalty + 0.45 * totalTravelMin + 0.25 * totalDistanceKm;

  return {
    sequence,
    cost: Number(totalCost.toFixed(3)),
    totalDistanceKm: Number(totalDistanceKm.toFixed(2)),
    predictedTotalTimeMin: Number(totalTravelMin.toFixed(1)),
    stopResults,
  };
}

/**
 * Practical delivery-sequence heuristic:
 * 1. Deadline-priority greedy construction (earliest urgency weighted by High/Medium/Low).
 * 2. Local search improvement (pairwise swaps & adjacent relocations) keeping
 *    cumulative correlated Monte Carlo cost minimized.
 * Clearly labeled as a heuristic — does not claim global optimality.
 */
function optimizeSequenceHeuristic(params) {
  const n = params.stops.length;
  const indices = Array.from({ length: n }, (_, i) => i + 1);
  if (n <= 1) {
    return evaluateSequenceCumulative({ ...params, sequence: indices });
  }

  // Seed 1: priority + earliest deadline
  const byUrgency = [...indices].sort((a, b) => {
    const sa = params.stops[a - 1];
    const sb = params.stops[b - 1];
    const pa = PRIORITY_WEIGHT[sa.priority] || 2.5;
    const pb = PRIORITY_WEIGHT[sb.priority] || 2.5;
    const da = new Date(sa.deadlineIso).getTime();
    const db = new Date(sb.deadlineIso).getTime();
    return da - db || pb - pa;
  });

  // Seed 2: nearest neighbor from warehouse
  const nearestSeq = [];
  const remaining = new Set(indices);
  let curr = 0;
  while (remaining.size) {
    let bestNode = null;
    let bestD = Infinity;
    for (const r of remaining) {
      if (params.matrix.durationsMin[curr][r] < bestD) {
        bestD = params.matrix.durationsMin[curr][r];
        bestNode = r;
      }
    }
    nearestSeq.push(bestNode);
    remaining.delete(bestNode);
    curr = bestNode;
  }

  const evalSeed1 = evaluateSequenceCumulative({ ...params, sequence: byUrgency, trials: 1200 });
  const evalSeed2 = evaluateSequenceCumulative({ ...params, sequence: nearestSeq, trials: 1200 });
  let best = evalSeed1.cost <= evalSeed2.cost ? evalSeed1 : evalSeed2;

  // Local search: pairwise swaps (up to 3 improvement passes)
  for (let pass = 0; pass < 3; pass++) {
    let improved = false;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const candidate = [...best.sequence];
        [candidate[i], candidate[j]] = [candidate[j], candidate[i]];
        const ev = evaluateSequenceCumulative({ ...params, sequence: candidate, trials: 1000 });
        if (ev.cost + 0.5 < best.cost) {
          best = ev;
          improved = true;
        }
      }
    }
    if (!improved) break;
  }

  // Final high-precision evaluation (5,000 correlated cumulative trials per route)
  return evaluateSequenceCumulative({ ...params, sequence: best.sequence, trials: 5000 });
}

function buildSmartAlerts(stopResults, corridorContext, suggestedSequence, currentOrderIds) {
  const alerts = [];

  for (const s of stopResults) {
    if (s.status === 'Delayed') {
      alerts.push({
        severity: 'high',
        type: 'deadline',
        message: `Order ${s.orderId} (${s.shortName}) is projected to arrive past its ${s.deadlineTime} deadline.`,
      });
    } else if (s.status === 'At risk') {
      alerts.push({
        severity: 'moderate',
        type: 'deadline',
        message: `Order ${s.orderId} (${s.shortName}) has ${s.arrivalProbability}% on-time probability — deadline risk.`,
      });
    }
  }

  if (corridorContext.congestionRatio >= 0.5) {
    alerts.push({
      severity: 'high',
      type: 'traffic',
      message: `Severe/heavy live traffic congestion detected across the delivery corridor.`,
    });
  }
  if (corridorContext.hasRoadClosure) {
    alerts.push({
      severity: 'high',
      type: 'closure',
      message: `Active road or lane closure reported near the delivery area.`,
    });
  } else if (corridorContext.incidentCount > 0) {
    alerts.push({
      severity: 'moderate',
      type: 'incident',
      message: `${corridorContext.incidentCount} active traffic incident(s) detected near delivery roads.`,
    });
  }
  if (corridorContext.weatherSeverity >= 0.4) {
    alerts.push({
      severity: 'moderate',
      type: 'weather',
      message: `Adverse weather conditions (${corridorContext.weatherDescription}) may slow deliveries.`,
    });
  }

  if (
    Array.isArray(suggestedSequence) &&
    suggestedSequence.length > 1 &&
    suggestedSequence.join('|') !== currentOrderIds.join('|')
  ) {
    alerts.push({
      severity: 'info',
      type: 'sequence',
      message: `Alternative sequence (${suggestedSequence.join(' → ')}) may reduce deadline misses. Operator confirmation required to apply.`,
    });
  }

  return alerts;
}

export async function planOrRecalculateDeliveryTrip({
  startingLocation,
  stops, // [{ orderId, destination, deadlineTime, deadlineIso, priority, unloadingMin }]
  departureTimeIso = null,
  returnToWarehouse = false,
  manualOrderIds = null, // When provided, preserves operator's manual sequence!
}) {
  if (
    !startingLocation ||
    !isWithinIndia(Number(startingLocation.lat), Number(startingLocation.lon))
  ) {
    const err = new Error('Starting warehouse/pickup location must be within India.');
    err.statusCode = 400;
    throw err;
  }
  if (!Array.isArray(stops) || stops.length === 0) {
    const err = new Error('Please add at least one delivery destination.');
    err.statusCode = 400;
    throw err;
  }
  if (stops.length > 12) {
    const err = new Error('You can plan up to 12 delivery stops per trip.');
    err.statusCode = 400;
    throw err;
  }

  const departureDate = departureTimeIso ? new Date(departureTimeIso) : new Date();
  const departureTimeMs = departureDate.getTime();
  const istNow = getIndiaTimeParts(departureDate);

  const normalizedStops = stops.map((s, idx) => {
    const lat = Number(s.destination?.lat);
    const lon = Number(s.destination?.lon);
    if (!isWithinIndia(lat, lon)) {
      const err = new Error(
        `Delivery destination #${idx + 1} (${s.destination?.displayName || 'Unknown'}) must be within India.`
      );
      err.statusCode = 400;
      throw err;
    }
    const dlDate = resolveIndiaDeadlineDate(s.deadlineTime, s.deadlineIso);
    const priority = ['High', 'Medium', 'Low'].includes(s.priority) ? s.priority : 'Medium';
    return {
      orderId: String(s.orderId || `ORD-${100 + idx + 1}`).trim(),
      destination: {
        displayName: String(s.destination.displayName || s.destination.shortName || `Stop ${idx + 1}`),
        shortName: String(s.destination.shortName || s.destination.displayName || `Stop ${idx + 1}`),
        lat,
        lon,
      },
      deadlineIso: dlDate.toISOString(),
      deadlineTime:
        s.deadlineTime ||
        dlDate.toLocaleTimeString('en-IN', {
          timeZone: 'Asia/Kolkata',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }),
      priority,
      unloadingMin: Math.max(0, Math.min(120, Number(s.unloadingMin ?? 10))),
    };
  });

  const nodes = [
    {
      displayName: startingLocation.displayName || startingLocation.shortName,
      shortName: startingLocation.shortName || startingLocation.displayName,
      lat: Number(startingLocation.lat),
      lon: Number(startingLocation.lon),
    },
    ...normalizedStops.map((s) => s.destination),
  ];

  // 1. Real OSRM distance/duration matrix
  const matrix = await fetchOSRMMatrix(nodes);

  // 2. Real-time corridor enrichment (TomTom, OpenWeather, accident risk)
  const bounds = nodes.reduce(
    (acc, n) => ({
      minLat: Math.min(acc.minLat, n.lat),
      maxLat: Math.max(acc.maxLat, n.lat),
      minLon: Math.min(acc.minLon, n.lon),
      maxLon: Math.max(acc.maxLon, n.lon),
    }),
    { minLat: Infinity, maxLat: -Infinity, minLon: Infinity, maxLon: -Infinity }
  );
  const proxyRoute = [
    {
      routeId: 'delivery-corridor',
      distanceKm: Math.max(5, matrix.distancesKm[0][1] || 10),
      avgSpeedKmh: 40,
      maneuverCount: nodes.length * 4,
      geometry: { type: 'LineString', coordinates: nodes.map((n) => [n.lon, n.lat]) },
      bounds,
      samplePoints: [nodes[0], nodes[Math.floor(nodes.length / 2)], nodes[nodes.length - 1]],
    },
  ];
  const [trafficRes, weatherRes, accidentRes] = await Promise.all([
    enrichRoutesWithTomTom(proxyRoute),
    enrichRoutesWithWeather(proxyRoute),
    enrichRoutesWithAccidentRisk(proxyRoute, nodes[0], nodes[nodes.length - 1]),
  ]);

  const tr = trafficRes.byRouteId['delivery-corridor'];
  const wt = weatherRes.byRouteId['delivery-corridor'];
  const ac = accidentRes.byRouteId['delivery-corridor'];

  const corridorContext = {
    trafficLive: Boolean(tr.live),
    congestionRatio: tr.congestionRatio || 0,
    trafficSummary: tr.live ? tr.condition : 'Live traffic information unavailable.',
    incidentCount: tr.incidentCount || 0,
    majorIncidentCount: tr.majorIncidentCount || 0,
    hasRoadClosure: Boolean(tr.hasRoadClosure),
    weatherLive: Boolean(wt.live),
    weatherSeverity: wt.severity || 0,
    weatherDescription: wt.live ? wt.description : 'Live weather information unavailable.',
    visibilityKm: wt.visibilityKm || 10,
    precipitationMm: wt.precipitationMm || 0,
    accidentRisk: ac.riskScore || 0.2,
  };

  // 3. Random Forest predictions across every directed leg
  const { rfMatrix, stdMatrix } = await predictAllLegsWithRF({
    nodes,
    matrix,
    corridorContext,
    istNow,
  });

  const evalParams = {
    stops: normalizedStops,
    matrix,
    rfMatrix,
    stdMatrix,
    corridorContext,
    departureTimeMs,
    returnToWarehouse,
  };

  // 4. Optimize with heuristic OR evaluate the operator's exact manual sequence
  const optimizedResult = optimizeSequenceHeuristic(evalParams);
  let activeResult = optimizedResult;
  let suggestedSequence = [];

  if (Array.isArray(manualOrderIds) && manualOrderIds.length === normalizedStops.length) {
    const manualIndices = manualOrderIds
      .map((id) => normalizedStops.findIndex((s) => s.orderId === id) + 1)
      .filter((i) => i > 0);
    if (manualIndices.length === normalizedStops.length) {
      activeResult = evaluateSequenceCumulative({
        ...evalParams,
        sequence: manualIndices,
        trials: 5000,
      });
      if (optimizedResult.cost + 3 < activeResult.cost) {
        suggestedSequence = optimizedResult.stopResults.map((s) => s.orderId);
      }
    }
  }

  // 5. Fetch real continuous multi-stop OSRM route geometry
  const orderedNodes = [
    nodes[0],
    ...activeResult.sequence.map((idx) => nodes[idx]),
    ...(returnToWarehouse ? [nodes[0]] : []),
  ];
  const geo = await fetchMultiStopGeometry(orderedNodes);

  // Sync leg distances from exact OSRM continuous route geometry
  const stopsOut = activeResult.stopResults.map((s, idx) => ({
    ...s,
    legDistanceKm: geo.legs[idx]?.distanceKm ?? s.legDistanceKm,
  }));

  const currentOrderIds = stopsOut.map((s) => s.orderId);
  const alerts = buildSmartAlerts(stopsOut, corridorContext, suggestedSequence, currentOrderIds);

  return {
    startingLocation: nodes[0],
    departureTime: departureDate.toISOString(),
    returnToWarehouse,
    optimizedStopSequence: currentOrderIds,
    suggestedSequence,
    totalDistance: geo.distanceKm,
    predictedTotalTime: activeResult.predictedTotalTimeMin,
    routeGeometry: geo.geometry,
    trafficSummary: corridorContext.trafficSummary,
    weatherSummary: corridorContext.weatherLive
      ? `${corridorContext.weatherDescription}${wt.temperatureC !== null ? `, ${wt.temperatureC}°C` : ''}`
      : 'Live weather information unavailable.',
    alerts,
    stops: stopsOut,
    heuristicNote:
      'Sequence computed using a deadline-priority greedy heuristic with pairwise local improvement and cumulative correlated Monte Carlo simulation (not claimed as globally optimal).',
  };
}
