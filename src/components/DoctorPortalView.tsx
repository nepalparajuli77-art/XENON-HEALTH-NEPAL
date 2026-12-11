import React, { useState } from 'react';
import {
  Stethoscope,
  Lock,
  UserCheck,
  Video,
  FileText,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  Clock,
  Building2,
  Calendar,
  LogOut,
  ChevronRight,
  Search,
  Activity,
  Phone,
  ShieldCheck,
  FlaskConical,
  Plus,
  ArrowRight,
  X,
  Mail,
  KeyRound,
  Send,
  AlertTriangle
} from 'lucide-react';
import { Doctor, Hospital, Appointment, Prescription, LabReport, Language, User } from '../types';
import { t, INITIAL_HOSPITALS } from '../data/mockData';
import { NEPAL_77_DISTRICTS, NEPAL_PROVINCES, getDistrictHospitalByDistrictName } from '../data/nepal77Hospitals';
import { addActivityLog } from '../data/activityService';
import { api } from '../services/api';
import { canPersistClientPhi } from '../utils/clientVaultCrypto';

interface DoctorPortalViewProps {
  doctors: Doctor[];
  hospitals?: Hospital[];
  appointments: Appointment[];
  prescriptions: Prescription[];
  labReports: LabReport[];
  language: Language;
  currentUser?: User | null;
  onOpenVideoRoom: (apt: Appointment) => void;
  onIssueRxClick: () => void;
  onNavigateToXenon: () => void;
  onBookAppointmentForDoctor?: (doctor: Doctor) => void;
  onNavigateToPatientPortal?: () => void;
  onOpenHospital?: (hospitalId: string) => void;
  onUpdateDoctor?: (doctor: Doctor) => void;
  onDoctorLoginSuccess?: (doctor: Doctor, user: User) => void;
}

export const DoctorPortalView: React.FC<DoctorPortalViewProps> = ({
  doctors,
  hospitals = INITIAL_HOSPITALS,
  appointments,
  prescriptions,
  labReports,
  language,
  currentUser,
  onOpenVideoRoom,
  onIssueRxClick,
  onNavigateToXenon,
  onBookAppointmentForDoctor,
  onNavigateToPatientPortal,
  onOpenHospital,
  onUpdateDoctor,
  onDoctorLoginSuccess
}) => {
  const [selectedDoctor, setSelectedDoctor] = useState<Doctor | null>(() => {
    if (!api.getAuthToken() || currentUser?.role !== 'doctor' || !canPersistClientPhi()) {
      return null;
    }
    try {
      const saved = localStorage.getItem('xenon_logged_doctor_id');
      if (saved) {
        return doctors.find((d) => d.id === saved) || null;
      }
    } catch {
      // ignore
    }
    return null;
  });

  // Portal view mode: Patients can browse & book appointments; Doctors can enter clinical portal with PIN
  const [portalMode, setPortalMode] = useState<'patient-booking' | 'doctor-login'>(() => {
    return currentUser?.role === 'doctor' ? 'doctor-login' : 'patient-booking';
  });

  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState('');
  const [pinLoading, setPinLoading] = useState(false);
  const [pinClaimMode, setPinClaimMode] = useState(false);
  const [claimPinInput, setClaimPinInput] = useState('');
  const [claimPinConfirm, setClaimPinConfirm] = useState('');
  const [activeDoctorTab, setActiveDoctorTab] = useState<'booked-patients' | 'lab' | 'xenon' | 'telecom'>('booked-patients');
  const [doctorSearch, setDoctorSearch] = useState('');
  const [selectedDistrict, setSelectedDistrict] = useState('all');
  const [doctorToAuth, setDoctorToAuth] = useState<Doctor | null>(null);
  const [showResetModal, setShowResetModal] = useState(false);

  const handleSelectDoctorForAuth = (doc: Doctor) => {
    setDoctorToAuth(doc);
    setPinInput('');
    setPinError('');
    setPinClaimMode(false);
    setClaimPinInput('');
    setClaimPinConfirm('');
    setShowResetModal(false);
  };

  const handleVerifyPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!doctorToAuth) return;

    setPinError('');
    setPinLoading(true);
    try {
      const res = await api.doctorLogin(doctorToAuth.id, pinInput.trim());
      if (res.requiresPinClaim) {
        setPinClaimMode(true);
        setClaimPinInput('');
        setClaimPinConfirm('');
        setPinError('');
        return;
      }

      if (res.success && res.user) {
        const verifiedDoc = res.doctor || doctorToAuth;
        if (onUpdateDoctor) {
          onUpdateDoctor(verifiedDoc);
        }
        setSelectedDoctor(verifiedDoc);
        setDoctorToAuth(null);
        setPinError('');
        if (canPersistClientPhi()) {
          try {
            localStorage.setItem('xenon_logged_doctor_id', verifiedDoc.id);
          } catch {}
        }

        addActivityLog({
          actorType: 'doctor',
          actorName: verifiedDoc.name,
          action: 'Doctor Clinical Workspace Unlocked',
          category: 'security',
          details: `Doctor signed into OPD consultation portal (${verifiedDoc.nmc_number}).`,
          status: 'completed'
        });

        if (onDoctorLoginSuccess) {
          onDoctorLoginSuccess(verifiedDoc, res.user);
        }
      } else {
        setPinError(
          res.error ||
            (language === 'np'
              ? 'गलत पिन कोड। कृपया पुन: प्रयास गर्नुहोस्।'
              : 'Incorrect PIN. Please re-enter or contact your System Administrator.')
        );
      }
    } catch (err: any) {
      setPinError(err?.message || 'Unable to verify practitioner PIN.');
    } finally {
      setPinLoading(false);
    }
  };

  const handleClaimInitialPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!doctorToAuth) return;
    const val = claimPinInput.trim();
    if (val.length < 4 || val.length > 16) {
      setPinError('Practitioner PIN must be 4 to 16 characters.');
      return;
    }
    if (val !== claimPinConfirm.trim()) {
      setPinError('PIN confirmation does not match.');
      return;
    }

    setPinLoading(true);
    setPinError('');
    try {
      const res = await api.doctorClaimPin(doctorToAuth.id, val);
      if (res.success && res.user) {
        const verifiedDoc = res.doctor || doctorToAuth;
        if (onUpdateDoctor) {
          onUpdateDoctor(verifiedDoc);
        }
        setSelectedDoctor(verifiedDoc);
        setDoctorToAuth(null);
        setPinClaimMode(false);
        if (canPersistClientPhi()) {
          try {
            localStorage.setItem('xenon_logged_doctor_id', verifiedDoc.id);
          } catch {}
        }
        if (onDoctorLoginSuccess) {
          onDoctorLoginSuccess(verifiedDoc, res.user);
        }
      } else {
        setPinError(res.error || 'Failed to configure practitioner PIN.');
      }
    } catch (err: any) {
      setPinError(err?.message || 'Failed to configure practitioner PIN.');
    } finally {
      setPinLoading(false);
    }
  };

  const handleLogoutDoctor = () => {
    setSelectedDoctor(null);
    try {
      localStorage.removeItem('xenon_logged_doctor_id');
    } catch (err) {
      console.warn(err);
    }
  };

  const hospitalDistrictMap = new Map<string, string>();
  for (const h of hospitals) {
    if (h.id) hospitalDistrictMap.set(h.id, h.district);
    if (h.name) hospitalDistrictMap.set(h.name.toLowerCase(), h.district);
  }

  const selectedDistrictHospital =
    selectedDistrict === 'all'
      ? null
      : hospitals.find(
          (h) => h.district.toLowerCase() === selectedDistrict.toLowerCase() && h.id.startsWith('hosp_dist_')
        ) ||
        getDistrictHospitalByDistrictName(selectedDistrict) ||
        hospitals.find((h) => h.district.toLowerCase() === selectedDistrict.toLowerCase()) ||
        null;

  const filteredDoctors = doctors.filter((d) => {
    const matchesSearch =
      !doctorSearch.trim() ||
      d.name.toLowerCase().includes(doctorSearch.toLowerCase()) ||
      d.specialty.toLowerCase().includes(doctorSearch.toLowerCase()) ||
      d.hospital.toLowerCase().includes(doctorSearch.toLowerCase()) ||
      d.nmc_number.toLowerCase().includes(doctorSearch.toLowerCase());
    if (!matchesSearch) return false;
    if (selectedDistrict !== 'all') {
      const mapped =
        (d.hospital_id && hospitalDistrictMap.get(d.hospital_id)) ||
        hospitalDistrictMap.get((d.hospital || '').toLowerCase()) ||
        '';
      return (
        mapped.toLowerCase() === selectedDistrict.toLowerCase() ||
        (d.hospital || '').toLowerCase().includes(selectedDistrict.toLowerCase())
      );
    }
    return true;
  });

  // =========================================================================
  // STEP 1: Not authenticated yet
  // Doctor Staff Sign-In & Strict Patient Demarcation
  // =========================================================================
  if (!selectedDoctor) {
    return (
      <div className="space-y-5 animate-in fade-in max-w-7xl mx-auto px-2 sm:px-4">
        {/* Banner with Clear Patient vs Doctor Notice */}
        <div className="rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5">
            <div className={`w-12 h-12 rounded-2xl flex items-center justify-center font-bold shadow-md shrink-0 ${
              portalMode === 'patient-booking'
                ? 'bg-gradient-to-br from-emerald-600 to-teal-700 text-white shadow-emerald-600/20'
                : 'bg-gradient-to-br from-blue-600 to-indigo-700 text-white shadow-blue-600/20'
            }`}>
              {portalMode === 'patient-booking' ? (
                <Calendar className="w-6 h-6" />
              ) : (
                <Stethoscope className="w-6 h-6" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h2 className="text-base sm:text-xl font-black text-slate-900 dark:text-white">
                  {portalMode === 'patient-booking'
                    ? (language === 'np' ? 'विशेषज्ञ डाक्टरसँग अपोइन्टमेन्ट लिनुहोस्' : 'Book Specialist Doctor Appointment')
                    : 'Doctor Clinical Portal — Medical Practitioner Sign-In'}
                </h2>
                <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider border ${
                  portalMode === 'patient-booking'
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                    : 'bg-blue-100 text-blue-800 dark:bg-blue-950/80 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                }`}>
                  {portalMode === 'patient-booking'
                    ? `Patient: ${currentUser?.full_name || 'Nepal Parajuli'}`
                    : 'Doctor Staff Only'}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 max-w-2xl">
                {portalMode === 'patient-booking'
                  ? 'Select any verified Nepal Medical Council (NMC) specialist below to schedule your OPD clinic visit or HD video consultation.'
                  : 'This portal is strictly reserved for Nepal Medical Council (NMC) licensed practitioners to manage appointments and consult with booked patients.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0 self-start md:self-auto">
            {portalMode === 'patient-booking' ? (
              <button
                onClick={() => setPortalMode('doctor-login')}
                className="px-4 py-2.5 rounded-xl bg-blue-50 hover:bg-blue-100 dark:bg-blue-950/50 dark:hover:bg-blue-900/60 text-blue-700 dark:text-blue-300 text-xs font-bold transition-all cursor-pointer border border-blue-200 dark:border-blue-800 flex items-center gap-1.5 min-h-[42px]"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Doctor Staff Sign-In →</span>
              </button>
            ) : (
              <button
                onClick={() => setPortalMode('patient-booking')}
                className="px-4 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 text-xs font-bold transition-all cursor-pointer border border-emerald-200 dark:border-emerald-800 flex items-center gap-1.5 min-h-[42px]"
              >
                <Calendar className="w-3.5 h-3.5" />
                <span>← Back to Book Appointment</span>
              </button>
            )}

            {onNavigateToPatientPortal && (
              <button
                onClick={onNavigateToPatientPortal}
                className="px-4 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold transition-all cursor-pointer border border-slate-200 dark:border-slate-700 flex items-center gap-1.5 min-h-[42px]"
              >
                <span>Dashboard</span>
              </button>
            )}
          </div>
        </div>

        {/* Doctor Search, 77-District Filter & Mode Switch */}
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
          <div className="flex flex-col sm:flex-row gap-2.5 flex-1">
            <div className="relative flex-1">
              <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={doctorSearch}
                onChange={(e) => setDoctorSearch(e.target.value)}
                placeholder="Search practitioner by name, specialty, NMC number or hospital..."
                className="w-full pl-9 pr-4 py-2.5 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 shadow-xs"
              />
            </div>

            <select
              aria-label="Filter by Nepal 77 districts and District Hospitals"
              value={selectedDistrict}
              onChange={(e) => setSelectedDistrict(e.target.value)}
              className="px-3.5 py-2.5 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600 shadow-xs cursor-pointer"
            >
              <option value="all">
                {language === 'np' ? 'सबै ७७ जिल्ला अस्पताल' : 'All 77 Districts & Hospitals'}
              </option>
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
          </div>

          <div className="flex items-center gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 self-start sm:self-auto shrink-0">
            <button
              onClick={() => setPortalMode('patient-booking')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                portalMode === 'patient-booking'
                  ? 'bg-white dark:bg-[#0F172A] text-emerald-700 dark:text-emerald-400 shadow-xs border border-slate-200/80 dark:border-slate-700'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>Book Appointment</span>
            </button>
            <button
              onClick={() => setPortalMode('doctor-login')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                portalMode === 'doctor-login'
                  ? 'bg-white dark:bg-[#0F172A] text-blue-700 dark:text-blue-400 shadow-xs border border-slate-200/80 dark:border-slate-700'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Lock className="w-3.5 h-3.5" />
              <span>Doctor Staff PIN</span>
            </button>
          </div>
        </div>

        {selectedDistrictHospital && (
          <div className="p-3.5 rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
            <div className="min-w-0">
              <div className="font-bold text-slate-900 dark:text-white truncate">
                {selectedDistrictHospital.name}
              </div>
              <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
                {selectedDistrictHospital.address} · Tel: {selectedDistrictHospital.phone} · {selectedDistrictHospital.beds} beds
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {onOpenHospital && (
                <button
                  type="button"
                  onClick={() => onOpenHospital(selectedDistrictHospital.id)}
                  className="px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold cursor-pointer"
                >
                  Open District Hospital →
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedDistrict('all')}
                className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 font-semibold cursor-pointer"
              >
                All Districts
              </button>
            </div>
          </div>
        )}

        {/* Doctor Profiles Grid (Maintains exact targeted CSS selector hierarchy) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {filteredDoctors.length === 0 && (
            <div className="col-span-full p-8 text-center rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 space-y-3">
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {selectedDistrictHospital
                  ? `No practitioners directly filtered under ${selectedDistrict}. Emergency & OPD services are active at ${selectedDistrictHospital.name}.`
                  : 'No practitioners match your current search or district filter.'}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {selectedDistrictHospital && onOpenHospital && (
                  <button
                    type="button"
                    onClick={() => onOpenHospital(selectedDistrictHospital.id)}
                    className="px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold cursor-pointer"
                  >
                    Open {selectedDistrictHospital.name}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setDoctorSearch('');
                    setSelectedDistrict('all');
                  }}
                  className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-bold cursor-pointer"
                >
                  Show All Practitioners
                </button>
              </div>
            </div>
          )}
          {filteredDoctors.map((doc) => (
            <div
              key={doc.id}
              onClick={() => {
                if (portalMode === 'doctor-login') {
                  handleSelectDoctorForAuth(doc);
                } else {
                  if (onBookAppointmentForDoctor) {
                    onBookAppointmentForDoctor(doc);
                  }
                }
              }}
              className="group p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 shadow-xs hover:border-blue-500 dark:hover:border-blue-500 hover:shadow-md transition-all cursor-pointer flex flex-col justify-between"
            >
              <div>
                <div className="flex items-start justify-between gap-2.5 mb-2.5">
                  <div className="flex items-center gap-2.5">
                    <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-900 flex items-center justify-center font-bold text-sm shrink-0">
                      {doc.name.replace('Dr. ', '').charAt(0)}
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white group-hover:text-blue-600 dark:group-hover:text-blue-400 transition-colors">
                        {doc.name}
                      </h3>
                      <span className="text-[10px] font-mono text-blue-600 dark:text-blue-400 font-bold">
                        {doc.nmc_number}
                      </span>
                    </div>
                  </div>

                  <span
                    className={`px-2 py-0.5 rounded-full text-[9px] font-bold ${
                      doc.available
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900'
                        : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400 border border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {doc.available ? 'Available' : 'Busy'}
                  </span>
                </div>

                <p className="text-xs font-medium text-slate-800 dark:text-slate-200">
                  {doc.specialty}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  {doc.hospital}
                </p>
              </div>

              {/* Exact matching footer hierarchy */}
              <div className="mt-3.5 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-xs">
                <span className="font-bold text-slate-900 dark:text-white">
                  NPR {doc.fee_npr}
                </span>
                <span className="inline-flex items-center gap-1 font-bold text-blue-600 dark:text-blue-400 text-xs">
                  <span
                    onClick={(e) => {
                      e.stopPropagation();
                      if (portalMode === 'doctor-login') {
                        handleSelectDoctorForAuth(doc);
                      } else {
                        if (onBookAppointmentForDoctor) {
                          onBookAppointmentForDoctor(doc);
                        }
                      }
                    }}
                    className={
                      portalMode === 'doctor-login'
                        ? 'px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 group-hover:bg-blue-600 group-hover:text-white transition-all shadow-2xs cursor-pointer'
                        : 'px-3 py-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white font-bold text-xs shadow-sm shadow-blue-500/25 flex items-center gap-1.5 transition-all cursor-pointer'
                    }
                  >
                    {portalMode === 'doctor-login' ? (
                      'Enter with PIN'
                    ) : (
                      <>
                        <Calendar className="w-3.5 h-3.5" />
                        <span>{language === 'np' ? 'अपोइन्टमेन्ट लिनुहोस्' : 'Book Appointment'}</span>
                      </>
                    )}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5 group-hover:translate-x-0.5 transition-transform" />
                </span>
              </div>
            </div>
          ))}
        </div>

        {/* PIN Verification & Reset Modal */}
        {doctorToAuth && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-2xl animate-in fade-in">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center font-bold text-sm">
                    {doctorToAuth.name.replace('Dr. ', '').charAt(0)}
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      {doctorToAuth.name}
                    </h3>
                    <p className="text-[10px] font-mono text-blue-600 dark:text-blue-400 font-bold">
                      {doctorToAuth.nmc_number}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => setDoctorToAuth(null)}
                  className="p-1 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {pinClaimMode ? (
                <form onSubmit={handleClaimInitialPin} className="mt-4 space-y-3.5">
                  <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-900 text-xs text-blue-900 dark:text-blue-200">
                    Set an initial 4–16 character security PIN for {doctorToAuth.name}.
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                      New Security PIN *
                    </label>
                    <input
                      type="password"
                      required
                      minLength={4}
                      maxLength={16}
                      value={claimPinInput}
                      onChange={(e) => setClaimPinInput(e.target.value)}
                      placeholder="••••"
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-center font-mono text-lg tracking-widest text-slate-900 dark:text-white"
                      autoFocus
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                      Confirm Security PIN *
                    </label>
                    <input
                      type="password"
                      required
                      minLength={4}
                      maxLength={16}
                      value={claimPinConfirm}
                      onChange={(e) => setClaimPinConfirm(e.target.value)}
                      placeholder="••••"
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-center font-mono text-lg tracking-widest text-slate-900 dark:text-white"
                    />
                  </div>
                  {pinError && (
                    <p className="text-xs font-bold text-red-600 dark:text-red-400 text-center">
                      {pinError}
                    </p>
                  )}
                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => setPinClaimMode(false)}
                      className="px-3.5 py-2 rounded-xl text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 font-bold text-xs cursor-pointer min-h-[40px]"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      disabled={pinLoading}
                      className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-xs cursor-pointer min-h-[40px]"
                    >
                      {pinLoading ? 'Saving...' : 'Save PIN & Unlock'}
                    </button>
                  </div>
                </form>
              ) : !showResetModal ? (
                <form onSubmit={handleVerifyPin} className="mt-4 space-y-3.5">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 dark:text-slate-200 mb-1">
                      Enter Doctor Security PIN
                    </label>
                    <input
                      type="password"
                      maxLength={16}
                      value={pinInput}
                      onChange={(e) => setPinInput(e.target.value)}
                      placeholder="••••"
                      className="w-full px-3 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-center font-mono text-lg tracking-widest text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                      autoFocus
                    />
                  </div>

                  {pinError && (
                    <p className="text-xs font-bold text-red-600 dark:text-red-400 text-center">
                      {pinError}
                    </p>
                  )}

                  <div className="pt-1 text-center">
                    <button
                      type="button"
                      onClick={() => setShowResetModal(true)}
                      className="text-xs font-bold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer inline-flex items-center gap-1"
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      <span>Forgot PIN? Request Administrator Reset</span>
                    </button>
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => setDoctorToAuth(null)}
                      className="px-3.5 py-2 rounded-xl text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 font-bold text-xs cursor-pointer min-h-[40px]"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={pinLoading}
                      className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-xs cursor-pointer min-h-[40px]"
                    >
                      {pinLoading ? 'Verifying...' : 'Unlock Workspace'}
                    </button>
                  </div>
                </form>
              ) : (
                <div className="mt-4 space-y-3.5 text-xs">
                  <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-900">
                    <div className="flex items-center gap-1.5 font-bold text-blue-900 dark:text-blue-300 text-xs">
                      <Mail className="w-4 h-4 text-blue-600" />
                      <span>Administrator PIN Reset</span>
                    </div>
                    <p className="text-[11px] text-blue-800/90 dark:text-blue-300/80 mt-1 leading-relaxed">
                      For practitioner security, PIN resets are issued exclusively by an authenticated System Administrator in the Admin Console. Contact:
                    </p>
                    <div className="mt-1.5 font-mono font-bold text-xs text-blue-950 dark:text-white bg-white/80 dark:bg-slate-900 px-2 py-1 rounded border border-blue-200 dark:border-blue-800">
                      nepal.parajuli.77@gmail.com
                    </div>
                  </div>

                  <div className="text-center pt-1">
                    <button
                      type="button"
                      onClick={() => setShowResetModal(false)}
                      className="text-xs font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                    >
                      ← Back to PIN Entry
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // =========================================================================
  // STEP 2: DOCTOR AUTHENTICATED
  // Only shows patients who booked appointment. No other doctors displayed!
  // =========================================================================

  const bookedAppointments = appointments.filter(
    (apt) =>
      apt.doctor_id === selectedDoctor.id ||
      apt.doctor_name.toLowerCase().includes(selectedDoctor.name.toLowerCase()) ||
      selectedDoctor.name.toLowerCase().includes(apt.doctor_name.toLowerCase())
  );

  const bookedPatientNames: string[] = Array.from(new Set(bookedAppointments.map((a) => a.patient_name)));

  const relevantLabReports = labReports.filter((r) =>
    bookedPatientNames.some((pName: string) => pName.toLowerCase() === r.patient_name.toLowerCase())
  );

  return (
    <div className="space-y-5 animate-in fade-in max-w-7xl mx-auto px-2 sm:px-4">
      {/* Doctor Workspace Header */}
      <div className="rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-xs flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="flex items-center gap-3.5">
          <div className="w-12 h-12 rounded-xl bg-blue-600 text-white flex items-center justify-center font-bold text-lg shadow-xs shrink-0">
            {selectedDoctor.name.replace('Dr. ', '').charAt(0)}
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base sm:text-lg font-black text-slate-900 dark:text-white">
                {selectedDoctor.name}
              </h2>
              <span className="px-2 py-0.5 rounded-md bg-blue-100 text-blue-800 dark:bg-blue-950/80 dark:text-blue-300 text-[10px] font-mono font-bold">
                {selectedDoctor.nmc_number}
              </span>
              <span className="px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 text-[10px] font-bold">
                Doctor Session Active
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              {selectedDoctor.specialty} • {selectedDoctor.hospital} • Fee: NPR {selectedDoctor.fee_npr}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 self-start md:self-auto flex-wrap">
          <button
            onClick={onIssueRxClick}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold shadow-xs cursor-pointer flex items-center gap-1.5 transition-colors"
          >
            <FileText className="w-4 h-4" />
            <span>+ Write Prescription</span>
          </button>

          <button
            onClick={handleLogoutDoctor}
            className="min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold transition-colors cursor-pointer flex items-center gap-1.5"
          >
            <LogOut className="w-4 h-4 text-red-500" />
            <span>Sign Out / Switch Doctor</span>
          </button>
        </div>
      </div>

      {/* Workspace Navigation Tabs */}
      <div className="flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto scrollbar-none">
        <button
          onClick={() => setActiveDoctorTab('booked-patients')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap min-h-[38px] ${
            activeDoctorTab === 'booked-patients'
              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <UserCheck className="w-4 h-4 text-blue-600" />
          <span>Patients who booked appointment ({bookedAppointments.length})</span>
        </button>

        <button
          onClick={() => setActiveDoctorTab('lab')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap min-h-[38px] ${
            activeDoctorTab === 'lab'
              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <FlaskConical className="w-4 h-4 text-indigo-600" />
          <span>Patient Diagnostic Files ({relevantLabReports.length})</span>
        </button>

        <button
          onClick={() => setActiveDoctorTab('xenon')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap min-h-[38px] ${
            activeDoctorTab === 'xenon'
              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Sparkles className="w-4 h-4 text-amber-500" />
          <span>Xenon AI Assistant</span>
        </button>

        <button
          onClick={() => setActiveDoctorTab('telecom')}
          className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-all cursor-pointer whitespace-nowrap min-h-[38px] ${
            activeDoctorTab === 'telecom'
              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Video className="w-4 h-4 text-emerald-600" />
          <span>Telecommunications Room</span>
        </button>
      </div>

      {/* TAB 1: ONLY PATIENTS WHO BOOKED APPOINTMENT */}
      {activeDoctorTab === 'booked-patients' && (
        <div className="space-y-3">
          {bookedAppointments.length === 0 ? (
            <div className="p-8 text-center bg-white dark:bg-[#0F172A] rounded-2xl border border-slate-200 dark:border-slate-800 shadow-xs">
              <UserCheck className="w-10 h-10 text-slate-400 mx-auto mb-2" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                No Booked Appointments Yet
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 max-w-md mx-auto">
                No patients have booked appointments with {selectedDoctor.name} at this time. Patients who book a consultation with you will appear right here.
              </p>
              {onBookAppointmentForDoctor && (
                <button
                  onClick={() => onBookAppointmentForDoctor(selectedDoctor)}
                  className="mt-4 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs shadow-xs cursor-pointer inline-flex items-center gap-1.5 transition-colors min-h-[42px]"
                >
                  <Plus className="w-4 h-4" />
                  <span>Simulate Patient Booking (Nepal Parajuli)</span>
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              <div className="text-xs font-bold text-slate-600 dark:text-slate-400 px-1">
                Patients who booked consultations with {selectedDoctor.name}:
              </div>

              {bookedAppointments.map((apt) => (
                <div
                  key={apt.id}
                  className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                >
                  <div className="flex items-start gap-3.5">
                    <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-red-600 to-blue-700 text-white flex items-center justify-center font-bold text-base shadow-xs shrink-0">
                      {apt.patient_name.charAt(0)}
                    </div>
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="font-bold text-sm text-slate-900 dark:text-white">
                          {apt.patient_name}
                        </h4>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 text-[10px] font-bold">
                          {apt.status}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 dark:bg-blue-950/70 dark:text-blue-300 border border-blue-200 dark:border-blue-800 text-[10px] font-bold">
                          {apt.type}
                        </span>
                      </div>

                      <p className="text-xs text-slate-700 dark:text-slate-300 font-medium mt-1">
                        Scheduled for: <b className="text-slate-900 dark:text-white">{apt.date} ({apt.time})</b>
                      </p>

                      {apt.symptoms && (
                        <p className="text-xs text-slate-500 mt-1">
                          Reported Symptoms: <span className="text-slate-700 dark:text-slate-300 italic">"{apt.symptoms}"</span>
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 self-end sm:self-center flex-wrap">
                    {apt.type.includes('Video') && (
                      <button
                        onClick={() => onOpenVideoRoom(apt)}
                        className="min-h-[40px] px-3.5 py-2 rounded-xl bg-gradient-to-r from-red-600 to-blue-700 text-white font-bold text-xs shadow-xs cursor-pointer flex items-center gap-1.5 transition-transform hover:scale-102"
                      >
                        <Video className="w-4 h-4" />
                        <span>Start Video OPD</span>
                      </button>
                    )}

                    <button
                      onClick={onIssueRxClick}
                      className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-900 dark:text-white text-xs font-bold transition-colors cursor-pointer flex items-center gap-1"
                    >
                      <FileText className="w-4 h-4 text-blue-600" />
                      <span>Issue Rx</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: PATIENT LAB & DIAGNOSTIC FILES */}
      {activeDoctorTab === 'lab' && (
        <div className="rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-3">
          <div className="flex items-center gap-2">
            <FlaskConical className="w-5 h-5 text-indigo-600" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Patient Medical Records &amp; Diagnostic Vault
            </h3>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Files and diagnostic reports uploaded by patients who booked consultations with you.
          </p>

          {relevantLabReports.length === 0 ? (
            <div className="p-6 text-center bg-slate-50 dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800">
              <FlaskConical className="w-6 h-6 text-slate-400 mx-auto mb-1" />
              <p className="text-xs text-slate-700 dark:text-slate-300 font-medium">
                No external diagnostic files uploaded yet for your booked patients.
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Patients can upload blood tests and X-rays directly from their Personal Health Vault.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {relevantLabReports.map((lab) => (
                <div
                  key={lab.id}
                  className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-900/50 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3">
                    <FlaskConical className="w-4 h-4 text-indigo-600 shrink-0" />
                    <div>
                      <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                        {lab.test_name} ({lab.category})
                      </h4>
                      <p className="text-[11px] text-slate-500">
                        Patient: <b>{lab.patient_name}</b> • Date: {lab.date} • Lab: {lab.lab_name}
                      </p>
                    </div>
                  </div>

                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300">
                    {lab.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: XENON AI CLINICAL ASSISTANT */}
      {activeDoctorTab === 'xenon' && (
        <div className="rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-amber-500" />
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Xenon AI Doctor Copilot &amp; Drug Checker
                </h3>
                <p className="text-xs text-slate-500">
                  Clinical decision support, drug interaction checks, and high-altitude dosing calculations.
                </p>
              </div>
            </div>

            <button
              onClick={onNavigateToXenon}
              className="px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold text-xs shadow-xs cursor-pointer flex items-center gap-1 min-h-[40px]"
            >
              <span>Open Full AI Triage</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60">
              <span className="text-xs font-bold text-slate-900 dark:text-white block mb-1">
                💊 Drug Interaction Alert
              </span>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                Automated contraindication checks across anti-hypertensives, cardiac drugs, and pediatric dosing.
              </p>
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60">
              <span className="text-xs font-bold text-slate-900 dark:text-white block mb-1">
                🏔️ Altitude Guidelines
              </span>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                Protocols for Acute Mountain Sickness (AMS), HAPE, SpO2 altitude thresholds, and Diamox dosing.
              </p>
            </div>

            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60">
              <span className="text-xs font-bold text-slate-900 dark:text-white block mb-1">
                📝 Auto-Summary Rx
              </span>
              <p className="text-[11px] text-slate-600 dark:text-slate-400">
                Transcribe symptoms into structured medical notes and digital Nepal Medical Council Rx slips.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: TELECOMMUNICATIONS ROOM */}
      {activeDoctorTab === 'telecom' && (
        <div className="rounded-2xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 p-5 shadow-xs space-y-4">
          <div className="flex items-center gap-2">
            <Video className="w-5 h-5 text-emerald-600" />
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Telecommunications &amp; Encrypted OPD Video Room
              </h3>
              <p className="text-xs text-slate-500">
                High-definition WebRTC video consults with noise reduction and secure end-to-end encryption.
              </p>
            </div>
          </div>

          <div className="p-5 rounded-2xl bg-gradient-to-br from-slate-900 to-blue-950 text-white flex flex-col sm:flex-row items-center justify-between gap-4">
            <div>
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-bold border border-emerald-500/30">
                WebRTC Operational
              </span>
              <h4 className="text-sm font-bold mt-1.5">
                Doctor Dedicated OPD Line
              </h4>
              <p className="text-xs text-slate-300 mt-0.5">
                Join scheduled patient video rooms or initiate an ad-hoc emergency hotline consultation.
              </p>
            </div>

            {bookedAppointments[0] ? (
              <button
                onClick={() => onOpenVideoRoom(bookedAppointments[0])}
                className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs shadow-xs cursor-pointer flex items-center gap-1.5 min-h-[42px] whitespace-nowrap"
              >
                <Video className="w-4 h-4" />
                <span>Launch OPD with {bookedAppointments[0].patient_name}</span>
              </button>
            ) : (
              <div className="text-xs text-slate-400">
                No active video appointment waiting
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
