import React, { useEffect, useState } from 'react';
import { Lock, ShieldCheck, X } from 'lucide-react';
import { cmsApi } from './cmsApi';

interface StepUpDialogProps {
  open: boolean;
  actionLabel: string;
  onCancel: () => void;
  onSuccess: () => Promise<void> | void;
}

export const StepUpDialog: React.FC<StepUpDialogProps> = ({
  open,
  actionLabel,
  onCancel,
  onSuccess
}) => {
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, busy, onCancel]);

  if (!open) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!password || code.trim().length < 6) {
      setError('Enter your password and 6-digit authenticator code.');
      return;
    }
    setBusy(true);
    try {
      await cmsApi.stepUp(password, code.trim());
      setPassword('');
      setCode('');
      await onSuccess();
    } catch (err: any) {
      setError(err?.message || 'Step-up verification failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="stepup-title"
    >
      <div
        className="w-full max-w-md rounded-2xl border p-6 shadow-2xl"
        style={{
          backgroundColor: 'var(--cms-surface)',
          borderColor: 'var(--cms-line)',
          color: 'var(--cms-ink)'
        }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-lg flex items-center justify-center bg-blue-500/10 text-blue-600 dark:text-blue-400">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h2 id="stepup-title" className="text-base font-semibold">
                Confirm your identity
              </h2>
              <p className="text-xs" style={{ color: 'var(--cms-ink-muted)' }}>
                Step-up verification required for: {actionLabel}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            aria-label="Close dialog"
            className="min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--cms-ink-muted)' }}>
              Staff password
            </label>
            <input
              type="password"
              autoFocus
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              className="w-full min-h-[42px] px-3 rounded-lg border text-sm focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
              style={{
                backgroundColor: 'var(--cms-raised)',
                borderColor: 'var(--cms-line)',
                color: 'var(--cms-ink)'
              }}
            />
          </div>

          <div>
            <label className="block text-xs font-medium mb-1.5" style={{ color: 'var(--cms-ink-muted)' }}>
              Authenticator 6-digit code
            </label>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={8}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/[^0-9]/g, ''))}
              placeholder="000000"
              className="w-full min-h-[42px] px-3 rounded-lg border font-mono text-base tracking-[0.25em] focus:outline-none focus:ring-2 focus:ring-blue-600 focus:ring-offset-2"
              style={{
                backgroundColor: 'var(--cms-raised)',
                borderColor: 'var(--cms-line)',
                color: 'var(--cms-ink)'
              }}
            />
          </div>

          {error && (
            <div className="p-3 rounded-lg border border-red-500/30 bg-red-500/10 text-xs font-medium text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onCancel}
              disabled={busy}
              className="min-h-[40px] px-4 rounded-lg border text-sm font-medium cursor-pointer"
              style={{ borderColor: 'var(--cms-line)' }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[40px] px-4 rounded-lg text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 inline-flex items-center gap-2 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>{busy ? 'Verifying...' : 'Confirm and continue'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
