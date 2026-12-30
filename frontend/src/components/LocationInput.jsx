import React, { useEffect, useRef, useState } from 'react';
import {
  Search,
  MapPin,
  LocateFixed,
  Loader2,
  X,
} from 'lucide-react';
import { autocompleteLocations, reverseGeocode } from '../services/api';

export default function LocationInput({
  id,
  label,
  placeholder,
  value,
  userLocation = null,
  onChangeText,
  onSelectLocation,
  onClear,
  onUserLocationDetected,
  allowCurrentLocation = false,
}) {
  const [suggestions, setSuggestions] = useState([]);
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [loading, setLoading] = useState(false);
  const [locating, setLocating] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [noMatch, setNoMatch] = useState(false);

  const wrapperRef = useRef(null);
  const skipNextFetchRef = useRef(false);
  const reqIdRef = useRef(0);
  const abortRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
        setOpen(false);
        setActiveIndex(-1);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    return () => {
      if (abortRef.current) abortRef.current.abort();
    };
  }, []);

  useEffect(() => {
    if (skipNextFetchRef.current) {
      skipNextFetchRef.current = false;
      return;
    }

    const trimmed = value.trim();
    // Start live autocomplete after 3 characters
    if (trimmed.length < 3) {
      if (abortRef.current) abortRef.current.abort();
      setSuggestions([]);
      setOpen(false);
      setActiveIndex(-1);
      setNoMatch(false);
      setErrorMsg('');
      return;
    }

    const myReqId = ++reqIdRef.current;
    const timer = setTimeout(async () => {
      if (abortRef.current) abortRef.current.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      setErrorMsg('');
      setNoMatch(false);

      try {
        const results = await autocompleteLocations(trimmed, userLocation, controller.signal);
        if (myReqId !== reqIdRef.current || controller.signal.aborted) return;

        setSuggestions(results.slice(0, 5));
        setActiveIndex(results.length ? 0 : -1);
        setNoMatch(results.length === 0);
        setOpen(results.length > 0);
      } catch (err) {
        if (err.name === 'AbortError' || myReqId !== reqIdRef.current) return;
        console.warn('[Autocomplete] Geoapify lookup failed:', err.message);
        setSuggestions([]);
        setOpen(false);
        setErrorMsg('Location search is unavailable right now.');
      } finally {
        if (myReqId === reqIdRef.current) {
          setLoading(false);
        }
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [value, userLocation]);

  const handleSelectSuggestion = (suggestion) => {
    reqIdRef.current += 1;
    if (abortRef.current) abortRef.current.abort();
    skipNextFetchRef.current = true;
    setSuggestions([]);
    setOpen(false);
    setActiveIndex(-1);
    setNoMatch(false);
    setErrorMsg('');

    onSelectLocation({
      placeId: suggestion.placeId,
      shortName: suggestion.shortName || suggestion.primaryText,
      displayName: suggestion.displayName || `${suggestion.primaryText}, ${suggestion.secondaryText}`,
      formattedAddress: suggestion.formattedAddress || suggestion.displayName,
      district: suggestion.district || '',
      state: suggestion.state || '',
      country: 'India',
      countryCode: 'in',
      lat: Number(suggestion.lat),
      lon: Number(suggestion.lon),
    });
  };

  const handleKeyDown = (e) => {
    if (!open || !suggestions.length) {
      if (e.key === 'Escape') {
        setOpen(false);
        setActiveIndex(-1);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
    } else if (e.key === 'Enter' && activeIndex >= 0 && suggestions[activeIndex]) {
      e.preventDefault();
      handleSelectSuggestion(suggestions[activeIndex]);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      setActiveIndex(-1);
    }
  };

  const handleClearInput = () => {
    reqIdRef.current += 1;
    if (abortRef.current) abortRef.current.abort();
    setSuggestions([]);
    setOpen(false);
    setActiveIndex(-1);
    setNoMatch(false);
    setErrorMsg('');
    if (onClear) {
      onClear();
    } else {
      onChangeText('');
    }
  };

  const handleUseMyLocation = () => {
    if (!navigator.geolocation) {
      setErrorMsg('Location access is not supported.');
      return;
    }

    setLocating(true);
    setErrorMsg('');
    setNoMatch(false);

    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lon = pos.coords.longitude;
        if (onUserLocationDetected) {
          onUserLocationDetected({ lat, lon });
        }

        try {
          const loc = await reverseGeocode(lat, lon);
          skipNextFetchRef.current = true;
          reqIdRef.current += 1;
          setSuggestions([]);
          setOpen(false);
          onSelectLocation(loc);
        } catch (err) {
          console.warn('[Geolocation] Reverse geocode failed:', err.message);
          setErrorMsg('Unable to detect your current address.');
        } finally {
          setLocating(false);
        }
      },
      () => {
        setErrorMsg('Location permission denied.');
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  return (
    <div ref={wrapperRef} className={`relative ${open ? 'z-40' : 'z-10'}`}>
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="text-sm font-medium text-slate-700">
          {label}
        </label>
        {allowCurrentLocation && (
          <button
            type="button"
            onClick={handleUseMyLocation}
            disabled={locating}
            className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 transition hover:text-blue-800 disabled:opacity-60"
          >
            {locating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <LocateFixed className="h-3.5 w-3.5" />
            )}
            Use My Location
          </button>
        )}
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-blue-500" />
        <input
          id={id}
          type="text"
          value={value}
          placeholder={placeholder}
          autoComplete="off"
          role="combobox"
          aria-expanded={open}
          aria-controls={`${id}-listbox`}
          aria-activedescendant={
            open && activeIndex >= 0 ? `${id}-option-${activeIndex}` : undefined
          }
          onFocus={() => suggestions.length > 0 && setOpen(true)}
          onKeyDown={handleKeyDown}
          onChange={(e) => {
            setErrorMsg('');
            onChangeText(e.target.value);
          }}
          className="w-full rounded-full border border-slate-300 bg-white py-3 pl-11 pr-16 text-sm font-medium text-slate-900 placeholder:text-slate-400 transition focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
        />

        <div className="absolute right-3 top-1/2 flex -translate-y-1/2 items-center gap-1">
          {loading && <Loader2 className="h-4 w-4 animate-spin text-blue-500" />}
          {value && !loading && (
            <button
              type="button"
              onClick={handleClearInput}
              aria-label={`Clear ${label}`}
              className="rounded-full p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Live Geoapify suggestions dropdown directly underneath the input field */}
        {open && suggestions.length > 0 && (
          <ul
            id={`${id}-listbox`}
            role="listbox"
            className="absolute left-0 right-0 top-full z-50 mt-1.5 max-h-72 overflow-auto rounded-2xl border border-blue-100 bg-white p-1.5 shadow-2xl"
          >
            {suggestions.map((item, idx) => {
              const isActive = idx === activeIndex;
              return (
                <li
                  key={item.placeId}
                  id={`${id}-option-${idx}`}
                  role="option"
                  aria-selected={isActive}
                >
                  <button
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelectSuggestion(item);
                    }}
                    className={`flex w-full items-start gap-2.5 rounded-xl px-3 py-2.5 text-left transition ${
                      isActive ? 'bg-blue-50' : 'hover:bg-blue-50/70'
                    }`}
                  >
                    <MapPin
                      className={`mt-0.5 h-4 w-4 shrink-0 ${
                        isActive ? 'text-blue-600' : 'text-blue-400'
                      }`}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold text-slate-900">
                        {item.primaryText}
                      </div>
                      <div className="truncate text-xs text-slate-500">
                        {item.secondaryText}
                      </div>
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {errorMsg && (
        <p className="mt-1 pl-3 text-[11px] font-medium text-red-600">{errorMsg}</p>
      )}

      {!errorMsg && !loading && noMatch && value.trim().length >= 3 && (
        <p className="mt-1 pl-3 text-[11px] font-medium text-slate-500">
          No matching places found.
        </p>
      )}
    </div>
  );
}
