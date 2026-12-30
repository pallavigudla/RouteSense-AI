export function formatDuration(minutes) {
  if (minutes === null || minutes === undefined || Number.isNaN(Number(minutes))) return '—';
  const total = Math.round(Number(minutes));
  if (total < 60) return `${total} min`;
  const hrs = Math.floor(total / 60);
  const mins = total % 60;
  return mins === 0 ? `${hrs} hr` : `${hrs} hr ${mins} min`;
}

export function formatTravelRange(minMinutes, maxMinutes) {
  if (
    minMinutes === null ||
    minMinutes === undefined ||
    maxMinutes === null ||
    maxMinutes === undefined
  ) {
    return '—';
  }
  const low = Math.round(Number(minMinutes));
  const high = Math.max(low, Math.round(Number(maxMinutes)));
  if (low === high) return formatDuration(low);
  if (high < 60) return `${low}–${high} min`;
  return `${formatDuration(low)} – ${formatDuration(high)}`;
}

export function formatDistance(km) {
  if (km === null || km === undefined || Number.isNaN(Number(km))) return '—';
  return `${Number(km).toLocaleString('en-IN', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })} km`;
}

export function formatMeters(meters) {
  if (!meters || meters < 10) return 'Now';
  if (meters >= 1000) return `${(meters / 1000).toFixed(1)} km`;
  return `${Math.round(meters)} m`;
}

function indiaDateKey(date) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function formatArrivalTime(isoString) {
  if (!isoString) return '—';
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '—';
  const now = new Date();
  const sameDay = indiaDateKey(d) === indiaDateKey(now);

  const timeStr = d.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  if (sameDay) return `${timeStr} IST`;
  const dateStr = d.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
  });
  return `${timeStr} (${dateStr})`;
}

export function formatDeadlineLabel(timeStr) {
  if (!timeStr || !/^\d{2}:\d{2}$/.test(timeStr)) return '';
  const [h, m] = timeStr.split(':').map(Number);
  const now = new Date();
  const todayStr = indiaDateKey(now);
  const target = new Date(
    `${todayStr}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+05:30`
  );
  const isTomorrow = target.getTime() <= now.getTime() + 60 * 1000;
  return isTomorrow ? 'Tomorrow (IST)' : 'Today (IST)';
}

export function defaultDeadlineTime(offsetMinutes = 90) {
  const future = new Date(Date.now() + offsetMinutes * 60 * 1000);
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    })
      .formatToParts(future)
      .map((p) => [p.type, p.value])
  );
  const hh = String(Number(parts.hour) % 24).padStart(2, '0');
  const mm = String(Math.floor(Number(parts.minute) / 5) * 5).padStart(2, '0');
  return `${hh}:${mm}`;
}

export function preferenceDisplayName(pref) {
  if (pref === 'fastest') return 'Fastest Route';
  if (pref === 'shortest') return 'Shortest Route';
  if (pref === 'reliable') return 'Most Reliable Route';
  return 'Route Preference';
}

/**
 * Build the official OpenStreetMap directions URL using actual start and
 * destination coordinates (never hardcoded).
 * Accepts { lat, lon } objects or falls back to GeoJSON LineString endpoints ([lon, lat]).
 */
export function buildOsmDirectionsUrl(origin, destination, geometry = null) {
  const coords = geometry?.coordinates;
  const startLat = Number.isFinite(Number(origin?.lat))
    ? Number(origin.lat)
    : Array.isArray(coords) && coords.length >= 2
    ? Number(coords[0][1])
    : NaN;
  const startLon = Number.isFinite(Number(origin?.lon))
    ? Number(origin.lon)
    : Array.isArray(coords) && coords.length >= 2
    ? Number(coords[0][0])
    : NaN;
  const destLat = Number.isFinite(Number(destination?.lat))
    ? Number(destination.lat)
    : Array.isArray(coords) && coords.length >= 2
    ? Number(coords[coords.length - 1][1])
    : NaN;
  const destLon = Number.isFinite(Number(destination?.lon))
    ? Number(destination.lon)
    : Array.isArray(coords) && coords.length >= 2
    ? Number(coords[coords.length - 1][0])
    : NaN;

  if (
    !Number.isFinite(startLat) ||
    !Number.isFinite(startLon) ||
    !Number.isFinite(destLat) ||
    !Number.isFinite(destLon)
  ) {
    return null;
  }

  return `https://www.openstreetmap.org/directions?engine=fossgis_osrm_car&route=${startLat}%2C${startLon}%3B${destLat}%2C${destLon}`;
}
