export type CmsRole = 'owner' | 'clinical_reviewer' | 'content_editor' | 'support' | 'auditor';

export interface CmsStaffMember {
  id: string;
  email: string;
  fullName: string;
  role: CmsRole;
  passwordHash: string;
  legacySalt?: string;
  status: 'active' | 'invited' | 'disabled';
  invitedBy?: string;
  createdAt: string;
  updatedAt: string;
  lastLoginAt?: string;
}

export interface CmsSession {
  sid: string;
  staffId: string;
  email: string;
  fullName: string;
  role: CmsRole;
  csrfToken: string;
  ipHash: string;
  uaHash: string;
  ipDisplay: string;
  createdAt: number;
  lastActivityAt: number;
  authAt: number;
  exp: number;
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
  createdAt: string;
  updatedAt: string;
  reviewedById?: string;
  reviewedByEmail?: string;
  reviewedByName?: string;
  reviewedAt?: string;
  reviewReason?: string;
  receiptId?: string;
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

export interface CmsEmergencyBreakGlass {
  id: string;
  requestedById: string;
  requestedByEmail: string;
  targetPatientId: string;
  reason: string;
  status: 'pending' | 'approved' | 'expired';
  approvedById?: string;
  approvedByEmail?: string;
  createdAt: string;
  expiresAt: number;
}

export interface SiteLockdownBroadcastSummary {
  totalPatients: number;
  sentCount: number;
  queuedCount: number;
  failedCount: number;
  subject: string;
  sentAt: string;
  triggeredBy: string;
}

export interface SiteLockdownState {
  active: boolean;
  publicMessage: string;
  activatedAt?: string;
  activatedBy?: string;
  restoredAt?: string;
  restoredBy?: string;
  lastBroadcast?: SiteLockdownBroadcastSummary | null;
}

