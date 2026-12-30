import React, { useEffect, useRef, useState } from 'react';
import {
  Navigation,
  Crown,
  ChevronDown,
  User as UserIcon,
  History,
  Truck,
  CreditCard,
  LogOut,
  LogIn,
} from 'lucide-react';

function getInitials(name = '') {
  return String(name || 'U')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('');
}

export default function Header({
  onReset,
  hasResults,
  user = null,
  onOpenAuth,
  onOpenPricing,
  onOpenProfile,
  onOpenDelivery,
  onExitSession,
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);

  const isPremium =
    user?.subscriptionPlan === 'premium' && user?.subscriptionStatus === 'active';
  const displayName = user?.fullName || user?.name || '';

  useEffect(() => {
    const close = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  return (
    <header className="sticky top-0 z-30 border-b border-blue-100 bg-white/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-2 px-4 py-3 sm:px-6">
        <button
          type="button"
          onClick={onReset}
          className="flex items-center gap-2.5 text-left focus:outline-none"
        >
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm shadow-blue-600/30">
            <Navigation className="h-5 w-5" />
          </span>
          <div>
            <span className="block text-lg font-extrabold leading-none tracking-tight text-blue-600">
              RouteSense AI
            </span>
            <span className="text-[11px] font-medium text-slate-500">
              Smart Navigation Across India
            </span>
          </div>
        </button>

        <div className="flex items-center gap-2">
          {!user ? (
            <>
              <button
                type="button"
                onClick={onOpenAuth}
                className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-white px-3.5 py-1.5 text-xs font-bold text-blue-700 transition hover:bg-blue-50"
              >
                <LogIn className="h-3.5 w-3.5" />
                Sign In
              </button>
              <button
                type="button"
                onClick={onOpenPricing}
                className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700"
              >
                <Crown className="h-3.5 w-3.5 text-amber-300" />
                Upgrade to Premium
              </button>
            </>
          ) : (
            <div ref={menuRef} className="relative flex items-center gap-2">
              {isPremium && (
                <button
                  type="button"
                  onClick={onOpenDelivery}
                  className="hidden items-center gap-1.5 rounded-full bg-blue-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm transition hover:bg-blue-700 sm:inline-flex"
                >
                  <Truck className="h-3.5 w-3.5" />
                  Delivery Routes
                </button>
              )}

              <button
                type="button"
                onClick={() => setMenuOpen((o) => !o)}
                className="inline-flex items-center gap-2 rounded-full border border-blue-200 bg-blue-50/70 py-1 pl-1.5 pr-3 text-xs font-bold text-[#0f2956] transition hover:bg-blue-100/70"
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-blue-600 text-[11px] font-extrabold text-white">
                  {getInitials(displayName)}
                </span>
                <span className="hidden max-w-[110px] truncate sm:inline">{displayName}</span>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                    isPremium ? 'bg-amber-300/95 text-slate-900' : 'bg-blue-100 text-blue-700'
                  }`}
                >
                  {isPremium && <Crown className="h-3 w-3 fill-slate-900" />}
                  {isPremium ? 'Premium' : 'Free'}
                </span>
                <ChevronDown className="h-3.5 w-3.5 text-slate-500" />
              </button>

              {menuOpen && (
                <div className="absolute right-0 top-full mt-2 w-56 rounded-2xl border border-blue-100 bg-white p-1.5 shadow-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenProfile('profile');
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-blue-50"
                  >
                    <UserIcon className="h-4 w-4 text-blue-600" />
                    My Profile
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenPricing();
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-blue-50"
                  >
                    <Crown className="h-4 w-4 text-amber-500" />
                    My Subscription
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenProfile('history');
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-blue-50"
                  >
                    <History className="h-4 w-4 text-blue-600" />
                    My Route History
                  </button>
                  {isPremium && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenDelivery();
                      }}
                      className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-blue-700 hover:bg-blue-50"
                    >
                      <Truck className="h-4 w-4 text-blue-600" />
                      My Delivery Trips
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenProfile('payments');
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-slate-700 hover:bg-blue-50"
                  >
                    <CreditCard className="h-4 w-4 text-blue-600" />
                    My Payment Requests
                  </button>
                  <div className="my-1 border-t border-slate-100" />
                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onExitSession();
                    }}
                    className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-xs font-semibold text-red-600 hover:bg-red-50"
                  >
                    <LogOut className="h-4 w-4" />
                    Logout
                  </button>
                </div>
              )}
            </div>
          )}

          {hasResults && (
            <button
              type="button"
              onClick={onReset}
              className="rounded-full border border-blue-200 bg-white px-4 py-1.5 text-xs font-semibold text-blue-700 transition hover:bg-blue-50"
            >
              New Search
            </button>
          )}
        </div>
      </div>
    </header>
  );
}
