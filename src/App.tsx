/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, Suspense } from 'react';
import { ShieldCheck, CheckCircle2, AlertCircle, X } from 'lucide-react';
import { Navbar } from './components/Navbar';
import { Sidebar } from './components/Sidebar';
import { DashboardView } from './components/DashboardView';
import { DoctorDashboardView } from './components/DoctorDashboardView';
import { DoctorPortalView } from './components/DoctorPortalView';
import { DoctorsView } from './components/DoctorsView';
import { HospitalsView } from './components/HospitalsView';
import { PatientRecordsView } from './components/PatientRecordsView';
import { EmergencyView } from './components/EmergencyView';
import { XenonAiView } from './components/XenonAiView';
import { LocationMedevacView } from './components/LocationMedevacView';
import { LabReportsView } from './components/LabReportsView';
import { OfflineGuideView } from './components/OfflineGuideView';
import { BookModal } from './components/BookModal';
import { ChatModal } from './components/ChatModal';
import { IssueRxModal } from './components/IssueRxModal';
import { VideoRoomModal } from './components/VideoRoomModal';
import { AuthModal } from './components/AuthModal';
import { WorkspaceIntegrationsModal } from './components/WorkspaceIntegrationsModal';
import { MobileBottomNav } from './components/MobileBottomNav';
import { motion, AnimatePresence } from 'framer-motion';
import { initBackgroundSync } from './services/syncService';
import { api, type SiteLockdownNotice } from './services/api';
import { logout as firebaseLogout } from './lib/firebase';
import {
  INITIAL_DOCTORS,
  INITIAL_HOSPITALS,
  INITIAL_APPOINTMENTS,
  INITIAL_PRESCRIPTIONS,
  INITIAL_EMERGENCY_CONTACTS,
  INITIAL_USERS,
  INITIAL_LAB_REPORTS
} from './data/mockData';
import { Doctor, Hospital, Appointment, Prescription, Language, User, LabReport, CmsSiteContent } from './types';
import { parseCurrentUrl, syncUrlWithState } from './utils/urlRouting';
import { canPersistClientPhi, clearAllClientPhiStorage } from './utils/clientVaultCrypto';

const CmsAdminApp = React.lazy(() => import('./cms/CmsAdminApp'));

const GUEST_USER: User = {
  id: 'guest',
  username: 'guest',
  role: 'patient',
  full_name: 'Guest Patient',
  phone: '',
  email: '',
  blood_group: 'O+',
  age: 0,
  gender: 'Other',
  district: 'Kathmandu',
  emergency_contact: '',
  allergies: []
};

// Auto-complete appointments whose date has passed
function syncAppointmentStatuses(apts: Appointment[]): Appointment[] {
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  return apts.map((apt) => {
    if (apt.status === 'Cancelled' || apt.status === 'Completed') {
      return apt;
    }
    // If appointment date is strictly before today's date string (YYYY-MM-DD), mark completed
    if (apt.date && apt.date < todayStr) {
      return { ...apt, status: 'Completed' as const };
    }
    return apt;
  });
}

export default function App() {
  // Parse dynamic URL parameters and path on initial load
  const initialUrl = useMemo(() => parseCurrentUrl(), []);

  const [currentUser, setCurrentUser] = useState<User | null>(() => {
    // Only restore cached profile if an active in-memory Bearer token exists and shared-device mode is off
    if (!api.getAuthToken() || !canPersistClientPhi()) {
      try {
        localStorage.removeItem('telemed_current_user');
        localStorage.removeItem('xenon_logged_doctor_id');
      } catch {}
      return null;
    }
    try {
      const saved = localStorage.getItem('telemed_current_user');
      if (saved) {
        const parsed = JSON.parse(saved) as User;
        return parsed;
      }
    } catch (e) {
      console.warn('Failed to parse cached current user', e);
    }
    return null;
  });

  const [currentTab, setCurrentTab] = useState<string>(() => {
    if (initialUrl.tab) {
      return initialUrl.tab;
    }
    if (currentUser?.role === 'patient') {
      return 'dashboard';
    }
    return 'xenon';
  });
  const [language, setLanguage] = useState<Language>(() =>
    initialUrl.tab === 'cmsAdmin' || initialUrl.tab === 'notFound' ? 'en' : initialUrl.lang || 'en'
  );
  const [isDark, setIsDark] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('xenon_theme');
      if (saved) return saved === 'dark';
    } catch {}
    return false; // Default to pristine light mode
  });

  // Universal Auto-Backup Interceptor: Intercepts database and telemetry saves when offline PHI storage is enabled
  useEffect(() => {
    try {
      const originalSetItem = localStorage.setItem;
      let backupTimeout: any = null;

      localStorage.setItem = function(key, value) {
        originalSetItem.apply(this, arguments as any);

        if (!canPersistClientPhi()) {
          return;
        }

        if (
          key.startsWith('telemed_') ||
          key.startsWith('xenon_')
        ) {
          if (
            key !== 'xenon_auto_backups_history' &&
            key !== 'xenon_theme' &&
            key !== 'xenon_shared_device' &&
            key !== 'telemed_current_user' &&
            key !== 'telemed_site_operated' &&
            key !== 'xenon_logged_doctor_id'
          ) {
            if (backupTimeout) clearTimeout(backupTimeout);
            backupTimeout = setTimeout(() => {
              if (!canPersistClientPhi()) return;
              import('./services/backupService').then(({ captureBackupSnapshot }) => {
                captureBackupSnapshot('Auto-Save', `System snapshot secured after saving "${key}"`);
              });
            }, 1000);
          }
        }
      };

      return () => {
        localStorage.setItem = originalSetItem;
        if (backupTimeout) clearTimeout(backupTimeout);
      };
    } catch (e) {
      console.warn('Failed to install auto-backup interceptor', e);
    }
  }, []);

  // Sync theme with document element
  useEffect(() => {
    if (isDark) {
      document.documentElement.classList.add('dark');
      try {
        localStorage.setItem('xenon_theme', 'dark');
      } catch {}
    } else {
      document.documentElement.classList.remove('dark');
      try {
        localStorage.setItem('xenon_theme', 'light');
      } catch {}
    }
  }, [isDark]);

  // Core Data Collections (Stateful with localStorage persistence when shared-device mode is off)
  const [users, setUsers] = useState<User[]>(() => {
    if (!canPersistClientPhi()) {
      return INITIAL_USERS;
    }
    try {
      const saved = localStorage.getItem('xenon_users') || localStorage.getItem('telemed_users');
      if (saved) {
        const parsed = JSON.parse(saved) as User[];
        // Filter out legacy demo/retired accounts and never cache admin accounts locally
        const cleaned = parsed.filter(
          (u) =>
            (u.role as string) !== 'developer' &&
            u.username !== 'developer' &&
            u.username !== 'patient_bina' &&
            u.full_name !== 'Bina Pokharel' &&
            u.full_name !== 'Bina Pokhrel' &&
            u.username !== 'user_patient_demo' &&
            u.full_name !== 'Ram Sharan Parajuli'
        );
        localStorage.setItem('xenon_users', JSON.stringify(cleaned));
        return cleaned;
      }
    } catch (e) {
      console.warn('Failed to parse cached users', e);
    }
    return INITIAL_USERS;
  });

  const [hospitals, setHospitals] = useState<Hospital[]>(() => {
    try {
      const cached = localStorage.getItem('xenon_hospitals');
      if (cached) {
        const parsed = JSON.parse(cached) as Hospital[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          const seen = new Set(parsed.map((h) => h.id));
          return [...parsed, ...INITIAL_HOSPITALS.filter((h) => !seen.has(h.id))];
        }
      }
    } catch {}
    return INITIAL_HOSPITALS;
  });

  const [cmsContent, setCmsContent] = useState<CmsSiteContent | null>(() => {
    try {
      const cached = localStorage.getItem('xenon_cms_content');
      if (cached) return JSON.parse(cached) as CmsSiteContent;
    } catch {}
    return null;
  });
  const [bannerDismissed, setBannerDismissed] = useState(false);
  const [siteLockdown, setSiteLockdown] = useState<SiteLockdownNotice | null>(null);

  // Sync public directories & live CMS content on mount
  useEffect(() => {
    api.getHospitals().then((dbHospitals) => {
      if (Array.isArray(dbHospitals) && dbHospitals.length > 0) {
        setHospitals(dbHospitals);
        try {
          localStorage.setItem('xenon_hospitals', JSON.stringify(dbHospitals));
        } catch {}
      }
    });

    api.getDoctors().then((dbDoctors) => {
      if (Array.isArray(dbDoctors) && dbDoctors.length > 0) {
        setDoctors(dbDoctors);
      }
    });

    api.getCmsContent().then((res) => {
      if (res.success && res.content) {
        setCmsContent(res.content);
      }
      if (res.siteLockdown) {
        setSiteLockdown(res.siteLockdown);
      }
    });

    const handleExternalHospitalsUpdate = () => {
      api.getHospitals().then((dbHospitals) => {
        if (Array.isArray(dbHospitals) && dbHospitals.length > 0) {
          setHospitals(dbHospitals);
        }
      });
    };

    const handleExternalCmsUpdate = () => {
      api.getCmsContent().then((res) => {
        if (res.success && res.content) {
          setCmsContent(res.content);
          setBannerDismissed(false);
        }
        if (res.siteLockdown) {
          setSiteLockdown(res.siteLockdown);
        }
      });
    };

    const handleSiteLockdown = (evt: Event) => {
      const detail = (evt as CustomEvent<SiteLockdownNotice>).detail;
      if (detail) {
        setSiteLockdown(detail);
      }
    };

    window.addEventListener('xenon-hospitals-updated', handleExternalHospitalsUpdate);
    window.addEventListener('xenon-cms-updated', handleExternalCmsUpdate);
    window.addEventListener('xenon-site-lockdown', handleSiteLockdown);
    return () => {
      window.removeEventListener('xenon-hospitals-updated', handleExternalHospitalsUpdate);
      window.removeEventListener('xenon-cms-updated', handleExternalCmsUpdate);
      window.removeEventListener('xenon-site-lockdown', handleSiteLockdown);
    };
  }, []);

  useEffect(() => {
    if (!api.getAuthToken() || !currentUser) {
      return;
    }
    api.getUsers().then((dbUsers) => {
      if (Array.isArray(dbUsers) && dbUsers.length > 0) {
        setUsers(dbUsers);
      }
    });

    const handleExternalUserUpdate = () => {
      if (!api.getAuthToken() || !currentUser) return;
      api.getUsers().then((dbUsers) => {
        if (Array.isArray(dbUsers) && dbUsers.length > 0) {
          setUsers(dbUsers);
        }
      });
    };

    window.addEventListener('xenon-user-updated', handleExternalUserUpdate);
    return () => {
      window.removeEventListener('xenon-user-updated', handleExternalUserUpdate);
    };
  }, [currentUser?.id, currentUser?.role]);

  // Track whether site has already been operated
  const [hasOperatedSite, setHasOperatedSite] = useState<boolean>(() => {
    try {
      return localStorage.getItem('telemed_site_operated') === 'true';
    } catch {
      return false;
    }
  });

  const [doctors, setDoctors] = useState<Doctor[]>(() => {
    try {
      const saved = localStorage.getItem('telemed_doctors');
      if (saved) {
        const parsed = JSON.parse(saved) as Array<Doctor & Record<string, any>>;
        const sanitized = parsed.map((doc) => {
          const copy = { ...doc };
          delete copy.pin;
          delete copy.pin_hash;
          delete copy.pin_salt;
          const match = INITIAL_DOCTORS.find((d) => d.id === doc.id);
          return match ? { ...copy, nmc_number: match.nmc_number } : copy;
        });
        localStorage.setItem('telemed_doctors', JSON.stringify(sanitized));
        return sanitized;
      }
    } catch (e) {
      console.warn('Failed to parse cached doctors', e);
    }
    return INITIAL_DOCTORS;
  });

  const [preselectedHospitalForMap, setPreselectedHospitalForMap] = useState<Hospital | null>(null);
  const [focusedHospitalId, setFocusedHospitalId] = useState<string | null>(initialUrl.hospitalId || null);

  const handleOpenHospitalById = (hospId: string) => {
    setFocusedHospitalId(hospId);
    setCurrentTab('hospitals');
    syncUrlWithState('hospitals', { hospitalId: hospId, lang: language });
  };

  const handleNavigateToMap = (hospId?: string) => {
    if (hospId) {
      const found = hospitals.find((h) => h.id === hospId);
      if (found) {
        setPreselectedHospitalForMap(found);
      }
    }
    handleSelectTab('locationMedevac');
  };

  const [appointments, setAppointments] = useState<Appointment[]>(() => {
    if (!canPersistClientPhi()) {
      return syncAppointmentStatuses(INITIAL_APPOINTMENTS);
    }
    try {
      const saved = localStorage.getItem('telemed_appointments');
      if (saved) {
        const parsed = JSON.parse(saved) as Appointment[];
        // Filter out any data of Bina Pokhrel and sync statuses
        const cleaned = parsed.filter(
          (a) =>
            a.patient_username !== 'patient_bina' &&
            a.patient_name !== 'Bina Pokharel' &&
            a.patient_name !== 'Bina Pokhrel'
        );
        const synced = syncAppointmentStatuses(cleaned);
        localStorage.setItem('telemed_appointments', JSON.stringify(synced));
        return synced;
      }
    } catch (e) {
      console.warn('Failed to parse cached appointments', e);
    }
    return syncAppointmentStatuses(INITIAL_APPOINTMENTS);
  });

  const [prescriptions, setPrescriptions] = useState<Prescription[]>(() => {
    if (!canPersistClientPhi()) {
      return INITIAL_PRESCRIPTIONS;
    }
    try {
      const saved = localStorage.getItem('telemed_prescriptions');
      if (saved) {
        const parsed = JSON.parse(saved) as Prescription[];
        const cleaned = parsed.filter(
          (p) =>
            p.patient_username !== 'patient_bina' &&
            p.patient_name !== 'Bina Pokharel' &&
            p.patient_name !== 'Bina Pokhrel'
        );
        localStorage.setItem('telemed_prescriptions', JSON.stringify(cleaned));
        return cleaned;
      }
    } catch (e) {
      console.warn('Failed to parse cached prescriptions', e);
    }
    return INITIAL_PRESCRIPTIONS;
  });

  const [labReports, setLabReports] = useState<LabReport[]>(() => {
    if (!canPersistClientPhi()) {
      return INITIAL_LAB_REPORTS;
    }
    try {
      const saved = localStorage.getItem('xenon_custom_lab_reports');
      if (saved) {
        return JSON.parse(saved) as LabReport[];
      }
    } catch (e) {
      console.warn('Failed to parse cached lab reports', e);
    }
    return INITIAL_LAB_REPORTS;
  });

  const handleAddLabReport = (newReport: LabReport) => {
    setLabReports((prev) => {
      const updated = [newReport, ...prev];
      if (canPersistClientPhi()) {
        try {
          localStorage.setItem('xenon_custom_lab_reports', JSON.stringify(updated));
        } catch (e) {
          console.warn(e);
        }
      }
      return updated;
    });
    showToast(`Analyzed and archived report for ${newReport.test_name}!`);
  };

  const handleUpdateDoctor = (updatedDoc: Doctor) => {
    setDoctors((prev) => {
      const updated = prev.map((d) => (d.id === updatedDoc.id ? updatedDoc : d));
      try {
        localStorage.setItem('telemed_doctors', JSON.stringify(updated));
      } catch (e) {
        console.warn(e);
      }
      return updated;
    });
    if (api.getAuthToken()) {
      api.saveDoctor(updatedDoc).catch(() => {});
    }
  };

  // Keep appointment statuses synced on schedule / mount
  useEffect(() => {
    setAppointments((prev) => {
      const synced = syncAppointmentStatuses(prev);
      if (canPersistClientPhi()) {
        try {
          localStorage.setItem('telemed_appointments', JSON.stringify(synced));
        } catch (e) {
          console.warn(e);
        }
      }
      return synced;
    });
  }, []);

  // Initialize Service Worker & Offline-to-Online Background Sync
  useEffect(() => {
    initBackgroundSync((msg) => {
      showToast(msg);
    });

    const handleSyncComplete = () => {
      try {
        const raw = localStorage.getItem('telemed_appointments');
        if (raw) {
          const parsed = JSON.parse(raw);
          const sorted = parsed.sort((a: Appointment, b: Appointment) => {
            if (a.date !== b.date) return b.date.localeCompare(a.date);
            return b.time.localeCompare(a.time);
          });
          setAppointments(sorted);
        }
      } catch (err) {
        console.warn(err);
      }
    };

    window.addEventListener('xenon_sync_completed', handleSyncComplete);
    return () => {
      window.removeEventListener('xenon_sync_completed', handleSyncComplete);
    };
  }, []);

  // Hydrate authenticated appointments from backend whenever session changes
  useEffect(() => {
    if (!api.getAuthToken() || !currentUser) return;

    api.getAppointments().then((backendApts) => {
      if (Array.isArray(backendApts) && backendApts.length > 0) {
        setAppointments((prev) => {
          const mergedMap = new Map<string, Appointment>();
          prev.forEach((a) => mergedMap.set(a.id, a));
          backendApts.forEach((a) => mergedMap.set(a.id, a));
          const synced = syncAppointmentStatuses(Array.from(mergedMap.values()));
          const sorted = synced.sort((a, b) => {
            if (a.date !== b.date) return b.date.localeCompare(a.date);
            return b.time.localeCompare(a.time);
          });
          if (canPersistClientPhi()) {
            try {
              localStorage.setItem('telemed_appointments', JSON.stringify(sorted));
            } catch {}
          }
          return sorted;
        });
      }
    });
  }, [currentUser?.id]);

  // Modal States
  const [bookModalOpen, setBookModalOpen] = useState(false);
  const [selectedDoctorForBooking, setSelectedDoctorForBooking] = useState<Doctor | null>(null);

  const [chatModalOpen, setChatModalOpen] = useState(false);
  const [selectedHospitalForChat, setSelectedHospitalForChat] = useState<Hospital | null>(null);

  const [issueRxModalOpen, setIssueRxModalOpen] = useState(false);

  const [videoModalOpen, setVideoModalOpen] = useState(false);
  const [activeVideoAppointment, setActiveVideoAppointment] = useState<Appointment | null>(null);

  // Auth Modal state - Opens on demand or when accessing protected features
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(() => Boolean(initialUrl.authMode));
  const [authModalMode, setAuthModalMode] = useState<'login' | 'register-doctor' | 'register-patient'>('login');

  // Google Workspace Modal State (Gmail & Contacts)
  const [workspaceModalOpen, setWorkspaceModalOpen] = useState(false);
  const [workspaceInitialTab, setWorkspaceInitialTab] = useState<'recovery' | 'notify' | 'contacts'>('notify');

  // Notification Toast State
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [pendingXenonPrompt, setPendingXenonPrompt] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  useEffect(() => {
    if (isDark) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }, [isDark]);

  const markSiteOperated = () => {
    setHasOperatedSite(true);
    try {
      localStorage.setItem('telemed_site_operated', 'true');
    } catch (e) {
      console.warn(e);
    }
  };

  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(false);

  // Active Doctor session resolution for strict clinical isolation
  const activeDoctor = useMemo(() => {
    if (currentUser?.role === 'doctor') {
      const savedId = canPersistClientPhi() ? localStorage.getItem('xenon_logged_doctor_id') : null;
      return (
        doctors.find((d) => d.id === savedId) ||
        doctors.find((d) => d.name.toLowerCase().includes(currentUser.full_name.toLowerCase())) ||
        doctors[0]
      );
    }
    return null;
  }, [currentUser, doctors]);

  // Enforce role-based landing for authenticated doctors (leaving cmsAdmin and notFound untouched)
  useEffect(() => {
    if (currentTab === 'cmsAdmin' || currentTab === 'notFound') {
      return;
    }
    if (currentUser?.role === 'doctor') {
      const docAllowed = ['doctors', 'doctor-dashboard', 'doctor-settings', 'xenon', 'emergency'];
      if (!docAllowed.includes(currentTab)) {
        setCurrentTab('doctors');
        syncUrlWithState('doctors', { lang: language });
      }
    }
  }, [currentUser, currentTab, language]);

  // Dynamic URL: Deep link resolution on initial mount
  useEffect(() => {
    if (initialUrl.doctorId) {
      const matched = doctors.find((d) => d.id === initialUrl.doctorId);
      if (matched) {
        setSelectedDoctorForBooking(matched);
        if (initialUrl.tab === 'book') {
          setBookModalOpen(true);
        }
      }
    }

    if (initialUrl.authMode) {
      setAuthModalMode(initialUrl.authMode);
      setAuthModalOpen(true);
    }

    // Normalize initial URL in browser history without injecting ?auth=login
    syncUrlWithState(currentTab, {
      replace: true,
      doctorId: initialUrl.doctorId,
      hospitalId: initialUrl.hospitalId,
      searchQuery: initialUrl.searchQuery,
      authMode: initialUrl.authMode,
      lang: language
    });
  }, [currentUser]);

  // Dynamic URL: Synchronize with browser Back and Forward navigation (popstate)
  useEffect(() => {
    const handlePopState = () => {
      const parsed = parseCurrentUrl();
      const nextTab = parsed.tab || 'xenon';

      if (parsed.tab && parsed.tab !== currentTab) {
        setCurrentTab(parsed.tab);
      }
      if (nextTab === 'cmsAdmin' || nextTab === 'notFound') {
        setLanguage('en');
        setAuthModalOpen(false);
      } else if (parsed.lang && parsed.lang !== language) {
        setLanguage(parsed.lang);
      }
      if (parsed.authMode && nextTab !== 'cmsAdmin' && nextTab !== 'notFound') {
        setAuthModalMode(parsed.authMode);
        setAuthModalOpen(true);
      } else {
        setAuthModalOpen(false);
      }
      if (parsed.doctorId) {
        const matched = doctors.find((d) => d.id === parsed.doctorId);
        if (matched) {
          setSelectedDoctorForBooking(matched);
        }
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [currentTab, language, doctors]);

  // Protected Navigation Interceptor
  const handleSelectTab = (tab: string) => {
    setFocusedHospitalId(null);

    if (tab === 'cmsAdmin' || tab === 'notFound') {
      setAuthModalOpen(false);
      setCurrentTab(tab);
      syncUrlWithState(tab, { lang: 'en' });
      return;
    }

    if (!currentUser) {
      const guestAllowed = ['xenon', 'emergency', 'hospitals', 'offlineGuide', 'locationMedevac', 'book', 'doctors'];
      if (!guestAllowed.includes(tab)) {
        setAuthModalMode('login');
        setAuthModalOpen(true);
        syncUrlWithState(tab, { authMode: 'login', lang: language });
        showToast('Please sign in or register to access personal account features.');
        return;
      }
      setCurrentTab(tab);
      syncUrlWithState(tab, { lang: language });
      return;
    }

    if (currentUser.role === 'doctor') {
      const docAllowed = ['doctors', 'doctor-dashboard', 'doctor-settings', 'xenon', 'emergency'];
      if (!docAllowed.includes(tab)) {
        showToast('Doctor access is isolated to clinical workspace & practice management.');
        setCurrentTab('doctors');
        syncUrlWithState('doctors', { lang: language });
        return;
      }
      setCurrentTab(tab);
      syncUrlWithState(tab, { lang: language });
      return;
    }

    // Patient Role
    if (tab === 'doctor-settings') {
      showToast('Access restricted to verified medical practitioners.');
      setCurrentTab('dashboard');
      syncUrlWithState('dashboard', { lang: language });
      return;
    }

    setCurrentTab(tab);
    syncUrlWithState(tab, { lang: language });
  };

  const handleConsultXenonTriage = (prompt: string) => {
    setPendingXenonPrompt(prompt);
    handleSelectTab('xenon');
  };

  const handleSetLanguage = (newLang: Language) => {
    setLanguage(newLang);
    syncUrlWithState(currentTab, { lang: newLang });
  };

  // Auth Handlers
  const handleOpenAuth = (mode: 'login' | 'register-doctor' | 'register-patient' | 'doctor-login' = 'login') => {
    setAuthModalMode(mode);
    setAuthModalOpen(true);
    syncUrlWithState(currentTab, { authMode: mode, lang: language });
  };

  const handleCloseAuth = () => {
    setAuthModalOpen(false);
    syncUrlWithState(currentTab, { lang: language });
  };

  const handleLoginSuccess = (user: User) => {
    if ((user.role as string) === 'developer' || (user.role as string) === 'admin') {
      showToast('Public sign-in is restricted to patient and doctor accounts.');
      return;
    }
    markSiteOperated();
    setCurrentUser(user);
    setAuthModalOpen(false);
    const targetTab = user.role === 'doctor' ? 'doctors' : 'dashboard';
    setCurrentTab(targetTab);
    syncUrlWithState(targetTab, { lang: language });
    if (canPersistClientPhi()) {
      try {
        localStorage.setItem('telemed_current_user', JSON.stringify(user));
      } catch (e) {
        console.warn(e);
      }
    }
    showToast(`Welcome, ${user.full_name}! Logged in as ${user.role}.`);
  };

  const handleDoctorLogin = (doc: Doctor, docUser: User) => {
    markSiteOperated();
    setCurrentUser(docUser);
    if (canPersistClientPhi()) {
      try {
        localStorage.setItem('telemed_current_user', JSON.stringify(docUser));
        localStorage.setItem('xenon_logged_doctor_id', doc.id);
      } catch (e) {
        console.warn(e);
      }
    }
    setAuthModalOpen(false);
    setCurrentTab('doctors');
    syncUrlWithState('doctors', { lang: language });
    showToast(`Welcome Dr. ${doc.name.replace('Dr. ', '')}! Clinical workspace unlocked.`);
  };

  const saveUsersList = (updatedUsers: User[]) => {
    if (!canPersistClientPhi()) return;
    try {
      localStorage.setItem('xenon_users', JSON.stringify(updatedUsers));
      localStorage.setItem('telemed_users', JSON.stringify(updatedUsers));
    } catch (e) {
      console.warn('Failed to persist users list', e);
    }
  };

  const handleDoctorRegistered = (newDoctor: Doctor, newUser: User) => {
    markSiteOperated();
    setDoctors((prev) => {
      const updated = [newDoctor, ...prev];
      try {
        localStorage.setItem('telemed_doctors', JSON.stringify(updated));
      } catch (e) {
        console.warn(e);
      }
      return updated;
    });

    setUsers((prev) => {
      const exists = prev.some((u) => u.id === newUser.id || u.username === newUser.username);
      const updated = exists
        ? prev.map((u) => (u.id === newUser.id || u.username === newUser.username ? newUser : u))
        : [newUser, ...prev];
      saveUsersList(updated);
      return updated;
    });

    setCurrentUser(newUser);
    setAuthModalOpen(false);
    setCurrentTab('doctors');
    syncUrlWithState('doctors', { lang: language });
    if (canPersistClientPhi()) {
      try {
        localStorage.setItem('telemed_current_user', JSON.stringify(newUser));
      } catch (e) {
        console.warn(e);
      }
    }

    // Persist to server database
    api.registerDoctor(newDoctor, newUser);
    showToast(`Doctor registration approved! Welcome, ${newDoctor.name} (${newDoctor.nmc_number}).`);
  };

  const handlePatientRegistered = async (newPatient: User) => {
    markSiteOperated();
    setUsers((prev) => {
      const exists = prev.some((u) => u.id === newPatient.id || u.username === newPatient.username);
      const updated = exists
        ? prev.map((u) => (u.id === newPatient.id || u.username === newPatient.username ? newPatient : u))
        : [newPatient, ...prev];
      saveUsersList(updated);
      return updated;
    });

    setCurrentUser(newPatient);
    setAuthModalOpen(false);
    setCurrentTab('dashboard');
    syncUrlWithState('dashboard', { lang: language });
    if (canPersistClientPhi()) {
      try {
        localStorage.setItem('telemed_current_user', JSON.stringify(newPatient));
      } catch (e) {
        console.warn(e);
      }
    }

    showToast(`Patient registered! Welcome, ${newPatient.full_name} (PID: ${newPatient.id}).`);
  };

  const handleUpdateUser = async (updatedUser: User) => {
    const isCurrent =
      !currentUser || currentUser.id === updatedUser.id || currentUser.username === updatedUser.username;
    if (isCurrent) {
      setCurrentUser(updatedUser);
      if (canPersistClientPhi()) {
        try {
          localStorage.setItem('telemed_current_user', JSON.stringify(updatedUser));
        } catch (e) {
          console.warn(e);
        }
      }
    }

    setUsers((prev) => {
      const exists = prev.some((u) => u.id === updatedUser.id || u.username === updatedUser.username);
      const updated = exists
        ? prev.map((u) => (u.id === updatedUser.id || u.username === updatedUser.username ? updatedUser : u))
        : [updatedUser, ...prev];
      saveUsersList(updated);
      return updated;
    });

    // Persist directly to server database
    const res = await api.updateUser(updatedUser.id, updatedUser);
    if (res.success && res.user) {
      if (isCurrent) {
        setCurrentUser(res.user);
      }
      if (res.emailNotification?.dispatched) {
        showToast(`Health profile updated! Email confirmation sent from ${res.emailNotification.sender}.`);
      } else {
        showToast(`Health profile updated for ${res.user.full_name}!`);
      }
    } else {
      showToast(`Health profile updated for ${updatedUser.full_name}!`);
    }
  };

  const handleLogout = (reasonToast?: string) => {
    clearAllClientPhiStorage();
    setCurrentUser(null);
    setUsers(INITIAL_USERS);
    setAppointments(syncAppointmentStatuses(INITIAL_APPOINTMENTS));
    setPrescriptions(INITIAL_PRESCRIPTIONS);
    setLabReports(INITIAL_LAB_REPORTS);
    api.logout().catch(() => {});
    firebaseLogout().catch(() => {});
    if (currentTab !== 'cmsAdmin' && currentTab !== 'notFound') {
      setCurrentTab('xenon');
      syncUrlWithState('xenon', { lang: language });
    }
    setAuthModalOpen(false);
    showToast(reasonToast || 'Signed out and cleared local health storage.');
  };

  // Clear local PHI state when shared-device mode is toggled on
  useEffect(() => {
    const handleSharedDeviceChanged = (evt: Event) => {
      const enabled = (evt as CustomEvent<{ enabled?: boolean }>)?.detail?.enabled;
      if (enabled) {
        clearAllClientPhiStorage();
        setAppointments(syncAppointmentStatuses(INITIAL_APPOINTMENTS));
        setPrescriptions(INITIAL_PRESCRIPTIONS);
        setLabReports(INITIAL_LAB_REPORTS);
        setUsers(INITIAL_USERS);
        showToast('Shared-device mode active: offline PHI storage disabled and cleared.');
      }
    };
    window.addEventListener('xenon-shared-device-changed', handleSharedDeviceChanged);
    return () => window.removeEventListener('xenon-shared-device-changed', handleSharedDeviceChanged);
  }, []);

  // Inactivity timeout: 15 minutes for doctors, 30 minutes for patients
  useEffect(() => {
    if (!currentUser) return;
    const timeoutMs = currentUser.role === 'doctor' ? 15 * 60 * 1000 : 30 * 60 * 1000;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const resetTimer = () => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        handleLogout('Session locked due to inactivity. Local health data cleared.');
      }, timeoutMs);
    };

    resetTimer();
    const events: Array<keyof WindowEventMap> = ['mousedown', 'keydown', 'scroll', 'touchstart'];
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));

    return () => {
      if (timer) clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [currentUser?.id, currentUser?.role]);

  // Handlers
  const handleOpenBookModal = (doc?: Doctor) => {
    if (!currentUser) {
      setAuthModalMode('login');
      setAuthModalOpen(true);
      syncUrlWithState(currentTab, { authMode: 'login', lang: language });
      showToast('Sign in required to schedule an OPD consultation.');
      return;
    }
    const chosen = doc || doctors[0];
    setSelectedDoctorForBooking(chosen);
    setBookModalOpen(true);
    syncUrlWithState('book', { doctorId: chosen.id, lang: language });
  };

  const handleCloseBookModal = () => {
    setBookModalOpen(false);
    syncUrlWithState(currentTab, { lang: language });
  };

  const handleConfirmBooking = (newApt: Appointment) => {
    setAppointments((prev) => {
      const updated = [newApt, ...prev];
      if (canPersistClientPhi()) {
        try {
          localStorage.setItem('telemed_appointments', JSON.stringify(updated));
        } catch (e) {
          console.warn(e);
        }
      }
      return updated;
    });
    showToast(`Appointment confirmed with ${newApt.doctor_name}! Automated confirmation email dispatched.`);
  };

  const handleCancelAppointment = (appointmentId: string) => {
    setAppointments((prev) => {
      const updated = prev.map((apt) => {
        if (apt.id === appointmentId) {
          const cancelledApt = { ...apt, status: 'Cancelled' as const };
          if (api.getAuthToken()) {
            api.createAppointment(cancelledApt).catch((err) => {
              console.warn('Failed to sync cancelled appointment with backend:', err);
            });
          }
          return cancelledApt;
        }
        return apt;
      });
      if (canPersistClientPhi()) {
        try {
          localStorage.setItem('telemed_appointments', JSON.stringify(updated));
        } catch (e) {
          console.warn(e);
        }
      }
      return updated;
    });
    showToast(`Appointment #${appointmentId.toUpperCase()} has been cancelled.`);
  };

  const handleOpenChat = (hosp: Hospital) => {
    setSelectedHospitalForChat(hosp);
    setChatModalOpen(true);
  };

  const handleOpenVideoRoom = (apt: Appointment) => {
    setActiveVideoAppointment(apt);
    setVideoModalOpen(true);
  };

  const handleSavePrescription = (newRx: Prescription) => {
    setPrescriptions((prev) => {
      const updated = [newRx, ...prev];
      if (canPersistClientPhi()) {
        try {
          localStorage.setItem('telemed_prescriptions', JSON.stringify(updated));
        } catch (e) {
          console.warn(e);
        }
      }
      return updated;
    });
    showToast(`Digital Prescription #${newRx.id.toUpperCase()} successfully issued and signed!`);
  };

  // Safe fallback user for records and booking if logged out
  const activeUser = currentUser || GUEST_USER;

  // Automatic orientation / landscape mode handler
  useEffect(() => {
    const handleOrientationOrResize = () => {
      const isLandscape = window.innerWidth > window.innerHeight && window.innerHeight < 600;
      if (isLandscape && window.innerWidth < 1024) {
        setSidebarCollapsed(true);
      }
    };
    handleOrientationOrResize();
    window.addEventListener('resize', handleOrientationOrResize);
    window.addEventListener('orientationchange', handleOrientationOrResize);
    return () => {
      window.removeEventListener('resize', handleOrientationOrResize);
      window.removeEventListener('orientationchange', handleOrientationOrResize);
    };
  }, []);

  const [mapsQuotaExceeded, setMapsQuotaExceeded] = useState(false);

  useEffect(() => {
    const handleQuota = () => setMapsQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuota);
  }, []);

  // Dedicated CMS / Admin console route (/cms/admin) isolated from patient UI
  if (currentTab === 'cmsAdmin') {
    return (
      <div className={isDark ? 'dark' : ''}>
        <Suspense
          fallback={
            <div className="min-h-screen w-full flex items-center justify-center bg-slate-50 dark:bg-[#070B12] text-slate-600 dark:text-slate-300 text-xs font-mono">
              Loading Admin Console...
            </div>
          }
        >
          <CmsAdminApp
            darkMode={isDark}
            onToggleDarkMode={() => setIsDark((prev) => !prev)}
            onExitToPublic={() => {
              setCurrentTab('xenon');
              syncUrlWithState('xenon', { lang: language });
            }}
          />
        </Suspense>
      </div>
    );
  }

  // Emergency site-wide kill switch lockdown screen for all non-CMS routes
  if (siteLockdown?.active) {
    return (
      <div className={`min-h-screen w-full flex items-center justify-center p-6 ${isDark ? 'dark bg-[#070B12] text-white' : 'bg-[#F8FAFC] text-slate-900'}`}>
        <main className="w-full max-w-xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-8 shadow-sm space-y-5">
          <div className="text-xs font-bold tracking-wider uppercase text-red-600 dark:text-red-400">
            XENON HEALTH Nepal · Temporary Shutdown
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Platform Temporarily Unavailable
          </h1>
          <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300 whitespace-pre-line">
            {siteLockdown.publicMessage ||
              'XENON HEALTH Nepal is temporarily offline for urgent security maintenance.'}
          </p>
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>
              {siteLockdown.activatedAt
                ? `Activated ${new Date(siteLockdown.activatedAt).toLocaleString()}`
                : 'Emergency Lockdown Active'}
            </span>
            <span>Emergency Ambulance (Nepal): 102</span>
          </div>
        </main>
      </div>
    );
  }

  // Retired routes (/developer) and unknown endpoints return a clean 404 screen
  if (currentTab === 'notFound') {
    return (
      <div className={`min-h-screen w-full flex items-center justify-center p-6 ${isDark ? 'dark bg-[#070A12] text-white' : 'bg-[#F8FAFC] text-slate-900'}`}>
        <div className="max-w-md w-full rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-8 text-center shadow-lg space-y-4">
          <div className="text-4xl font-black tracking-tight text-slate-900 dark:text-white">404</div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-white">Page not found</h1>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            The requested address does not exist or is no longer available on XENON HEALTH.
          </p>
          <button
            type="button"
            onClick={() => {
              setCurrentTab('xenon');
              syncUrlWithState('xenon', { lang: language });
            }}
            className="px-4 py-2.5 rounded-xl bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold cursor-pointer transition-colors"
          >
            Return to XENON HEALTH
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={`min-h-screen w-full flex justify-center transition-colors duration-200 ${isDark ? 'dark bg-[#03060E]' : 'bg-[#E2E8F0]'}`}>
      <div className={`w-full max-w-[1440px] min-h-screen flex relative font-sans shadow-2xl border-x border-slate-200/50 dark:border-slate-800/50 ${isDark ? 'bg-[#070A12] text-white' : 'bg-[#F8FAFC] text-slate-900'}`}>
        {mapsQuotaExceeded && (
          <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center fixed top-0 left-0 right-0 z-50 shadow-sm">
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-amber-950 hover:text-amber-800"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}
        {/* Ambient Liquid Glass Refraction Mesh Orbs - Clinical Teal and Steel Blue */}
        <div className="fixed inset-0 pointer-events-none -z-10 overflow-hidden">
          <div className="absolute -top-32 -left-32 w-[38rem] h-[38rem] rounded-full bg-gradient-to-br from-teal-500/15 via-slate-800/20 to-sky-600/15 blur-3xl opacity-90 dark:opacity-30" />
          <div className="absolute top-1/3 -right-32 w-[40rem] h-[40rem] rounded-full bg-gradient-to-bl from-cyan-400/20 via-sky-500/15 to-blue-600/10 blur-3xl opacity-85 dark:opacity-25" />
          <div className="absolute -bottom-32 left-1/4 w-[36rem] h-[36rem] rounded-full bg-gradient-to-tr from-teal-400/15 via-emerald-400/10 to-slate-700/15 blur-3xl opacity-80 dark:opacity-25" />
        </div>

      {/* Desktop Vertical Sidebar */}
      <Sidebar
        currentTab={currentTab}
        onSelectTab={handleSelectTab}
        currentUser={currentUser}
        language={language}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed(!sidebarCollapsed)}
        onOpenAuth={handleOpenAuth}
        onLogout={handleLogout}
      />

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 min-h-screen w-full">
        {/* Navigation Bar */}
        <Navbar
          currentTab={currentTab}
          setCurrentTab={handleSelectTab}
          language={language}
          setLanguage={handleSetLanguage}
          isDark={isDark}
          setIsDark={setIsDark}
          currentUser={currentUser}
          onOpenAuth={handleOpenAuth}
          onLogout={handleLogout}
          onToggleSidebar={() => setSidebarCollapsed(!sidebarCollapsed)}
          onNotifyToast={showToast}
          onOpenWorkspace={(tab) => {
            setWorkspaceInitialTab(tab || 'notify');
            setWorkspaceModalOpen(true);
          }}
        />

        {/* Live CMS Site Announcement Banner */}
        {cmsContent?.banner?.enabled && !bannerDismissed && (
          <div
            className={`mx-2.5 sm:mx-6 lg:mx-8 mt-3 px-4 py-2.5 rounded-2xl border text-xs flex items-center justify-between gap-3 ${
              cmsContent.banner.severity === 'emergency'
                ? 'bg-red-600 text-white border-red-700 shadow-sm'
                : cmsContent.banner.severity === 'warning'
                ? 'bg-amber-50 dark:bg-amber-950/70 text-amber-950 dark:text-amber-200 border-amber-300 dark:border-amber-800'
                : 'bg-teal-50 dark:bg-teal-950/60 text-teal-950 dark:text-teal-200 border-teal-200 dark:border-teal-800'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0 font-medium">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span className="truncate">
                {language === 'np'
                  ? cmsContent.banner.text_np || cmsContent.banner.text_en
                  : cmsContent.banner.text_en}
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {cmsContent.banner.ctaLabel && cmsContent.banner.ctaTab && (
                <button
                  type="button"
                  onClick={() => handleSelectTab(cmsContent.banner.ctaTab || 'hospitals')}
                  className="px-3 py-1 rounded-xl bg-white text-slate-900 text-[11px] font-bold shadow-2xs hover:bg-slate-100 cursor-pointer whitespace-nowrap"
                >
                  {cmsContent.banner.ctaLabel} →
                </button>
              )}
              <button
                type="button"
                onClick={() => setBannerDismissed(true)}
                className="p-1 rounded-lg opacity-70 hover:opacity-100 cursor-pointer"
                aria-label="Dismiss announcement"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Dynamic View Body */}
        <main className="flex-1 flex flex-col w-full min-w-0 max-w-7xl mx-auto px-2.5 sm:px-6 lg:px-8 pt-3 sm:pt-6 pb-mobile-nav overflow-x-hidden">
          {currentTab === 'dashboard' && (
            <DashboardView
              doctors={doctors}
              hospitals={hospitals}
              appointments={appointments}
              prescriptions={prescriptions}
              language={language}
              onNavigate={handleSelectTab}
              onBookClick={() => handleOpenBookModal()}
              onOpenVideoRoom={handleOpenVideoRoom}
              currentUser={currentUser}
              onOpenAuth={handleOpenAuth}
              onUpdateUser={handleUpdateUser}
              onConsultXenonAi={handleConsultXenonTriage}
              cmsAdvices={cmsContent?.healthAdvices}
              onUpdateAppointment={(updatedApt) => {
                setAppointments((prev) => {
                  const updated = prev.map((a) => (a.id === updatedApt.id ? updatedApt : a));
                  if (canPersistClientPhi()) {
                    try {
                      localStorage.setItem('telemed_appointments', JSON.stringify(updated));
                    } catch (e) {
                      console.warn(e);
                    }
                  }
                  return updated;
                });
                
                if (api.getAuthToken()) {
                  api.createAppointment(updatedApt).catch((err) => {
                    console.warn('Failed to sync updated appointment with backend:', err);
                  });
                }
              }}
            />
          )}

          {currentTab === 'xenon' && (
            <XenonAiView
              language={language}
              onBookDoctor={() => handleOpenBookModal()}
              onNavigate={handleSelectTab}
              initialTriagePrompt={pendingXenonPrompt}
              onConsumeInitialPrompt={() => setPendingXenonPrompt(null)}
              welcomeMessage={
                language === 'np'
                  ? cmsContent?.hero?.xenonWelcome_np
                  : cmsContent?.hero?.xenonWelcome_en
              }
            />
          )}

          {/* DOCTOR WORKSPACE & BOOKING: Clinical dashboard for doctors, booking directory for patients */}
          {(currentTab === 'doctors' || currentTab === 'book' || currentTab === 'doctor-dashboard' || currentTab === 'doctor-settings') && (
            currentUser?.role === 'doctor' && activeDoctor ? (
              <DoctorDashboardView
                currentDoctor={activeDoctor}
                appointments={appointments}
                prescriptions={prescriptions}
                labReports={labReports}
                language={language}
                onOpenVideoRoom={handleOpenVideoRoom}
                onIssueRxClick={() => setIssueRxModalOpen(true)}
                onNavigateToXenon={() => handleSelectTab('xenon')}
                onUpdateDoctorProfile={handleUpdateDoctor}
              />
            ) : (
              <DoctorsView
                doctors={doctors}
                hospitals={hospitals}
                language={language}
                onBookDoctor={(doc) => handleOpenBookModal(doc)}
                onOpenDoctorRegister={() => handleOpenAuth('doctor-login')}
                onOpenHospital={handleOpenHospitalById}
                initialDoctorId={initialUrl.doctorId}
                initialSearchQuery={initialUrl.searchQuery}
              />
            )
          )}

          {currentTab === 'hospitals' && (
            <HospitalsView
              hospitals={hospitals}
              language={language}
              onOpenChat={handleOpenChat}
              onNavigateToMap={handleNavigateToMap}
              initialHospitalId={focusedHospitalId}
              initialSearchQuery={initialUrl.searchQuery}
              isAdmin={false}
              onHospitalAdded={(newHospital) => {
                setHospitals((prev) => [newHospital, ...prev.filter((h) => h.id !== newHospital.id)]);
                showToast(
                  language === 'np'
                    ? `अस्पताल "${newHospital.name}" सफलतापूर्वक डाटाबेसमा दर्ता भयो!`
                    : `Hospital "${newHospital.name}" added to database!`
                );
              }}
            />
          )}

          {currentTab === 'locationMedevac' && (
            <LocationMedevacView
              hospitals={hospitals}
              preselectedHospital={preselectedHospitalForMap}
              language={language}
              onBookDoctor={(hospId) => handleOpenBookModal()}
              onNavigate={handleSelectTab}
            />
          )}

          {currentTab === 'records' && (
            <PatientRecordsView
              appointments={appointments}
              prescriptions={prescriptions}
              currentUser={activeUser}
              language={language}
              onOpenVideoRoom={handleOpenVideoRoom}
              onIssueRxClick={() => setIssueRxModalOpen(true)}
              onOpenPatientRegister={() => handleOpenAuth('register-patient')}
              onCancelAppointment={handleCancelAppointment}
              onOpenConsultation={() => handleOpenBookModal()}
              onUpdateUser={handleUpdateUser}
              onConsultXenonAi={handleConsultXenonTriage}
              onUpdateAppointment={(updatedApt) => {
                setAppointments((prev) => {
                  const updated = prev.map((a) => (a.id === updatedApt.id ? updatedApt : a));
                  if (canPersistClientPhi()) {
                    try {
                      localStorage.setItem('telemed_appointments', JSON.stringify(updated));
                    } catch (e) {
                      console.warn(e);
                    }
                  }
                  return updated;
                });
              }}
            />
          )}

          {currentTab === 'lab' && (
            <LabReportsView
              labReports={labReports}
              onAddLabReport={handleAddLabReport}
              language={language}
            />
          )}

          {currentTab === 'offlineGuide' && (
            <OfflineGuideView
              language={language}
            />
          )}

          {currentTab === 'emergency' && (
            <EmergencyView
              contacts={
                cmsContent?.emergencyContacts && cmsContent.emergencyContacts.length > 0
                  ? cmsContent.emergencyContacts
                  : INITIAL_EMERGENCY_CONTACTS
              }
              language={language}
              onNavigateToMap={() => handleSelectTab('locationMedevac')}
            />
          )}
        </main>

        {/* Global Footer */}
        <footer className="mt-auto shrink-0 border-t border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#090D1A]/95 py-4 transition-colors">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center text-xs text-slate-600 dark:text-slate-400 font-medium">
            <p className="flex items-center justify-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0" />
              <span>
                {cmsContent?.hero?.footerNotice || (
                  <>
                    <b>XENON HEALTH</b> — Clinical Telemedicine, AI Triage &amp; Vitals Telemetry Platform
                  </>
                )}
              </span>
            </p>
          </div>
        </footer>
      </div>


      {/* Floating Action Modals */}
      <BookModal
        isOpen={bookModalOpen}
        doctor={selectedDoctorForBooking}
        doctors={doctors}
        hospitals={hospitals}
        currentUser={activeUser}
        language={language}
        onClose={handleCloseBookModal}
        onConfirmBooking={handleConfirmBooking}
        onOpenHospital={handleOpenHospitalById}
      />

      <ChatModal
        isOpen={chatModalOpen}
        hospital={selectedHospitalForChat}
        currentUser={activeUser}
        onClose={() => setChatModalOpen(false)}
      />

      <IssueRxModal
        isOpen={issueRxModalOpen}
        currentUser={activeUser}
        onClose={() => setIssueRxModalOpen(false)}
        onSavePrescription={handleSavePrescription}
      />

      <VideoRoomModal
        isOpen={videoModalOpen}
        appointment={activeVideoAppointment}
        onClose={() => setVideoModalOpen(false)}
      />

      <AuthModal
        isOpen={authModalOpen}
        initialMode={authModalMode}
        onClose={handleCloseAuth}
        onLoginSuccess={handleLoginSuccess}
        onDoctorLoginSuccess={handleDoctorLogin}
        onDoctorRegistered={handleDoctorRegistered}
        onPatientRegistered={handlePatientRegistered}
        hospitals={hospitals}
        doctors={doctors}
        existingUsers={users}
        language={language}
        isFirstVisit={false}
        currentUser={currentUser}
      />

      <WorkspaceIntegrationsModal
        isOpen={workspaceModalOpen}
        onClose={() => setWorkspaceModalOpen(false)}
        language={language}
        currentUser={currentUser}
        onUpdateCurrentUser={(updated) => {
          setCurrentUser(updated);
          showToast('Profile updated!');
        }}
        initialTab={workspaceInitialTab}
      />

      {/* Native Thumb-Friendly Mobile Bottom Navigation Bar */}
      <MobileBottomNav
        currentTab={currentTab as any}
        onSelectTab={(tab) => handleSelectTab(tab)}
        language={language}
        currentUser={currentUser}
      />

      {/* Toast Popup Notification */}
      <AnimatePresence>
        {toastMessage && (
          <motion.div
            initial={{ opacity: 0, y: 50, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.95 }}
            transition={{ type: 'spring', damping: 25, stiffness: 350 }}
            className="fixed bottom-20 md:bottom-6 right-4 md:right-6 z-50 p-4 rounded-2xl bg-white dark:bg-[#1C1C1E] text-black dark:text-white text-xs font-bold shadow-2xl border border-black/10 dark:border-white/20 flex items-center gap-2.5"
          >
            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
            <span className="text-black dark:text-white">{toastMessage}</span>
          </motion.div>
        )}
      </AnimatePresence>
      </div>
    </div>
  );
}

