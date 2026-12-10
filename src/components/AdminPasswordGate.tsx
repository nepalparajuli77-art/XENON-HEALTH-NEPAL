import React, { useState, useEffect } from 'react';
import { Lock, Eye, EyeOff, ShieldCheck, AlertCircle, ArrowLeft, Mail, Send, CheckCircle2, Sun, Moon } from 'lucide-react';
import { User } from '../types';
import { api } from '../services/api';

interface AdminPasswordGateProps {
  onUnlocked: (adminUser: User) => void;
  onExitToPublic: () => void;
  isDark: boolean;
  onToggleTheme: () => void;
}

export const AdminPasswordGate: React.FC<AdminPasswordGateProps> = ({
  onUnlocked,
  onExitToPublic,
  isDark,
  onToggleTheme
}) => {
  const [statusLoading, setStatusLoading] = useState(true);
  const [adminConfigured, setAdminConfigured] = useState(true);
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [lockoutUntil, setLockoutUntil] = useState<number | null>(null);
  const [remainingSec, setRemainingSec] = useState<number>(0);

  // Gmail Password Reset state (same contact/OTP pattern via nepal.parajuli.77@gmail.com)
  const [showResetHelp, setShowResetHelp] = useState(false);
  const [sendingResetOtp, setSendingResetOtp] = useState(false);
  const [resetOtpSent, setResetOtpSent] = useState(false);
  const [resetMessage, setResetMessage] = useState('');
  const [resetError, setResetError] = useState('');
  const [resetOtp, setResetOtp] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [submittingReset, setSubmittingReset] = useState(false);

  useEffect(() => {
    let active = true;
    api.getAdminStatus().then((st) => {
      if (!active) return;
      setAdminConfigured(st.configured);
      setStatusLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!lockoutUntil) {
      setRemainingSec(0);
      return;
    }
    const tick = () => {
      const rem = Math.max(0, Math.ceil((lockoutUntil - Date.now()) / 1000));
      setRemainingSec(rem);
      if (rem <= 0) {
        setLockoutUntil(null);
      }
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [lockoutUntil]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lockoutUntil && Date.now() < lockoutUntil) {
      setError(`Security lockout active. Retry in ${remainingSec}s.`);
      return;
    }

    setError('');
    const pwd = password.trim();
    if (!pwd) {
      setError('Administrator password is required.');
      return;
    }

    if (!adminConfigured) {
      if (pwd.length < 8) {
        setError('Password must be at least 8 characters long.');
        return;
      }
      setResetNewPassword(pwd);
      setShowResetHelp(true);
      await handleSendAdminOtp();
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.adminUnlock(pwd);

      if (res.requiresAdminClaim) {
        setAdminConfigured(false);
        if (pwd.length >= 8) {
          setResetNewPassword(pwd);
          setShowResetHelp(true);
          await handleSendAdminOtp();
        } else {
          setError('Enter an 8+ character password, then verify with Gmail OTP.');
        }
        return;
      }

      if (res.success && res.user) {
        setPassword('');
        onUnlocked(res.user);
        return;
      }

      if (res.locked && res.remainingSec) {
        setLockoutUntil(Date.now() + res.remainingSec * 1000);
        setError(`Too many failed attempts. Console locked for ${res.remainingSec}s.`);
      } else {
        setError(res.error || 'Invalid administrator password.');
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to verify administrator credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendAdminOtp = async () => {
    setResetError('');
    setResetMessage('');
    setSendingResetOtp(true);
    try {
      const res = await api.requestAdminPasswordReset();
      if (res.success) {
        setResetOtpSent(true);
        setResetMessage(res.message || '6-digit recovery code sent to nepal.parajuli.77@gmail.com.');
      } else {
        setResetError(res.error || 'Contact nepal.parajuli.77@gmail.com to reset the administrator password.');
      }
    } catch (err: any) {
      setResetError(err?.message || 'Contact nepal.parajuli.77@gmail.com for administrator password recovery.');
    } finally {
      setSendingResetOtp(false);
    }
  };

  const handleConfirmAdminReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetError('');
    setResetMessage('');
    if (resetOtp.trim().length !== 6) {
      setResetError('Enter the 6-digit recovery code sent to nepal.parajuli.77@gmail.com.');
      return;
    }
    if (resetNewPassword.trim().length < 8) {
      setResetError('New password must be at least 8 characters long.');
      return;
    }

    setSubmittingReset(true);
    try {
      const res = await api.confirmAdminPasswordReset(resetOtp.trim(), resetNewPassword.trim());
      if (res.success && res.user) {
        setPassword('');
        setResetOtp('');
        setResetNewPassword('');
        onUnlocked(res.user);
        return;
      }
      setResetError(res.error || 'Invalid or expired verification code.');
    } catch (err: any) {
      setResetError(err?.message || 'Unable to reset administrator password.');
    } finally {
      setSubmittingReset(false);
    }
  };

  return (
    <div
      className="min-h-screen w-full flex flex-col bg-slate-50 dark:bg-[#070B12] text-slate-900 dark:text-slate-100"
      style={{ fontFamily: "'Plus Jakarta Sans', 'DM Sans', system-ui, sans-serif" }}
    >
      {/* Top Minimal System Bar */}
      <header className="h-14 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111E] flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-slate-900 dark:bg-slate-800 border border-slate-700 text-teal-400 flex items-center justify-center">
            <ShieldCheck className="w-4 h-4" />
          </div>
          <div>
            <div className="text-xs font-bold tracking-wider uppercase text-slate-900 dark:text-white">
              XENON HEALTH · SYSTEM OPERATIONS
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              System Administrator Console
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleTheme}
            className="h-9 w-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer"
            aria-label="Toggle theme"
          >
            {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={onExitToPublic}
            className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Return to Public Portal</span>
          </button>
        </div>
      </header>

      {/* Centered Password Challenge Card */}
      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0D1422] shadow-lg overflow-hidden">
          <div className="px-6 py-5 border-b border-slate-200 dark:border-slate-800 bg-slate-900 text-white">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center text-amber-400">
                <Lock className="w-4 h-4" />
              </div>
              <div>
                <h1 className="text-sm font-bold tracking-tight">
                  Administrator Password Required
                </h1>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Verification is enforced on every entry to the system console
                </p>
              </div>
            </div>
          </div>

          <div className="p-6 space-y-4 text-xs">
            {statusLoading ? (
              <div className="py-6 text-center text-slate-500 dark:text-slate-400">
                Checking administrator access...
              </div>
            ) : !showResetHelp ? (
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                  {adminConfigured
                    ? 'Enter your administrator password to unlock telemetry, registry management, security logs, and email diagnostics.'
                    : 'Enter an administrator password (minimum 8 characters), then confirm the 6-digit Gmail OTP sent to nepal.parajuli.77@gmail.com.'}
                </div>

                {error && (
                  <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-300 font-semibold flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{error}</span>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="admin-unlock-password"
                    className="block font-semibold text-slate-700 dark:text-slate-200 mb-1.5"
                  >
                    Administrator Password
                  </label>
                  <div className="relative">
                    <input
                      id="admin-unlock-password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoFocus
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter administrator password"
                      className="w-full px-3.5 py-2.5 pr-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono text-xs focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting || (Boolean(lockoutUntil) && remainingSec > 0)}
                  className="w-full h-10 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-700 text-white font-bold text-xs flex items-center justify-center gap-2 cursor-pointer transition-colors disabled:opacity-50"
                >
                  {submitting ? (
                    <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  ) : (
                    <>
                      <Lock className="w-3.5 h-3.5" />
                      <span>
                        {remainingSec > 0
                          ? `Locked (${remainingSec}s)`
                          : 'Unlock System Console'}
                      </span>
                    </>
                  )}
                </button>

                <div className="flex items-center justify-between pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>Forgot password?</span>
                  <button
                    type="button"
                    onClick={() => {
                      setShowResetHelp(true);
                      setResetError('');
                      setResetMessage('');
                    }}
                    className="font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer"
                  >
                    Reset via Gmail
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-3.5">
                <div className="p-3.5 rounded-lg bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 space-y-2">
                  <div className="flex items-center gap-2 text-blue-900 dark:text-blue-200 font-bold">
                    <Mail className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span>Administrator Password Recovery</span>
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                    To reset the administrator password, contact{' '}
                    <span className="font-mono font-bold text-blue-700 dark:text-blue-300">
                      nepal.parajuli.77@gmail.com
                    </span>{' '}
                    or request a 6-digit recovery code sent to that address from{' '}
                    <span className="font-mono">aaravpr2011.alt@gmail.com</span>.
                  </p>
                </div>

                {resetError && (
                  <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-300 font-semibold flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{resetError}</span>
                  </div>
                )}

                {resetMessage && (
                  <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-300 font-semibold flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{resetMessage}</span>
                  </div>
                )}

                {!resetOtpSent ? (
                  <button
                    type="button"
                    disabled={sendingResetOtp}
                    onClick={handleSendAdminOtp}
                    className="w-full h-10 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      {sendingResetOtp
                        ? 'Sending Recovery Code...'
                        : 'Send Recovery Code to nepal.parajuli.77@gmail.com'}
                    </span>
                  </button>
                ) : (
                  <form onSubmit={handleConfirmAdminReset} className="space-y-3">
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                        6-Digit Verification Code
                      </label>
                      <input
                        type="text"
                        maxLength={6}
                        required
                        value={resetOtp}
                        onChange={(e) => setResetOtp(e.target.value.replace(/[^0-9]/g, ''))}
                        placeholder="000000"
                        className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-center font-mono font-bold tracking-[0.3em]"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 dark:text-slate-200 mb-1">
                        New Administrator Password (min 8 chars)
                      </label>
                      <input
                        type="password"
                        minLength={8}
                        required
                        value={resetNewPassword}
                        onChange={(e) => setResetNewPassword(e.target.value)}
                        placeholder="Enter new password"
                        className="w-full px-3.5 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                      />
                    </div>
                    <button
                      type="submit"
                      disabled={submittingReset}
                      className="w-full h-10 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
                    >
                      {submittingReset ? 'Updating Password...' : 'Verify Code & Reset Password'}
                    </button>
                  </form>
                )}

                <button
                  type="button"
                  onClick={() => setShowResetHelp(false)}
                  className="w-full h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-semibold text-slate-700 dark:text-slate-300 cursor-pointer"
                >
                  Back to Password Entry
                </button>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
};
