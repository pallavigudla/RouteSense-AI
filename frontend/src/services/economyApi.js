const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
const TOKEN_KEY = 'routesense_session_token';
const PREDICTION_TIMEOUT_MS = Math.max(
  30000,
  Number(import.meta.env.VITE_REQUEST_TIMEOUT_MS) || 135000
);

async function fetchWithTimeout(url, options = {}, timeoutMs = PREDICTION_TIMEOUT_MS) {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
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
  }
}

export function getStoredToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setStoredToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

async function ecoFetch(path, options = {}) {
  const token = getStoredToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetchWithTimeout(`${API_BASE}/api/economy${path}`, {
    ...options,
    credentials: 'include',
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

async function apiJson(url, options = {}) {
  const token = getStoredToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API_BASE}${url}`, {
    ...options,
    credentials: 'include',
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const authRegister = (payload) =>
  apiJson('/api/auth/register', { method: 'POST', body: JSON.stringify(payload) });
export const authLogin = (payload) =>
  apiJson('/api/auth/login', { method: 'POST', body: JSON.stringify(payload) });
export const authLogout = () => apiJson('/api/auth/logout', { method: 'POST' });
export const authMe = () => apiJson('/api/auth/me');
export const authForgotPassword = (email) =>
  apiJson('/api/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) });
export const authResetPassword = (payload) =>
  apiJson('/api/auth/reset-password', { method: 'POST', body: JSON.stringify(payload) });

export const fetchUserProfile = () => apiJson('/api/user/profile');
export const updateUserProfile = (payload) =>
  apiJson('/api/user/profile', { method: 'PATCH', body: JSON.stringify(payload) });
export const fetchUserSubscription = () => apiJson('/api/user/subscription');
export const fetchUserHistory = () => apiJson('/api/user/history');
export const saveUserRouteHistory = (payload) =>
  apiJson('/api/user/history', { method: 'POST', body: JSON.stringify(payload) });
export const fetchUserDeliveries = () => apiJson('/api/user/deliveries');
export const fetchUserPayments = () => apiJson('/api/user/payments');

export const getPlans = () => ecoFetch('/plans');
export const registerUser = (payload) =>
  ecoFetch('/auth/register', { method: 'POST', body: JSON.stringify(payload) });
export const loginUser = (payload) =>
  ecoFetch('/auth/login', { method: 'POST', body: JSON.stringify(payload) });
export const getCurrentUser = () => ecoFetch('/auth/me');

export const submitManualPayment = (payload) =>
  ecoFetch('/payments/submit', { method: 'POST', body: JSON.stringify(payload) });
export const fetchMyPaymentRequests = () => ecoFetch('/payments/my-requests');

export const fetchSavedRoutes = () => ecoFetch('/saved-routes');
export const saveFavouriteRoute = (payload) =>
  ecoFetch('/saved-routes', { method: 'POST', body: JSON.stringify(payload) });
export const removeSavedRoute = (id) =>
  ecoFetch(`/saved-routes/${encodeURIComponent(id)}`, { method: 'DELETE' });

export const fetchTravelHistory = () => ecoFetch('/travel-history');
export const logJourney = (payload) =>
  ecoFetch('/travel-history', { method: 'POST', body: JSON.stringify(payload) });
export const fetchAnalytics = () => ecoFetch('/analytics');
export const getDepartureRecommendation = (payload) =>
  ecoFetch('/departure-recommendation', { method: 'POST', body: JSON.stringify(payload) });
export const refreshJourneyReliability = (payload) =>
  ecoFetch('/refresh-reliability', { method: 'POST', body: JSON.stringify(payload) });

export async function downloadJourneyReportCsv() {
  const token = getStoredToken();
  const res = await fetch(`${API_BASE}/api/economy/journey-reports/export.csv`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || 'Could not export journey report.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'routesense-journey-report.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function deliveryFetch(path, options = {}) {
  const token = getStoredToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetchWithTimeout(`${API_BASE}/api/delivery${path}`, {
    ...options,
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

export const fetchDeliveryTrips = () => deliveryFetch('/trips');
export const planDeliveryTrip = (payload) =>
  deliveryFetch('/trips/plan', { method: 'POST', body: JSON.stringify(payload) });
export const reorderDeliveryTrip = (tripId, orderedOrderIds) =>
  deliveryFetch(`/trips/${encodeURIComponent(tripId)}/reorder`, {
    method: 'POST',
    body: JSON.stringify({ orderedOrderIds }),
  });
export const markStopDelivered = (tripId, orderId) =>
  deliveryFetch(
    `/trips/${encodeURIComponent(tripId)}/stops/${encodeURIComponent(orderId)}/deliver`,
    { method: 'POST' }
  );
export const fetchDeliveryAnalytics = () => deliveryFetch('/analytics');

export async function downloadDeliveryTripCsv(tripId) {
  const token = getStoredToken();
  const res = await fetch(
    `${API_BASE}/api/delivery/trips/${encodeURIComponent(tripId)}/export.csv`,
    { headers: token ? { Authorization: `Bearer ${token}` } : {} }
  );
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || 'Could not export delivery CSV report.');
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `routesense-delivery-${tripId}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
