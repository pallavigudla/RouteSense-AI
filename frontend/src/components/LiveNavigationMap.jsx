import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  AlertTriangle,
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  CheckCircle2,
  Clock,
  CornerUpLeft,
  CornerUpRight,
  Flag,
  GitBranch,
  GitMerge,
  Loader2,
  LocateFixed,
  Navigation,
  Package,
  RefreshCw,
  RotateCw,
  Route as RouteIcon,
  Undo2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  formatIncidentPopup,
  makeEndpointIcon,
  makeIncidentIcon,
  matchTrafficToRouteGeometry,
  trafficSegmentColor,
} from './RouteMap';
import { formatArrivalTime, formatDistance, formatDuration } from '../utils/format';
import { findRoutes } from '../services/api';
import { refreshJourneyReliability } from '../services/economyApi';
import {
  computeBearingDeg,
  computePolylineDistanceMeters,
  evaluateOffRoute,
  findNearestPolylineVertex,
  formatManeuverDistance,
  getVoiceAnnouncement,
  haversineMeters,
  isDestinationArrived,
  mapStepsToRouteVertices,
  selectActiveManeuver,
} from '../utils/navigationEngine';

function makeDirectionalArrowIcon(headingDeg = 0) {
  const angle = Number.isFinite(headingDeg) ? headingDeg : 0;
  return L.divIcon({
    className: 'custom-pin',
    html: `<div style="position:relative;width:40px;height:40px;display:flex;align-items:center;justify-content:center;">
      <div class="route-pin-pulse" style="position:absolute;width:36px;height:36px;border-radius:9999px;background:rgba(37,99,235,0.28);"></div>
      <div style="width:32px;height:32px;border-radius:9999px;background:#ffffff;border:2.5px solid #2563eb;box-shadow:0 3px 10px rgba(15,41,86,0.35);display:flex;align-items:center;justify-content:center;transform:rotate(${angle}deg);transition:transform 0.25s linear;">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="#2563eb" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
          <path d="M12 2L4.5 20.29l.71.71L12 18l6.79 3 .71-.71z" />
        </svg>
      </div>
    </div>`,
    iconSize: [40, 40],
    iconAnchor: [20, 20],
  });
}

function getManeuverIcon(step) {
  const type = String(step?.maneuverType || '').toLowerCase();
  const mod = String(step?.modifier || '').toLowerCase();

  if (type === 'arrive') return Flag;
  if (type.includes('roundabout') || type.includes('rotary')) return RotateCw;
  if (type === 'merge') return GitMerge;
  if (type === 'fork') return GitBranch;
  if (mod.includes('uturn')) return Undo2;
  if (mod.includes('slight left')) return ArrowUpLeft;
  if (mod.includes('slight right')) return ArrowUpRight;
  if (mod.includes('sharp left') || mod === 'left') return CornerUpLeft;
  if (mod.includes('sharp right') || mod === 'right') return CornerUpRight;
  if (type === 'off ramp' || type === 'exit') {
    return mod.includes('left') ? ArrowUpLeft : ArrowUpRight;
  }
  return ArrowUp;
}

function computeDeadlineRisk(etaIsoValue, deadlineIsoValue, probability) {
  if (!deadlineIsoValue) {
    return { label: 'No deadline set', tone: 'neutral' };
  }
  const etaMs = etaIsoValue ? new Date(etaIsoValue).getTime() : NaN;
  const dlMs = new Date(deadlineIsoValue).getTime();
  if (!Number.isFinite(etaMs) || !Number.isFinite(dlMs)) {
    return { label: 'Checking deadline', tone: 'neutral' };
  }
  const prob = Number.isFinite(Number(probability)) ? Number(probability) : null;
  if (etaMs > dlMs || (prob !== null && prob < 50)) {
    return { label: 'High Risk', tone: 'high' };
  }
  if (dlMs - etaMs < 10 * 60000 || (prob !== null && prob < 80)) {
    return { label: 'Moderate Risk', tone: 'moderate' };
  }
  return { label: 'On Track', tone: 'low' };
}

function speakText(text, enabled) {
  if (!enabled || !text) return;
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-IN';
    utterance.rate = 0.98;
    utterance.pitch = 1;
    window.speechSynthesis.speak(utterance);
  } catch {
    // Gracefully ignore speech synthesis failures on restricted devices
  }
}

/**
 * Real-time GPS-based turn-by-turn Leaflet / OpenStreetMap navigation view.
 *
 * - Preserves the exact selected OSRM route geometry and steps (no external redirects).
 * - Tracks live browser GPS via navigator.geolocation.watchPosition (no simulated motion).
 * - Splits completed (muted grey) and remaining (vivid blue + aligned traffic) segments.
 * - Announces upcoming maneuvers with SpeechSynthesis at speed-appropriate thresholds.
 * - Detects genuine off-route deviations (ignoring GPS glitches) and offers revised
 *   routes for user confirmation — never switches silently.
 * - Detects destination arrival using proximity + route progress, stops GPS tracking,
 *   and supports optional Premium multi-stop delivery confirmation.
 */
export default function LiveNavigationMap({
  route,
  origin,
  destination,
  arrivalDeadlineIso = null,
  preference = 'reliable',
  isPremium = false,
  onExit,
  onSwitchRoute = null,
  // Optional Premium delivery props
  deliveryOrderId = null,
  deliveryDeadlineIso = null,
  remainingStopsCount = 0,
  onMarkDelivered = null,
  delivering = false,
}) {
  const effectiveDeadlineIso = deliveryDeadlineIso || arrivalDeadlineIso;
  const speechSupported =
    typeof window !== 'undefined' && 'speechSynthesis' in window;

  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const completedLineRef = useRef(null);
  const remainingHaloRef = useRef(null);
  const remainingLineRef = useRef(null);
  const trafficLayerRef = useRef(null);
  const gpsMarkerRef = useRef(null);
  const accuracyCircleRef = useRef(null);

  const routeCoordsRef = useRef([]);
  const mappedStepsRef = useRef([]);
  const matchedVertexRef = useRef(0);
  const autoFollowRef = useRef(true);
  const hasLockedZoomRef = useRef(false);
  const consecutiveOffRouteRef = useRef(0);
  const announcedKeysRef = useRef(new Set());
  const watchIdRef = useRef(null);
  const arrivedRef = useRef(false);
  const voiceEnabledRef = useRef(speechSupported);
  const offRouteRequestInFlightRef = useRef(false);
  const lastOffRoutePromptAtRef = useRef(0);
  const latestGpsRef = useRef(null);
  const offRouteActiveRef = useRef(false);
  const proposedRouteRef = useRef(null);

  const [activeRoute, setActiveRoute] = useState(route);
  const [voiceEnabled, setVoiceEnabled] = useState(speechSupported);
  const [autoFollowPaused, setAutoFollowPaused] = useState(false);

  const [gpsStatus, setGpsStatus] = useState('waiting'); // 'waiting' | 'active' | 'poor' | 'error'
  const [gpsMessage, setGpsMessage] = useState('Waiting for live GPS signal...');
  const [gpsPos, setGpsPos] = useState(null);

  const [remainingKm, setRemainingKm] = useState(route?.distanceKm ?? 0);
  const [remainingMin, setRemainingMin] = useState(route?.predictedTravelTimeMin ?? 0);
  const [etaIso, setEtaIso] = useState(route?.estimatedArrivalIso ?? '');
  const [liveReliability, setLiveReliability] = useState(route?.onTimeProbability ?? null);
  const [liveTrafficLabel, setLiveTrafficLabel] = useState(
    route?.traffic?.condition || 'Live traffic unavailable'
  );
  const [riskAlert, setRiskAlert] = useState('');

  const [maneuverState, setManeuverState] = useState({
    currentStep: null,
    nextStep: null,
    distanceToManeuverMeters: 0,
  });

  const [offRouteActive, setOffRouteActive] = useState(false);
  const [recalcLoading, setRecalcLoading] = useState(false);
  const [recalcError, setRecalcError] = useState('');
  const [proposedRoute, setProposedRoute] = useState(null);

  const [arrived, setArrived] = useState(false);

  useEffect(() => {
    voiceEnabledRef.current = voiceEnabled;
    if (!voiceEnabled && speechSupported) {
      window.speechSynthesis.cancel();
    }
  }, [voiceEnabled, speechSupported]);

  useEffect(() => {
    offRouteActiveRef.current = offRouteActive;
  }, [offRouteActive]);

  useEffect(() => {
    proposedRouteRef.current = proposedRoute;
  }, [proposedRoute]);

  // Keep local activeRoute synchronized when parent changes the route prop (e.g. next delivery stop)
  useEffect(() => {
    if (!route) return;
    setActiveRoute(route);
    setRemainingKm(route.distanceKm ?? 0);
    setRemainingMin(route.predictedTravelTimeMin ?? 0);
    setEtaIso(route.estimatedArrivalIso ?? '');
    setLiveReliability(route.onTimeProbability ?? null);
    setLiveTrafficLabel(route.traffic?.condition || 'Live traffic unavailable');
    setRiskAlert('');
    setOffRouteActive(false);
    setProposedRoute(null);
    setRecalcError('');
    setArrived(false);
    arrivedRef.current = false;
    matchedVertexRef.current = 0;
    consecutiveOffRouteRef.current = 0;
    announcedKeysRef.current = new Set();
    hasLockedZoomRef.current = false;
    autoFollowRef.current = true;
    setAutoFollowPaused(false);
  }, [route]);

  const stopGpsWatch = useCallback(() => {
    if (watchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
  }, []);

  const handleExit = useCallback(() => {
    stopGpsWatch();
    if (speechSupported) {
      window.speechSynthesis.cancel();
    }
    onExit?.();
  }, [stopGpsWatch, speechSupported, onExit]);

  // Helper to request revised routes from current live GPS coordinates
  const requestRevisedRoute = useCallback(
    async (coordsOverride = null) => {
      const gps = coordsOverride || latestGpsRef.current;
      if (!gps || !destination || offRouteRequestInFlightRef.current) return;
      offRouteRequestInFlightRef.current = true;
      setRecalcLoading(true);
      setRecalcError('');
      try {
        const data = await findRoutes({
          originCoords: {
            lat: gps.lat,
            lon: gps.lon,
            displayName: 'Current Location',
            shortName: 'Current Location',
          },
          destinationCoords: {
            lat: destination.lat,
            lon: destination.lon,
            displayName: destination.displayName || destination.shortName || 'Destination',
            shortName: destination.shortName || destination.displayName || 'Destination',
          },
          arrivalDeadlineIso: effectiveDeadlineIso || undefined,
          preference: preference || 'reliable',
        });
        const bestCandidate = data?.routes?.[0] || null;
        if (!bestCandidate) {
          setRecalcError('No alternative route found from your current position.');
        } else {
          setProposedRoute({
            route: bestCandidate,
            origin: data.origin || {
              lat: gps.lat,
              lon: gps.lon,
              shortName: 'Current Location',
              displayName: 'Current Location',
            },
          });
        }
      } catch (err) {
        setRecalcError(err.message || 'Could not calculate a revised route right now.');
      } finally {
        offRouteRequestInFlightRef.current = false;
        setRecalcLoading(false);
      }
    },
    [destination, effectiveDeadlineIso, preference]
  );

  // Build / refresh map when activeRoute changes
  useEffect(() => {
    if (!containerRef.current || !activeRoute) return;

    const map = L.map(containerRef.current, {
      center: [origin?.lat || 16.5062, origin?.lon || 80.648],
      zoom: 13,
      zoomControl: false, // Top-right zoom control below maneuver card
    });

    L.control.zoom({ position: 'topright' }).addTo(map);

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
    }).addTo(map);

    // Pause auto-follow when user drags manually so map doesn't fight them
    map.on('dragstart', () => {
      autoFollowRef.current = false;
      setAutoFollowPaused(true);
    });

    const coords = (activeRoute.geometry?.coordinates || []).map(([lon, lat]) => [lat, lon]);
    routeCoordsRef.current = coords;

    const mappedSteps = mapStepsToRouteVertices(activeRoute.steps || [], coords);
    mappedStepsRef.current = mappedSteps;

    const initialManeuver = selectActiveManeuver(mappedSteps, 0, coords);
    setManeuverState({
      currentStep: initialManeuver.currentStep,
      nextStep: initialManeuver.nextStep,
      distanceToManeuverMeters: initialManeuver.distanceToManeuverMeters,
    });

    // Completed portion layer (muted grey)
    completedLineRef.current = L.polyline([], {
      color: '#94a3b8',
      weight: 5,
      opacity: 0.55,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(map);

    // Remaining route halo + vivid blue casing
    remainingHaloRef.current = L.polyline(coords, {
      color: '#93c5fd',
      weight: 14,
      opacity: 0.45,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(map);

    remainingLineRef.current = L.polyline(coords, {
      color: '#2563eb',
      weight: 8,
      opacity: 0.98,
      lineCap: 'round',
      lineJoin: 'round',
    }).addTo(map);

    trafficLayerRef.current = L.layerGroup().addTo(map);

    if (coords.length >= 2) {
      const matchedSegments = matchTrafficToRouteGeometry(
        coords,
        activeRoute.traffic?.trafficSegments
      );
      for (const seg of matchedSegments) {
        L.polyline(seg.coordinates, {
          color: trafficSegmentColor(seg.severity),
          weight: 4,
          opacity: 0.95,
          lineCap: 'round',
          lineJoin: 'round',
        }).addTo(trafficLayerRef.current);
      }

      map.fitBounds(L.latLngBounds(coords), {
        paddingTopLeft: [40, 150],
        paddingBottomRight: [60, 165],
      });
    }

    for (const alert of activeRoute.traffic?.alerts || []) {
      if (
        alert.location &&
        Number.isFinite(alert.location.lat) &&
        Number.isFinite(alert.location.lon)
      ) {
        L.marker([alert.location.lat, alert.location.lon], {
          icon: makeIncidentIcon(alert),
        })
          .bindPopup(formatIncidentPopup(alert))
          .addTo(map);
      }
    }

    if (origin && Number.isFinite(origin.lat) && Number.isFinite(origin.lon)) {
      L.marker([origin.lat, origin.lon], { icon: makeEndpointIcon('S', '#2563eb') })
        .bindPopup(`<strong>Start:</strong> ${origin.displayName || origin.shortName || 'Start'}`)
        .addTo(map);
    }
    if (destination && Number.isFinite(destination.lat) && Number.isFinite(destination.lon)) {
      L.marker([destination.lat, destination.lon], {
        icon: makeEndpointIcon('D', '#0f172a'),
        zIndexOffset: 650,
      })
        .bindPopup(
          `<strong>Destination:</strong> ${destination.displayName || destination.shortName || 'Destination'}`
        )
        .addTo(map);
    }

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      completedLineRef.current = null;
      remainingHaloRef.current = null;
      remainingLineRef.current = null;
      trafficLayerRef.current = null;
      gpsMarkerRef.current = null;
      accuracyCircleRef.current = null;
    };
  }, [activeRoute, origin, destination]);

  // Controlled-interval live prediction & reliability refresh (every 60 s)
  useEffect(() => {
    if (!activeRoute || !destination || arrived) return;

    const intervalId = setInterval(async () => {
      const gps = latestGpsRef.current;
      const queryOrigin = gps
        ? { lat: gps.lat, lon: gps.lon, shortName: 'Current Location', displayName: 'Current Location' }
        : origin;
      if (!queryOrigin) return;

      try {
        if (isPremium && effectiveDeadlineIso) {
          const refreshed = await refreshJourneyReliability({
            origin: queryOrigin,
            destination,
            arrivalDeadlineIso: effectiveDeadlineIso,
            preference: preference || 'reliable',
          });
          setLiveReliability((prev) => {
            if (
              refreshed.onTimeProbability < 65 ||
              (prev !== null && prev - refreshed.onTimeProbability >= 10)
            ) {
              const msg = `Deadline risk update: on-time probability is now ${refreshed.onTimeProbability.toFixed(1)}%.`;
              setRiskAlert(msg);
              if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
                new Notification('RouteSense AI Alert', { body: msg });
              }
            } else {
              setRiskAlert('');
            }
            return refreshed.onTimeProbability;
          });
          if (refreshed.trafficCondition) setLiveTrafficLabel(refreshed.trafficCondition);
          if (Number.isFinite(refreshed.predictedTravelTimeMin)) {
            setRemainingMin(refreshed.predictedTravelTimeMin);
            setEtaIso(
              new Date(Date.now() + refreshed.predictedTravelTimeMin * 60000).toISOString()
            );
          }
        } else {
          const refreshed = await findRoutes({
            originCoords: queryOrigin,
            destinationCoords: destination,
            arrivalDeadlineIso: effectiveDeadlineIso || undefined,
            preference: preference || 'reliable',
          });
          const best = refreshed?.routes?.[0];
          if (best) {
            setLiveReliability(best.onTimeProbability);
            if (best.traffic?.condition) setLiveTrafficLabel(best.traffic.condition);
            if (gps) {
              setRemainingKm(best.distanceKm);
              setRemainingMin(best.predictedTravelTimeMin);
              setEtaIso(best.estimatedArrivalIso);
            }
          }
        }
      } catch {
        // Respect API limits and silently keep last valid prediction during active navigation
      }
    }, 60000);

    return () => clearInterval(intervalId);
  }, [activeRoute, origin, destination, effectiveDeadlineIso, isPremium, preference, arrived]);

  // Real-time GPS tracking via navigator.geolocation.watchPosition (never simulated)
  useEffect(() => {
    if (!activeRoute || arrived) return;
    if (!navigator.geolocation) {
      setGpsStatus('error');
      setGpsMessage('Live GPS is not supported by this browser.');
      return;
    }

    const totalDistMeters = Math.max((Number(activeRoute.distanceKm) || 0.1) * 1000, 100);
    const totalMin = Math.max(Number(activeRoute.predictedTravelTimeMin) || 1, 1);

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        if (arrivedRef.current) return;

        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        const accuracy = Number.isFinite(pos.coords.accuracy) ? pos.coords.accuracy : 25;
        const speedMs = Number.isFinite(pos.coords.speed) ? pos.coords.speed : null;
        const rawHeading = Number.isFinite(pos.coords.heading) ? pos.coords.heading : null;
        const timestamp = pos.timestamp || Date.now();

        const coords = routeCoordsRef.current;
        const prevIdx = matchedVertexRef.current;

        // Match GPS reading to the route polyline (allow small backward window for slight drift)
        const searchStart = Math.max(0, prevIdx - 3);
        const nearest = findNearestPolylineVertex(lat, lon, coords, searchStart);

        // Compute directional bearing: prefer hardware GPS heading when moving, else route tangent
        let headingDeg = rawHeading !== null && (speedMs === null || speedMs > 1.2)
          ? rawHeading
          : 0;
        if (rawHeading === null || (speedMs !== null && speedMs <= 1.2)) {
          const lookIdx = Math.min(nearest.index + 2, coords.length - 1);
          if (coords[lookIdx] && (lookIdx !== nearest.index)) {
            headingDeg = computeBearingDeg(lat, lon, coords[lookIdx][0], coords[lookIdx][1]);
          }
        }

        const gpsSample = { lat, lon, accuracy, speedMs, headingDeg, timestamp };
        latestGpsRef.current = gpsSample;
        setGpsPos(gpsSample);

        if (accuracy > 95) {
          setGpsStatus('poor');
          setGpsMessage(`Low GPS accuracy (±${Math.round(accuracy)} m). Hold steady for a clearer signal.`);
        } else {
          setGpsStatus('active');
          setGpsMessage('');
        }

        // Update moving directional arrow marker + accuracy circle + auto-follow camera
        const map = mapRef.current;
        if (map) {
          const icon = makeDirectionalArrowIcon(headingDeg);
          if (!gpsMarkerRef.current) {
            gpsMarkerRef.current = L.marker([lat, lon], {
              icon,
              zIndexOffset: 950,
            }).addTo(map);
            accuracyCircleRef.current = L.circle([lat, lon], {
              radius: Math.min(Math.max(accuracy, 10), 220),
              color: '#3b82f6',
              fillColor: '#60a5fa',
              fillOpacity: 0.14,
              weight: 1,
            }).addTo(map);
          } else {
            gpsMarkerRef.current.setLatLng([lat, lon]);
            gpsMarkerRef.current.setIcon(icon);
            accuracyCircleRef.current?.setLatLng([lat, lon]);
            accuracyCircleRef.current?.setRadius(Math.min(Math.max(accuracy, 10), 220));
          }

          if (autoFollowRef.current) {
            if (!hasLockedZoomRef.current) {
              hasLockedZoomRef.current = true;
              map.setView([lat, lon], 16, { animate: true });
            } else {
              map.panTo([lat, lon], { animate: true, duration: 0.45 });
            }
          }
        }

        if (coords.length < 2) return;

        // Evaluate off-route deviation (ignores noisy fixes > 95 m, requires 3 consecutive deviations)
        const offCheck = evaluateOffRoute({
          distanceFromRouteMeters: nearest.distanceMeters,
          accuracyMeters: accuracy,
          consecutiveOffRoute: consecutiveOffRouteRef.current,
        });
        consecutiveOffRouteRef.current = offCheck.consecutiveOffRoute;

        if (offCheck.isOffRoute) {
          setOffRouteActive(true);
          const now = Date.now();
          if (now - lastOffRoutePromptAtRef.current > 25000 && !proposedRouteRef.current) {
            lastOffRoutePromptAtRef.current = now;
            speakText(
              'You appear to be off route. Tap Switch to Revised Route to update.',
              voiceEnabledRef.current
            );
            requestRevisedRoute(gpsSample);
          }
          // Do not advance route progress or overwrite route while off-route
          return;
        } else if (offCheck.consecutiveOffRoute === 0 && offRouteActiveRef.current) {
          setOffRouteActive(false);
        }

        // Ignore very inaccurate fixes for vertex advancement & arrival
        if (offCheck.ignoredNoisyFix) return;

        // Advance vertex index monotonically along the matched route
        const nextVertex = Math.max(prevIdx, nearest.index);
        matchedVertexRef.current = nextVertex;

        // Visually split completed (muted grey) vs remaining (vivid blue + traffic)
        if (completedLineRef.current && remainingLineRef.current && remainingHaloRef.current) {
          const completedCoords = coords.slice(0, nextVertex + 1);
          const remainingCoords = coords.slice(nextVertex);
          completedLineRef.current.setLatLngs(completedCoords);
          remainingHaloRef.current.setLatLngs(remainingCoords);
          remainingLineRef.current.setLatLngs(remainingCoords);

          if (trafficLayerRef.current) {
            trafficLayerRef.current.clearLayers();
            const matchedSegments = matchTrafficToRouteGeometry(
              remainingCoords,
              activeRoute.traffic?.trafficSegments
            );
            for (const seg of matchedSegments) {
              L.polyline(seg.coordinates, {
                color: trafficSegmentColor(seg.severity),
                weight: 4,
                opacity: 0.95,
                lineCap: 'round',
                lineJoin: 'round',
              }).addTo(trafficLayerRef.current);
            }
          }
        }

        // Update remaining distance, ETA, and progress ratio
        const remMeters = computePolylineDistanceMeters(nextVertex, coords.length - 1, coords);
        const remKm = Number((remMeters / 1000).toFixed(1));
        const progressRatio = Math.max(0, Math.min(1, 1 - remMeters / totalDistMeters));
        const remMin = Number(((1 - progressRatio) * totalMin).toFixed(1));

        setRemainingKm(remKm);
        setRemainingMin(remMin);
        setEtaIso(new Date(Date.now() + remMin * 60000).toISOString());

        // Advance turn-by-turn maneuver instruction only after passing current maneuver
        const activeM = selectActiveManeuver(mappedStepsRef.current, nextVertex, coords);
        setManeuverState({
          currentStep: activeM.currentStep,
          nextStep: activeM.nextStep,
          distanceToManeuverMeters: activeM.distanceToManeuverMeters,
        });

        // Voice announcement (speed-aware thresholds, deduplicated per step)
        const destCoord = destination
          ? { lat: destination.lat, lon: destination.lon }
          : { lat: coords[coords.length - 1][0], lon: coords[coords.length - 1][1] };
        const distToDestMeters = haversineMeters(lat, lon, destCoord.lat, destCoord.lon);

        const reached = isDestinationArrived({
          distanceToDestMeters: distToDestMeters,
          accuracyMeters: accuracy,
          progressRatio,
        });

        if (reached) {
          arrivedRef.current = true;
          setArrived(true);
          setRemainingKm(0);
          setRemainingMin(0);
          stopGpsWatch();
          const arrivalPhrase = getVoiceAnnouncement({
            arrived: true,
            announcedKeys: announcedKeysRef.current,
          });
          if (arrivalPhrase) speakText(arrivalPhrase, voiceEnabledRef.current);
          return;
        }

        const spoken = getVoiceAnnouncement({
          step: activeM.currentStep,
          distanceMeters: activeM.distanceToManeuverMeters,
          speedMs: speedMs || 0,
          announcedKeys: announcedKeysRef.current,
        });
        if (spoken) {
          speakText(spoken, voiceEnabledRef.current);
        }
      },
      (err) => {
        setGpsStatus('error');
        if (err?.code === 1) {
          setGpsMessage('Location permission denied. Enable GPS to start live turn-by-turn tracking.');
        } else {
          setGpsMessage('Unable to acquire GPS signal. Check device location settings.');
        }
      },
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 12000 }
    );

    return () => stopGpsWatch();
  }, [activeRoute, arrived, destination, requestRevisedRoute, stopGpsWatch]);

  const handleRecenter = () => {
    const map = mapRef.current;
    if (!map) return;
    autoFollowRef.current = true;
    setAutoFollowPaused(false);
    if (gpsPos) {
      map.flyTo([gpsPos.lat, gpsPos.lon], 16, { duration: 0.5 });
    } else if (routeCoordsRef.current.length >= 2) {
      map.fitBounds(L.latLngBounds(routeCoordsRef.current), {
        paddingTopLeft: [40, 150],
        paddingBottomRight: [60, 165],
      });
    }
  };

  const handleAcceptRevisedRoute = () => {
    if (!proposedRoute?.route) return;
    const next = proposedRoute.route;
    setActiveRoute(next);
    setRemainingKm(next.distanceKm ?? 0);
    setRemainingMin(next.predictedTravelTimeMin ?? 0);
    setEtaIso(next.estimatedArrivalIso ?? '');
    setLiveReliability(next.onTimeProbability ?? null);
    setLiveTrafficLabel(next.traffic?.condition || 'Live traffic unavailable');
    setOffRouteActive(false);
    setProposedRoute(null);
    setRecalcError('');
    matchedVertexRef.current = 0;
    consecutiveOffRouteRef.current = 0;
    announcedKeysRef.current = new Set();
    hasLockedZoomRef.current = false;
    autoFollowRef.current = true;
    setAutoFollowPaused(false);
    onSwitchRoute?.(next);
    speakText('Switched to the revised route.', voiceEnabledRef.current);
  };

  const riskBadge = useMemo(
    () => computeDeadlineRisk(etaIso, effectiveDeadlineIso, liveReliability),
    [etaIso, effectiveDeadlineIso, liveReliability]
  );

  if (!activeRoute) return null;

  const CurrentIcon = getManeuverIcon(maneuverState.currentStep);
  const currentInstruction = arrived
    ? 'You have arrived at your destination.'
    : maneuverState.currentStep?.instruction || `Continue on ${activeRoute.label}`;
  const currentRoadName = maneuverState.currentStep?.roadName || '';
  const showRoadSublabel =
    currentRoadName &&
    !currentInstruction.toLowerCase().includes(currentRoadName.toLowerCase());
  const nextPreview =
    !arrived && maneuverState.nextStep?.instruction
      ? maneuverState.nextStep.instruction
      : '';

  const riskColorClass =
    riskBadge.tone === 'high'
      ? 'bg-red-100 text-red-700'
      : riskBadge.tone === 'moderate'
      ? 'bg-amber-100 text-amber-800'
      : riskBadge.tone === 'low'
      ? 'bg-green-100 text-green-700'
      : 'bg-slate-100 text-slate-600';

  return (
    <div className="live-nav-map-wrap fixed inset-0 z-[1050] isolate overflow-hidden bg-white">
      {/* Full-Screen Leaflet Map */}
      <div ref={containerRef} className="h-full w-full" />

      {/* Top Maneuver Instruction Card (clear of top-right zoom controls) */}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-auto absolute left-3 right-3 top-3 z-[1060] mx-auto max-w-2xl overflow-hidden rounded-3xl border border-blue-200 bg-[#0f2956] text-white shadow-2xl sm:left-4 sm:right-auto sm:top-4 sm:w-[440px]"
      >
        <div className="flex items-center gap-3.5 px-4 py-3.5 sm:px-5">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-blue-600 text-white shadow-inner">
            {arrived ? (
              <CheckCircle2 className="h-8 w-8" />
            ) : (
              <CurrentIcon className="h-8 w-8" strokeWidth={2.5} />
            )}
          </div>
          <div className="min-w-0 flex-1">
            {deliveryOrderId && (
              <div className="mb-0.5 flex flex-wrap items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-blue-200">
                <Package className="h-3 w-3" />
                <span>Order {deliveryOrderId}</span>
                {deliveryDeadlineIso && (
                  <span>· Due {formatArrivalTime(deliveryDeadlineIso)}</span>
                )}
              </div>
            )}
            {!arrived && (
              <div className="text-xl font-extrabold leading-tight tracking-tight text-white sm:text-2xl">
                {formatManeuverDistance(maneuverState.distanceToManeuverMeters)}
              </div>
            )}
            <div className="mt-0.5 text-sm font-bold leading-snug text-blue-50 sm:text-base">
              {currentInstruction}
            </div>
            {!arrived && showRoadSublabel && (
              <div className="mt-0.5 truncate text-xs font-medium text-blue-200">
                {currentRoadName}
              </div>
            )}
          </div>
        </div>

        {nextPreview && (
          <div className="flex items-center gap-2 border-t border-white/10 bg-[#0a1d3d] px-4 py-2 text-xs font-semibold text-blue-100 sm:px-5">
            <Navigation className="h-3.5 w-3.5 shrink-0 text-blue-300" />
            <span className="truncate">Then {nextPreview}</span>
          </div>
        )}
      </div>

      {/* Off-Route Confirmation Banner (never switches silently) */}
      {offRouteActive && !arrived && (
        <div
          role="alert"
          className="pointer-events-auto absolute left-3 right-3 top-[168px] z-[1065] mx-auto max-w-md rounded-2xl border border-amber-300 bg-amber-50 p-3.5 shadow-xl sm:left-4 sm:right-auto sm:top-[152px]"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-extrabold text-amber-900">
                Off Route Detected
              </div>
              <p className="mt-0.5 text-[11px] text-amber-800">
                You appear to have deviated from the selected route. Confirm before switching.
              </p>

              {recalcLoading && (
                <div className="mt-2 inline-flex items-center gap-1.5 text-[11px] font-semibold text-blue-700">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Calculating revised route...
                </div>
              )}

              {recalcError && (
                <div className="mt-1.5 text-[11px] font-semibold text-red-700">
                  {recalcError}
                </div>
              )}

              {proposedRoute?.route && (
                <div className="mt-2 rounded-xl border border-blue-200 bg-white p-2.5 text-[11px] text-slate-700">
                  <div className="font-bold text-[#0f2956]">
                    Revised: {proposedRoute.route.label}
                  </div>
                  <div className="mt-0.5 flex flex-wrap gap-x-3 text-slate-600">
                    <span>{formatDistance(proposedRoute.route.distanceKm)}</span>
                    <span>{formatDuration(proposedRoute.route.predictedTravelTimeMin)}</span>
                    <span className="font-bold text-blue-700">
                      {proposedRoute.route.onTimeProbability?.toFixed?.(1) ?? '—'}% on-time
                    </span>
                  </div>
                </div>
              )}

              <div className="mt-2.5 flex flex-wrap gap-2">
                {proposedRoute?.route ? (
                  <button
                    type="button"
                    onClick={handleAcceptRevisedRoute}
                    className="rounded-full bg-blue-600 px-3.5 py-1.5 text-[11px] font-bold text-white hover:bg-blue-700"
                  >
                    Switch to Revised Route
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={recalcLoading}
                    onClick={() => requestRevisedRoute()}
                    className="inline-flex items-center gap-1 rounded-full bg-blue-600 px-3.5 py-1.5 text-[11px] font-bold text-white hover:bg-blue-700 disabled:opacity-60"
                  >
                    <RefreshCw className="h-3 w-3" />
                    Recalculate Route
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setOffRouteActive(false);
                    setProposedRoute(null);
                    consecutiveOffRouteRef.current = 0;
                  }}
                  className="rounded-full bg-white px-3.5 py-1.5 text-[11px] font-bold text-slate-700 ring-1 ring-slate-300 hover:bg-slate-50"
                >
                  Keep Current Route
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Bottom Compact Journey Card + Controls */}
      <div className="pointer-events-none absolute bottom-3 left-3 right-3 z-[1060] flex flex-col items-stretch gap-2.5 sm:bottom-5 sm:left-4 sm:right-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="pointer-events-auto rounded-3xl border border-blue-100 bg-white/95 px-4 py-3.5 shadow-2xl backdrop-blur sm:min-w-[430px] sm:px-5 sm:py-4">
          {arrived ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-green-100 text-green-700">
                  <CheckCircle2 className="h-6 w-6" />
                </span>
                <div>
                  <div className="text-sm font-extrabold text-[#0f2956]">
                    You have arrived at your destination.
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {destination?.shortName || destination?.displayName}
                    {deliveryOrderId ? ` · Order ${deliveryOrderId}` : ''}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {deliveryOrderId && onMarkDelivered && (
                  <button
                    type="button"
                    disabled={delivering}
                    onClick={onMarkDelivered}
                    className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-green-600 px-4 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-green-700 disabled:opacity-60"
                  >
                    {delivering ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="h-4 w-4" />
                    )}
                    Mark as Delivered ({deliveryOrderId})
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleExit}
                  className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-blue-600 px-4 py-2.5 text-xs font-bold text-white hover:bg-blue-700"
                >
                  {deliveryOrderId ? 'Back to Delivery Trip' : 'Return to Planning'}
                </button>
              </div>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-3 divide-x divide-slate-200">
                <div>
                  <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    <Clock className="h-3 w-3 text-blue-600" />
                    Remaining
                  </div>
                  <div className="mt-0.5 text-base font-extrabold text-[#0f2956] sm:text-lg">
                    {formatDuration(remainingMin)}
                  </div>
                </div>
                <div className="pl-3">
                  <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    <RouteIcon className="h-3 w-3 text-blue-600" />
                    Distance
                  </div>
                  <div className="mt-0.5 text-base font-extrabold text-[#0f2956] sm:text-lg">
                    {formatDistance(remainingKm)}
                  </div>
                </div>
                <div className="pl-3">
                  <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                    <Flag className="h-3 w-3 text-blue-600" />
                    ETA
                  </div>
                  <div className="mt-0.5 text-sm font-extrabold text-blue-700 sm:text-base">
                    {formatArrivalTime(etaIso)}
                  </div>
                </div>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-2.5 text-[11px]">
                {liveReliability !== null && (
                  <span className="rounded-full bg-blue-50 px-2.5 py-0.5 font-bold text-blue-700">
                    {Number(liveReliability).toFixed(1)}% on-time
                  </span>
                )}
                <span className={`rounded-full px-2.5 py-0.5 font-bold ${riskColorClass}`}>
                  {riskBadge.label}
                </span>
                <span className="truncate rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-700">
                  {liveTrafficLabel}
                </span>
                {deliveryOrderId && remainingStopsCount > 0 && (
                  <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 font-semibold text-indigo-700">
                    {remainingStopsCount} stop{remainingStopsCount === 1 ? '' : 's'} left
                  </span>
                )}
              </div>

              {deliveryOrderId && onMarkDelivered && (
                <button
                  type="button"
                  disabled={delivering}
                  onClick={onMarkDelivered}
                  className="mt-2.5 flex w-full items-center justify-center gap-1.5 rounded-full bg-green-600 py-2 text-xs font-bold text-white shadow-sm hover:bg-green-700 disabled:opacity-60"
                >
                  {delivering ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                  Mark as Delivered ({deliveryOrderId})
                </button>
              )}

              {riskAlert && (
                <p className="mt-2 rounded-xl bg-amber-50 px-2.5 py-1 text-[11px] font-semibold text-amber-800">
                  {riskAlert}
                </p>
              )}
              {gpsMessage && (
                <p
                  className={`mt-2 text-[11px] font-medium ${
                    gpsStatus === 'error' ? 'text-red-600' : 'text-amber-700'
                  }`}
                >
                  {gpsMessage}
                </p>
              )}
            </>
          )}
        </div>

        {/* Navigation Utility Controls */}
        <div className="pointer-events-auto flex flex-wrap items-center gap-2 sm:flex-nowrap">
          <button
            type="button"
            disabled={!speechSupported}
            aria-label={
              !speechSupported
                ? 'Voice guidance not supported by this browser'
                : voiceEnabled
                ? 'Mute voice guidance'
                : 'Unmute voice guidance'
            }
            title={
              !speechSupported
                ? 'Voice guidance unavailable in this browser'
                : voiceEnabled
                ? 'Mute voice guidance'
                : 'Unmute voice guidance'
            }
            onClick={() => setVoiceEnabled((v) => !v)}
            className={`inline-flex items-center justify-center gap-1.5 rounded-full px-4 py-3 text-xs font-bold shadow-lg ring-1 transition ${
              !speechSupported
                ? 'cursor-not-allowed bg-slate-100 text-slate-400 ring-slate-200'
                : voiceEnabled
                ? 'bg-white text-blue-700 ring-blue-200 hover:bg-blue-50'
                : 'bg-slate-800 text-white ring-slate-700 hover:bg-slate-900'
            }`}
          >
            {voiceEnabled && speechSupported ? (
              <Volume2 className="h-4 w-4" />
            ) : (
              <VolumeX className="h-4 w-4" />
            )}
            <span className="hidden sm:inline">
              {voiceEnabled && speechSupported ? 'Voice On' : 'Muted'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleRecenter}
            aria-label="Recenter map on current location"
            className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-full px-4 py-3 text-xs font-bold text-white shadow-lg transition sm:flex-none ${
              autoFollowPaused
                ? 'bg-blue-700 ring-2 ring-blue-300 hover:bg-blue-800'
                : 'bg-blue-600 shadow-blue-600/30 hover:bg-blue-700'
            }`}
          >
            <LocateFixed className="h-4 w-4" />
            Recenter
          </button>

          <button
            type="button"
            onClick={handleExit}
            aria-label="Exit Navigation"
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-white px-4 py-3 text-xs font-bold text-slate-800 shadow-lg ring-1 ring-slate-200 transition hover:bg-slate-50 sm:flex-none"
          >
            <X className="h-4 w-4 text-slate-600" />
            Exit Navigation
          </button>
        </div>
      </div>
    </div>
  );
}
