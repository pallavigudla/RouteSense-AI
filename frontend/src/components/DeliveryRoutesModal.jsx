import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  X,
  Truck,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  Download,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  Navigation,
  BarChart3,
  Crown,
  LocateFixed,
  RefreshCw,
} from 'lucide-react';
import LocationInput from './LocationInput';
import LiveNavigationMap from './LiveNavigationMap';
import { findRoutes } from '../services/api';
import {
  downloadDeliveryTripCsv,
  fetchDeliveryAnalytics,
  fetchDeliveryTrips,
  markStopDelivered,
  planDeliveryTrip,
  reorderDeliveryTrip,
} from '../services/economyApi';
import { formatArrivalTime, formatDistance, formatDuration } from '../utils/format';

function makeNumberedIcon(label, bg) {
  return L.divIcon({
    className: 'custom-pin',
    html: `<div style="display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9999px;background:${bg};color:#fff;font-weight:800;font-size:12px;border:2.5px solid #fff;box-shadow:0 3px 10px rgba(15,23,42,0.3);">${label}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

function MultiStopMap({ trip, fullScreen = false, onExitLive = null, onMarkDelivered = null, delivering = false }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const gpsRef = useRef(null);
  const [gpsPos, setGpsPos] = useState(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [16.5115, 80.616],
      zoom: 10,
      zoomControl: false,
    });
    L.control.zoom({ position: 'topright' }).addTo(map);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);
    mapRef.current = map;
    layerRef.current = L.layerGroup().addTo(map);

    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
      gpsRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerRef.current;
    if (!map || !group || !trip) return;
    group.clearLayers();
    const bounds = [];

    const coords = (trip.routeGeometry?.coordinates || []).map(([lon, lat]) => [lat, lon]);
    if (coords.length >= 2) {
      L.polyline(coords, {
        color: '#93c5fd',
        weight: 12,
        opacity: 0.45,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(group);
      L.polyline(coords, {
        color: '#2563eb',
        weight: 6,
        opacity: 0.96,
        lineCap: 'round',
        lineJoin: 'round',
      }).addTo(group);
      bounds.push(...coords);
    }

    if (trip.startingLocation) {
      const { lat, lon, shortName, displayName } = trip.startingLocation;
      L.marker([lat, lon], { icon: makeNumberedIcon('W', '#0f172a'), zIndexOffset: 700 })
        .bindPopup(`<strong>Warehouse:</strong> ${shortName || displayName}`)
        .addTo(group);
      bounds.push([lat, lon]);
    }

    for (const stop of trip.stops || []) {
      const color =
        stop.status === 'Completed'
          ? '#16a34a'
          : stop.status === 'Delayed'
          ? '#dc2626'
          : stop.status === 'At risk'
          ? '#ea580c'
          : '#2563eb';
      L.marker([stop.coordinates.lat, stop.coordinates.lon], {
        icon: makeNumberedIcon(stop.status === 'Completed' ? '✓' : String(stop.sequenceOrder), color),
        zIndexOffset: 650,
      })
        .bindPopup(
          `<strong>#${stop.sequenceOrder} ${stop.orderId}</strong><br/>${stop.shortName || stop.destination}<br/>Priority: ${stop.priority} · ${stop.arrivalProbability}% on-time`
        )
        .addTo(group);
      bounds.push([stop.coordinates.lat, stop.coordinates.lon]);
    }

    if (bounds.length >= 2) {
      map.fitBounds(L.latLngBounds(bounds), {
        paddingTopLeft: [40, fullScreen ? 90 : 40],
        paddingBottomRight: [60, fullScreen ? 150 : 40],
      });
    }
  }, [trip, fullScreen]);

  // Live GPS marker during Start Delivery Route
  useEffect(() => {
    if (!fullScreen || !navigator.geolocation) return;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        setGpsPos({ lat, lon });
        const map = mapRef.current;
        if (!map) return;
        if (!gpsRef.current) {
          gpsRef.current = L.marker([lat, lon], {
            icon: L.divIcon({
              className: 'custom-pin',
              html: `<div style="width:16px;height:16px;border-radius:9999px;background:#2563eb;border:3px solid #fff;box-shadow:0 2px 8px rgba(37,99,235,0.6);"></div>`,
              iconSize: [16, 16],
              iconAnchor: [8, 8],
            }),
            zIndexOffset: 900,
          }).addTo(map);
        } else {
          gpsRef.current.setLatLng([lat, lon]);
        }
      },
      () => {},
      { enableHighAccuracy: true, maximumAge: 5000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [fullScreen]);

  const nextStop = (trip?.stops || []).find((s) => s.status !== 'Completed');
  const remainingCount = (trip?.stops || []).filter((s) => s.status !== 'Completed').length;

  if (fullScreen) {
    return (
      <div className="fixed inset-0 z-[1100] isolate overflow-hidden bg-white">
        <div ref={containerRef} className="h-full w-full" />

        <div className="pointer-events-auto absolute left-3 top-3 z-[1110] max-w-[calc(100%-72px)] rounded-2xl border border-blue-100 bg-white/95 px-4 py-2.5 shadow-lg backdrop-blur sm:left-4 sm:top-4 sm:max-w-md">
          <div className="text-[10px] font-bold uppercase tracking-wide text-blue-600">
            Active Delivery Route
          </div>
          <div className="truncate text-sm font-extrabold text-[#0f2956]">
            {nextStop
              ? `Next: #${nextStop.sequenceOrder} ${nextStop.orderId} · ${nextStop.shortName}`
              : 'All deliveries completed!'}
          </div>
          <div className="text-[11px] text-slate-500">
            {remainingCount} stop{remainingCount === 1 ? '' : 's'} remaining
          </div>
        </div>

        <div className="pointer-events-none absolute bottom-4 left-3 right-3 z-[1110] flex flex-col gap-2.5 sm:bottom-5 sm:left-4 sm:right-4 sm:flex-row sm:items-end sm:justify-between">
          {nextStop && (
            <div className="pointer-events-auto rounded-3xl border border-blue-100 bg-white/95 px-5 py-4 shadow-xl backdrop-blur sm:min-w-[360px]">
              <div className="grid grid-cols-3 gap-3 divide-x divide-slate-200 text-xs">
                <div>
                  <div className="text-[11px] text-slate-500">Distance</div>
                  <div className="font-extrabold text-[#0f2956]">
                    {formatDistance(nextStop.legDistanceKm)}
                  </div>
                </div>
                <div className="pl-3">
                  <div className="text-[11px] text-slate-500">Est. Arrival</div>
                  <div className="font-extrabold text-blue-700">
                    {formatArrivalTime(nextStop.predictedArrival)}
                  </div>
                </div>
                <div className="pl-3">
                  <div className="text-[11px] text-slate-500">Deadline Risk</div>
                  <div className="font-extrabold text-[#0f2956]">
                    {nextStop.arrivalProbability}%
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={delivering}
                onClick={() => onMarkDelivered?.(nextStop.orderId)}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-full bg-green-600 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-green-700 disabled:opacity-60"
              >
                {delivering ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" />
                )}
                Mark as Delivered ({nextStop.orderId})
              </button>
            </div>
          )}

          <div className="pointer-events-auto flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                if (gpsPos && mapRef.current) mapRef.current.flyTo([gpsPos.lat, gpsPos.lon], 14);
              }}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-blue-600 px-5 py-3 text-xs font-bold text-white shadow-lg sm:flex-none"
            >
              <LocateFixed className="h-4 w-4" />
              Recenter
            </button>
            <button
              type="button"
              onClick={onExitLive}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-full bg-white px-5 py-3 text-xs font-bold text-slate-800 shadow-lg ring-1 ring-slate-200 sm:flex-none"
            >
              <X className="h-4 w-4" />
              Exit Delivery
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative isolate h-[340px] w-full overflow-hidden rounded-3xl border border-blue-100 bg-white shadow-sm">
      <div ref={containerRef} className="h-full w-full" />
    </div>
  );
}

function statusPillClass(status) {
  if (status === 'Completed') return 'bg-green-100 text-green-800';
  if (status === 'On track') return 'bg-blue-100 text-blue-800';
  if (status === 'At risk') return 'bg-amber-100 text-amber-800';
  if (status === 'Delayed') return 'bg-red-100 text-red-700';
  return 'bg-slate-100 text-slate-700';
}

function priorityClass(p) {
  if (p === 'High') return 'bg-red-50 text-red-700 border-red-200';
  if (p === 'Low') return 'bg-slate-50 text-slate-600 border-slate-200';
  return 'bg-amber-50 text-amber-700 border-amber-200';
}

export default function DeliveryRoutesModal({ open, onClose, user }) {
  const [tab, setTab] = useState('active'); // 'active' | 'plan' | 'analytics'
  const [trips, setTrips] = useState([]);
  const [activeTripId, setActiveTripId] = useState('');
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [liveMode, setLiveMode] = useState(false);
  const [liveNavLeg, setLiveNavLeg] = useState(null);
  const [liveNavLoading, setLiveNavLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Planner form state
  const [tripLabel, setTripLabel] = useState('Morning Dispatch');
  const [warehouseText, setWarehouseText] = useState('');
  const [warehouse, setWarehouse] = useState(null);
  const [returnToWarehouse, setReturnToWarehouse] = useState(false);
  const [draftStops, setDraftStops] = useState([
    {
      id: 1,
      orderId: 'ORD-101',
      text: '',
      destination: null,
      deadlineTime: '11:00',
      priority: 'High',
      unloadingMin: 10,
    },
    {
      id: 2,
      orderId: 'ORD-102',
      text: '',
      destination: null,
      deadlineTime: '12:00',
      priority: 'Medium',
      unloadingMin: 10,
    },
  ]);

  const activeTrip = trips.find((t) => t.tripId === activeTripId) || trips[0] || null;

  const loadAll = async () => {
    setLoading(true);
    setError('');
    try {
      const [tripsData, analyticsData] = await Promise.all([
        fetchDeliveryTrips(),
        fetchDeliveryAnalytics(),
      ]);
      const list = tripsData.trips || [];
      setTrips(list);
      if (!activeTripId && list.length) setActiveTripId(list[0].tripId);
      setAnalytics(analyticsData);
      if (list.length === 0) setTab('plan');
    } catch (err) {
      setError(err.message || 'Could not load delivery routes.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      setError('');
      setNotice('');
      loadAll();
    }
  }, [open]);

  if (!open) return null;

  const handleAddStop = () => {
    const nextNum = 100 + draftStops.length + 1;
    setDraftStops((prev) => [
      ...prev,
      {
        id: Date.now(),
        orderId: `ORD-${nextNum}`,
        text: '',
        destination: null,
        deadlineTime: '14:00',
        priority: 'Medium',
        unloadingMin: 10,
      },
    ]);
  };

  const moveDraftStop = (idx, dir) => {
    const target = idx + dir;
    if (target < 0 || target >= draftStops.length) return;
    const copy = [...draftStops];
    [copy[idx], copy[target]] = [copy[target], copy[idx]];
    setDraftStops(copy);
  };

  const handlePlanTrip = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!warehouse) {
      setError('Select a starting warehouse/pickup location from the suggestions.');
      return;
    }
    const validStops = draftStops.filter((s) => s.destination && s.deadlineTime);
    if (!validStops.length) {
      setError('Add at least one delivery destination from the suggestions.');
      return;
    }

    setBusy(true);
    try {
      const { trip } = await planDeliveryTrip({
        tripLabel,
        startingLocation: warehouse,
        returnToWarehouse,
        stops: validStops.map((s) => ({
          orderId: s.orderId,
          destination: s.destination,
          deadlineTime: s.deadlineTime,
          priority: s.priority,
          unloadingMin: Number(s.unloadingMin || 10),
        })),
      });
      setTrips((prev) => [trip, ...prev]);
      setActiveTripId(trip.tripId);
      setTab('active');
      setNotice('Delivery sequence optimized using cumulative arrival reliability.');
      fetchDeliveryAnalytics().then(setAnalytics).catch(() => {});
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const moveActiveStop = async (idx, dir) => {
    if (!activeTrip) return;
    const stops = [...activeTrip.stops];
    const target = idx + dir;
    if (target < 0 || target >= stops.length) return;
    if (stops[idx].status === 'Completed' || stops[target].status === 'Completed') return;
    [stops[idx], stops[target]] = [stops[target], stops[idx]];

    setBusy(true);
    setError('');
    try {
      const { trip } = await reorderDeliveryTrip(
        activeTrip.tripId,
        stops.map((s) => s.orderId)
      );
      setTrips((prev) => prev.map((t) => (t.tripId === trip.tripId ? trip : t)));
      setNotice('Sequence updated and cumulative arrival probabilities recalculated.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const applySuggestedSequence = async () => {
    if (!activeTrip?.suggestedSequence?.length) return;
    setBusy(true);
    setError('');
    try {
      const completedIds = activeTrip.stops
        .filter((s) => s.status === 'Completed')
        .map((s) => s.orderId);
      const { trip } = await reorderDeliveryTrip(activeTrip.tripId, [
        ...completedIds,
        ...activeTrip.suggestedSequence,
      ]);
      setTrips((prev) => prev.map((t) => (t.tripId === trip.tripId ? trip : t)));
      setNotice('Applied confirmed alternative sequence.');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const startTurnByTurnForStop = async (tripObj, stopObj, startOverride = null) => {
    if (!tripObj || !stopObj) return;
    setLiveNavLoading(true);
    setError('');
    try {
      const completedStops = (tripObj.stops || []).filter((s) => s.status === 'Completed');
      const lastCompleted = completedStops[completedStops.length - 1];
      const legOrigin = startOverride ||
        (lastCompleted
          ? {
              lat: lastCompleted.coordinates.lat,
              lon: lastCompleted.coordinates.lon,
              shortName: lastCompleted.shortName || lastCompleted.orderId,
              displayName: lastCompleted.destination || lastCompleted.shortName,
            }
          : {
              lat: tripObj.startingLocation.lat,
              lon: tripObj.startingLocation.lon,
              shortName: tripObj.startingLocation.shortName || 'Warehouse',
              displayName: tripObj.startingLocation.displayName || 'Warehouse',
            });

      const legDest = {
        lat: stopObj.coordinates.lat,
        lon: stopObj.coordinates.lon,
        shortName: stopObj.shortName || stopObj.orderId,
        displayName: stopObj.destination || stopObj.shortName,
      };

      const data = await findRoutes({
        originCoords: legOrigin,
        destinationCoords: legDest,
        arrivalDeadlineIso: stopObj.deadline,
        preference: 'reliable',
      });

      const bestRoute = data?.routes?.[0];
      if (!bestRoute) {
        throw new Error('Could not compute turn-by-turn route for this delivery stop.');
      }

      setLiveNavLeg({
        route: bestRoute,
        origin: data.origin || legOrigin,
        destination: data.destination || legDest,
        stop: stopObj,
      });
      setLiveMode(true);
    } catch (err) {
      // Fallback gracefully to the multi-stop overview live map if leg routing fails
      setLiveNavLeg(null);
      setLiveMode(true);
      setError(err.message || 'Turn-by-turn leg unavailable; showing full delivery route map.');
    } finally {
      setLiveNavLoading(false);
    }
  };

  const handleDeliverStop = async (orderId, fromLiveNav = false) => {
    if (!activeTrip) return;
    setBusy(true);
    setError('');
    try {
      const { trip } = await markStopDelivered(activeTrip.tripId, orderId);
      setTrips((prev) => prev.map((t) => (t.tripId === trip.tripId ? trip : t)));
      setNotice(`Marked ${orderId} as Delivered and recalculated remaining stops.`);
      fetchDeliveryAnalytics().then(setAnalytics).catch(() => {});

      if (fromLiveNav) {
        const deliveredStop = (activeTrip.stops || []).find((s) => s.orderId === orderId);
        const nextRemaining = (trip.stops || []).find((s) => s.status !== 'Completed');
        if (nextRemaining) {
          const nextOrigin = deliveredStop
            ? {
                lat: deliveredStop.coordinates.lat,
                lon: deliveredStop.coordinates.lon,
                shortName: deliveredStop.shortName || deliveredStop.orderId,
                displayName: deliveredStop.destination || deliveredStop.shortName,
              }
            : null;
          await startTurnByTurnForStop(trip, nextRemaining, nextOrigin);
        } else {
          setLiveMode(false);
          setLiveNavLeg(null);
          setNotice('All deliveries in this trip have been completed.');
        }
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  if (liveMode && activeTrip) {
    const remainingStops = (activeTrip.stops || []).filter((s) => s.status !== 'Completed');
    if (liveNavLeg?.route && liveNavLeg?.stop) {
      return (
        <LiveNavigationMap
          route={liveNavLeg.route}
          origin={liveNavLeg.origin}
          destination={liveNavLeg.destination}
          arrivalDeadlineIso={liveNavLeg.stop.deadline}
          preference="reliable"
          isPremium
          deliveryOrderId={liveNavLeg.stop.orderId}
          deliveryDeadlineIso={liveNavLeg.stop.deadline}
          remainingStopsCount={remainingStops.length}
          delivering={busy || liveNavLoading}
          onMarkDelivered={() => handleDeliverStop(liveNavLeg.stop.orderId, true)}
          onExit={() => {
            setLiveMode(false);
            setLiveNavLeg(null);
          }}
        />
      );
    }
    return (
      <MultiStopMap
        trip={activeTrip}
        fullScreen
        delivering={busy}
        onMarkDelivered={(id) => handleDeliverStop(id, true)}
        onExitLive={() => {
          setLiveMode(false);
          setLiveNavLeg(null);
        }}
      />
    );
  }

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-sm sm:p-5">
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl border border-blue-100 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-blue-100 px-5 py-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white">
              <Truck className="h-5 w-5" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-extrabold text-[#0f2956]">Delivery Routes</h2>
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-300/95 px-2.5 py-0.5 text-[10px] font-extrabold text-slate-900">
                  <Crown className="h-3 w-3 fill-slate-900" />
                  Premium
                </span>
              </div>
              <p className="text-[11px] text-slate-500">
                Manage multiple deliveries and reduce the risk of missed delivery deadlines.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close delivery routes"
            className="rounded-full bg-slate-100 p-2 text-slate-600 hover:bg-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-1.5 overflow-x-auto border-b border-blue-100 bg-blue-50/40 px-5 py-2">
          {[
            { id: 'active', label: 'Active Trip & Sequence', Icon: Navigation },
            { id: 'plan', label: 'Plan Delivery Trip', Icon: Plus },
            { id: 'analytics', label: 'Delivery Analytics', Icon: BarChart3 },
          ].map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                tab === id ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-blue-100/70'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          {error && (
            <div className="mb-4 rounded-2xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs font-semibold text-red-700">
              {error}
            </div>
          )}
          {notice && (
            <div className="mb-4 rounded-2xl border border-green-200 bg-green-50 px-4 py-2.5 text-xs font-semibold text-green-800">
              {notice}
            </div>
          )}

          {loading ? (
            <div className="flex items-center justify-center py-14 text-sm font-semibold text-blue-600">
              <Loader2 className="mr-2 h-5 w-5 animate-spin" />
              Calculating multi-stop delivery routes...
            </div>
          ) : (
            <>
              {/* ACTIVE TRIP TAB */}
              {tab === 'active' &&
                (!activeTrip ? (
                  <div className="py-12 text-center">
                    <p className="text-sm text-slate-600">No delivery trips yet.</p>
                    <button
                      type="button"
                      onClick={() => setTab('plan')}
                      className="mt-3 rounded-full bg-blue-600 px-5 py-2 text-xs font-bold text-white"
                    >
                      Plan Your First Delivery Trip
                    </button>
                  </div>
                ) : (
                  <div className="space-y-5">
                    {/* Trip Picker & Action Bar */}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        {trips.length > 1 && (
                          <select
                            value={activeTrip.tripId}
                            onChange={(e) => setActiveTripId(e.target.value)}
                            className="rounded-full border border-blue-200 bg-white px-3.5 py-2 text-xs font-bold text-[#0f2956]"
                          >
                            {trips.map((t) => (
                              <option key={t.tripId} value={t.tripId}>
                                {t.tripLabel} ({t.stops.length} stops)
                              </option>
                            ))}
                          </select>
                        )}
                        <span className="rounded-full bg-blue-50 px-3 py-1 text-[11px] font-bold text-blue-700">
                          {formatDistance(activeTrip.totalDistance)} ·{' '}
                          {formatDuration(activeTrip.predictedTotalTime)} driving
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            downloadDeliveryTripCsv(activeTrip.tripId).catch((e) =>
                              setError(e.message)
                            )
                          }
                          className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-white px-3.5 py-2 text-xs font-bold text-blue-700 hover:bg-blue-50"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Download CSV
                        </button>
                        <button
                          type="button"
                          disabled={liveNavLoading || !(activeTrip.stops || []).some((s) => s.status !== 'Completed')}
                          onClick={() => {
                            const nextStop = (activeTrip.stops || []).find(
                              (s) => s.status !== 'Completed'
                            );
                            if (nextStop) {
                              startTurnByTurnForStop(activeTrip, nextStop);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-700 disabled:opacity-60"
                        >
                          {liveNavLoading ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Navigation className="h-3.5 w-3.5" />
                          )}
                          Start Delivery Route
                        </button>
                      </div>
                    </div>

                    {/* Smart Delay Alerts */}
                    {activeTrip.alerts?.length > 0 && (
                      <div className="space-y-1.5 rounded-2xl border border-amber-200 bg-amber-50 p-3.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-amber-900">
                            <AlertTriangle className="h-4 w-4 text-amber-600" />
                            Smart Delivery Alerts
                          </span>
                          {activeTrip.suggestedSequence?.length > 0 && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={applySuggestedSequence}
                              className="inline-flex items-center gap-1 rounded-full bg-amber-600 px-3 py-1 text-[11px] font-bold text-white hover:bg-amber-700"
                            >
                              <RefreshCw className="h-3 w-3" />
                              Apply Suggested Sequence
                            </button>
                          )}
                        </div>
                        {activeTrip.alerts.map((a, idx) => (
                          <div key={idx} className="text-xs text-amber-900">
                            • {a.message}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Multi-Stop Map with Numbered Markers & Continuous Geometry */}
                    <MultiStopMap trip={activeTrip} />

                    {/* Delivery Sequence Table */}
                    <div className="overflow-x-auto rounded-2xl border border-slate-200">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-blue-50 text-[#0f2956]">
                          <tr>
                            <th className="px-3 py-2.5 font-bold">#</th>
                            <th className="px-3 py-2.5 font-bold">Order ID</th>
                            <th className="px-3 py-2.5 font-bold">Destination</th>
                            <th className="px-3 py-2.5 font-bold">Priority</th>
                            <th className="px-3 py-2.5 font-bold">Deadline</th>
                            <th className="px-3 py-2.5 font-bold">Predicted ETA</th>
                            <th className="px-3 py-2.5 font-bold">P95 Arrival</th>
                            <th className="px-3 py-2.5 font-bold">Leg</th>
                            <th className="px-3 py-2.5 font-bold">On-Time %</th>
                            <th className="px-3 py-2.5 font-bold">Status</th>
                            <th className="px-3 py-2.5 font-bold">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {activeTrip.stops.map((s, idx) => (
                            <tr key={s.orderId} className="hover:bg-slate-50/70">
                              <td className="px-3 py-2.5 font-extrabold text-blue-700">
                                {s.sequenceOrder}
                              </td>
                              <td className="px-3 py-2.5 font-bold">{s.orderId}</td>
                              <td className="max-w-[180px] truncate px-3 py-2.5 font-medium">
                                {s.shortName || s.destination}
                              </td>
                              <td className="px-3 py-2.5">
                                <span
                                  className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${priorityClass(
                                    s.priority
                                  )}`}
                                >
                                  {s.priority}
                                </span>
                              </td>
                              <td className="px-3 py-2.5 whitespace-nowrap">
                                {formatArrivalTime(s.deadline)}
                              </td>
                              <td className="px-3 py-2.5 whitespace-nowrap font-semibold">
                                {formatArrivalTime(s.predictedArrival)}
                              </td>
                              <td className="px-3 py-2.5 whitespace-nowrap text-slate-600">
                                {formatArrivalTime(s.p95Arrival)}
                              </td>
                              <td className="px-3 py-2.5 whitespace-nowrap text-slate-600">
                                {formatDistance(s.legDistanceKm)} ·{' '}
                                {formatDuration(s.legTravelTimeMin)}
                              </td>
                              <td className="px-3 py-2.5 font-extrabold text-blue-700">
                                {s.arrivalProbability}%
                              </td>
                              <td className="px-3 py-2.5">
                                <span
                                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold whitespace-nowrap ${statusPillClass(
                                    s.status
                                  )}`}
                                >
                                  {s.status}
                                </span>
                              </td>
                              <td className="px-3 py-2.5 whitespace-nowrap">
                                {s.status !== 'Completed' ? (
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      disabled={busy || idx === 0}
                                      onClick={() => moveActiveStop(idx, -1)}
                                      title="Move earlier"
                                      className="rounded p-1 hover:bg-slate-200 disabled:opacity-30"
                                    >
                                      <ArrowUp className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busy || idx === activeTrip.stops.length - 1}
                                      onClick={() => moveActiveStop(idx, 1)}
                                      title="Move later"
                                      className="rounded p-1 hover:bg-slate-200 disabled:opacity-30"
                                    >
                                      <ArrowDown className="h-3.5 w-3.5" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => handleDeliverStop(s.orderId)}
                                      className="ml-1 rounded-full bg-green-600 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-green-700"
                                    >
                                      Mark Delivered
                                    </button>
                                  </div>
                                ) : (
                                  <span className="text-[11px] font-semibold text-green-700">
                                    {formatArrivalTime(s.actualCompletionTime)}
                                  </span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <p className="text-[11px] text-slate-500">
                      Traffic: {activeTrip.trafficSummary} · Weather: {activeTrip.weatherSummary}.
                      Sequence uses a deadline-priority heuristic with local swap improvement and
                      cumulative correlated arrival simulation.
                    </p>
                  </div>
                ))}

              {/* PLAN TRIP TAB */}
              {tab === 'plan' && (
                <form onSubmit={handlePlanTrip} className="space-y-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <input
                      type="text"
                      required
                      placeholder="Trip label (e.g., Afternoon Courier Run)"
                      value={tripLabel}
                      onChange={(e) => setTripLabel(e.target.value)}
                      className="rounded-full border border-slate-300 bg-white px-4 py-2.5 text-xs font-medium focus:border-blue-600 focus:outline-none"
                    />
                    <label className="flex items-center gap-2 rounded-full border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-700">
                      <input
                        type="checkbox"
                        checked={returnToWarehouse}
                        onChange={(e) => setReturnToWarehouse(e.target.checked)}
                        className="rounded text-blue-600"
                      />
                      Return to starting warehouse after last delivery
                    </label>
                  </div>

                  <LocationInput
                    id="del-warehouse"
                    label="Starting warehouse / pickup location"
                    placeholder="Search warehouse or pickup point"
                    value={warehouseText}
                    onChangeText={(v) => {
                      setWarehouseText(v);
                      setWarehouse(null);
                    }}
                    onSelectLocation={(loc) => {
                      setWarehouseText(loc.displayName);
                      setWarehouse(loc);
                    }}
                  />

                  <div className="space-y-3">
                    {draftStops.map((stop, idx) => (
                      <div
                        key={stop.id}
                        className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5"
                      >
                        <div className="mb-2 flex items-center justify-between">
                          <span className="text-xs font-extrabold text-[#0f2956]">
                            Delivery Stop #{idx + 1}
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              disabled={idx === 0}
                              onClick={() => moveDraftStop(idx, -1)}
                              className="rounded p-1 hover:bg-slate-200 disabled:opacity-30"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              disabled={idx === draftStops.length - 1}
                              onClick={() => moveDraftStop(idx, 1)}
                              className="rounded p-1 hover:bg-slate-200 disabled:opacity-30"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                            {draftStops.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setDraftStops((prev) => prev.filter((s) => s.id !== stop.id))
                                }
                                className="rounded p-1 text-red-500 hover:bg-red-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
                          <div className="sm:col-span-2">
                            <label className="mb-1 block text-[11px] font-medium text-slate-500">
                              Order ID
                            </label>
                            <input
                              type="text"
                              value={stop.orderId}
                              onChange={(e) =>
                                setDraftStops((prev) =>
                                  prev.map((s) =>
                                    s.id === stop.id ? { ...s, orderId: e.target.value } : s
                                  )
                                )
                              }
                              className="w-full rounded-full border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                            />
                          </div>
                          <div className="sm:col-span-5">
                            <LocationInput
                              id={`del-stop-${stop.id}`}
                              label="Destination"
                              placeholder="Search village, town, or address"
                              value={stop.text}
                              onChangeText={(v) =>
                                setDraftStops((prev) =>
                                  prev.map((s) =>
                                    s.id === stop.id ? { ...s, text: v, destination: null } : s
                                  )
                                )
                              }
                              onSelectLocation={(loc) =>
                                setDraftStops((prev) =>
                                  prev.map((s) =>
                                    s.id === stop.id
                                      ? { ...s, text: loc.displayName, destination: loc }
                                      : s
                                  )
                                )
                              }
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="mb-1 block text-[11px] font-medium text-slate-500">
                              Deadline
                            </label>
                            <input
                              type="time"
                              value={stop.deadlineTime}
                              onChange={(e) =>
                                setDraftStops((prev) =>
                                  prev.map((s) =>
                                    s.id === stop.id ? { ...s, deadlineTime: e.target.value } : s
                                  )
                                )
                              }
                              className="w-full rounded-full border border-slate-300 bg-white px-3 py-2 text-xs"
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="mb-1 block text-[11px] font-medium text-slate-500">
                              Priority
                            </label>
                            <select
                              value={stop.priority}
                              onChange={(e) =>
                                setDraftStops((prev) =>
                                  prev.map((s) =>
                                    s.id === stop.id ? { ...s, priority: e.target.value } : s
                                  )
                                )
                              }
                              className="w-full rounded-full border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                            >
                              <option value="High">High</option>
                              <option value="Medium">Medium</option>
                              <option value="Low">Low</option>
                            </select>
                          </div>
                          <div className="sm:col-span-1">
                            <label className="mb-1 block text-[11px] font-medium text-slate-500">
                              Unload
                            </label>
                            <input
                              type="number"
                              min="0"
                              max="120"
                              value={stop.unloadingMin}
                              onChange={(e) =>
                                setDraftStops((prev) =>
                                  prev.map((s) =>
                                    s.id === stop.id ? { ...s, unloadingMin: e.target.value } : s
                                  )
                                )
                              }
                              className="w-full rounded-full border border-slate-300 bg-white px-2 py-2 text-xs text-center"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={handleAddStop}
                      className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-white px-4 py-2.5 text-xs font-bold text-blue-700 hover:bg-blue-50"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add Delivery Stop
                    </button>
                    <button
                      type="submit"
                      disabled={busy}
                      className="inline-flex items-center gap-2 rounded-full bg-blue-600 px-6 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-blue-700 disabled:opacity-60"
                    >
                      {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                      Optimize Delivery Sequence
                    </button>
                  </div>
                </form>
              )}

              {/* ANALYTICS TAB */}
              {tab === 'analytics' && analytics && (
                <div className="space-y-4">
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
                    {[
                      { label: 'Total Deliveries', value: analytics.totalDeliveries },
                      { label: 'Completed', value: analytics.completedDeliveries },
                      { label: 'Pending', value: analytics.pendingDeliveries },
                      { label: 'On-Time (Observed)', value: analytics.onTimeDeliveries },
                      { label: 'Delayed (Observed)', value: analytics.delayedDeliveries },
                    ].map((card) => (
                      <div
                        key={card.label}
                        className="rounded-2xl border border-slate-200 bg-white p-3.5"
                      >
                        <div className="text-[11px] text-slate-500">{card.label}</div>
                        <div className="mt-0.5 text-xl font-extrabold text-[#0f2956]">
                          {card.value}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-2xl border border-green-200 bg-green-50 p-4">
                      <div className="text-[11px] font-bold text-green-800">
                        Observed On-Time Rate
                      </div>
                      <div className="mt-1 text-2xl font-extrabold text-green-700">
                        {analytics.observedOnTimeRate !== null
                          ? `${analytics.observedOnTimeRate}%`
                          : 'No completed deliveries yet'}
                      </div>
                    </div>
                    <div className="rounded-2xl border border-blue-200 bg-blue-50 p-4">
                      <div className="text-[11px] font-bold text-blue-800">
                        Avg. Predicted Reliability
                      </div>
                      <div className="mt-1 text-2xl font-extrabold text-blue-700">
                        {analytics.avgPredictedReliability !== null
                          ? `${analytics.avgPredictedReliability}%`
                          : '—'}
                      </div>
                    </div>
                    <div className="rounded-2xl border border-slate-200 bg-white p-4">
                      <div className="text-[11px] font-bold text-slate-500">
                        Total Distance Travelled
                      </div>
                      <div className="mt-1 text-2xl font-extrabold text-[#0f2956]">
                        {formatDistance(analytics.totalDistanceKm)}
                      </div>
                    </div>
                    <div className="rounded-2xl border border-slate-200 bg-white p-4">
                      <div className="text-[11px] font-bold text-slate-500">
                        Total Recorded Travel Time
                      </div>
                      <div className="mt-1 text-2xl font-extrabold text-[#0f2956]">
                        {formatDuration(analytics.totalRecordedTravelMin)}
                      </div>
                    </div>
                  </div>

                  <p className="text-xs text-slate-500">{analytics.note}</p>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
