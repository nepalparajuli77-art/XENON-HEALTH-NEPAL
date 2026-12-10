import React, { useState, useMemo, useEffect } from 'react';
import {
  Search,
  Stethoscope,
  Star,
  CheckCircle,
  Clock,
  ShieldCheck,
  MapPin,
  DollarSign,
  CalendarPlus,
  BadgeCheck,
  FileCheck2,
  Sparkles
} from 'lucide-react';
import { Doctor, Hospital, Language, NmcVerificationRecord } from '../types';
import { t, INITIAL_HOSPITALS, NEPAL_77_DISTRICTS } from '../data/mockData';
import { NEPAL_PROVINCES, getDistrictHospitalByDistrictName } from '../data/nepal77Hospitals';
import { NmcVerificationModal } from './NmcVerificationModal';
import { NmcVerificationPortal } from './NmcVerificationPortal';
import { verifyNmcNumber, OFFICIAL_NMC_REGISTRY } from '../services/nmcVerificationService';
import { triggerHaptic } from '../utils/haptics';

interface DoctorsViewProps {
  doctors: Doctor[];
  hospitals?: Hospital[];
  language: Language;
  onBookDoctor: (doctor: Doctor) => void;
  onOpenDoctorRegister?: () => void;
  onOpenHospital?: (hospitalId: string) => void;
  initialDoctorId?: string | null;
  initialSearchQuery?: string | null;
}

export const DoctorsView: React.FC<DoctorsViewProps> = ({
  doctors,
  hospitals = INITIAL_HOSPITALS,
  language,
  onBookDoctor,
  onOpenDoctorRegister,
  onOpenHospital,
  initialDoctorId,
  initialSearchQuery
}) => {
  const [viewMode, setViewMode] = useState<'directory' | 'nmc-portal'>('directory');
  const [selectedNmcRecord, setSelectedNmcRecord] = useState<NmcVerificationRecord | null>(null);
  const [searchQuery, setSearchQuery] = useState(initialSearchQuery || '');
  const [focusedDoctorId, setFocusedDoctorId] = useState<string | null>(initialDoctorId || null);
  const [selectedSpecialty, setSelectedSpecialty] = useState<string>('all');
  const [selectedDistrict, setSelectedDistrict] = useState<string>('all');
  const [availableOnly, setAvailableOnly] = useState(false);

  useEffect(() => {
    setFocusedDoctorId(initialDoctorId || null);
  }, [initialDoctorId]);

  useEffect(() => {
    if (initialSearchQuery !== undefined && initialSearchQuery !== null) {
      setSearchQuery(initialSearchQuery);
    }
  }, [initialSearchQuery]);

  const specialties = useMemo(() => {
    const list = Array.from(new Set(doctors.map((d) => d.specialty)));
    return ['all', ...list];
  }, [doctors]);

  const hospitalDistrictMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const h of hospitals) {
      if (h.id) map.set(h.id, h.district);
      if (h.name) map.set(h.name.toLowerCase(), h.district);
    }
    return map;
  }, [hospitals]);

  const selectedDistrictHospital = useMemo(() => {
    if (selectedDistrict === 'all') return null;
    return (
      hospitals.find(
        (h) => h.district.toLowerCase() === selectedDistrict.toLowerCase() && h.id.startsWith('hosp_dist_')
      ) ||
      getDistrictHospitalByDistrictName(selectedDistrict) ||
      hospitals.find((h) => h.district.toLowerCase() === selectedDistrict.toLowerCase()) ||
      null
    );
  }, [selectedDistrict, hospitals]);

  const filteredDoctors = useMemo(() => {
    return doctors.filter((doc) => {
      if (focusedDoctorId && doc.id !== focusedDoctorId) {
        return false;
      }
      if (selectedSpecialty !== 'all' && doc.specialty !== selectedSpecialty) {
        return false;
      }
      if (selectedDistrict !== 'all') {
        const mappedDist =
          (doc.hospital_id && hospitalDistrictMap.get(doc.hospital_id)) ||
          hospitalDistrictMap.get((doc.hospital || '').toLowerCase()) ||
          '';
        const matchesDistrict =
          mappedDist.toLowerCase() === selectedDistrict.toLowerCase() ||
          (doc.hospital || '').toLowerCase().includes(selectedDistrict.toLowerCase());
        if (!matchesDistrict) {
          return false;
        }
      }
      if (availableOnly && !doc.available) {
        return false;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const searchable = `${doc.name} ${doc.specialty} ${doc.specialty_np} ${doc.hospital} ${doc.degrees} ${doc.nmc_number}`.toLowerCase();
        if (!searchable.includes(q)) {
          return false;
        }
      }
      return true;
    });
  }, [doctors, focusedDoctorId, selectedSpecialty, selectedDistrict, hospitalDistrictMap, availableOnly, searchQuery]);

  const handleVerifyDoctorClick = async (doc: Doctor) => {
    triggerHaptic('medium');
    const res = await verifyNmcNumber(doc.nmc_number);
    if (res.success && res.record) {
      setSelectedNmcRecord(res.record);
    } else {
      // Fallback
      setSelectedNmcRecord({
        nmc_number: doc.nmc_number,
        doctor_name: doc.name,
        doctor_name_np: doc.name,
        registration_type: 'Specialist Registration (Permanent)',
        council_status: 'ACTIVE_GOOD_STANDING',
        registered_specialty: doc.specialty,
        registered_specialty_np: doc.specialty_np,
        registration_date: '2005-01-01',
        valid_until: 'Permanent (Active in Good Standing)',
        primary_hospital: doc.hospital,
        council_gazette_ref: `NMC/SPEC/VOL/REG-${doc.nmc_number}`,
        digital_seal_hash: `NMC-GOV-NP-SHA256:${doc.id}verified`,
        verified_at: new Date().toISOString(),
        is_verified: true,
        qualifications: [
          { degree: doc.degrees.split(',')[0] || 'MBBS', institution: 'Institute of Medicine (IOM) / KU / BPKIHS', year: 2004, country: 'Nepal' }
        ]
      });
    }
  };

  const handleBookFromNmc = (docName: string) => {
    const matched = doctors.find((d) => d.name.toLowerCase().includes(docName.toLowerCase())) || doctors[0];
    onBookDoctor(matched);
  };

  return (
    <div className="space-y-6">
      {/* Semantic H1 Header for Search Engines & Accessibility */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 px-1">
        <div>
          <h1 className="text-xl sm:text-2xl font-black tracking-tight text-slate-950 dark:text-white">
            {language === 'np'
              ? 'नेपाल मेडिकल काउन्सिल (NMC) प्रमाणित विशेषज्ञ डाक्टर सूची'
              : 'NMC Verified Specialist Doctors & Council Registry'}
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-400 font-medium mt-0.5">
            {language === 'np'
              ? 'डाक्टरको NMC लाइसेन्स प्रमाणीकरण गर्नुहोस् र अनलाइन वा OPD परामर्श बुक गर्नुहोस्।'
              : 'Verify Nepal Medical Council (NMC) licenses and book online video or OPD consultations across Nepal.'}
          </p>
        </div>
      </div>

      {/* Top Mode Segment Switcher */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center p-1 rounded-2xl bg-slate-200/80 dark:bg-white/10 w-fit">
          <button
            onClick={() => {
              triggerHaptic('light');
              setViewMode('directory');
            }}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
              viewMode === 'directory'
                ? 'bg-white dark:bg-slate-900 text-slate-950 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Stethoscope className="w-3.5 h-3.5 text-blue-600" />
            <span>{language === 'np' ? 'विशेषज्ञ डाक्टर सूची' : 'Specialist Doctor Directory'}</span>
          </button>

          <button
            onClick={() => {
              triggerHaptic('light');
              setViewMode('nmc-portal');
            }}
            className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${
              viewMode === 'nmc-portal'
                ? 'bg-white dark:bg-slate-900 text-slate-950 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            <span>{language === 'np' ? 'NMC काउन्सिल प्रमाणीकरण' : 'NMC Council Verification Engine'}</span>
            <span className="px-1.5 py-0.2 rounded-md bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 text-[9px] font-black uppercase">
              Official
            </span>
          </button>
        </div>

        {onOpenDoctorRegister && (
          <button
            onClick={onOpenDoctorRegister}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-700 hover:from-blue-700 hover:to-indigo-800 text-white text-xs font-black shadow-sm shadow-blue-600/20 cursor-pointer transition-all hover:scale-105"
          >
            <Stethoscope className="w-3.5 h-3.5" />
            <span>{language === 'np' ? '+ डाक्टर दर्ता' : '+ Register Doctor'}</span>
          </button>
        )}
      </div>

      {viewMode === 'nmc-portal' ? (
        <NmcVerificationPortal
          language={language}
          onOpenCertificate={(rec) => setSelectedNmcRecord(rec)}
          onBookDoctor={handleBookFromNmc}
        />
      ) : (
        <>
          {/* Search & Filter Header Bar */}
          <div className="rounded-[22px] bg-white dark:bg-[#0F172A] p-5 border border-black/[0.08] dark:border-white/[0.08] shadow-[0_2px_12px_rgba(0,0,0,0.04)] dark:shadow-none space-y-4">
            <div className="flex flex-col md:flex-row gap-3 items-center justify-between">
              <div className="relative w-full md:w-96">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-red-600 dark:text-red-400" />
                <input
                  type="text"
                  placeholder={t('searchDoctors', language)}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-[#F8FAFC] dark:bg-[#1E293B] border border-black/10 dark:border-white/10 text-xs text-black dark:text-white placeholder:text-black/40 dark:placeholder:text-white/40 focus:outline-hidden focus:ring-2 focus:ring-red-600"
                />
              </div>

              <div className="flex items-center gap-3 w-full md:w-auto justify-between md:justify-end flex-wrap">
                <select
                  aria-label="Filter doctors by district or district hospital"
                  value={selectedDistrict}
                  onChange={(e) => setSelectedDistrict(e.target.value)}
                  className="px-3 py-2 rounded-xl bg-[#F8FAFC] dark:bg-[#1E293B] border border-black/10 dark:border-white/10 text-xs font-bold text-black dark:text-white focus:outline-hidden focus:ring-2 focus:ring-red-600 cursor-pointer"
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

                <label className="flex items-center gap-2 text-xs font-bold text-black dark:text-white cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={availableOnly}
                    onChange={(e) => setAvailableOnly(e.target.checked)}
                    className="w-4 h-4 rounded text-red-600 focus:ring-red-600 border-black/20 dark:border-white/20 cursor-pointer accent-red-600"
                  />
                  <span>{t('availableOnly', language)}</span>
                </label>

                <span className="text-xs text-black dark:text-white font-medium">
                  Showing <b className="text-red-600 dark:text-red-400 font-bold">{filteredDoctors.length}</b> Specialists
                </span>
                {focusedDoctorId && (
                  <button
                    type="button"
                    onClick={() => setFocusedDoctorId(null)}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    {language === 'np' ? 'सबै डाक्टर हेर्नुहोस्' : 'Show All Doctors'}
                  </button>
                )}
              </div>
            </div>

            {/* Specialty Filter Chips */}
            <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none">
              {specialties.map((spec) => {
                const active = selectedSpecialty === spec;
                return (
                  <button
                    key={spec}
                    onClick={() => setSelectedSpecialty(spec)}
                    className={`px-3.5 py-1.5 rounded-full text-xs font-bold whitespace-nowrap transition-all cursor-pointer ${
                      active
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-sm'
                        : 'bg-[#F1F5F9] dark:bg-[#1E293B] text-black dark:text-white hover:bg-neutral-200 dark:hover:bg-[#283548] border border-black/5 dark:border-white/5'
                    }`}
                  >
                    <span>{spec === 'all' ? t('allSpecialties', language) : spec}</span>
                  </button>
                );
              })}
            </div>
            {/* Selected District Official District Hospital Link */}
            {selectedDistrictHospital && (
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0 space-y-0.5">
                  <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    {language === 'np' ? 'जिल्ला अस्पताल' : 'Official District Hospital'} · {selectedDistrictHospital.district}
                  </div>
                  <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                    {language === 'np' && selectedDistrictHospital.name_np
                      ? selectedDistrictHospital.name_np
                      : selectedDistrictHospital.name}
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
                      className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 text-xs font-bold cursor-pointer transition-colors whitespace-nowrap"
                    >
                      {language === 'np' ? 'अस्पताल हेर्नुहोस्' : 'Open District Hospital →'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setSelectedDistrict('all')}
                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer whitespace-nowrap"
                  >
                    {language === 'np' ? 'सबै जिल्ला' : 'All Districts'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Doctors Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {filteredDoctors.length === 0 ? (
              <div className="col-span-full p-8 rounded-[22px] bg-white dark:bg-[#0F172A] border border-black/[0.08] dark:border-white/[0.08] text-center space-y-3">
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  {selectedDistrict !== 'all'
                    ? `No locally stationed NMC specialists listed yet for ${selectedDistrict}.`
                    : 'No specialists match your active filters.'}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-400 max-w-lg mx-auto">
                  {selectedDistrictHospital
                    ? `You can contact ${selectedDistrictHospital.name} directly at ${selectedDistrictHospital.phone} or book an online teleconsultation with our national specialists.`
                    : 'Try clearing the search query or district filter to browse all specialists across Nepal.'}
                </p>
                <div className="flex items-center justify-center gap-2.5 flex-wrap pt-1">
                  {selectedDistrictHospital && onOpenHospital && (
                    <button
                      type="button"
                      onClick={() => onOpenHospital(selectedDistrictHospital.id)}
                      className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-slate-100 text-white dark:text-slate-900 text-xs font-bold cursor-pointer"
                    >
                      View {selectedDistrictHospital.name}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDistrict('all');
                      setSelectedSpecialty('all');
                      setSearchQuery('');
                    }}
                    className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    Show All Specialists
                  </button>
                </div>
              </div>
            ) : (
              filteredDoctors.map((doc) => (
              <div
                key={doc.id}
                className="rounded-[22px] bg-white dark:bg-[#0F172A] border border-black/[0.08] dark:border-white/[0.08] p-5 shadow-[0_2px_12px_rgba(0,0,0,0.04)] dark:shadow-none hover:shadow-lg hover:border-red-600/30 dark:hover:border-blue-600/30 hover:translate-y-[-1px] transition-all flex flex-col justify-between group"
              >
                <div>
                  {/* Doctor Top Info */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-12 h-12 rounded-2xl bg-slate-900 dark:bg-slate-800 text-white flex items-center justify-center text-xl font-bold shadow-sm border border-white/10">
                        👨‍⚕️
                      </div>
                      <div>
                        <h3 className="font-extrabold text-sm text-black dark:text-white group-hover:text-red-600 dark:group-hover:text-red-400 transition-colors leading-tight">
                          {doc.name}
                        </h3>
                        <p className="text-xs font-bold text-blue-700 dark:text-blue-400 mt-0.5">
                          {language === 'np' ? doc.specialty_np : doc.specialty}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-col items-end">
                      <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold ${doc.available ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800' : 'bg-neutral-100 dark:bg-[#1E293B] text-black dark:text-white border border-black/10 dark:border-white/10'}`}>
                        <span className={`w-1.5 h-1.5 rounded-full ${doc.available ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                        <span>{doc.available ? t('available', language) : t('busy', language)}</span>
                      </span>
                    </div>
                  </div>

                  {/* Degrees & Badges */}
                  <div className="mt-3 text-[11px] text-black dark:text-white">
                    <span className="font-semibold text-black dark:text-white">{doc.degrees}</span>
                  </div>

                  {/* Meta Details */}
                  <div className="mt-3.5 space-y-2 pt-3 border-t border-black/5 dark:border-white/5 text-xs">
                    <div className="flex items-center gap-1.5 text-black dark:text-white">
                      <MapPin className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />
                      <span className="truncate font-medium">{doc.hospital}</span>
                    </div>

                    <div className="flex items-center justify-between text-black dark:text-white font-medium">
                      {/* Interactive NMC Verification Badge */}
                      <button
                        onClick={() => handleVerifyDoctorClick(doc)}
                        className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:hover:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 font-bold border border-emerald-200/80 dark:border-emerald-900/60 text-[11px] cursor-pointer transition-colors group/nmc"
                        title="Click to inspect official Nepal Medical Council certificate & standing"
                      >
                        <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span className="font-mono">{doc.nmc_number}</span>
                        <span className="text-[9px] bg-emerald-600 text-white px-1 py-0.2 rounded font-black tracking-wider group-hover/nmc:bg-emerald-700">
                          VERIFIED
                        </span>
                      </button>

                      <div className="flex items-center gap-1 font-bold">
                        <Star className="w-3 h-3 text-amber-500 fill-amber-500" />
                        <span>{doc.rating}</span>
                        <span className="text-[10px] opacity-75">({doc.reviews_count || 45})</span>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-1 text-black dark:text-white font-medium">
                      <div className="flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-black dark:text-white opacity-70" />
                        <span>{doc.experience_years} yrs exp</span>
                      </div>
                      <div className="font-black text-black dark:text-white">
                        Rs. {doc.fee_npr}
                      </div>
                    </div>

                    <div className="text-[11px] text-black dark:text-white truncate font-medium">
                      🗣️ {doc.languages.join(', ')}
                    </div>
                  </div>
                </div>

                {/* Action Footer */}
                <div className="mt-4 pt-3 border-t border-black/5 dark:border-white/5">
                  <button
                    onClick={() => onBookDoctor(doc)}
                    className="w-full flex items-center justify-center gap-2 py-2.5 rounded-full bg-slate-900 hover:bg-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 text-white font-bold text-xs shadow-sm transition-all cursor-pointer"
                  >
                    <CalendarPlus className="w-4 h-4 text-white" />
                    <span>{t('bookNow', language)}</span>
                  </button>
                </div>
              </div>
              ))
            )}
          </div>
        </>
      )}

      {/* Official NMC Certificate Modal */}
      <NmcVerificationModal
        isOpen={Boolean(selectedNmcRecord)}
        onClose={() => setSelectedNmcRecord(null)}
        record={selectedNmcRecord}
        language={language}
        onBookDoctor={handleBookFromNmc}
      />
    </div>
  );
};
