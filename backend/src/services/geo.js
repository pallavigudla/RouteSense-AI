/**
 * Geographic validation and India-boundary utilities.
 *
 * Coordinate convention:
 * - Leaflet: [lat, lon]
 * - OSRM URL: lon,lat
 * - GeoJSON: [lon, lat]
 */

export function isValidCoordinate(lat, lon) {
  return (
    typeof lat === 'number' &&
    typeof lon === 'number' &&
    Number.isFinite(lat) &&
    Number.isFinite(lon) &&
    lat >= -90 &&
    lat <= 90 &&
    lon >= -180 &&
    lon <= 180
  );
}

/**
 * Haversine great-circle distance in kilometers between two [lat, lon] points.
 */
export function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = (v) => (v * Math.PI) / 180;
  const R = 6371.0088;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Polygon approximation of mainland India (vertices in [lon, lat] order).
 * Carefully excludes Pakistan (including M-5 Multan-Sukkur, Lahore, Karachi),
 * Afghanistan, China/Tibet, Nepal, Bhutan, Myanmar, and Sri Lanka.
 */
const INDIA_MAINLAND_POLYGON = [
  // Gujarat west coast & Rann of Kutch -> Rajasthan -> Punjab border
  [68.05, 23.62],
  [68.65, 24.30],
  [69.75, 24.58],
  [70.85, 24.62],
  [70.45, 25.35],
  [69.45, 26.85],
  [69.95, 27.60],
  [70.85, 27.95],
  [71.85, 28.05],
  [72.65, 28.55],
  [73.15, 29.18],
  [73.68, 29.88],
  [74.02, 30.35],
  [74.42, 30.92],
  [74.55, 31.65],
  [74.68, 32.15],
  [74.02, 32.85],
  // Jammu & Kashmir / Ladakh north
  [73.50, 34.05],
  [73.90, 35.10],
  [74.75, 36.15],
  [75.60, 36.95],
  [76.85, 35.95],
  [78.20, 35.65],
  [79.75, 34.70],
  [79.85, 33.40],
  [79.20, 32.25],
  [78.90, 31.25],
  // Uttarakhand -> Nepal border
  [80.20, 30.30],
  [80.40, 29.20],
  [80.95, 28.60],
  [82.10, 27.85],
  [83.60, 27.55],
  [85.20, 27.00],
  [86.90, 26.65],
  [88.15, 26.65],
  // Sikkim -> Bhutan -> Arunachal Pradesh
  [88.05, 27.65],
  [88.75, 28.15],
  [89.05, 27.15],
  [90.50, 26.85],
  [92.05, 27.00],
  [91.60, 27.85],
  [93.10, 28.45],
  [94.70, 29.15],
  [96.20, 29.35],
  [97.45, 28.25],
  [97.25, 27.15],
  // Nagaland -> Manipur -> Mizoram -> Tripura -> Meghalaya
  [95.40, 26.80],
  [94.90, 25.50],
  [94.35, 24.15],
  [93.35, 23.80],
  [93.15, 22.05],
  [92.35, 22.25],
  [92.10, 23.60],
  [91.20, 23.00],
  [91.15, 24.05],
  [92.35, 24.95],
  [91.60, 25.25],
  [89.85, 25.35],
  [89.65, 26.35],
  // West Bengal border around Bangladesh
  [88.95, 26.45],
  [88.15, 25.45],
  [88.75, 24.45],
  [88.65, 23.25],
  [89.15, 21.55],
  // East coast (Odisha -> Andhra Pradesh -> Tamil Nadu -> Kanyakumari)
  [87.25, 21.35],
  [85.20, 19.30],
  [83.45, 17.55],
  [82.55, 16.70],
  [81.15, 15.65],
  [80.45, 14.30],
  [80.50, 13.00],
  [80.05, 10.25],
  [79.25, 9.10],
  [78.25, 8.20],
  [77.50, 7.95],
  // West coast (Kerala -> Karnataka -> Goa -> Maharashtra -> Gujarat)
  [76.45, 8.85],
  [75.40, 11.40],
  [74.20, 13.85],
  [73.35, 15.65],
  [72.65, 18.80],
  [72.45, 20.65],
  [70.85, 20.55],
  [68.85, 22.05],
  [68.05, 22.75],
  [68.05, 23.62],
];

// Andaman & Nicobar and Lakshadweep island boxes (exclude Sri Lanka & Maldives)
const INDIA_ISLAND_BOXES = [
  { minLat: 6.7, maxLat: 13.8, minLon: 92.1, maxLon: 94.1 }, // Andaman & Nicobar
  { minLat: 8.2, maxLat: 12.4, minLon: 71.6, maxLon: 74.1 }, // Lakshadweep
];

function pointInPolygon(lon, lat, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i][0];
    const yi = polygon[i][1];
    const xj = polygon[j][0];
    const yj = polygon[j][1];

    const intersect =
      yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function isWithinIndia(lat, lon) {
  if (!isValidCoordinate(lat, lon)) return false;
  if (pointInPolygon(lon, lat, INDIA_MAINLAND_POLYGON)) return true;
  return INDIA_ISLAND_BOXES.some(
    (b) => lat >= b.minLat && lat <= b.maxLat && lon >= b.minLon && lon <= b.maxLon
  );
}

/**
 * Validate every sampled point along a GeoJSON LineString geometry ([lon, lat])
 * stays strictly within India's geographic boundaries.
 */
export function validateRouteInsideIndia(geometry) {
  const coords = geometry?.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) {
    return { valid: false, reason: 'Route geometry is empty or malformed.' };
  }

  // Sample densely (~120 evenly spaced points + always check first, last, and every step)
  const stride = Math.max(1, Math.floor(coords.length / 120));
  for (let i = 0; i < coords.length; i += stride) {
    const [lon, lat] = coords[i];
    if (!isWithinIndia(lat, lon)) {
      return {
        valid: false,
        reason: `Route exits India near (${lat.toFixed(4)}, ${lon.toFixed(4)}).`,
        offendingPoint: { lat, lon },
      };
    }
  }

  // Check final coordinate explicitly
  const [lastLon, lastLat] = coords[coords.length - 1];
  if (!isWithinIndia(lastLat, lastLon)) {
    return {
      valid: false,
      reason: `Route destination exits India near (${lastLat.toFixed(4)}, ${lastLon.toFixed(4)}).`,
      offendingPoint: { lat: lastLat, lon: lastLon },
    };
  }

  return { valid: true };
}

/**
 * Check whether route distance is reasonable relative to the straight-line
 * Haversine distance between origin and destination.
 */
export function validateRouteDistanceSanity(routeDistanceKm, origin, destination) {
  const straightKm = haversineKm(origin.lat, origin.lon, destination.lat, destination.lon);
  if (straightKm < 0.2) {
    return { valid: routeDistanceKm <= 10, straightKm, detourRatio: routeDistanceKm / Math.max(straightKm, 0.1) };
  }

  const ratio = routeDistanceKm / straightKm;
  const maxAllowedRatio = straightKm > 80 ? 2.4 : straightKm > 20 ? 2.9 : 4.2;

  if (routeDistanceKm > 3800 && straightKm < 2500) {
    return {
      valid: false,
      straightKm: Number(straightKm.toFixed(1)),
      detourRatio: Number(ratio.toFixed(2)),
      reason: `Abnormal route distance (${routeDistanceKm.toFixed(0)} km vs ${straightKm.toFixed(0)} km straight-line).`,
    };
  }

  if (ratio > maxAllowedRatio) {
    return {
      valid: false,
      straightKm: Number(straightKm.toFixed(1)),
      detourRatio: Number(ratio.toFixed(2)),
      reason: `Suspiciously long detour (${routeDistanceKm.toFixed(1)} km vs ${straightKm.toFixed(1)} km straight-line, ${ratio.toFixed(1)}x ratio).`,
    };
  }

  return {
    valid: true,
    straightKm: Number(straightKm.toFixed(1)),
    detourRatio: Number(ratio.toFixed(2)),
  };
}
