import React from 'react';
import {
  Clock,
  Route as RouteIcon,
  Flag,
  Car,
  Cloud,
  CloudRain,
  CloudLightning,
  CloudFog,
  Sun,
  AlertTriangle,
  Ban,
  Star,
  Info,
  Gauge,
} from 'lucide-react';
import {
  formatArrivalTime,
  formatDistance,
  formatDuration,
  formatTravelRange,
} from '../utils/format';
import { UNSELECTED_PALETTE, routeLetter } from './RouteMap';

function getProbabilityStyle(prob) {
  if (prob >= 80) {
    return {
      label: 'High',
      text: 'text-green-600',
      bar: 'bg-green-500',
      pill: 'bg-green-50 text-green-800 border-green-200',
    };
  }
  if (prob >= 55) {
    return {
      label: 'Moderate',
      text: 'text-orange-600',
      bar: 'bg-orange-500',
      pill: 'bg-orange-50 text-orange-800 border-orange-200',
    };
  }
  return {
    label: 'Low',
    text: 'text-red-600',
    bar: 'bg-red-500',
    pill: 'bg-red-50 text-red-800 border-red-200',
  };
}

function getTrafficStyle(traffic) {
  if (!traffic?.live) {
    return {
      box: 'bg-slate-50 border-slate-200/80',
      icon: 'text-slate-400',
      value: 'text-slate-600',
    };
  }
  const ratio = Number(traffic.congestionRatio || 0);
  if (ratio >= 0.55) {
    return {
      box: 'bg-red-50/90 border-red-100',
      icon: 'text-red-600',
      value: 'text-red-700',
    };
  }
  if (ratio >= 0.25) {
    return {
      box: 'bg-orange-50/90 border-orange-100',
      icon: 'text-orange-600',
      value: 'text-orange-700',
    };
  }
  return {
    box: 'bg-green-50/90 border-green-100',
    icon: 'text-green-600',
    value: 'text-green-700',
  };
}

function WeatherIcon({ condition = '', className }) {
  const c = String(condition).toLowerCase();
  if (c.includes('thunder') || c.includes('storm') || c.includes('squall')) {
    return <CloudLightning className={className} />;
  }
  if (c.includes('rain') || c.includes('drizzle') || c.includes('shower')) {
    return <CloudRain className={className} />;
  }
  if (c.includes('fog') || c.includes('mist') || c.includes('haze') || c.includes('smoke')) {
    return <CloudFog className={className} />;
  }
  if (c.includes('clear') || c.includes('sun')) {
    return <Sun className={className} />;
  }
  return <Cloud className={className} />;
}

function getIncidentStyle(traffic) {
  const alerts = traffic?.alerts || [];
  const hasSevere =
    Boolean(traffic?.hasRoadClosure) ||
    alerts.some((a) => a.isClosure || a.isAccident || a.magnitude >= 3);

  if (hasSevere) {
    return {
      box: 'bg-red-50/90 border-red-100',
      icon: 'text-red-600',
      title: 'text-red-900',
    };
  }
  if (alerts.length > 0) {
    return {
      box: 'bg-orange-50/90 border-orange-100',
      icon: 'text-orange-600',
      title: 'text-orange-900',
    };
  }
  return {
    box: 'bg-amber-50/80 border-amber-100',
    icon: 'text-amber-600',
    title: 'text-slate-900',
  };
}

export default function RouteCard({
  route,
  index,
  hasAnySelection = false,
  isSelected = false,
  onSelect,
}) {
  const probStyle = getProbabilityStyle(route.onTimeProbability);
  const traffic = route.traffic || {};
  const weather = route.weather || {};
  const alerts = traffic.alerts || [];
  const hasClosure = Boolean(traffic.hasRoadClosure);
  const trafficStyle = getTrafficStyle(traffic);
  const incidentStyle = getIncidentStyle(traffic);

  const label = routeLetter(index);
  const badgeColor = hasAnySelection
    ? isSelected
      ? '#2563eb'
      : '#64748b'
    : UNSELECTED_PALETTE[index % UNSELECTED_PALETTE.length];

  const deadlineAhead = route.deadlineBufferMin >= 0;
  const deadlineText = deadlineAhead
    ? `${Math.round(route.deadlineBufferMin)} min ahead of deadline`
    : `${Math.round(Math.abs(route.deadlineBufferMin))} min behind deadline`;

  return (
    <article
      role="radio"
      tabIndex={0}
      aria-checked={isSelected}
      onClick={() => onSelect(route.routeId)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect(route.routeId);
        }
      }}
      className={`overflow-hidden rounded-3xl border bg-white p-4 transition-all cursor-pointer sm:p-5 ${
        isSelected
          ? 'border-blue-600 shadow-card ring-2 ring-blue-600/20'
          : 'border-slate-200 shadow-sm hover:border-blue-300 hover:shadow-md'
      }`}
    >
      {/* 1. Header with Radio Button, Route A/B/C Label & Recommended Badge */}
      <div
        className={`flex flex-wrap items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 ${
          isSelected ? 'bg-blue-50' : 'bg-slate-50/90'
        }`}
      >
        <div className="flex min-w-0 items-center gap-3">
          {/* Radio indicator */}
          <span
            aria-hidden="true"
            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 transition ${
              isSelected
                ? 'border-blue-600 bg-white'
                : 'border-slate-300 bg-white'
            }`}
          >
            {isSelected && <span className="h-2.5 w-2.5 rounded-full bg-blue-600" />}
          </span>

          <span
            className="inline-flex h-7 shrink-0 items-center justify-center rounded-full px-3 text-xs font-extrabold text-white"
            style={{ backgroundColor: badgeColor }}
          >
            {label}
          </span>

          <div className="min-w-0">
            <h3 className="truncate text-sm font-extrabold text-[#0f2956] sm:text-base">
              {route.label}
            </h3>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
              {(route.badges || []).map((badge) => (
                <span
                  key={badge}
                  className="rounded-full border border-blue-200 bg-white px-2 py-0.5 text-[10px] font-bold text-blue-700"
                >
                  {badge}
                </span>
              ))}
            </div>
          </div>
        </div>

        {route.isBestMatch && (
          <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-amber-300/90 px-3 py-1 text-xs font-bold text-slate-900 shadow-sm">
            <Star className="h-3.5 w-3.5 fill-slate-900 text-slate-900" />
            Recommended
          </span>
        )}
      </div>

      {/* 2. Route Summary (4 metrics horizontally on desktop, 2x2 on mobile) */}
      <div className="mt-4 grid grid-cols-2 gap-y-4 sm:gap-y-3 lg:grid-cols-4 lg:gap-y-0 lg:divide-x lg:divide-slate-200">
        <div className="flex items-center gap-2.5 pr-3">
          <Gauge className="h-6 w-6 shrink-0 text-[#16366d]" />
          <div className="min-w-0">
            <div className="text-lg font-extrabold leading-tight text-[#0f2956] sm:text-xl">
              {formatDuration(route.predictedTravelTimeMin)}
            </div>
            <div className="text-[11px] font-medium text-slate-500">
              Estimated travel time
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 border-l border-slate-200 pl-3 lg:px-3">
          <RouteIcon className="h-5 w-5 shrink-0 text-[#16366d]" />
          <div className="min-w-0">
            <div className="text-base font-extrabold leading-tight text-[#0f2956]">
              {formatDistance(route.distanceKm)}
            </div>
            <div className="text-[11px] font-medium text-slate-500">Distance</div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 pr-3 lg:px-3">
          <Flag className="h-5 w-5 shrink-0 text-[#16366d]" />
          <div className="min-w-0">
            <div className="truncate text-base font-extrabold leading-tight text-[#0f2956]">
              {formatArrivalTime(route.estimatedArrivalIso)}
            </div>
            <div className="text-[11px] font-medium text-slate-500">Est. Arrival</div>
          </div>
        </div>

        <div className="flex items-center gap-2.5 border-l border-slate-200 pl-3">
          <Clock className="h-5 w-5 shrink-0 text-[#16366d]" />
          <div className="min-w-0">
            <div className="text-base font-extrabold leading-tight text-[#0f2956]">
              {formatDuration(route.p95TravelTimeMin)}
            </div>
            <div className="text-[11px] font-medium text-slate-500">P95 Travel Time</div>
          </div>
        </div>
      </div>

      {/* 3. On-Time Arrival Probability */}
      <div className="mt-4">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-[#0f2956] sm:text-sm">
            <Clock className="h-4 w-4 shrink-0 text-[#16366d]" />
            <span>On-time arrival probability</span>
            <span
              className="inline-flex cursor-help items-center text-slate-400 transition hover:text-blue-600"
              title="Estimated probability, not a guarantee."
              aria-label="Estimated probability, not a guarantee."
            >
              <Info className="h-3.5 w-3.5" />
            </span>
          </div>
          <span className={`text-sm font-extrabold ${probStyle.text}`}>
            {route.onTimeProbability.toFixed(1)}% ({probStyle.label})
          </span>
        </div>

        <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className={`h-full rounded-full transition-all duration-500 ${probStyle.bar}`}
            style={{ width: `${Math.max(2, Math.min(100, route.onTimeProbability))}%` }}
          />
        </div>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-slate-600">
            Expected range:{' '}
            <strong className="font-bold text-[#0f2956]">
              {formatTravelRange(route.p50TravelTimeMin, route.p95TravelTimeMin)}
            </strong>
          </span>
          <span
            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${
              deadlineAhead ? probStyle.pill : 'border-red-200 bg-red-50 text-red-700'
            }`}
          >
            {deadlineText}
          </span>
        </div>
      </div>

      {/* 4. Detailed Condition Cards for the manually selected route */}
      {isSelected && (
        <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className={`flex items-start gap-2.5 rounded-2xl border p-3 ${trafficStyle.box}`}>
            <Car className={`mt-0.5 h-6 w-6 shrink-0 ${trafficStyle.icon}`} />
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-[#0f2956]">Traffic Condition</div>
              <div className={`mt-0.5 text-xs font-extrabold leading-snug ${trafficStyle.value}`}>
                {traffic.live ? traffic.condition : 'Live traffic information unavailable.'}
              </div>
              {traffic.live && traffic.currentSpeedKmh !== null && (
                <div className="mt-0.5 text-[11px] text-slate-600">
                  Avg. {traffic.currentSpeedKmh} km/h now
                </div>
              )}
            </div>
          </div>

          <div className="flex items-start gap-2.5 rounded-2xl border border-blue-100 bg-blue-50/80 p-3">
            <WeatherIcon
              condition={weather.condition}
              className="mt-0.5 h-6 w-6 shrink-0 text-[#16366d]"
            />
            <div className="min-w-0">
              <div className="text-[11px] font-bold text-[#0f2956]">Weather Condition</div>
              <div className="mt-0.5 text-xs font-extrabold leading-snug text-[#0f2956]">
                {weather.live
                  ? `${weather.description}${
                      weather.temperatureC !== null ? `, ${weather.temperatureC}°C` : ''
                    }`
                  : 'Live weather information unavailable.'}
              </div>
              {weather.live && (
                <div className="mt-0.5 text-[11px] text-slate-600">
                  Visibility {weather.visibilityKm} km · Wind {weather.windSpeedKmh} km/h
                </div>
              )}
            </div>
          </div>

          <div className={`flex items-start gap-2.5 rounded-2xl border p-3 ${incidentStyle.box}`}>
            {hasClosure ? (
              <Ban className={`mt-0.5 h-6 w-6 shrink-0 ${incidentStyle.icon}`} />
            ) : (
              <AlertTriangle className={`mt-0.5 h-6 w-6 shrink-0 ${incidentStyle.icon}`} />
            )}
            <div className="min-w-0">
              <div className={`text-[11px] font-bold ${incidentStyle.title}`}>
                Accident &amp; Road Closure
              </div>
              {hasClosure ? (
                <div className="mt-0.5 text-xs font-bold leading-snug text-red-700">
                  Active road or lane closure reported on this route.
                </div>
              ) : alerts.length > 0 ? (
                <div className="mt-0.5 text-xs font-semibold leading-snug text-slate-800">
                  {alerts.length} active alert{alerts.length === 1 ? '' : 's'}:{' '}
                  {alerts[0].category}
                  {alerts[0].from ? ` near ${alerts[0].from}` : ''}
                </div>
              ) : (
                <div className="mt-0.5 text-xs leading-snug text-slate-600">
                  {traffic.incidentsLive
                    ? 'No active incidents reported on this route.'
                    : 'Live accident alerts unavailable.'}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </article>
  );
}
