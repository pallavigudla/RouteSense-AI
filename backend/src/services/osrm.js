import axios from 'axios';
import { config } from '../config/env.js';
import {
  haversineKm,
  isWithinIndia,
  validateRouteDistanceSanity,
  validateRouteInsideIndia,
} from './geo.js';

const osrmHttp = axios.create({
  baseURL: config.osrmBaseUrl,
  timeout: 15000,
});

function isEnglishLatin(text = '') {
  if (!text || !text.trim()) return false;
  return /^[\x20-\x7E\u00C0-\u024F\u2013\u2014]+$/.test(text.trim());
}

function pickEnglishRoadLabel(step = {}) {
  const ref = String(step.ref || '').split(';')[0].trim();
  const name = String(step.name || '').trim();
  if (name && isEnglishLatin(name)) return name;
  if (ref && isEnglishLatin(ref)) return ref;
  return '';
}

function formatInstruction(step) {
  const m = step.maneuver || {};
  const type = String(m.type || 'continue').toLowerCase();
  const modifier = String(m.modifier || '').replace(/-/g, ' ').trim();
  const road = pickEnglishRoadLabel(step);
  const ontoRoad = road ? ` onto ${road}` : '';
  const onRoad = road ? ` on ${road}` : '';

  if (type === 'depart') return `Continue straight${onRoad}`;
  if (type === 'arrive') return 'Arrive at destination';
  if (type === 'roundabout' || type === 'rotary' || type === 'exit roundabout' || type === 'exit rotary') {
    if (m.exit) return `Enter roundabout and take exit ${m.exit}${ontoRoad}`;
    return `Enter roundabout${ontoRoad}`;
  }
  if (type === 'off ramp' || type === 'exit') {
    return `Take the exit${modifier ? ` ${modifier}` : ''}${ontoRoad}`;
  }
  if (type === 'on ramp') {
    return `Take the ramp${modifier ? ` ${modifier}` : ''}${ontoRoad}`;
  }
  if (type === 'merge') {
    return `Merge${ontoRoad || ' onto highway'}`;
  }
  if (type === 'fork') {
    if (modifier.includes('left')) return `Keep left${ontoRoad}`;
    if (modifier.includes('right')) return `Keep right${ontoRoad}`;
    return `Keep straight${ontoRoad}`;
  }
  if (modifier === 'uturn') return `Make a U-turn${ontoRoad}`;
  if (modifier === 'slight left') return `Slight left${ontoRoad}`;
  if (modifier === 'slight right') return `Slight right${ontoRoad}`;
  if (modifier === 'sharp left') return `Sharp left${ontoRoad}`;
  if (modifier === 'sharp right') return `Sharp right${ontoRoad}`;
  if (modifier === 'left') return `Turn left${ontoRoad}`;
  if (modifier === 'right') return `Turn right${ontoRoad}`;
  if (type === 'turn') return `Turn ${modifier || 'ahead'}${ontoRoad}`.trim();
  return `Continue straight${onRoad}`;
}

function computeBounds(coords) {
  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const [lon, lat] of coords) {
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
  }
  return { minLat, maxLat, minLon, maxLon };
}

function sampleRoutePoints(coords, count = 3) {
  if (!coords.length) return [];
  if (coords.length <= count) {
    return coords.map(([lon, lat]) => ({ lat, lon })).filter((p) => isWithinIndia(p.lat, p.lon));
  }
  const points = [];
  for (let i = 0; i < count; i++) {
    const idx = Math.round((i / (count - 1)) * (coords.length - 1));
    const [lon, lat] = coords[idx];
    if (isWithinIndia(lat, lon)) {
      points.push({ lat, lon });
    }
  }
  return points;
}

function summarizeCorridorName(route, index) {
  const rankedSteps = (route.legs || [])
    .flatMap((leg) => leg.steps || [])
    .filter((s) => (s.distance || 0) > 800 && (s.ref || s.name))
    .sort((a, b) => (b.distance || 0) - (a.distance || 0));

  for (const s of rankedSteps) {
    const ref = String(s.ref || '').split(';')[0].trim();
    const name = String(s.name || '').trim();
    const safeRef = ref && isEnglishLatin(ref) ? ref : '';
    const safeName = name && isEnglishLatin(name) ? name : '';

    if (safeRef && safeName && safeName.toLowerCase() !== safeRef.toLowerCase()) {
      return `Via ${safeRef} (${safeName})`;
    }
    if (safeRef) return `Via ${safeRef}`;
    if (safeName) return `Via ${safeName}`;
  }
  return `Route Option ${index + 1}`;
}

async function requestOSRM(origin, destination, alternatives = 3) {
  // OSRM requires longitude,latitude order strictly
  const path = `/route/v1/driving/${origin.lon},${origin.lat};${destination.lon},${destination.lat}`;
  const { data } = await osrmHttp.get(path, {
    params: {
      alternatives,
      overview: 'full',
      geometries: 'geojson',
      steps: true,
    },
  });

  if (!data || data.code !== 'Ok' || !Array.isArray(data.routes) || !data.routes.length) {
    return [];
  }
  return data.routes;
}

async function requestOSRMWithVia(origin, viaPoint, destination) {
  const path = `/route/v1/driving/${origin.lon},${origin.lat};${viaPoint.lon},${viaPoint.lat};${destination.lon},${destination.lat}`;
  const { data } = await osrmHttp.get(path, {
    params: {
      alternatives: false,
      overview: 'full',
      geometries: 'geojson',
      steps: true,
    },
  });
  if (!data || data.code !== 'Ok' || !Array.isArray(data.routes) || !data.routes.length) {
    return null;
  }
  return data.routes[0];
}

function samplePolylineVertices(coords, targetCount = 40) {
  if (!coords.length) return [];
  if (coords.length <= targetCount) return coords;
  const out = [];
  for (let i = 0; i < targetCount; i++) {
    const idx = Math.round((i / (targetCount - 1)) * (coords.length - 1));
    out.push(coords[idx]);
  }
  return out;
}

/**
 * Determine whether two route geometries represent the same corridor.
 * Checks vertex overlap within a distance-scaled tolerance so we never show
 * duplicate geometries or fake alternatives.
 */
function areRoutesDuplicate(routeA, routeB) {
  const distA = Number(((routeA.distance || 0) / 1000).toFixed(2));
  const distB = Number(((routeB.distance || 0) / 1000).toFixed(2));
  const coordsA = routeA.geometry?.coordinates || [];
  const coordsB = routeB.geometry?.coordinates || [];
  if (!coordsA.length || !coordsB.length) return true;

  const sampleA = samplePolylineVertices(coordsA, 36);
  const sampleB = samplePolylineVertices(coordsB, 36);
  const toleranceKm = Math.max(0.45, Math.min(2.5, Math.min(distA, distB) * 0.03));

  let matched = 0;
  for (const [lonA, latA] of sampleA) {
    for (const [lonB, latB] of sampleB) {
      if (haversineKm(latA, lonA, latB, lonB) <= toleranceKm) {
        matched += 1;
        break;
      }
    }
  }
  const overlapRatio = matched / sampleA.length;
  return overlapRatio >= 0.72;
}

function filterValidDomesticRoutes(rawRoutes, origin, destination) {
  const valid = [];
  const rejected = [];

  for (let idx = 0; idx < rawRoutes.length; idx++) {
    const route = rawRoutes[idx];
    const distanceKm = Number(((route.distance || 0) / 1000).toFixed(2));
    const indiaCheck = validateRouteInsideIndia(route.geometry);
    if (!indiaCheck.valid) {
      rejected.push({ idx, distanceKm, reason: indiaCheck.reason });
      console.warn(`[OSRM] Rejected route #${idx + 1}: ${indiaCheck.reason}`);
      continue;
    }

    const sanityCheck = validateRouteDistanceSanity(distanceKm, origin, destination);
    if (!sanityCheck.valid) {
      rejected.push({ idx, distanceKm, reason: sanityCheck.reason });
      console.warn(`[OSRM] Rejected suspicious route #${idx + 1}: ${sanityCheck.reason}`);
      continue;
    }

    valid.push({ route, distanceKm, sanityCheck });
  }

  return { valid, rejected };
}

function computeLateralWaypoints(origin, destination) {
  const straightKm = haversineKm(origin.lat, origin.lon, destination.lat, destination.lon);
  if (straightKm < 8) return [];

  const midLat = (origin.lat + destination.lat) / 2;
  const midLon = (origin.lon + destination.lon) / 2;
  const dLat = destination.lat - origin.lat;
  const dLon = destination.lon - origin.lon;
  const len = Math.hypot(dLat, dLon) || 1;

  // Perpendicular unit vector
  const perpLat = -dLon / len;
  const perpLon = dLat / len;

  // Gentle offset (~16% of straight-line span, capped to keep detours realistic)
  const offsetDeg = Math.min(0.42, Math.max(0.03, len * 0.16));

  return [
    { lat: midLat + perpLat * offsetDeg, lon: midLon + perpLon * offsetDeg },
    { lat: midLat - perpLat * offsetDeg, lon: midLon - perpLon * offsetDeg },
  ].filter((pt) => isWithinIndia(pt.lat, pt.lon));
}

export async function fetchOSRMRoutes(origin, destination) {
  if (!isWithinIndia(origin.lat, origin.lon)) {
    const err = new Error('Starting location must be within India.');
    err.statusCode = 400;
    throw err;
  }
  if (!isWithinIndia(destination.lat, destination.lon)) {
    const err = new Error('Destination must be within India.');
    err.statusCode = 400;
    throw err;
  }

  // Attempt 1: request up to 3 alternative routes directly from OSRM
  let rawRoutes = await requestOSRM(origin, destination, 3);
  let { valid, rejected } = filterValidDomesticRoutes(rawRoutes, origin, destination);

  // Attempt 2: retry primary route only if alternatives came back invalid/international
  if (!valid.length && rawRoutes.length) {
    console.warn('[OSRM] Retrying routing with primary route request (alternatives=false)...');
    rawRoutes = await requestOSRM(origin, destination, false);
    ({ valid, rejected } = filterValidDomesticRoutes(rawRoutes, origin, destination));
  }

  if (!valid.length) {
    console.error('[OSRM] No valid domestic routes found.', { origin, destination, rejected });
    const err = new Error(
      'No valid driving route within India could be found between these locations. Please verify your selected starting location and destination.'
    );
    err.statusCode = 422;
    throw err;
  }

  // Deduplicate primary candidates
  const uniqueRoutes = [];
  for (const item of valid) {
    if (!uniqueRoutes.some((u) => areRoutesDuplicate(u.route, item.route))) {
      uniqueRoutes.push(item);
    }
  }

  // If OSRM returned fewer than 3 distinct routes, probe genuine lateral Indian road waypoints
  if (uniqueRoutes.length < 3) {
    const primaryDist = uniqueRoutes[0].distanceKm;
    const viaCandidates = computeLateralWaypoints(origin, destination);

    const viaResults = await Promise.all(
      viaCandidates.map(async (rawPt) => {
        try {
          const snapped = await snapToNearestRoad(rawPt.lat, rawPt.lon);
          if (!snapped.snapped) return null;
          return await requestOSRMWithVia(origin, snapped, destination);
        } catch {
          return null;
        }
      })
    );

    for (const candidate of viaResults) {
      if (!candidate || uniqueRoutes.length >= 3) continue;
      const distKm = Number(((candidate.distance || 0) / 1000).toFixed(2));
      // Reject routes exiting India, unrealistic detours (>1.65x primary), or duplicates
      if (distKm > primaryDist * 1.65) continue;
      if (!validateRouteInsideIndia(candidate.geometry).valid) continue;
      if (!validateRouteDistanceSanity(distKm, origin, destination).valid) continue;
      if (uniqueRoutes.some((u) => areRoutesDuplicate(u.route, candidate))) continue;

      uniqueRoutes.push({ route: candidate, distanceKm: distKm });
    }
  }

  return uniqueRoutes.map(({ route, distanceKm }, idx) => {
    const coords = route.geometry?.coordinates || [];
    const steps = (route.legs || []).flatMap((leg) =>
      (leg.steps || []).map((step) => ({
        instruction: formatInstruction(step),
        roadName: pickEnglishRoadLabel(step),
        distanceMeters: Math.round(step.distance || 0),
        durationSec: Math.round(step.duration || 0),
        maneuverType: step.maneuver?.type || 'continue',
        modifier: step.maneuver?.modifier || '',
        exit: step.maneuver?.exit ?? null,
        location: step.maneuver?.location
          ? { lon: step.maneuver.location[0], lat: step.maneuver.location[1] }
          : null,
      }))
    );

    const baselineDurationMin = Number(((route.duration || 0) / 60).toFixed(1));
    const avgSpeedKmh =
      baselineDurationMin > 0
        ? Number((distanceKm / (baselineDurationMin / 60)).toFixed(1))
        : 45;

    return {
      routeId: `osrm-route-${idx + 1}`,
      routeIndex: idx,
      label: summarizeCorridorName(route, idx),
      distanceKm,
      baselineDurationMin,
      avgSpeedKmh,
      maneuverCount: steps.length,
      geometry: route.geometry,
      bounds: computeBounds(coords),
      samplePoints: sampleRoutePoints(coords, 3),
      steps,
    };
  });
}

/**
 * Snap a [lat, lon] coordinate to the nearest drivable Indian road using OSRM.
 */
export async function snapToNearestRoad(lat, lon) {
  if (!isWithinIndia(lat, lon)) {
    const err = new Error('Selected point must be located within India.');
    err.statusCode = 400;
    throw err;
  }

  const path = `/nearest/v1/driving/${lon},${lat}`;
  const { data } = await osrmHttp.get(path, {
    params: { number: 1 },
  });

  if (!data || data.code !== 'Ok' || !Array.isArray(data.waypoints) || !data.waypoints.length) {
    return { lat, lon, snapped: false, roadName: '', distanceMeters: 0 };
  }

  const wp = data.waypoints[0];
  const [snappedLon, snappedLat] = wp.location || [lon, lat];
  if (!isWithinIndia(snappedLat, snappedLon)) {
    return { lat, lon, snapped: false, roadName: '', distanceMeters: 0 };
  }

  const rawName = String(wp.name || '').trim();
  const roadName = rawName && isEnglishLatin(rawName) ? rawName : '';

  return {
    lat: Number(snappedLat),
    lon: Number(snappedLon),
    snapped: true,
    roadName,
    distanceMeters: Math.round(wp.distance || 0),
  };
}
