import React, { useEffect, useState } from 'react';
import {
  X,
  User as UserIcon,
  Crown,
  History,
  CreditCard,
  Loader2,
  CheckCircle2,
} from 'lucide-react';
import {
  fetchUserHistory,
  fetchUserPayments,
  updateUserProfile,
} from '../services/economyApi';
import { formatArrivalTime, formatDuration } from '../utils/format';

export default function UserProfileModal({
  open,
  initialTab = 'profile', // 'profile' | 'history' | 'payments'
  onClose,
  user,
  onUserChange,
  onOpenPricing,
}) {
  const [tab, setTab] = useState(initialTab);
  const [fullName, setFullName] = useState('');
  const [accountPurpose, setAccountPurpose] = useState('Personal Travel');
  const [companyName, setCompanyName] = useState('');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [history, setHistory] = useState([]);
  const [payments, setPayments] = useState([]);

  useEffect(() => {
    if (!open || !user) return;
    setTab(initialTab);
    setFullName(user.fullName || user.name || '');
    setAccountPurpose(user.accountPurpose || 'Personal Travel');
    setCompanyName(user.companyName || '');
    setNotice('');
    setError('');
    fetchUserHistory().then((d) => setHistory(d.history || [])).catch(() => {});
    fetchUserPayments().then((d) => setPayments(d.payments || [])).catch(() => {});
  }, [open, initialTab, user]);

  if (!open || !user) return null;

  const isPremium =
    user.subscriptionPlan === 'premium' && user.subscriptionStatus === 'active';

  const handleSaveProfile = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const data = await updateUserProfile({ fullName, accountPurpose, companyName });
      onUserChange?.(data.user);
      setNotice('Profile updated.');
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[1050] flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-sm sm:p-5">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-blue-100 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-blue-100 px-6 py-4">
          <div className="flex items-center gap-2.5">
            <h2 className="text-lg font-extrabold text-[#0f2956]">My Account</h2>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-extrabold ${
                isPremium ? 'bg-amber-300/95 text-slate-900' : 'bg-blue-100 text-blue-700'
              }`}
            >
              {isPremium && <Crown className="h-3 w-3 fill-slate-900" />}
              {isPremium ? 'Premium' : 'Free'}
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-slate-100 p-2 text-slate-600 hover:bg-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex gap-1.5 border-b border-blue-100 bg-blue-50/40 px-5 py-2">
          {[
            { id: 'profile', label: 'My Profile', Icon: UserIcon },
            { id: 'history', label: 'My Route History', Icon: History },
            { id: 'payments', label: 'My Payment Requests', Icon: CreditCard },
          ].map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                tab === id ? 'bg-blue-600 text-white' : 'text-slate-600 hover:bg-blue-100/70'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-6">
          {tab === 'profile' && (
            <form onSubmit={handleSaveProfile} className="space-y-4">
              {notice && (
                <div className="flex items-center gap-2 rounded-2xl bg-green-50 px-3.5 py-2 text-xs font-semibold text-green-800">
                  <CheckCircle2 className="h-4 w-4" />
                  {notice}
                </div>
              )}
              {error && (
                <div className="rounded-2xl bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700">
                  {error}
                </div>
              )}
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">Full name</label>
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full rounded-full border border-slate-300 px-4 py-2 text-sm"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">Email</label>
                <input
                  disabled
                  value={user.email}
                  className="w-full rounded-full border border-slate-200 bg-slate-50 px-4 py-2 text-sm text-slate-500"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Account purpose
                </label>
                <select
                  value={accountPurpose}
                  onChange={(e) => setAccountPurpose(e.target.value)}
                  className="w-full rounded-full border border-slate-300 bg-white px-4 py-2 text-sm"
                >
                  <option value="Personal Travel">Personal Travel</option>
                  <option value="Delivery and Logistics">Delivery and Logistics</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-600">
                  Company name (optional)
                </label>
                <input
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  className="w-full rounded-full border border-slate-300 px-4 py-2 text-sm"
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-5 py-2 text-xs font-bold text-white hover:bg-blue-700"
                >
                  {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Save Profile
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenPricing?.();
                  }}
                  className="rounded-full border border-blue-200 px-4 py-2 text-xs font-bold text-blue-700 hover:bg-blue-50"
                >
                  Manage Subscription
                </button>
              </div>
            </form>
          )}

          {tab === 'history' && (
            <div className="space-y-2">
              {history.length === 0 ? (
                <p className="text-xs text-slate-500">No route history saved yet.</p>
              ) : (
                history.map((h) => (
                  <div
                    key={h.id}
                    className="rounded-2xl border border-slate-200 bg-slate-50/60 px-4 py-3 text-xs"
                  >
                    <div className="font-bold text-[#0f2956]">
                      {h.origin} → {h.destination}
                    </div>
                    <div className="mt-0.5 text-slate-600">
                      {h.selectedRoute} · {formatDuration(h.travelTime)} ·{' '}
                      <strong className="text-blue-700">{h.arrivalProbability}%</strong> on-time ·{' '}
                      {formatArrivalTime(h.createdAt)}
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === 'payments' && (
            <div className="space-y-2">
              {payments.length === 0 ? (
                <p className="text-xs text-slate-500">No payment requests submitted yet.</p>
              ) : (
                payments.map((p) => (
                  <div
                    key={p.paymentId}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 px-4 py-3 text-xs"
                  >
                    <div>
                      <div className="font-bold text-[#0f2956]">
                        ₹{p.amount} · UTR: <code>{p.transactionReference}</code>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Submitted {formatArrivalTime(p.submittedAt)}
                      </div>
                    </div>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                        p.status === 'Approved'
                          ? 'bg-green-100 text-green-800'
                          : p.status === 'Rejected'
                          ? 'bg-red-100 text-red-700'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {p.status}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
