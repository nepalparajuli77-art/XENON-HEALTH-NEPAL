import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Building2,
  Calendar,
  Clock,
  DatabaseBackup,
  FileWarning,
  Globe,
  Inbox,
  LogOut,
  Mail,
  Moon,
  Search,
  Shield,
  ShieldCheck,
  Stethoscope,
  Sun,
  UserCheck,
  Users
} from 'lucide-react';
import { cmsApi, CmsApiError, type CmsRole, type CmsSessionSnapshot } from './cmsApi';
import { CmsSignIn } from './CmsSignIn';
import { StepUpDialog } from './StepUpDialog';
import { CmsContentViews } from './CmsContentViews';
import {
  DoctorsDirectoryView,
  HospitalsDirectoryView,
  PeopleManagementView,
  ReviewQueueView,
  RoleBadge,
  SafetyOperationsView,
  SystemOperationsView,
  type CmsNavTab
} from './CmsOperationsViews';

interface CmsAdminAppProps {
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onExitToPublic: () => void;
}

interface NavGroup {
  group: string;
  items: Array<{
    id: CmsNavTab;
    label: string;
    icon: React.FC<{ className?: string }>;
    roles: CmsRole[];
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    group: 'Queue',
    items: [
      { id: 'review', label: 'Review', icon: Inbox, roles: ['owner', 'clinical_reviewer', 'content_editor', 'support', 'auditor'] }
    ]
  },
  {
    group: 'Directory',
    items: [
      { id: 'doctors', label: 'Doctors', icon: Stethoscope, roles: ['owner', 'clinical_reviewer', 'content_editor', 'support', 'auditor'] },
      { id: 'hospitals', label: 'Hospitals', icon: Building2, roles: ['owner', 'clinical_reviewer', 'content_editor', 'support', 'auditor'] }
    ]
  },
  {
    group: 'Content',
    items: [
      { id: 'emergency', label: 'Emergency numbers', icon: FileWarning, roles: ['owner', 'clinical_reviewer', 'content_editor'] },
      { id: 'guides', label: 'Offline guides', icon: Shield, roles: ['owner', 'clinical_reviewer', 'content_editor'] },
      { id: 'seo', label: 'SEO', icon: Globe, roles: ['owner', 'clinical_reviewer', 'content_editor', 'auditor'] }
    ]
  },
  {
    group: 'People',
    items: [
      { id: 'staff', label: 'Admin & Access', icon: UserCheck, roles: ['owner', 'auditor'] },
      { id: 'patients', label: 'Patients (masked)', icon: Users, roles: ['owner', 'support', 'clinical_reviewer'] },
      { id: 'appointments', label: 'Appointments', icon: Calendar, roles: ['owner', 'support', 'clinical_reviewer'] }
    ]
  },
  {
    group: 'Safety',
    items: [
      { id: 'audit', label: 'Audit log', icon: ShieldCheck, roles: ['owner', 'auditor', 'clinical_reviewer'] },
      { id: 'security', label: 'Security', icon: Shield, roles: ['owner', 'clinical_reviewer', 'content_editor', 'support', 'auditor'] }
    ]
  },
  {
    group: 'System',
    items: [
      { id: 'health', label: 'Health', icon: Activity, roles: ['owner', 'auditor'] },
      { id: 'email', label: 'Email', icon: Mail, roles: ['owner', 'auditor'] },
      { id: 'backups', label: 'Backups', icon: DatabaseBackup, roles: ['owner', 'auditor'] }
    ]
  }
];

export const CmsAdminApp: React.FC<CmsAdminAppProps> = ({
  darkMode,
  onToggleDarkMode,
  onExitToPublic
}) => {
  const [initializing, setInitializing] = useState(true);
  const [needsOwnerBootstrap, setNeedsOwnerBootstrap] = useState(false);
  const [authStatusError, setAuthStatusError] = useState<string | null>(null);
  const [session, setSession] = useState<CmsSessionSnapshot | null>(null);
  const [activeTab, setActiveTab] = useState<CmsNavTab>('review');
  const [queueCount, setQueueCount] = useState<number>(0);

  const [toast, setToast] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Idle countdown timer (15m = 900s)
  const [idleRemainingSec, setIdleRemainingSec] = useState(900);
  const lastInteractionRef = useRef<number>(Date.now());

  // Step-Up modal state
  const [stepUpState, setStepUpState] = useState<{
    open: boolean;
    label: string;
    pendingAction: (() => Promise<void>) | null;
  }>({ open: false, label: '', pendingAction: null });

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((curr) => (curr === msg ? null : curr)), 4500);
  }, []);

  const refreshQueueCount = useCallback(async () => {
    try {
      const q = await cmsApi.getReviewQueue();
      setQueueCount((q.pendingDoctors?.length || 0) + (q.pendingDrafts?.length || 0));
    } catch {}
  }, []);

  const loadInitialAuth = useCallback(async () => {
    setInitializing(true);
    setAuthStatusError(null);
    try {
      const sess = await cmsApi.getSession();
      cmsApi.setCsrfToken(sess.csrfToken);
      setSession(sess);
      lastInteractionRef.current = Date.now();
      refreshQueueCount();
    } catch {
      try {
        const status = await cmsApi.getAuthStatus();
        setNeedsOwnerBootstrap(Boolean(status.needsOwnerBootstrap));
      } catch (statusErr: any) {
        setAuthStatusError(statusErr?.message || 'Unable to verify admin gate status.');
      }
      setSession(null);
    } finally {
      setInitializing(false);
    }
  }, [refreshQueueCount]);

  useEffect(() => {
    loadInitialAuth();
  }, [loadInitialAuth]);

  // Activity tracker + countdown + ⌘K search shortcut
  useEffect(() => {
    if (!session) return;
    const resetTimer = () => {
      lastInteractionRef.current = Date.now();
    };
    const handleKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
      }
    };
    const events = ['mousedown', 'keydown', 'scroll', 'touchstart'];
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));
    window.addEventListener('keydown', handleKey);

    const idleMs = session.idleTimeoutMs || 15 * 60 * 1000;
    const interval = setInterval(() => {
      const leftMs = Math.max(0, idleMs - (Date.now() - lastInteractionRef.current));
      const leftSec = Math.ceil(leftMs / 1000);
      setIdleRemainingSec(leftSec);
      if (leftSec <= 0) {
        cmsApi.logout().catch(() => {});
        setSession(null);
        showToast('Signed out after 15 minutes of inactivity.');
      }
    }, 1000);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
      window.removeEventListener('keydown', handleKey);
      clearInterval(interval);
    };
  }, [session, showToast]);

  const handleStaySignedIn = async () => {
    try {
      const s = await cmsApi.getSession();
      setSession(s);
      lastInteractionRef.current = Date.now();
      showToast('Session extended.');
    } catch {
      setSession(null);
    }
  };

  const handleSignOut = async () => {
    await cmsApi.logout();
    setSession(null);
  };

  const runWithStepUp = useCallback(
    async (label: string, action: () => Promise<void>) => {
      try {
        await action();
      } catch (err: any) {
        if (err instanceof CmsApiError && err.code === 'STEP_UP') {
          setStepUpState({
            open: true,
            label,
            pendingAction: action
          });
        } else {
          showToast(err?.message || 'Action failed.');
        }
      }
    },
    [showToast]
  );

  const allowedNavGroups = useMemo(() => {
    if (!session) return [];
    const role = session.staff.role;
    return NAV_GROUPS.map((g) => ({
      ...g,
      items: g.items.filter((i) => i.roles.includes(role))
    })).filter((g) => g.items.length > 0);
  }, [session]);

  const allowedTabsFlat = useMemo(() => allowedNavGroups.flatMap((g) => g.items), [allowedNavGroups]);

  if (initializing) {
    return (
      <div
        className="min-h-screen flex items-center justify-center text-sm"
        style={{ backgroundColor: 'var(--cms-canvas)', color: 'var(--cms-ink-muted)' }}
      >
        Checking CMS admin session...
      </div>
    );
  }

  if (!session) {
    return (
      <CmsSignIn
        needsOwnerBootstrap={needsOwnerBootstrap}
        statusError={authStatusError}
        onRetryStatus={loadInitialAuth}
        onAuthenticated={(snapshot) => {
          cmsApi.setCsrfToken(snapshot.csrfToken);
          setSession(snapshot);
          lastInteractionRef.current = Date.now();
          refreshQueueCount();
        }}
        onExitToPublic={onExitToPublic}
      />
    );
  }

  const isProdHost =
    typeof window !== 'undefined' &&
    window.location.hostname !== 'localhost' &&
    window.location.hostname !== '127.0.0.1';

  const mins = Math.floor(idleRemainingSec / 60);
  const secs = idleRemainingSec % 60;
  const countdownText = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  const isTimerWarning = idleRemainingSec <= 120;

  const activeNavMeta = allowedTabsFlat.find((i) => i.id === activeTab) || allowedTabsFlat[0];

  const commonProps = {
    staff: session.staff,
    showToast,
    onNavigate: setActiveTab,
    onRefreshQueue: refreshQueueCount,
    runWithStepUp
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
      {/* 4px Environment Strip */}
      <div className={`h-1 w-full shrink-0 ${isProdHost ? 'bg-red-600' : 'bg-slate-500'}`} aria-hidden="true" />

      {/* Top Bar (56px) */}
      <header
        className="h-14 px-4 sm:px-6 border-b flex items-center justify-between gap-3 shrink-0"
        style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold text-xs shrink-0">
            X
          </div>
          <div className="flex items-center gap-2 text-sm min-w-0 truncate">
            <span className="font-bold hidden sm:inline" style={{ fontFamily: '"Plus Jakarta Sans", sans-serif' }}>
              XENON Admin
            </span>
            <span className="hidden sm:inline text-xs" style={{ color: 'var(--cms-ink-muted)' }}>/</span>
            <span className="font-semibold truncate">{activeNavMeta?.label}</span>
            <span
              className={`hidden md:inline-flex items-center px-2 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider ${
                isProdHost ? 'bg-red-600/10 text-red-600' : 'bg-slate-500/10 text-slate-600 dark:text-slate-300'
              }`}
            >
              {isProdHost ? 'Production' : 'Local'}
            </span>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="hidden sm:inline-flex items-center gap-2 min-h-[36px] px-3 rounded-lg border text-xs cursor-pointer"
            style={{ backgroundColor: 'var(--cms-raised)', borderColor: 'var(--cms-line)', color: 'var(--cms-ink-muted)' }}
          >
            <Search className="w-3.5 h-3.5" />
            <span>Search</span>
            <kbd className="font-mono text-[10px] opacity-75">⌘K</kbd>
          </button>

          {/* Idle Session Timer */}
          <div
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-mono tabular-nums ${
              isTimerWarning ? 'border-amber-500/40 bg-amber-500/15 text-amber-700 dark:text-amber-300' : ''
            }`}
            style={!isTimerWarning ? { borderColor: 'var(--cms-line)', color: 'var(--cms-ink-muted)' } : undefined}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>{countdownText}</span>
            {isTimerWarning && (
              <button
                type="button"
                onClick={handleStaySignedIn}
                className="ml-1 underline font-sans font-semibold cursor-pointer"
              >
                Stay signed in
              </button>
            )}
          </div>

          <div className="hidden md:flex items-center gap-2">
            <span className="text-xs font-medium">{session.staff.fullName}</span>
            <RoleBadge role={session.staff.role} />
          </div>

          <button
            type="button"
            onClick={onToggleDarkMode}
            aria-label="Toggle theme"
            className="min-h-[36px] min-w-[36px] rounded-lg border flex items-center justify-center cursor-pointer"
            style={{ borderColor: 'var(--cms-line)' }}
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          <button
            type="button"
            onClick={handleSignOut}
            className="min-h-[36px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            style={{ borderColor: 'var(--cms-line)' }}
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </header>

      <div className="flex-1 flex min-h-0">
        {/* Left Navigation Rail (232px desktop, 64px tablet) */}
        <nav
          aria-label="Admin sections"
          className="hidden md:flex flex-col w-16 xl:w-[232px] border-r p-3 space-y-5 shrink-0 overflow-y-auto"
          style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
        >
          {allowedNavGroups.map((grp) => (
            <div key={grp.group} className="space-y-1">
              <div
                className="hidden xl:block px-2.5 text-[11px] font-semibold uppercase tracking-wider"
                style={{ color: 'var(--cms-ink-muted)' }}
              >
                {grp.group}
              </div>
              {grp.items.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    title={item.label}
                    className={`w-full min-h-[40px] px-2.5 rounded-lg flex items-center justify-center xl:justify-between gap-2.5 text-sm font-medium cursor-pointer transition-colors ${
                      active ? 'bg-blue-600/10 text-blue-600 dark:text-blue-400 font-semibold' : 'hover:bg-slate-500/5'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon className="w-4 h-4 shrink-0" />
                      <span className="hidden xl:inline truncate">{item.label}</span>
                    </span>
                    {item.id === 'review' && queueCount > 0 && (
                      <span className="hidden xl:inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-mono font-bold bg-blue-600 text-white">
                        {queueCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        {/* Main Workspace Canvas (max width 1180px) */}
        <main className="flex-1 min-w-0 p-4 sm:p-6 pb-24 md:pb-10 overflow-y-auto">
          <div className="max-w-[1180px]">
            {activeTab === 'review' && <ReviewQueueView {...commonProps} />}
            {activeTab === 'doctors' && <DoctorsDirectoryView {...commonProps} />}
            {activeTab === 'hospitals' && <HospitalsDirectoryView {...commonProps} />}
            {(activeTab === 'emergency' || activeTab === 'guides' || activeTab === 'seo') && (
              <CmsContentViews
                section={activeTab}
                role={session.staff.role}
                showToast={showToast}
                onQueuedChange={refreshQueueCount}
                runWithStepUp={runWithStepUp}
              />
            )}
            {(activeTab === 'staff' || activeTab === 'patients' || activeTab === 'appointments') && (
              <PeopleManagementView section={activeTab} {...commonProps} />
            )}
            {(activeTab === 'audit' || activeTab === 'security') && (
              <SafetyOperationsView section={activeTab} {...commonProps} />
            )}
            {(activeTab === 'health' || activeTab === 'email' || activeTab === 'backups') && (
              <SystemOperationsView section={activeTab} {...commonProps} />
            )}
          </div>
        </main>
      </div>

      {/* Mobile Bottom Navigation (<768px) */}
      <nav
        aria-label="Mobile admin navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-20 border-t grid grid-cols-4 h-16"
        style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
      >
        {[
          { id: 'review' as CmsNavTab, label: 'Review', icon: Inbox },
          { id: 'doctors' as CmsNavTab, label: 'Directory', icon: Stethoscope },
          { id: 'emergency' as CmsNavTab, label: 'Content', icon: FileWarning },
          { id: 'audit' as CmsNavTab, label: 'Audit', icon: ShieldCheck }
        ]
          .filter((item) => allowedTabsFlat.some((t) => t.id === item.id))
          .map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium cursor-pointer ${
                  active ? 'text-blue-600 dark:text-blue-400 font-semibold' : ''
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{item.label}</span>
              </button>
            );
          })}
      </nav>

      {/* ⌘K Command Jump Modal */}
      {searchOpen && (
        <div className="fixed inset-0 z-50 flex items-start justify-center pt-20 bg-slate-950/50 p-4" role="dialog" aria-modal="true">
          <div
            className="w-full max-w-md rounded-2xl border overflow-hidden shadow-2xl"
            style={{ backgroundColor: 'var(--cms-surface)', borderColor: 'var(--cms-line)' }}
          >
            <div className="p-3 border-b" style={{ borderColor: 'var(--cms-line)' }}>
              <input
                type="text"
                autoFocus
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Jump to CMS screen..."
                className="w-full min-h-[38px] px-2 text-sm bg-transparent focus:outline-none"
              />
            </div>
            <div className="max-h-72 overflow-y-auto divide-y" style={{ borderColor: 'var(--cms-line)' }}>
              {allowedTabsFlat
                .filter((i) => !searchQuery.trim() || i.label.toLowerCase().includes(searchQuery.toLowerCase()))
                .map((i) => (
                  <button
                    key={i.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(i.id);
                      setSearchOpen(false);
                      setSearchQuery('');
                    }}
                    className="w-full text-left px-4 py-3 text-sm hover:bg-blue-600/10 cursor-pointer"
                  >
                    {i.label}
                  </button>
                ))}
            </div>
          </div>
        </div>
      )}

      {/* Step-Up Re-Authentication Modal */}
      <StepUpDialog
        open={stepUpState.open}
        actionLabel={stepUpState.label}
        onCancel={() => setStepUpState({ open: false, label: '', pendingAction: null })}
        onSuccess={async () => {
          const fn = stepUpState.pendingAction;
          setStepUpState({ open: false, label: '', pendingAction: null });
          if (fn) {
            try {
              await fn();
            } catch (err: any) {
              showToast(err?.message || 'Action failed after verification.');
            }
          }
        }}
      />

      {/* Aria-Live Polite Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-20 md:bottom-6 right-6 z-50 max-w-sm px-4 py-3 rounded-xl border shadow-xl text-xs font-medium"
          style={{
            backgroundColor: 'var(--cms-surface)',
            borderColor: 'var(--cms-primary)',
            color: 'var(--cms-ink)'
          }}
        >
          {toast}
        </div>
      )}
    </div>
  );
};

export default CmsAdminApp;
