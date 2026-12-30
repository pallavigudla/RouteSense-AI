import React, { useEffect, useState } from 'react';
import { AlertTriangle, Clock, MapPin, Navigation, ShieldAlert } from 'lucide-react';
import Header from './components/Header';
import RouteForm from './components/RouteForm';
import RouteMap from './components/RouteMap';
import RouteCard from './components/RouteCard';
import PreferenceCards from './components/PreferenceCards';
import PricingModal from './components/PricingModal';
import WorkspaceModal from './components/WorkspaceModal';
import DeliveryRoutesModal from './components/DeliveryRoutesModal';
import AuthModal from './components/AuthModal';
import UserProfileModal from './components/UserProfileModal';
import LiveNavigationMap from './components/LiveNavigationMap';
import { findRoutes, rerankRoutes } from './services/api';
import {
  authLogout,
  authMe,
  getStoredToken,
  saveUserRouteHistory,
  setStoredToken,
} from './services/economyApi';
import {
  defaultDeadlineTime,
  formatArrivalTime,
  preferenceDisplayName,
} from './utils/format';

export default function App() {
  const [originQuery, setOriginQuery] = useState('');
  const [originCoords, setOriginCoords] = useState(null);
  const [destinationQuery, setDestinationQuery] = useState('');
  const [destinationCoords, setDestinationCoords] = useState(null);
  const [deadlineTime, setDeadlineTime] = useState(() => defaultDeadlineTime(90));
  // User must actively select Fastest, Shortest, or Reliable before clicking Find Routes
  const [preference, setPreference] = useState(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [confirmation, setConfirmation] = useState(null);
  const [result, setResult] = useState(null);
  const [selectedRouteId, setSelectedRouteId] = useState(null);
  const [userLocation, setUserLocation] = useState(null);
  const [liveNavActive, setLiveNavActive] = useState(false);

  // Optional Economy / Premium modals (never opened automatically!)
  const [user, setUser] = useState(null);
  const [pricingOpen, setPricingOpen] = useState(false);
  const [workspaceOpen, setWorkspaceOpen] = useState(false);
  const [workspaceTab, setWorkspaceTab] = useState('saved');
  const [deliveryOpen, setDeliveryOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileTab, setProfileTab] = useState('profile');
  const [welcomeBanner, setWelcomeBanner] = useState('');

  useEffect(() => {
    authMe()
      .then((data) => setUser(data.user))
      .catch(() => {
        if (getStoredToken()) setStoredToken('');
        setUser(null);
      });
  }, []);

  const isPremium =
    user?.subscriptionPlan === 'premium' && user?.subscriptionStatus === 'active';

  const handleLoadSavedRoute = (sr) => {
    setResult(null);
    setSelectedRouteId(null);
    setOriginQuery(sr.origin.displayName || sr.origin.shortName);
    setOriginCoords(sr.origin);
    setDestinationQuery(sr.destination.displayName || sr.destination.shortName);
    setDestinationCoords(sr.destination);
    if (sr.deadline) setDeadlineTime(sr.deadline);
    setError('');
  };

  const handleExitSession = () => {
    authLogout().catch(() => {});
    setStoredToken('');
    setUser(null);
    setWelcomeBanner('');
    setWorkspaceOpen(false);
    setDeliveryOpen(false);
    setProfileOpen(false);
  };

  const handleAuthenticated = (authedUser, msg) => {
    setUser(authedUser);
    setWelcomeBanner(msg || `Welcome, ${authedUser.fullName || authedUser.name}!`);
    setTimeout(() => setWelcomeBanner(''), 5000);
  };

  const handleSwap = () => {
    setOriginQuery(destinationQuery);
    setDestinationQuery(originQuery);
    setOriginCoords(destinationCoords);
    setDestinationCoords(originCoords);
    setConfirmation(null);
  };

  const handleFindRoutes = async (overrides = {}) => {
    const activeOriginCoords =
      overrides.originCoords !== undefined ? overrides.originCoords : originCoords;
    const activeDestCoords =
      overrides.destinationCoords !== undefined ? overrides.destinationCoords : destinationCoords;
    const activeOriginQuery =
      overrides.originQuery !== undefined ? overrides.originQuery : originQuery;
    const activeDestQuery =
      overrides.destinationQuery !== undefined ? overrides.destinationQuery : destinationQuery;

    if (!preference) {
      setError('Please select Fastest, Shortest, or Reliable before clicking Find Routes.');
      return;
    }
    if (!activeOriginQuery.trim() || !activeDestQuery.trim()) {
      setError('Please enter both your current location and destination.');
      return;
    }

    setError('');
    setConfirmation(null);
    setLoading(true);

    try {
      const data = await findRoutes({
        originQuery: activeOriginQuery.trim(),
        destinationQuery: activeDestQuery.trim(),
        originCoords: activeOriginCoords,
        destinationCoords: activeDestCoords,
        arrivalDeadlineTime: deadlineTime,
        preference,
      });
      setResult(data);
      // Do NOT preselect any route — user must manually select Route A / B / C
      setSelectedRouteId(null);
    } catch (err) {
      if (err.status === 409 && err.data?.needsConfirmation) {
        setConfirmation(err.data);
        if (err.data.resolvedOrigin) {
          setOriginCoords(err.data.resolvedOrigin);
          setOriginQuery(err.data.resolvedOrigin.displayName);
        }
        if (err.data.resolvedDestination) {
          setDestinationCoords(err.data.resolvedDestination);
          setDestinationQuery(err.data.resolvedDestination.displayName);
        }
        setError(err.message);
      } else {
        setError(err.message || 'Could not find routes. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmOrigin = (loc) => {
    setOriginQuery(loc.displayName);
    setOriginCoords(loc);
    const remainingDest = confirmation?.destinationCandidates || [];
    if (remainingDest.length === 0) {
      setConfirmation(null);
      setError('');
      handleFindRoutes({ originQuery: loc.displayName, originCoords: loc });
    } else {
      setConfirmation({ ...confirmation, originCandidates: [] });
    }
  };

  const handleConfirmDestination = (loc) => {
    setDestinationQuery(loc.displayName);
    setDestinationCoords(loc);
    const remainingOrigin = confirmation?.originCandidates || [];
    if (remainingOrigin.length === 0) {
      setConfirmation(null);
      setError('');
      handleFindRoutes({ destinationQuery: loc.displayName, destinationCoords: loc });
    } else {
      setConfirmation({ ...confirmation, destinationCandidates: [] });
    }
  };

  const handleSwitchPreferenceAfterResults = async (newPref) => {
    setPreference(newPref);
    if (!result?.routes?.length) return;
    try {
      const ranked = await rerankRoutes(result.routes, newPref);
      setResult((prev) => ({
        ...prev,
        ...ranked,
      }));
      // Reset manual selection when re-ranking so the user confirms their choice
      setSelectedRouteId(null);
    } catch (err) {
      setError(err.message || 'Unable to update route ranking.');
    }
  };

  const handleReset = () => {
    setResult(null);
    setSelectedRouteId(null);
    setLiveNavActive(false);
    setError('');
    setConfirmation(null);
  };

  const warning = result?.deadlineRiskWarning;
  const allRoutes = result?.routes || [];
  const selectedIndex = allRoutes.findIndex((r) => r.routeId === selectedRouteId);
  const selectedRoute = selectedIndex >= 0 ? allRoutes[selectedIndex] : null;

  return (
    <div className="min-h-screen bg-gradient-to-b from-blue-50/70 via-white to-slate-50">
      <Header
        onReset={handleReset}
        hasResults={Boolean(result)}
        user={user}
        onOpenAuth={() => setAuthOpen(true)}
        onOpenPricing={() => setPricingOpen(true)}
        onOpenProfile={(tab) => {
          setProfileTab(tab || 'profile');
          setProfileOpen(true);
        }}
        onOpenDelivery={() => setDeliveryOpen(true)}
        onExitSession={handleExitSession}
      />

      {welcomeBanner && (
        <div className="mx-auto max-w-[1440px] px-4 pt-3 sm:px-6">
          <div className="flex items-center justify-between rounded-2xl border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs font-bold text-[#0f2956]">
            <span>{welcomeBanner}</span>
            <button
              type="button"
              onClick={() => setWelcomeBanner('')}
              className="text-blue-600 hover:underline"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <main className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:py-8">
        {!result ? (
          /* Planning View */
          <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
            <div className="lg:col-span-5">
              <RouteForm
                originQuery={originQuery}
                destinationQuery={destinationQuery}
                deadlineTime={deadlineTime}
                preference={preference}
                loading={loading}
                error={error}
                confirmation={confirmation}
                userLocation={userLocation}
                onOriginText={(val) => {
                  setOriginQuery(val);
                  setOriginCoords(null);
                  setConfirmation(null);
                }}
                onOriginSelect={(loc) => {
                  setOriginQuery(loc.displayName);
                  setOriginCoords(loc);
                  setConfirmation(null);
                }}
                onOriginClear={() => {
                  setOriginQuery('');
                  setOriginCoords(null);
                  setConfirmation(null);
                }}
                onDestinationText={(val) => {
                  setDestinationQuery(val);
                  setDestinationCoords(null);
                  setConfirmation(null);
                }}
                onDestinationSelect={(loc) => {
                  setDestinationQuery(loc.displayName);
                  setDestinationCoords(loc);
                  setConfirmation(null);
                }}
                onDestinationClear={() => {
                  setDestinationQuery('');
                  setDestinationCoords(null);
                  setConfirmation(null);
                }}
                onUserLocationDetected={setUserLocation}
                onSwap={handleSwap}
                onDeadlineChange={setDeadlineTime}
                onPreferenceChange={(pref) => {
                  setPreference(pref);
                  setError('');
                }}
                onConfirmOrigin={handleConfirmOrigin}
                onConfirmDestination={handleConfirmDestination}
                onSubmit={() => handleFindRoutes()}
              />
            </div>

            <div className="lg:col-span-7">
              <div className="h-full min-h-[420px]">
                <RouteMap origin={originCoords} destination={destinationCoords} />
              </div>
            </div>
          </div>
        ) : (
          /* Results View */
          <div className="space-y-5">
            {/* Trip Summary + Instant Preference Switcher */}
            <div className="rounded-3xl border border-blue-100 bg-white p-4 shadow-card sm:p-5">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-900">
                    <MapPin className="h-4 w-4 shrink-0 text-blue-600" />
                    <span className="truncate">{result.origin?.displayName}</span>
                    <span className="text-blue-400">→</span>
                    <span className="truncate">{result.destination?.displayName}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5 text-blue-500" />
                      Deadline:{' '}
                      <strong className="text-slate-700">
                        {formatArrivalTime(result.arrivalDeadlineIso)}
                      </strong>
                    </span>
                    <span>
                      Ranked by{' '}
                      <strong className="text-blue-700">
                        {preferenceDisplayName(result.preference)}
                      </strong>
                    </span>
                  </div>
                </div>

                <div className="w-full lg:max-w-md">
                  <PreferenceCards
                    compact
                    value={result.preference}
                    onChange={handleSwitchPreferenceAfterResults}
                  />
                </div>
              </div>
            </div>

            {/* Deadline Risk Warning */}
            {warning && (
              <div
                role="alert"
                className={`flex flex-col justify-between gap-3 rounded-2xl border px-4 py-3.5 sm:flex-row sm:items-center ${
                  warning.severity === 'high'
                    ? 'border-red-200 bg-red-50 text-red-900'
                    : 'border-amber-200 bg-amber-50 text-amber-900'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  {warning.severity === 'high' ? (
                    <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
                  ) : (
                    <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
                  )}
                  <div className="text-xs sm:text-sm">
                    <div className="font-bold">{warning.title}</div>
                    <div className="mt-0.5 opacity-90">{warning.message}</div>
                  </div>
                </div>

                {warning.recommendedRouteId && result.preference !== 'reliable' && (
                  <button
                    type="button"
                    onClick={() => handleSwitchPreferenceAfterResults('reliable')}
                    className="shrink-0 rounded-full bg-white px-3.5 py-2 text-xs font-bold text-blue-700 shadow-sm ring-1 ring-blue-200 transition hover:bg-blue-50"
                  >
                    Switch to Most Reliable
                  </button>
                )}
              </div>
            )}

            {/* 1. Full-width Interactive Map displaying ALL available routes */}
            <div className="h-[420px] w-full sm:h-[480px]">
              <RouteMap
                origin={result.origin}
                destination={result.destination}
                routes={allRoutes}
                selectedRouteId={selectedRouteId}
                onSelectRoute={setSelectedRouteId}
              />
            </div>

            {/* 2. Available Routes Section (Route A, Route B, Route C...) directly below the map */}
            <section aria-labelledby="available-routes-heading" className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2
                  id="available-routes-heading"
                  className="text-lg font-extrabold text-[#0f2956]"
                >
                  Available Routes
                </h2>
                {allRoutes.length === 1 ? (
                  <span className="rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-700">
                    Only one route available.
                  </span>
                ) : (
                  <span className="text-xs font-semibold text-slate-500">
                    {selectedRoute
                      ? `Selected: Route ${String.fromCharCode(65 + selectedIndex)} (${selectedRoute.label})`
                      : 'Select a route below or on the map to enable navigation'}
                  </span>
                )}
              </div>

              <div role="radiogroup" aria-label="Available Routes" className="space-y-4">
                {allRoutes.map((route, idx) => (
                  <RouteCard
                    key={route.routeId}
                    route={route}
                    index={idx}
                    hasAnySelection={Boolean(selectedRouteId)}
                    isSelected={selectedRouteId === route.routeId}
                    onSelect={setSelectedRouteId}
                  />
                ))}
              </div>

              {/* 3. Single Start Navigation Button — disabled until user manually selects a route */}
              <button
                type="button"
                disabled={!selectedRoute}
                onClick={() => {
                  if (selectedRoute) {
                    if (user) {
                      saveUserRouteHistory({
                        origin: result.origin?.displayName || originQuery,
                        destination: result.destination?.displayName || destinationQuery,
                        selectedRoute: selectedRoute.label,
                        travelTime: selectedRoute.predictedTravelTimeMin,
                        distanceKm: selectedRoute.distanceKm,
                        arrivalDeadline: result.arrivalDeadlineIso,
                        arrivalProbability: selectedRoute.onTimeProbability,
                      }).catch(() => {});
                    }
                    setLiveNavActive(true);
                  }
                }}
                className={`flex w-full items-center justify-center gap-2 rounded-full py-3.5 text-sm font-bold transition ${
                  selectedRoute
                    ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/25 hover:bg-blue-700 active:scale-[0.99]'
                    : 'cursor-not-allowed bg-slate-200 text-slate-500'
                }`}
              >
                <Navigation className="h-4 w-4" />
                {selectedRoute
                  ? `Start Navigation (Route ${String.fromCharCode(65 + selectedIndex)})`
                  : 'Select a Route to Start Navigation'}
              </button>
            </section>
          </div>
        )}
      </main>

      {liveNavActive && selectedRoute && (
        <LiveNavigationMap
          route={selectedRoute}
          origin={result.origin}
          destination={result.destination}
          arrivalDeadlineIso={result.arrivalDeadlineIso}
          preference={result.preference}
          isPremium={isPremium}
          onSwitchRoute={(revisedRoute) => {
            setResult((prev) => {
              if (!prev) return prev;
              const existingIdx = (prev.routes || []).findIndex(
                (r) => r.routeId === revisedRoute.routeId
              );
              const nextRoutes =
                existingIdx >= 0
                  ? prev.routes.map((r, i) => (i === existingIdx ? revisedRoute : r))
                  : [revisedRoute, ...(prev.routes || [])];
              return { ...prev, routes: nextRoutes };
            });
            setSelectedRouteId(revisedRoute.routeId);
          }}
          onExit={() => setLiveNavActive(false)}
        />
      )}

      <PricingModal
        open={pricingOpen}
        onClose={() => setPricingOpen(false)}
        user={user}
        onUserChange={setUser}
        onOpenWorkspace={(tab) => {
          if (tab === 'delivery') {
            setDeliveryOpen(true);
          } else {
            setWorkspaceTab(tab || 'saved');
            setWorkspaceOpen(true);
          }
        }}
      />

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onAuthenticated={handleAuthenticated}
      />

      <UserProfileModal
        open={profileOpen}
        initialTab={profileTab}
        onClose={() => setProfileOpen(false)}
        user={user}
        onUserChange={setUser}
        onOpenPricing={() => setPricingOpen(true)}
      />

      <DeliveryRoutesModal
        open={deliveryOpen}
        onClose={() => setDeliveryOpen(false)}
        user={user}
      />

      <WorkspaceModal
        open={workspaceOpen}
        initialTab={workspaceTab}
        onClose={() => setWorkspaceOpen(false)}
        user={user}
        onOpenPricing={() => setPricingOpen(true)}
        onLoadSavedRoute={handleLoadSavedRoute}
      />
    </div>
  );
}
