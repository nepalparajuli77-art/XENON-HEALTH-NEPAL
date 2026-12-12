import React, { useEffect, useState } from 'react';
import { AlertCircle, ArrowLeft, Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { cmsApi, type CmsSessionSnapshot } from './cmsApi';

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
  const [userId, setUserId] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setStep(needsOwnerBootstrap ? 'bootstrap' : 'credentials');
  }, [needsOwnerBootstrap]);

  const isProdHost =
    typeof window !== 'undefined' &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1';

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const cleanId = userId.trim();
    if (!/^[A-Za-z0-9][A-Za-z0-9._@-]{2,63}$/.test(cleanId) || fullName.trim().length < 2) {
      setError('Enter your name and a User ID (3–64 characters).');
      return;
    }
    if (password.length < 10) {
      setError('Admin password must be at least 10 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    try {
      const snapshot = await cmsApi.bootstrapOwner({
        email: cleanId,
        fullName: fullName.trim(),
        password
      });
      setPassword('');
      setConfirmPassword('');
      onAuthenticated(snapshot);
    } catch (err: any) {
      setError(err?.message || 'Unable to create admin account.');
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
      setError(err?.message || 'Invalid User ID or password.');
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
        className="px-6 py-4 flex items-center justify-between gap-6 border-b"
        style={{ borderColor: 'var(--cms-line)', backgroundColor: 'var(--cms-surface)' }}
      >
        <div className="flex items-center gap-3 min-w-0">
          <span
            className="text-base font-bold tracking-tight whitespace-nowrap shrink-0"
            style={{ fontFamily: '"Plus Jakarta Sans", sans-serif' }}
          >
            XENON HEALTH
          </span>
          <span aria-hidden="true" style={{ color: 'var(--cms-ink-muted)' }}>·</span>
          <span className="text-sm font-medium truncate" style={{ color: 'var(--cms-ink-muted)' }}>
            Admin Console
          </span>
        </div>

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
          className="w-full max-w-[880px] rounded-2xl border overflow-hidden grid grid-cols-1 lg:grid-cols-[0.95fr_1.05fr] shadow-sm"
          style={{
            backgroundColor: 'var(--cms-surface)',
            borderColor: 'var(--cms-line)'
          }}
        >
          {/* Left Institutional Summary Panel */}
          <section
            className="p-6 sm:p-8 flex flex-col justify-between gap-8 border-b lg:border-b-0 lg:border-r"
            style={{
              backgroundColor: 'var(--cms-raised)',
              borderColor: 'var(--cms-line)'
            }}
          >
            <div className="space-y-4">
              <p className="text-xs font-medium" style={{ color: 'var(--cms-ink-muted)' }}>
                {isProdHost ? 'Production workspace' : 'Local workspace'} · Single Administrator
              </p>
              <h1
                className="text-2xl sm:text-3xl font-bold tracking-tight text-balance"
                style={{ fontFamily: '"Plus Jakarta Sans", sans-serif' }}
              >
                XENON HEALTH Control Plane
              </h1>
              <p className="text-sm leading-relaxed" style={{ color: 'var(--cms-ink-muted)' }}>
                Manage Nepal hospital directories, verify NMC specialist credentials, publish health guidance, and download account directories from one protected console.
              </p>
            </div>

            <dl className="divide-y text-xs" style={{ borderColor: 'var(--cms-line)' }}>
              <div className="py-3 flex items-center justify-between gap-4">
                <dt style={{ color: 'var(--cms-ink-muted)' }}>Access model</dt>
                <dd className="font-medium text-right">Single Admin · User ID &amp; Password</dd>
              </div>
              <div className="py-3 flex items-center justify-between gap-4" style={{ borderColor: 'var(--cms-line)' }}>
                <dt style={{ color: 'var(--cms-ink-muted)' }}>Verification</dt>
                <dd className="font-medium font-mono tabular-nums text-right">Server scrypt + HttpOnly cookie</dd>
              </div>
              <div className="py-3 flex items-center justify-between gap-4" style={{ borderColor: 'var(--cms-line)' }}>
                <dt style={{ color: 'var(--cms-ink-muted)' }}>Two-factor auth</dt>
                <dd className="font-medium text-right">Off (optional later)</dd>
              </div>
            </dl>
          </section>

          {/* Right Form Panel */}
          <section className="p-6 sm:p-8 flex flex-col justify-center">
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
                  <h2
                    className="text-xl font-bold tracking-tight"
                    style={{ fontFamily: '"Plus Jakarta Sans", sans-serif' }}
                  >
                    Create Admin Account
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--cms-ink-muted)' }}>
                    First-time setup. Choose the single administrator User ID and password stored on the server.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--cms-ink-muted)' }}>
                    Administrator Name
                  </label>
                  <input
                    type="text"
                    name="xenon_admin_fullname"
                    autoComplete="off"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="Primary Administrator"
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
                    name="xenon_admin_bootstrap_id"
                    autoComplete="off"
                    required
                    value={userId}
                    onChange={(e) => setUserId(e.target.value)}
                    placeholder="Choose a User ID"
                    className="w-full min-h-[44px] px-3.5 rounded-lg border text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
                    style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--cms-ink-muted)' }}>
                    Password (10+ characters)
                  </label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      name="xenon_admin_bootstrap_pw"
                      autoComplete="new-password"
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Create a strong password"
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

                <div>
                  <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--cms-ink-muted)' }}>
                    Confirm Password
                  </label>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    name="xenon_admin_bootstrap_pw_confirm"
                    autoComplete="new-password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="w-full min-h-[44px] px-3.5 rounded-lg border text-sm focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
                    style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
                  />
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
                  <ShieldCheck className="w-4 h-4" />
                  <span>{busy ? 'Creating account...' : 'Create Admin Account'}</span>
                </button>
              </form>
            ) : (
              <form onSubmit={handleCredentialsSubmit} autoComplete="off" className="space-y-4">
                <div>
                  <h2
                    className="text-xl font-bold tracking-tight"
                    style={{ fontFamily: '"Plus Jakarta Sans", sans-serif' }}
                  >
                    Admin Sign In
                  </h2>
                  <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--cms-ink-muted)' }}>
                    Enter your administrator User ID and password.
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
                  <span>{busy ? 'Signing in...' : 'Sign in to Admin Console'}</span>
                </button>

                <p className="text-[11px] leading-relaxed pt-1" style={{ color: 'var(--cms-ink-muted)' }}>
                  Sessions lock automatically after 15 minutes of inactivity.
                </p>
              </form>
            )}
          </section>
        </div>
      </main>
    </div>
  );
};
