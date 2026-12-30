import React from 'react';
import { Clock, ArrowUpDown, Search, Loader2, AlertCircle, MapPin } from 'lucide-react';
import LocationInput from './LocationInput';
import PreferenceCards from './PreferenceCards';
import { formatDeadlineLabel } from '../utils/format';

export default function RouteForm({
  originQuery,
  destinationQuery,
  deadlineTime,
  preference,
  loading,
  error,
  confirmation,
  userLocation,
  onOriginText,
  onOriginSelect,
  onOriginClear,
  onDestinationText,
  onDestinationSelect,
  onDestinationClear,
  onUserLocationDetected,
  onSwap,
  onDeadlineChange,
  onPreferenceChange,
  onConfirmOrigin,
  onConfirmDestination,
  onSubmit,
}) {
  const dayLabel = formatDeadlineLabel(deadlineTime);
  const canSubmit =
    Boolean(originQuery.trim()) &&
    Boolean(destinationQuery.trim()) &&
    Boolean(deadlineTime) &&
    Boolean(preference) &&
    !loading;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
      className="rounded-3xl border border-blue-100 bg-white p-6 shadow-card sm:p-7"
    >
      <div className="mb-5">
        <h1 className="text-2xl font-extrabold tracking-tight text-blue-600">RouteSense AI</h1>
        <p className="mt-1 text-sm text-slate-500">
          Plan your journey across India and choose the route that best fits your priority.
        </p>
      </div>

      <div className="space-y-4">
        <LocationInput
          id="origin-input"
          label="Starting location"
          placeholder="Search village, street, college, or city"
          value={originQuery}
          userLocation={userLocation}
          onChangeText={onOriginText}
          onSelectLocation={onOriginSelect}
          onClear={onOriginClear}
          onUserLocationDetected={onUserLocationDetected}
          allowCurrentLocation
        />

        {confirmation?.originCandidates?.length > 0 && (
          <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-3">
            <div className="mb-2 text-xs font-bold text-blue-800">
              Please confirm your starting location:
            </div>
            <div className="space-y-1.5">
              {confirmation.originCandidates.map((cand) => (
                <button
                  key={cand.placeId}
                  type="button"
                  onClick={() => onConfirmOrigin(cand)}
                  className="flex w-full items-center gap-2 rounded-xl border border-blue-200 bg-white px-3 py-2 text-left text-xs font-semibold text-slate-800 transition hover:bg-blue-50"
                >
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                  <span className="truncate">{cand.displayName}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="relative -my-2 flex items-center justify-center">
          <button
            type="button"
            onClick={onSwap}
            title="Swap starting location and destination"
            className="z-10 inline-flex h-8 w-8 items-center justify-center rounded-full border border-blue-200 bg-blue-50 text-blue-600 transition hover:bg-blue-100"
          >
            <ArrowUpDown className="h-3.5 w-3.5" />
          </button>
        </div>

        <LocationInput
          id="destination-input"
          label="Destination"
          placeholder="Search village, landmark, hospital, or city"
          value={destinationQuery}
          userLocation={userLocation}
          onChangeText={onDestinationText}
          onSelectLocation={onDestinationSelect}
          onClear={onDestinationClear}
        />

        {confirmation?.destinationCandidates?.length > 0 && (
          <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-3">
            <div className="mb-2 text-xs font-bold text-blue-800">
              Please confirm your destination:
            </div>
            <div className="space-y-1.5">
              {confirmation.destinationCandidates.map((cand) => (
                <button
                  key={cand.placeId}
                  type="button"
                  onClick={() => onConfirmDestination(cand)}
                  className="flex w-full items-center gap-2 rounded-xl border border-blue-200 bg-white px-3 py-2 text-left text-xs font-semibold text-slate-800 transition hover:bg-blue-50"
                >
                  <MapPin className="h-3.5 w-3.5 shrink-0 text-blue-600" />
                  <span className="truncate">{cand.displayName}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        <div>
          <div className="mb-1.5 flex items-center justify-between">
            <label htmlFor="deadline-input" className="text-sm font-medium text-slate-700">
              Arrival deadline
            </label>
            {dayLabel && (
              <span className="rounded-full bg-blue-50 px-2.5 py-0.5 text-[11px] font-semibold text-blue-700">
                {dayLabel}
              </span>
            )}
          </div>
          <div className="relative">
            <Clock className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-blue-500" />
            <input
              id="deadline-input"
              type="time"
              value={deadlineTime}
              onChange={(e) => onDeadlineChange(e.target.value)}
              className="w-full rounded-full border border-slate-300 bg-white py-3 pl-11 pr-4 text-sm font-medium text-slate-900 transition focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>
        </div>

        <div className="pt-1">
          <div className="mb-2.5 flex items-center justify-between">
            <span className="text-sm font-bold text-slate-900">
              Choose your route preference
            </span>
            {!preference && (
              <span className="text-[11px] font-semibold text-blue-600">
                Select one to continue
              </span>
            )}
          </div>
          <PreferenceCards value={preference} onChange={onPreferenceChange} />
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-4 flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <button
        type="submit"
        disabled={!canSubmit}
        className={`mt-5 flex w-full items-center justify-center gap-2 rounded-full py-3.5 text-sm font-bold transition-all ${
          canSubmit
            ? 'bg-blue-600 text-white shadow-lg shadow-blue-600/25 hover:bg-blue-700 active:scale-[0.99]'
            : 'cursor-not-allowed bg-slate-200 text-slate-500'
        }`}
      >
        {loading ? (
          <>
            <Loader2 className="h-4 w-4 animate-spin" />
            Preparing route predictions. Please wait...
          </>
        ) : (
          <>
            <Search className="h-4 w-4" />
            {preference ? 'Find Routes' : 'Select a Route Preference First'}
          </>
        )}
      </button>
    </form>
  );
}
