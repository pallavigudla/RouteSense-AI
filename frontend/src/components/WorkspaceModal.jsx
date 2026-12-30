import React, { useEffect, useState } from 'react';
import {
  X,
  Bookmark,
  Bell,
  BarChart3,
  Trash2,
  Download,
  Loader2,
  AlertCircle,
  Lock,
  Crown,
} from 'lucide-react';
import LocationInput from './LocationInput';
import {
  downloadJourneyReportCsv,
  fetchAnalytics,
  fetchSavedRoutes,
  fetchTravelHistory,
  getDepartureRecommendation,
  logJourney,
  removeSavedRoute,
  saveFavouriteRoute,
} from '../services/economyApi';
import { formatArrivalTime, formatDuration } from '../utils/format';

export default function WorkspaceModal({
  open,
  initialTab = 'saved',
  onClose,
  user,
  onOpenPricing,
  onLoadSavedRoute,
}) {
  const [tab, setTab] = useState(initialTab);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Saved routes state
  const [savedRoutes, setSavedRoutes] = useState([]);
  const [routeName, setRouteName] = useState('Home to College');
  const [srOriginText, setSrOriginText] = useState('');
  const [srOrigin, setSrOrigin] = useState(null);
  const [srDestText, setSrDestText] = useState('');
  const [srDest, setSrDest] = useState(null);
  const [srDeadline, setSrDeadline] = useState('09:00');
  const [savingRoute, setSavingRoute] = useState(false);

  // Departure planner state
  const [recDeadline, setRecDeadline] = useState('09:00');
  const [recP95, setRecP95] = useState('45');
  const [recBuffer, setRecBuffer] = useState('5');
  const [recResult, setRecResult] = useState(null);
  const [notifPerm, setNotifPerm] = useState(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );

  // History & analytics state
  const [history, setHistory] = useState([]);
  const [analytics, setAnalytics] = useState(null);
  const [tripForm, setTripForm] = useState({
    routeLabel: '',
    predictedTravelTime: '',
    observedTravelTime: '',
    onTimeProbability: '88',
  });

  const isPremium =
    user?.subscriptionPlan === 'premium' && user?.subscriptionStatus === 'active';

  useEffect(() => {
    if (open) {
      setTab(initialTab);
      setError('');
      setNotice('');
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open || !isPremium) return;
    if (tab === 'saved') {
      fetchSavedRoutes().then((d) => setSavedRoutes(d.routes || [])).catch(() => {});
    }
    if (tab === 'analytics') {
      fetchTravelHistory().then((d) => setHistory(d.history || [])).catch(() => {});
      fetchAnalytics().then((d) => setAnalytics(d)).catch(() => {});
    }
  }, [open, tab, isPremium]);

  if (!open) return null;

  const handleSaveRoute = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (!srOrigin || !srDest) {
      setError('Select both origin and destination from the dropdown.');
      return;
    }
    setSavingRoute(true);
    try {
      const { route } = await saveFavouriteRoute({
        routeName,
        origin: srOrigin,
        destination: srDest,
        deadline: srDeadline,
      });
      setSavedRoutes((prev) => [route, ...prev]);
      setNotice(`Saved "${route.routeName}".`);
    } catch (err) {
      setError(err.message);
    } finally {
      setSavingRoute(false);
    }
  };

  const handleDeleteSaved = async (id) => {
    try {
      await removeSavedRoute(id);
      setSavedRoutes((prev) => prev.filter((r) => r.id !== id));
    } catch (err) {
      setError(err.message);
    }
  };

  const handleCalcDeparture = async (e) => {
    e.preventDefault();
    setError('');
    try {
      const res = await getDepartureRecommendation({
        arrivalDeadlineTime: recDeadline,
        p95TravelTimeMin: Number(recP95),
        safetyBufferMin: Number(recBuffer),
      });
      setRecResult(res);
      if (notifPerm === 'granted' && res.shouldLeaveNow) {
        new Notification('RouteSense AI Departure Alert', {
          body: 'Leave now to stay ahead of your P95 travel-time deadline window.',
        });
      }
    } catch (err) {
      setError(err.message);
    }
  };

  const handleEnableNotifications = async () => {
    if (typeof Notification === 'undefined') return;
    const res = await Notification.requestPermission();
    setNotifPerm(res);
    if (res === 'granted') {
      new Notification('RouteSense AI Alerts Enabled', {
        body: 'You will receive smart deadline risk alerts during active journeys.',
      });
    }
  };

  const handleLogTrip = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const { entry } = await logJourney({
        routeDetails: {
          routeLabel: tripForm.routeLabel || 'Daily commute',
        },
        predictedTravelTime: Number(tripForm.predictedTravelTime),
        observedTravelTime: tripForm.observedTravelTime
          ? Number(tripForm.observedTravelTime)
          : null,
        onTimeProbability: Number(tripForm.onTimeProbability),
      });
      setHistory((prev) => [entry, ...prev]);
      const fresh = await fetchAnalytics();
      setAnalytics(fresh);
      setTripForm({
        routeLabel: '',
        predictedTravelTime: '',
        observedTravelTime: '',
        onTimeProbability: '88',
      });
      setNotice('Journey saved to your personal travel history.');
    } catch (err) {
      setError(err.message);
    }
  };

  const tabs = [
    { id: 'saved', label: 'Saved Routes', Icon: Bookmark },
    { id: 'departure', label: 'Departure Planner', Icon: Bell },
    { id: 'analytics', label: 'History & Analytics', Icon: BarChart3 },
  ];

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-sm sm:p-5">
      <div className="relative flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-blue-100 bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-blue-100 bg-white px-5 py-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <h2 className="text-lg font-extrabold text-[#0f2956]">
              {user?.name || 'Premium'} Features
            </h2>
            {isPremium && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-300/95 px-2.5 py-0.5 text-[10px] font-extrabold text-slate-900">
                <Crown className="h-3 w-3 fill-slate-900" />
                Premium
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close premium features"
            className="rounded-full bg-slate-100 p-2 text-slate-600 hover:bg-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-1.5 overflow-x-auto border-b border-blue-100 bg-blue-50/40 px-4 py-2 sm:px-6">
          {tabs.map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                setError('');
                setNotice('');
              }}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                tab === id
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-blue-100/70'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-5 sm:p-6">
          {!isPremium ? (
            <div className="flex flex-col items-center justify-center rounded-3xl border border-blue-100 bg-blue-50/50 px-6 py-12 text-center">
              <Lock className="h-8 w-8 text-blue-500" />
              <h3 className="mt-3 text-base font-extrabold text-[#0f2956]">
                Premium Subscription Required
              </h3>
              <p className="mt-1 max-w-md text-xs text-slate-600">
                Upgrade to RouteSense AI Premium (₹99 / 30 days) to unlock this feature.
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenPricing();
                }}
                className="mt-4 rounded-full bg-blue-600 px-5 py-2 text-xs font-bold text-white hover:bg-blue-700"
              >
                View Plans
              </button>
            </div>
          ) : (
            <>
              {error && (
                <div className="mb-4 flex items-center gap-2 rounded-2xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  {error}
                </div>
              )}
              {notice && (
                <div className="mb-4 rounded-2xl border border-green-200 bg-green-50 px-3.5 py-2.5 text-xs font-semibold text-green-800">
                  {notice}
                </div>
              )}

              {/* SAVED ROUTES */}
              {tab === 'saved' && (
                <div className="space-y-5">
                  <form
                    onSubmit={handleSaveRoute}
                    className="space-y-3 rounded-2xl border border-blue-100 bg-slate-50/70 p-4"
                  >
                    <div className="text-sm font-extrabold text-[#0f2956]">
                      Save Favourite Route
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <input
                        type="text"
                        required
                        placeholder="e.g., Home to College / Home to Office"
                        value={routeName}
                        onChange={(e) => setRouteName(e.target.value)}
                        className="rounded-full border border-slate-300 bg-white px-4 py-2 text-xs font-medium focus:border-blue-600 focus:outline-none"
                      />
                      <input
                        type="time"
                        value={srDeadline}
                        onChange={(e) => setSrDeadline(e.target.value)}
                        className="rounded-full border border-slate-300 bg-white px-4 py-2 text-xs font-medium focus:border-blue-600 focus:outline-none"
                      />
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <LocationInput
                        id="sr-origin"
                        label="Origin"
                        placeholder="Search starting place"
                        value={srOriginText}
                        onChangeText={(v) => {
                          setSrOriginText(v);
                          setSrOrigin(null);
                        }}
                        onSelectLocation={(loc) => {
                          setSrOriginText(loc.displayName);
                          setSrOrigin(loc);
                        }}
                      />
                      <LocationInput
                        id="sr-dest"
                        label="Destination"
                        placeholder="Search destination"
                        value={srDestText}
                        onChangeText={(v) => {
                          setSrDestText(v);
                          setSrDest(null);
                        }}
                        onSelectLocation={(loc) => {
                          setSrDestText(loc.displayName);
                          setSrDest(loc);
                        }}
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={savingRoute}
                      className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-5 py-2 text-xs font-bold text-white hover:bg-blue-700"
                    >
                      {savingRoute && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      Save Route
                    </button>
                  </form>

                  <div className="space-y-2.5">
                    {savedRoutes.length === 0 ? (
                      <p className="text-xs text-slate-500">
                        No saved routes yet. Save your daily commute above.
                      </p>
                    ) : (
                      savedRoutes.map((sr) => (
                        <div
                          key={sr.id}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3"
                        >
                          <div className="min-w-0">
                            <div className="text-sm font-extrabold text-[#0f2956]">
                              {sr.routeName}
                            </div>
                            <div className="truncate text-xs text-slate-500">
                              {sr.origin?.shortName} → {sr.destination?.shortName} · Deadline{' '}
                              {sr.deadline}
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                onLoadSavedRoute?.(sr);
                                onClose();
                              }}
                              className="rounded-full bg-blue-50 px-3.5 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100"
                            >
                              Load
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteSaved(sr.id)}
                              aria-label="Delete saved route"
                              className="rounded-full p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}

              {/* DEPARTURE PLANNER */}
              {tab === 'departure' && (
                <div className="space-y-4">
                  <div className="rounded-2xl border border-blue-100 bg-blue-50/50 p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-extrabold text-[#0f2956]">
                          Recommended Departure Time (P95 Prediction)
                        </h3>
                        <p className="text-[11px] text-slate-500">
                          Calculated from your arrival deadline minus P95 travel time and buffer.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleEnableNotifications}
                        className="inline-flex items-center gap-1 rounded-full border border-blue-200 bg-white px-3.5 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-50"
                      >
                        <Bell className="h-3.5 w-3.5" />
                        {notifPerm === 'granted' ? 'Smart Alerts On' : 'Enable Browser Alerts'}
                      </button>
                    </div>

                    <form
                      onSubmit={handleCalcDeparture}
                      className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-4"
                    >
                      <input
                        type="time"
                        value={recDeadline}
                        onChange={(e) => setRecDeadline(e.target.value)}
                        className="rounded-full border border-slate-300 bg-white px-3.5 py-2 text-xs"
                      />
                      <input
                        type="number"
                        min="1"
                        placeholder="P95 travel time (min)"
                        value={recP95}
                        onChange={(e) => setRecP95(e.target.value)}
                        className="rounded-full border border-slate-300 bg-white px-3.5 py-2 text-xs"
                      />
                      <input
                        type="number"
                        min="0"
                        max="60"
                        placeholder="Buffer (min)"
                        value={recBuffer}
                        onChange={(e) => setRecBuffer(e.target.value)}
                        className="rounded-full border border-slate-300 bg-white px-3.5 py-2 text-xs"
                      />
                      <button
                        type="submit"
                        className="rounded-full bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700"
                      >
                        Calculate Leave Time
                      </button>
                    </form>

                    {recResult && (
                      <div
                        className={`mt-4 rounded-xl px-4 py-3 text-xs font-semibold ${
                          recResult.shouldLeaveNow
                            ? 'border border-red-200 bg-red-50 text-red-700'
                            : 'border border-green-200 bg-green-50 text-green-800'
                        }`}
                      >
                        Recommended departure:{' '}
                        <strong>{formatArrivalTime(recResult.recommendedDepartureIso)}</strong>{' '}
                        ({recResult.p95TravelTimeMin} min P95 + {recResult.safetyBufferMin} min
                        buffer).
                        {recResult.deadlineRiskAlert ? ` ${recResult.deadlineRiskAlert}` : ''}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* HISTORY & ANALYTICS */}
              {tab === 'analytics' && (
                <div className="space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-medium text-slate-500">
                      Predicted and actual observed travel times are displayed separately.
                    </div>
                    <button
                      type="button"
                      onClick={() => downloadJourneyReportCsv().catch((e) => setError(e.message))}
                      className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-white px-3.5 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-50"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download Journey Report (CSV)
                    </button>
                  </div>

                  {analytics && (
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <div className="rounded-2xl border border-slate-200 bg-white p-3">
                        <div className="text-[11px] text-slate-500">Journeys Logged</div>
                        <div className="text-lg font-extrabold text-[#0f2956]">
                          {analytics.totalJourneys}
                        </div>
                      </div>
                      <div className="rounded-2xl border border-slate-200 bg-white p-3">
                        <div className="text-[11px] text-slate-500">Avg. Predicted</div>
                        <div className="text-lg font-extrabold text-blue-700">
                          {analytics.avgPredictedTimeMin !== null
                            ? formatDuration(analytics.avgPredictedTimeMin)
                            : '—'}
                        </div>
                      </div>
                      <div className="rounded-2xl border border-slate-200 bg-white p-3">
                        <div className="text-[11px] text-slate-500">Avg. Observed</div>
                        <div className="text-lg font-extrabold text-green-700">
                          {analytics.avgObservedTimeMin !== null
                            ? formatDuration(analytics.avgObservedTimeMin)
                            : '—'}
                        </div>
                      </div>
                      <div className="rounded-2xl border border-slate-200 bg-white p-3">
                        <div className="text-[11px] text-slate-500">Avg. On-Time %</div>
                        <div className="text-lg font-extrabold text-[#0f2956]">
                          {analytics.avgOnTimeProbability !== null
                            ? `${analytics.avgOnTimeProbability}%`
                            : '—'}
                        </div>
                      </div>
                    </div>
                  )}

                  <form
                    onSubmit={handleLogTrip}
                    className="grid grid-cols-1 gap-2.5 rounded-2xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-5"
                  >
                    <input
                      required
                      type="text"
                      placeholder="Journey label"
                      value={tripForm.routeLabel}
                      onChange={(e) => setTripForm({ ...tripForm, routeLabel: e.target.value })}
                      className="rounded-full border border-slate-300 bg-white px-3 py-2 text-xs"
                    />
                    <input
                      required
                      type="number"
                      min="1"
                      placeholder="Predicted (min)"
                      value={tripForm.predictedTravelTime}
                      onChange={(e) =>
                        setTripForm({ ...tripForm, predictedTravelTime: e.target.value })
                      }
                      className="rounded-full border border-slate-300 bg-white px-3 py-2 text-xs"
                    />
                    <input
                      type="number"
                      min="1"
                      placeholder="Observed (min)"
                      value={tripForm.observedTravelTime}
                      onChange={(e) =>
                        setTripForm({ ...tripForm, observedTravelTime: e.target.value })
                      }
                      className="rounded-full border border-slate-300 bg-white px-3 py-2 text-xs"
                    />
                    <input
                      required
                      type="number"
                      min="0"
                      max="100"
                      placeholder="On-time %"
                      value={tripForm.onTimeProbability}
                      onChange={(e) =>
                        setTripForm({ ...tripForm, onTimeProbability: e.target.value })
                      }
                      className="rounded-full border border-slate-300 bg-white px-3 py-2 text-xs"
                    />
                    <button
                      type="submit"
                      className="rounded-full bg-blue-600 px-4 py-2 text-xs font-bold text-white hover:bg-blue-700"
                    >
                      Record Journey
                    </button>
                  </form>

                  <div className="overflow-x-auto rounded-2xl border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-blue-50 text-[#0f2956]">
                        <tr>
                          <th className="px-3.5 py-2.5 font-bold">Route</th>
                          <th className="px-3.5 py-2.5 font-bold">Predicted Time</th>
                          <th className="px-3.5 py-2.5 font-bold">Observed Time</th>
                          <th className="px-3.5 py-2.5 font-bold">On-Time %</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {history.length === 0 ? (
                          <tr>
                            <td colSpan={4} className="px-3.5 py-4 text-center text-slate-500">
                              No journeys recorded yet.
                            </td>
                          </tr>
                        ) : (
                          history.map((h) => (
                            <tr key={h.id}>
                              <td className="px-3.5 py-2 font-semibold">
                                {h.routeDetails?.routeLabel || 'Journey'}
                              </td>
                              <td className="px-3.5 py-2">
                                {formatDuration(h.predictedTravelTime)}
                              </td>
                              <td className="px-3.5 py-2">
                                {h.observedTravelTime !== null ? (
                                  <span className="font-semibold text-green-700">
                                    {formatDuration(h.observedTravelTime)}
                                  </span>
                                ) : (
                                  <span className="text-slate-400">Not recorded</span>
                                )}
                              </td>
                              <td className="px-3.5 py-2 font-bold text-blue-700">
                                {h.onTimeProbability}%
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
