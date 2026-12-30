import axios from 'axios';
import { config } from '../config/env.js';
import { isDBConnected } from '../config/db.js';
import { HistoricalAccident } from '../models/HistoricalAccident.js';

function riskLabel(score) {
  if (score >= 0.65) return 'High';
  if (score >= 0.35) return 'Moderate';
  return 'Low';
}

function estimateRoadComplexityRisk(route) {
  const maneuverDensity = route.maneuverCount / Math.max(route.distanceKm, 0.5);
  const densityFactor = Math.min(1, maneuverDensity / 6.0);
  const speedFactor = route.avgSpeedKmh < 35 ? 0.25 : route.avgSpeedKmh < 55 ? 0.14 : 0.08;
  return Number(Math.max(0.08, Math.min(0.75, 0.1 + 0.32 * densityFactor + speedFactor)).toFixed(3));
}

function normalizeHint(h = '') {
  return String(h)
    .toLowerCase()
    .replace(/\s+district$/, '')
    .trim();
}

async function fetchFromDataGovIn(regionHints) {
  if (!config.dataGovInApiKey || !config.dataGovInResourceId) return null;

  const url = `https://api.data.gov.in/resource/${config.dataGovInResourceId}`;
  const { data } = await axios.get(url, {
    params: {
      'api-key': config.dataGovInApiKey,
      format: 'json',
      limit: 100,
    },
    timeout: 9000,
  });

  const records = Array.isArray(data?.records) ? data.records : [];
  if (!records.length) return null;

  const lowerHints = regionHints.map(normalizeHint).filter(Boolean);
  if (!lowerHints.length) return null;

  // Strictly match ONLY records belonging to the route's Indian state/district
  const matching = records.filter((rec) => {
    const text = JSON.stringify(rec).toLowerCase();
    return lowerHints.some((hint) => hint.length >= 3 && text.includes(hint));
  });

  if (!matching.length) {
    console.warn(`[AccidentData] No data.gov.in records matched state/district hints: ${lowerHints.join(', ')}`);
    return null;
  }

  let totalAccidents = 0;
  let count = 0;

  for (const rec of matching) {
    const numericVal = Object.entries(rec).find(
      ([k, v]) => /accident|total|case|number/i.test(k) && !Number.isNaN(Number(v))
    );
    if (numericVal) {
      totalAccidents += Number(numericVal[1]);
      count += 1;
    }
  }

  if (!count) return null;
  const avg = totalAccidents / count;
  const normalizedRisk = Number(
    Math.max(0.1, Math.min(0.92, Math.log10(avg + 10) / 5.2)).toFixed(3)
  );

  return {
    regionKey: lowerHints.join('|'),
    state: regionHints[0] || '',
    cityOrDistrict: regionHints[1] || '',
    totalAccidents: Math.round(totalAccidents),
    riskScore: normalizedRisk,
    matchedRecords: matching.length,
    source: 'data.gov.in',
  };
}

export async function enrichRoutesWithAccidentRisk(routes, origin, destination) {
  const regionHints = [
    origin.state,
    origin.district,
    destination.state,
    destination.district,
  ].filter(Boolean);
  const regionKey = regionHints.map(normalizeHint).filter(Boolean).join('|') || 'india';

  let external = null;
  let source = 'structural-baseline';
  let note = 'Using road-complexity baseline (historical state dataset not configured).';

  if (isDBConnected()) {
    try {
      const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const cached = await HistoricalAccident.findOne({
        regionKey,
        fetchedAt: { $gte: cutoff },
      }).lean();
      if (cached) {
        external = cached;
        source = 'data.gov.in-cache';
        note = 'Loaded state/district historical accident data from MongoDB cache.';
        console.log(`[AccidentData] Using cached records for ${regionKey}.`);
      }
    } catch (err) {
      console.warn('[AccidentData] Cache lookup failed:', err.message);
    }
  }

  if (!external && config.dataGovInApiKey && config.dataGovInResourceId) {
    try {
      external = await fetchFromDataGovIn(regionHints);
      if (external) {
        source = 'data.gov.in';
        note = `Matched ${external.matchedRecords} historical records for ${regionKey}.`;
        console.log(`[AccidentData] ${note}`);
        if (isDBConnected()) {
          HistoricalAccident.create({
            regionKey,
            state: external.state,
            cityOrDistrict: external.cityOrDistrict,
            totalAccidents: external.totalAccidents,
            riskScore: external.riskScore,
            source: 'data.gov.in',
            fetchedAt: new Date(),
          }).catch(() => {});
        }
      }
    } catch (err) {
      console.warn('[AccidentData] data.gov.in fetch failed:', err.message);
    }
  } else if (!external) {
    console.warn('[AccidentData] data.gov.in credentials not configured; using road-complexity risk.');
  }

  const byRouteId = Object.fromEntries(
    routes.map((route) => {
      const structural = estimateRoadComplexityRisk(route);
      const combinedScore = external
        ? Number(
            Math.max(0.05, Math.min(0.95, 0.55 * external.riskScore + 0.45 * structural)).toFixed(3)
          )
        : structural;

      return [
        route.routeId,
        {
          riskScore: combinedScore,
          riskLabel: external ? riskLabel(combinedScore) : 'Historical data unavailable',
          hasHistoricalData: Boolean(external),
          regionLabel: [origin.state, destination.state].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(' – ') || 'India',
          source,
          historicalTotalAccidents: external?.totalAccidents ?? null,
          roadComplexityScore: structural,
        },
      ];
    })
  );

  return {
    source,
    live: Boolean(external),
    note,
    byRouteId,
  };
}
