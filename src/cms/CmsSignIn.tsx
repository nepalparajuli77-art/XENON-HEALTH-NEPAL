import React, { useEffect, useState } from 'react';
import { AlertCircle, ArrowLeft, Eye, EyeOff, Lock } from 'lucide-react';
import { cmsApi, CmsApiError, type CmsSessionSnapshot } from './cmsApi';

interface CmsSignInProps {
  needsOwnerBootstrap: boolean;
  statusError?: string | null;
  onRetryStatus?: () => void;
  onAuthenticated: (snapshot: CmsSessionSnapshot) => void;
  onExitToPublic: () => void;
}

type AuthStep = 'credentials' | 'bootstrap';

export const CmsSignIn: React.FC<CmsSignInProps> = ({
  needsOwnerBootstrap,
  statusError,
  onRetryStatus,
  onAuthenticated,
  onExitToPublic
}) => {
  const [step, setStep] = useState<AuthStep>(needsOwnerBootstrap ? 'bootstrap' : 'credentials');
  const [fullName, setFullName] = useState('');
  const [userId, setUserId] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setStep(needsOwnerBootstrap ? 'bootstrap' : 'credentials');
    setError('');
  }, [needsOwnerBootstrap]);

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const cleanName = fullName.trim();
    const cleanId = userId.trim();
    if (!cleanName || !cleanId || !password) {
      setError('Complete all fields to continue.');
      return;
    }
    if (!/^[A-Za-z0-9][A-Za-z0-9._@-]{2,63}$/.test(cleanId)) {
      setError('Enter a valid User ID.');
      return;
    }
    setBusy(true);
    try {
      const snapshot = await cmsApi.bootstrapOwner({
        email: cleanId,
        fullName: cleanName,
        password
      });
      setPassword('');
      onAuthenticated(snapshot);
    } catch (err: any) {
      if (err instanceof CmsApiError && err.status === 404) {
        setError('Admin security gate expired or server restarted. Refreshing gate...');
        setTimeout(() => window.location.reload(), 900);
      } else {
        setError(err?.message || 'Verification failed.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleCredentialsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!userId.trim() || !password) {
      setError('Enter your User ID and password.');
      return;
    }
    setBusy(true);
    try {
      const snapshot = await cmsApi.login(userId.trim(), password);
      setPassword('');
      onAuthenticated(snapshot);
    } catch (err: any) {
      if (err instanceof CmsApiError && err.status === 404) {
        setError('Admin security gate expired or server restarted. Refreshing gate...');
        setTimeout(() => window.location.reload(), 900);
      } else {
        setError(err?.message || 'Invalid credentials.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="min-h-screen flex flex-col"
      style={{
        backgroundColor: 'var(--cms-canvas)',
        color: 'var(--cms-ink)',
        fontFamily: '"DM Sans", system-ui, sans-serif'
      }}
    >
      {/* Top Bar */}
      <header
        className="px-6 py-4 flex items-center justify-between gap-8 border-b"
        style={{ borderColor: 'var(--cms-line)', backgroundColor: 'var(--cms-surface)' }}
      >
        <span
          className="text-base font-bold tracking-tight whitespace-nowrap shrink-0"
          style={{ fontFamily: '"Plus Jakarta Sans", sans-serif' }}
        >
          XENON HEALTH
        </span>

        <button
          type="button"
          onClick={onExitToPublic}
          className="min-h-[40px] px-4 rounded-lg border text-xs font-medium inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
          style={{ borderColor: 'var(--cms-line)' }}
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Back to platform</span>
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-8">
        <div
          className="w-full max-w-[440px] rounded-2xl border p-6 sm:p-8 shadow-sm"
          style={{
            backgroundColor: 'var(--cms-surface)',
            borderColor: 'var(--cms-line)'
          }}
        >
          {statusError && (
            <div className="mb-5 p-3 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2">
              <span>{statusError}</span>
              {onRetryStatus && (
                <button
                  type="button"
                  onClick={onRetryStatus}
                  className="px-2.5 py-1 rounded border border-amber-500/40 font-semibold shrink-0 cursor-pointer"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {step === 'bootstrap' ? (
            <form onSubmit={handleBootstrap} autoComplete="off" className="space-y-4">
              <div>
                <h1
                  className="text-xl font-bold tracking-tight"
                  style={{ fontFamily: '"Plus Jakarta Sans", sans-serif' }}
                >
                  Admin Access
                </h1>
                <p className="mt-1 text-xs" style={{ color: 'var(--cms-ink-muted)' }}>
                  Authorized administrator only.
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--cms-ink-muted)' }}>
                  Full Name
                </label>
                <input
                  type="text"
                  name="xenon_admin_fullname"
                  autoFocus
                  autoComplete="off"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Enter your full name"
                  className="w-full min-h-[44px] px-3.5 rounded-lg border text-sm focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
                  style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--cms-ink-muted)' }}>
                  Admin User ID
                </label>
                <input
                  type="text"
                  name="xenon_admin_userid_setup"
                  autoComplete="off"
                  required
                  value={userId}
                  onChange={(e) => setUserId(e.target.value)}
                  placeholder="Enter User ID"
                  className="w-full min-h-[44px] px-3.5 rounded-lg border text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
                  style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--cms-ink-muted)' }}>
                  Password
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    name="xenon_admin_password_setup"
                    autoComplete="new-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full min-h-[44px] pl-3.5 pr-10 rounded-lg border text-sm focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
                    style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((p) => !p)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {error && (
                <div className="p-3 rounded-lg border border-red-500/30 bg-red-500/10 text-xs font-medium text-red-700 dark:text-red-300 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[44px] px-5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Lock className="w-4 h-4" />
                <span>{busy ? 'Verifying...' : 'Continue'}</span>
              </button>
            </form>
          ) : (
            <form onSubmit={handleCredentialsSubmit} autoComplete="off" className="space-y-4">
              <div>
                <h1
                  className="text-xl font-bold tracking-tight"
                  style={{ fontFamily: '"Plus Jakarta Sans", sans-serif' }}
                >
                  Admin Sign In
                </h1>
                <p className="mt-1 text-xs" style={{ color: 'var(--cms-ink-muted)' }}>
                  Authorized administrator only.
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--cms-ink-muted)' }}>
                  User ID
                </label>
                <input
                  type="text"
                  name="xenon_admin_userid"
                  autoFocus
                  autoComplete="off"
                  value={userId}
                  onChange={(e) => setUserId(e.target.value)}
                  placeholder="Enter User ID"
                  className="w-full min-h-[44px] px-3.5 rounded-lg border text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
                  style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--cms-ink-muted)' }}>
                  Password
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    name="xenon_admin_password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full min-h-[44px] pl-3.5 pr-10 rounded-lg border text-sm focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
                    style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((p) => !p)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {error && (
                <div className="p-3 rounded-lg border border-red-500/30 bg-red-500/10 text-xs font-medium text-red-700 dark:text-red-300 flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[44px] px-5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-2 transition-colors"
              >
                <Lock className="w-4 h-4" />
                <span>{busy ? 'Signing in...' : 'Sign In'}</span>
              </button>
            </form>
          )}
        </div>
      </main>
    </div>
  );
};
