import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  Check,
  Copy,
  KeyRound,
  Lock,
  ShieldAlert,
  ShieldCheck
} from 'lucide-react';
import { cmsApi, type CmsSessionSnapshot } from './cmsApi';

interface CmsSignInProps {
  needsOwnerBootstrap: boolean;
  statusError?: string | null;
  onRetryStatus?: () => void;
  onAuthenticated: (snapshot: CmsSessionSnapshot) => void;
  onExitToPublic: () => void;
}

type AuthStep = 'credentials' | 'bootstrap' | 'totp' | 'recovery_backup';

export const CmsSignIn: React.FC<CmsSignInProps> = ({
  needsOwnerBootstrap,
  statusError,
  onRetryStatus,
  onAuthenticated,
  onExitToPublic
}) => {
  const [step, setStep] = useState<AuthStep>(needsOwnerBootstrap ? 'bootstrap' : 'credentials');
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [needsTotpSetup, setNeedsTotpSetup] = useState(false);
  const [verifiedEmail, setVerifiedEmail] = useState('');
  const [otpauthUrl, setOtpauthUrl] = useState('');
  const [manualSecret, setManualSecret] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [useRecoveryMode, setUseRecoveryMode] = useState(false);

  const [pendingSession, setPendingSession] = useState<CmsSessionSnapshot | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [copiedRecovery, setCopiedRecovery] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setStep((prev) => {
      if (prev === 'totp' || prev === 'recovery_backup') return prev;
      return needsOwnerBootstrap ? 'bootstrap' : 'credentials';
    });
  }, [needsOwnerBootstrap]);

  useEffect(() => {
    if (!otpauthUrl) {
      setQrDataUrl('');
      return;
    }
    QRCode.toDataURL(otpauthUrl, {
      width: 200,
      margin: 1,
      color: { dark: '#0F172A', light: '#FFFFFF' }
    })
      .then((url) => setQrDataUrl(url))
      .catch(() => setQrDataUrl(''));
  }, [otpauthUrl]);

  const isProdHost =
    typeof window !== 'undefined' &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1';

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const cleanId = email.trim();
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
      const res = await cmsApi.bootstrapOwner({
        email: cleanId,
        fullName: fullName.trim(),
        password
      });
      setPassword('');
      setConfirmPassword('');
      setNeedsTotpSetup(true);
      setVerifiedEmail(cleanId.toLowerCase());
      setOtpauthUrl(res.otpauthUrl);
      setManualSecret(res.manualSecret);
      setStep('totp');
    } catch (err: any) {
      setError(err?.message || 'Unable to initialize owner account.');
    } finally {
      setBusy(false);
    }
  };

  const handleCredentialsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!email.trim() || !password) {
      setError('Enter your User ID and password.');
      return;
    }
    setBusy(true);
    try {
      const res = await cmsApi.login(email.trim(), password);
      setPassword('');
      setNeedsTotpSetup(Boolean(res.needsTotpSetup));
      setVerifiedEmail(res.staffEmail || email.trim().toLowerCase());
      setOtpauthUrl(res.otpauthUrl || '');
      setManualSecret(res.manualSecret || '');
      setTotpCode('');
      setUseRecoveryMode(false);
      setStep('totp');
    } catch (err: any) {
      setError(err?.message || 'Invalid credentials.');
    } finally {
      setBusy(false);
    }
  };

  const handleTotpVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const clean = totpCode.trim();
    if (clean.length < 6) {
      setError(useRecoveryMode ? 'Enter an 8-character recovery code.' : 'Enter the 6-digit authenticator code.');
      return;
    }
    setBusy(true);
    try {
      const res = await cmsApi.verifyTotp(clean);
      const snapshot: CmsSessionSnapshot = {
        staff: res.staff,
        csrfToken: res.csrfToken,
        authAt: res.authAt,
        expiresAt: res.expiresAt,
        idleTimeoutMs: res.idleTimeoutMs,
        stepUpFreshUntil: res.stepUpFreshUntil,
        recoveryCodesRemaining: res.recoveryCodesRemaining
      };
      if (Array.isArray(res.recoveryCodes) && res.recoveryCodes.length > 0) {
        setPendingSession(snapshot);
        setRecoveryCodes(res.recoveryCodes);
        setStep('recovery_backup');
      } else {
        onAuthenticated(snapshot);
      }
    } catch (err: any) {
      setError(err?.message || 'Verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyRecoveryCodes = async () => {
    try {
      await navigator.clipboard.writeText(recoveryCodes.join('\n'));
      setCopiedRecovery(true);
      setTimeout(() => setCopiedRecovery(false), 2000);
    } catch {}
  };

  const handleCopySecret = async () => {
    if (!manualSecret) return;
    try {
      await navigator.clipboard.writeText(manualSecret);
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 2000);
    } catch {}
  };

  return (
    <div
      className="min-h-screen flex flex-col"
      style={{ backgroundColor: 'var(--cms-canvas)', color: 'var(--cms-ink)' }}
    >
      {/* 4px Environment strip */}
      <div
        className={`h-1 w-full ${isProdHost ? 'bg-red-600' : 'bg-slate-500'}`}
        aria-hidden="true"
      />

      <div className="px-6 py-4 flex items-center justify-between border-b" style={{ borderColor: 'var(--cms-line)', backgroundColor: 'var(--cms-surface)' }}>
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold text-sm">
            X
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight" style={{ fontFamily: '"Plus Jakarta Sans", sans-serif' }}>
              XENON HEALTH Admin
            </div>
            <div className="text-[11px] font-mono" style={{ color: 'var(--cms-ink-muted)' }}>
              {isProdHost ? 'Production · Staff MFA Gate' : 'Local Workspace · Staff MFA Gate'}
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
                  Claim the workspace owner account with a User ID and password. You will enroll an authenticator app next.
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
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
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
                <span>{busy ? 'Creating owner...' : 'Continue to 2FA enrollment'}</span>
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
                  Authorized accounts only. Two-factor authentication is required on every sign-in.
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
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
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

          {step === 'totp' && (
            <form onSubmit={handleTotpVerify} className="space-y-4">
              <div>
                <h1 className="text-2xl font-bold tracking-tight" style={{ fontFamily: '"Plus Jakarta Sans", sans-serif' }}>
                  {needsTotpSetup ? 'Set up authenticator app' : 'Enter your verification code'}
                </h1>
                <p className="mt-1.5 text-sm leading-relaxed" style={{ color: 'var(--cms-ink-muted)' }}>
                  {needsTotpSetup
                    ? 'Scan the QR code in Google Authenticator, 1Password, or Bitwarden, then type the 6-digit code.'
                    : useRecoveryMode
                    ? 'Enter one of your single-use 8-character recovery codes.'
                    : 'Open your authenticator app and type the 6-digit code.'}
                </p>
              </div>

              {needsTotpSetup && (
                <div
                  className="p-4 rounded-xl border space-y-3"
                  style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
                >
                  {verifiedEmail && (
                    <div className="text-xs text-center" style={{ color: 'var(--cms-ink-muted)' }}>
                      Account ID: <span className="font-mono font-semibold" style={{ color: 'var(--cms-ink)' }}>{verifiedEmail}</span>
                    </div>
                  )}
                  {qrDataUrl && (
                    <div className="flex justify-center">
                      <img
                        src={qrDataUrl}
                        alt="Authenticator QR code"
                        className="w-44 h-44 rounded-lg border bg-white p-2"
                      />
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-mono break-all select-all">{manualSecret}</span>
                    <button
                      type="button"
                      onClick={handleCopySecret}
                      className="min-h-[36px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 shrink-0 cursor-pointer"
                      style={{ borderColor: 'var(--cms-line)', backgroundColor: 'var(--cms-surface)' }}
                    >
                      {copiedSecret ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedSecret ? 'Copied' : 'Copy key'}</span>
                    </button>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--cms-ink-muted)' }}>
                  {useRecoveryMode ? 'Recovery code' : '6-digit code'}
                </label>
                <input
                  type="text"
                  autoFocus
                  autoComplete="one-time-code"
                  inputMode={useRecoveryMode ? 'text' : 'numeric'}
                  maxLength={useRecoveryMode ? 12 : 6}
                  value={totpCode}
                  onChange={(e) =>
                    setTotpCode(
                      useRecoveryMode
                        ? e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '')
                        : e.target.value.replace(/[^0-9]/g, '')
                    )
                  }
                  placeholder={useRecoveryMode ? 'ABCD1234' : '000000'}
                  className="w-full min-h-[46px] px-4 rounded-lg border font-mono text-xl tracking-[0.3em] text-center focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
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
                <KeyRound className="w-4 h-4" />
                <span>{busy ? 'Verifying...' : 'Verify and sign in'}</span>
              </button>

              {!needsTotpSetup && (
                <button
                  type="button"
                  onClick={() => {
                    setUseRecoveryMode((prev) => !prev);
                    setTotpCode('');
                    setError('');
                  }}
                  className="w-full min-h-[40px] text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  {useRecoveryMode ? 'Use 6-digit authenticator code instead' : 'Use a recovery code instead'}
                </button>
              )}
            </form>
          )}

          {step === 'recovery_backup' && pendingSession && (
            <div className="space-y-4">
              <div className="flex items-start gap-3">
                <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <h1 className="text-lg font-bold">Save your recovery codes</h1>
                  <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--cms-ink-muted)' }}>
                    These single-use codes are shown once. Store them offline in a safe place before continuing.
                  </p>
                </div>
              </div>

              <div
                className="grid grid-cols-2 gap-2 p-3 rounded-xl border font-mono text-sm"
                style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
              >
                {recoveryCodes.map((c) => (
                  <div key={c} className="px-2 py-1 rounded bg-white/60 dark:bg-slate-900/60 text-center">
                    {c}
                  </div>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyRecoveryCodes}
                  className="flex-1 min-h-[40px] rounded-lg border text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  style={{ borderColor: 'var(--cms-line)' }}
                >
                  {copiedRecovery ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedRecovery ? 'Copied codes' : 'Copy all codes'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => onAuthenticated(pendingSession)}
                  className="flex-1 min-h-[40px] rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                >
                  I saved these codes
                </button>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
};
