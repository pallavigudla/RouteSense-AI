import axios from 'axios';
import { config } from '../config/env.js';
import { haversineKm, isWithinIndia } from './geo.js';

function minDistanceToPolylineKm(pointLat, pointLon, coords) {
  const step = Math.max(1, Math.floor(coords.length / 180));
  let best = Infinity;
  for (let i = 0; i < coords.length; i += step) {
    const [lon, lat] = coords[i];
    const d = haversineKm(pointLat, pointLon, lat, lon);
    if (d < best) best = d;
  }
  return best;
}

function congestionLabel(ratio) {
  if (ratio >= 0.65) return 'Severe congestion';
  if (ratio >= 0.4) return 'Heavy traffic';
  if (ratio >= 0.2) return 'Moderate traffic';
  return 'Light traffic';
}

function incidentCategoryName(code) {
  const map = {
    0: 'Traffic incident',
    1: 'Accident',
    2: 'Fog',
    3: 'Dangerous conditions',
    4: 'Rain',
    5: 'Slippery road',
    6: 'Traffic jam',
    7: 'Lane closed',
    8: 'Road closed',
    9: 'Road works',
    10: 'Strong winds',
    11: 'Flooding',
    14: 'Stalled vehicle',
  };
  return map[code] || 'Traffic incident';
}

function extractIncidentPoint(incident) {
  const g = incident.geometry;
  if (!g || !g.coordinates) return null;
  if (g.type === 'Point') return { lon: g.coordinates[0], lat: g.coordinates[1] };
  if (g.type === 'LineString' && g.coordinates.length) {
    const mid = g.coordinates[Math.floor(g.coordinates.length / 2)];
    return { lon: mid[0], lat: mid[1] };
  }
  if (g.type === 'MultiLineString' && g.coordinates[0]?.length) {
    const mid = g.coordinates[0][Math.floor(g.coordinates[0].length / 2)];
    return { lon: mid[0], lat: mid[1] };
  }
  return null;
}

function trafficSeverity(ratio) {
  if (ratio >= 0.55) return 'severe';
  if (ratio >= 0.25) return 'moderate';
  return 'low';
}

async function fetchFlowPoint(lat, lon) {
  if (!isWithinIndia(lat, lon)) return null;
  const url = 'https://api.tomtom.com/traffic/services/4/flowSegmentData/absolute/10/json';
  const { data } = await axios.get(url, {
    params: {
      key: config.tomtomApiKey,
      point: `${lat},${lon}`,
      unit: 'KMPH',
    },
    timeout: 8000,
  });
  const seg = data?.flowSegmentData;
  if (!seg) return null;
  const currentSpeed = Number(seg.currentSpeed || 0);
  const freeFlowSpeed = Number(seg.freeFlowSpeed || currentSpeed || 1);
  const congestionRatio = Math.max(0, Math.min(1, 1 - currentSpeed / Math.max(freeFlowSpeed, 1)));

  // Extract genuine TomTom road segment coordinates (only when provided by TomTom)
  const rawCoords = seg.coordinates?.coordinate;
  const coordinates = Array.isArray(rawCoords)
    ? rawCoords
        .filter((c) => Number.isFinite(Number(c?.latitude)) && Number.isFinite(Number(c?.longitude)))
        .map((c) => [Number(c.longitude), Number(c.latitude)])
    : [];

  return {
    currentSpeed,
    freeFlowSpeed,
    congestionRatio,
    severity: trafficSeverity(congestionRatio),
    roadClosure: Boolean(seg.roadClosure),
    coordinates,
  };
}

async function fetchAreaIncidents(bounds) {
  const pad = 0.04;
  const bbox = `${bounds.minLon - pad},${bounds.minLat - pad},${bounds.maxLon + pad},${bounds.maxLat + pad}`;
  const url = 'https://api.tomtom.com/traffic/services/5/incidentDetails';
  const { data } = await axios.get(url, {
    params: {
      key: config.tomtomApiKey,
      bbox,
      fields:
        '{incidents{type,geometry{type,coordinates},properties{id,iconCategory,magnitudeOfDelay,events{description,code},from,to,delay,roadNumbers}}}',
      language: 'en-GB',
    },
    timeout: 9000,
  });
  return Array.isArray(data?.incidents) ? data.incidents : [];
}

export async function enrichRoutesWithTomTom(routes) {
  if (!config.tomtomApiKey) {
    console.warn('[TomTom] TOMTOM_API_KEY not configured.');
    return {
      source: 'unavailable',
      live: false,
      note: 'TomTom API key not configured.',
      byRouteId: Object.fromEntries(
        routes.map((r) => [
          r.routeId,
          {
            live: false,
            incidentsLive: false,
            congestionRatio: 0,
            currentSpeedKmh: null,
            freeFlowSpeedKmh: null,
            condition: 'Live traffic information unavailable.',
            incidentSummary: 'Live accident alerts unavailable.',
            incidentCount: 0,
            majorIncidentCount: 0,
            hasRoadClosure: false,
            alerts: [],
            trafficSegments: [],
          },
        ])
      ),
    };
  }

  const overallBounds = routes.reduce(
    (acc, r) => ({
      minLat: Math.min(acc.minLat, r.bounds.minLat),
      maxLat: Math.max(acc.maxLat, r.bounds.maxLat),
      minLon: Math.min(acc.minLon, r.bounds.minLon),
      maxLon: Math.max(acc.maxLon, r.bounds.maxLon),
    }),
    { minLat: Infinity, maxLat: -Infinity, minLon: Infinity, maxLon: -Infinity }
  );

  let rawIncidents = [];
  let incidentFetchOk = false;
  try {
    rawIncidents = await fetchAreaIncidents(overallBounds);
    incidentFetchOk = true;
    console.log(`[TomTom] Retrieved ${rawIncidents.length} area incident records.`);
  } catch (err) {
    console.warn('[TomTom] Incidents fetch failed:', err.message);
  }

  const byRouteId = {};
  let anyLiveFlow = false;

  await Promise.all(
    routes.map(async (route) => {
      const indiaPoints = route.samplePoints.filter((pt) => isWithinIndia(pt.lat, pt.lon));
      const flowResults = await Promise.all(
        indiaPoints.map((pt) => fetchFlowPoint(pt.lat, pt.lon).catch(() => null))
      );
      const validFlows = flowResults.filter(Boolean);
      const hasFlow = validFlows.length > 0;
      if (hasFlow) anyLiveFlow = true;

      const avgCongestion = hasFlow
        ? validFlows.reduce((s, f) => s + f.congestionRatio, 0) / validFlows.length
        : 0;
      const avgCurrentSpeed = hasFlow
        ? Math.round(validFlows.reduce((s, f) => s + f.currentSpeed, 0) / validFlows.length)
        : null;
      const avgFreeFlow = hasFlow
        ? Math.round(validFlows.reduce((s, f) => s + f.freeFlowSpeed, 0) / validFlows.length)
        : null;
      const flowClosure = validFlows.some((f) => f.roadClosure);

      const matchedAlerts = [];
      const coords = route.geometry?.coordinates || [];

      if (incidentFetchOk) {
        for (const inc of rawIncidents) {
          const pt = extractIncidentPoint(inc);
          if (!pt || !isWithinIndia(pt.lat, pt.lon)) continue;
          const distKm = minDistanceToPolylineKm(pt.lat, pt.lon, coords);
          if (distKm <= 1.2) {
            const props = inc.properties || {};
            const iconCode = Number(props.iconCategory || 0);
            const magnitude = Number(props.magnitudeOfDelay || 0);
            const isClosure = iconCode === 8 || iconCode === 7;
            const desc = props.events?.[0]?.description || incidentCategoryName(iconCode);
            matchedAlerts.push({
              id: props.id || `${iconCode}-${pt.lat}-${pt.lon}`,
              category: incidentCategoryName(iconCode),
              description: desc,
              from: props.from || '',
              to: props.to || '',
              delayMin: props.delay ? Math.round(props.delay / 60) : 0,
              magnitude,
              isClosure,
              isAccident: iconCode === 1,
              location: pt,
              distanceFromRouteKm: Number(distKm.toFixed(2)),
            });
          }
        }
      }

      const majorCount = matchedAlerts.filter(
        (a) => a.magnitude >= 3 || a.isAccident || a.isClosure
      ).length;
      const hasRoadClosure = flowClosure || matchedAlerts.some((a) => a.isClosure);

      const trafficSegments = validFlows
        .filter((f) => Array.isArray(f.coordinates) && f.coordinates.length >= 2)
        .map((f) => ({
          coordinates: f.coordinates,
          congestionRatio: Number(f.congestionRatio.toFixed(3)),
          severity: f.severity,
          currentSpeedKmh: Math.round(f.currentSpeed),
          freeFlowSpeedKmh: Math.round(f.freeFlowSpeed),
        }));

      byRouteId[route.routeId] = {
        live: hasFlow,
        incidentsLive: incidentFetchOk,
        congestionRatio: Number(avgCongestion.toFixed(3)),
        currentSpeedKmh: avgCurrentSpeed,
        freeFlowSpeedKmh: avgFreeFlow,
        condition: hasFlow
          ? congestionLabel(avgCongestion)
          : 'Live traffic information unavailable.',
        incidentSummary: incidentFetchOk
          ? matchedAlerts.length
            ? `${matchedAlerts.length} active alert${matchedAlerts.length === 1 ? '' : 's'} along this route.`
            : 'No active incidents reported on this route.'
          : 'Live accident alerts unavailable.',
        incidentCount: matchedAlerts.length,
        majorIncidentCount: majorCount,
        hasRoadClosure,
        alerts: matchedAlerts.slice(0, 8),
        trafficSegments,
      };
    })
  );

  return {
    source: anyLiveFlow || incidentFetchOk ? 'tomtom-live' : 'tomtom-error',
    live: anyLiveFlow || incidentFetchOk,
    note:
      anyLiveFlow || incidentFetchOk
        ? 'Live traffic flow & incident data retrieved from TomTom.'
        : 'TomTom API request failed.',
    byRouteId,
  };
}
