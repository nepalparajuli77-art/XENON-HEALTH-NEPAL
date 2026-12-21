import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Download,
  Eye,
  KeyRound,
  Lock,
  Mail,
  Plus,
  Power,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X
} from 'lucide-react';
import { NEPAL_DISTRICT_NAMES } from '../data/mockData';
import type { Hospital } from '../types';
import {
  cmsApi,
  CmsApiError,
  type CmsActiveSessionInfo,
  type CmsAuditEntry,
  type CmsBreakGlassItem,
  type CmsDraftItem,
  type CmsRole,
  type CmsStaffPublic
} from './cmsApi';

export type CmsNavTab =
  | 'review'
  | 'doctors'
  | 'hospitals'
  | 'emergency'
  | 'guides'
  | 'seo'
  | 'staff'
  | 'patients'
  | 'appointments'
  | 'audit'
  | 'security'
  | 'health'
  | 'email'
  | 'backups';

interface CommonProps {
  staff: CmsStaffPublic;
  showToast: (msg: string) => void;
  onNavigate: (tab: CmsNavTab) => void;
  onRefreshQueue: () => void;
  runWithStepUp: (label: string, action: () => Promise<void>) => Promise<void>;
}

const ROLE_LABELS: Record<CmsRole, string> = {
  owner: 'Owner',
  clinical_reviewer: 'Clinical reviewer',
  content_editor: 'Content editor',
  support: 'Support',
  auditor: 'Auditor'
};

function formatNptTime(iso?: string): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('en-US', {
      timeZone: 'Asia/Kathmandu',
      month: 'short',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false
    }) + ' NPT';
  } catch {
    return iso;
  }
}

function downloadTextFile(filename: string, content: string, mimeType = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function formatCredentialsDirectoryTxt(
  payload: Awaited<ReturnType<typeof cmsApi.getCredentialsDirectory>>
): string {
  const { generatedAt, receiptId, directory } = payload;
  const lines: string[] = [
    '========================================================================',
    'XENON HEALTH NEPAL - ADMIN LOGIN & CREDENTIALS DIRECTORY',
    '========================================================================',
    `Generated (UTC): ${generatedAt}`,
    `Audit Receipt:   ${receiptId || 'N/A'}`,
    '',
    'SECURITY POLICY:',
    directory.securityNote,
    'To issue a new password or passcode with an immediate downloadable .txt',
    'login slip, use "Reset credential" (Doctors) or "Reset password" (Patients)',
    'inside the Admin Console.',
    '',
    '------------------------------------------------------------------------',
    `1. ADMINISTRATOR ACCOUNT (${directory.admins.length})`,
    '------------------------------------------------------------------------'
  ];

  if (directory.admins.length === 0) {
    lines.push('No administrator account bootstrapped yet.');
  } else {
    directory.admins.forEach((a, idx) => {
      lines.push(
        `[${idx + 1}] User ID:         ${a.userId}`,
        `    Full Name:       ${a.fullName}`,
        `    Role:            ${a.role}`,
        `    Login URL Path:  ${a.loginPath}`,
        `    Password Storage:${a.passwordStatus}`,
        `    Env Secret Keys: CMS_ADMIN_USER_ID / CMS_ADMIN_PASSWORD`,
        `    Last Sign-In:    ${a.lastLoginAt || 'Never'}`,
        ''
      );
    });
  }

  lines.push(
    '------------------------------------------------------------------------',
    `2. DOCTORS DIRECTORY (${directory.doctors.length})`,
    '------------------------------------------------------------------------'
  );
  if (directory.doctors.length === 0) {
    lines.push('No doctors registered in directory.');
  } else {
    directory.doctors.forEach((d, idx) => {
      lines.push(
        `[${idx + 1}] Doctor ID:       ${d.id}`,
        `    Name:            ${d.name}`,
        `    NMC #:           ${d.nmcNumber || 'Unlisted'}`,
        `    Specialty:       ${d.specialty}`,
        `    Hospital:        ${d.hospital}`,
        `    Login Portal:    ${d.loginPortal}`,
        `    Passcode Status: ${d.passcodeStatus}`,
        ''
      );
    });
  }

  lines.push(
    '------------------------------------------------------------------------',
    `3. REGISTERED PATIENTS (${directory.patients.length})`,
    '------------------------------------------------------------------------'
  );
  if (directory.patients.length === 0) {
    lines.push('No patient accounts registered yet.');
  } else {
    directory.patients.forEach((p, idx) => {
      lines.push(
        `[${idx + 1}] Patient ID:      ${p.id}`,
        `    Username:        ${p.username}`,
        `    Full Name:       ${p.fullName}`,
        `    Email:           ${p.email || '—'}`,
        `    Phone:           ${p.phone || '—'}`,
        `    District:        ${p.district || '—'}`,
        `    Login Portal:    ${p.loginPortal}`,
        `    Auth Status:     ${p.authStatus}`,
        `    Created At:      ${p.createdAt || '—'}`,
        ''
      );
    });
  }

  lines.push('========================================================================');
  return lines.join('\n');
}

export const RoleBadge: React.FC<{ role: CmsRole | string }> = ({ role }) => (
  <span
    className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border"
    style={{
      backgroundColor: 'var(--cms-raised)',
      borderColor: 'var(--cms-line)',
      color: 'var(--cms-ink)'
    }}
  >
    {ROLE_LABELS[role as CmsRole] || role}
  </span>
);

export const StatusPill: React.FC<{ status: 'verified' | 'pending' | 'rejected' | 'critical' | 'warning' }> = ({ status }) => {
  const map = {
    verified: { label: 'Verified', cls: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30', icon: CheckCircle2 },
    pending: { label: 'Pending', cls: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30', icon: Clock },
    warning: { label: 'Needs attention', cls: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/30', icon: AlertTriangle },
    rejected: { label: 'Rejected', cls: 'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/30', icon: ShieldAlert },
    critical: { label: 'Critical', cls: 'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/30', icon: ShieldAlert }
  }[status];
  const Icon = map.icon;
  return (
    <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${map.cls}`}>
      <Icon className="w-3 h-3" />
      <span>{map.label}</span>
    </span>
  );
};

// ============================================================================
// 1. REVIEW QUEUE HOME
// ============================================================================
export const ReviewQueueView: React.FC<CommonProps> = ({
  staff,
  showToast,
  onNavigate,
  onRefreshQueue
}) => {
  const [data, setData] = useState<Awaited<ReturnType<typeof cmsApi.getReviewQueue>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [activeDraft, setActiveDraft] = useState<CmsDraftItem | null>(null);
  const [reviewReason, setReviewReason] = useState('');
  const [reviewError, setReviewError] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    setLoading(true);
    try {
      const res = await cmsApi.getReviewQueue();
      setData(res);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const canApprove = staff.role === 'owner' || staff.role === 'clinical_reviewer';

  const handleReviewDraft = async (decision: 'approve' | 'reject') => {
    if (!activeDraft) return;
    setReviewError('');
    if (reviewReason.trim().length < 6) {
      setReviewError('Enter a clear decision note (at least 6 characters).');
      return;
    }
    setBusy(true);
    try {
      const res = await cmsApi.reviewDraft(activeDraft.id, {
        decision,
        reason: reviewReason.trim()
      });
      setActiveDraft(null);
      setReviewReason('');
      showToast(
        decision === 'approve'
          ? `Published. Receipt ${res.receiptId} saved to the audit log.`
          : `Draft rejected. Receipt ${res.receiptId} saved.`
      );
      onRefreshQueue();
      await load();
    } catch (err: any) {
      setReviewError(err?.message || 'Unable to process draft.');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) {
    return (
      <div className="p-6 rounded-xl border text-sm" style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}>
        Loading review queue...
      </div>
    );
  }

  const totalItems = (data?.pendingDoctors.length || 0) + (data?.pendingDrafts.length || 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight" style={{ fontFamily: '"Plus Jakarta Sans", sans-serif' }}>
            Needs a decision
          </h1>
          <p className="text-xs mt-1" style={{ color: 'var(--cms-ink-muted)' }}>
            Oldest pending verifications and safety-critical content drafts first.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            load();
            onRefreshQueue();
          }}
          className="min-h-[40px] px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
          style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      {/* Queue List */}
      <div
        className="rounded-xl border divide-y overflow-hidden"
        style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
      >
        {totalItems === 0 && data?.overdueHospitalsCount === 0 && (data?.recentCriticalLogs.length || 0) === 0 ? (
          <div className="p-8 text-center space-y-2">
            <CheckCircle2 className="w-7 h-7 text-emerald-600 mx-auto" />
            <div className="text-sm font-semibold">All caught up</div>
            <p className="text-xs" style={{ color: 'var(--cms-ink-muted)' }}>
              No doctor verifications or safety-critical drafts are waiting right now.
            </p>
          </div>
        ) : (
          <>
            {data?.pendingDrafts.map((draft) => (
              <div
                key={draft.id}
                className={`p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  draft.safetyCritical ? 'border-l-4 border-l-red-600' : ''
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold uppercase tracking-wider text-red-600 dark:text-red-400">
                      {draft.safetyCritical ? 'Safety-critical draft' : 'Content draft'}
                    </span>
                    {draft.nepaliPending && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-amber-500/15 text-amber-700 dark:text-amber-300">
                        Nepali pending
                      </span>
                    )}
                    <span className="text-xs font-mono" style={{ color: 'var(--cms-ink-muted)' }}>
                      {formatNptTime(draft.createdAt)}
                    </span>
                  </div>
                  <div className="text-sm font-semibold">{draft.title}</div>
                  <div className="text-xs" style={{ color: 'var(--cms-ink-muted)' }}>
                    Edited by {draft.authorName} ({draft.authorEmail}) · “{draft.reason}”
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveDraft(draft);
                      setReviewReason('');
                      setReviewError('');
                    }}
                    className="min-h-[40px] px-3.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                  >
                    Review diff
                  </button>
                </div>
              </div>
            ))}

            {data?.pendingDoctors.map((doc) => (
              <div key={doc.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                      Doctor NMC verification
                    </span>
                    <StatusPill status="pending" />
                  </div>
                  <div className="text-sm font-semibold">
                    {doc.name} · <span className="font-mono">{doc.nmc_number || 'No NMC #'}</span>
                  </div>
                  <div className="text-xs" style={{ color: 'var(--cms-ink-muted)' }}>
                    {doc.specialty} · {doc.hospital}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('doctors')}
                  className="min-h-[40px] px-3.5 rounded-lg border text-xs font-semibold cursor-pointer shrink-0"
                  style={{ borderColor: 'var(--cms-line)' }}
                >
                  Open doctor review
                </button>
              </div>
            ))}

            {(data?.overdueHospitalsCount || 0) > 0 && (
              <div className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
                      180-day verification reminder
                    </span>
                  </div>
                  <div className="text-sm font-semibold">
                    {data?.overdueHospitalsCount} hospitals have emergency contacts or ICU counts unverified for 180+ days
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('hospitals')}
                  className="min-h-[40px] px-3.5 rounded-lg border text-xs font-semibold cursor-pointer shrink-0"
                  style={{ borderColor: 'var(--cms-line)' }}
                >
                  Verify hospitals
                </button>
              </div>
            )}

            {data?.recentCriticalLogs.slice(0, 3).map((log) => (
              <div key={log.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <StatusPill status="critical" />
                    <span className="text-xs font-mono" style={{ color: 'var(--cms-ink-muted)' }}>
                      {formatNptTime(log.timestamp)}
                    </span>
                  </div>
                  <div className="text-sm font-medium">{log.details}</div>
                  <div className="text-xs font-mono" style={{ color: 'var(--cms-ink-muted)' }}>
                    {log.event} · actor: {log.actor}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('audit')}
                  className="min-h-[40px] px-3.5 rounded-lg border text-xs font-semibold cursor-pointer shrink-0"
                  style={{ borderColor: 'var(--cms-line)' }}
                >
                  Inspect audit log
                </button>
              </div>
            ))}
          </>
        )}
      </div>

      {/* System Summary Strip */}
      {data && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="p-4 rounded-xl border" style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}>
            <div className="text-xs" style={{ color: 'var(--cms-ink-muted)' }}>Doctors</div>
            <div className="mt-1 text-xl font-bold font-mono tabular-nums">{data.stats.doctorsTotal}</div>
          </div>
          <div className="p-4 rounded-xl border" style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}>
            <div className="text-xs" style={{ color: 'var(--cms-ink-muted)' }}>Hospitals</div>
            <div className="mt-1 text-xl font-bold font-mono tabular-nums">{data.stats.hospitalsTotal}</div>
          </div>
          <div className="p-4 rounded-xl border" style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}>
            <div className="text-xs" style={{ color: 'var(--cms-ink-muted)' }}>Pending drafts</div>
            <div className="mt-1 text-xl font-bold font-mono tabular-nums">{data.stats.pendingDraftsCount}</div>
          </div>
          <div className="p-4 rounded-xl border" style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}>
            <div className="text-xs" style={{ color: 'var(--cms-ink-muted)' }}>Audit entries</div>
            <div className="mt-1 text-xl font-bold font-mono tabular-nums">{data.stats.auditEventsCount}</div>
          </div>
        </div>
      )}

      {/* Dual-Approver Draft Diff Modal */}
      {activeDraft && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true">
          <div
            className="w-full max-w-4xl max-h-[90vh] overflow-y-auto rounded-2xl border p-6 space-y-4 shadow-2xl"
            style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold">{activeDraft.title}</h2>
                <p className="text-xs" style={{ color: 'var(--cms-ink-muted)' }}>
                  Author: {activeDraft.authorName} ({activeDraft.authorEmail}) · Reason: “{activeDraft.reason}”
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveDraft(null)}
                className="min-h-[40px] px-3 rounded-lg border text-xs font-medium cursor-pointer"
                style={{ borderColor: 'var(--cms-line)' }}
              >
                Close
              </button>
            </div>

            {activeDraft.safetyCritical && activeDraft.authorId === staff.id && (
              <div className="p-3 rounded-xl border border-amber-500/30 bg-amber-500/10 text-xs font-medium text-amber-800 dark:text-amber-200">
                Two-person verification rule: you authored this safety-critical draft, so another clinical reviewer or owner must approve and publish it.
              </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs font-mono">
              <div>
                <div className="text-[11px] font-semibold mb-1" style={{ color: 'var(--cms-ink-muted)' }}>
                  Current live content
                </div>
                <pre className="p-3 rounded-xl border bg-red-500/5 border-red-500/20 max-h-72 overflow-y-auto whitespace-pre-wrap">
                  {JSON.stringify(activeDraft.previousPayload, null, 2)}
                </pre>
              </div>
              <div>
                <div className="text-[11px] font-semibold mb-1" style={{ color: 'var(--cms-ink-muted)' }}>
                  Proposed update
                </div>
                <pre className="p-3 rounded-xl border bg-emerald-500/5 border-emerald-500/20 max-h-72 overflow-y-auto whitespace-pre-wrap">
                  {JSON.stringify(activeDraft.payload, null, 2)}
                </pre>
              </div>
            </div>

            {canApprove && (
              <div className="pt-2 space-y-3 border-t" style={{ borderColor: 'var(--cms-line)' }}>
                <input
                  type="text"
                  value={reviewReason}
                  onChange={(e) => setReviewReason(e.target.value)}
                  placeholder="Review note (required for audit receipt)"
                  className="w-full min-h-[40px] px-3 rounded-lg border text-sm"
                  style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
                />
                {reviewError && <div className="text-xs text-red-600 font-medium">{reviewError}</div>}
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleReviewDraft('reject')}
                    className="min-h-[40px] px-4 rounded-lg border border-red-600/30 text-red-600 text-xs font-semibold cursor-pointer"
                  >
                    Reject draft
                  </button>
                  <button
                    type="button"
                    disabled={busy || (activeDraft.safetyCritical && activeDraft.authorId === staff.id)}
                    onClick={() => handleReviewDraft('approve')}
                    className="min-h-[40px] px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    {busy ? 'Publishing...' : 'Approve and publish'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 2. DOCTORS DIRECTORY & NMC SPLIT REVIEW
// ============================================================================
export const DoctorsDirectoryView: React.FC<CommonProps> = ({
  staff,
  showToast,
  onRefreshQueue,
  runWithStepUp
}) => {
  const [doctors, setDoctors] = useState<any[]>([]);
  const [selected, setSelected] = useState<any | null>(null);
  const [reason, setReason] = useState('');
  const [newPin, setNewPin] = useState('');
  const [pinReason, setPinReason] = useState('');
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const res = await cmsApi.getDoctors();
    setDoctors(res.doctors || []);
    if (!selected && res.doctors?.length > 0) {
      setSelected(res.doctors[0]);
    } else if (selected) {
      const updated = res.doctors.find((d) => d.id === selected.id);
      if (updated) setSelected(updated);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const canVerify = staff.role === 'owner' || staff.role === 'clinical_reviewer';

  const handleVerify = async (status: 'verified' | 'rejected' | 'needs_info') => {
    if (!selected) return;
    if (reason.trim().length < 6) {
      showToast('Enter a verification reason (min 6 characters).');
      return;
    }
    setBusy(true);
    try {
      const res = await cmsApi.verifyDoctor(selected.id, {
        status,
        reason: reason.trim(),
        nmcNumber: selected.nmc_number
      });
      setSelected(res.doctor);
      setReason('');
      showToast(`Published verification decision (${status}). Receipt ${res.receiptId} saved.`);
      onRefreshQueue();
      await load();
    } catch (err: any) {
      showToast(err?.message || 'Unable to verify doctor.');
    } finally {
      setBusy(false);
    }
  };

  const handleResetPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    const targetDoc = selected;
    const issuedPin = newPin.trim();
    if (issuedPin.length < 8) {
      showToast('New PIN/passcode must be at least 8 characters.');
      return;
    }
    if (pinReason.trim().length < 6) {
      showToast('Enter a reason for resetting doctor credentials.');
      return;
    }
    await runWithStepUp(`Reset credentials for ${targetDoc.name}`, async () => {
      const res = await cmsApi.resetDoctorPin(targetDoc.id, {
        newPin: issuedPin,
        reason: pinReason.trim()
      });
      setNewPin('');
      setPinReason('');
      downloadTextFile(
        `xenon-doctor-login-${targetDoc.id}.txt`,
        [
          'XENON HEALTH NEPAL - DOCTOR LOGIN SLIP',
          '======================================',
          `Doctor ID:    ${targetDoc.id}`,
          `Name:         ${targetDoc.name}`,
          `NMC Number:   ${targetDoc.nmc_number || 'Unlisted'}`,
          `Hospital:     ${targetDoc.hospital}`,
          `Login Portal: Sign In -> Enter as Doctor`,
          `New Passcode: ${issuedPin}`,
          `Audit Receipt:${res.receiptId || 'N/A'}`,
          `Issued At:    ${new Date().toISOString()}`,
          '',
          'Keep this slip private. Passcodes are stored as one-way scrypt hashes on the server.'
        ].join('\n')
      );
      showToast(`Updated credentials & downloaded login slip. Receipt ${res.receiptId} saved.`);
      await load();
    });
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight" style={{ fontFamily: '"Plus Jakarta Sans", sans-serif' }}>
          Doctor directory &amp; NMC review
        </h1>
        <p className="text-xs mt-1" style={{ color: 'var(--cms-ink-muted)' }}>
          Compare submitted credentials against Nepal Medical Council registry checks before publishing.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div
          className="lg:col-span-5 rounded-xl border divide-y max-h-[600px] overflow-y-auto"
          style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
        >
          {doctors.map((doc) => (
            <button
              key={doc.id}
              type="button"
              onClick={() => setSelected(doc)}
              className={`w-full text-left p-3.5 flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                selected?.id === doc.id ? 'bg-blue-600/10' : 'hover:bg-slate-500/5'
              }`}
            >
              <div>
                <div className="text-sm font-semibold">{doc.name}</div>
                <div className="text-xs font-mono" style={{ color: 'var(--cms-ink-muted)' }}>
                  {doc.nmc_number || 'Unlisted'} · {doc.specialty}
                </div>
              </div>
              <StatusPill
                status={
                  doc.verificationStatus === 'verified' || doc.verified
                    ? 'verified'
                    : doc.verificationStatus === 'rejected'
                    ? 'rejected'
                    : 'pending'
                }
              />
            </button>
          ))}
        </div>

        <div
          className="lg:col-span-7 rounded-xl border p-5 space-y-5"
          style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
        >
          {selected ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-lg font-bold">{selected.name}</h2>
                  <p className="text-xs" style={{ color: 'var(--cms-ink-muted)' }}>
                    {selected.degrees} · {selected.hospital}
                  </p>
                </div>
                <StatusPill
                  status={
                    selected.verificationStatus === 'verified' || selected.verified
                      ? 'verified'
                      : selected.verificationStatus === 'rejected'
                      ? 'rejected'
                      : 'pending'
                  }
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-xl border space-y-1.5" style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}>
                  <div className="font-semibold uppercase tracking-wider text-[11px]" style={{ color: 'var(--cms-ink-muted)' }}>
                    Submitted profile
                  </div>
                  <div><span style={{ color: 'var(--cms-ink-muted)' }}>NMC #:</span> <span className="font-mono font-semibold">{selected.nmc_number}</span></div>
                  <div><span style={{ color: 'var(--cms-ink-muted)' }}>Specialty:</span> {selected.specialty}</div>
                  <div><span style={{ color: 'var(--cms-ink-muted)' }}>Hospital:</span> {selected.hospital}</div>
                  <div><span style={{ color: 'var(--cms-ink-muted)' }}>Fee:</span> NPR {selected.fee_npr}</div>
                </div>
                <div className="p-3.5 rounded-xl border space-y-1.5" style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}>
                  <div className="font-semibold uppercase tracking-wider text-[11px]" style={{ color: 'var(--cms-ink-muted)' }}>
                    Council check record
                  </div>
                  <div><span style={{ color: 'var(--cms-ink-muted)' }}>Status:</span> {selected.nmcCheckResult || 'READY_TO_VERIFY'}</div>
                  <div><span style={{ color: 'var(--cms-ink-muted)' }}>Last checked:</span> {formatNptTime(selected.lastVerifiedAt)}</div>
                  <div><span style={{ color: 'var(--cms-ink-muted)' }}>Verified by:</span> {selected.verifiedBy || '—'}</div>
                </div>
              </div>

              {canVerify && (
                <div className="space-y-3 pt-3 border-t" style={{ borderColor: 'var(--cms-line)' }}>
                  <input
                    type="text"
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Verification decision note (required)"
                    className="w-full min-h-[40px] px-3 rounded-lg border text-sm"
                    style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
                  />
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleVerify('rejected')}
                      className="min-h-[40px] px-3.5 rounded-lg border border-red-600/30 text-red-600 text-xs font-semibold cursor-pointer"
                    >
                      Reject
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleVerify('needs_info')}
                      className="min-h-[40px] px-3.5 rounded-lg border text-xs font-semibold cursor-pointer"
                      style={{ borderColor: 'var(--cms-line)' }}
                    >
                      Ask for more info
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleVerify('verified')}
                      className="min-h-[40px] px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>Approve and publish</span>
                    </button>
                  </div>
                </div>
              )}

              {staff.role === 'owner' && (
                <form onSubmit={handleResetPin} className="space-y-2.5 pt-4 border-t" style={{ borderColor: 'var(--cms-line)' }}>
                  <div className="text-xs font-semibold">Reset doctor portal credential &amp; download .txt login slip (requires step-up)</div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="password"
                      value={newPin}
                      onChange={(e) => setNewPin(e.target.value)}
                      placeholder="New passcode (8+ chars)"
                      className="min-h-[40px] px-3 rounded-lg border text-sm"
                      style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
                    />
                    <input
                      type="text"
                      value={pinReason}
                      onChange={(e) => setPinReason(e.target.value)}
                      placeholder="Ticket / reason"
                      className="min-h-[40px] px-3 rounded-lg border text-sm"
                      style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
                    />
                    <button
                      type="submit"
                      className="min-h-[40px] px-3 rounded-lg border text-xs font-semibold cursor-pointer inline-flex items-center justify-center gap-1.5"
                      style={{ borderColor: 'var(--cms-line)' }}
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Reset &amp; download</span>
                    </button>
                  </div>
                </form>
              )}
            </>
          ) : (
            <div className="text-sm" style={{ color: 'var(--cms-ink-muted)' }}>
              Select a doctor to review NMC standing.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 3. HOSPITALS & 77 DISTRICTS DIRECTORY
// ============================================================================
export const HospitalsDirectoryView: React.FC<CommonProps> = ({
  staff,
  showToast,
  runWithStepUp
}) => {
  const [hospitals, setHospitals] = useState<Array<Hospital & Record<string, any>>>([]);
  const [districtFilter, setDistrictFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [showForm, setShowForm] = useState(false);

  const [form, setForm] = useState({
    id: '',
    name: '',
    name_np: '',
    district: 'Kathmandu',
    address: '',
    phone: '',
    emergency: '102',
    beds: '50',
    icu: true,
    reason: ''
  });

  const load = async () => {
    const res = await cmsApi.getHospitals();
    setHospitals(res.hospitals || []);
  };

  useEffect(() => {
    load();
  }, []);

  const canEdit = staff.role === 'owner' || staff.role === 'clinical_reviewer' || staff.role === 'content_editor';

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return hospitals.filter((h) => {
      if (districtFilter !== 'All' && String(h.district || '').toLowerCase() !== districtFilter.toLowerCase()) {
        return false;
      }
      if (q && !`${h.name} ${h.district} ${h.address}`.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [hospitals, districtFilter, search]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await cmsApi.saveHospital({
        id: form.id || undefined,
        name: form.name,
        name_np: form.name_np || form.name,
        district: form.district,
        address: form.address,
        phone: form.phone,
        emergency: form.emergency,
        beds: Number(form.beds) || 50,
        icu: form.icu,
        reason: form.reason || 'Updated hospital ICU & emergency contact'
      });
      setShowForm(false);
      setForm({
        id: '',
        name: '',
        name_np: '',
        district: 'Kathmandu',
        address: '',
        phone: '',
        emergency: '102',
        beds: '50',
        icu: true,
        reason: ''
      });
      showToast(`Published hospital update. Receipt ${res.receiptId} saved.`);
      await load();
    } catch (err: any) {
      showToast(err?.message || 'Unable to save hospital.');
    }
  };

  const handleDelete = async (h: Hospital) => {
    const typed = window.prompt(`Type "${h.name}" to confirm removing this hospital:`);
    if (typed !== h.name) return;
    await runWithStepUp(`Remove hospital ${h.name}`, async () => {
      const res = await cmsApi.deleteHospital(h.id, `Removed ${h.name} after confirmation`);
      showToast(`Hospital removed. Receipt ${res.receiptId} saved.`);
      await load();
    });
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold tracking-tight" style={{ fontFamily: '"Plus Jakarta Sans", sans-serif' }}>
            Hospitals across Nepal’s 77 districts
          </h1>
          <p className="text-xs mt-1" style={{ color: 'var(--cms-ink-muted)' }}>
            Keep ICU status and 24/7 emergency numbers current. Stale entries older than 24 hours are marked.
          </p>
        </div>

        {canEdit && (
          <button
            type="button"
            onClick={() => setShowForm((prev) => !prev)}
            className="min-h-[40px] px-3.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{showForm ? 'Close form' : 'Add hospital'}</span>
          </button>
        )}
      </div>

      {showForm && canEdit && (
        <form
          onSubmit={handleSave}
          className="rounded-xl border p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
          style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
        >
          <input
            type="text"
            required
            placeholder="Hospital name (EN)"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            className="min-h-[40px] px-3 rounded-lg border text-sm"
            style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
          />
          <input
            type="text"
            placeholder="अस्पतालको नाम (NP)"
            value={form.name_np}
            onChange={(e) => setForm({ ...form, name_np: e.target.value })}
            className="min-h-[40px] px-3 rounded-lg border text-base"
            style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
          />
          <select
            value={form.district}
            onChange={(e) => setForm({ ...form, district: e.target.value })}
            className="min-h-[40px] px-3 rounded-lg border text-sm"
            style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
          >
            {NEPAL_DISTRICT_NAMES.map((d) => (
              <option key={d} value={d}>{d}</option>
            ))}
          </select>
          <input
            type="text"
            required
            placeholder="Address"
            value={form.address}
            onChange={(e) => setForm({ ...form, address: e.target.value })}
            className="min-h-[40px] px-3 rounded-lg border text-sm"
            style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
          />
          <input
            type="text"
            placeholder="Emergency phone"
            value={form.emergency}
            onChange={(e) => setForm({ ...form, emergency: e.target.value })}
            className="min-h-[40px] px-3 rounded-lg border text-sm font-mono"
            style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
          />
          <div className="flex items-center gap-3">
            <input
              type="number"
              min={1}
              value={form.beds}
              onChange={(e) => setForm({ ...form, beds: e.target.value })}
              className="w-24 min-h-[40px] px-3 rounded-lg border text-sm font-mono"
              style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
            />
            <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
              <input
                type="checkbox"
                checked={form.icu}
                onChange={(e) => setForm({ ...form, icu: e.target.checked })}
                className="w-4 h-4 accent-blue-600"
              />
              <span>24/7 ICU</span>
            </label>
          </div>
          <input
            type="text"
            placeholder="Reason for update"
            value={form.reason}
            onChange={(e) => setForm({ ...form, reason: e.target.value })}
            className="sm:col-span-2 min-h-[40px] px-3 rounded-lg border text-sm"
            style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
          />
          <button
            type="submit"
            className="min-h-[40px] px-4 rounded-lg bg-blue-600 text-white text-xs font-semibold cursor-pointer"
          >
            Save hospital
          </button>
        </form>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search hospitals..."
          className="min-h-[40px] px-3 rounded-lg border text-sm w-64"
          style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
        />
        <select
          value={districtFilter}
          onChange={(e) => setDistrictFilter(e.target.value)}
          className="min-h-[40px] px-3 rounded-lg border text-sm"
          style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
        >
          <option value="All">All 77 districts ({hospitals.length})</option>
          {NEPAL_DISTRICT_NAMES.map((d) => (
            <option key={d} value={d}>{d}</option>
          ))}
        </select>
      </div>

      <div
        className="rounded-xl border overflow-x-auto"
        style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
      >
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b" style={{ borderColor: 'var(--cms-line)', color: 'var(--cms-ink-muted)' }}>
              <th scope="col" className="py-3 px-4 font-semibold">Facility</th>
              <th scope="col" className="py-3 px-3 font-semibold">District</th>
              <th scope="col" className="py-3 px-3 font-semibold">Emergency</th>
              <th scope="col" className="py-3 px-3 font-semibold">Beds / ICU</th>
              <th scope="col" className="py-3 px-3 font-semibold">Verified</th>
              <th scope="col" className="py-3 px-4 text-right font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y" style={{ borderColor: 'var(--cms-line)' }}>
            {filtered.slice(0, 80).map((h) => {
              const refTime = h.lastVerifiedAt || h.updated_at || h.created_at;
              const isStale = !refTime || Date.now() - new Date(refTime).getTime() > 24 * 60 * 60 * 1000;
              return (
                <tr key={h.id}>
                  <td className="py-3 px-4">
                    <div className="font-semibold flex items-center gap-1.5">
                      <Building2 className="w-3.5 h-3.5 text-blue-600 shrink-0" />
                      <span>{h.name}</span>
                    </div>
                    <div className="text-[11px]" style={{ color: 'var(--cms-ink-muted)' }}>{h.address}</div>
                  </td>
                  <td className="py-3 px-3">{h.district}</td>
                  <td className="py-3 px-3 font-mono font-semibold">{h.emergency || h.phone || '102'}</td>
                  <td className="py-3 px-3 font-mono tabular-nums">
                    {h.beds} beds · {h.icu ? 'ICU' : 'General'}
                  </td>
                  <td className="py-3 px-3">
                    {isStale ? (
                      <span className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                        Needs check ({formatNptTime(refTime)})
                      </span>
                    ) : (
                      <span className="text-[11px] text-emerald-700 dark:text-emerald-300">
                        {formatNptTime(refTime)}
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      {canEdit && (
                        <button
                          type="button"
                          onClick={() => {
                            setForm({
                              id: h.id,
                              name: h.name,
                              name_np: h.name_np || h.name,
                              district: h.district || 'Kathmandu',
                              address: h.address || '',
                              phone: h.phone || '',
                              emergency: h.emergency || '102',
                              beds: String(h.beds || 50),
                              icu: Boolean(h.icu),
                              reason: ''
                            });
                            setShowForm(true);
                          }}
                          className="min-h-[34px] px-2.5 rounded-lg border text-xs font-medium cursor-pointer"
                          style={{ borderColor: 'var(--cms-line)' }}
                        >
                          Edit
                        </button>
                      )}
                      {staff.role === 'owner' && (
                        <button
                          type="button"
                          onClick={() => handleDelete(h)}
                          aria-label={`Delete ${h.name}`}
                          className="min-h-[34px] min-w-[34px] rounded-lg text-red-600 hover:bg-red-500/10 inline-flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

// ============================================================================
// 4. PEOPLE: STAFF, MASKED PATIENTS (BREAK-GLASS) & MASKED APPOINTMENTS
// ============================================================================
export const PeopleManagementView: React.FC<CommonProps & { section: 'staff' | 'patients' | 'appointments' }> = ({
  section,
  staff,
  showToast,
  runWithStepUp
}) => {
  const [staffList, setStaffList] = useState<CmsStaffPublic[]>([]);
  const [patients, setPatients] = useState<any[]>([]);
  const [breakGlassList, setBreakGlassList] = useState<CmsBreakGlassItem[]>([]);
  const [appointments, setAppointments] = useState<any[]>([]);

  const [inviteForm, setInviteForm] = useState({
    email: '',
    fullName: '',
    role: 'clinical_reviewer' as CmsRole,
    temporaryPassword: '',
    reason: ''
  });

  const [bgPatientId, setBgPatientId] = useState<string | null>(null);
  const [bgReason, setBgReason] = useState('');
  const [showOtherStaff, setShowOtherStaff] = useState(false);

  const [pwdPatient, setPwdPatient] = useState<{ id: string; username: string; full_name: string } | null>(null);
  const [patientNewPwd, setPatientNewPwd] = useState('');
  const [patientPwdReason, setPatientPwdReason] = useState('');

  const [revealedAdminRoute, setRevealedAdminRoute] = useState<string | null>(null);
  const [adminRouteLockedByEnv, setAdminRouteLockedByEnv] = useState(false);
  const [customRouteSlug, setCustomRouteSlug] = useState('');

  const load = async () => {
    if (section === 'staff') {
      const res = await cmsApi.getStaff();
      setStaffList(res.staff || []);
    } else if (section === 'patients') {
      const res = await cmsApi.getMaskedPatients();
      setPatients(res.patients || []);
      setBreakGlassList(res.breakGlassRequests || []);
    } else {
      const res = await cmsApi.getMaskedAppointments();
      setAppointments(res.appointments || []);
    }
  };

  useEffect(() => {
    load();
  }, [section]);

  if (section === 'staff') {
    const handleInvite = async (e: React.FormEvent) => {
      e.preventDefault();
      await runWithStepUp(`Invite staff member ${inviteForm.email}`, async () => {
        const res = await cmsApi.inviteStaff(inviteForm);
        setInviteForm({
          email: '',
          fullName: '',
          role: 'clinical_reviewer',
          temporaryPassword: '',
          reason: ''
        });
        showToast(`Staff invited. Receipt ${res.receiptId} saved.`);
        await load();
      });
    };

    const handleRoleChange = async (member: CmsStaffPublic, nextRole: CmsRole) => {
      await runWithStepUp(`Change role of ${member.email} to ${nextRole}`, async () => {
        const res = await cmsApi.updateStaffRole(member.id, {
          role: nextRole,
          reason: `Role updated to ${nextRole} via CMS`
        });
        showToast(`Role updated. Receipt ${res.receiptId} saved.`);
        await load();
      });
    };

    const handleRevoke = async (member: CmsStaffPublic) => {
      await runWithStepUp(`Revoke access for ${member.email}`, async () => {
        const res = await cmsApi.revokeStaff(member.id, 'Access revoked by workspace owner');
        showToast(`Staff access revoked. Receipt ${res.receiptId} saved.`);
        await load();
      });
    };

    const handleDownloadDirectory = async (format: 'txt' | 'json') => {
      await runWithStepUp(`Download full login directory (${format.toUpperCase()})`, async () => {
        const res = await cmsApi.getCredentialsDirectory();
        const dateTag = new Date().toISOString().slice(0, 10);
        if (format === 'txt') {
          downloadTextFile(
            `xenon-login-directory-${dateTag}.txt`,
            formatCredentialsDirectoryTxt(res)
          );
        } else {
          downloadTextFile(
            `xenon-login-directory-${dateTag}.json`,
            JSON.stringify(res, null, 2),
            'application/json;charset=utf-8'
          );
        }
        showToast(`Downloaded login directory (.${format}). Receipt ${res.receiptId} saved.`);
      });
    };

    const handleRevealAdminRoute = async () => {
      await runWithStepUp('Reveal private dynamic admin URL', async () => {
        const res = await cmsApi.getAdminRoute();
        setRevealedAdminRoute(res.adminRoute);
        setAdminRouteLockedByEnv(res.envLocked);
        if (typeof window !== 'undefined' && window.location.pathname !== res.adminRoute) {
          window.history.replaceState({}, '', res.adminRoute);
        }
      });
    };

    const handleRotateAdminRoute = async (mode: 'rotate' | 'custom') => {
      const label = mode === 'rotate' ? 'Generate new random admin URL' : 'Set custom secret admin URL';
      await runWithStepUp(label, async () => {
        const res = await cmsApi.rotateAdminRoute({
          mode,
          customSlug: mode === 'custom' ? customRouteSlug.trim() : undefined
        });
        setRevealedAdminRoute(res.adminRoute);
        setCustomRouteSlug('');
        if (typeof window !== 'undefined') {
          window.history.replaceState({}, '', res.adminRoute);
        }
        showToast(`Dynamic admin URL updated. Bookmark ${res.adminRoute} (Receipt ${res.receiptId}).`);
      });
    };

    const activeOrigin = typeof window !== 'undefined' ? window.location.origin : '';
    const currentPathDisplay =
      revealedAdminRoute || (typeof window !== 'undefined' ? window.location.pathname : '');

    return (
      <div className="space-y-5">
        <div>
          <h1 className="text-xl font-bold tracking-tight" style={{ fontFamily: '"Plus Jakarta Sans", sans-serif' }}>
            Administrator &amp; login export
          </h1>
          <p className="text-xs mt-1" style={{ color: 'var(--cms-ink-muted)' }}>
            Single-administrator console. Manage your dynamic entry URL and export login directories.
          </p>
        </div>

        {/* Single Admin Profile */}
        <div
          className="rounded-xl border p-5 flex flex-wrap items-center justify-between gap-4"
          style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
        >
          <div className="space-y-1">
            <div className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--cms-ink-muted)' }}>
              Active administrator
            </div>
            <div className="text-base font-bold">{staff.fullName}</div>
            <div className="text-xs font-mono" style={{ color: 'var(--cms-ink-muted)' }}>
              User ID: {staff.email} · Last sign-in: {formatNptTime(staff.lastLoginAt)}
            </div>
          </div>
          <span
            className="inline-flex items-center px-3 py-1 rounded-lg border text-xs font-semibold"
            style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
          >
            Single Administrator
          </span>
        </div>

        {/* Dynamic Secret Admin URL Controls */}
        {staff.role === 'owner' && (
          <div
            className="rounded-xl border p-5 space-y-4"
            style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-blue-600" />
                  <h2 className="text-sm font-semibold">Dynamic Admin Entry URL</h2>
                </div>
                <p className="text-xs leading-relaxed" style={{ color: 'var(--cms-ink-muted)' }}>
                  Public static paths like <span className="font-mono">/cms/admin</span> and <span className="font-mono">/admin</span> return 404 to block scanners. Bookmark your private dynamic URL or rotate it anytime.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleRotateAdminRoute('rotate')}
                disabled={adminRouteLockedByEnv}
                className="min-h-[38px] px-3.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Rotate Random URL</span>
              </button>
            </div>

            <div
              className="p-3.5 rounded-lg border flex flex-wrap items-center justify-between gap-3"
              style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
            >
              <div className="font-mono text-xs break-all">
                {revealedAdminRoute ? `${activeOrigin}${currentPathDisplay}` : `${activeOrigin}/••••••••••••`}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleRevealAdminRoute}
                  className="min-h-[34px] px-3 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  style={{ borderColor: 'var(--cms-line)' }}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{revealedAdminRoute ? 'Refresh' : 'Reveal'}</span>
                </button>
                {revealedAdminRoute && (
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(`${activeOrigin}${revealedAdminRoute}`);
                      showToast('Copied private admin URL to clipboard.');
                    }}
                    className="min-h-[34px] px-3 rounded-lg border text-xs font-semibold cursor-pointer"
                    style={{ borderColor: 'var(--cms-line)' }}
                  >
                    Copy URL
                  </button>
                )}
              </div>
            </div>

            {!adminRouteLockedByEnv && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={customRouteSlug}
                  onChange={(e) => setCustomRouteSlug(e.target.value)}
                  placeholder="Or set custom secret slug (e.g. aarav-vault-92)"
                  className="flex-1 min-w-[220px] min-h-[40px] px-3 rounded-lg border text-xs font-mono"
                  style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
                />
                <button
                  type="button"
                  onClick={() => handleRotateAdminRoute('custom')}
                  disabled={customRouteSlug.trim().length < 6}
                  className="min-h-[40px] px-3.5 rounded-lg border text-xs font-semibold disabled:opacity-50 cursor-pointer"
                  style={{ borderColor: 'var(--cms-line)' }}
                >
                  Set Custom Path
                </button>
              </div>
            )}
          </div>
        )}

        {/* Login Details & Credentials Download */}
        {staff.role === 'owner' && (
          <div
            className="rounded-xl border p-5 space-y-4"
            style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-blue-600" />
                <h2 className="text-sm font-semibold">Download all login details (Admin, Doctors &amp; Patients)</h2>
              </div>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--cms-ink-muted)' }}>
                Passwords are stored with one-way scrypt hashes and never saved in plaintext or GitHub. This export includes the active Admin URL, Admin User ID, every Doctor ID and NMC number, and every Patient username/email/phone. To issue a new password or passcode and download it in plaintext, reset credentials under Doctors or Patients.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => handleDownloadDirectory('txt')}
                className="min-h-[40px] px-4 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download Login Details (.txt)</span>
              </button>
              <button
                type="button"
                onClick={() => handleDownloadDirectory('json')}
                className="min-h-[40px] px-4 rounded-lg border text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
              >
                <Download className="w-3.5 h-3.5" />
                <span>Download JSON (.json)</span>
              </button>
            </div>
          </div>
        )}

        {/* Optional additional operators (collapsed when single admin) */}
        {(showOtherStaff || staffList.length > 1) ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Additional operator accounts</h2>
              {staffList.length <= 1 && (
                <button
                  type="button"
                  onClick={() => setShowOtherStaff(false)}
                  className="text-xs font-medium cursor-pointer"
                  style={{ color: 'var(--cms-ink-muted)' }}
                >
                  Hide
                </button>
              )}
            </div>

            {staff.role === 'owner' && (
              <form
                onSubmit={handleInvite}
                className="rounded-xl border p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3"
                style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
              >
                <input
                  type="text"
                  required
                  placeholder="Full name"
                  value={inviteForm.fullName}
                  onChange={(e) => setInviteForm({ ...inviteForm, fullName: e.target.value })}
                  className="min-h-[40px] px-3 rounded-lg border text-sm"
                  style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
                />
                <input
                  type="text"
                  required
                  placeholder="User ID or email"
                  value={inviteForm.email}
                  onChange={(e) => setInviteForm({ ...inviteForm, email: e.target.value })}
                  className="min-h-[40px] px-3 rounded-lg border text-sm"
                  style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
                />
                <select
                  value={inviteForm.role}
                  onChange={(e) => setInviteForm({ ...inviteForm, role: e.target.value as CmsRole })}
                  className="min-h-[40px] px-3 rounded-lg border text-sm"
                  style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
                >
                  <option value="clinical_reviewer">Clinical reviewer</option>
                  <option value="content_editor">Content editor</option>
                  <option value="support">Support</option>
                  <option value="auditor">Auditor</option>
                  <option value="owner">Owner</option>
                </select>
                <input
                  type="password"
                  required
                  minLength={10}
                  placeholder="Temp password (10+ chars)"
                  value={inviteForm.temporaryPassword}
                  onChange={(e) => setInviteForm({ ...inviteForm, temporaryPassword: e.target.value })}
                  className="min-h-[40px] px-3 rounded-lg border text-sm"
                  style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    placeholder="Reason"
                    value={inviteForm.reason}
                    onChange={(e) => setInviteForm({ ...inviteForm, reason: e.target.value })}
                    className="flex-1 min-w-0 min-h-[40px] px-3 rounded-lg border text-sm"
                    style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
                  />
                  <button
                    type="submit"
                    className="min-h-[40px] px-3.5 rounded-lg bg-blue-600 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </button>
                </div>
              </form>
            )}

            <div className="rounded-xl border overflow-x-auto" style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}>
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b" style={{ borderColor: 'var(--cms-line)', color: 'var(--cms-ink-muted)' }}>
                    <th scope="col" className="py-3 px-4 font-semibold">Person</th>
                    <th scope="col" className="py-3 px-3 font-semibold">Role</th>
                    <th scope="col" className="py-3 px-3 font-semibold">Last sign-in</th>
                    <th scope="col" className="py-3 px-4 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--cms-line)' }}>
                  {staffList.map((m) => (
                    <tr key={m.id} className={m.status !== 'active' ? 'opacity-50' : ''}>
                      <td className="py-3 px-4">
                        <div className="font-semibold">{m.fullName}</div>
                        <div className="font-mono text-[11px]" style={{ color: 'var(--cms-ink-muted)' }}>{m.email}</div>
                      </td>
                      <td className="py-3 px-3">
                        {staff.role === 'owner' && m.status === 'active' ? (
                          <select
                            value={m.role}
                            onChange={(e) => handleRoleChange(m, e.target.value as CmsRole)}
                            className="min-h-[34px] px-2 rounded-lg border text-xs"
                            style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
                          >
                            <option value="owner">Owner</option>
                            <option value="clinical_reviewer">Clinical reviewer</option>
                            <option value="content_editor">Content editor</option>
                            <option value="support">Support</option>
                            <option value="auditor">Auditor</option>
                          </select>
                        ) : (
                          <RoleBadge role={m.role} />
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono">{formatNptTime(m.lastLoginAt)}</td>
                      <td className="py-3 px-4 text-right">
                        {staff.role === 'owner' && m.id !== staff.id && m.status === 'active' && (
                          <button
                            type="button"
                            onClick={() => handleRevoke(m)}
                            className="min-h-[34px] px-2.5 rounded-lg border border-red-600/30 text-red-600 text-xs font-medium cursor-pointer"
                          >
                            Revoke
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          staff.role === 'owner' && (
            <div>
              <button
                type="button"
                onClick={() => setShowOtherStaff(true)}
                className="text-xs font-medium underline underline-offset-4 cursor-pointer"
                style={{ color: 'var(--cms-ink-muted)' }}
              >
                Need another operator account later? Open optional operator management
              </button>
            </div>
          )
        )}
      </div>
    );
  }

  if (section === 'patients') {
    const handleBreakGlass = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!bgPatientId) return;
      if (bgReason.trim().length < 20) {
        showToast('Enter at least 20 characters explaining the clinical/legal emergency.');
        return;
      }
      await runWithStepUp('Request 30-minute break-glass reveal', async () => {
        const res = await cmsApi.requestBreakGlass(bgPatientId, bgReason.trim());
        setBgPatientId(null);
        setBgReason('');
        showToast(`Break-glass event logged (Receipt ${res.receiptId}). Owners alerted.`);
        await load();
      });
    };

    const handleApproveBg = async (id: string) => {
      await runWithStepUp('Approve break-glass access', async () => {
        const res = await cmsApi.approveBreakGlass(id);
        showToast(`Break-glass approved for 30 minutes. Receipt ${res.receiptId} saved.`);
        await load();
      });
    };

    const handlePatientPasswordReset = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!pwdPatient) return;
      const issuedPwd = patientNewPwd.trim();
      const target = pwdPatient;
      if (issuedPwd.length < 8) {
        showToast('New patient password must be at least 8 characters.');
        return;
      }
      if (patientPwdReason.trim().length < 6) {
        showToast('Enter a reason for resetting this password (min 6 chars).');
        return;
      }
      await runWithStepUp(`Reset password for ${target.username || target.id}`, async () => {
        const res = await cmsApi.resetPatientPassword(target.id, {
          newPassword: issuedPwd,
          reason: patientPwdReason.trim()
        });
        setPwdPatient(null);
        setPatientNewPwd('');
        setPatientPwdReason('');
        downloadTextFile(
          `xenon-patient-login-${res.patient.username || res.patient.id}.txt`,
          [
            'XENON HEALTH NEPAL - PATIENT LOGIN SLIP',
            '=======================================',
            `Patient ID:   ${res.patient.id}`,
            `Full Name:    ${res.patient.fullName}`,
            `Username:     ${res.patient.username}`,
            `Email:        ${res.patient.email || '—'}`,
            `Login Portal: Sign In (Patient)`,
            `New Password: ${issuedPwd}`,
            `Audit Receipt:${res.receiptId || 'N/A'}`,
            `Issued At:    ${new Date().toISOString()}`,
            '',
            'Keep this slip private. Passwords are stored as one-way scrypt hashes on the server.'
          ].join('\n')
        );
        showToast(`Password reset & .txt login slip downloaded. Receipt ${res.receiptId}.`);
        await load();
      });
    };

    const handleDownloadPatientsDirectory = async () => {
      await runWithStepUp('Download login details directory', async () => {
        const res = await cmsApi.getCredentialsDirectory();
        const dateTag = new Date().toISOString().slice(0, 10);
        downloadTextFile(`xenon-login-directory-${dateTag}.txt`, formatCredentialsDirectoryTxt(res));
        showToast(`Downloaded login directory (.txt). Receipt ${res.receiptId}.`);
      });
    };

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-tight" style={{ fontFamily: '"Plus Jakarta Sans", sans-serif' }}>
              Patients (masked by default)
            </h1>
            <p className="text-xs mt-1" style={{ color: 'var(--cms-ink-muted)' }}>
              Personal details are masked. Owners can download the login directory or reset a patient password with an instant .txt slip.
            </p>
          </div>
          {staff.role === 'owner' && (
            <button
              type="button"
              onClick={handleDownloadPatientsDirectory}
              className="min-h-[40px] px-3.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download All Logins (.txt)</span>
            </button>
          )}
        </div>

        {breakGlassList.some((b) => b.status === 'pending') && staff.role === 'owner' && (
          <div className="rounded-xl border border-red-600/30 bg-red-500/5 p-4 space-y-2">
            <div className="text-xs font-bold text-red-600">Pending break-glass requests</div>
            {breakGlassList
              .filter((b) => b.status === 'pending')
              .map((b) => (
                <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span>
                    {b.requestedByEmail} requested patient <span className="font-mono">{b.targetPatientId}</span>: “{b.reason}”
                  </span>
                  <button
                    type="button"
                    onClick={() => handleApproveBg(b.id)}
                    className="min-h-[34px] px-3 rounded-lg bg-red-600 text-white font-semibold cursor-pointer"
                  >
                    Approve 30m reveal
                  </button>
                </div>
              ))}
          </div>
        )}

        <div className="rounded-xl border overflow-x-auto" style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b" style={{ borderColor: 'var(--cms-line)', color: 'var(--cms-ink-muted)' }}>
                <th scope="col" className="py-3 px-4 font-semibold">Patient</th>
                <th scope="col" className="py-3 px-3 font-semibold">Email</th>
                <th scope="col" className="py-3 px-3 font-semibold">Phone</th>
                <th scope="col" className="py-3 px-3 font-semibold">District</th>
                <th scope="col" className="py-3 px-4 text-right font-semibold">Access</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--cms-line)' }}>
              {patients.map((p) => (
                <tr key={p.id}>
                  <td className="py-3 px-4">
                    <div className="font-semibold">{p.full_name}</div>
                    <div className="font-mono text-[11px]" style={{ color: 'var(--cms-ink-muted)' }}>{p.id}</div>
                  </td>
                  <td className="py-3 px-3 font-mono">{p.email}</td>
                  <td className="py-3 px-3 font-mono">{p.phone}</td>
                  <td className="py-3 px-3">{p.district}</td>
                  <td className="py-3 px-4 text-right">
                    <div className="inline-flex items-center justify-end gap-2">
                      {staff.role === 'owner' && (
                        <button
                          type="button"
                          onClick={() => {
                            setPwdPatient({ id: p.id, username: p.username, full_name: p.full_name });
                            setPatientNewPwd('');
                            setPatientPwdReason('');
                          }}
                          className="min-h-[34px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                          style={{ borderColor: 'var(--cms-line)' }}
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                          <span>Reset password</span>
                        </button>
                      )}
                      {p.unmaskedViaBreakGlass ? (
                        <span className="text-[11px] font-semibold text-red-600">
                          Unmasked until {new Date(p.breakGlassExpiresAt).toLocaleTimeString()}
                        </span>
                      ) : (
                        (staff.role === 'owner' || staff.role === 'support') && (
                          <button
                            type="button"
                            onClick={() => {
                              setBgPatientId(p.id);
                              setBgReason('');
                            }}
                            className="min-h-[34px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                            style={{ borderColor: 'var(--cms-line)' }}
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>Break-glass</span>
                          </button>
                        )
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {pwdPatient && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true">
            <form
              onSubmit={handlePatientPasswordReset}
              className="w-full max-w-md rounded-2xl border p-6 space-y-4 shadow-2xl"
              style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
            >
              <h2 className="text-base font-bold">Reset patient password &amp; download .txt slip</h2>
              <p className="text-xs" style={{ color: 'var(--cms-ink-muted)' }}>
                Set a new password for <span className="font-mono font-semibold">{pwdPatient.username || pwdPatient.id}</span>. A private <span className="font-mono">.txt</span> credential slip will download immediately.
              </p>
              <input
                type="password"
                required
                minLength={8}
                value={patientNewPwd}
                onChange={(e) => setPatientNewPwd(e.target.value)}
                placeholder="New password (8+ characters)"
                className="w-full min-h-[40px] px-3 rounded-lg border text-sm"
                style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
              />
              <input
                type="text"
                required
                minLength={6}
                value={patientPwdReason}
                onChange={(e) => setPatientPwdReason(e.target.value)}
                placeholder="Reason / support request note"
                className="w-full min-h-[40px] px-3 rounded-lg border text-sm"
                style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPwdPatient(null)}
                  className="min-h-[40px] px-4 rounded-lg border text-xs font-medium cursor-pointer"
                  style={{ borderColor: 'var(--cms-line)' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[40px] px-4 rounded-lg bg-blue-600 text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Save &amp; download .txt</span>
                </button>
              </div>
            </form>
          </div>
        )}

        {bgPatientId && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4" role="dialog" aria-modal="true">
            <form
              onSubmit={handleBreakGlass}
              className="w-full max-w-md rounded-2xl border p-6 space-y-4 shadow-2xl"
              style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
            >
              <h2 className="text-base font-bold text-red-600">Emergency break-glass reveal</h2>
              <p className="text-xs" style={{ color: 'var(--cms-ink-muted)' }}>
                This reveals unmasked fields for <span className="font-mono">{bgPatientId}</span> for 30 minutes, logs a critical audit event, and emails all workspace owners.
              </p>
              <textarea
                rows={3}
                required
                minLength={20}
                value={bgReason}
                onChange={(e) => setBgReason(e.target.value)}
                placeholder="Document legal request or patient safety reason (min 20 characters)"
                className="w-full p-3 rounded-lg border text-sm"
                style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setBgPatientId(null)}
                  className="min-h-[40px] px-4 rounded-lg border text-xs font-medium cursor-pointer"
                  style={{ borderColor: 'var(--cms-line)' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[40px] px-4 rounded-lg bg-red-600 text-white text-xs font-semibold cursor-pointer"
                >
                  Submit break-glass
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold tracking-tight" style={{ fontFamily: '"Plus Jakarta Sans", sans-serif' }}>
          Appointments (masked)
        </h1>
        <p className="text-xs mt-1" style={{ color: 'var(--cms-ink-muted)' }}>
          Clinical symptoms and patient phone numbers remain redacted in staff views.
        </p>
      </div>
      <div className="rounded-xl border overflow-x-auto" style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}>
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="border-b" style={{ borderColor: 'var(--cms-line)', color: 'var(--cms-ink-muted)' }}>
              <th scope="col" className="py-3 px-4 font-semibold">Date / Time</th>
              <th scope="col" className="py-3 px-3 font-semibold">Doctor</th>
              <th scope="col" className="py-3 px-3 font-semibold">Patient ref</th>
              <th scope="col" className="py-3 px-3 font-semibold">Type</th>
              <th scope="col" className="py-3 px-4 font-semibold">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y" style={{ borderColor: 'var(--cms-line)' }}>
            {appointments.map((a) => (
              <tr key={a.id}>
                <td className="py-3 px-4 font-mono tabular-nums">{a.date} {a.time}</td>
                <td className="py-3 px-3">{a.doctor_name}</td>
                <td className="py-3 px-3 font-mono">{a.patient_ref} ({a.patient_phone})</td>
                <td className="py-3 px-3">{a.type}</td>
                <td className="py-3 px-4 capitalize">{a.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

// ============================================================================
// 5. SAFETY: TAMPER-EVIDENT AUDIT LOG & OWN SECURITY CONTROLS
// ============================================================================
export const SafetyOperationsView: React.FC<CommonProps & { section: 'audit' | 'security' }> = ({
  section,
  staff,
  showToast,
  runWithStepUp
}) => {
  const [cmsLogs, setCmsLogs] = useState<CmsAuditEntry[]>([]);
  const [securityLogs, setSecurityLogs] = useState<any[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [filter, setFilter] = useState('');

  const [sessions, setSessions] = useState<CmsActiveSessionInfo[]>([]);
  const [pwdForm, setPwdForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });

  const load = async () => {
    if (section === 'audit') {
      const res = await cmsApi.getAuditLogs();
      setCmsLogs(res.cmsAuditLogs || []);
      setSecurityLogs(res.securityAuditLogs || []);
    } else if (staff.role === 'owner' || staff.role === 'auditor') {
      const res = await cmsApi.getSessions();
      setSessions(res.sessions || []);
    }
  };

  useEffect(() => {
    load();
  }, [section]);

  if (section === 'audit') {
    const filteredCms = cmsLogs.filter((l) => {
      if (!filter.trim()) return true;
      const q = filter.toLowerCase();
      return `${l.actorEmail} ${l.action} ${l.target} ${l.receiptId || ''} ${l.summary}`.toLowerCase().includes(q);
    });

    const handleExport = async () => {
      await runWithStepUp('Export append-only audit log', async () => {
        const res = await cmsApi.exportAuditLogs();
        const blob = new Blob([JSON.stringify(res, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `xenon-audit-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
        showToast('Audit log exported.');
      });
    };

    return (
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-bold tracking-tight" style={{ fontFamily: '"Plus Jakarta Sans", sans-serif' }}>
              Audit log &amp; receipts
            </h1>
            <p className="text-xs mt-1" style={{ color: 'var(--cms-ink-muted)' }}>
              Append-only hash-chained ledger of publishes, verifications, staff changes, and security events.
            </p>
          </div>
          {(staff.role === 'owner' || staff.role === 'auditor') && (
            <button
              type="button"
              onClick={handleExport}
              className="min-h-[40px] px-3.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export JSON (step-up)</span>
            </button>
          )}
        </div>

        <input
          type="text"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter by actor, action, receipt ID..."
          className="w-full sm:w-80 min-h-[40px] px-3 rounded-lg border text-sm"
          style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
        />

        <div className="rounded-xl border overflow-hidden" style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}>
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b" style={{ borderColor: 'var(--cms-line)', color: 'var(--cms-ink-muted)' }}>
                <th scope="col" className="py-3 px-4 font-semibold">Time (NPT)</th>
                <th scope="col" className="py-3 px-3 font-semibold">Actor</th>
                <th scope="col" className="py-3 px-3 font-semibold">Action</th>
                <th scope="col" className="py-3 px-3 font-semibold">Target</th>
                <th scope="col" className="py-3 px-4 text-right font-semibold">Receipt</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--cms-line)' }}>
              {filteredCms.map((row) => {
                const isOpen = expandedId === row.id;
                return (
                  <React.Fragment key={row.id}>
                    <tr
                      onClick={() => setExpandedId(isOpen ? null : row.id)}
                      className="cursor-pointer hover:bg-slate-500/5"
                    >
                      <td className="py-3 px-4 font-mono tabular-nums whitespace-nowrap">{formatNptTime(row.ts)}</td>
                      <td className="py-3 px-3">
                        <span className="font-medium">{row.actorEmail}</span>{' '}
                        <span style={{ color: 'var(--cms-ink-muted)' }}>({row.actorRole})</span>
                      </td>
                      <td className="py-3 px-3 font-mono">{row.action}</td>
                      <td className="py-3 px-3">{row.target}</td>
                      <td className="py-3 px-4 text-right font-mono">
                        <span className="inline-flex items-center gap-1">
                          <span>{row.receiptId || row.entryHash.slice(0, 8)}</span>
                          {isOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                        </span>
                      </td>
                    </tr>
                    {isOpen && (
                      <tr>
                        <td colSpan={5} className="p-4 font-mono text-[11px] space-y-1" style={{ backgroundColor: 'var(--cms-raised)' }}>
                          <div>Summary: {row.summary}</div>
                          {row.reason && <div>Reason: {row.reason}</div>}
                          <div>IP: {row.ip} · Entry hash: {row.entryHash.slice(0, 20)}… · Prev: {row.prevHash.slice(0, 12)}…</div>
                          {(row.beforeHash || row.afterHash) && (
                            <div>Before SHA-256: {row.beforeHash || '—'} · After SHA-256: {row.afterHash || '—'}</div>
                          )}
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="rounded-xl border p-4 space-y-2" style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}>
          <h2 className="text-sm font-semibold">Platform authentication &amp; PHI read events</h2>
          <div className="divide-y text-xs max-h-64 overflow-y-auto" style={{ borderColor: 'var(--cms-line)' }}>
            {securityLogs.slice(0, 40).map((s) => (
              <div key={s.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <span>
                  <span className="font-mono font-semibold">{s.event}</span> · {s.details}
                </span>
                <span className="font-mono text-[11px]" style={{ color: 'var(--cms-ink-muted)' }}>
                  {s.actor} · {s.ip} · {formatNptTime(s.timestamp)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pwdForm.newPassword.length < 10) {
      showToast('Password must be at least 10 characters.');
      return;
    }
    if (pwdForm.newPassword !== pwdForm.confirm) {
      showToast('Passwords do not match.');
      return;
    }
    await runWithStepUp('Change your staff password', async () => {
      const res = await cmsApi.changePassword(pwdForm.currentPassword, pwdForm.newPassword);
      setPwdForm({ currentPassword: '', newPassword: '', confirm: '' });
      showToast(`Password updated. Other sessions revoked. Receipt ${res.receiptId}.`);
    });
  };

  const handleRevokeAll = async () => {
    await runWithStepUp('Sign out all other admin sessions', async () => {
      const res = await cmsApi.revokeAllOtherSessions('Owner terminated other active sessions');
      showToast(`Signed out ${res.revokedCount} other session(s). Receipt ${res.receiptId}.`);
      await load();
    });
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight" style={{ fontFamily: '"Plus Jakarta Sans", sans-serif' }}>
          Security &amp; sessions
        </h1>
        <p className="text-xs mt-1" style={{ color: 'var(--cms-ink-muted)' }}>
          Manage your password and active workspace sessions.
        </p>
      </div>

      <div className="max-w-xl">
        <form
          onSubmit={handlePasswordChange}
          className="rounded-xl border p-5 space-y-3"
          style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
        >
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-blue-600" />
            <h2 className="text-sm font-semibold">Change your password</h2>
          </div>
          <input
            type="password"
            required
            placeholder="Current password"
            value={pwdForm.currentPassword}
            onChange={(e) => setPwdForm({ ...pwdForm, currentPassword: e.target.value })}
            className="w-full min-h-[40px] px-3 rounded-lg border text-sm"
            style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
          />
          <input
            type="password"
            required
            placeholder="New password (10+ characters)"
            value={pwdForm.newPassword}
            onChange={(e) => setPwdForm({ ...pwdForm, newPassword: e.target.value })}
            className="w-full min-h-[40px] px-3 rounded-lg border text-sm"
            style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
          />
          <input
            type="password"
            required
            placeholder="Confirm new password"
            value={pwdForm.confirm}
            onChange={(e) => setPwdForm({ ...pwdForm, confirm: e.target.value })}
            className="w-full min-h-[40px] px-3 rounded-lg border text-sm"
            style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
          />
          <button
            type="submit"
            className="min-h-[40px] px-4 rounded-lg bg-blue-600 text-white text-xs font-semibold cursor-pointer"
          >
            Update password
          </button>
        </form>
      </div>

      {(staff.role === 'owner' || staff.role === 'auditor') && (
        <div
          className="rounded-xl border p-5 space-y-3"
          style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Active CMS sessions</h2>
            {staff.role === 'owner' && (
              <button
                type="button"
                onClick={handleRevokeAll}
                className="min-h-[38px] px-3.5 rounded-lg border border-red-600/30 text-red-600 text-xs font-semibold cursor-pointer"
              >
                Sign out everywhere else
              </button>
            )}
          </div>
          <div className="divide-y text-xs" style={{ borderColor: 'var(--cms-line)' }}>
            {sessions.map((s) => (
              <div key={s.sidPrefix} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold">{s.fullName}</span> ({s.email}) · <RoleBadge role={s.role} />
                  {s.isCurrent && <span className="ml-2 text-[11px] font-semibold text-emerald-600">Current</span>}
                </div>
                <div className="font-mono text-[11px]" style={{ color: 'var(--cms-ink-muted)' }}>
                  IP {s.ipDisplay} · active {formatNptTime(s.lastActivityAt)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 6. SYSTEM OPS, EMAIL DIAGNOSTICS & REDACTED BACKUP
// ============================================================================
export const SystemOperationsView: React.FC<CommonProps & { section: 'health' | 'email' | 'backups' }> = ({
  section,
  staff,
  showToast,
  runWithStepUp
}) => {
  const [status, setStatus] = useState<Awaited<ReturnType<typeof cmsApi.getSystemStatus>> | null>(null);
  const [emailInfo, setEmailInfo] = useState<Awaited<ReturnType<typeof cmsApi.getEmailLogs>> | null>(null);
  const [testRecipient, setTestRecipient] = useState('');

  // Emergency site-wide kill switch modal state
  const [lockdownModalAction, setLockdownModalAction] = useState<'shutdown' | 'restore' | null>(null);
  const [lockdownPublicMessage, setLockdownPublicMessage] = useState('');
  const [sendEmailToPatients, setSendEmailToPatients] = useState(false);
  const [broadcastSubject, setBroadcastSubject] = useState('');
  const [broadcastMessage, setBroadcastMessage] = useState('');
  const [ownerPassword, setOwnerPassword] = useState('');
  const [confirmationPhrase, setConfirmationPhrase] = useState('');
  const [lockdownError, setLockdownError] = useState('');
  const [lockdownBusy, setLockdownBusy] = useState(false);

  const loadSystemStatus = () => {
    cmsApi.getSystemStatus().then(setStatus).catch(() => {});
  };

  useEffect(() => {
    if (section === 'health' || section === 'backups') {
      loadSystemStatus();
    }
    if (section === 'email') {
      cmsApi.getEmailLogs().then(setEmailInfo).catch(() => {});
    }
  }, [section]);

  useEffect(() => {
    if (!lockdownModalAction) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !lockdownBusy) {
        setLockdownModalAction(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lockdownModalAction, lockdownBusy]);

  if (section === 'email') {
    const handleSendTest = async (e: React.FormEvent) => {
      e.preventDefault();
      await runWithStepUp(`Send diagnostic email to ${testRecipient}`, async () => {
        const res = await cmsApi.sendTestEmail(testRecipient.trim());
        showToast(res.dispatched ? 'Diagnostic email dispatched.' : res.error || 'Email logged.');
        const next = await cmsApi.getEmailLogs();
        setEmailInfo(next);
      });
    };

    return (
      <div className="space-y-5">
        <div>
          <h1 className="text-xl font-bold tracking-tight" style={{ fontFamily: '"Plus Jakarta Sans", sans-serif' }}>
            Transactional email &amp; diagnostics
          </h1>
          <p className="text-xs mt-1" style={{ color: 'var(--cms-ink-muted)' }}>
            Sender: <span className="font-mono">{emailInfo?.senderEmail || 'configured via SMTP_USER'}</span> · SMTP{' '}
            {emailInfo?.smtpConfigured ? 'configured' : 'standby'}
          </p>
        </div>

        {staff.role === 'owner' && (
          <form
            onSubmit={handleSendTest}
            className="rounded-xl border p-4 flex flex-wrap items-center gap-3"
            style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
          >
            <Mail className="w-4 h-4 text-blue-600" />
            <input
              type="email"
              required
              placeholder="Recipient address for test email"
              value={testRecipient}
              onChange={(e) => setTestRecipient(e.target.value)}
              className="flex-1 min-w-[220px] min-h-[40px] px-3 rounded-lg border text-sm"
              style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
            />
            <button
              type="submit"
              className="min-h-[40px] px-4 rounded-lg bg-blue-600 text-white text-xs font-semibold cursor-pointer"
            >
              Send test email (step-up)
            </button>
          </form>
        )}

        <div className="rounded-xl border p-4 divide-y text-xs" style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}>
          {(emailInfo?.logs || []).length === 0 ? (
            <div className="py-4" style={{ color: 'var(--cms-ink-muted)' }}>No dispatch logs recorded yet.</div>
          ) : (
            emailInfo?.logs.map((l: any, idx: number) => (
              <div key={idx} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <span>
                  <span className="font-mono font-semibold">{l.category}</span> → {l.to} ({l.status})
                </span>
                <span className="font-mono text-[11px]" style={{ color: 'var(--cms-ink-muted)' }}>
                  {formatNptTime(l.timestamp)}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    );
  }

  if (section === 'backups') {
    const handleBackup = async () => {
      await runWithStepUp('Download redacted operational backup', async () => {
        const res = await cmsApi.downloadBackup();
        const blob = new Blob([JSON.stringify(res.snapshot, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `xenon-cms-backup-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
        showToast('Redacted operational snapshot downloaded.');
      });
    };

    return (
      <div className="space-y-5">
        <div>
          <h1 className="text-xl font-bold tracking-tight" style={{ fontFamily: '"Plus Jakarta Sans", sans-serif' }}>
            Backups &amp; recovery
          </h1>
          <p className="text-xs mt-1" style={{ color: 'var(--cms-ink-muted)' }}>
            Downloads exclude password hashes and patient health records.
          </p>
        </div>
        <div className="rounded-xl border p-5 space-y-3" style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}>
          <div className="text-xs" style={{ color: 'var(--cms-ink-muted)' }}>
            Last database write: <span className="font-mono">{formatNptTime(status?.database.lastUpdated)}</span>
          </div>
          {staff.role === 'owner' && (
            <button
              type="button"
              onClick={handleBackup}
              className="min-h-[40px] px-4 rounded-lg bg-blue-600 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download redacted snapshot (step-up)</span>
            </button>
          )}
        </div>
      </div>
    );
  }

  const openLockdownModal = (action: 'shutdown' | 'restore') => {
    const currentMessage =
      status?.siteLockdown?.publicMessage ||
      'XENON HEALTH Nepal is temporarily offline for urgent security maintenance. All patient and clinical services are paused while our security team verifies system integrity. For medical emergencies in Nepal, please call 102 immediately.';

    setLockdownPublicMessage(currentMessage);
    setSendEmailToPatients(false);
    if (action === 'shutdown') {
      setBroadcastSubject('Important Security Notice: XENON HEALTH Nepal Temporarily Offline');
      setBroadcastMessage(
        'We have temporarily placed the XENON HEALTH public website into emergency lockdown to investigate a potential security incident and safeguard patient data.\n\nOur security team is actively verifying all systems. Your CMS care administrators remain reachable, and we will email you as soon as normal services resume.'
      );
    } else {
      setBroadcastSubject('Service Restored: XENON HEALTH Nepal Is Back Online');
      setBroadcastMessage(
        'XENON HEALTH Nepal has completed its security verification and all public patient and telemedicine services are now back online.\n\nIf you notice any unfamiliar activity on your account, please sign in and update your password immediately.'
      );
    }
    setOwnerPassword('');
    setConfirmationPhrase('');
    setLockdownError('');
    setLockdownModalAction(action);
  };

  const handleLockdownSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lockdownModalAction) return;
    setLockdownError('');

    const expectedPhrase = lockdownModalAction === 'shutdown' ? 'SHUTDOWN' : 'RESTORE';
    if (confirmationPhrase.trim() !== expectedPhrase) {
      setLockdownError(`Type "${expectedPhrase}" exactly to confirm.`);
      return;
    }
    if (!ownerPassword) {
      setLockdownError('Enter your CMS Owner password.');
      return;
    }
    if (lockdownModalAction === 'shutdown' && lockdownPublicMessage.trim().length < 10) {
      setLockdownError('Provide a public message (at least 10 characters) for website visitors.');
      return;
    }
    if (sendEmailToPatients) {
      if (broadcastSubject.trim().length < 3) {
        setLockdownError('Enter an email subject (at least 3 characters).');
        return;
      }
      if (broadcastMessage.trim().length < 10) {
        setLockdownError('Enter an email message (at least 10 characters).');
        return;
      }
    }

    setLockdownBusy(true);
    try {
      const res = await cmsApi.toggleSiteLockdown({
        action: lockdownModalAction,
        password: ownerPassword,
        confirmationPhrase: confirmationPhrase.trim(),
        publicMessage: lockdownPublicMessage.trim(),
        sendEmailToPatients,
        emailSubject: sendEmailToPatients ? broadcastSubject.trim() : undefined,
        emailMessage: sendEmailToPatients ? broadcastMessage.trim() : undefined
      });

      setStatus((prev) =>
        prev
          ? {
              ...prev,
              siteLockdown: res.siteLockdown,
              patientEmailCount: res.patientEmailCount
            }
          : prev
      );
      setLockdownModalAction(null);
      setOwnerPassword('');
      setConfirmationPhrase('');

      const actionLabel =
        lockdownModalAction === 'shutdown'
          ? 'Emergency website lockdown activated (CMS admin remains online).'
          : 'Public website restored and online.';

      if (res.broadcast) {
        const b = res.broadcast;
        if (b.totalPatients === 0) {
          showToast(`${actionLabel} No registered patient email addresses found.`);
        } else if (b.queuedCount > 0 && b.sentCount === 0) {
          showToast(
            `${actionLabel} ${b.queuedCount} patient email(s) logged in standby (configure SMTP_PASS to deliver).`
          );
        } else {
          showToast(
            `${actionLabel} Broadcasted to ${b.sentCount}/${b.totalPatients} patients.`
          );
        }
      } else {
        showToast(`${actionLabel}${res.receiptId ? ` Receipt ${res.receiptId}.` : ''}`);
      }
    } catch (err: any) {
      setLockdownError(err?.message || 'Failed to update website lockdown state.');
    } finally {
      setLockdownBusy(false);
    }
  };

  const lockdown = status?.siteLockdown;
  const isLockedDown = Boolean(lockdown?.active);
  const patientCount = status?.patientEmailCount ?? 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight" style={{ fontFamily: '"Plus Jakarta Sans", sans-serif' }}>
          System health &amp; kill switches
        </h1>
        <p className="text-xs mt-1" style={{ color: 'var(--cms-ink-muted)' }}>
          Live runtime posture and emergency environment controls.
        </p>
      </div>

      {status && (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-4 rounded-xl border" style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}>
              <div className="text-xs" style={{ color: 'var(--cms-ink-muted)' }}>CMS plane</div>
              <div className="mt-1 text-sm font-bold">{status.killSwitches.cmsDisabled ? 'Disabled (503)' : 'Active'}</div>
            </div>
            <div className="p-4 rounded-xl border" style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}>
              <div className="text-xs" style={{ color: 'var(--cms-ink-muted)' }}>Xenon AI triage</div>
              <div className="mt-1 text-sm font-bold">{status.killSwitches.aiDisabled ? 'Emergency fallback only' : 'Active'}</div>
            </div>
            <div className="p-4 rounded-xl border" style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}>
              <div className="text-xs" style={{ color: 'var(--cms-ink-muted)' }}>Write mode</div>
              <div className="mt-1 text-sm font-bold">{status.killSwitches.readOnly ? 'Read-only (503 writes)' : 'Normal'}</div>
            </div>
          </div>

          <section
            aria-labelledby="site-kill-switch-heading"
            className="rounded-xl border p-5 space-y-4"
            style={{
              backgroundColor: 'var(--cms-surface)',
              borderColor: isLockedDown ? 'rgba(220, 38, 38, 0.45)' : 'var(--cms-line)'
            }}
          >
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1.5 max-w-2xl">
                <div className="flex items-center gap-2">
                  {isLockedDown ? (
                    <ShieldAlert className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0" />
                  ) : (
                    <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  )}
                  <h2
                    id="site-kill-switch-heading"
                    className="text-base font-bold tracking-tight"
                    style={{ fontFamily: '"Plus Jakarta Sans", sans-serif' }}
                  >
                    Public Website Emergency Kill Switch
                  </h2>
                </div>
                <p className="text-xs leading-relaxed" style={{ color: 'var(--cms-ink-muted)' }}>
                  Temporarily shuts down all public pages and patient/doctor APIs (HTTP 503) while keeping this CMS
                  admin console active for breach response and patient email notification.
                </p>
                <div className="flex flex-wrap items-center gap-2 text-xs pt-0.5" style={{ color: 'var(--cms-ink-muted)' }}>
                  <span
                    className={`font-semibold ${
                      isLockedDown ? 'text-red-600 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {isLockedDown ? 'Lockdown Active (Public Site 503)' : 'Public Website Active'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{patientCount} registered patient email(s)</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    SMTP {status.email.smtpConfigured ? 'ready' : 'standby (logs queued)'}
                  </span>
                </div>
              </div>

              {staff.role === 'owner' ? (
                <button
                  type="button"
                  onClick={() => openLockdownModal(isLockedDown ? 'restore' : 'shutdown')}
                  className={`min-h-[42px] px-4 rounded-lg text-xs font-semibold text-white inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                    isLockedDown
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-red-600 hover:bg-red-700'
                  }`}
                >
                  <Power className="w-4 h-4" />
                  <span>{isLockedDown ? 'Restore Public Website' : 'Activate Emergency Shutdown'}</span>
                </button>
              ) : (
                <div className="text-xs font-medium" style={{ color: 'var(--cms-ink-muted)' }}>
                  CMS Owner role required to toggle
                </div>
              )}
            </div>

            {isLockedDown && lockdown && (
              <div
                className="pt-4 border-t space-y-2 text-xs"
                style={{ borderColor: 'var(--cms-line)' }}
              >
                <div className="flex flex-wrap items-center gap-2" style={{ color: 'var(--cms-ink-muted)' }}>
                  <span>Activated by <strong className="font-mono">{lockdown.activatedBy || 'Owner'}</strong></span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{formatNptTime(lockdown.activatedAt)}</span>
                </div>
                <div>
                  <div className="text-[11px] font-semibold mb-1" style={{ color: 'var(--cms-ink-muted)' }}>
                    Message currently shown to visitors
                  </div>
                  <p className="text-xs leading-relaxed whitespace-pre-line">{lockdown.publicMessage}</p>
                </div>
              </div>
            )}

            {lockdown?.lastBroadcast && (
              <div
                className="pt-3 border-t flex flex-wrap items-center justify-between gap-2 text-xs"
                style={{ borderColor: 'var(--cms-line)', color: 'var(--cms-ink-muted)' }}
              >
                <span>
                  Last patient broadcast: <strong className="font-medium">{lockdown.lastBroadcast.subject}</strong>
                  {' · '}
                  <span className="font-mono tabular-nums">
                    {lockdown.lastBroadcast.sentCount} sent / {lockdown.lastBroadcast.queuedCount} queued /{' '}
                    {lockdown.lastBroadcast.failedCount} failed (of {lockdown.lastBroadcast.totalPatients})
                  </span>
                </span>
                <span className="font-mono tabular-nums">{formatNptTime(lockdown.lastBroadcast.sentAt)}</span>
              </div>
            )}
          </section>
        </>
      )}

      {lockdownModalAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 backdrop-blur-xs p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="lockdown-modal-title"
        >
          <div
            className="w-full max-w-xl rounded-2xl border p-6 shadow-2xl my-auto"
            style={{
              backgroundColor: 'var(--cms-surface)',
              borderColor: 'var(--cms-line)',
              color: 'var(--cms-ink)'
            }}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div
                  className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
                    lockdownModalAction === 'shutdown'
                      ? 'bg-red-500/10 text-red-600 dark:text-red-400'
                      : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {lockdownModalAction === 'shutdown' ? (
                    <ShieldAlert className="w-5 h-5" />
                  ) : (
                    <ShieldCheck className="w-5 h-5" />
                  )}
                </div>
                <div>
                  <h2
                    id="lockdown-modal-title"
                    className="text-base font-bold"
                    style={{ fontFamily: '"Plus Jakarta Sans", sans-serif' }}
                  >
                    {lockdownModalAction === 'shutdown'
                      ? 'Activate Emergency Website Shutdown'
                      : 'Restore Public Website'}
                  </h2>
                  <p className="text-xs" style={{ color: 'var(--cms-ink-muted)' }}>
                    {lockdownModalAction === 'shutdown'
                      ? 'Blocks all public pages and APIs immediately while keeping the CMS Admin page online.'
                      : 'Reopens all public website routes and patient/doctor APIs.'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setLockdownModalAction(null)}
                disabled={lockdownBusy}
                aria-label="Close emergency kill switch dialog"
                className="min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleLockdownSubmit} className="mt-5 space-y-4">
              {lockdownModalAction === 'shutdown' && (
                <div>
                  <label
                    htmlFor="lockdown-public-message"
                    className="block text-xs font-semibold mb-1.5"
                    style={{ color: 'var(--cms-ink)' }}
                  >
                    Custom message for website visitors
                  </label>
                  <textarea
                    id="lockdown-public-message"
                    rows={3}
                    required
                    maxLength={2000}
                    value={lockdownPublicMessage}
                    onChange={(e) => setLockdownPublicMessage(e.target.value)}
                    placeholder="Explain why the platform is temporarily offline and how patients can reach emergency care."
                    className="w-full px-3 py-2.5 rounded-lg border text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-red-600"
                    style={{
                      backgroundColor: 'var(--cms-raised)',
                      borderColor: 'var(--cms-line)',
                      color: 'var(--cms-ink)'
                    }}
                  />
                </div>
              )}

              <div
                className="rounded-xl border p-4 space-y-3"
                style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)' }}
              >
                <label className="flex items-start gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={sendEmailToPatients}
                    onChange={(e) => setSendEmailToPatients(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600 cursor-pointer"
                  />
                  <span className="text-xs leading-snug">
                    <span className="font-semibold block">
                      Send email notification to all registered patients
                    </span>
                    <span className="font-mono tabular-nums" style={{ color: 'var(--cms-ink-muted)' }}>
                      {patientCount} recipient(s) ·{' '}
                      {status?.email.smtpConfigured
                        ? `via ${status.email.senderEmail}`
                        : 'SMTP standby (messages will be logged until SMTP_PASS is set)'}
                    </span>
                  </span>
                </label>

                {sendEmailToPatients && (
                  <div className="space-y-3 pt-2 border-t" style={{ borderColor: 'var(--cms-line)' }}>
                    <div>
                      <label
                        htmlFor="lockdown-email-subject"
                        className="block text-xs font-medium mb-1"
                        style={{ color: 'var(--cms-ink-muted)' }}
                      >
                        Email subject
                      </label>
                      <input
                        id="lockdown-email-subject"
                        type="text"
                        required={sendEmailToPatients}
                        maxLength={200}
                        value={broadcastSubject}
                        onChange={(e) => setBroadcastSubject(e.target.value)}
                        className="w-full min-h-[40px] px-3 rounded-lg border text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                        style={{
                          backgroundColor: 'var(--cms-surface)',
                          borderColor: 'var(--cms-line)',
                          color: 'var(--cms-ink)'
                        }}
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="lockdown-email-message"
                        className="block text-xs font-medium mb-1"
                        style={{ color: 'var(--cms-ink-muted)' }}
                      >
                        Email message to patients
                      </label>
                      <textarea
                        id="lockdown-email-message"
                        rows={4}
                        required={sendEmailToPatients}
                        maxLength={4000}
                        value={broadcastMessage}
                        onChange={(e) => setBroadcastMessage(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-600"
                        style={{
                          backgroundColor: 'var(--cms-surface)',
                          borderColor: 'var(--cms-line)',
                          color: 'var(--cms-ink)'
                        }}
                      />
                    </div>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="lockdown-owner-password"
                    className="block text-xs font-medium mb-1"
                    style={{ color: 'var(--cms-ink-muted)' }}
                  >
                    CMS Owner password
                  </label>
                  <input
                    id="lockdown-owner-password"
                    type="password"
                    required
                    autoComplete="current-password"
                    value={ownerPassword}
                    onChange={(e) => setOwnerPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="w-full min-h-[42px] px-3 rounded-lg border text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                    style={{
                      backgroundColor: 'var(--cms-raised)',
                      borderColor: 'var(--cms-line)',
                      color: 'var(--cms-ink)'
                    }}
                  />
                </div>
                <div>
                  <label
                    htmlFor="lockdown-confirm-phrase"
                    className="block text-xs font-medium mb-1"
                    style={{ color: 'var(--cms-ink-muted)' }}
                  >
                    Type{' '}
                    <span className="font-mono font-bold">
                      {lockdownModalAction === 'shutdown' ? 'SHUTDOWN' : 'RESTORE'}
                    </span>{' '}
                    to confirm
                  </label>
                  <input
                    id="lockdown-confirm-phrase"
                    type="text"
                    required
                    autoComplete="off"
                    value={confirmationPhrase}
                    onChange={(e) => setConfirmationPhrase(e.target.value)}
                    placeholder={lockdownModalAction === 'shutdown' ? 'SHUTDOWN' : 'RESTORE'}
                    className="w-full min-h-[42px] px-3 rounded-lg border text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-600"
                    style={{
                      backgroundColor: 'var(--cms-raised)',
                      borderColor: 'var(--cms-line)',
                      color: 'var(--cms-ink)'
                    }}
                  />
                </div>
              </div>

              {lockdownError && (
                <div className="p-3 rounded-lg border border-red-500/30 bg-red-500/10 text-xs font-medium text-red-700 dark:text-red-300">
                  {lockdownError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setLockdownModalAction(null)}
                  disabled={lockdownBusy}
                  className="min-h-[40px] px-4 rounded-lg border text-xs font-semibold cursor-pointer"
                  style={{ borderColor: 'var(--cms-line)' }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    lockdownBusy ||
                    !ownerPassword ||
                    confirmationPhrase.trim() !==
                      (lockdownModalAction === 'shutdown' ? 'SHUTDOWN' : 'RESTORE')
                  }
                  className={`min-h-[40px] px-4 rounded-lg text-xs font-semibold text-white disabled:opacity-50 inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer ${
                    lockdownModalAction === 'shutdown'
                      ? 'bg-red-600 hover:bg-red-700'
                      : 'bg-emerald-600 hover:bg-emerald-700'
                  }`}
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>
                    {lockdownBusy
                      ? 'Applying...'
                      : lockdownModalAction === 'shutdown'
                        ? sendEmailToPatients
                          ? 'Shut Down Site & Email Patients'
                          : 'Shut Down Public Site'
                        : sendEmailToPatients
                          ? 'Restore Site & Email Patients'
                          : 'Restore Public Site'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
