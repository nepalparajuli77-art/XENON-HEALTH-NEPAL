import React, { useEffect, useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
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
      setError('Enter your full name and a User ID (3–64 characters).');
      return;
    }
    if (password.length < 10) {
      setError('Owner password must be at least 10 characters.');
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
      setError(err?.message || 'Unable to initialize owner account.');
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
      setError(err?.message || 'Invalid credentials.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="min-h-screen flex flex-col"
      style={{ backgroundColor: 'var(--cms-canvas)', color: 'var(--cms-ink)' }}
    >
      <div
        className={`h-1 w-full ${isProdHost ? 'bg-red-600' : 'bg-slate-500'}`}
        aria-hidden="true"
      />

      <div
        className="px-6 py-4 flex items-center justify-between border-b"
        style={{ borderColor: 'var(--cms-line)', backgroundColor: 'var(--cms-surface)' }}
      >
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold text-sm">
            X
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight" style={{ fontFamily: '"Plus Jakarta Sans", sans-serif' }}>
              XENON HEALTH Admin
            </div>
            <div className="text-[11px] font-mono" style={{ color: 'var(--cms-ink-muted)' }}>
              {isProdHost ? 'Production · Admin Console' : 'Local Workspace · Admin Console'}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onExitToPublic}
          className="min-h-[40px] px-3 rounded-lg border text-xs font-medium cursor-pointer hover:bg-slate-100 dark:hover:bg-slate-800"
          style={{ borderColor: 'var(--cms-line)' }}
        >
          Back to XENON HEALTH
        </button>
      </div>

      <main className="flex-1 flex items-center justify-center p-4 sm:p-6">
        <div
          className="w-full max-w-md rounded-2xl border p-6 sm:p-8 shadow-xl"
          style={{
            backgroundColor: 'var(--cms-surface)',
            borderColor: 'var(--cms-line)'
          }}
        >
          {statusError && (
            <div className="mb-4 p-3 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2">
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

          {step === 'bootstrap' && (
            <form onSubmit={handleBootstrap} className="space-y-4">
              <div>
                <h1 className="text-2xl font-bold tracking-tight" style={{ fontFamily: '"Plus Jakarta Sans", sans-serif' }}>
                  Initialize owner account
                </h1>
                <p className="mt-1.5 text-sm leading-relaxed" style={{ color: 'var(--cms-ink-muted)' }}>
                  Claim the workspace owner account with a User ID and password stored securely on the server.
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--cms-ink-muted)' }}>
                  Full name
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Workspace Owner"
                  className="w-full min-h-[42px] px-3 rounded-lg border text-base focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
                  style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--cms-ink-muted)' }}>
                  User ID
                </label>
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={userId}
                  onChange={(e) => setUserId(e.target.value)}
                  placeholder="Choose a User ID"
                  className="w-full min-h-[42px] px-3 rounded-lg border text-base focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
                  style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--cms-ink-muted)' }}>
                  Password (10+ characters)
                </label>
                <input
                  type="password"
                  required
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Use a strong passphrase"
                  className="w-full min-h-[42px] px-3 rounded-lg border text-base focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
                  style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--cms-ink-muted)' }}>
                  Confirm password
                </label>
                <input
                  type="password"
                  required
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter passphrase"
                  className="w-full min-h-[42px] px-3 rounded-lg border text-base focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
                  style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
                />
              </div>

              {error && (
                <div className="p-3 rounded-lg border border-red-500/30 bg-red-500/10 text-xs font-medium text-red-700 dark:text-red-300">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[44px] rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-2"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>{busy ? 'Creating owner...' : 'Create owner account'}</span>
              </button>
            </form>
          )}

          {step === 'credentials' && (
            <form onSubmit={handleCredentialsSubmit} className="space-y-4">
              <div>
                <h1 className="text-2xl font-bold tracking-tight" style={{ fontFamily: '"Plus Jakarta Sans", sans-serif' }}>
                  Staff sign-in
                </h1>
                <p className="mt-1.5 text-sm leading-relaxed" style={{ color: 'var(--cms-ink-muted)' }}>
                  Authorized accounts only. Sign in with your server-verified User ID and password.
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--cms-ink-muted)' }}>
                  User ID
                </label>
                <input
                  type="text"
                  autoFocus
                  autoComplete="username"
                  value={userId}
                  onChange={(e) => setUserId(e.target.value)}
                  placeholder="Enter User ID"
                  className="w-full min-h-[42px] px-3 rounded-lg border text-base focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
                  style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
                />
              </div>

              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--cms-ink-muted)' }}>
                  Password
                </label>
                <input
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full min-h-[42px] px-3 rounded-lg border text-base focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
                  style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
                />
              </div>

              {error && (
                <div className="p-3 rounded-lg border border-red-500/30 bg-red-500/10 text-xs font-medium text-red-700 dark:text-red-300">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[44px] rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold cursor-pointer disabled:opacity-60 inline-flex items-center justify-center gap-2"
              >
                <Lock className="w-4 h-4" />
                <span>{busy ? 'Checking...' : 'Continue'}</span>
              </button>

              <p className="text-[11px] leading-relaxed pt-1" style={{ color: 'var(--cms-ink-muted)' }}>
                Sessions expire after 15 minutes of inactivity and are recorded in the append-only audit log.
              </p>
            </form>
          )}
        </div>
      </main>
    </div>
  );
};
