import React, { useState, useEffect, useMemo } from 'react';
import {
  Activity,
  Users,
  Stethoscope,
  Calendar,
  Shield,
  Database,
  Globe,
  Mail,
  Send,
  RefreshCw,
  Search,
  Plus,
  Edit3,
  Trash2,
  KeyRound,
  Lock,
  LogOut,
  Sun,
  Moon,
  X,
  Save,
  CheckCircle2,
  AlertCircle,
  Menu,
  ChevronLeft,
  ChevronRight,
  Server,
  LayoutTemplate,
  Building2
} from 'lucide-react';
import { Doctor, Hospital, User, Appointment, Prescription, CmsSiteContent } from '../types';
import { INITIAL_HOSPITALS, NEPAL_77_DISTRICTS } from '../data/mockData';
import { addActivityLog } from '../data/activityService';
import { BackupsConsoleTabView } from './BackupsConsoleTabView';
import { SitemapConsoleTabView } from './SitemapConsoleTabView';
import { CmsConsoleTabView } from './CmsConsoleTabView';
import { HospitalsConsoleTabView } from './HospitalsConsoleTabView';
import { api, DatabaseStatus, EmailDispatchLog, SecurityAuditLog } from '../services/api';

type ConsoleSection =
  | 'overview'
  | 'cms'
  | 'hospitals'
  | 'accounts'
  | 'doctors'
  | 'appointments'
  | 'security'
  | 'backups'
  | 'seo';

interface DeveloperConsoleViewProps {
  doctors: Doctor[];
  hospitals?: Hospital[];
  users: User[];
  appointments: Appointment[];
  prescriptions: Prescription[];
  isDark: boolean;
  onToggleTheme: () => void;
  onAddDoctor: (doctor: Doctor, initialPin?: string) => void;
  onUpdateDoctor: (doctor: Doctor) => void;
  onDeleteDoctor: (doctorId: string) => void;
  onUpdatePatient: (user: User) => void;
  onUpdateAppointment?: (apt: Appointment) => void;
  onCmsUpdated?: (content: CmsSiteContent) => void;
  onHospitalsChanged?: () => void;
  onLockConsole: () => void;
  onLogout: () => void;
}

const RAIL_ITEMS: Array<{
  id: ConsoleSection;
  label: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Telemetry & Mailer', subtitle: 'Server health & SMTP', icon: Activity },
  { id: 'cms', label: 'Site Content (CMS)', subtitle: 'Banners, copy & FAQs', icon: LayoutTemplate },
  { id: 'hospitals', label: 'Hospitals & 77 Districts', subtitle: 'ICU & directory CRUD', icon: Building2 },
  { id: 'accounts', label: 'Accounts & RBAC', subtitle: 'Users, roles & emails', icon: Users },
  { id: 'doctors', label: 'Doctor Registry', subtitle: 'NMC licenses & PINs', icon: Stethoscope },
  { id: 'appointments', label: 'Appointments & Sync', subtitle: 'Schedule records', icon: Calendar },
  { id: 'security', label: 'Security & Audit', subtitle: 'Auth events & locks', icon: Shield },
  { id: 'backups', label: 'Backups & Recovery', subtitle: 'Snapshots & export', icon: Database },
  { id: 'seo', label: 'SEO & Sitemap', subtitle: 'Crawlers & XML index', icon: Globe }
];

export const DeveloperConsoleView: React.FC<DeveloperConsoleViewProps> = ({
  doctors,
  hospitals = INITIAL_HOSPITALS,
  users,
  appointments,
  prescriptions,
  isDark,
  onToggleTheme,
  onAddDoctor,
  onUpdateDoctor,
  onDeleteDoctor,
  onUpdatePatient,
  onUpdateAppointment,
  onCmsUpdated,
  onHospitalsChanged,
  onLockConsole,
  onLogout
}) => {
  const [activeSection, setActiveSection] = useState<ConsoleSection>('overview');
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [mobileRailOpen, setMobileRailOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [toastMessage, setToastMessage] = useState('');

  // Server Telemetry, Security Logs & Mailer State
  const [dbStatus, setDbStatus] = useState<DatabaseStatus | null>(null);
  const [auditLogs, setAuditLogs] = useState<SecurityAuditLog[]>([]);
  const [auditFilter, setAuditFilter] = useState<'all' | 'info' | 'warning' | 'critical'>('all');
  const [emailLogs, setEmailLogs] = useState<EmailDispatchLog[]>([]);
  const [senderEmail, setSenderEmail] = useState('');
  const [smtpConfigured, setSmtpConfigured] = useState(false);
  const [loadingTelemetry, setLoadingTelemetry] = useState(true);

  // Test Email Dispatch Form
  const [testEmailTarget, setTestEmailTarget] = useState('');
  const [sendingTestEmail, setSendingTestEmail] = useState(false);
  const [testEmailFeedback, setTestEmailFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  // Modals
  const [editingDoctor, setEditingDoctor] = useState<Doctor | null>(null);
  const [editingPatient, setEditingPatient] = useState<User | null>(null);
  const [editingAppointment, setEditingAppointment] = useState<Appointment | null>(null);
  const [showAddDoctorModal, setShowAddDoctorModal] = useState(false);
  const [doctorPendingDelete, setDoctorPendingDelete] = useState<Doctor | null>(null);
  const [doctorPendingPinReset, setDoctorPendingPinReset] = useState<Doctor | null>(null);
  const [adminResetPinValue, setAdminResetPinValue] = useState('');
  const [adminResetPinError, setAdminResetPinError] = useState('');
  const [isResettingDocPin, setIsResettingDocPin] = useState(false);

  // Exclusive In-Console Admin Password Change State
  const [adminCurrentPwd, setAdminCurrentPwd] = useState('');
  const [adminNewPwd, setAdminNewPwd] = useState('');
  const [adminConfirmPwd, setAdminConfirmPwd] = useState('');
  const [updatingAdminPwd, setUpdatingAdminPwd] = useState(false);
  const [adminPwdFeedback, setAdminPwdFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  // New Doctor Form State
  const [newDocName, setNewDocName] = useState('');
  const [newDocNmc, setNewDocNmc] = useState('');
  const [newDocSpecialty, setNewDocSpecialty] = useState('Cardiothoracic Surgery & Cardiology');
  const [newDocHospital, setNewDocHospital] = useState('Shahid Gangalal National Heart Centre');
  const [newDocDegrees, setNewDocDegrees] = useState('MBBS, MD');
  const [newDocFee, setNewDocFee] = useState(1000);
  const [newDocSchedule, setNewDocSchedule] = useState('Sun - Fri (09:00 AM - 03:00 PM)');
  const [newDocPin, setNewDocPin] = useState('');

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(''), 3800);
  };

  const refreshSystemTelemetry = async () => {
    setLoadingTelemetry(true);
    try {
      const [statusRes, logsRes, mailRes] = await Promise.all([
        api.getDatabaseStatus(),
        api.getSecurityAuditLogs(),
        api.getEmailLogs()
      ]);
      if (statusRes) setDbStatus(statusRes);
      setAuditLogs(logsRes);
      if (mailRes.success) {
        setSenderEmail(mailRes.senderEmail);
        setSmtpConfigured(mailRes.smtpConfigured);
        setEmailLogs(mailRes.logs);
      }
    } finally {
      setLoadingTelemetry(false);
    }
  };

  useEffect(() => {
    refreshSystemTelemetry();
  }, []);

  const handleSendTestEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = testEmailTarget.trim();
    if (!target || !target.includes('@')) {
      setTestEmailFeedback({ ok: false, msg: 'Enter a valid Gmail or recipient email address.' });
      return;
    }
    setSendingTestEmail(true);
    setTestEmailFeedback(null);
    try {
      const res = await api.sendAdminTestEmail(target);
      if (res.dispatched) {
        setTestEmailFeedback({
          ok: true,
          msg: `Dispatched test email from ${res.sender || senderEmail} to ${target} (ID: ${res.messageId || 'ok'}).`
        });
        showToast(`Test email sent to ${target}`);
      } else {
        setTestEmailFeedback({
          ok: false,
          msg: res.error || `Logged queued entry (${res.status || 'not_dispatched'}). Set SMTP_PASS in Secrets for live SMTP delivery.`
        });
      }
      await refreshSystemTelemetry();
    } catch (err: any) {
      setTestEmailFeedback({ ok: false, msg: err?.message || 'Test email request failed.' });
    } finally {
      setSendingTestEmail(false);
    }
  };

  const handleSaveDoctorChanges = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingDoctor) return;
    onUpdateDoctor(editingDoctor);
    addActivityLog({
      actorType: 'admin',
      actorName: 'System Administrator',
      action: 'Doctor Record Modified',
      category: 'status',
      details: `Updated clinical parameters for ${editingDoctor.name} (${editingDoctor.nmc_number}).`,
      status: 'completed'
    });
    showToast(`Saved changes for ${editingDoctor.name}`);
    setEditingDoctor(null);
  };

  const handleSavePatientChanges = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPatient) return;
    onUpdatePatient(editingPatient);
    addActivityLog({
      actorType: 'admin',
      actorName: 'System Administrator',
      action: 'Account Record Modified',
      category: 'status',
      targetEmail: editingPatient.email,
      details: `Updated account details for ${editingPatient.full_name} (${editingPatient.username}).`,
      status: 'completed'
    });
    showToast(`Updated account ${editingPatient.full_name}`);
    setEditingPatient(null);
    setTimeout(() => {
      refreshSystemTelemetry();
    }, 600);
  };

  const handleSaveAppointmentChanges = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAppointment) return;
    if (onUpdateAppointment) {
      onUpdateAppointment(editingAppointment);
    }
    showToast(`Updated appointment ${editingAppointment.id}`);
    setEditingAppointment(null);
  };

  const handleOpenPinReset = (doc: Doctor) => {
    setDoctorPendingPinReset(doc);
    setAdminResetPinValue('');
    setAdminResetPinError('');
  };

  const handleConfirmPinReset = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!doctorPendingPinReset) return;
    const newPin = adminResetPinValue.trim();
    if (newPin.length < 4 || newPin.length > 16) {
      setAdminResetPinError('Practitioner PIN must be 4 to 16 characters.');
      return;
    }
    setIsResettingDocPin(true);
    setAdminResetPinError('');
    try {
      const res = await api.doctorResetPin(doctorPendingPinReset.id, newPin);
      if (!res.success) {
        setAdminResetPinError(res.error || 'Failed to update practitioner PIN.');
        return;
      }
      if (res.doctor) {
        onUpdateDoctor(res.doctor);
      }
      showToast(`Practitioner PIN updated for ${doctorPendingPinReset.name}`);
      setDoctorPendingPinReset(null);
      setAdminResetPinValue('');
      refreshSystemTelemetry();
    } catch (err: any) {
      setAdminResetPinError(err?.message || 'Network error resetting practitioner PIN.');
    } finally {
      setIsResettingDocPin(false);
    }
  };

  const handleChangeAdminPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminPwdFeedback(null);
    const cur = adminCurrentPwd.trim();
    const next = adminNewPwd.trim();
    const conf = adminConfirmPwd.trim();
    if (!cur || !next) {
      setAdminPwdFeedback({ ok: false, msg: 'Enter both your current password and a new password.' });
      return;
    }
    if (next.length < 8) {
      setAdminPwdFeedback({ ok: false, msg: 'New administrator password must be at least 8 characters.' });
      return;
    }
    if (next !== conf) {
      setAdminPwdFeedback({ ok: false, msg: 'New password and confirmation do not match.' });
      return;
    }
    setUpdatingAdminPwd(true);
    try {
      const res = await api.changeAdminPassword(cur, next);
      if (res.success) {
        setAdminCurrentPwd('');
        setAdminNewPwd('');
        setAdminConfirmPwd('');
        setAdminPwdFeedback({
          ok: true,
          msg: 'Administrator password updated and persisted permanently across database & cache resets.'
        });
        showToast('Administrator password updated');
        refreshSystemTelemetry();
      } else {
        setAdminPwdFeedback({ ok: false, msg: res.error || 'Failed to update administrator password.' });
      }
    } catch (err: any) {
      setAdminPwdFeedback({ ok: false, msg: err?.message || 'Unable to update administrator password.' });
    } finally {
      setUpdatingAdminPwd(false);
    }
  };

  const handleCreateDoctorSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newDocName.trim() || !newDocNmc.trim()) return;
    if (newDocPin.trim().length < 4) {
      showToast('Initial practitioner PIN must be at least 4 characters.');
      return;
    }
    const matchedHosp = hospitals.find(
      (h) => h.name.toLowerCase() === newDocHospital.trim().toLowerCase()
    );
    const newDoc: Doctor = {
      id: `doc_${Date.now()}`,
      name: newDocName.trim().startsWith('Dr.') ? newDocName.trim() : `Dr. ${newDocName.trim()}`,
      nmc_number: newDocNmc.trim().toUpperCase(),
      specialty: newDocSpecialty.trim(),
      specialty_np: newDocSpecialty.trim(),
      hospital_id: matchedHosp ? matchedHosp.id : 'hosp_001',
      hospital: newDocHospital.trim(),
      degrees: newDocDegrees.trim(),
      experience_years: 10,
      fee_npr: Number(newDocFee) || 1000,
      available: true,
      rating: 5.0,
      reviews_count: 1,
      languages: ['English', 'Nepali'],
      schedule: newDocSchedule.trim(),
      pinConfigured: true
    };
    onAddDoctor(newDoc, newDocPin.trim());
    showToast(`Registered ${newDoc.name} (${newDoc.nmc_number})`);
    setShowAddDoctorModal(false);
    setNewDocName('');
    setNewDocNmc('');
    setNewDocPin('');
    setTimeout(() => refreshSystemTelemetry(), 500);
  };

  const q = searchQuery.trim().toLowerCase();

  const filteredUsers = useMemo(() => {
    if (!q) return users;
    return users.filter(
      (u) =>
        u.full_name.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        (u.email && u.email.toLowerCase().includes(q)) ||
        u.role.toLowerCase().includes(q) ||
        (u.district && u.district.toLowerCase().includes(q))
    );
  }, [users, q]);

  const filteredDoctors = useMemo(() => {
    if (!q) return doctors;
    return doctors.filter(
      (d) =>
        d.name.toLowerCase().includes(q) ||
        d.nmc_number.toLowerCase().includes(q) ||
        d.specialty.toLowerCase().includes(q) ||
        d.hospital.toLowerCase().includes(q)
    );
  }, [doctors, q]);

  const filteredAppointments = useMemo(() => {
    if (!q) return appointments;
    return appointments.filter(
      (a) =>
        a.patient_name.toLowerCase().includes(q) ||
        a.doctor_name.toLowerCase().includes(q) ||
        a.status.toLowerCase().includes(q) ||
        a.date.includes(q)
    );
  }, [appointments, q]);

  const filteredAuditLogs = useMemo(() => {
    return auditLogs.filter((l) => {
      if (auditFilter !== 'all' && l.severity !== auditFilter) return false;
      if (q) {
        return (
          l.event.toLowerCase().includes(q) ||
          l.actor.toLowerCase().includes(q) ||
          l.details.toLowerCase().includes(q) ||
          l.ip.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [auditLogs, auditFilter, q]);

  const activeMeta = RAIL_ITEMS.find((i) => i.id === activeSection) || RAIL_ITEMS[0];

  const renderRailContent = () => (
    <div className="flex flex-col h-full">
      <div className="h-14 px-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between shrink-0">
        {!railCollapsed && (
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-slate-900 dark:bg-teal-600 text-white flex items-center justify-center shrink-0">
              <Server className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
                XENON CMS &amp; ADMIN
              </div>
              <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 truncate">
                CONTENT &amp; OPERATIONS
              </div>
            </div>
          </div>
        )}
        <button
          type="button"
          onClick={() => setRailCollapsed((p) => !p)}
          className="hidden lg:flex w-8 h-8 rounded-lg border border-slate-200 dark:border-slate-800 items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
          aria-label={railCollapsed ? 'Expand navigation' : 'Collapse navigation'}
        >
          {railCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
        </button>
      </div>

      <nav className="flex-1 p-2.5 space-y-1 overflow-y-auto" aria-label="System Console Navigation">
        {RAIL_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveSection(item.id);
                setMobileRailOpen(false);
              }}
              title={railCollapsed ? item.label : undefined}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-colors cursor-pointer ${
                active
                  ? 'bg-slate-900 dark:bg-teal-600 text-white'
                  : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {!railCollapsed && (
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold truncate">{item.label}</div>
                  <div
                    className={`text-[10px] truncate ${
                      active ? 'text-slate-300 dark:text-teal-100' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {item.subtitle}
                  </div>
                </div>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2 shrink-0">
        {!railCollapsed && (
          <div className="px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px]">
            <div className="font-semibold text-slate-700 dark:text-slate-200">Session Policy</div>
            <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
              English Only · Password Per Entry
            </div>
          </div>
        )}
        <button
          type="button"
          onClick={onLockConsole}
          className="w-full h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
        >
          <Lock className="w-3.5 h-3.5 shrink-0" />
          {!railCollapsed && <span>Lock Console</span>}
        </button>
        <button
          type="button"
          onClick={onLogout}
          className="w-full h-9 px-3 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5 shrink-0" />
          {!railCollapsed && <span>Sign Out to Portal</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div
      className="min-h-screen w-full flex bg-slate-50 dark:bg-[#070B12] text-slate-900 dark:text-slate-100"
      style={{ fontFamily: "'Plus Jakarta Sans', 'DM Sans', system-ui, sans-serif" }}
    >
      {/* Desktop Left System Rail */}
      <aside
        className={`hidden lg:flex flex-col shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111E] transition-all duration-200 ${
          railCollapsed ? 'w-16' : 'w-64'
        }`}
      >
        {renderRailContent()}
      </aside>

      {/* Mobile Slide-Over System Rail */}
      {mobileRailOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-black/60" onClick={() => setMobileRailOpen(false)} />
          <aside className="relative z-10 w-64 max-w-[80vw] h-full bg-white dark:bg-[#0B111E] border-r border-slate-200 dark:border-slate-800 flex flex-col">
            {renderRailContent()}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0 min-h-screen">
        {/* Top System Operations Header */}
        <header className="h-14 px-4 sm:px-6 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B111E] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileRailOpen(true)}
              className="lg:hidden h-9 w-9 rounded-lg border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-700 dark:text-slate-200 cursor-pointer"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white truncate">
                <span className="text-slate-400 font-mono text-[11px] hidden sm:inline">SYS /</span>
                <span>{activeMeta.label}</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative hidden md:block w-60">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter records, logs, email..."
                className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            <button
              type="button"
              onClick={refreshSystemTelemetry}
              disabled={loadingTelemetry}
              className="h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingTelemetry ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh</span>
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              className="h-9 w-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer"
              aria-label="Toggle color mode"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={onLockConsole}
              className="lg:hidden h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Lock</span>
            </button>
          </div>
        </header>

        {/* Main Workspace Canvas */}
        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto space-y-5 overflow-x-hidden">
          {/* Mobile Search Input */}
          <div className="relative md:hidden">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter records, logs, email..."
              className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
          </div>

          {/* SECTION 1: SYSTEM TELEMETRY & GMAIL DISPATCH ENGINE */}
          {activeSection === 'overview' && (
            <div className="space-y-5">
              {/* 4-Column Server KPIs */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="p-4 rounded-xl bg-white dark:bg-[#0D1422] border border-slate-200 dark:border-slate-800">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Registered Accounts
                  </div>
                  <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                    {dbStatus?.usersCount ?? users.length}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                    {dbStatus?.engine || 'ACID File Storage'}
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-white dark:bg-[#0D1422] border border-slate-200 dark:border-slate-800">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Practitioners &amp; Hospitals
                  </div>
                  <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                    {dbStatus?.doctorsCount ?? doctors.length}
                    <span className="text-sm font-normal text-slate-400 ml-2">
                      / {dbStatus?.hospitalsCount ?? 8} hosp
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                    NMC Verified Registry
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-white dark:bg-[#0D1422] border border-slate-200 dark:border-slate-800">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Appointments &amp; Rx
                  </div>
                  <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                    {dbStatus?.appointmentsCount ?? appointments.length}
                    <span className="text-sm font-normal text-slate-400 ml-2">
                      / {prescriptions.length} rx
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                    {dbStatus?.totalVitalsPoints ?? 0} vitals points
                  </div>
                </div>

                <div className="p-4 rounded-xl bg-white dark:bg-[#0D1422] border border-slate-200 dark:border-slate-800">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Audit Events Logged
                  </div>
                  <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                    {dbStatus?.securityLogsCount ?? auditLogs.length}
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                    {emailLogs.length} outbound emails
                  </div>
                </div>
              </div>

              {/* Automated Gmail Dispatch Engine (aaravpr2011.alt@gmail.com) */}
              <div className="rounded-xl bg-white dark:bg-[#0D1422] border border-slate-200 dark:border-slate-800 overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Mail className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                      <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                        Automated Gmail Dispatch Engine
                      </h2>
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-mono font-semibold border ${
                          smtpConfigured
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                            : 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800'
                        }`}
                      >
                        {smtpConfigured ? 'SMTP Active' : 'Requires SMTP_PASS Secret'}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Outbound sender: <span className="font-mono text-slate-800 dark:text-slate-200">{senderEmail}</span> · Triggered automatically when users add/link Gmail, sign in with Google, register, request OTP, or confirm appointments.
                    </p>
                  </div>
                </div>

                <div className="p-5 space-y-4">
                  <form onSubmit={handleSendTestEmail} className="flex flex-col sm:flex-row gap-2.5">
                    <input
                      type="email"
                      required
                      value={testEmailTarget}
                      onChange={(e) => setTestEmailTarget(e.target.value)}
                      placeholder="Enter recipient Gmail to verify live dispatch (e.g. user@gmail.com)"
                      className="flex-1 h-10 px-3.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-600"
                    />
                    <button
                      type="submit"
                      disabled={sendingTestEmail}
                      className="h-10 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-700 text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{sendingTestEmail ? 'Dispatching...' : 'Send Diagnostic Email'}</span>
                    </button>
                  </form>

                  {testEmailFeedback && (
                    <div
                      className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
                        testEmailFeedback.ok
                          ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                          : 'bg-amber-50 dark:bg-amber-950/50 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200'
                      }`}
                    >
                      {testEmailFeedback.ok ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                      ) : (
                        <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                      )}
                      <span>{testEmailFeedback.msg}</span>
                    </div>
                  )}

                  {/* Dispatch Audit Table */}
                  <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          <th className="py-2.5 px-3">Timestamp</th>
                          <th className="py-2.5 px-3">Recipient</th>
                          <th className="py-2.5 px-3">Category</th>
                          <th className="py-2.5 px-3">Provider</th>
                          <th className="py-2.5 px-3">Status</th>
                          <th className="py-2.5 px-3">Detail</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                        {emailLogs.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-6 text-center text-slate-500 dark:text-slate-400">
                              No outbound email events recorded yet.
                            </td>
                          </tr>
                        ) : (
                          emailLogs.slice(0, 12).map((entry) => (
                            <tr key={entry.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                              <td className="py-2 px-3 font-mono tabular-nums text-[11px] text-slate-500 whitespace-nowrap">
                                {new Date(entry.timestamp).toLocaleString()}
                              </td>
                              <td className="py-2 px-3 font-mono text-slate-900 dark:text-slate-100">
                                {entry.to}
                              </td>
                              <td className="py-2 px-3 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                                {entry.category}
                              </td>
                              <td className="py-2 px-3 font-mono text-[11px] text-slate-500">
                                {entry.provider}
                              </td>
                              <td className="py-2 px-3">
                                <span
                                  className={`inline-block px-2 py-0.5 rounded text-[10px] font-mono font-semibold ${
                                    entry.status === 'sent'
                                      ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                                      : entry.status === 'queued_missing_smtp_pass'
                                      ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                                      : 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                                  }`}
                                >
                                  {entry.status}
                                </span>
                              </td>
                              <td className="py-2 px-3 text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-xs">
                                {entry.error || entry.messageId || entry.subject}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              {/* Cryptographic Security Controls Summary */}
              <div className="p-5 rounded-xl bg-white dark:bg-[#0D1422] border border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Password Hashing</div>
                  <div className="mt-1 font-mono font-semibold text-slate-900 dark:text-white">
                    {dbStatus?.security?.password_encryption || 'PBKDF2-HMAC-SHA512 (310k)'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Session Tokens</div>
                  <div className="mt-1 font-mono font-semibold text-slate-900 dark:text-white">
                    {dbStatus?.security?.session_tokens || 'HMAC-SHA256 In-Memory Bearer'}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Admin Console Lock</div>
                  <div className="mt-1 font-mono font-semibold text-slate-900 dark:text-white">
                    Password Required Every Entry
                  </div>
                </div>
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Google OAuth Verify</div>
                  <div className="mt-1 font-mono font-semibold text-slate-900 dark:text-white">
                    RS256 x509 Signature + Aud Check
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* SECTION 2: ACCOUNTS & RBAC */}
          {activeSection === 'accounts' && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-white dark:bg-[#0D1422] border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Accounts &amp; Role Access Registry ({filteredUsers.length})
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Adding or updating a user email triggers automated confirmation from <span className="font-mono">{senderEmail}</span>.
                  </p>
                </div>
              </div>

              <div className="overflow-x-auto rounded-xl bg-white dark:bg-[#0D1422] border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-4">Account &amp; ID</th>
                      <th className="py-3 px-4">Role</th>
                      <th className="py-3 px-4">Email / Gmail</th>
                      <th className="py-3 px-4">Phone &amp; District</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {filteredUsers.map((u) => (
                      <tr key={u.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900 dark:text-white">{u.full_name}</div>
                          <div className="text-[11px] font-mono text-slate-500">
                            @{u.username} · {u.id}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <span className="inline-block px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-mono text-[11px]">
                            {u.role}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300">
                          {u.email || '—'}
                        </td>
                        <td className="py-3 px-4 text-slate-600 dark:text-slate-300">
                          <div className="font-mono text-[11px]">{u.phone || '—'}</div>
                          <div className="text-[11px] text-slate-500">{u.district || 'Kathmandu'}</div>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            type="button"
                            onClick={() => setEditingPatient(u)}
                            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Edit</span>
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* SECTION 3: DOCTOR REGISTRY */}
          {activeSection === 'doctors' && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-white dark:bg-[#0D1422] border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    NMC Practitioner Registry ({filteredDoctors.length})
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Manage licensed specialists, availability flags, fees, and hashed workspace PINs.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAddDoctorModal(true)}
                  className="h-9 px-3.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0 self-start sm:self-auto"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Doctor</span>
                </button>
              </div>

              <div className="overflow-x-auto rounded-xl bg-white dark:bg-[#0D1422] border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-4">Practitioner &amp; NMC</th>
                      <th className="py-3 px-4">Specialty &amp; Hospital</th>
                      <th className="py-3 px-4">Fee (NPR)</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {filteredDoctors.map((doc) => (
                      <tr key={doc.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900 dark:text-white">{doc.name}</div>
                          <div className="text-[11px] font-mono text-teal-700 dark:text-teal-400">{doc.nmc_number}</div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="text-slate-900 dark:text-slate-100">{doc.specialty}</div>
                          <div className="text-[11px] text-slate-500">{doc.hospital}</div>
                        </td>
                        <td className="py-3 px-4 font-mono tabular-nums font-semibold">
                          NPR {doc.fee_npr}
                        </td>
                        <td className="py-3 px-4">
                          <button
                            type="button"
                            onClick={() => {
                              const updated = { ...doc, available: !doc.available };
                              onUpdateDoctor(updated);
                              showToast(`${doc.name} set to ${updated.available ? 'Available' : 'Busy'}`);
                            }}
                            className={`px-2.5 py-1 rounded text-[11px] font-semibold border cursor-pointer ${
                              doc.available
                                ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            {doc.available ? 'Available' : 'Busy'}
                          </button>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenPinReset(doc)}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <KeyRound className="w-3 h-3" />
                              <span>Set PIN</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingDoctor(doc)}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3" />
                              <span>Edit</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setDoctorPendingDelete(doc)}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                              aria-label={`Remove ${doc.name}`}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* SECTION 4: APPOINTMENTS & SYNC */}
          {activeSection === 'appointments' && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-white dark:bg-[#0D1422] border border-slate-200 dark:border-slate-800">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Consultation Records &amp; Sync ({filteredAppointments.length})
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Server-persisted booking records across online video rooms and hospital OPD visits.
                </p>
              </div>

              <div className="overflow-x-auto rounded-xl bg-white dark:bg-[#0D1422] border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <th className="py-3 px-4">Patient</th>
                      <th className="py-3 px-4">Doctor</th>
                      <th className="py-3 px-4">Schedule</th>
                      <th className="py-3 px-4">Mode</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {filteredAppointments.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-slate-500 dark:text-slate-400">
                          No matching appointments found.
                        </td>
                      </tr>
                    ) : (
                      filteredAppointments.map((apt) => (
                        <tr key={apt.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">
                            {apt.patient_name}
                          </td>
                          <td className="py-3 px-4 text-slate-700 dark:text-slate-300">
                            {apt.doctor_name}
                          </td>
                          <td className="py-3 px-4 font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300">
                            {apt.date} · {apt.time}
                          </td>
                          <td className="py-3 px-4 text-slate-500">{apt.type}</td>
                          <td className="py-3 px-4">
                            <select
                              aria-label={`Status for ${apt.patient_name}`}
                              value={apt.status}
                              onChange={(e) => {
                                if (onUpdateAppointment) {
                                  const updated: Appointment = {
                                    ...apt,
                                    status: e.target.value as Appointment['status']
                                  };
                                  onUpdateAppointment(updated);
                                  showToast(`Appointment status updated to ${updated.status}`);
                                }
                              }}
                              className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold cursor-pointer"
                            >
                              <option value="Confirmed">Confirmed</option>
                              <option value="Completed">Completed</option>
                              <option value="Cancelled">Cancelled</option>
                            </select>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <button
                              type="button"
                              onClick={() => setEditingAppointment(apt)}
                              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3" />
                              <span>Edit</span>
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* SECTION 5: SECURITY & AUDIT LOGS */}
          {activeSection === 'security' && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-white dark:bg-[#0D1422] border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Server Security Audit Log ({filteredAuditLogs.length})
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Immutable event stream covering admin unlocks, Google verification, lockouts, and profile updates.
                  </p>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(['all', 'info', 'warning', 'critical'] as const).map((sev) => (
                    <button
                      key={sev}
                      type="button"
                      onClick={() => setAuditFilter(sev)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold capitalize cursor-pointer border ${
                        auditFilter === sev
                          ? 'bg-slate-900 dark:bg-teal-600 text-white border-transparent'
                          : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      {sev}
                    </button>
                  ))}
                </div>
              </div>

              {/* Exclusive In-Console Administrator Password Management */}
              <div className="p-5 rounded-xl bg-white dark:bg-[#0D1422] border border-slate-200 dark:border-slate-800 space-y-3.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <KeyRound className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                        Administrator Password Management
                      </h3>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      Changes can only be made inside this console and are persisted permanently across cache or database resets.
                    </p>
                  </div>
                </div>

                {adminPwdFeedback && (
                  <div
                    className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
                      adminPwdFeedback.ok
                        ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                        : 'bg-red-50 dark:bg-red-950/50 border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-300'
                    }`}
                  >
                    {adminPwdFeedback.ok ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <span>{adminPwdFeedback.msg}</span>
                  </div>
                )}

                <form onSubmit={handleChangeAdminPassword} className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs">
                  <input
                    type="password"
                    required
                    value={adminCurrentPwd}
                    onChange={(e) => setAdminCurrentPwd(e.target.value)}
                    placeholder="Current password"
                    className="h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white font-mono"
                  />
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={adminNewPwd}
                    onChange={(e) => setAdminNewPwd(e.target.value)}
                    placeholder="New password (min 8 chars)"
                    className="h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white font-mono"
                  />
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={adminConfirmPwd}
                    onChange={(e) => setAdminConfirmPwd(e.target.value)}
                    placeholder="Confirm new password"
                    className="h-10 px-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-900 dark:text-white font-mono"
                  />
                  <button
                    type="submit"
                    disabled={updatingAdminPwd}
                    className="h-10 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-700 text-white font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{updatingAdminPwd ? 'Updating...' : 'Update Password'}</span>
                  </button>
                </form>
              </div>

              <div className="overflow-x-auto rounded-xl bg-white dark:bg-[#0D1422] border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-900/70 border-b border-slate-200 dark:border-slate-800 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <th className="py-2.5 px-4">Timestamp</th>
                      <th className="py-2.5 px-3">Event</th>
                      <th className="py-2.5 px-3">Severity</th>
                      <th className="py-2.5 px-3">Actor</th>
                      <th className="py-2.5 px-3">Source IP</th>
                      <th className="py-2.5 px-4">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                    {filteredAuditLogs.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 text-center text-slate-500 dark:text-slate-400">
                          No audit events match the active filter.
                        </td>
                      </tr>
                    ) : (
                      filteredAuditLogs.map((log) => (
                        <tr key={log.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30">
                          <td className="py-2.5 px-4 font-mono tabular-nums text-[11px] text-slate-500 whitespace-nowrap">
                            {new Date(log.timestamp).toLocaleString()}
                          </td>
                          <td className="py-2.5 px-3 font-mono font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                            {log.event}
                          </td>
                          <td className="py-2.5 px-3">
                            <span
                              className={`inline-block px-2 py-0.5 rounded text-[10px] font-mono font-semibold uppercase ${
                                log.severity === 'critical'
                                  ? 'bg-red-50 dark:bg-red-950/60 text-red-700 dark:text-red-300'
                                  : log.severity === 'warning'
                                  ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              {log.severity}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                            {log.actor}
                          </td>
                          <td className="py-2.5 px-3 font-mono tabular-nums text-[11px] text-slate-500">
                            {log.ip}
                          </td>
                          <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300">
                            {log.details}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* SECTION 2: SITE CONTENT (CMS) */}
          {activeSection === 'cms' && (
            <CmsConsoleTabView showToast={showToast} onCmsUpdated={onCmsUpdated} />
          )}

          {/* SECTION 3: HOSPITALS & 77 DISTRICTS */}
          {activeSection === 'hospitals' && (
            <HospitalsConsoleTabView
              hospitals={hospitals}
              searchQuery={searchQuery}
              showToast={showToast}
              onHospitalsChanged={onHospitalsChanged}
            />
          )}

          {/* SECTION 6: BACKUPS & RECOVERY */}
          {activeSection === 'backups' && <BackupsConsoleTabView showToast={showToast} />}

          {/* SECTION 7: SEO & SITEMAP */}
          {activeSection === 'seo' && <SitemapConsoleTabView showToast={showToast} />}
        </main>
      </div>

      {/* MODAL: EDIT DOCTOR */}
      {editingDoctor && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-xl bg-white dark:bg-[#0D1422] border border-slate-200 dark:border-slate-800 p-5 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-bold">Edit Doctor Profile</h3>
              <button type="button" onClick={() => setEditingDoctor(null)} className="p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveDoctorChanges} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={editingDoctor.name}
                  onChange={(e) => setEditingDoctor({ ...editingDoctor, name: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">NMC License</label>
                  <input
                    type="text"
                    required
                    value={editingDoctor.nmc_number}
                    onChange={(e) => setEditingDoctor({ ...editingDoctor, nmc_number: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Fee (NPR)</label>
                  <input
                    type="number"
                    value={editingDoctor.fee_npr}
                    onChange={(e) => setEditingDoctor({ ...editingDoctor, fee_npr: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">Specialty</label>
                <input
                  type="text"
                  required
                  value={editingDoctor.specialty}
                  onChange={(e) => setEditingDoctor({ ...editingDoctor, specialty: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Hospital (All 77 Districts Supported)</label>
                <input
                  type="text"
                  list="xenon-admin-hospitals-list"
                  required
                  value={editingDoctor.hospital}
                  onChange={(e) => {
                    const nameVal = e.target.value;
                    const matched = hospitals.find((h) => h.name.toLowerCase() === nameVal.trim().toLowerCase());
                    setEditingDoctor({
                      ...editingDoctor,
                      hospital: nameVal,
                      hospital_id: matched ? matched.id : editingDoctor.hospital_id
                    });
                  }}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">OPD Schedule</label>
                <input
                  type="text"
                  value={editingDoctor.schedule}
                  onChange={(e) => setEditingDoctor({ ...editingDoctor, schedule: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button type="button" onClick={() => setEditingDoctor(null)} className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-teal-600 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer">
                  <Save className="w-3.5 h-3.5" />
                  <span>Save Changes</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDIT ACCOUNT / GMAIL */}
      {editingPatient && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-xl bg-white dark:bg-[#0D1422] border border-slate-200 dark:border-slate-800 p-5 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-bold">Edit Account ({editingPatient.username})</h3>
              <button type="button" onClick={() => setEditingPatient(null)} className="p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSavePatientChanges} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={editingPatient.full_name}
                  onChange={(e) => setEditingPatient({ ...editingPatient, full_name: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Email / Gmail Address</label>
                  <input
                    type="email"
                    value={editingPatient.email || ''}
                    onChange={(e) => setEditingPatient({ ...editingPatient, email: e.target.value })}
                    placeholder="user@gmail.com"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Phone</label>
                  <input
                    type="text"
                    value={editingPatient.phone || ''}
                    onChange={(e) => setEditingPatient({ ...editingPatient, phone: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">District (77 Nepal Districts)</label>
                  <input
                    type="text"
                    list="xenon-admin-districts-list"
                    value={editingPatient.district || 'Kathmandu'}
                    onChange={(e) => setEditingPatient({ ...editingPatient, district: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Emergency SOS Phone</label>
                  <input
                    type="text"
                    value={editingPatient.emergency_contact || ''}
                    onChange={(e) => setEditingPatient({ ...editingPatient, emergency_contact: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono"
                  />
                </div>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Updating to a new Gmail automatically sends a confirmation notice from {senderEmail}.
              </p>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button type="button" onClick={() => setEditingPatient(null)} className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-teal-600 text-white font-bold inline-flex items-center gap-1.5 cursor-pointer">
                  <Save className="w-3.5 h-3.5" />
                  <span>Save Account</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: EDIT APPOINTMENT */}
      {editingAppointment && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-xl bg-white dark:bg-[#0D1422] border border-slate-200 dark:border-slate-800 p-5 shadow-2xl">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-bold">Edit Appointment ({editingAppointment.id})</h3>
              <button type="button" onClick={() => setEditingAppointment(null)} className="p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleSaveAppointmentChanges} className="mt-4 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Date</label>
                  <input
                    type="date"
                    required
                    value={editingAppointment.date}
                    onChange={(e) => setEditingAppointment({ ...editingAppointment, date: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Time</label>
                  <input
                    type="text"
                    required
                    value={editingAppointment.time}
                    onChange={(e) => setEditingAppointment({ ...editingAppointment, time: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Type</label>
                  <select
                    value={editingAppointment.type}
                    onChange={(e) => setEditingAppointment({ ...editingAppointment, type: e.target.value as Appointment['type'] })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  >
                    <option value="Video Consultation">Video Consultation</option>
                    <option value="In-Person Hospital Visit">In-Person Hospital Visit</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold mb-1">Status</label>
                  <select
                    value={editingAppointment.status}
                    onChange={(e) => setEditingAppointment({ ...editingAppointment, status: e.target.value as Appointment['status'] })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  >
                    <option value="Confirmed">Confirmed</option>
                    <option value="Completed">Completed</option>
                    <option value="Cancelled">Cancelled</option>
                  </select>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button type="button" onClick={() => setEditingAppointment(null)} className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-teal-600 text-white font-bold cursor-pointer">
                  Save Appointment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: ADD NEW DOCTOR */}
      {showAddDoctorModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-xl bg-white dark:bg-[#0D1422] border border-slate-200 dark:border-slate-800 p-5 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-bold">Onboard NMC Licensed Practitioner</h3>
              <button type="button" onClick={() => setShowAddDoctorModal(false)} className="p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateDoctorSubmit} className="mt-4 space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Doctor Full Name *</label>
                <input
                  type="text"
                  required
                  placeholder="Dr. Roshan Thapa"
                  value={newDocName}
                  onChange={(e) => setNewDocName(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">NMC License *</label>
                  <input
                    type="text"
                    required
                    placeholder="NMC-8890"
                    value={newDocNmc}
                    onChange={(e) => setNewDocNmc(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Initial Workspace PIN *</label>
                  <input
                    type="password"
                    required
                    minLength={4}
                    maxLength={16}
                    placeholder="Min 4 chars"
                    value={newDocPin}
                    onChange={(e) => setNewDocPin(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">Specialty *</label>
                <input
                  type="text"
                  required
                  value={newDocSpecialty}
                  onChange={(e) => setNewDocSpecialty(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Hospital * (All 77 District Hospitals Included)</label>
                <input
                  type="text"
                  list="xenon-admin-hospitals-list"
                  required
                  placeholder="Type or select any of 97 hospitals / 77 district hospitals"
                  value={newDocHospital}
                  onChange={(e) => setNewDocHospital(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Degrees</label>
                  <input
                    type="text"
                    value={newDocDegrees}
                    onChange={(e) => setNewDocDegrees(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Fee (NPR)</label>
                  <input
                    type="number"
                    value={newDocFee}
                    onChange={(e) => setNewDocFee(Number(e.target.value))}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button type="button" onClick={() => setShowAddDoctorModal(false)} className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-teal-600 text-white font-bold cursor-pointer">
                  Create Doctor
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: REMOVE DOCTOR CONFIRMATION */}
      {doctorPendingDelete && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-xl bg-white dark:bg-[#0D1422] border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-4 text-xs">
            <h3 className="text-sm font-bold">Remove Practitioner</h3>
            <p className="text-slate-600 dark:text-slate-300">
              Remove <strong>{doctorPendingDelete.name}</strong> ({doctorPendingDelete.nmc_number}) from the active clinical directory?
            </p>
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button type="button" onClick={() => setDoctorPendingDelete(null)} className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer">
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = doctorPendingDelete;
                  setDoctorPendingDelete(null);
                  onDeleteDoctor(target.id);
                  showToast(`Removed ${target.name}`);
                }}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white font-bold cursor-pointer"
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: ADMIN RESET DOCTOR PIN */}
      {doctorPendingPinReset && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-xl bg-white dark:bg-[#0D1422] border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-3 text-xs">
            <h3 className="text-sm font-bold">Assign Practitioner PIN</h3>
            <p className="text-slate-600 dark:text-slate-300">
              Set a new 4–16 character workspace PIN for <strong>{doctorPendingPinReset.name}</strong> ({doctorPendingPinReset.nmc_number}).
            </p>
            <form onSubmit={handleConfirmPinReset} className="space-y-3">
              <input
                type="password"
                required
                minLength={4}
                maxLength={16}
                autoFocus
                value={adminResetPinValue}
                onChange={(e) => setAdminResetPinValue(e.target.value)}
                placeholder="New workspace PIN"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-mono text-center"
              />
              {adminResetPinError && <p className="text-red-600 dark:text-red-400 font-semibold">{adminResetPinError}</p>}
              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                <button type="button" onClick={() => setDoctorPendingPinReset(null)} className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 font-semibold cursor-pointer">
                  Cancel
                </button>
                <button type="submit" disabled={isResettingDocPin} className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-teal-600 text-white font-bold cursor-pointer disabled:opacity-50">
                  {isResettingDocPin ? 'Saving...' : 'Save PIN'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <datalist id="xenon-admin-hospitals-list">
        {hospitals.map((h) => (
          <option key={h.id} value={h.name}>
            {h.district} · {h.type}
          </option>
        ))}
      </datalist>

      <datalist id="xenon-admin-districts-list">
        {NEPAL_77_DISTRICTS.map((d) => (
          <option key={d.id} value={d.name}>
            {d.province} · {d.hospitalName}
          </option>
        ))}
      </datalist>

      {toastMessage && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-3 rounded-lg bg-slate-900 dark:bg-slate-800 text-white border border-slate-700 text-xs font-semibold shadow-xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
};
