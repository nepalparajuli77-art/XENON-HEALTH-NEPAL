import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import express, { type Request, type Response } from 'express';
import { z } from 'zod';
import {
  createCmsSession,
  destroyCmsSession,
  generateDynamicAdminPath,
  getClientIp,
  hasValidAdminGateCookie,
  listActiveCmsSessions,
  mintAdminGateCookie,
  normalizeAdminPathCandidate,
  readCmsSessionFromRequest,
  requireCmsCsrfAndOrigin,
  requireCmsRole,
  requireCmsSession,
  requireFreshAuth,
  resolveAdminRoutePath,
  revokeAllCmsSessions,
  revokeSessionsForStaff,
  rotateCmsSession,
  CMS_IDLE_TIMEOUT_MS,
  type CmsRequest
} from './session';
import { hashPasswordScrypt, verifyStoredPassword } from './password';
import type {
  CmsAuditEntry,
  CmsDraftItem,
  CmsEmergencyBreakGlass,
  CmsRole,
  CmsStaffMember,
  SiteLockdownBroadcastSummary,
  SiteLockdownState
} from './types';
import {
  buildEmergencyBroadcastEmailHtml,
  isStrictEmail,
  stripEmailHeaderCrlf
} from '../emailService';
import type { CmsSiteContent, SitemapConfigState } from '../../src/types';

export interface CmsRouterDeps {
  getDb: () => any;
  saveDb: (db: any) => void;
  getAllDoctorsMerged: () => any[];
  sanitizePublicDoctor: (d: any) => any;
  getEffectiveCmsContent: () => CmsSiteContent;
  sanitizeCmsPayload: (raw: any, actor: string) => CmsSiteContent;
  defaultCmsContent: () => CmsSiteContent;
  processNmcValidation: (cleanNum: string, doctorNameFallback?: string, specialtyFallback?: string) => Promise<any>;
  logSecurityEvent: (ip: string, event: any, actor: string, severity: 'info' | 'warning' | 'critical', details: string) => void;
  dispatchSystemEmail: (opts: any) => Promise<any>;
  recordEmailDispatchLog: (entry: any) => void;
  buildAdminTestEmailHtml: (opts: any) => string;
  buildSecurityAlertEmailHtml: (opts: any) => string;
  getEmailRuntimeConfig: () => any;
  ensureSitemapConfig: () => SitemapConfigState;
  buildSitemapInspectionPayload: (opts: any) => any;
  buildSitemapEntries: (opts: any) => any[];
  generateSitemapXml: (entries: any[]) => string;
  normalizeChangefreq: (val: any, fb?: any) => any;
  normalizePriority: (val: any, fb?: any) => string;
  isDisallowedSitemapPath: (p: string) => boolean;
  resolvePublicOrigin: (req: Request) => string;
  checkLockout: (identifier: string, ip: string) => { locked: boolean; remainingSec: number; reason?: string };
  recordLoginFailure: (identifier: string, ip: string) => { attemptsLeft: number; locked: boolean; remainingSec: number };
  clearLoginFailure: (identifier: string, ip: string) => void;
  getAdminRecoveryEmail: () => string;
}

const VALID_ROLES = ['owner', 'clinical_reviewer', 'content_editor', 'support', 'auditor'] as const;
const STAFF_IDENTIFIER_REGEX = /^[A-Za-z0-9][A-Za-z0-9._@-]{2,159}$/;

function timingSafeTextEqual(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a).digest();
  const digestB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

function getEnvAdminCredentials(): { userId: string; password: string } | null {
  const userId = (process.env.CMS_ADMIN_USER_ID || '').trim();
  const password = (process.env.CMS_ADMIN_PASSWORD || '').trim();
  if (STAFF_IDENTIFIER_REGEX.test(userId) && password.length >= 10) {
    return { userId, password };
  }
  return null;
}

const loginSchema = z
  .object({
    userId: z.string().trim().min(3).max(160).optional(),
    email: z.string().trim().min(3).max(160).optional(),
    password: z.string().min(1).max(128)
  })
  .refine((v) => Boolean((v.userId && v.userId.length >= 3) || (v.email && v.email.length >= 3)), {
    message: 'User ID and password are required.'
  });

const bootstrapSchema = z
  .object({
    userId: z.string().trim().regex(STAFF_IDENTIFIER_REGEX, 'User ID must be 3–64 characters (letters, numbers, _, ., -, @)').max(64).optional(),
    email: z.string().trim().regex(STAFF_IDENTIFIER_REGEX, 'User ID must be 3–64 characters (letters, numbers, _, ., -, @)').max(160).optional(),
    fullName: z.string().trim().min(2).max(120),
    password: z.string().min(8, 'Password must be at least 8 characters').max(128)
  })
  .refine((v) => Boolean(v.userId || v.email), {
    message: 'User ID is required.'
  });

const stepUpSchema = z.object({
  password: z.string().min(1).max(128)
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(10, 'New password must be at least 10 characters').max(128)
});

const draftCreateSchema = z.object({
  resourceType: z.enum(['banner', 'hero', 'advice', 'faq', 'emergency', 'hospital', 'doctor_credential']),
  resourceId: z.string().trim().max(120).optional(),
  title: z.string().trim().min(2).max(180),
  payload: z.any(),
  safetyCritical: z.boolean().optional(),
  nepaliPending: z.boolean().optional(),
  reason: z.string().trim().min(6, 'Please include a short reason for this change').max(500)
});

const draftReviewSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  reason: z.string().trim().min(6, 'Review reason is required (min 6 characters)').max(500)
});

const doctorVerifySchema = z.object({
  status: z.enum(['verified', 'rejected', 'needs_info']),
  reason: z.string().trim().min(6, 'Verification decision reason is required').max(500),
  nmcNumber: z.string().trim().max(40).optional()
});

const staffInviteSchema = z
  .object({
    userId: z.string().trim().regex(STAFF_IDENTIFIER_REGEX, 'User ID must be 3–64 characters (letters, numbers, _, ., -, @)').max(64).optional(),
    email: z.string().trim().regex(STAFF_IDENTIFIER_REGEX, 'User ID must be 3–64 characters (letters, numbers, _, ., -, @)').max(160).optional(),
    fullName: z.string().trim().min(2).max(120),
    role: z.enum(VALID_ROLES),
    temporaryPassword: z.string().min(10, 'Temporary password must be at least 10 characters').max(128),
    reason: z.string().trim().min(4).max(300)
  })
  .refine((v) => Boolean(v.userId || v.email), {
    message: 'Staff User ID is required.'
  });

const staffRoleSchema = z.object({
  role: z.enum(VALID_ROLES),
  reason: z.string().trim().min(6).max(400)
});

const breakglassSchema = z.object({
  patientId: z.string().trim().min(2).max(128),
  reason: z.string().trim().min(20, 'Emergency access reason must be at least 20 characters').max(600)
});

const hospitalMutationSchema = z.object({
  id: z.string().trim().max(128).optional(),
  name: z.string().trim().min(2).max(180),
  name_np: z.string().trim().max(180).optional(),
  address: z.string().trim().min(2).max(240),
  district: z.string().trim().min(2).max(100),
  phone: z.string().trim().max(64).optional(),
  emergency: z.string().trim().max(64).optional(),
  email: z.string().trim().max(160).optional(),
  website: z.string().trim().max(240).optional(),
  type: z.string().trim().max(80).optional(),
  beds: z.coerce.number().int().min(1).max(10000).optional(),
  icu: z.boolean().optional(),
  specialties: z.array(z.string().trim().max(120)).max(30).optional(),
  open_247: z.boolean().optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  description: z.string().trim().max(1200).optional(),
  reason: z.string().trim().min(6).max(400).optional()
});

function sha256Short(val: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(val ?? null)).digest('hex').slice(0, 16);
}

function maskEmail(email?: string): string {
  if (!email || typeof email !== 'string' || !email.includes('@')) return '—';
  const [local, domain] = email.split('@');
  if (local.length <= 1) return `*@${domain}`;
  return `${local[0]}***@${domain}`;
}

function maskPhone(phone?: string): string {
  if (!phone || typeof phone !== 'string') return '—';
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return '***';
  return `${digits.slice(0, 4)}-***-${digits.slice(-3)}`;
}

function ensureCmsCollections(db: any) {
  if (!Array.isArray(db.cmsStaff)) db.cmsStaff = [];
  if (!Array.isArray(db.cmsDrafts)) db.cmsDrafts = [];
  if (!Array.isArray(db.cmsAuditLogs)) db.cmsAuditLogs = [];
  if (!Array.isArray(db.cmsBreakGlass)) db.cmsBreakGlass = [];
}

function isSafetyCriticalResource(resourceType: CmsDraftItem['resourceType'], payload: any, explicitFlag?: boolean): boolean {
  if (resourceType === 'emergency' || resourceType === 'banner' || resourceType === 'hero' || resourceType === 'hospital' || resourceType === 'doctor_credential') {
    return true;
  }
  if (resourceType === 'advice') {
    if (explicitFlag === false) return false;
    return true;
  }
  return Boolean(explicitFlag);
}

function appendCmsAudit(
  deps: CmsRouterDeps,
  params: {
    actorId: string;
    actorEmail: string;
    actorRole: CmsRole | 'system';
    action: string;
    target: string;
    summary: string;
    reason?: string;
    severity?: 'info' | 'warning' | 'critical';
    ip: string;
    beforeObj?: unknown;
    afterObj?: unknown;
    withReceipt?: boolean;
  }
): CmsAuditEntry {
  const db = deps.getDb();
  ensureCmsCollections(db);
  const now = new Date();
  const datePart = now.toISOString().slice(0, 10).replace(/-/g, '');
  const seq = String(db.cmsAuditLogs.length + 1).padStart(4, '0');
  const receiptId = params.withReceipt ? `R-${datePart}-${seq}` : undefined;
  const prevHash = db.cmsAuditLogs[0]?.entryHash || 'GENESIS';
  const beforeHash = params.beforeObj !== undefined ? sha256Short(params.beforeObj) : undefined;
  const afterHash = params.afterObj !== undefined ? sha256Short(params.afterObj) : undefined;

  const core = {
    id: `cms_aud_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
    receiptId,
    ts: now.toISOString(),
    actorId: params.actorId,
    actorEmail: params.actorEmail,
    actorRole: params.actorRole,
    action: params.action,
    target: params.target,
    summary: params.summary,
    reason: params.reason,
    severity: params.severity || 'info',
    ip: params.ip,
    beforeHash,
    afterHash,
    prevHash
  };
  const entryHash = crypto.createHash('sha256').update(`${prevHash}|${JSON.stringify(core)}`).digest('hex');
  const entry: CmsAuditEntry = { ...core, entryHash };
  db.cmsAuditLogs.unshift(entry);
  if (db.cmsAuditLogs.length > 2000) {
    db.cmsAuditLogs = db.cmsAuditLogs.slice(0, 2000);
  }
  deps.saveDb(db);
  return entry;
}

function sanitizeStaffPublic(s: CmsStaffMember) {
  return {
    id: s.id,
    email: s.email,
    fullName: s.fullName,
    role: s.role,
    status: s.status,
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    lastLoginAt: s.lastLoginAt
  };
}

export function createCmsRouter(deps: CmsRouterDeps) {
  const router = express.Router();

  // Kill switch & no-store / noindex / frame-ancestors none headers on all /api/cms/* responses
  router.use((req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
    if (process.env.CMS_DISABLED === 'true') {
      return res.status(503).json({
        success: false,
        code: 'CMS_DISABLED',
        error: 'The CMS administration plane is temporarily disabled by environment configuration.'
      });
    }
    const method = req.method.toUpperCase();
    const isAuthPath = req.path.startsWith('/auth/');
    if (process.env.READ_ONLY === 'true' && !['GET', 'HEAD', 'OPTIONS'].includes(method) && !isAuthPath) {
      return res.status(503).json({
        success: false,
        code: 'READ_ONLY_MODE',
        error: 'Platform is currently in read-only maintenance mode.'
      });
    }
    return next();
  });

  // Public read of live CMS site content (served to patient app / SEO)
  router.get('/content', (_req, res) => {
    const db = deps.getDb();
    const lockdown = db?.siteLockdown;
    return res.json({
      success: true,
      content: deps.getEffectiveCmsContent(),
      siteLockdown: lockdown?.active
        ? {
            active: true,
            publicMessage: String(lockdown.publicMessage || ''),
            activatedAt: lockdown.activatedAt || null
          }
        : {
            active: false,
            publicMessage: '',
            activatedAt: null
          }
    });
  });

  // Attach CMS session if present BEFORE Gate & CSRF/Origin validation
  router.use((req: CmsRequest, _res, next) => {
    const sess = readCmsSessionFromRequest(req);
    if (sess) {
      req.cmsSession = sess;
    }
    next();
  });

  // Require valid dynamic page gate cookie (or active CMS session) so direct endpoint probing returns 404
  router.use((req: CmsRequest, res, next) => {
    if (req.cmsSession || hasValidAdminGateCookie(req)) {
      return next();
    }
    return res.status(404).json({ success: false, error: 'Not found.' });
  });

  // Enforce Origin + X-XH-CSRF on all mutating routes under /api/cms/* (except GET /content)
  router.use(requireCmsCsrfAndOrigin);

  // Auth status (minimum metadata only — never exposes User IDs or secrets)
  router.get('/auth/status', (req, res) => {
    mintAdminGateCookie(req, res);
    const envAdmin = getEnvAdminCredentials();
    const db = deps.getDb();
    ensureCmsCollections(db);
    const activeOwners = db.cmsStaff.filter((s: CmsStaffMember) => s.role === 'owner' && s.status === 'active');
    return res.json({
      success: true,
      needsOwnerBootstrap: !envAdmin && activeOwners.length === 0
    });
  });

  // One-time Owner Bootstrap (permanently locked once an owner exists or env secret is set)
  router.post('/auth/bootstrap', async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const lockout = deps.checkLockout('cms:bootstrap', ip);
    if (lockout.locked) {
      return res.status(429).json({
        success: false,
        code: 'ACCOUNT_TEMPORARILY_LOCKED',
        error: `Too many failed attempts. Try again in ${lockout.remainingSec}s.`,
        retryAfterSec: lockout.remainingSec
      });
    }

    const envAdmin = getEnvAdminCredentials();
    const db = deps.getDb();
    ensureCmsCollections(db);
    const hasOwner = Boolean(envAdmin) || db.cmsStaff.some((s: CmsStaffMember) => s.role === 'owner' && s.status === 'active');
    if (hasOwner) {
      return res.status(403).json({
        success: false,
        error: 'Access denied.'
      });
    }

    const parsed = bootstrapSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        error: parsed.error.issues[0]?.message || 'Invalid credentials.'
      });
    }

    const expectedOwnerName = (process.env.CMS_ADMIN_OWNER_NAME || 'Aarav Parajuli')
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');
    const submittedOwnerName = parsed.data.fullName
      .trim()
      .toLowerCase()
      .replace(/\s+/g, ' ');

    if (!timingSafeTextEqual(submittedOwnerName, expectedOwnerName)) {
      const attempt = deps.recordLoginFailure('cms:bootstrap', ip);
      appendCmsAudit(deps, {
        actorId: 'unverified',
        actorEmail: (parsed.data.userId || parsed.data.email || 'unknown').trim().toLowerCase(),
        actorRole: 'system',
        action: 'CMS_BOOTSTRAP_NAME_REJECTED',
        target: 'owner_bootstrap',
        summary: 'Rejected admin verification attempt due to unrecognized administrator name.',
        severity: 'warning',
        ip
      });
      return res.status(403).json({
        success: false,
        error: attempt.locked
          ? `Too many failed attempts. Try again in ${attempt.remainingSec}s.`
          : 'Administrator verification failed.'
      });
    }

    deps.clearLoginFailure('cms:bootstrap', ip);

    const rawIdentifier = (parsed.data.userId || parsed.data.email || '').trim();
    const cleanId = rawIdentifier.toLowerCase();
    const canonicalName = (process.env.CMS_ADMIN_OWNER_NAME || 'Aarav Parajuli').trim();
    const { password } = parsed.data;
    const passwordHash = await hashPasswordScrypt(password);
    const nowIso = new Date().toISOString();
    const owner: CmsStaffMember = {
      id: `staff_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      email: cleanId,
      fullName: canonicalName,
      role: 'owner',
      passwordHash,
      status: 'active',
      createdAt: nowIso,
      updatedAt: nowIso,
      lastLoginAt: nowIso
    };
    db.cmsStaff.push(owner);
    const activeAdminRoute = resolveAdminRoutePath(db, {
      ensureForExistingOwner: true,
      saveDb: deps.saveDb
    });
    deps.saveDb(db);

    mintAdminGateCookie(req, res);
    const session = createCmsSession(req, res, owner);
    appendCmsAudit(deps, {
      actorId: owner.id,
      actorEmail: owner.email,
      actorRole: 'owner',
      action: 'CMS_OWNER_BOOTSTRAPPED',
      target: owner.email,
      summary: 'Initial workspace owner verified and CMS admin session started.',
      severity: 'warning',
      ip: getClientIp(req),
      withReceipt: true
    });

    return res.json({
      success: true,
      staff: sanitizeStaffPublic(owner),
      csrfToken: session.csrfToken,
      authAt: session.authAt,
      expiresAt: session.exp,
      idleTimeoutMs: CMS_IDLE_TIMEOUT_MS,
      stepUpFreshUntil: session.authAt + 300 * 1000,
      adminRoute: activeAdminRoute
    });
  });

  // Server-side User ID + Password Verification
  router.post('/auth/login', async (req: Request, res: Response) => {
    const ip = getClientIp(req);
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: 'User ID and password are required.' });
    }

    const rawIdentifier = (parsed.data.userId || parsed.data.email || '').trim();
    const cleanIdentifier = rawIdentifier.toLowerCase();
    const lockout = deps.checkLockout(`cms:${cleanIdentifier}`, ip);
    if (lockout.locked) {
      return res.status(429).json({
        success: false,
        code: 'ACCOUNT_TEMPORARILY_LOCKED',
        error: `Too many failed sign-in attempts. Try again in ${lockout.remainingSec}s.`,
        retryAfterSec: lockout.remainingSec
      });
    }

    const db = deps.getDb();
    ensureCmsCollections(db);

    const envAdmin = getEnvAdminCredentials();
    if (envAdmin && timingSafeTextEqual(cleanIdentifier, envAdmin.userId.toLowerCase())) {
      if (!timingSafeTextEqual(parsed.data.password, envAdmin.password)) {
        const attempt = deps.recordLoginFailure(`cms:${cleanIdentifier}`, ip);
        return res.status(401).json({
          success: false,
          error: attempt.locked
            ? `Sign-in locked for ${attempt.remainingSec}s due to repeated failures.`
            : `Invalid credentials. ${attempt.attemptsLeft} attempts remaining.`,
          attemptsLeft: attempt.attemptsLeft
        });
      }

      deps.clearLoginFailure(`cms:${cleanIdentifier}`, ip);

      let staff: CmsStaffMember | undefined =
        db.cmsStaff.find((s: CmsStaffMember) => s.email.toLowerCase() === cleanIdentifier && s.status === 'active') ||
        db.cmsStaff.find((s: CmsStaffMember) => s.role === 'owner' && s.status === 'active');

      const nowIso = new Date().toISOString();
      if (!staff) {
        staff = {
          id: 'staff_owner_env',
          email: envAdmin.userId.toLowerCase(),
          fullName: (process.env.CMS_ADMIN_OWNER_NAME || 'Aarav Parajuli').trim(),
          role: 'owner',
          passwordHash: await hashPasswordScrypt(envAdmin.password),
          status: 'active',
          createdAt: nowIso,
          updatedAt: nowIso,
          lastLoginAt: nowIso
        };
        db.cmsStaff.push(staff);
      } else {
        staff.email = envAdmin.userId.toLowerCase();
        staff.lastLoginAt = nowIso;
        staff.updatedAt = nowIso;
      }
      const activeAdminRoute = resolveAdminRoutePath(db, {
        ensureForExistingOwner: true,
        saveDb: deps.saveDb
      });
      deps.saveDb(db);

      mintAdminGateCookie(req, res);
      const session = createCmsSession(req, res, staff);
      appendCmsAudit(deps, {
        actorId: staff.id,
        actorEmail: staff.email,
        actorRole: staff.role,
        action: 'CMS_LOGIN_VERIFIED',
        target: staff.email,
        summary: 'Verified User ID and password on server; CMS admin session started.',
        severity: 'info',
        ip
      });

      return res.json({
        success: true,
        staff: sanitizeStaffPublic(staff),
        csrfToken: session.csrfToken,
        authAt: session.authAt,
        expiresAt: session.exp,
        idleTimeoutMs: CMS_IDLE_TIMEOUT_MS,
        stepUpFreshUntil: session.authAt + 300 * 1000,
        adminRoute: activeAdminRoute
      });
    }

    const staff: CmsStaffMember | undefined = db.cmsStaff.find(
      (s: CmsStaffMember) => s.email.toLowerCase() === cleanIdentifier
    );

    if (!staff || staff.status !== 'active') {
      const attempt = deps.recordLoginFailure(`cms:${cleanIdentifier}`, ip);
      return res.status(401).json({
        success: false,
        error: attempt.locked
          ? `Sign-in locked for ${attempt.remainingSec}s due to repeated failures.`
          : 'Invalid credentials.',
        attemptsLeft: attempt.attemptsLeft
      });
    }

    const check = await verifyStoredPassword(parsed.data.password, staff.passwordHash, staff.legacySalt);
    if (!check.valid) {
      const attempt = deps.recordLoginFailure(`cms:${cleanIdentifier}`, ip);
      return res.status(401).json({
        success: false,
        error: attempt.locked
          ? `Sign-in locked for ${attempt.remainingSec}s due to repeated failures.`
          : `Invalid credentials. ${attempt.attemptsLeft} attempts remaining.`,
        attemptsLeft: attempt.attemptsLeft
      });
    }

    deps.clearLoginFailure(`cms:${cleanIdentifier}`, ip);

    if (check.needsRehash) {
      staff.passwordHash = await hashPasswordScrypt(parsed.data.password);
      delete staff.legacySalt;
    }
    staff.lastLoginAt = new Date().toISOString();
    staff.updatedAt = new Date().toISOString();
    const activeAdminRoute = resolveAdminRoutePath(db, {
      ensureForExistingOwner: true,
      saveDb: deps.saveDb
    });
    deps.saveDb(db);

    mintAdminGateCookie(req, res);
    const session = createCmsSession(req, res, staff);
    appendCmsAudit(deps, {
      actorId: staff.id,
      actorEmail: staff.email,
      actorRole: staff.role,
      action: 'CMS_LOGIN_VERIFIED',
      target: staff.email,
      summary: 'Verified User ID and password on server; CMS admin session started.',
      severity: 'info',
      ip
    });

    return res.json({
      success: true,
      staff: sanitizeStaffPublic(staff),
      csrfToken: session.csrfToken,
      authAt: session.authAt,
      expiresAt: session.exp,
      idleTimeoutMs: CMS_IDLE_TIMEOUT_MS,
      stepUpFreshUntil: session.authAt + 300 * 1000,
      adminRoute: activeAdminRoute
    });
  });

  // Current CMS Session Snapshot
  router.get('/auth/session', requireCmsSession, (req: CmsRequest, res: Response) => {
    const s = req.cmsSession!;
    const db = deps.getDb();
    ensureCmsCollections(db);
    const staff: CmsStaffMember | undefined = db.cmsStaff.find((m: CmsStaffMember) => m.id === s.staffId);
    if (!staff || staff.status !== 'active') {
      destroyCmsSession(req, res);
      return res.status(401).json({ success: false, code: 'CMS_AUTH_REQUIRED', error: 'Account revoked.' });
    }
    const activeAdminRoute = resolveAdminRoutePath(db, {
      ensureForExistingOwner: true,
      saveDb: deps.saveDb
    });
    return res.json({
      success: true,
      staff: sanitizeStaffPublic(staff),
      csrfToken: s.csrfToken,
      authAt: s.authAt,
      expiresAt: s.exp,
      idleTimeoutMs: CMS_IDLE_TIMEOUT_MS,
      stepUpFreshUntil: s.authAt + 300 * 1000,
      adminRoute: activeAdminRoute
    });
  });

  // Step-Up Re-authentication for destructive / sensitive actions (password verified on server)
  router.post('/auth/step-up', requireCmsSession, async (req: CmsRequest, res: Response) => {
    const parsed = stepUpSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: 'Current password is required.' });
    }

    const db = deps.getDb();
    ensureCmsCollections(db);
    const staff: CmsStaffMember | undefined = db.cmsStaff.find((m: CmsStaffMember) => m.id === req.cmsSession!.staffId);
    if (!staff || staff.status !== 'active') {
      return res.status(401).json({ success: false, error: 'Staff record unavailable.' });
    }

    const envAdmin = getEnvAdminCredentials();
    const matchesEnvPassword =
      Boolean(envAdmin) &&
      staff.role === 'owner' &&
      timingSafeTextEqual(staff.email.toLowerCase(), envAdmin!.userId.toLowerCase()) &&
      timingSafeTextEqual(parsed.data.password, envAdmin!.password);
    const pwCheck = matchesEnvPassword
      ? { valid: true }
      : await verifyStoredPassword(parsed.data.password, staff.passwordHash, staff.legacySalt);
    if (!pwCheck.valid) {
      appendCmsAudit(deps, {
        actorId: staff.id,
        actorEmail: staff.email,
        actorRole: staff.role,
        action: 'CMS_STEP_UP_FAILED',
        target: staff.email,
        summary: 'Failed step-up password verification.',
        severity: 'warning',
        ip: getClientIp(req)
      });
      return res.status(401).json({ success: false, error: 'Invalid password.' });
    }

    const rotated = rotateCmsSession(req, res, req.cmsSession!, staff, true);
    appendCmsAudit(deps, {
      actorId: staff.id,
      actorEmail: staff.email,
      actorRole: staff.role,
      action: 'CMS_STEP_UP_VERIFIED',
      target: staff.email,
      summary: 'Step-up identity verification completed for sensitive actions.',
      severity: 'info',
      ip: getClientIp(req)
    });

    return res.json({
      success: true,
      csrfToken: rotated.csrfToken,
      authAt: rotated.authAt,
      stepUpFreshUntil: rotated.authAt + 300 * 1000
    });
  });

  // Change own staff password (requires fresh Step-Up)
  router.post('/auth/change-password', requireCmsSession, requireFreshAuth(300), async (req: CmsRequest, res: Response) => {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid password payload.' });
    }

    const db = deps.getDb();
    ensureCmsCollections(db);
    const staff: CmsStaffMember | undefined = db.cmsStaff.find((m: CmsStaffMember) => m.id === req.cmsSession!.staffId);
    if (!staff) {
      return res.status(404).json({ success: false, error: 'Staff account not found.' });
    }

    const check = await verifyStoredPassword(parsed.data.currentPassword, staff.passwordHash, staff.legacySalt);
    if (!check.valid) {
      return res.status(401).json({ success: false, error: 'Current password is incorrect.' });
    }

    staff.passwordHash = await hashPasswordScrypt(parsed.data.newPassword);
    delete staff.legacySalt;
    staff.updatedAt = new Date().toISOString();
    deps.saveDb(db);

    const rotated = rotateCmsSession(req, res, req.cmsSession!, staff, true);
    revokeSessionsForStaff(staff.id, rotated.sid);

    const entry = appendCmsAudit(deps, {
      actorId: staff.id,
      actorEmail: staff.email,
      actorRole: staff.role,
      action: 'CMS_PASSWORD_CHANGED',
      target: staff.email,
      summary: 'Admin password updated and all other active sessions for this account were revoked.',
      severity: 'warning',
      ip: getClientIp(req),
      withReceipt: true
    });

    return res.json({
      success: true,
      csrfToken: rotated.csrfToken,
      receiptId: entry.receiptId,
      updatedAt: staff.updatedAt
    });
  });

  router.post('/auth/logout', (req: CmsRequest, res: Response) => {
    const s = req.cmsSession || readCmsSessionFromRequest(req);
    if (s) {
      appendCmsAudit(deps, {
        actorId: s.staffId,
        actorEmail: s.email,
        actorRole: s.role,
        action: 'CMS_LOGOUT',
        target: s.email,
        summary: 'Signed out from CMS admin session.',
        severity: 'info',
        ip: getClientIp(req)
      });
    }
    destroyCmsSession(req, res);
    return res.json({ success: true });
  });

  // ============================================================================
  // REVIEW QUEUE & DASHBOARD SUMMARY
  // ============================================================================
  router.get('/review-queue', requireCmsSession, (req: CmsRequest, res: Response) => {
    const db = deps.getDb();
    ensureCmsCollections(db);
    const doctors = deps.getAllDoctorsMerged().map(deps.sanitizePublicDoctor);
    const pendingDoctors = doctors.filter((d: any) => !d.verificationStatus || d.verificationStatus === 'pending' || d.verificationStatus === 'needs_info');
    const pendingDrafts = db.cmsDrafts.filter((d: CmsDraftItem) => d.status === 'pending_review');
    const recentCriticalLogs = (db.securityAuditLogs || []).filter((l: any) => l.severity === 'critical').slice(0, 10);

    const nowMs = Date.now();
    const staleThresholdMs = 180 * 24 * 60 * 60 * 1000;
    const overdueHospitals = (db.hospitals || []).filter((h: any) => {
      const ref = h.lastVerifiedAt || h.updated_at || h.created_at;
      if (!ref) return true;
      return nowMs - new Date(ref).getTime() > staleThresholdMs;
    });

    return res.json({
      success: true,
      pendingDoctors,
      pendingDrafts,
      recentCriticalLogs,
      overdueHospitalsCount: overdueHospitals.length,
      stats: {
        doctorsTotal: doctors.length,
        pendingDoctorsCount: pendingDoctors.length,
        pendingDraftsCount: pendingDrafts.length,
        hospitalsTotal: (db.hospitals || []).length,
        auditEventsCount: db.cmsAuditLogs.length
      }
    });
  });

  // ============================================================================
  // DOCTORS NMC REVIEW & MANAGEMENT
  // ============================================================================
  router.get('/doctors', requireCmsSession, (_req, res: Response) => {
    const docs = deps.getAllDoctorsMerged().map(deps.sanitizePublicDoctor);
    return res.json({ success: true, doctors: docs, count: docs.length });
  });

  router.post(
    '/doctors/:id/verify',
    requireCmsSession,
    requireCmsRole('owner', 'clinical_reviewer'),
    async (req: CmsRequest, res: Response) => {
      const { id } = req.params;
      const parsed = doctorVerifySchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid verification payload.' });
      }

      const db = deps.getDb();
      if (!Array.isArray(db.doctors)) db.doctors = [];
      const merged = deps.getAllDoctorsMerged();
      const target = merged.find((d: any) => d.id === id);
      if (!target) {
        return res.status(404).json({ success: false, error: 'Doctor profile not found.' });
      }

      const nmcNum = (parsed.data.nmcNumber || target.nmc_number || '').replace(/[^0-9]/g, '');
      const nmcCheck = nmcNum ? await deps.processNmcValidation(nmcNum, target.name, target.specialty) : null;
      const nowIso = new Date().toISOString();

      const updatedDoc = {
        ...target,
        verificationStatus: parsed.data.status,
        verified: parsed.data.status === 'verified',
        verificationReason: parsed.data.reason,
        lastVerifiedAt: nowIso,
        verifiedBy: req.cmsSession!.email,
        nmcCheckResult: nmcCheck?.record?.council_status || target.nmcCheckResult || 'REVIEWED',
        updated_at: nowIso
      };

      const idx = db.doctors.findIndex((d: any) => d.id === id);
      if (idx >= 0) db.doctors[idx] = updatedDoc;
      else db.doctors.push(updatedDoc);
      deps.saveDb(db);

      const entry = appendCmsAudit(deps, {
        actorId: req.cmsSession!.staffId,
        actorEmail: req.cmsSession!.email,
        actorRole: req.cmsSession!.role,
        action: `DOCTOR_VERIFICATION_${parsed.data.status.toUpperCase()}`,
        target: `${target.name} (${target.nmc_number || id})`,
        summary: `Marked doctor verification as ${parsed.data.status}.`,
        reason: parsed.data.reason,
        severity: parsed.data.status === 'rejected' ? 'warning' : 'info',
        ip: getClientIp(req),
        beforeObj: { verificationStatus: target.verificationStatus || 'pending' },
        afterObj: { verificationStatus: parsed.data.status },
        withReceipt: true
      });

      return res.json({
        success: true,
        doctor: deps.sanitizePublicDoctor(updatedDoc),
        nmcCheck,
        receiptId: entry.receiptId
      });
    }
  );

  router.post(
    '/doctors/:id/reset-pin',
    requireCmsSession,
    requireCmsRole('owner'),
    requireFreshAuth(300),
    async (req: CmsRequest, res: Response) => {
      const { id } = req.params;
      const newPin = String(req.body?.newPin || '').trim();
      const reason = String(req.body?.reason || '').trim();
      if (newPin.length < 8 || newPin.length > 64) {
        return res.status(400).json({ success: false, error: 'New doctor portal PIN/passcode must be 8–64 characters.' });
      }
      if (reason.length < 6) {
        return res.status(400).json({ success: false, error: 'Reason for credential reset is required.' });
      }

      const db = deps.getDb();
      if (!Array.isArray(db.doctors)) db.doctors = [];
      const merged = deps.getAllDoctorsMerged();
      const target = merged.find((d: any) => d.id === id);
      if (!target) {
        return res.status(404).json({ success: false, error: 'Doctor profile not found.' });
      }

      const hash = await hashPasswordScrypt(newPin);
      const updatedDoc = {
        ...target,
        pin_hash: hash,
        updated_at: new Date().toISOString()
      };
      delete updatedDoc.pin;
      delete updatedDoc.pin_salt;

      const idx = db.doctors.findIndex((d: any) => d.id === id);
      if (idx >= 0) db.doctors[idx] = updatedDoc;
      else db.doctors.push(updatedDoc);
      deps.saveDb(db);

      const entry = appendCmsAudit(deps, {
        actorId: req.cmsSession!.staffId,
        actorEmail: req.cmsSession!.email,
        actorRole: req.cmsSession!.role,
        action: 'DOCTOR_PIN_RESET',
        target: `${target.name} (${id})`,
        summary: 'Reset doctor portal credential hash.',
        reason,
        severity: 'warning',
        ip: getClientIp(req),
        withReceipt: true
      });

      return res.json({
        success: true,
        doctor: deps.sanitizePublicDoctor(updatedDoc),
        receiptId: entry.receiptId
      });
    }
  );

  // ============================================================================
  // HOSPITALS DIRECTORY MANAGEMENT
  // ============================================================================
  router.get('/hospitals', requireCmsSession, (_req, res: Response) => {
    const db = deps.getDb();
    return res.json({
      success: true,
      hospitals: db.hospitals || [],
      count: (db.hospitals || []).length
    });
  });

  router.post(
    '/hospitals',
    requireCmsSession,
    requireCmsRole('owner', 'clinical_reviewer', 'content_editor'),
    (req: CmsRequest, res: Response) => {
      const parsed = hospitalMutationSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid hospital payload.' });
      }

      const db = deps.getDb();
      if (!Array.isArray(db.hospitals)) db.hospitals = [];
      const data = parsed.data;
      const nowIso = new Date().toISOString();
      const id = data.id || `hosp_${Date.now()}`;
      const existing = db.hospitals.find((h: any) => h.id === id);

      const nextHospital = {
        ...(existing || {}),
        id,
        name: data.name,
        name_np: data.name_np || existing?.name_np || data.name,
        address: data.address,
        district: data.district,
        phone: data.phone || existing?.phone || '+977-01-4000000',
        emergency: data.emergency || existing?.emergency || '102',
        email: data.email ?? existing?.email ?? '',
        website: data.website ?? existing?.website ?? '',
        type: data.type || existing?.type || 'General',
        beds: data.beds ?? existing?.beds ?? 50,
        icu: data.icu ?? existing?.icu ?? false,
        specialties: data.specialties && data.specialties.length > 0 ? data.specialties : existing?.specialties || ['Emergency & Trauma'],
        open_247: data.open_247 ?? existing?.open_247 ?? true,
        lat: data.lat ?? existing?.lat ?? 27.7052,
        lng: data.lng ?? existing?.lng ?? 85.3142,
        description: data.description ?? existing?.description ?? 'Verified healthcare facility.',
        lastVerifiedAt: nowIso,
        verifiedBy: req.cmsSession!.email,
        updated_at: nowIso,
        created_at: existing?.created_at || nowIso
      };

      if (existing) {
        const idx = db.hospitals.findIndex((h: any) => h.id === id);
        db.hospitals[idx] = nextHospital;
      } else {
        db.hospitals.unshift(nextHospital);
      }
      deps.saveDb(db);

      const entry = appendCmsAudit(deps, {
        actorId: req.cmsSession!.staffId,
        actorEmail: req.cmsSession!.email,
        actorRole: req.cmsSession!.role,
        action: existing ? 'HOSPITAL_UPDATED' : 'HOSPITAL_CREATED',
        target: `${nextHospital.name} (${id})`,
        summary: existing ? 'Updated hospital facility and emergency specs.' : 'Added new hospital to directory.',
        reason: data.reason || 'Verified hospital update',
        severity: 'info',
        ip: getClientIp(req),
        beforeObj: existing || null,
        afterObj: nextHospital,
        withReceipt: true
      });

      return res.json({ success: true, hospital: nextHospital, receiptId: entry.receiptId });
    }
  );

  router.delete(
    '/hospitals/:id',
    requireCmsSession,
    requireCmsRole('owner'),
    requireFreshAuth(300),
    (req: CmsRequest, res: Response) => {
      const { id } = req.params;
      const db = deps.getDb();
      if (!Array.isArray(db.hospitals)) {
        return res.status(404).json({ success: false, error: 'Hospital not found.' });
      }
      const existing = db.hospitals.find((h: any) => h.id === id);
      if (!existing) {
        return res.status(404).json({ success: false, error: 'Hospital not found.' });
      }
      db.hospitals = db.hospitals.filter((h: any) => h.id !== id);
      deps.saveDb(db);

      const entry = appendCmsAudit(deps, {
        actorId: req.cmsSession!.staffId,
        actorEmail: req.cmsSession!.email,
        actorRole: req.cmsSession!.role,
        action: 'HOSPITAL_DELETED',
        target: `${existing.name} (${id})`,
        summary: 'Removed hospital record from directory.',
        reason: String(req.body?.reason || 'Facility removed by owner'),
        severity: 'warning',
        ip: getClientIp(req),
        beforeObj: existing,
        withReceipt: true
      });

      return res.json({ success: true, receiptId: entry.receiptId });
    }
  );

  // ============================================================================
  // CONTENT DRAFTS, BILINGUAL PARITY, CHANGE TRAY & DUAL-APPROVER PUBLISH
  // ============================================================================
  router.get('/content/drafts', requireCmsSession, (_req, res: Response) => {
    const db = deps.getDb();
    ensureCmsCollections(db);
    return res.json({
      success: true,
      drafts: db.cmsDrafts,
      liveContent: deps.getEffectiveCmsContent()
    });
  });

  router.post(
    '/content/drafts',
    requireCmsSession,
    requireCmsRole('owner', 'clinical_reviewer', 'content_editor'),
    (req: CmsRequest, res: Response) => {
      const parsed = draftCreateSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid draft payload.' });
      }

      const data = parsed.data;
      const safetyCritical = isSafetyCriticalResource(data.resourceType, data.payload, data.safetyCritical);
      const currentLive = deps.getEffectiveCmsContent();
      const db = deps.getDb();
      ensureCmsCollections(db);

      const draft: CmsDraftItem = {
        id: `draft_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
        resourceType: data.resourceType,
        resourceId: data.resourceId,
        title: data.title,
        payload: data.payload,
        previousPayload: currentLive,
        safetyCritical,
        nepaliPending: Boolean(data.nepaliPending),
        authorId: req.cmsSession!.staffId,
        authorEmail: req.cmsSession!.email,
        authorName: req.cmsSession!.fullName,
        status: 'pending_review',
        reason: data.reason,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      db.cmsDrafts.unshift(draft);
      if (db.cmsDrafts.length > 200) {
        db.cmsDrafts = db.cmsDrafts.slice(0, 200);
      }
      deps.saveDb(db);

      appendCmsAudit(deps, {
        actorId: req.cmsSession!.staffId,
        actorEmail: req.cmsSession!.email,
        actorRole: req.cmsSession!.role,
        action: 'CMS_DRAFT_STAGED',
        target: `${draft.resourceType}:${draft.title}`,
        summary: `Staged ${safetyCritical ? 'safety-critical' : 'standard'} content draft for review.`,
        reason: draft.reason,
        severity: 'info',
        ip: getClientIp(req),
        afterObj: draft.payload
      });

      return res.status(201).json({ success: true, draft });
    }
  );

  // Dual-Approver Review & Publish
  router.post(
    '/content/drafts/:id/review',
    requireCmsSession,
    requireCmsRole('owner', 'clinical_reviewer'),
    (req: CmsRequest, res: Response) => {
      const { id } = req.params;
      const parsed = draftReviewSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid review request.' });
      }

      const db = deps.getDb();
      ensureCmsCollections(db);
      const draft: CmsDraftItem | undefined = db.cmsDrafts.find((d: CmsDraftItem) => d.id === id);
      if (!draft) {
        return res.status(404).json({ success: false, error: 'Draft not found.' });
      }
      if (draft.status !== 'pending_review') {
        return res.status(400).json({ success: false, error: `Draft is already ${draft.status}.` });
      }

      if (parsed.data.decision === 'approve' && draft.safetyCritical && draft.authorId === req.cmsSession!.staffId) {
        return res.status(403).json({
          success: false,
          code: 'DUAL_APPROVER_REQUIRED',
          error: 'Two-person verification required: a different reviewer or owner must approve safety-critical content.'
        });
      }

      const nowIso = new Date().toISOString();
      draft.status = parsed.data.decision === 'approve' ? 'approved' : 'rejected';
      draft.reviewedById = req.cmsSession!.staffId;
      draft.reviewedByEmail = req.cmsSession!.email;
      draft.reviewedByName = req.cmsSession!.fullName;
      draft.reviewedAt = nowIso;
      draft.reviewReason = parsed.data.reason;
      draft.updatedAt = nowIso;

      let updatedLive = deps.getEffectiveCmsContent();
      const beforeLive = JSON.parse(JSON.stringify(updatedLive));
      if (draft.status === 'approved') {
        updatedLive = deps.sanitizeCmsPayload(draft.payload, req.cmsSession!.email);
        db.cmsContent = updatedLive;
      }

      const entry = appendCmsAudit(deps, {
        actorId: req.cmsSession!.staffId,
        actorEmail: req.cmsSession!.email,
        actorRole: req.cmsSession!.role,
        action: draft.status === 'approved' ? 'CMS_DRAFT_APPROVED_PUBLISHED' : 'CMS_DRAFT_REJECTED',
        target: `${draft.resourceType}:${draft.title}`,
        summary:
          draft.status === 'approved'
            ? `Approved and published ${draft.safetyCritical ? 'safety-critical ' : ''}draft authored by ${draft.authorEmail}.`
            : `Rejected draft authored by ${draft.authorEmail}.`,
        reason: parsed.data.reason,
        severity: draft.safetyCritical ? 'warning' : 'info',
        ip: getClientIp(req),
        beforeObj: beforeLive,
        afterObj: draft.status === 'approved' ? updatedLive : draft.payload,
        withReceipt: true
      });
      draft.receiptId = entry.receiptId;
      deps.saveDb(db);

      return res.json({
        success: true,
        draft,
        content: updatedLive,
        receiptId: entry.receiptId
      });
    }
  );

  // Direct publish ONLY for non-safety-critical FAQs or editor staging
  router.put(
    '/content',
    requireCmsSession,
    requireCmsRole('owner', 'clinical_reviewer', 'content_editor'),
    (req: CmsRequest, res: Response) => {
      const payload = req.body;
      const reason = String(payload?.reason || '').trim();
      const safetyCritical = payload?.safetyCritical !== false;
      if (reason.length < 6) {
        return res.status(400).json({ success: false, error: 'A change reason (min 6 characters) is required.' });
      }
      if (safetyCritical) {
        return res.status(403).json({
          success: false,
          code: 'STAGING_REQUIRED',
          error: 'Safety-critical clinical changes must be staged as a draft and approved by a second reviewer.'
        });
      }
      if (req.cmsSession!.role === 'content_editor') {
        return res.status(403).json({
          success: false,
          code: 'REVIEW_REQUIRED',
          error: 'Editors must submit changes to the Review Queue before live publishing.'
        });
      }

      const db = deps.getDb();
      const before = deps.getEffectiveCmsContent();
      const next = deps.sanitizeCmsPayload(payload, req.cmsSession!.email);
      db.cmsContent = next;
      deps.saveDb(db);

      const entry = appendCmsAudit(deps, {
        actorId: req.cmsSession!.staffId,
        actorEmail: req.cmsSession!.email,
        actorRole: req.cmsSession!.role,
        action: 'CMS_CONTENT_PUBLISHED',
        target: 'site_content',
        summary: 'Published non-safety-critical site content update.',
        reason,
        severity: 'info',
        ip: getClientIp(req),
        beforeObj: before,
        afterObj: next,
        withReceipt: true
      });

      return res.json({ success: true, content: next, receiptId: entry.receiptId });
    }
  );

  router.post(
    '/content/reset',
    requireCmsSession,
    requireCmsRole('owner'),
    requireFreshAuth(300),
    (req: CmsRequest, res: Response) => {
      const db = deps.getDb();
      const before = deps.getEffectiveCmsContent();
      const fresh = deps.defaultCmsContent();
      fresh.updatedBy = req.cmsSession!.email;
      db.cmsContent = fresh;
      deps.saveDb(db);

      const entry = appendCmsAudit(deps, {
        actorId: req.cmsSession!.staffId,
        actorEmail: req.cmsSession!.email,
        actorRole: req.cmsSession!.role,
        action: 'CMS_CONTENT_RESET',
        target: 'site_content',
        summary: 'Reset live CMS content back to clinical defaults.',
        reason: String(req.body?.reason || 'Owner restored clinical defaults'),
        severity: 'critical',
        ip: getClientIp(req),
        beforeObj: before,
        afterObj: fresh,
        withReceipt: true
      });

      return res.json({ success: true, content: fresh, receiptId: entry.receiptId });
    }
  );

  // ============================================================================
  // STAFF & RBAC MANAGEMENT (OWNER ONLY FOR WRITES; AUDITOR READ)
  // ============================================================================
  router.get('/people/staff', requireCmsSession, requireCmsRole('owner', 'auditor'), (_req, res: Response) => {
    const db = deps.getDb();
    ensureCmsCollections(db);
    return res.json({
      success: true,
      staff: db.cmsStaff.map(sanitizeStaffPublic)
    });
  });

  router.post(
    '/people/staff/invite',
    requireCmsSession,
    requireCmsRole('owner'),
    requireFreshAuth(300),
    async (req: CmsRequest, res: Response) => {
      const parsed = staffInviteSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid staff details.' });
      }

      const db = deps.getDb();
      ensureCmsCollections(db);
      const email = (parsed.data.userId || parsed.data.email || '').trim().toLowerCase();
      if (db.cmsStaff.some((s: CmsStaffMember) => s.email.toLowerCase() === email)) {
        return res.status(409).json({ success: false, error: 'A staff account with this User ID already exists.' });
      }

      const passwordHash = await hashPasswordScrypt(parsed.data.temporaryPassword);
      const member: CmsStaffMember = {
        id: `staff_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
        email,
        fullName: parsed.data.fullName,
        role: parsed.data.role,
        passwordHash,
        status: 'active',
        invitedBy: req.cmsSession!.email,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };
      db.cmsStaff.push(member);
      deps.saveDb(db);

      const entry = appendCmsAudit(deps, {
        actorId: req.cmsSession!.staffId,
        actorEmail: req.cmsSession!.email,
        actorRole: req.cmsSession!.role,
        action: 'STAFF_MEMBER_ADDED',
        target: `${member.email} (${member.role})`,
        summary: `Provisioned CMS staff account with role ${member.role}.`,
        reason: parsed.data.reason,
        severity: 'warning',
        ip: getClientIp(req),
        afterObj: sanitizeStaffPublic(member),
        withReceipt: true
      });

      return res.status(201).json({ success: true, staff: sanitizeStaffPublic(member), receiptId: entry.receiptId });
    }
  );

  router.post(
    '/people/staff/:id/role',
    requireCmsSession,
    requireCmsRole('owner'),
    requireFreshAuth(300),
    (req: CmsRequest, res: Response) => {
      const { id } = req.params;
      const parsed = staffRoleSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid role payload.' });
      }

      const db = deps.getDb();
      ensureCmsCollections(db);
      const target: CmsStaffMember | undefined = db.cmsStaff.find((s: CmsStaffMember) => s.id === id);
      if (!target) {
        return res.status(404).json({ success: false, error: 'Staff member not found.' });
      }

      const activeOwners = db.cmsStaff.filter((s: CmsStaffMember) => s.role === 'owner' && s.status === 'active');
      if (target.role === 'owner' && parsed.data.role !== 'owner' && activeOwners.length <= 1) {
        return res.status(400).json({ success: false, error: 'Cannot demote the last active workspace owner.' });
      }

      const prevRole = target.role;
      target.role = parsed.data.role;
      target.updatedAt = new Date().toISOString();
      deps.saveDb(db);

      // Force affected staff member to re-authenticate with new role
      revokeSessionsForStaff(target.id);

      const entry = appendCmsAudit(deps, {
        actorId: req.cmsSession!.staffId,
        actorEmail: req.cmsSession!.email,
        actorRole: req.cmsSession!.role,
        action: 'STAFF_ROLE_UPDATED',
        target: target.email,
        summary: `Changed role from ${prevRole} to ${target.role}.`,
        reason: parsed.data.reason,
        severity: 'critical',
        ip: getClientIp(req),
        beforeObj: { role: prevRole },
        afterObj: { role: target.role },
        withReceipt: true
      });

      return res.json({ success: true, staff: sanitizeStaffPublic(target), receiptId: entry.receiptId });
    }
  );

  router.delete(
    '/people/staff/:id',
    requireCmsSession,
    requireCmsRole('owner'),
    requireFreshAuth(300),
    (req: CmsRequest, res: Response) => {
      const { id } = req.params;
      const db = deps.getDb();
      ensureCmsCollections(db);
      const target: CmsStaffMember | undefined = db.cmsStaff.find((s: CmsStaffMember) => s.id === id);
      if (!target) {
        return res.status(404).json({ success: false, error: 'Staff member not found.' });
      }
      if (target.id === req.cmsSession!.staffId) {
        return res.status(400).json({ success: false, error: 'You cannot revoke your own active owner account.' });
      }
      const activeOwners = db.cmsStaff.filter((s: CmsStaffMember) => s.role === 'owner' && s.status === 'active');
      if (target.role === 'owner' && activeOwners.length <= 1) {
        return res.status(400).json({ success: false, error: 'Cannot remove the last active owner.' });
      }

      target.status = 'disabled';
      target.updatedAt = new Date().toISOString();
      deps.saveDb(db);
      revokeSessionsForStaff(target.id);

      const entry = appendCmsAudit(deps, {
        actorId: req.cmsSession!.staffId,
        actorEmail: req.cmsSession!.email,
        actorRole: req.cmsSession!.role,
        action: 'STAFF_ACCESS_REVOKED',
        target: target.email,
        summary: `Disabled CMS staff access for ${target.email}.`,
        reason: String(req.body?.reason || 'Access revoked by owner'),
        severity: 'critical',
        ip: getClientIp(req),
        withReceipt: true
      });

      return res.json({ success: true, receiptId: entry.receiptId });
    }
  );

  // ============================================================================
  // OWNER-ONLY LOGIN DETAILS DIRECTORY EXPORT & PATIENT PASSWORD RESET
  // ============================================================================
  router.get(
    '/people/credentials-directory',
    requireCmsSession,
    requireCmsRole('owner'),
    requireFreshAuth(300),
    (req: CmsRequest, res: Response) => {
      res.setHeader('Cache-Control', 'no-store');
      const db = deps.getDb();
      ensureCmsCollections(db);

      const envAdmin = getEnvAdminCredentials();
      const activeAdminRoute = resolveAdminRoutePath(db, {
        ensureForExistingOwner: true,
        saveDb: deps.saveDb
      });
      const admins = db.cmsStaff
        .filter((s: CmsStaffMember) => s.status === 'active')
        .map((s: CmsStaffMember) => ({
          id: s.id,
          userId: s.email,
          fullName: s.fullName,
          role: s.role === 'owner' ? 'Single Administrator' : s.role,
          loginPath: activeAdminRoute,
          passwordStatus: envAdmin && s.email.toLowerCase() === envAdmin.userId.toLowerCase()
            ? 'Configured via server secret (CMS_ADMIN_PASSWORD) + scrypt hash'
            : 'Configured (one-way server scrypt hash)',
          lastLoginAt: s.lastLoginAt || null
        }));

      const doctors = deps.getAllDoctorsMerged().map((d: any) => ({
        id: d.id,
        name: d.name,
        nmcNumber: d.nmc_number || '',
        specialty: d.specialty || '',
        hospital: d.hospital || '',
        loginPortal: 'Sign In modal -> Enter as Doctor',
        passcodeConfigured: Boolean(d.pin_hash),
        passcodeStatus: d.pin_hash
          ? 'Configured (one-way server scrypt hash)'
          : 'Unclaimed (doctor sets passcode on first sign-in or via Admin reset)'
      }));

      const patients = (db.users || [])
        .filter((u: any) => u.role === 'patient')
        .map((u: any) => ({
          id: u.id,
          username: u.username,
          fullName: u.full_name,
          email: u.email || '',
          phone: u.phone || '',
          district: u.district || 'Kathmandu',
          loginPortal: 'Sign In modal -> Username / Email + Password or Google Sign-In',
          passwordConfigured: Boolean(u.password_hash || u.password),
          authStatus: u.password_hash
            ? 'Password configured (one-way server scrypt hash)'
            : 'Google Sign-In / Email recovery required',
          createdAt: u.created_at || null
        }));

      const entry = appendCmsAudit(deps, {
        actorId: req.cmsSession!.staffId,
        actorEmail: req.cmsSession!.email,
        actorRole: req.cmsSession!.role,
        action: 'CREDENTIALS_DIRECTORY_DOWNLOADED',
        target: 'all_accounts_directory',
        summary: `Exported login directory for ${admins.length} admin, ${doctors.length} doctors, and ${patients.length} patients.`,
        severity: 'warning',
        ip: getClientIp(req),
        withReceipt: true
      });

      return res.json({
        success: true,
        generatedAt: new Date().toISOString(),
        receiptId: entry.receiptId,
        directory: {
          admins,
          doctors,
          patients,
          securityNote:
            'Existing passwords and doctor passcodes are one-way scrypt hashed on the server so plaintext passwords are never stored in the database or GitHub. Use Reset & Download in the Admin console to issue and save a new credential file for any doctor or patient.'
        }
      });
    }
  );

  router.post(
    '/people/patients/:id/reset-password',
    requireCmsSession,
    requireCmsRole('owner'),
    requireFreshAuth(300),
    async (req: CmsRequest, res: Response) => {
      const { id } = req.params;
      const newPassword = String(req.body?.newPassword || '').trim();
      const reason = String(req.body?.reason || '').trim();
      if (newPassword.length < 8 || newPassword.length > 128) {
        return res.status(400).json({ success: false, error: 'New password must be 8–128 characters.' });
      }
      if (reason.length < 4) {
        return res.status(400).json({ success: false, error: 'Please include a short reason (min 4 characters).' });
      }

      const db = deps.getDb();
      const target = (db.users || []).find((u: any) => u.id === id && u.role === 'patient');
      if (!target) {
        return res.status(404).json({ success: false, error: 'Patient account not found.' });
      }

      target.password_hash = await hashPasswordScrypt(newPassword);
      delete target.password_salt;
      delete target.password;
      target.updated_at = new Date().toISOString();
      deps.saveDb(db);

      const entry = appendCmsAudit(deps, {
        actorId: req.cmsSession!.staffId,
        actorEmail: req.cmsSession!.email,
        actorRole: req.cmsSession!.role,
        action: 'PATIENT_PASSWORD_RESET',
        target: `${target.username} (${target.id})`,
        summary: `Administrator reset password for patient ${target.username}.`,
        reason,
        severity: 'warning',
        ip: getClientIp(req),
        withReceipt: true
      });
      deps.logSecurityEvent(getClientIp(req), 'PASSWORD_RESET', req.cmsSession!.email, 'info', `Patient password reset by admin for ${target.username}.`);

      return res.json({
        success: true,
        patient: {
          id: target.id,
          username: target.username,
          fullName: target.full_name,
          email: target.email || ''
        },
        receiptId: entry.receiptId
      });
    }
  );

  // ============================================================================
  // MASKED PATIENTS, APPOINTMENTS & BREAK-GLASS EMERGENCY ACCESS
  // ============================================================================
  router.get('/people/patients', requireCmsSession, requireCmsRole('owner', 'support', 'clinical_reviewer'), (req: CmsRequest, res: Response) => {
    const db = deps.getDb();
    ensureCmsCollections(db);
    const now = Date.now();
    const activeGrants = db.cmsBreakGlass.filter((b: CmsEmergencyBreakGlass) => b.status === 'approved' && b.expiresAt > now);

    const patients = (db.users || [])
      .filter((u: any) => u.role === 'patient')
      .map((u: any) => {
        const grant = activeGrants.find(
          (g: CmsEmergencyBreakGlass) =>
            g.targetPatientId === u.id &&
            (g.requestedById === req.cmsSession!.staffId || req.cmsSession!.role === 'owner')
        );
        return {
          id: u.id,
          username: u.username,
          full_name: grant ? u.full_name : `${String(u.full_name || 'Patient').slice(0, 2)}***`,
          email: grant ? u.email : maskEmail(u.email),
          phone: grant ? u.phone : maskPhone(u.phone),
          district: u.district || 'Kathmandu',
          created_at: u.created_at,
          unmaskedViaBreakGlass: Boolean(grant),
          breakGlassExpiresAt: grant?.expiresAt
        };
      });

    return res.json({
      success: true,
      patients,
      breakGlassRequests: db.cmsBreakGlass.slice(0, 20)
    });
  });

  router.get('/people/appointments', requireCmsSession, requireCmsRole('owner', 'support', 'clinical_reviewer'), (_req, res: Response) => {
    const db = deps.getDb();
    const masked = (db.appointments || []).slice(0, 200).map((a: any) => ({
      id: a.id,
      date: a.date,
      time: a.time,
      type: a.type,
      status: a.status || 'scheduled',
      doctor_id: a.doctor_id,
      doctor_name: a.doctor_name,
      patient_ref: a.patient_id || maskEmail(a.patient_username),
      patient_phone: maskPhone(a.patient_phone),
      syncedAt: a.syncedAt
    }));
    return res.json({ success: true, appointments: masked, count: masked.length });
  });

  router.post(
    '/breakglass',
    requireCmsSession,
    requireCmsRole('owner', 'support'),
    requireFreshAuth(300),
    async (req: CmsRequest, res: Response) => {
      const parsed = breakglassSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ success: false, error: parsed.error.issues[0]?.message || 'Invalid break-glass request.' });
      }

      const db = deps.getDb();
      ensureCmsCollections(db);
      const patient = (db.users || []).find((u: any) => u.id === parsed.data.patientId && u.role === 'patient');
      if (!patient) {
        return res.status(404).json({ success: false, error: 'Patient record not found.' });
      }

      const activeOwners = db.cmsStaff.filter((s: CmsStaffMember) => s.role === 'owner' && s.status === 'active');
      const autoApproveSingleOwner = req.cmsSession!.role === 'owner' && activeOwners.length === 1;
      const now = Date.now();

      const bg: CmsEmergencyBreakGlass = {
        id: `bg_${now}_${crypto.randomBytes(2).toString('hex')}`,
        requestedById: req.cmsSession!.staffId,
        requestedByEmail: req.cmsSession!.email,
        targetPatientId: patient.id,
        reason: parsed.data.reason,
        status: autoApproveSingleOwner ? 'approved' : 'pending',
        approvedById: autoApproveSingleOwner ? req.cmsSession!.staffId : undefined,
        approvedByEmail: autoApproveSingleOwner ? req.cmsSession!.email : undefined,
        createdAt: new Date(now).toISOString(),
        expiresAt: now + 30 * 60 * 1000
      };

      db.cmsBreakGlass.unshift(bg);
      deps.saveDb(db);

      const entry = appendCmsAudit(deps, {
        actorId: req.cmsSession!.staffId,
        actorEmail: req.cmsSession!.email,
        actorRole: req.cmsSession!.role,
        action: 'PHI_BREAKGLASS',
        target: patient.id,
        summary: autoApproveSingleOwner
          ? `30-minute break-glass unmasked view granted for patient ${patient.id}.`
          : `Break-glass access requested for patient ${patient.id}; awaiting owner approval.`,
        reason: parsed.data.reason,
        severity: 'critical',
        ip: getClientIp(req),
        withReceipt: true
      });
      deps.logSecurityEvent(getClientIp(req), 'TAMPER_ALERT', req.cmsSession!.email, 'critical', `PHI break-glass triggered for ${patient.id}: ${parsed.data.reason}`);

      // Notify owner email addresses (skip non-email User IDs)
      const ownerRecipients = Array.from(
        new Set(
          [
            ...activeOwners.map((o: CmsStaffMember) => o.email),
            deps.getAdminRecoveryEmail()
          ].filter((addr) => typeof addr === 'string' && addr.includes('@'))
        )
      );
      for (const to of ownerRecipients) {
        await deps.dispatchSystemEmail({
          to,
          subject: 'CRITICAL: XENON HEALTH Break-Glass Patient Access Event',
          html: deps.buildSecurityAlertEmailHtml({
            fullName: 'Workspace Owner',
            actionType: 'login',
            timestampIso: bg.createdAt
          }),
          category: 'security_alert',
          onLog: deps.recordEmailDispatchLog
        });
      }

      return res.json({ success: true, breakGlass: bg, receiptId: entry.receiptId });
    }
  );

  router.post(
    '/breakglass/:id/approve',
    requireCmsSession,
    requireCmsRole('owner'),
    requireFreshAuth(300),
    (req: CmsRequest, res: Response) => {
      const { id } = req.params;
      const db = deps.getDb();
      ensureCmsCollections(db);
      const bg: CmsEmergencyBreakGlass | undefined = db.cmsBreakGlass.find((b: CmsEmergencyBreakGlass) => b.id === id);
      if (!bg) {
        return res.status(404).json({ success: false, error: 'Break-glass request not found.' });
      }
      if (bg.requestedById === req.cmsSession!.staffId) {
        return res.status(403).json({ success: false, error: 'A second owner must approve this break-glass request.' });
      }
      bg.status = 'approved';
      bg.approvedById = req.cmsSession!.staffId;
      bg.approvedByEmail = req.cmsSession!.email;
      bg.expiresAt = Date.now() + 30 * 60 * 1000;
      deps.saveDb(db);

      const entry = appendCmsAudit(deps, {
        actorId: req.cmsSession!.staffId,
        actorEmail: req.cmsSession!.email,
        actorRole: req.cmsSession!.role,
        action: 'PHI_BREAKGLASS_APPROVED',
        target: bg.targetPatientId,
        summary: `Approved 30-min break-glass access requested by ${bg.requestedByEmail}.`,
        reason: bg.reason,
        severity: 'critical',
        ip: getClientIp(req),
        withReceipt: true
      });

      return res.json({ success: true, breakGlass: bg, receiptId: entry.receiptId });
    }
  );

  // ============================================================================
  // AUDIT LOGS & EXPORT (OWNER & AUDITOR)
  // ============================================================================
  router.get('/audit-logs', requireCmsSession, requireCmsRole('owner', 'auditor', 'clinical_reviewer'), (_req, res: Response) => {
    const db = deps.getDb();
    ensureCmsCollections(db);
    return res.json({
      success: true,
      cmsAuditLogs: db.cmsAuditLogs.slice(0, 200),
      securityAuditLogs: (db.securityAuditLogs || []).slice(0, 150),
      activeLockouts: Object.keys(db.failedLoginAttempts || {}).length
    });
  });

  router.get(
    '/audit-logs/export',
    requireCmsSession,
    requireCmsRole('owner', 'auditor'),
    requireFreshAuth(300),
    (req: CmsRequest, res: Response) => {
      const db = deps.getDb();
      ensureCmsCollections(db);
      appendCmsAudit(deps, {
        actorId: req.cmsSession!.staffId,
        actorEmail: req.cmsSession!.email,
        actorRole: req.cmsSession!.role,
        action: 'AUDIT_LOG_EXPORTED',
        target: 'cms_audit_logs',
        summary: `Exported ${db.cmsAuditLogs.length} tamper-evident audit receipts.`,
        severity: 'warning',
        ip: getClientIp(req),
        withReceipt: true
      });

      return res.json({
        success: true,
        exportedAt: new Date().toISOString(),
        cmsAuditLogs: db.cmsAuditLogs,
        securityAuditLogs: db.securityAuditLogs || []
      });
    }
  );

  // ============================================================================
  // ACTIVE SESSIONS & EMERGENCY REVOKE ALL
  // ============================================================================
  router.get('/sessions', requireCmsSession, requireCmsRole('owner', 'auditor'), (req: CmsRequest, res: Response) => {
    const active = listActiveCmsSessions().map((s) => ({
      sidPrefix: s.sid.slice(0, 8),
      isCurrent: s.sid === req.cmsSession!.sid,
      staffId: s.staffId,
      email: s.email,
      fullName: s.fullName,
      role: s.role,
      ipDisplay: s.ipDisplay,
      createdAt: new Date(s.createdAt).toISOString(),
      lastActivityAt: new Date(s.lastActivityAt).toISOString(),
      expiresAt: new Date(s.exp).toISOString()
    }));
    return res.json({ success: true, sessions: active });
  });

  router.post(
    '/sessions/revoke-all',
    requireCmsSession,
    requireCmsRole('owner'),
    requireFreshAuth(300),
    (req: CmsRequest, res: Response) => {
      const revokedCount = revokeAllCmsSessions(req.cmsSession!.sid);
      const entry = appendCmsAudit(deps, {
        actorId: req.cmsSession!.staffId,
        actorEmail: req.cmsSession!.email,
        actorRole: req.cmsSession!.role,
        action: 'CMS_SESSIONS_REVOKED_ALL',
        target: 'all_other_sessions',
        summary: `Signed out ${revokedCount} other admin session(s).`,
        reason: String(req.body?.reason || 'Owner revoked other active sessions'),
        severity: 'critical',
        ip: getClientIp(req),
        withReceipt: true
      });
      return res.json({ success: true, revokedCount, receiptId: entry.receiptId });
    }
  );

  // ============================================================================
  // SEO / SITEMAP OPS
  // ============================================================================
  router.get('/seo/sitemap', requireCmsSession, requireCmsRole('owner', 'content_editor', 'clinical_reviewer', 'auditor'), (req: CmsRequest, res: Response) => {
    const db = deps.getDb();
    const origin = deps.resolvePublicOrigin(req);
    const config = deps.ensureSitemapConfig();
    const payload = deps.buildSitemapInspectionPayload({
      origin,
      dbDoctors: db.doctors || [],
      dbHospitals: db.hospitals || [],
      config
    });
    return res.json({ success: true, ...payload });
  });

  router.post('/seo/sitemap/config', requireCmsSession, requireCmsRole('owner', 'content_editor'), (req: CmsRequest, res: Response) => {
    const { path: routePath, enabled, changefreq, priority } = req.body || {};
    if (typeof routePath !== 'string' || !routePath.trim().startsWith('/') || deps.isDisallowedSitemapPath(routePath)) {
      return res.status(400).json({ success: false, error: 'Valid public sitemap path starting with / is required.' });
    }
    const db = deps.getDb();
    const cleanPath = routePath.trim();
    const config = deps.ensureSitemapConfig();
    const existing = config.routeOverrides[cleanPath] || {};
    const nextOverride = { ...existing };
    if (typeof enabled === 'boolean') nextOverride.enabled = enabled;
    if (changefreq !== undefined) nextOverride.changefreq = deps.normalizeChangefreq(changefreq, existing.changefreq || 'weekly');
    if (priority !== undefined) nextOverride.priority = deps.normalizePriority(priority, existing.priority || '0.80');
    config.routeOverrides[cleanPath] = nextOverride;
    deps.saveDb(db);

    const origin = deps.resolvePublicOrigin(req);
    const payload = deps.buildSitemapInspectionPayload({
      origin,
      dbDoctors: db.doctors || [],
      dbHospitals: db.hospitals || [],
      config
    });
    return res.json({ success: true, ...payload });
  });

  router.post('/seo/sitemap/custom', requireCmsSession, requireCmsRole('owner', 'content_editor'), (req: CmsRequest, res: Response) => {
    const { id, path: rawPath, label, changefreq, priority, multilingual, enabled } = req.body || {};
    if (typeof rawPath !== 'string' || !rawPath.trim()) {
      return res.status(400).json({ success: false, error: 'Route path is required.' });
    }
    const normalizedPath = rawPath.trim().startsWith('/') ? rawPath.trim() : `/${rawPath.trim()}`;
    if (deps.isDisallowedSitemapPath(normalizedPath)) {
      return res.status(400).json({ success: false, error: 'Private routes (/cms, /api) cannot be added to sitemap.xml.' });
    }

    const db = deps.getDb();
    const config = deps.ensureSitemapConfig();
    const nowIso = new Date().toISOString();
    const existingIdx = config.customRoutes.findIndex((r: any) => (id && r.id === id) || r.path === normalizedPath);
    const nextRoute = {
      id: existingIdx >= 0 ? config.customRoutes[existingIdx].id : `custom_${Date.now()}`,
      path: normalizedPath,
      label: typeof label === 'string' && label.trim() ? label.trim() : normalizedPath,
      changefreq: deps.normalizeChangefreq(changefreq, 'weekly'),
      priority: deps.normalizePriority(priority, '0.80'),
      multilingual: multilingual !== false,
      enabled: enabled !== false,
      updatedAt: nowIso
    };
    if (existingIdx >= 0) config.customRoutes[existingIdx] = nextRoute;
    else config.customRoutes.push(nextRoute);
    deps.saveDb(db);

    const origin = deps.resolvePublicOrigin(req);
    const payload = deps.buildSitemapInspectionPayload({
      origin,
      dbDoctors: db.doctors || [],
      dbHospitals: db.hospitals || [],
      config
    });
    return res.json({ success: true, route: nextRoute, ...payload });
  });

  router.delete('/seo/sitemap/custom/:id', requireCmsSession, requireCmsRole('owner', 'content_editor'), (req: CmsRequest, res: Response) => {
    const db = deps.getDb();
    const routeId = req.params.id;
    const config = deps.ensureSitemapConfig();
    const target = config.customRoutes.find((r: any) => r.id === routeId);
    if (!target) {
      return res.status(404).json({ success: false, error: 'Custom sitemap route not found.' });
    }
    config.customRoutes = config.customRoutes.filter((r: any) => r.id !== routeId);
    if (target.path && config.routeOverrides[target.path]) {
      delete config.routeOverrides[target.path];
    }
    deps.saveDb(db);

    const origin = deps.resolvePublicOrigin(req);
    const payload = deps.buildSitemapInspectionPayload({
      origin,
      dbDoctors: db.doctors || [],
      dbHospitals: db.hospitals || [],
      config
    });
    return res.json({ success: true, ...payload });
  });

  router.post('/seo/sitemap/sync', requireCmsSession, requireCmsRole('owner', 'content_editor'), (req: CmsRequest, res: Response) => {
    const db = deps.getDb();
    const origin = deps.resolvePublicOrigin(req);
    const config = deps.ensureSitemapConfig();
    const entries = deps.buildSitemapEntries({
      origin,
      dbDoctors: db.doctors || [],
      dbHospitals: db.hospitals || [],
      config
    });
    const xml = deps.generateSitemapXml(entries);

    const syncedFiles: string[] = [];
    const publicSitemap = path.join(process.cwd(), 'public', 'sitemap.xml');
    fs.mkdirSync(path.dirname(publicSitemap), { recursive: true });
    fs.writeFileSync(publicSitemap, xml, 'utf-8');
    syncedFiles.push('public/sitemap.xml');

    const distDir = path.join(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      fs.writeFileSync(path.join(distDir, 'sitemap.xml'), xml, 'utf-8');
      syncedFiles.push('dist/sitemap.xml');
    }

    config.lastSyncedAt = new Date().toISOString();
    deps.saveDb(db);

    const payload = deps.buildSitemapInspectionPayload({
      origin,
      dbDoctors: db.doctors || [],
      dbHospitals: db.hospitals || [],
      config
    });
    return res.json({ success: true, syncedFiles, ...payload });
  });

  // ============================================================================
  // SYSTEM OPS, EMERGENCY KILL SWITCH, EMAIL DIAGNOSTICS & BACKUP (OWNER ONLY)
  // ============================================================================
  const DEFAULT_LOCKDOWN_MESSAGE =
    'XENON HEALTH Nepal is temporarily offline for urgent security maintenance. All patient and clinical services are paused while our security team verifies system integrity. For medical emergencies in Nepal, please call 102 immediately.';

  function collectUniquePatientRecipients(db: any): Array<{ email: string; fullName: string }> {
    const seen = new Set<string>();
    const recipients: Array<{ email: string; fullName: string }> = [];
    const users = Array.isArray(db?.users) ? db.users : [];
    for (const u of users) {
      if (!u || String(u.role || '') !== 'patient') continue;
      const cleanEmail = stripEmailHeaderCrlf(u.email || '');
      if (!isStrictEmail(cleanEmail)) continue;
      const key = cleanEmail.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      recipients.push({
        email: cleanEmail,
        fullName: String(u.full_name || u.username || 'Patient').trim() || 'Patient'
      });
    }
    return recipients;
  }

  function normalizeSiteLockdown(db: any): SiteLockdownState {
    const raw = db?.siteLockdown;
    return {
      active: Boolean(raw?.active),
      publicMessage:
        typeof raw?.publicMessage === 'string' && raw.publicMessage.trim()
          ? raw.publicMessage.trim()
          : DEFAULT_LOCKDOWN_MESSAGE,
      activatedAt: raw?.activatedAt,
      activatedBy: raw?.activatedBy,
      restoredAt: raw?.restoredAt,
      restoredBy: raw?.restoredBy,
      lastBroadcast: raw?.lastBroadcast || null
    };
  }

  router.get('/system/status', requireCmsSession, requireCmsRole('owner', 'auditor'), (_req, res: Response) => {
    const db = deps.getDb();
    const emailCfg = deps.getEmailRuntimeConfig();
    const patientRecipients = collectUniquePatientRecipients(db);
    return res.json({
      success: true,
      environment: process.env.NODE_ENV === 'production' ? 'production' : 'development',
      killSwitches: {
        cmsDisabled: process.env.CMS_DISABLED === 'true',
        aiDisabled: process.env.AI_DISABLED === 'true',
        readOnly: process.env.READ_ONLY === 'true'
      },
      siteLockdown: normalizeSiteLockdown(db),
      patientEmailCount: patientRecipients.length,
      database: {
        engine: 'Xenon Defensive ACID Store',
        usersCount: (db.users || []).length,
        doctorsCount: deps.getAllDoctorsMerged().length,
        hospitalsCount: (db.hospitals || []).length,
        appointmentsCount: (db.appointments || []).length,
        lastUpdated: db.lastUpdated
      },
      email: emailCfg
    });
  });

  const siteLockdownSchema = z.object({
    action: z.enum(['shutdown', 'restore']),
    password: z.string().min(1, 'CMS Owner password is required.').max(128),
    confirmationPhrase: z.string().trim().min(1).max(32),
    publicMessage: z.string().trim().max(2000).optional(),
    sendEmailToPatients: z.boolean().optional().default(false),
    emailSubject: z.string().trim().max(200).optional(),
    emailMessage: z.string().trim().max(4000).optional()
  });

  router.post(
    '/system/site-lockdown',
    requireCmsSession,
    requireCmsRole('owner'),
    async (req: CmsRequest, res: Response) => {
      const parsed = siteLockdownSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          error: parsed.error.issues[0]?.message || 'Invalid lockdown request payload.'
        });
      }

      const { action, password, confirmationPhrase, sendEmailToPatients } = parsed.data;
      const expectedPhrase = action === 'shutdown' ? 'SHUTDOWN' : 'RESTORE';
      if (confirmationPhrase !== expectedPhrase) {
        return res.status(400).json({
          success: false,
          error: `Type exact confirmation phrase "${expectedPhrase}" to continue.`
        });
      }

      const cleanPublicMessage = String(parsed.data.publicMessage || '').trim();
      if (action === 'shutdown' && cleanPublicMessage.length < 10) {
        return res.status(400).json({
          success: false,
          error: 'Enter a public notice message (at least 10 characters) for visitors during shutdown.'
        });
      }

      const cleanEmailSubject = stripEmailHeaderCrlf(parsed.data.emailSubject || '');
      const cleanEmailMessage = String(parsed.data.emailMessage || '').trim();
      if (sendEmailToPatients) {
        if (cleanEmailSubject.length < 3) {
          return res.status(400).json({
            success: false,
            error: 'Enter an email subject (at least 3 characters) before broadcasting to patients.'
          });
        }
        if (cleanEmailMessage.length < 10) {
          return res.status(400).json({
            success: false,
            error: 'Enter an email message (at least 10 characters) before broadcasting to patients.'
          });
        }
      }

      const db = deps.getDb();
      ensureCmsCollections(db);
      const staff: CmsStaffMember | undefined = db.cmsStaff.find((m: CmsStaffMember) => m.id === req.cmsSession!.staffId);
      if (!staff || staff.status !== 'active' || staff.role !== 'owner') {
        return res.status(403).json({ success: false, error: 'Only an active CMS Workspace Owner can toggle the site kill switch.' });
      }

      const envAdmin = getEnvAdminCredentials();
      const matchesEnvPassword =
        Boolean(envAdmin) &&
        timingSafeTextEqual(staff.email.toLowerCase(), envAdmin!.userId.toLowerCase()) &&
        timingSafeTextEqual(password, envAdmin!.password);
      const pwCheck = matchesEnvPassword
        ? { valid: true }
        : await verifyStoredPassword(password, staff.passwordHash, staff.legacySalt);

      const ip = getClientIp(req);
      if (!pwCheck.valid) {
        appendCmsAudit(deps, {
          actorId: staff.id,
          actorEmail: staff.email,
          actorRole: staff.role,
          action: 'CMS_SITE_LOCKDOWN_AUTH_FAILED',
          target: 'public_website',
          summary: `Failed password check while attempting website ${action}.`,
          severity: 'warning',
          ip
        });
        return res.status(401).json({ success: false, error: 'Invalid CMS Owner password.' });
      }

      const rotated = rotateCmsSession(req, res, req.cmsSession!, staff, true);
      const nowIso = new Date().toISOString();
      const prevState = normalizeSiteLockdown(db);
      const isShutdown = action === 'shutdown';

      const nextState: SiteLockdownState = {
        active: isShutdown,
        publicMessage: isShutdown
          ? cleanPublicMessage
          : cleanPublicMessage || prevState.publicMessage || DEFAULT_LOCKDOWN_MESSAGE,
        activatedAt: isShutdown ? nowIso : prevState.activatedAt,
        activatedBy: isShutdown ? staff.email : prevState.activatedBy,
        restoredAt: isShutdown ? prevState.restoredAt : nowIso,
        restoredBy: isShutdown ? prevState.restoredBy : staff.email,
        lastBroadcast: prevState.lastBroadcast || null
      };

      db.siteLockdown = nextState;
      deps.saveDb(db);

      const auditEntry = appendCmsAudit(deps, {
        actorId: staff.id,
        actorEmail: staff.email,
        actorRole: staff.role,
        action: isShutdown ? 'SITE_LOCKDOWN_ACTIVATED' : 'SITE_LOCKDOWN_RESTORED',
        target: 'public_website',
        summary: isShutdown
          ? 'Activated emergency site-wide kill switch; public website and APIs blocked (CMS admin kept active).'
          : 'Lifted emergency site-wide kill switch; public website and APIs restored.',
        reason: isShutdown ? nextState.publicMessage.slice(0, 240) : 'Service restored by CMS Owner',
        severity: isShutdown ? 'critical' : 'info',
        ip,
        beforeObj: { active: prevState.active },
        afterObj: { active: nextState.active },
        withReceipt: true
      });

      deps.logSecurityEvent(
        ip,
        isShutdown ? 'SITE_LOCKDOWN_ACTIVATED' : 'SITE_LOCKDOWN_RESTORED',
        staff.email,
        isShutdown ? 'critical' : 'info',
        isShutdown
          ? `Emergency website kill switch activated by ${staff.email}. Public routes returning HTTP 503.`
          : `Website lockdown lifted by ${staff.email}. Public routes restored.`
      );

      let broadcastSummary: SiteLockdownBroadcastSummary | null = null;
      if (sendEmailToPatients) {
        const recipients = collectUniquePatientRecipients(db);
        let sentCount = 0;
        let queuedCount = 0;
        let failedCount = 0;

        const BATCH_SIZE = 5;
        for (let i = 0; i < recipients.length; i += BATCH_SIZE) {
          const chunk = recipients.slice(i, i + BATCH_SIZE);
          const results = await Promise.all(
            chunk.map((recipient) =>
              deps.dispatchSystemEmail({
                to: recipient.email,
                subject: cleanEmailSubject,
                html: buildEmergencyBroadcastEmailHtml({
                  fullName: recipient.fullName,
                  subject: cleanEmailSubject,
                  message: cleanEmailMessage,
                  timestampIso: nowIso,
                  isShutdown
                }),
                category: 'emergency_broadcast',
                onLog: deps.recordEmailDispatchLog
              })
            )
          );
          for (const r of results) {
            if (r.dispatched) sentCount += 1;
            else if (r.status === 'queued_missing_smtp_pass') queuedCount += 1;
            else failedCount += 1;
          }
        }

        broadcastSummary = {
          totalPatients: recipients.length,
          sentCount,
          queuedCount,
          failedCount,
          subject: cleanEmailSubject,
          sentAt: nowIso,
          triggeredBy: staff.email
        };

        db.siteLockdown.lastBroadcast = broadcastSummary;
        deps.saveDb(db);

        appendCmsAudit(deps, {
          actorId: staff.id,
          actorEmail: staff.email,
          actorRole: staff.role,
          action: 'PATIENT_BROADCAST_EMAIL_SENT',
          target: 'all_patients',
          summary: `Dispatched patient email broadcast "${cleanEmailSubject}" (${sentCount} sent, ${queuedCount} queued, ${failedCount} failed out of ${recipients.length} patients).`,
          severity: isShutdown ? 'critical' : 'info',
          ip,
          withReceipt: true
        });
      }

      return res.json({
        success: true,
        siteLockdown: db.siteLockdown,
        patientEmailCount: collectUniquePatientRecipients(db).length,
        broadcast: broadcastSummary,
        receiptId: auditEntry.receiptId,
        csrfToken: rotated.csrfToken,
        stepUpFreshUntil: rotated.authAt + 300 * 1000
      });
    }
  );

  router.get('/system/email-logs', requireCmsSession, requireCmsRole('owner', 'auditor'), (_req, res: Response) => {
    const db = deps.getDb();
    const cfg = deps.getEmailRuntimeConfig();
    return res.json({
      success: true,
      ...cfg,
      logs: (db.emailDispatchLogs || []).slice(0, 100)
    });
  });

  router.post(
    '/system/email-test',
    requireCmsSession,
    requireCmsRole('owner'),
    requireFreshAuth(300),
    async (req: CmsRequest, res: Response) => {
      const toEmail = String(req.body?.toEmail || '').trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toEmail) || /[\r\n]/.test(toEmail)) {
        return res.status(400).json({ success: false, error: 'Valid recipient email address is required.' });
      }
      const dispatchResult = await deps.dispatchSystemEmail({
        to: toEmail,
        subject: 'XENON HEALTH System Mailer Diagnostics',
        html: deps.buildAdminTestEmailHtml({
          recipientEmail: toEmail,
          triggeredBy: req.cmsSession!.email,
          timestampIso: new Date().toISOString()
        }),
        category: 'admin_test',
        onLog: deps.recordEmailDispatchLog
      });
      return res.json({ success: dispatchResult.dispatched, ...dispatchResult });
    }
  );

  router.get(
    '/system/backup',
    requireCmsSession,
    requireCmsRole('owner'),
    requireFreshAuth(300),
    (req: CmsRequest, res: Response) => {
      const db = deps.getDb();
      const snapshot = {
        exportedAt: new Date().toISOString(),
        exportedBy: req.cmsSession!.email,
        hospitals: db.hospitals || [],
        doctors: deps.getAllDoctorsMerged().map(deps.sanitizePublicDoctor),
        cmsContent: deps.getEffectiveCmsContent(),
        sitemapConfig: db.sitemapConfig,
        cmsDrafts: db.cmsDrafts || []
      };
      appendCmsAudit(deps, {
        actorId: req.cmsSession!.staffId,
        actorEmail: req.cmsSession!.email,
        actorRole: req.cmsSession!.role,
        action: 'SYSTEM_BACKUP_DOWNLOADED',
        target: 'redacted_cms_snapshot',
        summary: 'Downloaded redacted operational CMS & directory snapshot (credentials and PHI excluded).',
        severity: 'warning',
        ip: getClientIp(req),
        withReceipt: true
      });
      return res.json({ success: true, snapshot });
    }
  );

  // Dynamic Admin URL Inspection & Rotation (Owner + Step-Up Only)
  router.get(
    '/system/admin-route',
    requireCmsSession,
    requireCmsRole('owner'),
    requireFreshAuth(300),
    (_req: CmsRequest, res: Response) => {
      const db = deps.getDb();
      const adminRoute = resolveAdminRoutePath(db, {
        ensureForExistingOwner: true,
        saveDb: deps.saveDb
      });
      return res.json({
        success: true,
        adminRoute,
        envLocked: Boolean(normalizeAdminPathCandidate((process.env.CMS_ADMIN_PATH || '').trim()))
      });
    }
  );

  router.post(
    '/system/admin-route',
    requireCmsSession,
    requireCmsRole('owner'),
    requireFreshAuth(300),
    (req: CmsRequest, res: Response) => {
      if (normalizeAdminPathCandidate((process.env.CMS_ADMIN_PATH || '').trim())) {
        return res.status(409).json({
          success: false,
          error: 'Dynamic path is currently locked by the CMS_ADMIN_PATH environment secret.'
        });
      }

      const mode = req.body?.mode === 'custom' ? 'custom' : 'rotate';
      let nextPath: string | null = null;
      if (mode === 'custom') {
        nextPath = normalizeAdminPathCandidate(String(req.body?.customSlug || ''));
        if (!nextPath) {
          return res.status(400).json({
            success: false,
            error: 'Secret path must be 6–64 characters (letters, numbers, -, _) and cannot use reserved public paths.'
          });
        }
      } else {
        nextPath = generateDynamicAdminPath();
      }

      const db = deps.getDb();
      db.cmsAdminRoute = nextPath;
      deps.saveDb(db);
      mintAdminGateCookie(req, res);

      const entry = appendCmsAudit(deps, {
        actorId: req.cmsSession!.staffId,
        actorEmail: req.cmsSession!.email,
        actorRole: req.cmsSession!.role,
        action: 'CMS_ADMIN_ROUTE_ROTATED',
        target: 'admin_console_route',
        summary: 'Rotated private dynamic administrator URL.',
        severity: 'warning',
        ip: getClientIp(req),
        withReceipt: true
      });

      return res.json({
        success: true,
        adminRoute: nextPath,
        receiptId: entry.receiptId
      });
    }
  );

  return router;
}
