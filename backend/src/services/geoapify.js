import axios from 'axios';
import { config } from '../config/env.js';
import { isValidCoordinate, isWithinIndia } from './geo.js';

const GEOAPIFY_AUTOCOMPLETE_URL = 'https://api.geoapify.com/v1/geocode/autocomplete';
const GEOAPIFY_REVERSE_URL = 'https://api.geoapify.com/v1/geocode/reverse';

function buildSecondaryText(item) {
  const parts = [];
  const seen = new Set();

  const district = item.county || item.state_district || item.district || item.city || '';
  const state = item.state || '';
  const country = item.country || 'India';

  for (const raw of [district, state, country]) {
    const val = String(raw || '').trim();
    if (!val) continue;
    const norm = val.toLowerCase().replace(/\s+district$/, '');
    if (seen.has(norm)) continue;
    seen.add(norm);
    parts.push(val);
  }
  return parts.join(', ');
}

function normalizeGeoapifyItem(item, fallbackName = '') {
  const itemLat = Number(item.lat);
  const itemLon = Number(item.lon);
  if (!isValidCoordinate(itemLat, itemLon) || !isWithinIndia(itemLat, itemLon)) {
    return null;
  }

  const primaryText =
    item.name ||
    item.address_line1 ||
    item.city ||
    item.county ||
    item.formatted?.split(',')[0] ||
    fallbackName;

  const secondaryText = buildSecondaryText(item) || 'India';
  const formatted = item.formatted || `${primaryText}, ${secondaryText}`;

  return {
    placeId: item.place_id || `${itemLat.toFixed(5)}-${itemLon.toFixed(5)}`,
    primaryText: String(primaryText).trim(),
    secondaryText,
    shortName: String(primaryText).trim(),
    displayName: formatted,
    formattedAddress: formatted,
    district: String(item.county || item.state_district || item.city || '').trim(),
    state: String(item.state || '').trim(),
    country: 'India',
    countryCode: 'in',
    lat: itemLat,
    lon: itemLon,
  };
}

export function isGeoapifyConfigured() {
  return Boolean(config.geoapifyApiKey);
}

/**
 * Fetch up to 5 real-time Indian autocomplete suggestions using Geoapify Address Autocomplete API.
 * Prioritizes nearby locations when user GPS coordinates are available without restricting
 * results to Andhra Pradesh and Telangana alone.
 */
export async function autocompleteWithGeoapify({ query, lat, lon, limit = 5 }) {
  if (!config.geoapifyApiKey) {
    console.warn('[Geoapify] GEOAPIFY_API_KEY is not configured in backend/.env.');
    const err = new Error('Location search is unavailable right now.');
    err.statusCode = 503;
    err.code = 'GEOAPIFY_NOT_CONFIGURED';
    throw err;
  }

  const cleaned = String(query || '').trim();
  if (cleaned.length < 3) return [];

  const params = {
    text: cleaned,
    filter: 'countrycode:in',
    lang: 'en',
    limit: Math.min(Math.max(limit, 1), 5),
    format: 'json',
    apiKey: config.geoapifyApiKey,
  };

  // Prioritize nearby locations only when user GPS coordinates are provided
  if (Number.isFinite(lat) && Number.isFinite(lon) && isWithinIndia(lat, lon)) {
    params.bias = `proximity:${lon},${lat}`;
  }

  const { data } = await axios.get(GEOAPIFY_AUTOCOMPLETE_URL, {
    params,
    timeout: 7000,
  });

  const rawResults = Array.isArray(data?.results) ? data.results : [];

  return rawResults
    .map((item) => normalizeGeoapifyItem(item, cleaned))
    .filter(Boolean)
    .slice(0, limit);
}

/**
 * Reverse geocode [lat, lon] inside India using Geoapify.
 */
export async function reverseGeocodeGeoapify(lat, lon) {
  if (!config.geoapifyApiKey) {
    throw new Error('GEOAPIFY_NOT_CONFIGURED');
  }
  if (!isValidCoordinate(lat, lon) || !isWithinIndia(lat, lon)) {
    const err = new Error('Selected location is outside India.');
    err.statusCode = 400;
    throw err;
  }

  const { data } = await axios.get(GEOAPIFY_REVERSE_URL, {
    params: {
      lat,
      lon,
      lang: 'en',
      format: 'json',
      apiKey: config.geoapifyApiKey,
    },
    timeout: 7000,
  });

  const first = Array.isArray(data?.results) ? data.results[0] : null;
  if (!first) {
    const err = new Error('No address found for this location.');
    err.statusCode = 404;
    throw err;
  }

  const normalized = normalizeGeoapifyItem(first, 'Selected location');
  if (!normalized) {
    const err = new Error('Selected location is outside India.');
    err.statusCode = 400;
    throw err;
  }
  return normalized;
}
