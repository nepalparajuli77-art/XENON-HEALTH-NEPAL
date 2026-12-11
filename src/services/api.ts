import {
  User,
  Doctor,
  VitalLogPoint,
  Hospital,
  Appointment,
  ChatMessage,
  SitemapChangeFreq,
  SitemapInspectionPayload,
  CmsSiteContent
} from '../types';

/**
 * Enterprise Client-Side API & Database Connector for Xenon Health.
 * Communicates with the server-side ACID JSON database using strictly in-memory Bearer sessions.
 */

export interface SecurityAuditLog {
  id: string;
  timestamp: string;
  ip: string;
  event: string;
  actor: string;
  severity: 'info' | 'warning' | 'critical';
  details: string;
}

export interface DatabaseStatus {
  status: string;
  engine: string;
  persistence: string;
  security: {
    password_encryption: string;
    session_tokens?: string;
    record_integrity: string;
    brute_force_shield: string;
    audit_logging: string;
  };
  usersCount: number;
  doctorsCount: number;
  hospitalsCount?: number;
  vitalsUsersCount: number;
  totalVitalsPoints: number;
  appointmentsCount: number;
  messagesCount: number;
  securityLogsCount: number;
  lastUpdated: string;
}

export interface EmailDispatchLog {
  id: string;
  timestamp: string;
  to: string;
  from: string;
  subject: string;
  category: 'welcome' | 'gmail_linked' | 'security_alert' | 'recovery_otp' | 'appointment' | 'admin_test';
  provider: 'gmail_smtp' | 'workspace_oauth' | 'none';
  status: 'sent' | 'queued_missing_smtp_pass' | 'failed';
  messageId?: string;
  error?: string;
}

export interface EmailNotificationSummary {
  dispatched: boolean;
  status: string;
  sender: string;
  error?: string;
}

export interface AuthResponse {
  success: boolean;
  user?: User;
  doctor?: Doctor;
  token?: string;
  expiresAt?: number;
  error?: string;
  locked?: boolean;
  remainingSec?: number;
  attemptsLeft?: number;
  requiresAdminClaim?: boolean;
  requiresAccountClaim?: boolean;
  requiresPinClaim?: boolean;
  username?: string;
  isNewGoogleUser?: boolean;
  emailNotification?: EmailNotificationSummary;
}

function stripSensitiveUserFields<T extends Record<string, any>>(obj: T): T {
  if (!obj || typeof obj !== 'object') return obj;
  const copy: Record<string, any> = { ...obj };
  delete copy.password;
  delete copy.password_hash;
  delete copy.password_salt;
  delete copy.pin;
  delete copy.pin_hash;
  delete copy.pin_salt;
  delete copy.sync_key;
  delete copy.currentPassword;
  return copy as T;
}

class ApiService {
  private baseUrl = '/api';
  // Session Bearer token is held exclusively in JS runtime memory (never localStorage/sessionStorage)
  private authToken: string | null = null;
  private authExpiresAt: number | null = null;

  setAuthToken(token: string | null, expiresAt?: number | null): void {
    this.authToken = token && token.trim() ? token.trim() : null;
    this.authExpiresAt = expiresAt ?? null;
  }

  getAuthToken(): string | null {
    if (this.authExpiresAt && Date.now() > this.authExpiresAt) {
      this.authToken = null;
      this.authExpiresAt = null;
      return null;
    }
    return this.authToken;
  }

  clearAuthToken(): void {
    this.authToken = null;
    this.authExpiresAt = null;
  }

  getAuthHeaders(extraHeaders?: Record<string, string>): Record<string, string> {
    const headers: Record<string, string> = { ...(extraHeaders || {}) };
    const token = this.getAuthToken();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
  }

  private async authFetch(input: string, init: RequestInit = {}): Promise<Response> {
    const existingHeaders = (init.headers as Record<string, string>) || {};
    const headers = this.getAuthHeaders(existingHeaders);
    const res = await fetch(input, { ...init, headers });
    if (res.status === 401 && this.authToken) {
      // Token rejected or expired server-side
      this.clearAuthToken();
      try {
        localStorage.removeItem('telemed_current_user');
        localStorage.removeItem('xenon_logged_doctor_id');
      } catch {}
    }
    return res;
  }

  // --------------------------------------------------------------------------
  // USER & AUTHENTICATION SERVICES
  // --------------------------------------------------------------------------

  async getAdminStatus(): Promise<{ configured: boolean; claimed: boolean; envConfigured: boolean }> {
    try {
      const res = await fetch(`${this.baseUrl}/auth/admin-status`);
      if (res.ok) {
        const data = await res.json();
        return {
          configured: Boolean(data.configured),
          claimed: Boolean(data.claimed),
          envConfigured: Boolean(data.envConfigured)
        };
      }
    } catch {}
    return { configured: true, claimed: true, envConfigured: false };
  }

  async claimAdmin(password: string): Promise<AuthResponse> {
    try {
      const res = await fetch(`${this.baseUrl}/auth/claim-admin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password })
      });
      const data = await res.json();
      if (res.ok && data.success && data.user && data.token) {
        this.setAuthToken(data.token, data.expiresAt);
        const safeUser = stripSensitiveUserFields(data.user);
        this.syncUserToLocalCaches(safeUser);
        return { success: true, user: safeUser, token: data.token, expiresAt: data.expiresAt };
      }
      return { success: false, error: data.error || 'Failed to configure administrator password.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Authentication service unreachable' };
    }
  }

  async claimAccount(identifier: string, newPassword: string): Promise<AuthResponse> {
    try {
      const res = await fetch(`${this.baseUrl}/auth/claim-account`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, newPassword })
      });
      const data = await res.json();
      if (res.ok && data.success && data.user && data.token) {
        this.setAuthToken(data.token, data.expiresAt);
        const safeUser = stripSensitiveUserFields(data.user);
        this.syncUserToLocalCaches(safeUser);
        return { success: true, user: safeUser, token: data.token, expiresAt: data.expiresAt };
      }
      return { success: false, error: data.error || 'Failed to configure account password.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Authentication service unreachable' };
    }
  }

  async adminUnlock(password: string): Promise<AuthResponse> {
    try {
      const res = await fetch(`${this.baseUrl}/auth/admin-unlock`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password })
      });
      const data = await res.json();
      if (res.ok && data.success && data.user && data.token) {
        this.setAuthToken(data.token, data.expiresAt);
        const safeUser = stripSensitiveUserFields(data.user);
        return { success: true, user: safeUser, token: data.token, expiresAt: data.expiresAt };
      }
      return {
        success: false,
        error: data.error || 'Invalid administrator password.',
        locked: Boolean(data.locked || data.retryAfterSec),
        remainingSec: data.retryAfterSec,
        attemptsLeft: data.attemptsLeft,
        requiresAdminClaim: Boolean(data.requiresAdminClaim)
      };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Admin authentication service unreachable' };
    }
  }

  async requestAdminPasswordReset(): Promise<{
    success: boolean;
    sentTo?: string;
    contactEmail?: string;
    sender?: string;
    message?: string;
    error?: string;
  }> {
    try {
      const res = await fetch(`${this.baseUrl}/auth/admin-request-reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        return {
          success: true,
          sentTo: data.sentTo,
          contactEmail: data.contactEmail,
          sender: data.sender,
          message: data.message
        };
      }
      return {
        success: false,
        contactEmail: data.contactEmail || '',
        sender: data.sender || '',
        error: data.error || 'Administrator password resets are restricted to the authenticated console.'
      };
    } catch (err: any) {
      return {
        success: false,
        contactEmail: '',
        error: err?.message || 'Unable to reach recovery service.'
      };
    }
  }

  async confirmAdminPasswordReset(otp: string, newPassword: string): Promise<AuthResponse> {
    try {
      const res = await fetch(`${this.baseUrl}/auth/admin-reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ otp, newPassword })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && data.user && data.token) {
        this.setAuthToken(data.token, data.expiresAt);
        const safeUser = stripSensitiveUserFields(data.user);
        return { success: true, user: safeUser, token: data.token, expiresAt: data.expiresAt };
      }
      return { success: false, error: data.error || 'Failed to verify recovery code.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Password recovery service unreachable.' };
    }
  }

  async changeAdminPassword(
    currentPassword: string,
    newPassword: string
  ): Promise<{ success: boolean; updatedAt?: string; error?: string }> {
    if (!this.getAuthToken()) {
      return { success: false, error: 'Administrator session required.' };
    }
    try {
      const res = await this.authFetch(`${this.baseUrl}/auth/admin-change-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        return { success: true, updatedAt: data.updatedAt };
      }
      return { success: false, error: data.error || 'Failed to update administrator password.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Unable to reach password update service.' };
    }
  }

  async loginWithGoogle(idToken: string): Promise<AuthResponse> {
    try {
      const res = await fetch(`${this.baseUrl}/auth/google`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken })
      });
      const data = await res.json();
      if (res.ok && data.success && data.user && data.token) {
        this.setAuthToken(data.token, data.expiresAt);
        const safeUser = stripSensitiveUserFields(data.user);
        this.syncUserToLocalCaches(safeUser);
        return {
          success: true,
          user: safeUser,
          token: data.token,
          expiresAt: data.expiresAt,
          isNewGoogleUser: Boolean(data.isNewGoogleUser),
          emailNotification: data.emailNotification
        };
      }
      return {
        success: false,
        error: data.error || 'Google authentication failed.'
      };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Google authentication service unreachable' };
    }
  }

  async login(identifier: string, password: string): Promise<AuthResponse> {
    try {
      const res = await fetch(`${this.baseUrl}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, password })
      });
      const data = await res.json();
      if (res.ok && data.success && data.user) {
        if (data.token) {
          this.setAuthToken(data.token, data.expiresAt);
        }
        const safeUser = stripSensitiveUserFields(data.user);
        this.syncUserToLocalCaches(safeUser);
        return { success: true, user: safeUser, token: data.token, expiresAt: data.expiresAt };
      }
      return {
        success: false,
        error: data.error || 'Invalid credentials',
        locked: Boolean(data.locked || data.retryAfterSec),
        remainingSec: data.retryAfterSec,
        attemptsLeft: data.attemptsLeft,
        requiresAdminClaim: Boolean(data.requiresAdminClaim),
        requiresAccountClaim: Boolean(data.requiresAccountClaim),
        username: data.username
      };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Authentication service unreachable' };
    }
  }

  async doctorLogin(doctorId: string, pin: string): Promise<AuthResponse> {
    try {
      const res = await fetch(`${this.baseUrl}/auth/doctor-login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ doctorId, pin })
      });
      const data = await res.json();
      if (res.ok && data.success && data.user) {
        if (data.token) {
          this.setAuthToken(data.token, data.expiresAt);
        }
        const safeUser = stripSensitiveUserFields(data.user);
        const safeDoc = data.doctor ? stripSensitiveUserFields(data.doctor) : undefined;
        this.syncUserToLocalCaches(safeUser);
        return {
          success: true,
          user: safeUser,
          doctor: safeDoc,
          token: data.token,
          expiresAt: data.expiresAt
        };
      }
      return {
        success: false,
        error: data.error || 'Invalid practitioner PIN.',
        locked: Boolean(data.locked || data.retryAfterSec),
        remainingSec: data.retryAfterSec,
        attemptsLeft: data.attemptsLeft,
        requiresPinClaim: Boolean(data.requiresPinClaim)
      };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Doctor authentication service unreachable' };
    }
  }

  async doctorClaimPin(doctorId: string, newPin: string): Promise<AuthResponse> {
    try {
      const res = await fetch(`${this.baseUrl}/auth/doctor-claim-pin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ doctorId, newPin })
      });
      const data = await res.json();
      if (res.ok && data.success && data.user) {
        if (data.token) {
          this.setAuthToken(data.token, data.expiresAt);
        }
        const safeUser = stripSensitiveUserFields(data.user);
        const safeDoc = data.doctor ? stripSensitiveUserFields(data.doctor) : undefined;
        this.syncUserToLocalCaches(safeUser);
        return {
          success: true,
          user: safeUser,
          doctor: safeDoc,
          token: data.token,
          expiresAt: data.expiresAt
        };
      }
      return { success: false, error: data.error || 'Failed to configure doctor PIN.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Doctor PIN setup service unreachable' };
    }
  }

  async doctorResetPin(doctorId: string, newPin: string): Promise<{ success: boolean; doctor?: Doctor; error?: string }> {
    try {
      const res = await this.authFetch(`${this.baseUrl}/auth/doctor-reset-pin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ doctorId, newPin })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        return { success: true, doctor: data.doctor ? stripSensitiveUserFields(data.doctor) : undefined };
      }
      return { success: false, error: data.error || 'Failed to update doctor PIN.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error resetting doctor PIN' };
    }
  }

  async logout(): Promise<void> {
    const token = this.getAuthToken();
    this.clearAuthToken();
    if (!token) return;
    try {
      await fetch(`${this.baseUrl}/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
    } catch {}
  }

  async requestPasswordReset(
    identifier: string,
    googleAccessToken?: string | null
  ): Promise<{ success: boolean; sentTo?: string; sender?: string; message?: string; error?: string }> {
    try {
      const res = await fetch(`${this.baseUrl}/auth/request-reset`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, googleAccessToken: googleAccessToken || undefined })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        return { success: true, sentTo: data.sentTo, sender: data.sender, message: data.message };
      }
      return { success: false, error: data.error || 'Unable to send verification code.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to contact password recovery service' };
    }
  }

  async resetPasswordWithOtp(identifier: string, otp: string, newPassword: string): Promise<AuthResponse> {
    try {
      const res = await fetch(`${this.baseUrl}/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier, otp, newPassword })
      });
      const data = await res.json();
      if (res.ok && data.success && data.user) {
        if (data.token) {
          this.setAuthToken(data.token, data.expiresAt);
        }
        const safeUser = stripSensitiveUserFields(data.user);
        this.syncUserToLocalCaches(safeUser);
        return { success: true, user: safeUser, token: data.token, expiresAt: data.expiresAt };
      }
      return { success: false, error: data.error || 'Failed to reset password' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to connect to password reset service' };
    }
  }

  async sendSecurityEmail(params: {
    toEmail: string;
    fullName?: string;
    actionType?: 'login' | 'register';
    googleAccessToken?: string | null;
  }): Promise<{ success: boolean; messageId?: string; error?: string }> {
    if (!this.getAuthToken()) {
      return { success: false, error: 'Authentication required' };
    }
    try {
      const res = await this.authFetch(`${this.baseUrl}/auth/send-security-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params)
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        return { success: true, messageId: data.messageId };
      }
      return { success: false, error: data.error || 'Failed to dispatch security notification' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error' };
    }
  }

  async getUsers(): Promise<User[]> {
    if (!this.getAuthToken()) {
      return [];
    }
    try {
      const res = await this.authFetch(`${this.baseUrl}/auth/users`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.users)) {
          const safeUsers = data.users.map(stripSensitiveUserFields);
          try {
            localStorage.setItem('xenon_users', JSON.stringify(safeUsers));
            localStorage.setItem('telemed_users', JSON.stringify(safeUsers));
          } catch {}
          return safeUsers;
        }
      }
    } catch (err) {
      console.warn('API error fetching users:', err);
    }
    return [];
  }

  async getUser(id: string): Promise<User | null> {
    if (!this.getAuthToken()) return null;
    try {
      const res = await this.authFetch(`${this.baseUrl}/users/${encodeURIComponent(id)}`);
      if (res.ok) {
        const data = await res.json();
        return data.user ? stripSensitiveUserFields(data.user) : null;
      }
    } catch (err) {
      console.warn(`API error fetching user ${id}:`, err);
    }
    return null;
  }

  async updateUser(
    id: string,
    updates: Partial<User> & { currentPassword?: string }
  ): Promise<{ success: boolean; user?: User; emailNotification?: EmailNotificationSummary; error?: string }> {
    if (!this.getAuthToken()) {
      return { success: false, error: 'Sign in required to update your profile.' };
    }
    try {
      const res = await this.authFetch(`${this.baseUrl}/users/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates)
      });
      const data = await res.json();
      if (res.ok && data.success && data.user) {
        const safeUser = stripSensitiveUserFields(data.user);
        this.syncUserToLocalCaches(safeUser);
        return { success: true, user: safeUser, emailNotification: data.emailNotification };
      }
      return { success: false, error: data.error || 'Failed to update user profile in database' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Database unreachable' };
    }
  }

  async registerPatient(user: Partial<User>): Promise<AuthResponse> {
    try {
      const res = await fetch(`${this.baseUrl}/auth/register-patient`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ user })
      });
      const data = await res.json();
      if (res.ok && data.success && data.user) {
        if (data.token) {
          this.setAuthToken(data.token, data.expiresAt);
        }
        const safeUser = stripSensitiveUserFields(data.user);
        this.syncUserToLocalCaches(safeUser);
        return {
          success: true,
          user: safeUser,
          token: data.token,
          expiresAt: data.expiresAt,
          emailNotification: data.emailNotification
        };
      }
      return { success: false, error: data.error || 'Registration failed' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error registering patient' };
    }
  }

  async registerDoctor(
    doctor: Doctor & { pin?: string },
    user?: Partial<User>
  ): Promise<{ success: boolean; user?: User; doctor?: Doctor; error?: string }> {
    if (!this.getAuthToken()) {
      return { success: false, error: 'Administrator authentication required.' };
    }
    try {
      const res = await this.authFetch(`${this.baseUrl}/auth/register-doctor`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ doctor, user })
      });
      const data = await res.json();
      if (res.ok && data.success && data.user) {
        const safeUser = stripSensitiveUserFields(data.user);
        const safeDoc = data.doctor ? stripSensitiveUserFields(data.doctor) : stripSensitiveUserFields(doctor);
        return { success: true, user: safeUser, doctor: safeDoc };
      }
      return { success: false, error: data.error || 'Doctor registration failed' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error during doctor registration' };
    }
  }

  // --------------------------------------------------------------------------
  // VITALS TELEMETRY SERVICES
  // --------------------------------------------------------------------------

  async getVitals(userId: string): Promise<VitalLogPoint[]> {
    if (this.getAuthToken()) {
      try {
        const res = await this.authFetch(`${this.baseUrl}/vitals/${encodeURIComponent(userId)}`);
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.vitals)) {
            try {
              localStorage.setItem(`telemed_vitals_logs_${userId}`, JSON.stringify(data.vitals));
            } catch {}
            return data.vitals;
          }
        }
      } catch (err) {
        console.warn('API error fetching vitals, using local cache:', err);
      }
    }

    try {
      const cached = localStorage.getItem(`telemed_vitals_logs_${userId}`);
      if (cached) return JSON.parse(cached);
    } catch {}

    return [];
  }

  async saveVitals(userId: string, vitals: VitalLogPoint | VitalLogPoint[]): Promise<{ success: boolean; vitals?: VitalLogPoint[]; error?: string }> {
    if (!this.getAuthToken()) {
      try {
        const currentList = await this.getVitals(userId);
        const updated = Array.isArray(vitals) ? vitals : [vitals, ...currentList.filter(p => p.id !== vitals.id)];
        localStorage.setItem(`telemed_vitals_logs_${userId}`, JSON.stringify(updated));
        window.dispatchEvent(new Event('xenon-vitals-updated'));
        return { success: true, vitals: updated };
      } catch (localErr: any) {
        return { success: false, error: localErr?.message || 'Unable to store local vitals' };
      }
    }

    try {
      const res = await this.authFetch(`${this.baseUrl}/vitals/${encodeURIComponent(userId)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(vitals)
      });
      const data = await res.json();
      if (res.ok && data.success && Array.isArray(data.vitals)) {
        try {
          localStorage.setItem(`telemed_vitals_logs_${userId}`, JSON.stringify(data.vitals));
          window.dispatchEvent(new Event('xenon-vitals-updated'));
        } catch {}
        return { success: true, vitals: data.vitals };
      }
      return { success: false, error: data.error || 'Failed to save vitals in database' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error saving vitals' };
    }
  }

  async deleteVital(userId: string, logId: string): Promise<boolean> {
    if (!this.getAuthToken()) return false;
    try {
      const res = await this.authFetch(`${this.baseUrl}/vitals/${encodeURIComponent(userId)}/${encodeURIComponent(logId)}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        try {
          const cached = localStorage.getItem(`telemed_vitals_logs_${userId}`);
          if (cached) {
            const list = JSON.parse(cached) as VitalLogPoint[];
            const updated = list.filter(p => p.id !== logId);
            localStorage.setItem(`telemed_vitals_logs_${userId}`, JSON.stringify(updated));
            window.dispatchEvent(new Event('xenon-vitals-updated'));
          }
        } catch {}
        return true;
      }
    } catch (err) {
      console.warn('Error deleting vital:', err);
    }
    return false;
  }

  async getSyncKey(userId: string): Promise<{ success: boolean; syncKey?: string; error?: string }> {
    if (!this.getAuthToken()) return { success: false, error: 'Authentication required' };
    try {
      const res = await this.authFetch(`${this.baseUrl}/vitals/sync-key/${encodeURIComponent(userId)}`);
      const data = await res.json();
      if (res.ok && data.success) {
        return { success: true, syncKey: data.syncKey };
      }
      return { success: false, error: data.error || 'Unable to fetch sync key' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error' };
    }
  }

  async rotateSyncKey(userId: string): Promise<{ success: boolean; syncKey?: string; error?: string }> {
    if (!this.getAuthToken()) return { success: false, error: 'Authentication required' };
    try {
      const res = await this.authFetch(`${this.baseUrl}/vitals/sync-key/${encodeURIComponent(userId)}/rotate`, {
        method: 'POST'
      });
      const data = await res.json();
      if (res.ok && data.success) {
        return { success: true, syncKey: data.syncKey };
      }
      return { success: false, error: data.error || 'Unable to rotate sync key' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error' };
    }
  }

  async getHealthSync(userId: string): Promise<{ success: boolean; readings: VitalLogPoint[]; error?: string }> {
    if (!this.getAuthToken()) {
      return { success: false, readings: [], error: 'Authentication required to fetch mobile health sync telemetry.' };
    }
    try {
      const res = await this.authFetch(`${this.baseUrl}/vitals/health-sync/${encodeURIComponent(userId)}`);
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        return { success: false, readings: [], error: err.error || 'Unable to reach mobile health sync service.' };
      }
      const data = await res.json();
      return {
        success: true,
        readings: Array.isArray(data.readings) ? data.readings : []
      };
    } catch (err: any) {
      return { success: false, readings: [], error: err?.message || 'Network error' };
    }
  }

  // --------------------------------------------------------------------------
  // HOSPITALS DATABASE SERVICES
  // --------------------------------------------------------------------------

  async getHospitals(): Promise<Hospital[]> {
    try {
      const res = await fetch(`${this.baseUrl}/hospitals`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.hospitals) && data.hospitals.length > 0) {
          try {
            localStorage.setItem('xenon_hospitals', JSON.stringify(data.hospitals));
          } catch {}
          return data.hospitals;
        }
      }
    } catch (err) {
      console.warn('API error fetching hospitals, using local cache:', err);
    }

    try {
      const cached = localStorage.getItem('xenon_hospitals');
      if (cached) return JSON.parse(cached);
    } catch {}

    return [];
  }

  async createHospital(hospital: Partial<Hospital>): Promise<{ success: boolean; hospital?: Hospital; error?: string }> {
    if (!this.getAuthToken()) {
      return { success: false, error: 'Administrator sign-in required to add hospitals.' };
    }
    try {
      const res = await this.authFetch(`${this.baseUrl}/hospitals`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(hospital)
      });
      const data = await res.json();
      if (res.ok && data.success && data.hospital) {
        try {
          const cached = localStorage.getItem('xenon_hospitals');
          const list: Hospital[] = cached ? JSON.parse(cached) : [];
          const updated = [data.hospital, ...list.filter(h => h.id !== data.hospital.id)];
          localStorage.setItem('xenon_hospitals', JSON.stringify(updated));
          window.dispatchEvent(new Event('xenon-hospitals-updated'));
        } catch {}
        return { success: true, hospital: data.hospital };
      }
      return { success: false, error: data.error || 'Failed to save hospital' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to save hospital' };
    }
  }

  async updateHospital(id: string, updates: Partial<Hospital>): Promise<{ success: boolean; hospital?: Hospital; error?: string }> {
    if (!this.getAuthToken()) {
      return { success: false, error: 'Administrator sign-in required.' };
    }
    try {
      const res = await this.authFetch(`${this.baseUrl}/hospitals/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates)
      });
      const data = await res.json();
      if (res.ok && data.success && data.hospital) {
        try {
          const cached = localStorage.getItem('xenon_hospitals');
          if (cached) {
            const list: Hospital[] = JSON.parse(cached);
            const updated = list.map(h => h.id === id ? data.hospital : h);
            localStorage.setItem('xenon_hospitals', JSON.stringify(updated));
            window.dispatchEvent(new Event('xenon-hospitals-updated'));
          }
        } catch {}
        return { success: true, hospital: data.hospital };
      }
      return { success: false, error: data.error || 'Failed to update hospital' };
    } catch (err: any) {
      return { success: false, error: err?.message };
    }
  }

  async deleteHospital(id: string): Promise<boolean> {
    if (!this.getAuthToken()) return false;
    try {
      const res = await this.authFetch(`${this.baseUrl}/hospitals/${encodeURIComponent(id)}`, {
        method: 'DELETE'
      });
      if (res.ok) {
        try {
          const cached = localStorage.getItem('xenon_hospitals');
          if (cached) {
            const list: Hospital[] = JSON.parse(cached);
            const updated = list.filter(h => h.id !== id);
            localStorage.setItem('xenon_hospitals', JSON.stringify(updated));
            window.dispatchEvent(new Event('xenon-hospitals-updated'));
          }
        } catch {}
        return true;
      }
    } catch {}
    return false;
  }

  // --------------------------------------------------------------------------
  // APPOINTMENTS, MESSAGES & DOCTORS PERSISTENCE
  // --------------------------------------------------------------------------

  async getDoctors(): Promise<Doctor[]> {
    try {
      const res = await fetch(`${this.baseUrl}/doctors`);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.doctors) && data.doctors.length > 0) {
          const safeDocs = data.doctors.map(stripSensitiveUserFields);
          try {
            localStorage.setItem('telemed_doctors', JSON.stringify(safeDocs));
          } catch {}
          return safeDocs;
        }
      }
    } catch (err) {
      console.warn('API error fetching doctors, using local cache:', err);
    }
    try {
      const cached = localStorage.getItem('telemed_doctors');
      if (cached) {
        return (JSON.parse(cached) as Doctor[]).map(stripSensitiveUserFields);
      }
    } catch {}
    return [];
  }

  async saveDoctor(doc: Doctor & { pin?: string }): Promise<{ success: boolean; doctor?: Doctor; error?: string }> {
    if (!this.getAuthToken()) {
      return { success: false, error: 'Authentication required to modify doctor profiles.' };
    }
    try {
      const res = await this.authFetch(`${this.baseUrl}/doctors`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(doc)
      });
      const data = await res.json();
      if (res.ok && data.success) {
        const safeDoc = data.doctor ? stripSensitiveUserFields(data.doctor) : stripSensitiveUserFields(doc);
        return { success: true, doctor: safeDoc };
      }
      return { success: false, error: data.error || 'Failed to persist doctor' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error' };
    }
  }

  async deleteDoctor(id: string): Promise<boolean> {
    if (!this.getAuthToken()) return false;
    try {
      const res = await this.authFetch(`${this.baseUrl}/doctors/${encodeURIComponent(id)}`, {
        method: 'DELETE'
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async getAppointments(): Promise<Appointment[]> {
    if (!this.getAuthToken()) return [];
    try {
      const res = await this.authFetch(`${this.baseUrl}/appointments`);
      if (res.ok) {
        const data = await res.json();
        return Array.isArray(data.appointments) ? data.appointments : [];
      }
    } catch (err) {
      console.warn('Error fetching appointments:', err);
    }
    return [];
  }

  async createAppointment(apt: Appointment): Promise<{ success: boolean; appointment?: Appointment; error?: string }> {
    if (!this.getAuthToken()) {
      return { success: false, error: 'Sign in required to persist appointments.' };
    }
    try {
      const res = await this.authFetch(`${this.baseUrl}/appointments`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(apt)
      });
      const data = await res.json();
      if (res.ok && data.success) {
        return { success: true, appointment: data.appointment || apt };
      }
      return { success: false, error: data.error || 'Failed to record appointment in database' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error saving appointment' };
    }
  }

  async saveMessage(msg: ChatMessage): Promise<{ success: boolean; message?: ChatMessage; error?: string }> {
    if (!this.getAuthToken()) {
      return { success: false, error: 'Authentication required' };
    }
    try {
      const res = await this.authFetch(`${this.baseUrl}/messages`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(msg)
      });
      const data = await res.json();
      if (res.ok && data.success) {
        return { success: true, message: data.message };
      }
      return { success: false, error: data.error || 'Failed to save message' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error' };
    }
  }

  async syncOfflineQueue(
    appointments: Appointment[],
    messages: ChatMessage[]
  ): Promise<{ success: boolean; error?: string }> {
    if (!this.getAuthToken()) {
      return { success: false, error: 'Sign in required before syncing queued data.' };
    }
    try {
      const res = await this.authFetch(`${this.baseUrl}/sync`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appointments, messages })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        return { success: true };
      }
      return { success: false, error: data.error || `Sync server responded with ${res.status}` };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Synchronization failed' };
    }
  }

  // --------------------------------------------------------------------------
  // ADMIN SEO / SITEMAP SERVICES
  // --------------------------------------------------------------------------

  async getSitemap(): Promise<{ success: boolean; payload?: SitemapInspectionPayload; error?: string }> {
    if (!this.getAuthToken()) return { success: false, error: 'Administrator sign-in required.' };
    try {
      const res = await this.authFetch(`${this.baseUrl}/seo/sitemap`);
      const data = await res.json();
      if (res.ok && data.success) {
        return { success: true, payload: data };
      }
      return { success: false, error: data.error || 'Failed to inspect live sitemap.xml.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Unable to load sitemap configuration.' };
    }
  }

  async syncSitemap(): Promise<{ success: boolean; payload?: SitemapInspectionPayload & { syncedFiles?: string[] }; error?: string }> {
    if (!this.getAuthToken()) return { success: false, error: 'Administrator sign-in required.' };
    try {
      const res = await this.authFetch(`${this.baseUrl}/seo/sitemap/sync`, { method: 'POST' });
      const data = await res.json();
      if (res.ok && data.success) {
        return { success: true, payload: data };
      }
      return { success: false, error: data.error || 'Failed to write static sitemap snapshot.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Static sitemap sync failed.' };
    }
  }

  async updateSitemapRoute(
    path: string,
    updates: { enabled?: boolean; changefreq?: SitemapChangeFreq; priority?: string }
  ): Promise<{ success: boolean; payload?: SitemapInspectionPayload; error?: string }> {
    if (!this.getAuthToken()) return { success: false, error: 'Administrator sign-in required.' };
    try {
      const res = await this.authFetch(`${this.baseUrl}/seo/sitemap/config`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path, ...updates })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        return { success: true, payload: data };
      }
      return { success: false, error: data.error || 'Failed to update route configuration.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to update route configuration.' };
    }
  }

  async addSitemapCustomRoute(route: {
    path: string;
    label: string;
    changefreq: SitemapChangeFreq;
    priority: string;
    multilingual: boolean;
    enabled: boolean;
  }): Promise<{ success: boolean; payload?: SitemapInspectionPayload; error?: string }> {
    if (!this.getAuthToken()) return { success: false, error: 'Administrator sign-in required.' };
    try {
      const res = await this.authFetch(`${this.baseUrl}/seo/sitemap/custom`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(route)
      });
      const data = await res.json();
      if (res.ok && data.success) {
        return { success: true, payload: data };
      }
      return { success: false, error: data.error || 'Unable to save custom route.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Unable to save custom route.' };
    }
  }

  async deleteSitemapCustomRoute(id: string): Promise<{ success: boolean; payload?: SitemapInspectionPayload; error?: string }> {
    if (!this.getAuthToken()) return { success: false, error: 'Administrator sign-in required.' };
    try {
      const res = await this.authFetch(`${this.baseUrl}/seo/sitemap/custom/${encodeURIComponent(id)}`, {
        method: 'DELETE'
      });
      const data = await res.json();
      if (res.ok && data.success) {
        return { success: true, payload: data };
      }
      return { success: false, error: data.error || 'Unable to remove custom route.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Unable to remove custom route.' };
    }
  }

  // --------------------------------------------------------------------------
  // CMS SITE CONTENT SERVICES
  // --------------------------------------------------------------------------

  async getCmsContent(): Promise<{ success: boolean; content?: CmsSiteContent; error?: string }> {
    try {
      const res = await fetch(`${this.baseUrl}/cms/content`);
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && data.content) {
        try {
          localStorage.setItem('xenon_cms_content', JSON.stringify(data.content));
        } catch {}
        return { success: true, content: data.content };
      }
      return { success: false, error: data.error || 'Failed to load CMS content.' };
    } catch (err: any) {
      try {
        const cached = localStorage.getItem('xenon_cms_content');
        if (cached) {
          return { success: true, content: JSON.parse(cached) };
        }
      } catch {}
      return { success: false, error: err?.message || 'Unable to fetch CMS content.' };
    }
  }

  async updateCmsContent(content: CmsSiteContent): Promise<{ success: boolean; content?: CmsSiteContent; error?: string }> {
    if (!this.getAuthToken()) return { success: false, error: 'Administrator sign-in required.' };
    try {
      const res = await this.authFetch(`${this.baseUrl}/cms/content`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(content)
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && data.content) {
        try {
          localStorage.setItem('xenon_cms_content', JSON.stringify(data.content));
          window.dispatchEvent(new Event('xenon-cms-updated'));
        } catch {}
        return { success: true, content: data.content };
      }
      return { success: false, error: data.error || 'Failed to publish CMS changes.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Unable to publish CMS changes.' };
    }
  }

  async resetCmsContent(): Promise<{ success: boolean; content?: CmsSiteContent; error?: string }> {
    if (!this.getAuthToken()) return { success: false, error: 'Administrator sign-in required.' };
    try {
      const res = await this.authFetch(`${this.baseUrl}/cms/content/reset`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && data.content) {
        try {
          localStorage.setItem('xenon_cms_content', JSON.stringify(data.content));
          window.dispatchEvent(new Event('xenon-cms-updated'));
        } catch {}
        return { success: true, content: data.content };
      }
      return { success: false, error: data.error || 'Failed to reset CMS content.' };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Unable to reset CMS content.' };
    }
  }

  // --------------------------------------------------------------------------
  // SECURITY & DATABASE AUDITING
  // --------------------------------------------------------------------------

  async getDatabaseStatus(): Promise<DatabaseStatus | null> {
    if (!this.getAuthToken()) return null;
    try {
      const res = await this.authFetch(`${this.baseUrl}/database/status`);
      if (res.ok) {
        return await res.json();
      }
    } catch (err) {
      console.warn('Error fetching database status:', err);
    }
    return null;
  }

  async getSecurityAuditLogs(): Promise<SecurityAuditLog[]> {
    if (!this.getAuthToken()) return [];
    try {
      const res = await this.authFetch(`${this.baseUrl}/security/audit-logs`);
      if (res.ok) {
        const data = await res.json();
        return Array.isArray(data.logs) ? data.logs : [];
      }
    } catch (err) {
      console.warn('Error fetching security audit logs:', err);
    }
    return [];
  }

  async sendAppointmentEmail(
    appointment: any,
    recipientEmail: string,
    googleAccessToken?: string | null
  ): Promise<{ success: boolean; dispatched?: boolean; sender?: string; status?: string; messageId?: string; error?: string }> {
    if (!this.getAuthToken()) {
      return { success: false, error: 'Sign in required to send appointment confirmation email.' };
    }
    try {
      const res = await this.authFetch(`${this.baseUrl}/appointments/send-email`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ appointment, recipientEmail, googleAccessToken: googleAccessToken || undefined })
      });
      const data = await res.json().catch(() => ({}));
      return {
        success: Boolean(res.ok && data.success),
        dispatched: Boolean(data.dispatched),
        sender: data.sender,
        status: data.status,
        messageId: data.messageId,
        error: data.error
      };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Network error sending email' };
    }
  }

  async getEmailLogs(): Promise<{
    success: boolean;
    senderEmail: string;
    smtpConfigured: boolean;
    logs: EmailDispatchLog[];
    error?: string;
  }> {
    if (!this.getAuthToken()) {
      return { success: false, senderEmail: '', smtpConfigured: false, logs: [], error: 'Admin sign-in required.' };
    }
    try {
      const res = await this.authFetch(`${this.baseUrl}/admin/email-logs`);
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        return {
          success: true,
          senderEmail: data.senderEmail || '',
          smtpConfigured: Boolean(data.smtpConfigured),
          logs: Array.isArray(data.logs) ? data.logs : []
        };
      }
      return {
        success: false,
        senderEmail: '',
        smtpConfigured: false,
        logs: [],
        error: data.error || 'Failed to inspect email dispatch logs.'
      };
    } catch (err: any) {
      return {
        success: false,
        senderEmail: '',
        smtpConfigured: false,
        logs: [],
        error: err?.message || 'Network error'
      };
    }
  }

  async sendAdminTestEmail(toEmail: string): Promise<{
    success: boolean;
    dispatched: boolean;
    status?: string;
    sender?: string;
    messageId?: string;
    error?: string;
  }> {
    if (!this.getAuthToken()) {
      return { success: false, dispatched: false, error: 'Admin sign-in required.' };
    }
    try {
      const res = await this.authFetch(`${this.baseUrl}/admin/email-test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ toEmail })
      });
      const data = await res.json().catch(() => ({}));
      return {
        success: Boolean(res.ok && data.success),
        dispatched: Boolean(data.dispatched),
        status: data.status,
        sender: data.sender,
        messageId: data.messageId,
        error: data.error
      };
    } catch (err: any) {
      return { success: false, dispatched: false, error: err?.message || 'Network error' };
    }
  }

  async logSecurityEvent(event: string, actor: string, severity: 'info' | 'warning' | 'critical', details: string): Promise<void> {
    if (!this.getAuthToken()) return;
    try {
      await this.authFetch(`${this.baseUrl}/security/audit-event`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event, actor, severity, details })
      });
    } catch {}
  }

  // Helper to keep sanitized local user cache in sync (never caches developer admin or credentials)
  private syncUserToLocalCaches(user: User): void {
    const safeUser = stripSensitiveUserFields(user);
    try {
      if (safeUser.role === 'developer') {
        localStorage.removeItem('telemed_current_user');
      } else {
        localStorage.setItem('telemed_current_user', JSON.stringify(safeUser));
      }
      const cached = localStorage.getItem('xenon_users') || localStorage.getItem('telemed_users');
      let list: User[] = cached ? JSON.parse(cached).map(stripSensitiveUserFields) : [];
      const idx = list.findIndex(u => u.id === safeUser.id || u.username === safeUser.username);
      if (idx >= 0) {
        list[idx] = safeUser;
      } else {
        list.unshift(safeUser);
      }
      localStorage.setItem('xenon_users', JSON.stringify(list));
      localStorage.setItem('telemed_users', JSON.stringify(list));
      window.dispatchEvent(new Event('xenon-user-updated'));
    } catch (e) {
      console.warn('Error syncing user to local storage:', e);
    }
  }
}

export const api = new ApiService();
