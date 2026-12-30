import React from 'react';
import { Zap, Route, ShieldCheck, CheckCircle2 } from 'lucide-react';

const OPTIONS = [
  {
    id: 'fastest',
    label: 'Fastest',
    subtitle: 'Save time',
    detail: 'Min predicted travel time',
    Icon: Zap,
  },
  {
    id: 'shortest',
    label: 'Shortest',
    subtitle: 'Save distance',
    detail: 'Min travel distance',
    Icon: Route,
  },
  {
    id: 'reliable',
    label: 'Reliable',
    subtitle: 'Reach on time',
    detail: 'Max on-time probability',
    Icon: ShieldCheck,
  },
];

export default function PreferenceCards({
  value,
  onChange,
  compact = false,
  disabled = false,
}) {
  return (
    <div className={`grid grid-cols-3 ${compact ? 'gap-2' : 'gap-3'}`}>
      {OPTIONS.map(({ id, label, subtitle, detail, Icon }) => {
        const isSelected = value === id;
        return (
          <button
            key={id}
            type="button"
            disabled={disabled}
            aria-pressed={isSelected}
            onClick={() => onChange(id)}
            className={`group relative flex flex-col items-center justify-center rounded-2xl border transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-blue-500/40 ${
              compact ? 'px-2.5 py-2.5' : 'px-3 py-4'
            } ${
              isSelected
                ? 'border-blue-600 bg-blue-50 text-blue-900 shadow-selected'
                : 'border-slate-200 bg-slate-50/70 text-slate-700 hover:border-blue-300 hover:bg-blue-50/40'
            } ${disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer'}`}
          >
            <Icon
              className={`${compact ? 'h-4 w-4 mb-1' : 'h-6 w-6 mb-2'} transition-colors ${
                isSelected ? 'text-blue-600' : 'text-blue-500 group-hover:text-blue-600'
              }`}
            />
            <span className={`${compact ? 'text-xs' : 'text-sm'} font-bold leading-tight`}>
              {label}
            </span>
            {!compact && (
              <>
                <span className="mt-1 text-xs font-medium text-slate-500">{subtitle}</span>
                <span className="mt-0.5 hidden text-[10px] text-slate-400 sm:block">{detail}</span>
              </>
            )}
            {isSelected && (
              <CheckCircle2
                className={`${compact ? 'h-3.5 w-3.5 mt-1' : 'h-4 w-4 mt-2'} text-blue-600`}
              />
            )}
            {!isSelected && !compact && <span className="mt-2 h-4 w-4" aria-hidden="true" />}
          </button>
        );
      })}
    </div>
  );
}
