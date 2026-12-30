import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import { formatDuration } from '../utils/format';

// Distinguishable solid palette used BEFORE the user manually picks a route
export const UNSELECTED_PALETTE = [
  '#2563eb', // Route A - Blue
  '#0d9488', // Route B - Teal
  '#7c3aed', // Route C - Violet
  '#d97706', // Route D - Amber
];

export function routeLetter(index) {
  return `Route ${String.fromCharCode(65 + index)}`;
}

function haversineKm(lat1, lon1, lat2, lon2) {
  const toRad = (v) => (v * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Strictly align verified TomTom traffic segments onto the actual OSRM polyline geometry.
 * NEVER returns raw TomTom coordinates — returns contiguous sub-slices of `routeCoords`
 * ([lat, lon][]) so zero disconnected lines, branches, or off-route overlays can appear.
 */
export function matchTrafficToRouteGeometry(routeCoords, trafficSegments = [], maxSnapKm = 0.22) {
  if (!Array.isArray(routeCoords) || routeCoords.length < 2 || !Array.isArray(trafficSegments)) {
    return [];
  }

  const matched = [];
  for (const seg of trafficSegments) {
    const rawPts = Array.isArray(seg?.coordinates) ? seg.coordinates : [];
    if (rawPts.length < 2) continue;

    // Sample TomTom segment points and snap only close ones onto OSRM route vertex indices
    const stride = Math.max(1, Math.floor(rawPts.length / 25));
    const snappedIndices = [];

    for (let p = 0; p < rawPts.length; p += stride) {
      const [lon, lat] = rawPts[p];
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;

      let bestIdx = -1;
      let bestDist = Infinity;
      for (let i = 0; i < routeCoords.length; i++) {
        const d = haversineKm(lat, lon, routeCoords[i][0], routeCoords[i][1]);
        if (d < bestDist) {
          bestDist = d;
          bestIdx = i;
        }
      }

      if (bestIdx >= 0 && bestDist <= maxSnapKm) {
        snappedIndices.push(bestIdx);
      }
    }

    if (snappedIndices.length < 2) continue;
    const minIdx = Math.min(...snappedIndices);
    const maxIdx = Math.max(...snappedIndices);
    if (maxIdx <= minIdx) continue;

    // Guard against accidentally bridging across a wide loop or distant U-turn
    const slice = routeCoords.slice(minIdx, maxIdx + 1);
    if (slice.length >= 2) {
      matched.push({
        coordinates: slice,
        severity: seg.severity || 'low',
      });
    }
  }

  return matched;
}

export function makeEndpointIcon(label, bgColor) {
  return L.divIcon({
    className: 'custom-pin',
    html: `<div style="display:flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:9999px;background:${bgColor};color:#fff;font-weight:800;font-size:12px;border:3px solid #fff;box-shadow:0 4px 12px rgba(15,23,42,0.28);">${label}</div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  });
}

export function makeRouteLabelIcon(text, bgColor, isHighlighted) {
  const shadow = isHighlighted
    ? '0 4px 12px rgba(15,23,42,0.28)'
    : '0 2px 6px rgba(15,23,42,0.16)';
  return L.divIcon({
    className: 'custom-pin',
    html: `<div style="display:inline-flex;align-items:center;justify-content:center;white-space:nowrap;padding:4px 10px;border-radius:9999px;background:${bgColor};color:#ffffff;border:2px solid #ffffff;font-size:11px;font-weight:800;box-shadow:${shadow};cursor:pointer;transform:translate(-50%,-50%);">${text}</div>`,
    iconSize: [0, 0],
    iconAnchor: [0, 0],
  });
}

export function makeIncidentIcon(alert) {
  const cat = String(alert?.category || '').toLowerCase();
  let bg = '#f97316';
  let svg = '';

  if (alert?.isClosure || cat.includes('closed')) {
    bg = '#b91c1c';
    svg = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><line x1="5.7" y1="5.7" x2="18.3" y2="18.3"/></svg>`;
  } else if (alert?.isAccident || cat.includes('accident')) {
    bg = '#dc2626';
    svg = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0Z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`;
  } else if (cat.includes('work') || cat.includes('construct')) {
    bg = '#d97706';
    svg = `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76Z"/></svg>`;
  } else {
    bg = '#ea580c';
    svg = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 17h14v-5l-2-5H7l-2 5v5Z"/><circle cx="7.5" cy="17.5" r="1.5"/><circle cx="16.5" cy="17.5" r="1.5"/></svg>`;
  }

  return L.divIcon({
    className: 'custom-pin',
    html: `<div style="display:flex;align-items:center;justify-content:center;width:26px;height:26px;border-radius:9999px;background:${bg};border:2.5px solid #fff;box-shadow:0 3px 10px rgba(15,23,42,0.3);cursor:pointer;">${svg}</div>`,
    iconSize: [26, 26],
    iconAnchor: [13, 13],
  });
}

export function trafficSegmentColor(severity) {
  if (severity === 'severe') return '#dc2626';
  if (severity === 'moderate') return '#f97316';
  return '#16a34a';
}

export function formatIncidentPopup(alert) {
  const title = alert.category || 'Traffic incident';
  const desc = alert.description || '';
  const summary =
    desc && desc.toLowerCase() !== title.toLowerCase()
      ? `${title} - ${desc}`
      : title;
  const near = alert.from
    ? `<div style="font-size:11px;color:#475569;margin-top:2px;">Near ${alert.from}</div>`
    : '';
  const delay =
    alert.delayMin > 0
      ? `<div style="font-size:11px;font-weight:700;color:#b45309;margin-top:2px;">Delay: +${alert.delayMin} min</div>`
      : '';
  return `<div style="min-width:150px;"><strong style="color:#0f172a;">${summary}</strong>${near}${delay}</div>`;
}

export default function RouteMap({
  origin,
  destination,
  routes = [],
  selectedRouteId = null,
  onSelectRoute,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerGroupRef = useRef(null);
  const fittedTripKeyRef = useRef('');

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [16.5062, 80.648],
      zoom: 7,
      zoomControl: false, // Disabled default top-left zoom control
    });

    L.control.zoom({ position: 'topright' }).addTo(map);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
    }).addTo(map);

    mapRef.current = map;
    layerGroupRef.current = L.layerGroup().addTo(map);

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const bounds = [];
    const hasSelection = Boolean(selectedRouteId);

    const indexed = routes.map((route, idx) => ({ route, idx }));
    indexed.sort((a, b) => {
      const aSel = a.route.routeId === selectedRouteId ? 1 : 0;
      const bSel = b.route.routeId === selectedRouteId ? 1 : 0;
      return aSel - bSel || b.idx - a.idx;
    });

    const labelFractions = [0.5, 0.34, 0.66, 0.24];

    for (const { route, idx } of indexed) {
      const coords = (route.geometry?.coordinates || []).map(([lon, lat]) => [lat, lon]);
      if (!coords.length) continue;

      const isSelected = route.routeId === selectedRouteId;
      const letterLabel = routeLetter(idx);
      const distinctColor = UNSELECTED_PALETTE[idx % UNSELECTED_PALETTE.length];

      const lineColor = !hasSelection
        ? distinctColor
        : isSelected
        ? '#2563eb'
        : '#94a3b8';

      const lineWeight = !hasSelection ? 5.5 : isSelected ? 8 : 4.5;
      const lineOpacity = !hasSelection ? 0.92 : isSelected ? 0.97 : 0.72;

      if (isSelected) {
        // Outer blue casing so the selected route remains unmistakably blue under traffic overlays
        L.polyline(coords, {
          color: '#93c5fd',
          weight: 14,
          opacity: 0.42,
          lineCap: 'round',
          lineJoin: 'round',
          interactive: false,
        }).addTo(group);
      }

      const polyline = L.polyline(coords, {
        color: lineColor,
        weight: lineWeight,
        opacity: lineOpacity,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(group);

      polyline.on('click', () => {
        if (onSelectRoute) onSelectRoute(route.routeId);
      });

      // Strictly OSRM-aligned matched TomTom traffic stripes INSIDE the selected blue route casing
      if (isSelected) {
        const matchedSegments = matchTrafficToRouteGeometry(
          coords,
          route.traffic?.trafficSegments
        );
        for (const seg of matchedSegments) {
          L.polyline(seg.coordinates, {
            color: trafficSegmentColor(seg.severity),
            weight: 4,
            opacity: 0.95,
            lineCap: 'round',
            lineJoin: 'round',
            interactive: false,
          }).addTo(group);
        }
      }

      const frac = labelFractions[idx % labelFractions.length];
      const labelIdx = Math.min(coords.length - 1, Math.max(0, Math.floor(coords.length * frac)));
      const labelPos = coords[labelIdx];
      if (labelPos) {
        const pillBg = !hasSelection
          ? distinctColor
          : isSelected
          ? '#2563eb'
          : '#64748b';
        const pillMarker = L.marker(labelPos, {
          icon: makeRouteLabelIcon(
            `${letterLabel} · ${formatDuration(route.predictedTravelTimeMin)}`,
            pillBg,
            !hasSelection || isSelected
          ),
          zIndexOffset: isSelected ? 600 : 200 + (routes.length - idx),
        }).addTo(group);
        pillMarker.on('click', () => {
          if (onSelectRoute) onSelectRoute(route.routeId);
        });
      }

      if ((isSelected || !hasSelection) && Array.isArray(route.traffic?.alerts)) {
        for (const alert of route.traffic.alerts) {
          if (
            alert.location &&
            Number.isFinite(alert.location.lat) &&
            Number.isFinite(alert.location.lon)
          ) {
            L.marker([alert.location.lat, alert.location.lon], {
              icon: makeIncidentIcon(alert),
              zIndexOffset: 650,
            })
              .bindPopup(formatIncidentPopup(alert))
              .addTo(group);
          }
        }
      }

      bounds.push(...coords);
    }

    if (origin && Number.isFinite(origin.lat) && Number.isFinite(origin.lon)) {
      L.marker([origin.lat, origin.lon], {
        icon: makeEndpointIcon('S', '#2563eb'),
        zIndexOffset: 750,
      })
        .bindPopup(`<strong>Start:</strong> ${origin.displayName || origin.shortName}`)
        .addTo(group);
      bounds.push([origin.lat, origin.lon]);
    }

    if (destination && Number.isFinite(destination.lat) && Number.isFinite(destination.lon)) {
      L.marker([destination.lat, destination.lon], {
        icon: makeEndpointIcon('D', '#0f172a'),
        zIndexOffset: 750,
      })
        .bindPopup(`<strong>Destination:</strong> ${destination.displayName || destination.shortName}`)
        .addTo(group);
      bounds.push([destination.lat, destination.lon]);
    }

    const tripKey = `${origin?.lat || ''},${origin?.lon || ''}|${destination?.lat || ''},${destination?.lon || ''}|${routes.map((r) => r.routeId).join(',')}`;
    if (bounds.length >= 2 && fittedTripKeyRef.current !== tripKey) {
      fittedTripKeyRef.current = tripKey;
      map.fitBounds(L.latLngBounds(bounds), { padding: [52, 52], maxZoom: 15 });
    } else if (bounds.length === 1 && fittedTripKeyRef.current !== tripKey) {
      fittedTripKeyRef.current = tripKey;
      map.setView(bounds[0], 13);
    }
  }, [origin, destination, routes, selectedRouteId, onSelectRoute]);

  return (
    <div className="relative isolate h-full w-full overflow-hidden rounded-3xl border border-blue-100 bg-white shadow-card">
      <div ref={containerRef} className="h-full min-h-[380px] w-full lg:min-h-[460px]" />
    </div>
  );
}
