import React, { useEffect, useState } from 'react';
import {
  X,
  Check,
  Crown,
  Navigation,
  Loader2,
  ArrowLeft,
  CheckCircle2,
  AlertCircle,
  Upload,
  QrCode,
} from 'lucide-react';
import {
  fetchMyPaymentRequests,
  getPlans,
  loginUser,
  registerUser,
  setStoredToken,
  submitManualPayment,
} from '../services/economyApi';

export default function PricingModal({
  open,
  onClose,
  user,
  onUserChange,
  onOpenWorkspace,
}) {
  const [view, setView] = useState('plans'); // 'plans' | 'qr' | 'auth'
  const [plansData, setPlansData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [qrMissing, setQrMissing] = useState(false);

  // Payment confirmation form state
  const [payName, setPayName] = useState('');
  const [payEmail, setPayEmail] = useState('');
  const [utr, setUtr] = useState('');
  const [screenshotName, setScreenshotName] = useState('');
  const [screenshotDataUrl, setScreenshotDataUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitSuccess, setSubmitSuccess] = useState('');
  const [myRequests, setMyRequests] = useState([]);

  // Lightweight optional Sign In / Register state
  const [authMode, setAuthMode] = useState('login');
  const [authForm, setAuthForm] = useState({ name: '', email: '', password: '' });
  const [authBusy, setAuthBusy] = useState(false);

  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setView('plans');
    setError('');
    setSubmitSuccess('');
    setLoading(true);
    setPayName(user && !user.isDemoUser ? user.name : '');
    setPayEmail(user && !user.isDemoUser ? user.email : '');

    getPlans()
      .then((d) => setPlansData(d))
      .catch((err) => setError(err.message || 'Could not load plans.'))
      .finally(() => setLoading(false));

    if (user && !user.isDemoUser) {
      fetchMyPaymentRequests()
        .then((d) => setMyRequests(d.requests || []))
        .catch(() => {});
    }
  }, [open, user]);

  if (!open) return null;

  const isPremium =
    user?.subscriptionPlan === 'premium' && user?.subscriptionStatus === 'active';
  const plans = plansData?.plans || [];
  const businessModel = plansData?.businessModel;
  const realQrEnabled = Boolean(plansData?.realQrPaymentsEnabled);

  const handleScreenshotChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) {
      setScreenshotName('');
      setScreenshotDataUrl('');
      return;
    }
    if (file.size > 3 * 1024 * 1024) {
      setError('Screenshot must be smaller than 3 MB.');
      return;
    }
    setError('');
    setScreenshotName(file.name);
    const reader = new FileReader();
    reader.onload = () => setScreenshotDataUrl(String(reader.result || ''));
    reader.readAsDataURL(file);
  };

  const handleSubmitPayment = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    setSubmitSuccess('');

    try {
      const res = await submitManualPayment({
        customerName: payName,
        email: payEmail,
        transactionReference: utr,
        screenshotDataUrl,
      });
      setSubmitSuccess(
        res.message ||
          'Payment submitted. Your subscription will be activated after manual verification.'
      );
      setMyRequests((prev) => [res.paymentRequest, ...prev]);
      setUtr('');
      setScreenshotName('');
      setScreenshotDataUrl('');
    } catch (err) {
      setError(err.message || 'Could not submit payment request.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAuthSubmit = async (e) => {
    e.preventDefault();
    setAuthBusy(true);
    setError('');
    try {
      const data =
        authMode === 'register'
          ? await registerUser(authForm)
          : await loginUser({ email: authForm.email, password: authForm.password });
      setStoredToken(data.token);
      onUserChange(data.user);
      setAuthForm({ name: '', email: '', password: '' });
      setView('plans');
    } catch (err) {
      setError(err.message || 'Authentication failed.');
    } finally {
      setAuthBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[1000] flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-sm sm:p-5">
      <div className="relative max-h-[92vh] w-full max-w-4xl overflow-y-auto rounded-3xl border border-blue-100 bg-white shadow-2xl">
        {/* Header */}
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-blue-100 bg-white/95 px-5 py-4 backdrop-blur sm:px-7">
          <div className="flex items-center gap-2.5">
            {view !== 'plans' && (
              <button
                type="button"
                onClick={() => {
                  setView('plans');
                  setError('');
                }}
                aria-label="Back to plans"
                className="rounded-full bg-slate-100 p-1.5 text-slate-600 hover:bg-slate-200"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <div>
              <h2 className="text-lg font-extrabold text-[#0f2956] sm:text-xl">
                {view === 'qr'
                  ? 'RouteSense AI Premium — QR Payment'
                  : view === 'auth'
                  ? authMode === 'login'
                    ? 'Sign In'
                    : 'Create Account'
                  : 'RouteSense AI Plans'}
              </h2>
              <p className="text-[11px] text-slate-500">
                {view === 'qr'
                  ? '₹99 for 30 days · Manual verification before activation'
                  : 'Free navigation stays available with no login required.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {view === 'plans' && !user && (
              <button
                type="button"
                onClick={() => {
                  setAuthMode('login');
                  setView('auth');
                }}
                className="rounded-full border border-blue-200 px-3 py-1.5 text-xs font-semibold text-blue-700 hover:bg-blue-50"
              >
                Sign In
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="rounded-full bg-slate-100 p-2 text-slate-600 hover:bg-slate-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="space-y-6 p-5 sm:p-7">
          {error && (
            <div className="flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-semibold text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* ================= VIEW 1: TWO PRICING CARDS ================= */}
          {view === 'plans' && (
            <>
              {loading ? (
                <div className="flex justify-center py-10">
                  <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  {plans.map((plan) => {
                    const isPremCard = plan.id === 'premium';
                    const Icon = isPremCard ? Crown : Navigation;

                    return (
                      <div
                        key={plan.id}
                        className={`flex flex-col rounded-3xl border p-6 transition ${
                          isPremCard
                            ? 'border-blue-600 bg-blue-50/40 ring-2 ring-blue-500/20 shadow-card'
                            : 'border-slate-200 bg-white shadow-sm'
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span
                            className={`inline-flex h-11 w-11 items-center justify-center rounded-2xl ${
                              isPremCard
                                ? 'bg-blue-600 text-white'
                                : 'bg-blue-50 text-blue-600'
                            }`}
                          >
                            <Icon className="h-5 w-5" />
                          </span>
                          {isPremCard && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-amber-300/90 px-3 py-0.5 text-[11px] font-bold text-slate-900">
                              <Crown className="h-3 w-3 fill-slate-900" />
                              30 Days
                            </span>
                          )}
                        </div>

                        <h3 className="mt-4 text-xl font-extrabold text-[#0f2956]">
                          {plan.name}
                        </h3>
                        {plan.audience && (
                          <div className="mt-0.5 text-xs font-semibold text-blue-700">
                            {plan.audience}
                          </div>
                        )}
                        <div className="mt-1 flex items-baseline gap-1.5">
                          <span className="text-3xl font-extrabold text-[#0f2956]">
                            ₹{plan.priceInr}
                          </span>
                          <span className="text-xs font-medium text-slate-500">
                            /month
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs font-medium text-slate-600">
                          {plan.tagline}
                        </p>

                        <ul className="mt-5 flex-1 space-y-2.5 text-xs text-slate-700">
                          {plan.features.map((f) => (
                            <li key={f} className="flex items-start gap-2">
                              <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-blue-600" />
                              <span>{f}</span>
                            </li>
                          ))}
                        </ul>

                        {isPremCard ? (
                          <button
                            type="button"
                            onClick={() => {
                              setError('');
                              setSubmitSuccess('');
                              setView('qr');
                            }}
                            className="mt-6 w-full rounded-full bg-blue-600 py-3 text-sm font-bold text-white shadow-sm shadow-blue-600/25 transition hover:bg-blue-700"
                          >
                            {isPremium ? 'Renew Premium (₹99)' : 'Upgrade to Premium'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={onClose}
                            className="mt-6 w-full rounded-full border border-blue-200 bg-white py-3 text-sm font-bold text-blue-700 transition hover:bg-blue-50"
                          >
                            Continue Free
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Updated Two-Plan Business Model Section */}
              {businessModel && (
                <section className="rounded-3xl border border-blue-100 bg-slate-50/80 p-5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <h3 className="text-base font-extrabold text-[#0f2956]">Business Model</h3>
                    <span className="text-[11px] font-medium text-slate-500">
                      {businessModel.note}
                    </span>
                  </div>
                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {businessModel.streams.map((s) => (
                      <div
                        key={s.title}
                        className="rounded-2xl border border-blue-100 bg-white p-3.5"
                      >
                        <div className="text-xs font-extrabold text-blue-700">{s.title}</div>
                        <p className="mt-1 text-xs leading-relaxed text-slate-600">
                          {s.description}
                        </p>
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 rounded-2xl border border-slate-200 bg-white px-4 py-3">
                    <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
                      Major Operating Expenses
                    </div>
                    <ul className="mt-1.5 grid grid-cols-1 gap-x-4 gap-y-1 text-xs text-slate-600 sm:grid-cols-2">
                      {businessModel.operatingExpenses.map((exp) => (
                        <li key={exp} className="flex items-start gap-1.5">
                          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-blue-500" />
                          <span>{exp}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </section>
              )}
            </>
          )}

          {/* ================= VIEW 2: QR CODE PAYMENT PAGE ================= */}
          {view === 'qr' && (
            <div className="space-y-5">
              {!realQrEnabled && (
                <div className="rounded-2xl border-2 border-amber-300 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900">
                  Manual UPI QR verification is currently in prototype mode. Do not send real money
                  until live payment verification is enabled.
                </div>
              )}

              <div className="grid grid-cols-1 gap-6 md:grid-cols-12">
                {/* Left: QR Code & Payment Details */}
                <div className="flex flex-col items-center rounded-3xl border border-blue-100 bg-blue-50/40 p-5 text-center md:col-span-5">
                  <div className="text-sm font-extrabold text-[#0f2956]">
                    RouteSense AI Premium
                  </div>
                  <div className="mt-1 flex items-center gap-2 text-xs text-slate-600">
                    <span>Amount to pay: <strong className="text-blue-700">₹99</strong></span>
                    <span>·</span>
                    <span>Validity: <strong>30 days</strong></span>
                  </div>

                  <div className="mt-4 flex h-56 w-56 items-center justify-center overflow-hidden rounded-2xl border-2 border-blue-200 bg-white p-2 shadow-sm">
                    {!qrMissing ? (
                      <img
                        src="/images/payment-qr.png"
                        alt="RouteSense AI UPI Payment QR Code"
                        className="h-full w-full object-contain"
                        onError={() => setQrMissing(true)}
                      />
                    ) : (
                      <div className="flex flex-col items-center px-3 text-center text-xs text-slate-500">
                        <QrCode className="mb-2 h-10 w-10 text-blue-400" />
                        <span className="font-semibold text-slate-700">QR image not uploaded yet</span>
                        <span className="mt-1 text-[11px]">
                          Save your exact QR code image to{' '}
                          <code className="rounded bg-slate-100 px-1">
                            frontend/public/images/payment-qr.png
                          </code>
                        </span>
                      </div>
                    )}
                  </div>

                  <p className="mt-4 text-xs leading-relaxed text-slate-600">
                    Scan the QR code using your preferred UPI payment application (GPay, PhonePe,
                    Paytm, BHIM) and pay <strong>₹99</strong>. Then submit your transaction details
                    below for manual verification.
                  </p>
                </div>

                {/* Right: Payment Confirmation Form */}
                <form
                  onSubmit={handleSubmitPayment}
                  className="space-y-3.5 rounded-3xl border border-slate-200 bg-white p-5 md:col-span-7"
                >
                  <h3 className="text-sm font-extrabold text-[#0f2956]">
                    Payment Confirmation Form
                  </h3>

                  {submitSuccess && (
                    <div className="flex items-start gap-2 rounded-2xl border border-green-200 bg-green-50 px-3.5 py-3 text-xs font-semibold text-green-800">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>{submitSuccess}</span>
                    </div>
                  )}

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Customer name
                    </label>
                    <input
                      required
                      type="text"
                      placeholder="Enter your full name"
                      value={payName}
                      onChange={(e) => setPayName(e.target.value)}
                      className="w-full rounded-full border border-slate-300 px-4 py-2.5 text-xs font-medium focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Email address
                    </label>
                    <input
                      required
                      type="email"
                      placeholder="you@example.com"
                      value={payEmail}
                      onChange={(e) => setPayEmail(e.target.value)}
                      className="w-full rounded-full border border-slate-300 px-4 py-2.5 text-xs font-medium focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      UPI transaction reference / UTR number
                    </label>
                    <input
                      required
                      type="text"
                      minLength={6}
                      placeholder="e.g., 436198274512"
                      value={utr}
                      onChange={(e) => setUtr(e.target.value)}
                      className="w-full rounded-full border border-slate-300 px-4 py-2.5 text-xs font-medium uppercase focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      Payment screenshot (optional, private)
                    </label>
                    <label className="flex cursor-pointer items-center justify-center gap-2 rounded-2xl border border-dashed border-blue-300 bg-blue-50/40 px-4 py-3 text-xs font-semibold text-blue-700 transition hover:bg-blue-50">
                      <Upload className="h-4 w-4" />
                      <span className="truncate">
                        {screenshotName || 'Upload PNG, JPEG, or WebP (max 3 MB)'}
                      </span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleScreenshotChange}
                        className="hidden"
                      />
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex w-full items-center justify-center gap-2 rounded-full bg-blue-600 py-3 text-xs font-bold text-white shadow-sm shadow-blue-600/25 transition hover:bg-blue-700 disabled:opacity-60"
                  >
                    {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                    Submit Payment for Verification
                  </button>

                  <p className="text-[11px] leading-relaxed text-slate-500">
                    Submitting this form creates a <strong>Pending</strong> verification request and
                    does not unlock Premium automatically. Never share your UPI PIN or bank
                    password.
                  </p>
                </form>
              </div>

              {myRequests.length > 0 && (
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4">
                  <div className="mb-2 text-xs font-bold text-[#0f2956]">
                    Your Recent Payment Requests
                  </div>
                  <div className="space-y-1.5 text-xs">
                    {myRequests.map((r) => (
                      <div
                        key={r.paymentId}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-white px-3 py-2 border border-slate-100"
                      >
                        <span className="font-semibold text-slate-800">
                          ₹{r.amount} · UTR: <code>{r.transactionReference}</code>
                        </span>
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                            r.status === 'Approved'
                              ? 'bg-green-100 text-green-800'
                              : r.status === 'Rejected'
                              ? 'bg-red-100 text-red-700'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {r.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ================= VIEW 3: OPTIONAL LIGHTWEIGHT AUTH ================= */}
          {view === 'auth' && (
            <form
              onSubmit={handleAuthSubmit}
              className="mx-auto max-w-md space-y-3.5 rounded-3xl border border-blue-100 bg-blue-50/40 p-6"
            >
              <div className="flex justify-between text-xs">
                <span className="font-bold text-[#0f2956]">
                  {authMode === 'login' ? 'Sign in to your account' : 'Create a Premium account'}
                </span>
                <button
                  type="button"
                  onClick={() => setAuthMode(authMode === 'login' ? 'register' : 'login')}
                  className="font-bold text-blue-700 hover:underline"
                >
                  {authMode === 'login' ? 'Register' : 'Sign In'}
                </button>
              </div>
              {authMode === 'register' && (
                <input
                  required
                  type="text"
                  placeholder="Full name"
                  value={authForm.name}
                  onChange={(e) => setAuthForm({ ...authForm, name: e.target.value })}
                  className="w-full rounded-full border border-slate-300 bg-white px-4 py-2.5 text-xs focus:border-blue-600 focus:outline-none"
                />
              )}
              <input
                required
                type="email"
                placeholder="Email address"
                value={authForm.email}
                onChange={(e) => setAuthForm({ ...authForm, email: e.target.value })}
                className="w-full rounded-full border border-slate-300 bg-white px-4 py-2.5 text-xs focus:border-blue-600 focus:outline-none"
              />
              <input
                required
                type="password"
                minLength={6}
                placeholder="Password (min 6 chars)"
                value={authForm.password}
                onChange={(e) => setAuthForm({ ...authForm, password: e.target.value })}
                className="w-full rounded-full border border-slate-300 bg-white px-4 py-2.5 text-xs focus:border-blue-600 focus:outline-none"
              />
              <button
                type="submit"
                disabled={authBusy}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-blue-600 py-2.5 text-xs font-bold text-white hover:bg-blue-700"
              >
                {authBusy && <Loader2 className="h-4 w-4 animate-spin" />}
                {authMode === 'login' ? 'Sign In' : 'Create Account'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
