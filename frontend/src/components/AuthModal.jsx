import React, { useState } from 'react';
import {
  X,
  Eye,
  EyeOff,
  Mail,
  Lock,
  User as UserIcon,
  Building2,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Navigation,
} from 'lucide-react';
import {
  authForgotPassword,
  authLogin,
  authRegister,
  authResetPassword,
  setStoredToken,
} from '../services/economyApi';

export default function AuthModal({
  open,
  initialMode = 'login', // 'login' | 'register' | 'forgot' | 'reset'
  onClose,
  onAuthenticated,
}) {
  const [mode, setMode] = useState(initialMode);
  const [showPwd, setShowPwd] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const [form, setForm] = useState({
    fullName: '',
    email: '',
    password: '',
    confirmPassword: '',
    accountPurpose: 'Personal Travel',
    companyName: '',
    resetToken: '',
  });

  if (!open) return null;

  const setField = (k, v) => {
    setError('');
    setForm((prev) => ({ ...prev, [k]: v }));
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const data = await authLogin({
        email: form.email,
        password: form.password,
        rememberMe,
      });
      setStoredToken(data.token);
      onAuthenticated?.(data.user, data.message || `Welcome, ${data.user.fullName || data.user.name}!`);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (form.password !== form.confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const data = await authRegister({
        fullName: form.fullName,
        email: form.email,
        password: form.password,
        confirmPassword: form.confirmPassword,
        accountPurpose: form.accountPurpose,
        companyName: form.companyName,
      });
      setStoredToken(data.token);
      onAuthenticated?.(data.user, data.message || `Welcome, ${data.user.fullName}!`);
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleForgot = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const data = await authForgotPassword(form.email);
      setNotice(data.message);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async (e) => {
    e.preventDefault();
    if (form.password !== form.confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const data = await authResetPassword({
        token: form.resetToken,
        password: form.password,
        confirmPassword: form.confirmPassword,
      });
      setNotice(data.message);
      setMode('login');
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[1050] flex items-center justify-center bg-slate-900/50 p-3 backdrop-blur-sm sm:p-5">
      <div className="relative w-full max-w-md overflow-hidden rounded-3xl border border-blue-100 bg-white shadow-2xl">
        {/* Top Blue Brand Header */}
        <div className="flex items-center justify-between bg-gradient-to-r from-blue-600 to-blue-700 px-6 py-5 text-white">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/20">
              <Navigation className="h-5 w-5" />
            </span>
            <div>
              <h2 className="text-lg font-extrabold leading-tight">
                {mode === 'login'
                  ? 'Welcome back'
                  : mode === 'register'
                  ? 'Create Account'
                  : mode === 'forgot'
                  ? 'Forgot Password'
                  : 'Reset Password'}
              </h2>
              <p className="text-[11px] text-blue-100">RouteSense AI Account</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close authentication modal"
            className="rounded-full bg-white/15 p-1.5 text-white transition hover:bg-white/25"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[80vh] overflow-y-auto p-6">
          {/* Login / Register Toggle */}
          {(mode === 'login' || mode === 'register') && (
            <div className="mb-5 grid grid-cols-2 rounded-full bg-blue-50 p-1">
              <button
                type="button"
                onClick={() => {
                  setMode('login');
                  setError('');
                  setNotice('');
                }}
                className={`rounded-full py-2 text-xs font-bold transition ${
                  mode === 'login' ? 'bg-blue-600 text-white shadow-sm' : 'text-blue-700'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('register');
                  setError('');
                  setNotice('');
                }}
                className={`rounded-full py-2 text-xs font-bold transition ${
                  mode === 'register' ? 'bg-blue-600 text-white shadow-sm' : 'text-blue-700'
                }`}
              >
                Register
              </button>
            </div>
          )}

          {error && (
            <div className="mb-4 flex items-start gap-2 rounded-2xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-semibold text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="mb-4 flex items-start gap-2 rounded-2xl border border-green-200 bg-green-50 px-3.5 py-2.5 text-xs font-semibold text-green-800">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          {/* LOGIN FORM */}
          {mode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-3.5">
              <div className="relative">
                <Mail className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-blue-500" />
                <input
                  required
                  type="email"
                  placeholder="Email address"
                  value={form.email}
                  onChange={(e) => setField('email', e.target.value)}
                  className="w-full rounded-full border border-slate-300 py-2.5 pl-11 pr-4 text-sm focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
              </div>

              <div className="relative">
                <Lock className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-blue-500" />
                <input
                  required
                  type={showPwd ? 'text' : 'password'}
                  placeholder="Password"
                  value={form.password}
                  onChange={(e) => setField('password', e.target.value)}
                  className="w-full rounded-full border border-slate-300 py-2.5 pl-11 pr-11 text-sm focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((s) => !s)}
                  aria-label="Toggle password visibility"
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
                >
                  {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              <div className="flex items-center justify-between text-xs">
                <label className="flex items-center gap-1.5 font-medium text-slate-600">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="rounded text-blue-600"
                  />
                  Remember me
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setMode('forgot');
                    setError('');
                    setNotice('');
                  }}
                  className="font-semibold text-blue-600 hover:underline"
                >
                  Forgot password?
                </button>
              </div>

              <button
                type="submit"
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-blue-600 py-3 text-sm font-bold text-white shadow-sm shadow-blue-600/25 transition hover:bg-blue-700 disabled:opacity-60"
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                Sign In
              </button>
            </form>
          )}

          {/* REGISTRATION FORM */}
          {mode === 'register' && (
            <form onSubmit={handleRegister} className="space-y-3">
              <div className="relative">
                <UserIcon className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-blue-500" />
                <input
                  required
                  type="text"
                  placeholder="Full name"
                  value={form.fullName}
                  onChange={(e) => setField('fullName', e.target.value)}
                  className="w-full rounded-full border border-slate-300 py-2.5 pl-11 pr-4 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="relative">
                <Mail className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-blue-500" />
                <input
                  required
                  type="email"
                  placeholder="Email address"
                  value={form.email}
                  onChange={(e) => setField('email', e.target.value)}
                  className="w-full rounded-full border border-slate-300 py-2.5 pl-11 pr-4 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div className="relative">
                <Lock className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-blue-500" />
                <input
                  required
                  type={showPwd ? 'text' : 'password'}
                  minLength={6}
                  placeholder="Password (min 6 chars)"
                  value={form.password}
                  onChange={(e) => setField('password', e.target.value)}
                  className="w-full rounded-full border border-slate-300 py-2.5 pl-11 pr-11 text-sm focus:border-blue-600 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPwd((s) => !s)}
                  className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400"
                >
                  {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>

              <div className="relative">
                <Lock className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-blue-500" />
                <input
                  required
                  type={showPwd ? 'text' : 'password'}
                  minLength={6}
                  placeholder="Confirm password"
                  value={form.confirmPassword}
                  onChange={(e) => setField('confirmPassword', e.target.value)}
                  className="w-full rounded-full border border-slate-300 py-2.5 pl-11 pr-4 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>

              <div>
                <div className="mb-1.5 text-xs font-semibold text-slate-600">
                  Account purpose
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {['Personal Travel', 'Delivery and Logistics'].map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => setField('accountPurpose', opt)}
                      className={`rounded-2xl border px-3 py-2 text-xs font-bold transition ${
                        form.accountPurpose === opt
                          ? 'border-blue-600 bg-blue-50 text-blue-800'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-blue-300'
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>

              {form.accountPurpose === 'Delivery and Logistics' && (
                <div className="relative">
                  <Building2 className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-blue-500" />
                  <input
                    type="text"
                    placeholder="Company name (optional)"
                    value={form.companyName}
                    onChange={(e) => setField('companyName', e.target.value)}
                    className="w-full rounded-full border border-slate-300 py-2.5 pl-11 pr-4 text-sm focus:border-blue-600 focus:outline-none"
                  />
                </div>
              )}

              <p className="text-[11px] text-slate-500">
                New accounts start on the <strong>Free plan</strong> regardless of account purpose.
              </p>

              <button
                type="submit"
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-blue-600 py-3 text-sm font-bold text-white shadow-sm shadow-blue-600/25 transition hover:bg-blue-700 disabled:opacity-60"
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                Create Free Account
              </button>
            </form>
          )}

          {/* FORGOT PASSWORD */}
          {mode === 'forgot' && (
            <form onSubmit={handleForgot} className="space-y-3.5">
              <p className="text-xs text-slate-600">
                Enter your registered email address to request a password reset token.
              </p>
              <input
                required
                type="email"
                placeholder="Email address"
                value={form.email}
                onChange={(e) => setField('email', e.target.value)}
                className="w-full rounded-full border border-slate-300 px-4 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-blue-600 py-2.5 text-sm font-bold text-white hover:bg-blue-700"
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                Request Reset Link
              </button>
              <div className="flex justify-between text-xs font-semibold text-blue-600">
                <button type="button" onClick={() => setMode('login')} className="hover:underline">
                  Back to Sign In
                </button>
                <button type="button" onClick={() => setMode('reset')} className="hover:underline">
                  Have a reset token?
                </button>
              </div>
            </form>
          )}

          {/* RESET PASSWORD */}
          {mode === 'reset' && (
            <form onSubmit={handleReset} className="space-y-3.5">
              <input
                required
                type="text"
                placeholder="Single-use reset token"
                value={form.resetToken}
                onChange={(e) => setField('resetToken', e.target.value)}
                className="w-full rounded-full border border-slate-300 px-4 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
              />
              <input
                required
                type="password"
                minLength={6}
                placeholder="New password (min 6 chars)"
                value={form.password}
                onChange={(e) => setField('password', e.target.value)}
                className="w-full rounded-full border border-slate-300 px-4 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
              />
              <input
                required
                type="password"
                minLength={6}
                placeholder="Confirm new password"
                value={form.confirmPassword}
                onChange={(e) => setField('confirmPassword', e.target.value)}
                className="w-full rounded-full border border-slate-300 px-4 py-2.5 text-sm focus:border-blue-600 focus:outline-none"
              />
              <button
                type="submit"
                disabled={busy}
                className="flex w-full items-center justify-center gap-2 rounded-full bg-blue-600 py-2.5 text-sm font-bold text-white hover:bg-blue-700"
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                Update Password
              </button>
              <button
                type="button"
                onClick={() => setMode('login')}
                className="w-full text-center text-xs font-semibold text-blue-600 hover:underline"
              >
                Back to Sign In
              </button>
            </form>
          )}

          {/* Footer Action: Continue as Guest */}
          <div className="mt-5 border-t border-slate-100 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="w-full rounded-full border border-slate-200 bg-white py-2.5 text-xs font-semibold text-slate-600 transition hover:bg-slate-50"
            >
              Continue as Guest
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
