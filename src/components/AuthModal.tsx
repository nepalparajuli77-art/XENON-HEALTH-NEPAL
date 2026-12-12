import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Lock,
  User as UserIcon,
  HeartPulse,
  Mail,
  Phone,
  CheckCircle2,
  AlertCircle,
  Eye,
  EyeOff,
  ShieldCheck,
  Sparkles,
  MapPin,
  Stethoscope,
  Search,
  KeyRound,
  ChevronRight,
  ArrowRight,
  Send,
  Calendar,
  RotateCw
} from 'lucide-react';
import { User, Doctor, Language, NmcVerificationRecord } from '../types';
import { addActivityLog } from '../data/activityService';
import { NmcVerificationModal } from './NmcVerificationModal';
import { validateDoctorNmcRealTime } from '../services/nmcLiveVerificationService';
import { triggerHaptic } from '../utils/haptics';
import { api } from '../services/api';
import { workspaceService } from '../services/workspace';
import {
  googleBasicSignIn,
  getCachedAccessToken,
  syncGooglePatientProfileToFirestore
} from '../lib/firebase';
import { NEPAL_77_DISTRICTS, NEPAL_PROVINCES, getDistrictHospitalByDistrictName } from '../data/nepal77Hospitals';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialMode?: 'login' | 'register-doctor' | 'register-patient' | 'doctor-login';
  onLoginSuccess: (user: User) => void;
  onDoctorLoginSuccess?: (doctor: Doctor, user: User) => void;
  onDoctorRegistered?: (doctor: any, user: User) => void;
  onPatientRegistered: (user: User) => void;
  hospitals?: any[];
  doctors?: Doctor[];
  language: Language;
  existingUsers?: User[];
  isFirstVisit?: boolean;
  currentUser?: User | null;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  initialMode = 'login',
  onLoginSuccess,
  onDoctorLoginSuccess,
  onPatientRegistered,
  hospitals = [],
  doctors = [],
  language,
  existingUsers = [],
  currentUser
}) => {
  const [activeTab, setActiveTab] = useState<'login' | 'doctor-login' | 'register-patient'>('login');

  useEffect(() => {
    if (isOpen) {
      if (initialMode === 'register-patient') {
        setActiveTab('register-patient');
      } else if (initialMode === 'doctor-login') {
        setActiveTab('doctor-login');
      } else {
        setActiveTab('login');
      }
      setLoginIdentifier('');
      setLoginPassword('');
      setFailedAttempts(0);
      setRecoveryTarget('');
      setRecoveryEnteredOtp('');
      setRecoveryOtpSent(false);
      setRecoveryErrorMsg('');
      setRecoverySuccessMsg('');
      setShowRecoveryFlow(false);
      setError('');
      setSuccessMsg('');
      api.getAuthCapabilities().then((caps) => {
        setEmailRecoveryEnabled(Boolean(caps.emailRecoveryEnabled));
      });
    }
  }, [isOpen, initialMode]);

  // Standard Login state
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Doctor Enter state
  const [selectedDoctorForAuth, setSelectedDoctorForAuth] = useState<Doctor | null>(null);
  const [doctorPinInput, setDoctorPinInput] = useState('');
  const [showDoctorPin, setShowDoctorPin] = useState(false);
  const [doctorSearch, setDoctorSearch] = useState('');
  const [selectedDoctorDistrict, setSelectedDoctorDistrict] = useState('all');
  const [showDocResetModal, setShowDocResetModal] = useState(false);
  const [doctorClaimMode, setDoctorClaimMode] = useState(false);
  const [doctorClaimPin, setDoctorClaimPin] = useState('');
  const [doctorClaimPinConfirm, setDoctorClaimPinConfirm] = useState('');
  const [verifiedNmcCertificate, setVerifiedNmcCertificate] = useState<NmcVerificationRecord | null>(null);
  const [isVerifyingNmc, setIsVerifyingNmc] = useState(false);

  const handleVerifyDoctorNmc = async (nmcNumber: string) => {
    triggerHaptic('medium');
    setIsVerifyingNmc(true);
    const res = await validateDoctorNmcRealTime(nmcNumber);
    setIsVerifyingNmc(false);
    if (res.success && res.record) {
      triggerHaptic('success');
      setVerifiedNmcCertificate(res.record);
    } else {
      triggerHaptic('warning');
      setError(res.error || 'NMC verification failed.');
    }
  };

  // Comprehensive Patient Register state
  const [patName, setPatName] = useState('');
  const [patEmail, setPatEmail] = useState('');
  const [patPhone, setPatPhone] = useState('+977-98');
  const [patPassword, setPatPassword] = useState('');
  const [patConfirmPassword, setPatConfirmPassword] = useState('');
  const [showPatPassword, setShowPatPassword] = useState(false);
  const [patAge, setPatAge] = useState<number>(28);
  const [patGender, setPatGender] = useState('Male');
  const [patBloodGroup, setPatBloodGroup] = useState('O+');
  const [patDistrict, setPatDistrict] = useState('Kathmandu');
  const [patEmergencyContact, setPatEmergencyContact] = useState('+977-9841234567');
  const [patAllergies, setPatAllergies] = useState('');

  // Status
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [loading, setLoading] = useState(false);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [lockoutExpiry, setLockoutExpiry] = useState<number | null>(null);

  // Google Workspace Account Recovery State (Server-verified Gmail OTP)
  const [showRecoveryFlow, setShowRecoveryFlow] = useState(false);
  const [emailRecoveryEnabled, setEmailRecoveryEnabled] = useState(false);
  const [recoveryTarget, setRecoveryTarget] = useState('');
  const [recoveryEnteredOtp, setRecoveryEnteredOtp] = useState('');
  const [recoveryNewPassword, setRecoveryNewPassword] = useState('');
  const [recoveryConfirmPassword, setRecoveryConfirmPassword] = useState('');
  const [showRecoveryNewPassword, setShowRecoveryNewPassword] = useState(false);
  const [isSendingRecoveryOtp, setIsSendingRecoveryOtp] = useState(false);
  const [isResettingPassword, setIsResettingPassword] = useState(false);
  const [recoveryOtpSent, setRecoveryOtpSent] = useState(false);
  const [recoverySuccessMsg, setRecoverySuccessMsg] = useState('');
  const [recoveryErrorMsg, setRecoveryErrorMsg] = useState('');

  const switchToRegisterWithPrefill = (candidateEmail?: string) => {
    const raw = (candidateEmail ?? recoveryTarget ?? loginIdentifier).trim();
    if (raw.includes('@')) {
      setPatEmail(raw);
    }
    setActiveTab('register-patient');
    setShowRecoveryFlow(false);
    setRecoveryErrorMsg('');
    setRecoverySuccessMsg('');
    setError('');
    setSuccessMsg('');
  };

  const handleSendRecoveryOtp = async () => {
    const rawTarget = (recoveryTarget || loginIdentifier).trim();
    if (!rawTarget) {
      setRecoveryErrorMsg(language === 'np' ? 'कृपया प्रयोगकर्ता नाम वा इमेल प्रविष्ट गर्नुहोस्।' : 'Please enter your username or registered email.');
      return;
    }

    setIsSendingRecoveryOtp(true);
    setRecoveryErrorMsg('');
    setRecoverySuccessMsg('');
    triggerHaptic('medium');

    try {
      const token = getCachedAccessToken();
      const res = await api.requestPasswordReset(rawTarget, token);
      if (res.success) {
        triggerHaptic('success');
        setRecoveryOtpSent(true);
        setRecoverySuccessMsg(
          language === 'np'
            ? `६-अङ्कको सुरक्षा कोड ${res.sentTo || rawTarget} मा पठाइयो!`
            : res.message || `6-digit security code sent to ${res.sentTo || rawTarget}!`
        );
      } else {
        setRecoveryErrorMsg(res.error || 'Unable to send recovery OTP.');
      }
    } catch (err: any) {
      setRecoveryErrorMsg(err?.message || 'Unable to contact password recovery service.');
    } finally {
      setIsSendingRecoveryOtp(false);
    }
  };

  // Open Continue with Google Sign-In (available to anyone with a Google account)
  const handleGoogleContinue = async () => {
    setError('');
    setSuccessMsg('');
    setLoading(true);
    triggerHaptic('medium');

    try {
      const gResult = await googleBasicSignIn();
      if (!gResult || !gResult.idToken) {
        setError('Google sign-in was cancelled or blocked by popup settings.');
        return;
      }

      const authRes = await api.loginWithGoogle(gResult.idToken);
      if (!authRes.success || !authRes.user) {
        setError(authRes.error || 'Unable to verify Google account.');
        return;
      }

      let finalUser = authRes.user;
      try {
        const fsProfile = await syncGooglePatientProfileToFirestore({
          name: authRes.user.full_name,
          phone: authRes.user.phone,
          district: authRes.user.district,
          avatar: gResult.user.photoURL || undefined
        });
        if (fsProfile) {
          finalUser = {
            ...authRes.user,
            full_name: fsProfile.name || authRes.user.full_name,
            phone: fsProfile.phone || authRes.user.phone,
            district: fsProfile.district || authRes.user.district
          };
        }
      } catch (fsErr) {
        console.warn('Cloud Firestore profile sync warning:', fsErr);
      }

      triggerHaptic('success');
      addActivityLog({
        actorType: 'patient',
        actorName: finalUser.full_name,
        action: authRes.isNewGoogleUser ? 'Google Account Registered' : 'Google Account Signed In',
        category: 'security',
        targetEmail: finalUser.email,
        details: `Verified via Google Firebase Auth (${finalUser.email}).`,
        status: 'completed'
      });

      if (authRes.isNewGoogleUser) {
        onPatientRegistered(finalUser);
      } else {
        onLoginSuccess(finalUser);
      }
    } catch (err: any) {
      const code = String(err?.code || '');
      if (code === 'auth/popup-closed-by-user') {
        setError('Google sign-in window was closed before completing.');
      } else if (code === 'auth/popup-blocked') {
        setError('Please allow browser popups for this site to sign in with Google.');
      } else {
        setError(err?.message || 'Google sign-in failed. Please retry.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtpAndResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setRecoveryErrorMsg('');
    setRecoverySuccessMsg('');

    const entered = recoveryEnteredOtp.trim();
    if (entered.length !== 6) {
      setRecoveryErrorMsg('Please enter the 6-digit OTP code from your email.');
      return;
    }

    if (recoveryNewPassword.length < 8) {
      setRecoveryErrorMsg('New password must be at least 8 characters long.');
      return;
    }

    if (recoveryNewPassword !== recoveryConfirmPassword) {
      setRecoveryErrorMsg('Passwords do not match. Please verify both fields.');
      return;
    }

    setIsResettingPassword(true);
    triggerHaptic('medium');

    const rawTarget = (recoveryTarget || loginIdentifier).trim();

    try {
      const res = await api.resetPasswordWithOtp(rawTarget, entered, recoveryNewPassword);
      if (res.success && res.user) {
        triggerHaptic('success');
        setFailedAttempts(0);
        setLockoutExpiry(null);
        setRecoverySuccessMsg('✓ Password successfully updated in server database! Authenticating session...');
        setLoginPassword('');

        setTimeout(() => {
          onLoginSuccess(res.user!);
        }, 800);
      } else {
        triggerHaptic('warning');
        setRecoveryErrorMsg(res.error || 'Failed to verify OTP and update password.');
      }
    } catch (err: any) {
      setRecoveryErrorMsg(err?.message || 'Password update network error.');
    } finally {
      setIsResettingPassword(false);
    }
  };



  // Handle Standard Patient Login with Server Database Authentication
  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (lockoutExpiry && Date.now() < lockoutExpiry) {
      triggerHaptic('warning');
      const rem = Math.ceil((lockoutExpiry - Date.now()) / 1000);
      setError(`Security Lockout: Repeated failed attempts detected. Please wait ${rem} seconds.`);
      return;
    }

    setError('');
    setLoading(true);
    triggerHaptic('medium');

    const iden = loginIdentifier.trim();
    const cleanLowerIden = iden.toLowerCase();
    const pwd = loginPassword;

    if (
      cleanLowerIden === 'developer' ||
      cleanLowerIden === 'dev' ||
      cleanLowerIden === 'admin' ||
      cleanLowerIden === 'administrator' ||
      cleanLowerIden === 'developer@xenonhealth.org.np' ||
      cleanLowerIden === 'dev@xenonhealth.org.np' ||
      cleanLowerIden === 'developer_access'
    ) {
      setLoading(false);
      triggerHaptic('warning');
      setError('Administrator access is not permitted from the public sign-in portal.');
      return;
    }

    try {
      const res = await api.login(iden, pwd);
      if (res.success && res.user) {
        setFailedAttempts(0);
        setLockoutExpiry(null);
        setLoading(false);
        triggerHaptic('success');

        if (res.user.email && res.user.email.includes('@')) {
          workspaceService.sendSecurityAlertEmail(res.user.email, res.user.full_name, 'login').catch(() => {});
        }

        onLoginSuccess(res.user);
        return;
      }

      if (res.requiresAccountClaim) {
        const targetAccount = res.username || iden;
        setShowRecoveryFlow(true);
        setRecoveryTarget(targetAccount);
        setRecoveryErrorMsg('');
        setRecoverySuccessMsg('');
        if (pwd.length >= 8) {
          setRecoveryNewPassword(pwd);
          setRecoveryConfirmPassword(pwd);
        }
        setError('');
        setSuccessMsg('');
        const otpRes = await api.requestPasswordReset(targetAccount, getCachedAccessToken());
        if (otpRes.success) {
          setRecoveryOtpSent(true);
          setRecoverySuccessMsg(
            otpRes.message ||
              `Gmail OTP sent to ${otpRes.sentTo || 'your registered Gmail'}. Enter the 6-digit code to save your password.`
          );
        } else {
          setRecoveryErrorMsg(
            otpRes.error || 'Gmail OTP verification is required before saving your password after a cache reset.'
          );
        }
        return;
      }

      if (res.locked && res.remainingSec) {
        setLockoutExpiry(Date.now() + res.remainingSec * 1000);
        setError(`Security Lockout: Account locked for ${res.remainingSec} seconds due to repeated failed attempts.`);
      } else {
        const newFails = failedAttempts + 1;
        setFailedAttempts(newFails);
        if (newFails >= 5) {
          setLockoutExpiry(Date.now() + 60000);
          setError('Security Lockout: 5 failed attempts reached. Sign-in locked for 60 seconds.');
        } else {
          setError(
            language === 'np'
              ? 'यो खाता वा पासवर्ड फेला परेन। यदि तपाईंले अझै खाता बनाउनुभएको छैन भने Google मार्फत जारी राख्नुहोस् वा तल नयाँ खाता दर्ता गर्नुहोस्।'
              : 'No matching account or password found. If you have not registered yet, Continue with Google above or register a new patient account.'
          );
        }
      }
    } catch (err: any) {
      console.warn('Login request error:', err);
      setError(err?.message || 'Authentication service temporary error. Please retry.');
    } finally {
      setLoading(false);
    }
  };

  // Handle Doctor Enter with Server-Verified PIN
  const handleDoctorEnterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDoctorForAuth) return;

    if (lockoutExpiry && Date.now() < lockoutExpiry) {
      triggerHaptic('warning');
      const rem = Math.ceil((lockoutExpiry - Date.now()) / 1000);
      setError(`Security Lockout: Repeated failed PIN attempts. Please wait ${rem} seconds.`);
      return;
    }

    setError('');
    setLoading(true);

    try {
      const res = await api.doctorLogin(selectedDoctorForAuth.id, doctorPinInput.trim());
      if (res.requiresPinClaim) {
        setDoctorClaimMode(true);
        setDoctorClaimPin('');
        setDoctorClaimPinConfirm('');
        setError('');
        setSuccessMsg(`First-time setup: set a personal practitioner PIN (4-16 characters) for ${selectedDoctorForAuth.name}.`);
        return;
      }

      if (res.success && res.user) {
        setFailedAttempts(0);
        setLockoutExpiry(null);
        triggerHaptic('success');

        const verifiedDoc = res.doctor || selectedDoctorForAuth;
        addActivityLog({
          actorType: 'doctor',
          actorName: verifiedDoc.name,
          action: 'Doctor Staff Sign-In',
          category: 'security',
          details: `Doctor authenticated via server-verified PIN (${verifiedDoc.nmc_number}).`,
          status: 'completed'
        });

        if (onDoctorLoginSuccess) {
          onDoctorLoginSuccess(verifiedDoc, res.user);
        } else {
          onLoginSuccess(res.user);
        }
        return;
      }

      if (res.locked && res.remainingSec) {
        setLockoutExpiry(Date.now() + res.remainingSec * 1000);
        setError(`Security Lockout: Too many failed PIN attempts. Wait ${res.remainingSec} seconds.`);
      } else {
        const newFails = failedAttempts + 1;
        setFailedAttempts(newFails);
        if (newFails >= 5) {
          setLockoutExpiry(Date.now() + 60000);
          setError('Security Lockout: 5 failed PIN attempts reached. Locked for 60 seconds.');
        } else {
          setError(
            res.error ||
              (language === 'np'
                ? `गलत डाक्टर पिन कोड। बाँकी प्रयास: ${5 - newFails}।`
                : `Incorrect PIN for ${selectedDoctorForAuth.name}. Attempts remaining: ${5 - newFails}.`)
          );
        }
      }
    } catch (err: any) {
      setError(err?.message || 'Doctor authentication failed.');
    } finally {
      setLoading(false);
    }
  };

  // First-Run Practitioner PIN Setup
  const handleDoctorClaimPinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedDoctorForAuth) return;
    setError('');

    const pinVal = doctorClaimPin.trim();
    if (pinVal.length < 4 || pinVal.length > 16) {
      setError('Practitioner PIN must be between 4 and 16 characters.');
      return;
    }
    if (pinVal !== doctorClaimPinConfirm.trim()) {
      setError('PINs do not match.');
      return;
    }

    setLoading(true);
    triggerHaptic('medium');
    try {
      const res = await api.doctorClaimPin(selectedDoctorForAuth.id, pinVal);
      if (res.success && res.user) {
        triggerHaptic('success');
        setDoctorClaimMode(false);
        setSuccessMsg('');
        const verifiedDoc = res.doctor || selectedDoctorForAuth;
        if (onDoctorLoginSuccess) {
          onDoctorLoginSuccess(verifiedDoc, res.user);
        } else {
          onLoginSuccess(res.user);
        }
      } else {
        setError(res.error || 'Failed to configure practitioner PIN.');
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to set practitioner PIN.');
    } finally {
      setLoading(false);
    }
  };

  // Comprehensive Patient Registration Submit with Server Database Persistence
  const handlePatientRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!patName.trim()) {
      setError('Please provide your full name.');
      return;
    }

    if (!patPhone.trim() || patPhone.trim().length < 8) {
      setError('Please enter a valid mobile number.');
      return;
    }

    if (!patPassword.trim() || patPassword.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }

    if (patConfirmPassword && patPassword !== patConfirmPassword) {
      setError('Passwords do not match. Please re-enter.');
      return;
    }

    setLoading(true);
    triggerHaptic('medium');

    const username = patName.toLowerCase().trim().replace(/[^a-z0-9]/g, '_');
    const newUser: Partial<User> = {
      id: `usr_${Date.now()}`,
      username: username,
      role: 'patient',
      full_name: patName.trim(),
      email: patEmail.trim() || `${username}@xenonhealth.org.np`,
      phone: patPhone.trim(),
      password: patPassword.trim(),
      age: Number(patAge) || 28,
      gender: patGender,
      blood_group: patBloodGroup,
      district: patDistrict,
      emergency_contact: patEmergencyContact.trim()
    };

    try {
      const res = await api.registerPatient(newUser);
      if (res.success && res.user) {
        addActivityLog({
          actorType: 'patient',
          actorName: res.user.full_name,
          action: 'Patient Registered & Account Created',
          category: 'status',
          targetEmail: res.user.email,
          details: `New patient dossier opened in server database (${res.user.district}, ${res.user.blood_group}).`,
          status: 'completed'
        });

        triggerHaptic('success');
        setLoading(false);
        onPatientRegistered(res.user);
        return;
      }

      setError(res.error || 'Failed to complete registration.');
    } catch (err: any) {
      console.warn('Patient registration error:', err);
      setError(err?.message || 'Network error registering patient.');
    } finally {
      setLoading(false);
    }
  };

  const filteredDoctors = useMemo(() => {
    const districtMap = new Map<string, string>();
    for (const h of hospitals || []) {
      if (h?.id) districtMap.set(h.id, h.district);
      if (h?.name) districtMap.set(h.name.toLowerCase(), h.district);
    }
    const q = doctorSearch.trim().toLowerCase();
    return doctors.filter((d) => {
      const matchesQ =
        !q ||
        d.name.toLowerCase().includes(q) ||
        d.specialty.toLowerCase().includes(q) ||
        d.nmc_number.toLowerCase().includes(q) ||
        d.hospital.toLowerCase().includes(q);
      if (!matchesQ) return false;
      if (selectedDoctorDistrict !== 'all') {
        const mapped =
          (d.hospital_id && districtMap.get(d.hospital_id)) ||
          districtMap.get((d.hospital || '').toLowerCase()) ||
          '';
        return (
          mapped.toLowerCase() === selectedDoctorDistrict.toLowerCase() ||
          (d.hospital || '').toLowerCase().includes(selectedDoctorDistrict.toLowerCase())
        );
      }
      return true;
    });
  }, [doctors, hospitals, doctorSearch, selectedDoctorDistrict]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-lg rounded-3xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-2xl animate-in fade-in relative max-h-[92vh] overflow-y-auto">
        {/* Mobile Pull Handle Indicator */}
        <div className="w-12 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto mb-3 sm:hidden shrink-0" />

        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer transition-colors"
          title="Close"
          aria-label="Close"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Modal Header */}
        <div className="flex items-center gap-3 mb-4">
          <div className="w-11 h-11 rounded-2xl bg-slate-900 dark:bg-slate-800 text-white flex items-center justify-center font-black shadow-md shrink-0">
            {activeTab === 'doctor-login' ? (
              <Stethoscope className="w-5 h-5" />
            ) : activeTab === 'register-patient' ? (
              <UserIcon className="w-5 h-5" />
            ) : (
              <Lock className="w-5 h-5" />
            )}
          </div>
          <div>
            <h3 className="text-base font-black text-slate-950 dark:text-white">
              {activeTab === 'login' && (language === 'np' ? 'खाता लगइन (Sign In)' : 'Account Sign In')}
              {activeTab === 'doctor-login' && (language === 'np' ? 'डाक्टर लगइन (Enter as Doctor)' : 'Enter as Doctor')}
              {activeTab === 'register-patient' && (language === 'np' ? 'नयाँ बिरामी दर्ता (Patient Register)' : 'Patient Registration')}
            </h3>
            <p className="text-[11px] text-slate-500 font-medium">
              {activeTab === 'doctor-login'
                ? 'NMC Verified Specialist Clinical Sign-In'
                : activeTab === 'register-patient'
                ? 'Personal Health Vault & Digital Prescription Setup'
                : 'Secure Xenon Telemedicine Access'}
            </p>
          </div>
        </div>

        {/* 3-Tab Toggle Bar */}
        <div className="grid grid-cols-3 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 mb-4 border border-slate-200 dark:border-slate-800 text-xs">
          <button
            onClick={() => {
              setActiveTab('login');
              setError('');
              setSuccessMsg('');
            }}
            className={`py-2 rounded-lg font-bold transition-all cursor-pointer truncate ${
              activeTab === 'login'
                ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs'
                : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            {language === 'np' ? 'लगइन' : 'Sign In'}
          </button>
          <button
            onClick={() => {
              setActiveTab('doctor-login');
              setError('');
              setSuccessMsg('');
            }}
            className={`py-2 rounded-lg font-bold transition-all cursor-pointer flex items-center justify-center gap-1 truncate ${
              activeTab === 'doctor-login'
                ? 'bg-blue-600 text-white shadow-xs'
                : 'text-slate-500 hover:text-blue-600 dark:hover:text-blue-400'
            }`}
          >
            <Stethoscope className="w-3.5 h-3.5" />
            <span>{language === 'np' ? 'डाक्टर' : 'Enter as Doctor'}</span>
          </button>
          <button
            onClick={() => {
              setActiveTab('register-patient');
              setError('');
              setSuccessMsg('');
            }}
            className={`py-2 rounded-lg font-bold transition-all cursor-pointer truncate ${
              activeTab === 'register-patient'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400'
            }`}
          >
            {language === 'np' ? 'बिरामी दर्ता' : 'Register'}
          </button>
        </div>

        {/* Success / Error Alerts */}
        {error && (
          <div className="mb-3 p-3 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-300 text-[11px] font-semibold space-y-2 animate-in fade-in">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-red-600 mt-0.5" />
              <span>{error}</span>
            </div>
            {activeTab === 'login' && !lockoutExpiry && (
              <div className="flex flex-wrap items-center gap-2 pl-6">
                <button
                  type="button"
                  onClick={() => switchToRegisterWithPrefill()}
                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-red-200 dark:border-red-800 text-slate-900 dark:text-white font-bold text-[11px] hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer whitespace-nowrap"
                >
                  {language === 'np' ? 'नयाँ खाता दर्ता गर्नुहोस् →' : 'Create Patient Account →'}
                </button>
              </div>
            )}
          </div>
        )}

        {successMsg && (
          <div className="mb-3 p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-900/60 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold flex items-center gap-1.5 animate-in fade-in">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600" />
            <span>{successMsg}</span>
          </div>
        )}

        {/* ========================================================================= */}
        {/* TAB 1: STANDARD LOGIN */}
        {/* ========================================================================= */}
        {activeTab === 'login' && (
          <div className="space-y-3.5 text-xs">
            {/* Open Continue with Google CTA */}
            <div className="space-y-1.5">
              <button
                type="button"
                disabled={loading}
                onClick={handleGoogleContinue}
                className="w-full py-2.5 px-4 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-bold text-xs shadow-xs flex items-center justify-center gap-2.5 cursor-pointer transition-all min-h-[42px] disabled:opacity-60"
              >
                <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
                  <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                  <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
                  <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
                  <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
                </svg>
                <span>{language === 'np' ? 'Google मार्फत जारी राख्नुहोस्' : 'Continue with Google'}</span>
              </button>
              <p className="text-[10px] text-center text-slate-500 dark:text-slate-400">
                Sign in or register quickly using your Google account
              </p>
            </div>

            <div className="flex items-center gap-2.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
              <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
              <span>{language === 'np' ? 'वा खाता विवरण' : 'Or sign in with credentials'}</span>
              <div className="flex-1 h-px bg-slate-200 dark:bg-slate-800" />
            </div>

          <form onSubmit={handleLoginSubmit} autoComplete="off" className="space-y-3.5 text-xs">

            <div>
              <label className="block font-bold text-slate-800 dark:text-slate-200 mb-1">
                {language === 'np' ? 'प्रयोगकर्ता नाम वा इमेल *' : 'Username or Email *'}
              </label>
              <input
                type="text"
                name="xenon_account_identifier"
                autoComplete="off"
                required
                value={loginIdentifier}
                onChange={(e) => setLoginIdentifier(e.target.value)}
                placeholder="Enter your username or email"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-950 dark:text-white font-medium focus:ring-2 focus:ring-blue-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block font-bold text-slate-800 dark:text-slate-200 mb-1">
                {language === 'np' ? 'पासवर्ड *' : 'Password *'}
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  name="xenon_account_password"
                  autoComplete="new-password"
                  required
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-950 dark:text-white font-medium focus:ring-2 focus:ring-blue-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              {/* Forgot Password / Sign-In Help Toggle */}
              <div className="flex items-center justify-between pt-1.5 px-0.5">
                <span className="text-[11px] text-slate-500 font-medium tabular-nums">
                  {failedAttempts > 0 && (
                    <span className={failedAttempts >= 4 ? "text-red-600 dark:text-red-400 font-semibold" : "text-slate-600 dark:text-slate-400"}>
                      Attempts: {failedAttempts}/5
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setShowRecoveryFlow(!showRecoveryFlow);
                    if (!recoveryTarget && loginIdentifier) {
                      setRecoveryTarget(loginIdentifier);
                    }
                  }}
                  className="text-[11px] font-bold text-teal-700 hover:text-teal-800 dark:text-teal-400 dark:hover:text-teal-300 underline cursor-pointer"
                >
                  {showRecoveryFlow
                    ? (language === 'np' ? 'सहायता बन्द गर्नुहोस्' : 'Hide help')
                    : emailRecoveryEnabled
                    ? (language === 'np' ? 'पासवर्ड बिर्सनुभयो? इमेलबाट रिकभर गर्नुहोस्' : 'Forgot password? Reset via Email')
                    : (language === 'np' ? 'लगइन समस्या भयो?' : 'Trouble signing in?')}
                </button>
              </div>
            </div>

            {/* Sign-In Help / Email OTP Recovery Card */}
            {showRecoveryFlow && (
              emailRecoveryEnabled ? (
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3 animate-in fade-in">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="w-7 h-7 rounded-xl bg-teal-600 text-white flex items-center justify-center shrink-0">
                      <Mail className="w-4 h-4" />
                    </div>
                    <div>
                      <h4 className="font-bold text-xs text-slate-900 dark:text-white">
                        Account Recovery via Email
                      </h4>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300">
                        Receive a 6-digit verification code to reset your password.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowRecoveryFlow(false)}
                    className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                {recoveryErrorMsg && (
                  <div className="p-2.5 rounded-xl bg-red-100/80 dark:bg-red-900/40 text-red-700 dark:text-red-300 text-[11px] font-semibold space-y-1.5">
                    <div className="flex items-start gap-1.5">
                      <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{recoveryErrorMsg}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => switchToRegisterWithPrefill(recoveryTarget)}
                      className="ml-5 underline font-bold text-slate-900 dark:text-white cursor-pointer"
                    >
                      Register a new patient account instead →
                    </button>
                  </div>
                )}

                {recoverySuccessMsg && (
                  <div className="p-2 rounded-xl bg-emerald-100/80 dark:bg-emerald-900/40 text-emerald-800 dark:text-emerald-300 text-[11px] font-semibold flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>{recoverySuccessMsg}</span>
                  </div>
                )}

                {!recoveryOtpSent ? (
                  <div className="space-y-2">
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                      Username or Registered Email:
                    </label>
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <UserIcon className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          name="xenon_recovery_identifier"
                          autoComplete="off"
                          value={recoveryTarget}
                          onChange={(e) => setRecoveryTarget(e.target.value)}
                          placeholder="Enter your username or registered email"
                          className="w-full pl-8 pr-3 py-2 rounded-xl bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleSendRecoveryOtp}
                        disabled={isSendingRecoveryOtp}
                        className="px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-700 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors shrink-0 disabled:opacity-50 whitespace-nowrap"
                      >
                        {isSendingRecoveryOtp ? (
                          <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        ) : (
                          <>
                            <Send className="w-3.5 h-3.5" />
                            <span>Send OTP</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5 pt-1 border-t border-slate-200 dark:border-slate-800">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                        Enter 6-Digit OTP Code:
                      </label>
                      <input
                        type="text"
                        maxLength={6}
                        value={recoveryEnteredOtp}
                        onChange={(e) => setRecoveryEnteredOtp(e.target.value.replace(/[^0-9]/g, ''))}
                        placeholder="••••••"
                        className="w-full text-center py-2 px-3 rounded-xl bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-sm font-mono tracking-[0.3em] font-bold text-teal-700 dark:text-teal-300 focus:outline-none focus:ring-2 focus:ring-teal-500"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                          New Password (min 8):
                        </label>
                        <div className="relative">
                          <input
                            type={showRecoveryNewPassword ? 'text' : 'password'}
                            value={recoveryNewPassword}
                            onChange={(e) => setRecoveryNewPassword(e.target.value)}
                            placeholder="Min 8 chars"
                            className="w-full px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                          />
                          <button
                            type="button"
                            onClick={() => setShowRecoveryNewPassword(!showRecoveryNewPassword)}
                            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400"
                          >
                            {showRecoveryNewPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                          Confirm Password:
                        </label>
                        <input
                          type={showRecoveryNewPassword ? 'text' : 'password'}
                          value={recoveryConfirmPassword}
                          onChange={(e) => setRecoveryConfirmPassword(e.target.value)}
                          placeholder="Re-enter password"
                          className="w-full px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white"
                        />
                      </div>
                    </div>

                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={handleSendRecoveryOtp}
                        disabled={isSendingRecoveryOtp}
                        className="px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCw className="w-3 h-3" />
                        <span>Resend OTP</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleVerifyOtpAndResetPassword}
                        disabled={isResettingPassword}
                        className="flex-1 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {isResettingPassword ? (
                          <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        ) : (
                          <>
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Verify &amp; Reset Password</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>
              ) : (
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-2.5 animate-in fade-in">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="font-bold text-xs text-slate-900 dark:text-white">
                      {language === 'np' ? 'नयाँ खाता वा Google साइन-इन प्रयोग गर्नुहोस्' : 'New Patient or Forgot Password'}
                    </h4>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 leading-relaxed">
                      {language === 'np'
                        ? 'आधिकारिक इमेल रिकभरी सक्रिय नहुँदा Google बाट सिधै प्रवेश गर्नुहोस् वा नयाँ बिरामी खाता दर्ता गर्नुहोस्।'
                        : 'Email password reset will unlock once the official Xenon Health mail server is connected. Use Continue with Google for instant access or register a new patient account.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowRecoveryFlow(false)}
                    className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={handleGoogleContinue}
                    disabled={loading}
                    className="px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-teal-600 hover:bg-slate-800 dark:hover:bg-teal-700 text-white font-bold text-[11px] cursor-pointer whitespace-nowrap"
                  >
                    Continue with Google
                  </button>
                  <button
                    type="button"
                    onClick={() => switchToRegisterWithPrefill()}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 font-bold text-[11px] cursor-pointer whitespace-nowrap"
                  >
                    Register New Patient Account
                  </button>
                </div>
              </div>
              )
            )}

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-700 text-white font-bold text-xs shadow-sm cursor-pointer transition-colors flex items-center justify-center gap-2 min-h-[42px] disabled:opacity-60"
            >
              {loading ? (
                <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                <>
                  <Lock className="w-3.5 h-3.5" />
                  <span>{language === 'np' ? 'प्रवेश गर्नुहोस्' : 'Sign In'}</span>
                </>
              )}
            </button>

            {/* Quick Switch to Doctor Enter */}
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <button
                type="button"
                onClick={() => {
                  setActiveTab('doctor-login');
                  setError('');
                }}
                className="w-full py-2 px-3 rounded-xl bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/50 dark:hover:bg-blue-900/50 text-blue-700 dark:text-blue-300 font-bold text-xs flex items-center justify-between transition-colors border border-blue-200 dark:border-blue-900 cursor-pointer"
              >
                <span className="flex items-center gap-1.5">
                  <Stethoscope className="w-3.5 h-3.5" />
                  <span>Are you a registered Doctor?</span>
                </span>
                <span className="underline">Enter as Doctor →</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setActiveTab('register-patient');
                  setError('');
                }}
                className="w-full py-2 px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 font-bold text-xs flex items-center justify-between transition-colors border border-emerald-200 dark:border-emerald-900 cursor-pointer"
              >
                <span className="flex items-center gap-1.5">
                  <UserIcon className="w-3.5 h-3.5" />
                  <span>New Patient?</span>
                </span>
                <span className="underline">Register New Patient Account →</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic('light');
                  onClose();
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs flex items-center justify-between transition-all border border-slate-200 dark:border-slate-700 cursor-pointer hover:scale-[1.01] active:scale-[0.98] group"
              >
                <span>{language === 'np' ? 'अहिले नै ब्राउज गर्नुहोस् (अतिथि)' : 'Explore as Guest'}</span>
                <span className="underline group-hover:no-underline transition-all">Browse Platform →</span>
              </button>
            </div>

            {/* Secure Area Indicator */}
            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>This is a secure medical terminal. All login events are audited and encrypted.</span>
            </div>
          </form>
          </div>
        )}

        {/* ========================================================================= */}
        {/* TAB 2: ENTER AS DOCTOR (Shows list of doctors, secret PIN masked) */}
        {/* ========================================================================= */}
        {activeTab === 'doctor-login' && (
          <div className="space-y-3.5 text-xs animate-in fade-in">
            {!selectedDoctorForAuth ? (
              <>
                <div className="p-3 rounded-2xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 text-blue-900 dark:text-blue-200">
                  <p className="font-bold text-xs">Choose Your Doctor Profile:</p>
                  <p className="text-[11px] text-blue-700 dark:text-blue-300 mt-0.5">
                    Click your name below to enter with your personal practitioner PIN.
                  </p>
                </div>

                <div className="space-y-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={doctorSearch}
                      onChange={(e) => setDoctorSearch(e.target.value)}
                      placeholder="Search doctor name, hospital or NMC number..."
                      className="w-full pl-8 pr-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <select
                    aria-label="Filter doctors by 77 districts and District Hospitals"
                    value={selectedDoctorDistrict}
                    onChange={(e) => setSelectedDoctorDistrict(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="all">All 77 Districts &amp; District Hospitals</option>
                    {NEPAL_PROVINCES.map((prov) => (
                      <optgroup key={prov} label={prov}>
                        {NEPAL_77_DISTRICTS.filter((d) => d.province === prov).map((d) => (
                          <option key={d.id} value={d.name}>
                            {d.name} · {d.hospitalName}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                  {selectedDoctorDistrict !== 'all' && getDistrictHospitalByDistrictName(selectedDoctorDistrict) && (
                    <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-300">
                      <span className="font-bold text-slate-900 dark:text-white">
                        {getDistrictHospitalByDistrictName(selectedDoctorDistrict)?.name}
                      </span>{' '}
                      · {getDistrictHospitalByDistrictName(selectedDoctorDistrict)?.phone}
                    </div>
                  )}
                </div>

                <div className="max-h-60 overflow-y-auto space-y-2 pr-1 scrollbar-thin">
                  {filteredDoctors.length === 0 ? (
                    <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 text-center text-[11px] text-slate-500 space-y-2">
                      <p>No practitioner currently assigned to {selectedDoctorDistrict}.</p>
                      <button
                        type="button"
                        onClick={() => setSelectedDoctorDistrict('all')}
                        className="px-3 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold cursor-pointer"
                      >
                        Show All Specialists
                      </button>
                    </div>
                  ) : (
                    filteredDoctors.map((doc) => (
                    <div
                      key={doc.id}
                      onClick={() => {
                        setSelectedDoctorForAuth(doc);
                        setDoctorPinInput('');
                        setError('');
                        setShowDocResetModal(false);
                      }}
                      className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] hover:border-blue-500 hover:shadow-xs cursor-pointer flex items-center justify-between transition-all group"
                    >
                      <div className="flex items-center gap-2.5">
                        <div className="w-9 h-9 rounded-xl bg-blue-100 dark:bg-blue-950/80 text-blue-700 dark:text-blue-300 font-bold flex items-center justify-center text-xs shrink-0 group-hover:bg-blue-600 group-hover:text-white transition-colors">
                          {doc.name.replace('Dr. ', '').charAt(0)}
                        </div>
                        <div>
                          <div className="font-bold text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                            {doc.name}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate max-w-[230px]">
                            <span className="font-mono text-blue-600 dark:text-blue-400 font-bold">{doc.nmc_number}</span> • {doc.specialty}
                          </div>
                        </div>
                      </div>

                      <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 group-hover:bg-blue-600 group-hover:text-white text-[11px] font-bold flex items-center gap-1 transition-all">
                        <span>Select</span>
                        <ChevronRight className="w-3 h-3" />
                      </span>
                    </div>
                  ))
                  )}
                </div>
              </>
            ) : (
              /* Doctor PIN Entry or First-Run PIN Claim Form */
              doctorClaimMode ? (
                <form onSubmit={handleDoctorClaimPinSubmit} className="space-y-3.5">
                  <div className="p-3.5 rounded-2xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 text-blue-900 dark:text-blue-200">
                    <p className="font-bold">Set Initial Practitioner PIN — {selectedDoctorForAuth.name}</p>
                    <p className="text-[11px] mt-0.5">
                      Choose a personal 4–16 character PIN to protect your clinical workspace.
                    </p>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-800 dark:text-slate-200 mb-1">
                      New Security PIN *
                    </label>
                    <input
                      type="password"
                      required
                      minLength={4}
                      maxLength={16}
                      value={doctorClaimPin}
                      onChange={(e) => setDoctorClaimPin(e.target.value)}
                      placeholder="••••"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1120] text-center font-mono font-bold text-base tracking-widest text-slate-900 dark:text-white"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-800 dark:text-slate-200 mb-1">
                      Confirm Security PIN *
                    </label>
                    <input
                      type="password"
                      required
                      minLength={4}
                      maxLength={16}
                      value={doctorClaimPinConfirm}
                      onChange={(e) => setDoctorClaimPinConfirm(e.target.value)}
                      placeholder="••••"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1120] text-center font-mono font-bold text-base tracking-widest text-slate-900 dark:text-white"
                    />
                  </div>

                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setDoctorClaimMode(false);
                        setError('');
                        setSuccessMsg('');
                      }}
                      className="px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold cursor-pointer"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      disabled={loading}
                      className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-xs cursor-pointer"
                    >
                      {loading ? 'Saving...' : 'Save PIN & Enter Workspace'}
                    </button>
                  </div>
                </form>
              ) : (
                <form onSubmit={handleDoctorEnterSubmit} className="space-y-3.5">
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <div className="w-10 h-10 rounded-xl bg-blue-600 text-white font-bold flex items-center justify-center text-sm shadow-xs shrink-0">
                        {selectedDoctorForAuth.name.replace('Dr. ', '').charAt(0)}
                      </div>
                      <div>
                        <div className="font-bold text-sm text-slate-900 dark:text-white">
                          {selectedDoctorForAuth.name}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          NMC: <span className="font-mono text-blue-600 dark:text-blue-400 font-bold">{selectedDoctorForAuth.nmc_number}</span> • {selectedDoctorForAuth.hospital}
                        </div>
                        <div className="mt-1">
                          <button
                            type="button"
                            onClick={() => handleVerifyDoctorNmc(selectedDoctorForAuth.nmc_number)}
                            className="inline-flex items-center gap-1 text-[10px] text-emerald-700 dark:text-emerald-300 font-bold bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/80 px-2 py-0.5 rounded border border-emerald-200 dark:border-emerald-800 transition-colors cursor-pointer"
                          >
                            <ShieldCheck className="w-3 h-3 text-emerald-600" />
                            <span>{isVerifyingNmc ? 'Verifying...' : 'Verify NMC License'}</span>
                          </button>
                        </div>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectedDoctorForAuth(null);
                        setDoctorPinInput('');
                        setDoctorClaimMode(false);
                        setError('');
                        setShowDocResetModal(false);
                      }}
                      className="text-xs text-blue-600 hover:underline font-bold cursor-pointer"
                    >
                      Change
                    </button>
                  </div>

                  {!showDocResetModal ? (
                    <>
                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="font-bold text-slate-800 dark:text-slate-200">
                            Enter Doctor Security PIN *
                          </label>
                          <span className="text-[10px] text-slate-400">Server verified</span>
                        </div>
                        <div className="relative">
                          <input
                            type={showDoctorPin ? 'text' : 'password'}
                            required
                            maxLength={16}
                            autoFocus
                            value={doctorPinInput}
                            onChange={(e) => setDoctorPinInput(e.target.value)}
                            placeholder="••••"
                            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1120] text-center font-mono font-bold text-base tracking-widest text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                          <button
                            type="button"
                            onClick={() => setShowDoctorPin(!showDoctorPin)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                          >
                            {showDoctorPin ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                          </button>
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={loading}
                        className="w-full py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-700 hover:from-blue-700 hover:to-indigo-800 text-white font-bold text-xs shadow-md shadow-blue-600/25 flex items-center justify-center gap-2 cursor-pointer transition-all min-h-[42px]"
                      >
                        {loading ? (
                          <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                        ) : (
                          <>
                            <KeyRound className="w-3.5 h-3.5" />
                            <span>
                              {selectedDoctorForAuth.pinConfigured === false
                                ? `Set Initial PIN & Enter`
                                : `Enter as ${selectedDoctorForAuth.name}`}
                            </span>
                          </>
                        )}
                      </button>

                      <div className="flex items-center justify-between text-[11px] pt-1 text-slate-500">
                        <span>Forgot Doctor PIN?</span>
                        <button
                          type="button"
                          onClick={() => {
                            setShowDocResetModal(true);
                            setError('');
                          }}
                          className="text-blue-600 dark:text-blue-400 font-bold hover:underline cursor-pointer"
                        >
                          Administrator PIN Reset Help
                        </button>
                      </div>
                    </>
                  ) : (
                    <div className="p-4 rounded-2xl bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 space-y-3 animate-in fade-in">
                      <div className="flex items-center gap-2 text-blue-900 dark:text-blue-200 font-bold">
                        <Mail className="w-4 h-4 text-blue-600" />
                        <span>Administrator PIN Reset Required</span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                        For clinical security, practitioner PIN resets must be issued exclusively by an authenticated System Administrator for {selectedDoctorForAuth.name}.
                      </p>

                      <button
                        type="button"
                        onClick={() => setShowDocResetModal(false)}
                        className="w-full py-2 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold cursor-pointer"
                      >
                        Back to PIN Sign-In
                      </button>
                    </div>
                  )}
                </form>
              )
            )}
          </div>
        )}

        {/* ========================================================================= */}
        {/* TAB 3: OLD REGISTRATION FOR PATIENTS (Complete & Comprehensive) */}
        {/* ========================================================================= */}
        {activeTab === 'register-patient' && (
          <div className="space-y-3 text-xs animate-in fade-in">
            <button
              type="button"
              disabled={loading}
              onClick={handleGoogleContinue}
              className="w-full py-2.5 px-4 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white font-bold text-xs shadow-xs flex items-center justify-center gap-2.5 cursor-pointer transition-all min-h-[42px] disabled:opacity-60"
            >
              <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
                <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
                <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
                <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
              </svg>
              <span>{language === 'np' ? 'Google मार्फत छिटो दर्ता' : 'Continue with Google (Instant Account)'}</span>
            </button>

          <form onSubmit={handlePatientRegisterSubmit} className="space-y-3 text-xs">
            <div className="p-3 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-900 dark:text-emerald-200">
              <p className="font-bold text-xs">New Patient Registration</p>
              <p className="text-[11px] text-emerald-700 dark:text-emerald-300 mt-0.5">
                Create your patient health account to schedule doctor appointments and unlock your Personal Health Vault.
              </p>
            </div>

            {/* Full Name */}
            <div>
              <label className="block font-bold text-slate-800 dark:text-slate-200 mb-1">
                {language === 'np' ? 'पूरा नाम *' : 'Full Name *'}
              </label>
              <input
                type="text"
                required
                value={patName}
                onChange={(e) => setPatName(e.target.value)}
                placeholder="e.g. Bikram Thapa or Anita Sharma"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-950 dark:text-white font-medium focus:ring-2 focus:ring-emerald-500 focus:outline-none"
              />
            </div>

            {/* Mobile & Email Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block font-bold text-slate-800 dark:text-slate-200 mb-1">
                  {language === 'np' ? 'मोबाइल नम्बर *' : 'Mobile Number *'}
                </label>
                <input
                  type="tel"
                  required
                  value={patPhone}
                  onChange={(e) => setPatPhone(e.target.value)}
                  placeholder="+977-9841..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-950 dark:text-white font-medium focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-800 dark:text-slate-200 mb-1">
                  {language === 'np' ? 'इमेल (ऐच्छिक)' : 'Email Address'}
                </label>
                <input
                  type="email"
                  value={patEmail}
                  onChange={(e) => setPatEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-950 dark:text-white font-medium focus:ring-2 focus:ring-emerald-500 focus:outline-none"
                />
              </div>
            </div>

            {/* Blood Group, Age & Gender */}
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block font-bold text-slate-800 dark:text-slate-200 mb-1">
                  {language === 'np' ? 'रक्त समूह' : 'Blood Group'}
                </label>
                <select
                  value={patBloodGroup}
                  onChange={(e) => setPatBloodGroup(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-950 dark:text-white font-bold"
                >
                  {['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].map((bg) => (
                    <option key={bg} value={bg}>
                      {bg}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-800 dark:text-slate-200 mb-1">
                  {language === 'np' ? 'उमेर' : 'Age'}
                </label>
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={patAge}
                  onChange={(e) => setPatAge(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-950 dark:text-white font-medium"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-800 dark:text-slate-200 mb-1">
                  {language === 'np' ? 'लिङ्ग' : 'Gender'}
                </label>
                <select
                  value={patGender}
                  onChange={(e) => setPatGender(e.target.value)}
                  className="w-full px-2.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-950 dark:text-white font-medium"
                >
                  <option value="Male">Male</option>
                  <option value="Female">Female</option>
                  <option value="Other">Other</option>
                </select>
              </div>
            </div>

            {/* District & Emergency Contact */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block font-bold text-slate-800 dark:text-slate-200 mb-1">
                  {language === 'np' ? 'जिल्ला (७७ जिल्ला) *' : 'District (All 77 Districts) *'}
                </label>
                <select
                  required
                  value={patDistrict}
                  onChange={(e) => setPatDistrict(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-950 dark:text-white font-medium"
                >
                  {NEPAL_PROVINCES.map((prov) => (
                    <optgroup key={prov} label={prov}>
                      {NEPAL_77_DISTRICTS.filter((d) => d.province === prov).map((d) => (
                        <option key={d.id} value={d.name}>
                          {d.name} ({d.hq})
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                {getDistrictHospitalByDistrictName(patDistrict) && (
                  <p className="mt-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 truncate">
                    Hospital: {getDistrictHospitalByDistrictName(patDistrict)?.name}
                  </p>
                )}
              </div>

              <div>
                <label className="block font-bold text-slate-800 dark:text-slate-200 mb-1">
                  {language === 'np' ? 'आपतकालीन सम्पर्क *' : 'Emergency SOS Phone *'}
                </label>
                <input
                  type="tel"
                  required
                  value={patEmergencyContact}
                  onChange={(e) => setPatEmergencyContact(e.target.value)}
                  placeholder="+977-984..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-950 dark:text-white font-medium"
                />
              </div>
            </div>

            {/* Password & Confirm Password */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block font-bold text-slate-800 dark:text-slate-200 mb-1">
                  {language === 'np' ? 'पासवर्ड सेट गर्नुहोस् *' : 'Create Password *'}
                </label>
                <div className="relative">
                  <input
                    type={showPatPassword ? 'text' : 'password'}
                    required
                    value={patPassword}
                    onChange={(e) => setPatPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-950 dark:text-white font-medium"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPatPassword(!showPatPassword)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    {showPatPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-800 dark:text-slate-200 mb-1">
                  {language === 'np' ? 'पासवर्ड पुन: पुष्टि' : 'Confirm Password'}
                </label>
                <input
                  type={showPatPassword ? 'text' : 'password'}
                  value={patConfirmPassword}
                  onChange={(e) => setPatConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-950 dark:text-white font-medium"
                />
              </div>
            </div>

            {/* Optional Medical Conditions / Allergies */}
            <div>
              <label className="block font-bold text-slate-800 dark:text-slate-200 mb-1">
                {language === 'np' ? 'एलर्जी वा पुरानो स्वास्थ्य समस्या (ऐच्छिक)' : 'Known Allergies / Medical Notes (Optional)'}
              </label>
              <input
                type="text"
                value={patAllergies}
                onChange={(e) => setPatAllergies(e.target.value)}
                placeholder="e.g. Penicillin allergy, mild hypertension"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-950 dark:text-white font-medium"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-700 hover:from-emerald-700 hover:to-teal-800 text-white font-bold text-xs shadow-md shadow-emerald-600/25 cursor-pointer transition-all hover:scale-[1.01] flex items-center justify-center gap-2 min-h-[42px]"
            >
              {loading ? (
                <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Complete Patient Registration &amp; Sign In</span>
                </>
              )}
            </button>
          </form>
          </div>
        )}

        {/* Official NMC Certificate Modal */}
        <NmcVerificationModal
          isOpen={Boolean(verifiedNmcCertificate)}
          onClose={() => setVerifiedNmcCertificate(null)}
          record={verifiedNmcCertificate}
          language={language}
        />
      </div>
    </div>
  );
};
