import type {
  CmsSiteContent,
  Doctor,
  Hospital,
  SitemapChangeFreq,
  SitemapInspectionPayload
} from '../types';

export type CmsRole = 'owner' | 'clinical_reviewer' | 'content_editor' | 'support' | 'auditor';

export interface CmsStaffPublic {
  id: string;
  email: string;
  fullName: string;
  role: CmsRole;
  status: 'active' | 'disabled';
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

export interface CmsSessionSnapshot {
  staff: CmsStaffPublic;
  csrfToken: string;
  authAt: number;
  expiresAt: number;
  idleTimeoutMs: number;
  stepUpFreshUntil: number;
  adminRoute?: string;
}

export interface CmsDraftItem {
  id: string;
  resourceType: 'banner' | 'hero' | 'advice' | 'faq' | 'emergency' | 'hospital' | 'doctor_credential';
  resourceId?: string;
  title: string;
  payload: any;
  previousPayload?: any;
  safetyCritical: boolean;
  nepaliPending?: boolean;
  authorId: string;
  authorEmail: string;
  authorName: string;
  status: 'pending_review' | 'approved' | 'rejected';
  reason: string;
  reviewedById?: string;
  reviewedByEmail?: string;
  reviewedByName?: string;
  reviewedAt?: string;
  reviewReason?: string;
  receiptId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CmsAuditEntry {
  id: string;
  receiptId?: string;
  ts: string;
  actorId: string;
  actorEmail: string;
  actorRole: CmsRole | 'system';
  action: string;
  target: string;
  summary: string;
  reason?: string;
  severity: 'info' | 'warning' | 'critical';
  ip: string;
  beforeHash?: string;
  afterHash?: string;
  prevHash: string;
  entryHash: string;
}

export interface CmsBreakGlassItem {
  id: string;
  requestedById: string;
  requestedByEmail: string;
  targetPatientId: string;
  reason: string;
  status: 'pending' | 'approved' | 'expired' | 'denied';
  approvedById?: string;
  approvedByEmail?: string;
  createdAt: string;
  expiresAt: number;
}

export interface CmsActiveSessionInfo {
  sidPrefix: string;
  isCurrent: boolean;
  staffId: string;
  email: string;
  fullName: string;
  role: CmsRole;
  ipDisplay: string;
  createdAt: string;
  lastActivityAt: string;
  expiresAt: string;
}

export class CmsApiError extends Error {
  status: number;
  code?: string;
  retryAfterSec?: number;
  attemptsLeft?: number;

  constructor(
    message: string,
    status: number,
    code?: string,
    extra?: { retryAfterSec?: number; attemptsLeft?: number }
  ) {
    super(message);
    this.name = 'CmsApiError';
    this.status = status;
    this.code = code;
    this.retryAfterSec = extra?.retryAfterSec;
    this.attemptsLeft = extra?.attemptsLeft;
  }
}

class CmsApiClient {
  private csrfToken: string = '';

  setCsrfToken(token: string) {
    this.csrfToken = token || '';
  }

  clearCsrfToken() {
    this.csrfToken = '';
  }

  private async request<T = any>(path: string, init: RequestInit = {}): Promise<T> {
    const method = (init.method || 'GET').toUpperCase();
    const headers: Record<string, string> = {
      ...(init.headers as Record<string, string> | undefined)
    };
    if (init.body && !headers['Content-Type']) {
      headers['Content-Type'] = 'application/json';
    }
    if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && this.csrfToken) {
      headers['X-XH-CSRF'] = this.csrfToken;
    }

    const res = await fetch(`/api/cms${path}`, {
      ...init,
      method,
      headers,
      credentials: 'include'
    });

    const data = await res.json().catch(() => ({}));
    if (data && typeof data.csrfToken === 'string') {
      this.csrfToken = data.csrfToken;
    }

    if (!res.ok || data.success === false) {
      throw new CmsApiError(
        data?.error || `Request failed (${res.status})`,
        res.status,
        data?.code,
        {
          retryAfterSec: data?.retryAfterSec,
          attemptsLeft: data?.attemptsLeft
        }
      );
    }
    return data as T;
  }

  getAuthStatus() {
    return this.request<{ success: boolean; needsOwnerBootstrap: boolean }>('/auth/status');
  }

  getSession() {
    return this.request<{ success: boolean } & CmsSessionSnapshot>('/auth/session');
  }

  bootstrapOwner(payload: { email: string; fullName: string; password: string }) {
    return this.request<{ success: boolean } & CmsSessionSnapshot>('/auth/bootstrap', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  }

  login(email: string, password: string) {
    return this.request<{ success: boolean } & CmsSessionSnapshot>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    });
  }

  stepUp(password: string) {
    return this.request<{
      success: boolean;
      csrfToken: string;
      authAt: number;
      stepUpFreshUntil: number;
    }>('/auth/step-up', {
      method: 'POST',
      body: JSON.stringify({ password })
    });
  }

  changePassword(currentPassword: string, newPassword: string) {
    return this.request<{
      success: boolean;
      csrfToken: string;
      receiptId?: string;
      updatedAt: string;
    }>('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword })
    });
  }

  async logout() {
    try {
      await this.request('/auth/logout', { method: 'POST', body: JSON.stringify({}) });
    } finally {
      this.clearCsrfToken();
    }
  }

  getReviewQueue() {
    return this.request<{
      success: boolean;
      pendingDoctors: any[];
      pendingDrafts: CmsDraftItem[];
      recentCriticalLogs: any[];
      overdueHospitalsCount: number;
      stats: {
        doctorsTotal: number;
        pendingDoctorsCount: number;
        pendingDraftsCount: number;
        hospitalsTotal: number;
        auditEventsCount: number;
      };
    }>('/review-queue');
  }

  getDoctors() {
    return this.request<{ success: boolean; doctors: Array<Doctor & Record<string, any>>; count: number }>('/doctors');
  }

  verifyDoctor(id: string, payload: { status: 'verified' | 'rejected' | 'needs_info'; reason: string; nmcNumber?: string }) {
    return this.request<{ success: boolean; doctor: any; nmcCheck: any; receiptId?: string }>(`/doctors/${encodeURIComponent(id)}/verify`, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  }

  resetDoctorPin(id: string, payload: { newPin: string; reason: string }) {
    return this.request<{ success: boolean; doctor: any; receiptId?: string }>(`/doctors/${encodeURIComponent(id)}/reset-pin`, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  }

  getHospitals() {
    return this.request<{ success: boolean; hospitals: Array<Hospital & Record<string, any>>; count: number }>('/hospitals');
  }

  saveHospital(payload: Partial<Hospital> & { reason?: string }) {
    return this.request<{ success: boolean; hospital: Hospital; receiptId?: string }>('/hospitals', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  }

  deleteHospital(id: string, reason?: string) {
    return this.request<{ success: boolean; receiptId?: string }>(`/hospitals/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      body: JSON.stringify({ reason })
    });
  }

  getContentDrafts() {
    return this.request<{ success: boolean; drafts: CmsDraftItem[]; liveContent: CmsSiteContent }>('/content/drafts');
  }

  stageDraft(payload: {
    resourceType: CmsDraftItem['resourceType'];
    resourceId?: string;
    title: string;
    payload: any;
    safetyCritical?: boolean;
    nepaliPending?: boolean;
    reason: string;
  }) {
    return this.request<{ success: boolean; draft: CmsDraftItem }>('/content/drafts', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  }

  reviewDraft(id: string, payload: { decision: 'approve' | 'reject'; reason: string }) {
    return this.request<{ success: boolean; draft: CmsDraftItem; content: CmsSiteContent; receiptId?: string }>(
      `/content/drafts/${encodeURIComponent(id)}/review`,
      {
        method: 'POST',
        body: JSON.stringify(payload)
      }
    );
  }

  publishNonCriticalContent(payload: CmsSiteContent & { reason: string; safetyCritical: false }) {
    return this.request<{ success: boolean; content: CmsSiteContent; receiptId?: string }>('/content', {
      method: 'PUT',
      body: JSON.stringify(payload)
    });
  }

  resetContent(reason?: string) {
    return this.request<{ success: boolean; content: CmsSiteContent; receiptId?: string }>('/content/reset', {
      method: 'POST',
      body: JSON.stringify({ reason })
    });
  }

  getStaff() {
    return this.request<{ success: boolean; staff: CmsStaffPublic[] }>('/people/staff');
  }

  inviteStaff(payload: {
    email: string;
    fullName: string;
    role: CmsRole;
    temporaryPassword: string;
    reason: string;
  }) {
    return this.request<{ success: boolean; staff: CmsStaffPublic; receiptId?: string }>('/people/staff/invite', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  }

  updateStaffRole(id: string, payload: { role: CmsRole; reason: string }) {
    return this.request<{ success: boolean; staff: CmsStaffPublic; receiptId?: string }>(
      `/people/staff/${encodeURIComponent(id)}/role`,
      {
        method: 'POST',
        body: JSON.stringify(payload)
      }
    );
  }

  revokeStaff(id: string, reason?: string) {
    return this.request<{ success: boolean; receiptId?: string }>(`/people/staff/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      body: JSON.stringify({ reason })
    });
  }

  getCredentialsDirectory() {
    return this.request<{
      success: boolean;
      generatedAt: string;
      receiptId?: string;
      directory: {
        admins: Array<{
          id: string;
          userId: string;
          fullName: string;
          role: string;
          loginPath: string;
          passwordStatus: string;
          lastLoginAt: string | null;
        }>;
        doctors: Array<{
          id: string;
          name: string;
          nmcNumber: string;
          specialty: string;
          hospital: string;
          loginPortal: string;
          passcodeConfigured: boolean;
          passcodeStatus: string;
        }>;
        patients: Array<{
          id: string;
          username: string;
          fullName: string;
          email: string;
          phone: string;
          district: string;
          loginPortal: string;
          passwordConfigured: boolean;
          authStatus: string;
          createdAt: string | null;
        }>;
        securityNote: string;
      };
    }>('/people/credentials-directory');
  }

  resetPatientPassword(id: string, payload: { newPassword: string; reason: string }) {
    return this.request<{
      success: boolean;
      patient: { id: string; username: string; fullName: string; email: string };
      receiptId?: string;
    }>(`/people/patients/${encodeURIComponent(id)}/reset-password`, {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  }

  getMaskedPatients() {
    return this.request<{
      success: boolean;
      patients: Array<{
        id: string;
        username: string;
        full_name: string;
        email: string;
        phone: string;
        district: string;
        created_at?: string;
        unmaskedViaBreakGlass: boolean;
        breakGlassExpiresAt?: number;
      }>;
      breakGlassRequests: CmsBreakGlassItem[];
    }>('/people/patients');
  }

  getMaskedAppointments() {
    return this.request<{
      success: boolean;
      appointments: Array<{
        id: string;
        date: string;
        time: string;
        type: string;
        status: string;
        doctor_id: string;
        doctor_name: string;
        patient_ref: string;
        patient_phone: string;
        syncedAt?: string;
      }>;
      count: number;
    }>('/people/appointments');
  }

  requestBreakGlass(patientId: string, reason: string) {
    return this.request<{ success: boolean; breakGlass: CmsBreakGlassItem; receiptId?: string }>('/breakglass', {
      method: 'POST',
      body: JSON.stringify({ patientId, reason })
    });
  }

  approveBreakGlass(id: string) {
    return this.request<{ success: boolean; breakGlass: CmsBreakGlassItem; receiptId?: string }>(
      `/breakglass/${encodeURIComponent(id)}/approve`,
      {
        method: 'POST',
        body: JSON.stringify({})
      }
    );
  }

  getAuditLogs() {
    return this.request<{
      success: boolean;
      cmsAuditLogs: CmsAuditEntry[];
      securityAuditLogs: any[];
      activeLockouts: number;
    }>('/audit-logs');
  }

  exportAuditLogs() {
    return this.request<{
      success: boolean;
      exportedAt: string;
      cmsAuditLogs: CmsAuditEntry[];
      securityAuditLogs: any[];
    }>('/audit-logs/export');
  }

  getSessions() {
    return this.request<{ success: boolean; sessions: CmsActiveSessionInfo[] }>('/sessions');
  }

  revokeAllOtherSessions(reason?: string) {
    return this.request<{ success: boolean; revokedCount: number; receiptId?: string }>('/sessions/revoke-all', {
      method: 'POST',
      body: JSON.stringify({ reason })
    });
  }

  getSitemap() {
    return this.request<{ success: boolean } & SitemapInspectionPayload>('/seo/sitemap');
  }

  updateSitemapRoute(path: string, updates: { enabled?: boolean; changefreq?: SitemapChangeFreq; priority?: string }) {
    return this.request<{ success: boolean } & SitemapInspectionPayload>('/seo/sitemap/config', {
      method: 'POST',
      body: JSON.stringify({ path, ...updates })
    });
  }

  addSitemapCustomRoute(route: {
    path: string;
    label: string;
    changefreq: SitemapChangeFreq;
    priority: string;
    multilingual: boolean;
    enabled: boolean;
  }) {
    return this.request<{ success: boolean } & SitemapInspectionPayload>('/seo/sitemap/custom', {
      method: 'POST',
      body: JSON.stringify(route)
    });
  }

  deleteSitemapCustomRoute(id: string) {
    return this.request<{ success: boolean } & SitemapInspectionPayload>(`/seo/sitemap/custom/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
  }

  syncSitemap() {
    return this.request<{ success: boolean; syncedFiles: string[] } & SitemapInspectionPayload>('/seo/sitemap/sync', {
      method: 'POST',
      body: JSON.stringify({})
    });
  }

  getSystemStatus() {
    return this.request<{
      success: boolean;
      environment: 'production' | 'development';
      killSwitches: {
        cmsDisabled: boolean;
        aiDisabled: boolean;
        readOnly: boolean;
      };
      siteLockdown: {
        active: boolean;
        publicMessage: string;
        activatedAt?: string;
        activatedBy?: string;
        restoredAt?: string;
        restoredBy?: string;
        lastBroadcast?: {
          totalPatients: number;
          sentCount: number;
          queuedCount: number;
          failedCount: number;
          subject: string;
          sentAt: string;
          triggeredBy: string;
        } | null;
      };
      patientEmailCount: number;
      database: {
        engine: string;
        usersCount: number;
        doctorsCount: number;
        hospitalsCount: number;
        appointmentsCount: number;
        lastUpdated: string;
      };
      email: {
        senderEmail: string;
        smtpConfigured: boolean;
        host?: string;
        port?: number;
      };
    }>('/system/status');
  }

  toggleSiteLockdown(payload: {
    action: 'shutdown' | 'restore';
    password: string;
    confirmationPhrase: string;
    publicMessage?: string;
    sendEmailToPatients: boolean;
    emailSubject?: string;
    emailMessage?: string;
  }) {
    return this.request<{
      success: boolean;
      siteLockdown: {
        active: boolean;
        publicMessage: string;
        activatedAt?: string;
        activatedBy?: string;
        restoredAt?: string;
        restoredBy?: string;
        lastBroadcast?: {
          totalPatients: number;
          sentCount: number;
          queuedCount: number;
          failedCount: number;
          subject: string;
          sentAt: string;
          triggeredBy: string;
        } | null;
      };
      patientEmailCount: number;
      broadcast: {
        totalPatients: number;
        sentCount: number;
        queuedCount: number;
        failedCount: number;
        subject: string;
        sentAt: string;
        triggeredBy: string;
      } | null;
      receiptId?: string;
      csrfToken: string;
      stepUpFreshUntil: number;
    }>('/system/site-lockdown', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  }

  getEmailLogs() {
    return this.request<{
      success: boolean;
      senderEmail: string;
      smtpConfigured: boolean;
      logs: any[];
    }>('/system/email-logs');
  }

  sendTestEmail(toEmail: string) {
    return this.request<{ success: boolean; dispatched: boolean; status?: string; sender?: string; messageId?: string; error?: string }>(
      '/system/email-test',
      {
        method: 'POST',
        body: JSON.stringify({ toEmail })
      }
    );
  }

  downloadBackup() {
    return this.request<{ success: boolean; snapshot: any }>('/system/backup');
  }

  getAdminRoute() {
    return this.request<{ success: boolean; adminRoute: string; envLocked: boolean }>('/system/admin-route');
  }

  rotateAdminRoute(payload: { mode: 'rotate' | 'custom'; customSlug?: string }) {
    return this.request<{ success: boolean; adminRoute: string; receiptId?: string }>('/system/admin-route', {
      method: 'POST',
      body: JSON.stringify(payload)
    });
  }
}

export const cmsApi = new CmsApiClient();
