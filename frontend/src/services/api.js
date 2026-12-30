const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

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
  const res = await fetch(`${API_BASE}/api/locations/autocomplete?${params.toString()}`, {
    signal,
  });
  const data = await handleJson(res);
  return data.results || [];
}

export async function searchLocations(query) {
  if (!query || query.trim().length < 2) return [];
  const res = await fetch(`${API_BASE}/api/locations/search?q=${encodeURIComponent(query.trim())}`);
  const data = await handleJson(res);
  return data.results || [];
}

export async function reverseGeocode(lat, lon) {
  const res = await fetch(`${API_BASE}/api/locations/reverse?lat=${lat}&lon=${lon}`);
  const data = await handleJson(res);
  return data.location;
}

export async function snapToNearestRoad(lat, lon) {
  const res = await fetch(`${API_BASE}/api/locations/nearest?lat=${lat}&lon=${lon}`);
  return handleJson(res);
}

export async function findRoutes(payload) {
  const res = await fetch(`${API_BASE}/api/routes/find`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJson(res);
}

export async function rerankRoutes(routes, preference) {
  const res = await fetch(`${API_BASE}/api/routes/rank`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ routes, preference }),
  });
  return handleJson(res);
}
