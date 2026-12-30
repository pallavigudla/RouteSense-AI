const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

// Allow up to 135s on route/prediction requests so Render Free cold starts (up to 120s) complete cleanly.
const DEFAULT_REQUEST_TIMEOUT_MS = 30000;
const ROUTE_PREDICTION_TIMEOUT_MS = Math.max(
  30000,
  Number(import.meta.env.VITE_REQUEST_TIMEOUT_MS) || 135000
);

async function fetchWithTimeout(url, options = {}, timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS) {
  const controller = new AbortController();
  const externalSignal = options.signal;

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    if (externalSignal.aborted) {
      controller.abort();
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
    });
  } catch (err) {
    if (timedOut) {
      const timeoutErr = new Error(
        'Route prediction timed out while waiting for the server. Please try again.'
      );
      timeoutErr.status = 504;
      timeoutErr.code = 'REQUEST_TIMEOUT';
      throw timeoutErr;
    }
    throw err;
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

async function handleJson(res) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export async function autocompleteLocations(query, userLocation = null, signal = undefined) {
  if (!query || query.trim().length < 2) return [];
  const params = new URLSearchParams({ q: query.trim() });
  if (
    userLocation &&
    Number.isFinite(userLocation.lat) &&
    Number.isFinite(userLocation.lon)
  ) {
    params.set('lat', String(userLocation.lat));
    params.set('lon', String(userLocation.lon));
  }
  const res = await fetchWithTimeout(
    `${API_BASE}/api/locations/autocomplete?${params.toString()}`,
    { signal },
    DEFAULT_REQUEST_TIMEOUT_MS
  );
  const data = await handleJson(res);
  return data.results || [];
}

export async function searchLocations(query) {
  if (!query || query.trim().length < 2) return [];
  const res = await fetchWithTimeout(
    `${API_BASE}/api/locations/search?q=${encodeURIComponent(query.trim())}`,
    {},
    DEFAULT_REQUEST_TIMEOUT_MS
  );
  const data = await handleJson(res);
  return data.results || [];
}

export async function reverseGeocode(lat, lon) {
  const res = await fetchWithTimeout(
    `${API_BASE}/api/locations/reverse?lat=${lat}&lon=${lon}`,
    {},
    DEFAULT_REQUEST_TIMEOUT_MS
  );
  const data = await handleJson(res);
  return data.location;
}

export async function snapToNearestRoad(lat, lon) {
  const res = await fetchWithTimeout(
    `${API_BASE}/api/locations/nearest?lat=${lat}&lon=${lon}`,
    {},
    DEFAULT_REQUEST_TIMEOUT_MS
  );
  return handleJson(res);
}

export async function findRoutes(payload) {
  const res = await fetchWithTimeout(
    `${API_BASE}/api/routes/find`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    },
    ROUTE_PREDICTION_TIMEOUT_MS
  );
  return handleJson(res);
}

export async function rerankRoutes(routes, preference) {
  const res = await fetchWithTimeout(
    `${API_BASE}/api/routes/rank`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ routes, preference }),
    },
    DEFAULT_REQUEST_TIMEOUT_MS
  );
  return handleJson(res);
}
