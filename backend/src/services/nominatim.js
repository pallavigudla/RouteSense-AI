import axios from 'axios';
import { config } from '../config/env.js';
import { isValidCoordinate, isWithinIndia, haversineKm } from './geo.js';

const nominatimHttp = axios.create({
  baseURL: config.nominatimBaseUrl,
  timeout: 10000,
  headers: {
    'User-Agent': config.nominatimUserAgent,
    Accept: 'application/json',
    'Accept-Language': 'en',
  },
});

const NEIGHBOR_STATES = new Set([
  'telangana',
  'tamil nadu',
  'karnataka',
  'odisha',
  'chhattisgarh',
]);

function pickEnglishName(item) {
  const nd = item.namedetails || {};
  const candidate =
    nd['name:en'] ||
    nd['int_name'] ||
    nd['official_name:en'] ||
    item.name ||
    item.address?.city ||
    item.address?.town ||
    item.address?.village ||
    item.address?.suburb ||
    item.display_name?.split(',')[0] ||
    '';
  return String(candidate).trim();
}

function cleanDistrict(addr = {}) {
  return String(
    addr.state_district ||
      addr.county ||
      addr.district ||
      addr.city_district ||
      ''
  ).trim();
}

function formatIndiaLabel({ shortName, district, state }) {
  const parts = [];
  const seen = new Set();

  for (const raw of [shortName, district, state, 'India']) {
    const val = String(raw || '').trim();
    if (!val) continue;
    const norm = val.toLowerCase().replace(/\s+district$/, '');
    // Deduplicate e.g. "Kakinada, Kakinada District" -> "Kakinada"
    if (seen.has(norm)) continue;
    seen.add(norm);
    parts.push(val);
  }
  return parts.join(', ');
}

function statePriorityScore(state = '') {
  const s = state.toLowerCase().trim();
  if (s === 'andhra pradesh') return 3;
  if (NEIGHBOR_STATES.has(s)) return 2;
  return 1;
}

function placeTypeScore(item) {
  const cls = String(item.class || '').toLowerCase();
  const type = String(item.type || '').toLowerCase();
  if (cls === 'boundary' && type === 'administrative') return 3;
  if (cls === 'place' && ['city', 'town', 'municipality'].includes(type)) return 3;
  if (cls === 'place' && ['village', 'suburb', 'neighbourhood', 'locality'].includes(type)) return 2;
  return 1;
}

function normalizeNominatimItem(item) {
  const lat = Number(item.lat);
  const lon = Number(item.lon);
  const addr = item.address || {};
  const countryCode = String(addr.country_code || '').toLowerCase();

  // Strictly enforce India-only results and coordinate bounds
  if (countryCode && countryCode !== 'in') return null;
  if (!isValidCoordinate(lat, lon) || !isWithinIndia(lat, lon)) return null;

  const shortName = pickEnglishName(item);
  const district = cleanDistrict(addr);
  const state = String(addr.state || '').trim();
  const formattedLabel = formatIndiaLabel({ shortName, district, state });

  return {
    placeId: item.place_id,
    displayName: formattedLabel,
    fullAddress: item.display_name || formattedLabel,
    shortName: shortName || formattedLabel.split(',')[0],
    district,
    state,
    country: 'India',
    countryCode: 'in',
    lat,
    lon,
    importance: Number(item.importance || 0),
    _priority: statePriorityScore(state),
    _typeScore: placeTypeScore(item),
  };
}

/**
 * Deduplicate near-identical Nominatim results (e.g., same city boundary + town node).
 */
function deduplicateResults(items) {
  const kept = [];
  for (const item of items) {
    const isDup = kept.some((existing) => {
      const sameLabel =
        existing.displayName.toLowerCase() === item.displayName.toLowerCase();
      const close = haversineKm(existing.lat, existing.lon, item.lat, item.lon) < 12;
      return sameLabel && close;
    });
    if (!isDup) kept.push(item);
  }
  return kept;
}

const SEARCH_CACHE_TTL_MS = 10 * 60 * 1000;
const searchCache = new Map();
let lastNominatimCallAt = 0;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function queryNominatimRaw(q, limit) {
  // Respect public Nominatim usage policy (gentle spacing to prevent HTTP 429)
  const elapsed = Date.now() - lastNominatimCallAt;
  if (elapsed < 350) {
    await sleep(350 - elapsed);
  }
  lastNominatimCallAt = Date.now();

  try {
    const { data } = await nominatimHttp.get('/search', {
      params: {
        q,
        format: 'jsonv2',
        countrycodes: 'in',
        'accept-language': 'en',
        addressdetails: 1,
        namedetails: 1,
        limit: Math.max(limit, 8),
      },
    });
    return Array.isArray(data) ? data : [];
  } catch (err) {
    const status = err.response?.status;
    if (status === 429 || status === 503) {
      await sleep(1100);
      lastNominatimCallAt = Date.now();
      const { data } = await nominatimHttp.get('/search', {
        params: {
          q,
          format: 'jsonv2',
          countrycodes: 'in',
          'accept-language': 'en',
          addressdetails: 1,
          namedetails: 1,
          limit: Math.max(limit, 8),
        },
      });
      return Array.isArray(data) ? data : [];
    }
    if (['ENOTFOUND', 'EAI_AGAIN', 'ECONNRESET', 'ETIMEDOUT'].includes(err.code)) {
      const netErr = new Error(
        `Cannot reach OpenStreetMap location search (${config.nominatimBaseUrl}). Check your internet connection or DNS settings and try again.`
      );
      netErr.statusCode = 503;
      throw netErr;
    }
    throw err;
  }
}

export async function searchLocations(query, limit = 6) {
  const cleaned = String(query || '').trim();
  if (!cleaned) return [];

  const cacheKey = `${cleaned.toLowerCase()}::${limit}`;
  const cached = searchCache.get(cacheKey);
  if (cached && Date.now() - cached.at < SEARCH_CACHE_TTL_MS) {
    return cached.results;
  }

  let raw = await queryNominatimRaw(cleaned, limit);

  // If a formatted label like "Vijayawada, NTR, Andhra Pradesh, India" misses, retry shorter query
  if (!raw.length && cleaned.includes(',')) {
    const parts = cleaned.split(',').map((p) => p.trim()).filter(Boolean);
    const shortQuery =
      parts.length >= 2 ? `${parts[0]}, ${parts[parts.length - 1]}` : parts[0];
    if (shortQuery && shortQuery.toLowerCase() !== cleaned.toLowerCase()) {
      raw = await queryNominatimRaw(shortQuery, limit);
    }
  }

  const normalized = raw.map(normalizeNominatimItem).filter(Boolean);

  if (!normalized.length) {
    console.warn(`[Nominatim] No valid Indian location matches for "${cleaned}" (raw=${raw.length}).`);
  }

  // Prioritize Andhra Pradesh first, then neighboring states, then settlement prominence & importance
  normalized.sort(
    (a, b) =>
      b._priority - a._priority ||
      b._typeScore - a._typeScore ||
      b.importance - a.importance
  );

  const results = deduplicateResults(normalized)
    .slice(0, limit)
    .map(({ _priority, _typeScore, importance, ...pub }) => pub);

  if (searchCache.size > 200) {
    const firstKey = searchCache.keys().next().value;
    searchCache.delete(firstKey);
  }
  searchCache.set(cacheKey, { at: Date.now(), results });
  return results;
}

/**
 * Resolve free-text location input within India.
 * Returns { location, candidates, needsConfirmation }.
 */
export async function resolveIndianLocation(query) {
  const candidates = await searchLocations(query, 6);
  if (!candidates.length) {
    const err = new Error(
      `Location "${query}" could not be found in India. Please enter a valid Indian city, town, or landmark.`
    );
    err.statusCode = 404;
    throw err;
  }

  // If the first candidate matches the exact typed label (case-insensitive) or only 1 distinct place exists, use it
  const qNorm = query.trim().toLowerCase();
  const top = candidates[0];
  const exactSinglePlaceMatch =
    candidates.length === 1 ||
    top.displayName.toLowerCase() === qNorm ||
    (candidates.every(
      (c) =>
        c.shortName.toLowerCase() === top.shortName.toLowerCase() &&
        c.state.toLowerCase() === top.state.toLowerCase()
    ));

  if (exactSinglePlaceMatch) {
    return { location: top, candidates, needsConfirmation: false };
  }

  // Check if multiple distinct cities/districts in different states/districts match
  const distinctLocations = candidates.filter((c, idx) => {
    if (idx === 0) return true;
    const sameStateAndShort =
      c.state.toLowerCase() === top.state.toLowerCase() &&
      c.shortName.toLowerCase() === top.shortName.toLowerCase();
    return !sameStateAndShort && haversineKm(top.lat, top.lon, c.lat, c.lon) > 25;
  });

  if (distinctLocations.length > 1) {
    // Only require explicit confirmation if the user query does NOT clearly specify the top state/district
    const mentionsTopState =
      top.state && qNorm.includes(top.state.toLowerCase());
    const mentionsTopDistrict =
      top.district &&
      qNorm.includes(top.district.toLowerCase().replace(/\s+district$/, ''));

    // Also allow clear, exact single-word major AP cities like Vijayawada/Guntur/Visakhapatnam/Hyderabad when no competing major city shares the name
    const competingSameName = distinctLocations
      .slice(1)
      .some((c) => c.shortName.toLowerCase() === top.shortName.toLowerCase());

    if (!mentionsTopState && !mentionsTopDistrict && competingSameName) {
      return {
        location: null,
        candidates: distinctLocations.slice(0, 5),
        needsConfirmation: true,
      };
    }
  }

  return { location: top, candidates, needsConfirmation: false };
}

export async function geocodeLocation(query) {
  const { location } = await resolveIndianLocation(query);
  if (!location) {
    const err = new Error(
      `Multiple locations in India match "${query}". Please select your intended location from the suggestions.`
    );
    err.statusCode = 409;
    throw err;
  }
  return location;
}

export async function reverseGeocode(lat, lon) {
  if (!isValidCoordinate(lat, lon) || !isWithinIndia(lat, lon)) {
    const err = new Error('Selected GPS location is outside India.');
    err.statusCode = 400;
    throw err;
  }

  const { data } = await nominatimHttp.get('/reverse', {
    params: {
      lat,
      lon,
      format: 'jsonv2',
      'accept-language': 'en',
      addressdetails: 1,
      namedetails: 1,
    },
  });

  const normalized = normalizeNominatimItem({ ...data, lat, lon });
  if (!normalized) {
    const err = new Error('Selected GPS location could not be verified within India.');
    err.statusCode = 400;
    throw err;
  }

  const { _priority, _typeScore, importance, ...pub } = normalized;
  return pub;
}
