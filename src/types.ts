export type Language = 'en' | 'np';

export type TabType =
  | 'dashboard'
  | 'doctors'
  | 'xenon'
  | 'emergency'
  | 'hospitals'
  | 'locationMedevac'
  | 'records'
  | 'developer'
  | 'offlineGuide'
  | 'labReports';

export interface NmcQualification {
  degree: string;
  institution: string;
  year: number;
  country: string;
}

export interface NmcVerificationRecord {
  nmc_number: string;
  doctor_name: string;
  doctor_name_np?: string;
  gender?: 'Male' | 'Female' | 'Other';
  registration_type: 'Specialist Registration (Permanent)' | 'General Medical Practitioner (Permanent)' | 'Provisional Registration';
  council_status: 'ACTIVE_GOOD_STANDING' | 'SUSPENDED' | 'EXPIRED' | 'PROVISIONAL';
  registered_specialty: string;
  registered_specialty_np?: string;
  registration_date: string;
  valid_until: string;
  qualifications: NmcQualification[];
  primary_hospital?: string;
  council_gazette_ref: string;
  digital_seal_hash: string;
  verified_at: string;
  is_verified: boolean;
  gateway_latency_ms?: number;
  verification_source?: 'nmc_official_live_gateway' | 'nmc_statutory_registry';
  official_portal_url?: string;
}

export interface NmcGatewayHealth {
  status: 'ONLINE' | 'DEGRADED' | 'OFFLINE';
  isOnline: boolean;
  latencyMs: number;
  endpoint: string;
  officialUrl: string;
  lastChecked: string;
}

export interface NmcLiveValidationResponse {
  success: boolean;
  verified?: boolean;
  record?: NmcVerificationRecord;
  error?: string;
  source?: 'nmc_official_live_gateway' | 'nmc_statutory_registry' | 'nmc_cache';
  gatewayLatencyMs?: number;
  timestamp: string;
}

export interface Doctor {
  id: string;
  name: string;
  nmc_number: string;
  specialty: string;
  specialty_np: string;
  hospital_id: string;
  hospital: string;
  degrees: string;
  experience_years: number;
  fee_npr: number;
  available: boolean;
  rating: number;
  reviews_count?: number;
  languages: string[];
  schedule: string;
  pinConfigured?: boolean;
  nmc_record?: NmcVerificationRecord;
}

export interface Hospital {
  id: string;
  name: string;
  name_np: string;
  address: string;
  district: string;
  phone: string;
  emergency: string;
  email: string;
  website?: string;
  type: 'Private' | 'Government' | 'Teaching' | 'Non-Profit';
  beds: number;
  icu: boolean;
  specialties: string[];
  open_247: boolean;
  rating: number;
  description: string;
  lat?: number;
  lng?: number;
}

export interface MedevacBase {
  id: string;
  name: string;
  name_np: string;
  type: 'Nepal Army Air Force' | 'DJI FlyCart 30 Drone Cargo' | 'HRA Alpine Air Rescue' | 'Private Air Ambulance';
  base_location: string;
  district: string;
  lat: number;
  lng: number;
  hotline: string;
  operational_ceiling_m: number;
  aircraft: string;
  avg_speed_kmh: number;
  description: string;
  description_np: string;
}

export interface Medicine {
  name: string;
  dosage: string;
  frequency: string;
  duration: string;
  instructions: string;
}

export interface Prescription {
  id: string;
  appointment_id?: string | null;
  patient_username: string;
  patient_name: string;
  doctor_id?: string;
  doctor_name: string;
  specialty: string;
  date: string;
  diagnosis: string;
  vitals?: {
    bp?: string;
    pulse?: string;
    weight_kg?: number;
    sp_o2?: string;
  };
  medicines: Medicine[];
  lab_investigations?: string[];
  lifestyle_advice: string;
  follow_up_date: string;
}

export interface Appointment {
  id: string;
  patient_username: string;
  patient_name: string;
  doctor_id: string;
  doctor_name: string;
  specialty: string;
  hospital: string;
  date: string;
  time: string;
  type: 'Video Consultation' | 'In-Person OPD' | string;
  status: 'Confirmed' | 'Pending' | 'Completed' | 'Cancelled';
  symptoms: string;
  fee_npr: number;
  meeting_link?: string | null;
  google_calendar_event_id?: string | null;
  google_calendar_link?: string | null;
  synced?: boolean;
  queuedAt?: string;
}

export interface ChatMessage {
  id?: string;
  sender: 'user' | 'hospital';
  text: string;
  time: string;
  synced?: boolean;
  hospital_id?: string;
  hospital_name?: string;
  queued_at?: string;
}

export interface SyncStatus {
  isOnline: boolean;
  isSimulatedOffline: boolean;
  isSyncing: boolean;
  pendingAppointmentsCount: number;
  pendingMessagesCount: number;
  lastSyncedAt: string | null;
  serviceWorkerActive: boolean;
}

export interface FamilyMember {
  id: string;
  name: string;
  relation: 'Self' | 'Father' | 'Mother' | 'Spouse' | 'Son' | 'Daughter' | 'Grandfather' | 'Grandmother' | 'Other';
  age: number;
  gender: string;
  blood_group: string;
  chronic_conditions?: string[];
  allergies?: string[];
  vaccinations?: {
    name: string;
    date: string;
    status: 'Completed' | 'Pending' | 'Due Soon';
  }[];
  emergency_notes?: string;
}

export interface LabBiomarker {
  parameter: string;
  value: number | string;
  unit: string;
  reference_range: string;
  status: 'Normal' | 'High' | 'Low' | 'Critical';
}

export interface LabReport {
  id: string;
  patient_name: string;
  family_member_id?: string;
  test_name: string;
  test_date: string;
  lab_name: string;
  doctor_ref?: string;
  status: 'Completed' | 'Processing';
  biomarkers: LabBiomarker[];
  ai_summary: string;
  ai_summary_np?: string;
  file_url?: string;
}

export interface EmergencyContact {
  name: string;
  name_np: string;
  number: string;
  desc: string;
  category?: 'air-ambulance' | 'drone-delivery' | 'national-helpline' | 'mental-health' | 'police';
  badge?: string;
  icon?: string;
  available?: boolean;
  unavailableReason?: string;
}

export type VitalSource = 'manual' | 'apple_health' | 'samsung_health';

export type HealthAppEcosystem = 'apple_health' | 'samsung_health';

export interface UserVitals {
  bp?: string;
  blood_sugar?: string;
  sp_o2?: string;
  heart_rate?: string;
  weight_kg?: string;
  temperature?: string;
  height_cm?: string;
  bmi?: string;
  last_updated?: string;
  heart_rate_source?: VitalSource;
  heart_rate_device?: string;
  spo2_source?: VitalSource;
  spo2_device?: string;
}

export interface VitalLogPoint {
  id: string;
  timestamp: string; // ISO string
  dateLabel: string; // MM/DD or DD Mon
  timeLabel: string; // HH:mm AM/PM
  heartRate: number; // bpm
  systolicBP: number; // mmHg
  diastolicBP: number; // mmHg
  spO2: number; // %
  bloodGlucose: number; // mg/dL
  temperature: number; // °F
  weightKg?: number;
  altitudeMeters?: number;
  notes?: string;
  source?: VitalSource;
  deviceName?: string;
}

export interface HealthAppConnection {
  ecosystem: HealthAppEcosystem;
  connected: boolean;
  deviceModel: string;
  lastSyncedAt: string | null;
  importedCount: number;
  latestHeartRate?: number;
  latestSpO2?: number;
  syncMethod: 'export_file' | 'mobile_bridge';
}

export interface ParsedHealthImportPreview {
  ecosystem: HealthAppEcosystem;
  fileName: string;
  totalRecordsScanned: number;
  heartRateSamplesCount: number;
  spO2SamplesCount: number;
  checkpoints: VitalLogPoint[];
  latestHeartRate?: number;
  latestSpO2?: number;
  minHeartRate?: number;
  maxHeartRate?: number;
  minSpO2?: number;
  maxSpO2?: number;
  detectedDevices: string[];
  dateRange?: {
    start: string;
    end: string;
  };
}

export interface UserHealthRecord {
  id: string;
  user_id: string;
  user_name: string;
  title: string;
  category: 'Prescription' | 'Lab Report' | 'Vaccination' | 'Discharge Summary' | 'Vitals Log' | 'X-Ray / Scan' | 'Other';
  date: string;
  file_name?: string;
  file_size?: string;
  file_type?: string;
  file_data_url?: string;
  notes?: string;
  vitals?: UserVitals;
  ai_insights?: string;
  tags?: string[];
  created_at: string;
}

export interface User {
  id: string;
  username: string;
  role: 'patient' | 'doctor' | 'developer';
  full_name: string;
  phone: string;
  email: string;
  password?: string;
  blood_group?: string;
  age?: number;
  gender?: string;
  address?: string;
  district?: string;
  allergies?: string[];
  chronic_conditions?: string[];
  emergency_contact?: string;
  nmc_number?: string;
  specialty?: string;
  hospital?: string;
  degrees?: string;
  created_at?: string;
  vitals?: UserVitals;
  status?: 'active' | 'suspended' | 'pending_verification';
}

export interface ActivityLog {
  id: string;
  timestamp: string;
  actorType: 'patient' | 'doctor' | 'admin' | 'system';
  actorName: string;
  action: string;
  category: 'appointment' | 'vitals' | 'prescription' | 'security' | 'status' | 'broadcast';
  details: string;
  status: 'completed' | 'pending' | 'flagged';
  targetEmail?: string;
}

export type SitemapCategory = 'primary' | 'guide' | 'doctor' | 'hospital' | 'custom';

export type SitemapChangeFreq = 'always' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'yearly' | 'never';

export interface SitemapRouteOverride {
  enabled?: boolean;
  changefreq?: SitemapChangeFreq;
  priority?: string;
}

export interface SitemapCustomRoute {
  id: string;
  path: string;
  label: string;
  changefreq: SitemapChangeFreq;
  priority: string;
  multilingual: boolean;
  enabled: boolean;
  updatedAt: string;
}

export interface SitemapConfigState {
  routeOverrides: Record<string, SitemapRouteOverride>;
  customRoutes: SitemapCustomRoute[];
  lastSyncedAt: string | null;
}

export interface SitemapRouteEntry {
  id: string;
  path: string;
  fullUrl: string;
  label: string;
  category: SitemapCategory;
  changefreq: SitemapChangeFreq;
  priority: string;
  lastmod: string;
  multilingual: boolean;
  enabled: boolean;
  locked: boolean;
  isCustom: boolean;
}

export interface SitemapInspectionPayload {
  origin: string;
  generatedAt: string;
  lastSyncedAt: string | null;
  stats: {
    totalUrls: number;
    enabledUrls: number;
    primaryUrls: number;
    guideUrls: number;
    doctorUrls: number;
    hospitalUrls: number;
    customUrls: number;
    multilingualUrls: number;
    xmlBytes: number;
  };
  validation: {
    xmlWellFormed: boolean;
    withinUrlLimit: boolean;
    primaryRoutesPresent: boolean;
    privateRoutesExcluded: boolean;
    multilingualReady: boolean;
  };
  entries: SitemapRouteEntry[];
  xml: string;
}

export interface CmsBanner {
  enabled: boolean;
  severity: 'info' | 'warning' | 'emergency';
  text_en: string;
  text_np: string;
  ctaLabel?: string;
  ctaTab?: string;
}

export interface CmsHealthAdviceItem {
  id: string;
  category: 'altitude' | 'cardio' | 'nutrition' | 'wellness';
  tag_en: string;
  tag_np: string;
  title_en: string;
  title_np: string;
  content_en: string;
  content_np: string;
  published: boolean;
}

export interface CmsFaqItem {
  id: string;
  question: string;
  answer: string;
  published: boolean;
}

export interface CmsHeroCopy {
  appTagline_en: string;
  appTagline_np: string;
  xenonWelcome_en: string;
  xenonWelcome_np: string;
  footerNotice: string;
}

export interface CmsSiteContent {
  banner: CmsBanner;
  hero: CmsHeroCopy;
  healthAdvices: CmsHealthAdviceItem[];
  emergencyContacts: EmergencyContact[];
  faqs: CmsFaqItem[];
  updatedAt?: string;
  updatedBy?: string;
}

