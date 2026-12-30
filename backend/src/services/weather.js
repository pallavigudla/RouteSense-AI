import axios from 'axios';
import { config } from '../config/env.js';
import { isWithinIndia } from './geo.js';

function computeWeatherSeverity(main = '', precipMm = 0, visibilityKm = 10, windMs = 0) {
  const m = main.toLowerCase();
  let sev = 0.05;
  if (m.includes('thunderstorm') || m.includes('tornado') || m.includes('squall')) sev = 0.85;
  else if (m.includes('snow') || m.includes('blizzard')) sev = 0.72;
  else if (m.includes('rain') || m.includes('drizzle')) {
    sev = precipMm >= 10 ? 0.65 : precipMm >= 4 ? 0.45 : 0.28;
  } else if (m.includes('fog') || m.includes('mist') || m.includes('haze') || m.includes('smoke')) {
    sev = visibilityKm <= 1.5 ? 0.6 : 0.32;
  } else if (m.includes('cloud')) {
    sev = 0.08;
  } else if (m.includes('clear')) {
    sev = 0.0;
  }

  if (visibilityKm < 2) sev = Math.max(sev, 0.55);
  if (windMs > 12) sev = Math.min(1, sev + 0.15);
  return Number(Math.max(0, Math.min(1, sev)).toFixed(3));
}

async function fetchWeatherPoint(lat, lon) {
  if (!isWithinIndia(lat, lon)) {
    throw new Error('Weather sample coordinate is outside India.');
  }

  const { data } = await axios.get('https://api.openweathermap.org/data/2.5/weather', {
    params: {
      lat,
      lon,
      appid: config.openWeatherApiKey,
      units: 'metric',
      lang: 'en',
    },
    timeout: 8000,
  });

  const w = data.weather?.[0] || {};
  const rainMm = Number(data.rain?.['1h'] || (data.rain?.['3h'] ? data.rain['3h'] / 3 : 0));
  const snowMm = Number(data.snow?.['1h'] || (data.snow?.['3h'] ? data.snow['3h'] / 3 : 0));
  const precipMm = Number((rainMm + snowMm).toFixed(2));
  const visibilityKm = Number(((data.visibility ?? 10000) / 1000).toFixed(1));
  const windMs = Number(data.wind?.speed || 0);
  const severity = computeWeatherSeverity(w.main || '', precipMm, visibilityKm, windMs);

  return {
    condition: w.main || 'Unknown',
    description: w.description
      ? w.description.replace(/\b\w/g, (c) => c.toUpperCase())
      : w.main || 'Weather available',
    temperatureC: data.main?.temp !== undefined ? Math.round(data.main.temp) : null,
    humidityPct: data.main?.humidity ?? null,
    windSpeedKmh: Math.round(windMs * 3.6),
    visibilityKm,
    precipitationMm: precipMm,
    severity,
  };
}

export async function enrichRoutesWithWeather(routes) {
  if (!config.openWeatherApiKey) {
    console.warn('[OpenWeather] OPENWEATHER_API_KEY not configured.');
    return {
      source: 'unavailable',
      live: false,
      note: 'OpenWeather API key not configured.',
      byRouteId: Object.fromEntries(
        routes.map((r) => [
          r.routeId,
          {
            live: false,
            condition: 'Unavailable',
            description: 'Live weather information unavailable.',
            temperatureC: null,
            humidityPct: null,
            windSpeedKmh: null,
            visibilityKm: 10,
            precipitationMm: 0,
            severity: 0,
          },
        ])
      ),
    };
  }

  let anyLive = false;
  const byRouteId = {};

  await Promise.all(
    routes.map(async (route) => {
      const indiaPoints = route.samplePoints.filter((p) => isWithinIndia(p.lat, p.lon));
      const mid = indiaPoints[Math.floor(indiaPoints.length / 2)] || indiaPoints[0];
      if (!mid) {
        byRouteId[route.routeId] = {
          live: false,
          condition: 'Unavailable',
          description: 'Live weather information unavailable.',
          temperatureC: null,
          humidityPct: null,
          windSpeedKmh: null,
          visibilityKm: 10,
          precipitationMm: 0,
          severity: 0,
        };
        return;
      }

      try {
        const w = await fetchWeatherPoint(mid.lat, mid.lon);
        anyLive = true;
        byRouteId[route.routeId] = { live: true, ...w };
      } catch (err) {
        console.warn(`[OpenWeather] Failed for ${route.routeId}:`, err.message);
        byRouteId[route.routeId] = {
          live: false,
          condition: 'Unavailable',
          description: 'Live weather information unavailable.',
          temperatureC: null,
          humidityPct: null,
          windSpeedKmh: null,
          visibilityKm: 10,
          precipitationMm: 0,
          severity: 0,
        };
      }
    })
  );

  return {
    source: anyLive ? 'openweather-live' : 'openweather-error',
    live: anyLive,
    note: anyLive ? 'Live weather retrieved from OpenWeatherMap.' : 'OpenWeatherMap request failed.',
    byRouteId,
  };
}
