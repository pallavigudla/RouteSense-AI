/**
 * Real-time GPS turn-by-turn navigation calculation helpers.
 * Pure functions — zero simulated movement, safe to unit-test with recorded GPS traces.
 */

export function haversineMeters(lat1, lon1, lat2, lon2) {
  const toRad = (v) => (v * Math.PI) / 180;
  const R = 6371008.8;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function computeBearingDeg(lat1, lon1, lat2, lon2) {
  const toRad = (v) => (v * Math.PI) / 180;
  const toDeg = (v) => (v * 180) / Math.PI;
  const phi1 = toRad(lat1);
  const phi2 = toRad(lat2);
  const dLon = toRad(lon2 - lon1);
  const y = Math.sin(dLon) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

/**
 * Find the closest vertex index on `routeCoords` ([lat, lon][]) to a live GPS coordinate.
 */
export function findNearestPolylineVertex(lat, lon, routeCoords, minIndex = 0) {
  if (!Array.isArray(routeCoords) || !routeCoords.length) {
    return { index: 0, distanceMeters: Infinity };
  }
  const start = Math.max(0, Math.min(minIndex, routeCoords.length - 1));
  let bestIdx = start;
  let bestDist = Infinity;

  for (let i = start; i < routeCoords.length; i++) {
    const d = haversineMeters(lat, lon, routeCoords[i][0], routeCoords[i][1]);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return { index: bestIdx, distanceMeters: bestDist };
}

export function computePolylineDistanceMeters(fromIdx, toIdx, routeCoords) {
  if (!Array.isArray(routeCoords) || routeCoords.length < 2) return 0;
  const start = Math.max(0, Math.min(fromIdx, routeCoords.length - 1));
  const end = Math.max(start, Math.min(toIdx, routeCoords.length - 1));
  let total = 0;
  for (let i = start; i < end; i++) {
    total += haversineMeters(
      routeCoords[i][0],
      routeCoords[i][1],
      routeCoords[i + 1][0],
      routeCoords[i + 1][1]
    );
  }
  return total;
}

/**
 * Align each OSRM maneuver step onto its nearest vertex index along the selected route.
 * Keeps steps monotonically ordered along the route polyline.
 */
export function mapStepsToRouteVertices(steps = [], routeCoords = []) {
  if (!Array.isArray(steps) || !steps.length || !Array.isArray(routeCoords) || !routeCoords.length) {
    return [];
  }
  let searchFrom = 0;
  return steps.map((step, idx) => {
    const loc = step.location;
    let vertexIndex = idx === steps.length - 1 ? routeCoords.length - 1 : searchFrom;
    if (loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lon)) {
      const snapped = findNearestPolylineVertex(loc.lat, loc.lon, routeCoords, searchFrom);
      vertexIndex = snapped.index;
      searchFrom = snapped.index;
    }
    return {
      ...step,
      stepIndex: idx,
      vertexIndex,
    };
  });
}

/**
 * Select the upcoming maneuver based on the driver's matched route vertex index.
 * Advances past a maneuver only after the driver genuinely passes it.
 */
export function selectActiveManeuver(mappedSteps, currentVertexIdx, routeCoords) {
  if (!Array.isArray(mappedSteps) || !mappedSteps.length) {
    return { currentStep: null, nextStep: null, distanceToManeuverMeters: 0, passedCount: 0 };
  }

  // Skip step 0 ("depart") once moving past its location if there are more turns ahead
  let activeIdx = 0;
  for (let i = 0; i < mappedSteps.length; i++) {
    const s = mappedSteps[i];
    const distPastCheck =
      i < mappedSteps.length - 1 && currentVertexIdx > s.vertexIndex;
    const isInitialDepart = i === 0 && mappedSteps.length > 1 && currentVertexIdx >= s.vertexIndex;
    if (distPastCheck || isInitialDepart) {
      activeIdx = i + 1;
    } else {
      break;
    }
  }
  activeIdx = Math.min(activeIdx, mappedSteps.length - 1);

  const currentStep = mappedSteps[activeIdx];
  const nextStep = activeIdx + 1 < mappedSteps.length ? mappedSteps[activeIdx + 1] : null;
  const distanceToManeuverMeters = computePolylineDistanceMeters(
    currentVertexIdx,
    currentStep.vertexIndex,
    routeCoords
  );

  return {
    currentStep,
    nextStep,
    activeIdx,
    distanceToManeuverMeters,
    passedCount: activeIdx,
  };
}

/**
 * Format distance cleanly for the live maneuver instruction card.
 */
export function formatManeuverDistance(meters) {
  if (!Number.isFinite(meters) || meters < 15) return 'Now';
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)} km`;
  if (meters >= 100) return `${Math.round(meters / 10) * 10} m`;
  return `${Math.round(meters)} m`;
}

/**
 * Decide whether to issue a voice announcement at the current distance & speed.
 * Uses speed-appropriate thresholds and guarantees each (step, threshold) speaks only once.
 */
export function getVoiceAnnouncement({
  step,
  distanceMeters,
  speedMs = 0,
  announcedKeys,
  arrived = false,
}) {
  if (arrived) {
    const key = 'arrived';
    if (announcedKeys?.has(key)) return null;
    announcedKeys?.add(key);
    return 'You have arrived at your destination.';
  }
  if (!step || !step.instruction) return null;

  const isArriveStep = String(step.maneuverType || '').toLowerCase() === 'arrive';
  const cleanInstr = step.instruction.replace(/\.$/, '');
  const lowerInstr = cleanInstr.charAt(0).toLowerCase() + cleanInstr.slice(1);

  // Higher speeds get slightly wider alert windows so drivers have safe reaction time
  const fastRoad = Number(speedMs || 0) > 14; // > ~50 km/h
  const t500 = fastRoad ? 650 : 530;
  const t200 = fastRoad ? 260 : 220;
  const tNow = fastRoad ? 65 : 40;

  if (distanceMeters <= tNow) {
    const key = `${step.stepIndex}:now`;
    if (announcedKeys?.has(key)) return null;
    announcedKeys?.add(key);
    if (isArriveStep) return 'You have arrived at your destination.';
    return `${cleanInstr} now.`;
  }

  if (distanceMeters <= t200 && distanceMeters > tNow) {
    const key = `${step.stepIndex}:200`;
    if (announcedKeys?.has(key)) return null;
    announcedKeys?.add(key);
    return `In 200 metres, ${lowerInstr}.`;
  }

  if (distanceMeters <= t500 && distanceMeters > t200) {
    const key = `${step.stepIndex}:500`;
    if (announcedKeys?.has(key)) return null;
    announcedKeys?.add(key);
    return `In 500 metres, ${lowerInstr}.`;
  }

  return null;
}

/**
 * Robust off-route detection accounting for GPS accuracy.
 * Requires 3 consecutive genuinely off-route readings to ignore brief GPS glitches.
 */
export function evaluateOffRoute({
  distanceFromRouteMeters,
  accuracyMeters = 20,
  consecutiveOffRoute = 0,
}) {
  const safeAcc = Math.max(0, Math.min(Number(accuracyMeters) || 0, 120));
  // Ignore very noisy fixes (> 95 m accuracy) completely
  if (safeAcc > 95) {
    return { isOffRoute: false, consecutiveOffRoute, thresholdMeters: 150, ignoredNoisyFix: true };
  }
  const thresholdMeters = Math.max(70, safeAcc * 1.6);
  if (distanceFromRouteMeters > thresholdMeters) {
    const nextCount = consecutiveOffRoute + 1;
    return {
      isOffRoute: nextCount >= 3,
      consecutiveOffRoute: nextCount,
      thresholdMeters: Math.round(thresholdMeters),
      ignoredNoisyFix: false,
    };
  }
  return {
    isOffRoute: false,
    consecutiveOffRoute: 0,
    thresholdMeters: Math.round(thresholdMeters),
    ignoredNoisyFix: false,
  };
}

/**
 * Confirm destination arrival using BOTH GPS proximity and route completion progress.
 */
export function isDestinationArrived({
  distanceToDestMeters,
  accuracyMeters = 20,
  progressRatio = 0,
}) {
  const radius = Math.max(45, Math.min(Number(accuracyMeters) || 20, 45) + 15);
  return distanceToDestMeters <= radius && progressRatio >= 0.8;
}
