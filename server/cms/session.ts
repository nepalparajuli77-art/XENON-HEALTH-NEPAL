import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import type { CmsRole, CmsSession, CmsStaffMember } from './types';
import { getRuntimeSecret } from '../runtimeSecrets';

const IDLE_TIMEOUT_MS = 15 * 60 * 1000; // 15 minutes
const ABSOLUTE_TIMEOUT_MS = 8 * 60 * 60 * 1000; // 8 hours
const GATE_TTL_MS = 30 * 60 * 1000; // 30 minutes

export const CMS_COOKIE_PROD = '__Host-xh_admin';
export const CMS_COOKIE_DEV = 'xh_admin';
export const CMS_GATE_COOKIE_PROD = '__Host-xh_admin_gate';
export const CMS_GATE_COOKIE_DEV = 'xh_admin_gate';

const DYNAMIC_ROUTE_REGEX = /^\/[a-z0-9][a-z0-9_-]{5,63}$/i;
const RESERVED_SLUGS = new Set([
  'api',
  'cms',
  'cms/admin',
  'admin',
  'wp-admin',
  'developer',
  'login',
  'dashboard',
  'records',
  'book',
  'doctors',
  'hospitals',
  'lab',
  'xenon',
  'emergency',
  'nmc',
  'nmc-verification',
  'altitude',
  'offline-guide',
  'location-medevac',
  'map',
  'assets',
  'robots.txt',
  'sitemap.xml'
]);

const COOKIE_SIGNING_KEY = getRuntimeSecret('SESSION_SECRET');

export interface CmsRequest extends Request {
  cmsSession?: CmsSession;
}

const cmsSessions = new Map<string, CmsSession>();

setInterval(() => {
  const now = Date.now();
  for (const [sid, s] of cmsSessions.entries()) {
    if (now > s.exp || now - s.lastActivityAt > IDLE_TIMEOUT_MS) {
      cmsSessions.delete(sid);
    }
  }
}, 60 * 1000).unref();

export function getClientIp(req: Request): string {
  const ip = req.ip || req.socket?.remoteAddress || '127.0.0.1';
  return String(ip).replace(/^::ffff:/, '').trim() || '127.0.0.1';
}

export function hashValue(val: string): string {
  return crypto.createHash('sha256').update(val).digest('hex');
}

function isHttpsRequest(req: Request): boolean {
  if (process.env.NODE_ENV === 'production') return true;
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https';
}

function getActiveCookieName(req: Request): string {
  return isHttpsRequest(req) ? CMS_COOKIE_PROD : CMS_COOKIE_DEV;
}

function getGateCookieName(req: Request): string {
  return isHttpsRequest(req) ? CMS_GATE_COOKIE_PROD : CMS_GATE_COOKIE_DEV;
}

export function normalizeAdminPathCandidate(raw: string): string | null {
  const trimmed = String(raw || '').trim().replace(/^\/+|\/+$/g, '');
  if (!trimmed) return null;
  if (RESERVED_SLUGS.has(trimmed.toLowerCase())) return null;
  const withSlash = `/${trimmed}`;
  if (!DYNAMIC_ROUTE_REGEX.test(withSlash)) return null;
  return withSlash;
}

export function generateDynamicAdminPath(): string {
  return `/gate-${crypto.randomBytes(8).toString('hex')}`;
}

export function resolveAdminRoutePath(
  db: any,
  opts?: { ensureForExistingOwner?: boolean; saveDb?: (nextDb: any) => void }
): string {
  const envRaw = (process.env.CMS_ADMIN_PATH || '').trim();
  if (envRaw) {
    const normalized = normalizeAdminPathCandidate(envRaw);
    if (normalized) return normalized;
  }

  if (typeof db?.cmsAdminRoute === 'string') {
    const validExisting = normalizeAdminPathCandidate(db.cmsAdminRoute);
    if (validExisting) return validExisting;
  }

  const hasOwner =
    Array.isArray(db?.cmsStaff) &&
    db.cmsStaff.some((s: any) => s.role === 'owner' && s.status === 'active');

  if (opts?.ensureForExistingOwner || hasOwner) {
    const generated = generateDynamicAdminPath();
    if (db && typeof db === 'object') {
      db.cmsAdminRoute = generated;
      if (opts?.saveDb) {
        opts.saveDb(db);
      }
    }
    return generated;
  }

  return '/cms/admin';
}

function signCookieValue(val: string): string {
  const sig = crypto.createHmac('sha256', COOKIE_SIGNING_KEY).update(val).digest('base64url');
  return `${val}.${sig}`;
}

function verifySignedCookieValue(signedVal: string | undefined): string | null {
  if (!signedVal || typeof signedVal !== 'string') return null;
  const idx = signedVal.lastIndexOf('.');
  if (idx <= 0) return null;
  const raw = signedVal.slice(0, idx);
  const sig = signedVal.slice(idx + 1);
  const expected = crypto.createHmac('sha256', COOKIE_SIGNING_KEY).update(raw).digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return null;
  try {
    return crypto.timingSafeEqual(a, b) ? raw : null;
  } catch {
    return null;
  }
}

export function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  const out: Record<string, string> = {};
  if (!header || typeof header !== 'string') return out;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const val = decodeURIComponent(part.slice(eq + 1).trim());
    out[key] = val;
  }
  return out;
}

function setCmsCookie(res: Response, name: string, value: string, https: boolean, maxAgeSec: number) {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${maxAgeSec}`
  ];
  if (https) {
    parts.push('Secure');
  }
  res.append('Set-Cookie', parts.join('; '));
}

function clearCmsCookie(res: Response, name: string, https: boolean) {
  const parts = [
    `${name}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    'Max-Age=0'
  ];
  if (https) {
    parts.push('Secure');
  }
  res.append('Set-Cookie', parts.join('; '));
}

export function mintAdminGateCookie(req: Request, res: Response): void {
  const now = Date.now();
  const payload = JSON.stringify({
    iat: now,
    exp: now + GATE_TTL_MS,
    iph: hashValue(getClientIp(req)),
    uah: hashValue(String(req.headers['user-agent'] || 'unknown')),
    nonce: crypto.randomBytes(8).toString('hex')
  });
  const encoded = Buffer.from(payload, 'utf8').toString('base64url');
  const https = isHttpsRequest(req);
  setCmsCookie(res, getGateCookieName(req), signCookieValue(encoded), https, Math.floor(GATE_TTL_MS / 1000));
}

export function hasValidAdminGateCookie(req: Request): boolean {
  const cookies = parseCookies(req);
  const signedVal = cookies[CMS_GATE_COOKIE_PROD] || cookies[CMS_GATE_COOKIE_DEV];
  const encoded = verifySignedCookieValue(signedVal);
  if (!encoded) return false;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!parsed || typeof parsed.exp !== 'number' || Date.now() > parsed.exp) {
      return false;
    }
    const reqIpHash = hashValue(getClientIp(req));
    const reqUaHash = hashValue(String(req.headers['user-agent'] || 'unknown'));
    return parsed.iph === reqIpHash && parsed.uah === reqUaHash;
  } catch {
    return false;
  }
}

export function createCmsSession(req: Request, res: Response, staff: CmsStaffMember, existingSid?: string): CmsSession {
  if (existingSid) {
    cmsSessions.delete(existingSid);
  }
  const now = Date.now();
  const sid = crypto.randomBytes(32).toString('hex');
  const csrfToken = crypto.randomBytes(24).toString('hex');
  const session: CmsSession = {
    sid,
    staffId: staff.id,
    email: staff.email,
    fullName: staff.fullName,
    role: staff.role,
    csrfToken,
    ipHash: hashValue(getClientIp(req)),
    uaHash: hashValue(String(req.headers['user-agent'] || 'unknown')),
    ipDisplay: getClientIp(req),
    createdAt: now,
    lastActivityAt: now,
    authAt: now,
    exp: now + ABSOLUTE_TIMEOUT_MS
  };
  cmsSessions.set(sid, session);
  const https = isHttpsRequest(req);
  const cookieName = getActiveCookieName(req);
  setCmsCookie(res, cookieName, signCookieValue(sid), https, Math.floor(ABSOLUTE_TIMEOUT_MS / 1000));
  return session;
}

export function rotateCmsSession(req: Request, res: Response, current: CmsSession, updatedStaff?: Partial<CmsStaffMember>, refreshAuth = false): CmsSession {
  cmsSessions.delete(current.sid);
  const now = Date.now();
  const nextSid = crypto.randomBytes(32).toString('hex');
  const nextCsrf = crypto.randomBytes(24).toString('hex');
  const nextSession: CmsSession = {
    ...current,
    sid: nextSid,
    csrfToken: nextCsrf,
    role: updatedStaff?.role ?? current.role,
    fullName: updatedStaff?.fullName ?? current.fullName,
    email: updatedStaff?.email ?? current.email,
    lastActivityAt: now,
    authAt: refreshAuth ? now : current.authAt
  };
  cmsSessions.set(nextSid, nextSession);
  setCmsCookie(res, getActiveCookieName(req), signCookieValue(nextSid), isHttpsRequest(req), Math.max(60, Math.floor((nextSession.exp - now) / 1000)));
  return nextSession;
}

export function readCmsSessionFromRequest(req: Request): CmsSession | null {
  const cookies = parseCookies(req);
  const signedVal = cookies[CMS_COOKIE_PROD] || cookies[CMS_COOKIE_DEV];
  const sid = verifySignedCookieValue(signedVal);
  if (!sid) return null;
  const session = cmsSessions.get(sid);
  if (!session) return null;
  const now = Date.now();
  if (now > session.exp || now - session.lastActivityAt > IDLE_TIMEOUT_MS) {
    cmsSessions.delete(sid);
    return null;
  }
  const reqIpHash = hashValue(getClientIp(req));
  const reqUaHash = hashValue(String(req.headers['user-agent'] || 'unknown'));
  if (session.ipHash !== reqIpHash || session.uaHash !== reqUaHash) {
    return null;
  }
  return session;
}

export function destroyCmsSession(req: Request, res: Response) {
  const cookies = parseCookies(req);
  const signedVal = cookies[CMS_COOKIE_PROD] || cookies[CMS_COOKIE_DEV];
  const sid = verifySignedCookieValue(signedVal);
  if (sid) {
    cmsSessions.delete(sid);
  }
  const https = isHttpsRequest(req);
  clearCmsCookie(res, CMS_COOKIE_PROD, https);
  clearCmsCookie(res, CMS_COOKIE_DEV, https);
}

export function listActiveCmsSessions(): CmsSession[] {
  const now = Date.now();
  const list: CmsSession[] = [];
  for (const [sid, s] of cmsSessions.entries()) {
    if (now > s.exp || now - s.lastActivityAt > IDLE_TIMEOUT_MS) {
      cmsSessions.delete(sid);
    } else {
      list.push(s);
    }
  }
  return list;
}

export function revokeSessionsForStaff(staffId: string, exceptSid?: string): number {
  let count = 0;
  for (const [sid, s] of cmsSessions.entries()) {
    if (s.staffId === staffId && sid !== exceptSid) {
      cmsSessions.delete(sid);
      count++;
    }
  }
  return count;
}

export function revokeAllCmsSessions(exceptSid?: string): number {
  let count = 0;
  for (const [sid] of cmsSessions.entries()) {
    if (sid !== exceptSid) {
      cmsSessions.delete(sid);
      count++;
    }
  }
  return count;
}

export function requireCmsSession(req: CmsRequest, res: Response, next: NextFunction) {
  const session = readCmsSessionFromRequest(req);
  if (!session) {
    return res.status(401).json({
      success: false,
      code: 'CMS_AUTH_REQUIRED',
      error: 'Admin session expired or missing.'
    });
  }
  session.lastActivityAt = Date.now();
  req.cmsSession = session;
  return next();
}

export function requireCmsRole(...roles: CmsRole[]) {
  return (req: CmsRequest, res: Response, next: NextFunction) => {
    if (!req.cmsSession) {
      return res.status(401).json({ success: false, code: 'CMS_AUTH_REQUIRED', error: 'Admin session required.' });
    }
    if (!roles.includes(req.cmsSession.role)) {
      return res.status(403).json({
        success: false,
        code: 'CMS_FORBIDDEN',
        error: `Forbidden: requires role ${roles.join(' or ')}.`
      });
    }
    return next();
  };
}

export function requireFreshAuth(maxAgeSec = 300) {
  return (req: CmsRequest, res: Response, next: NextFunction) => {
    if (!req.cmsSession) {
      return res.status(401).json({ success: false, code: 'CMS_AUTH_REQUIRED', error: 'Admin session required.' });
    }
    if (Date.now() - req.cmsSession.authAt > maxAgeSec * 1000) {
      return res.status(403).json({
        success: false,
        code: 'STEP_UP',
        error: 'Recent password verification required for this sensitive action.'
      });
    }
    return next();
  };
}

export function isTrustedCmsOrigin(req: Request): boolean {
  const originHeader = req.headers.origin;
  if (!originHeader || typeof originHeader !== 'string') {
    return false;
  }
  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(originHeader);
  } catch {
    return false;
  }

  const allowedList = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (allowedList.includes(parsedOrigin.origin)) {
    return true;
  }

  const appUrl = (process.env.APP_URL || process.env.SHARED_APP_URL || '').trim();
  if (appUrl) {
    try {
      if (new URL(appUrl).origin === parsedOrigin.origin) {
        return true;
      }
    } catch {}
  }

  const hostHeader = String(req.headers['x-forwarded-host'] || req.headers.host || '')
    .split(',')[0]
    .trim();
  if (hostHeader && parsedOrigin.host === hostHeader) {
    return true;
  }
  return false;
}

export function requireCmsCsrfAndOrigin(req: CmsRequest, res: Response, next: NextFunction) {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return next();
  }

  if (!isTrustedCmsOrigin(req)) {
    return res.status(403).json({
      success: false,
      code: 'INVALID_ORIGIN',
      error: 'Blocked cross-origin admin mutation request.'
    });
  }

  // Login and bootstrap happen before a CmsSession exists
  const csrfExemptAuthPaths = new Set([
    '/auth/bootstrap',
    '/auth/login'
  ]);
  if (csrfExemptAuthPaths.has(req.path)) {
    return next();
  }

  const session = req.cmsSession;
  if (!session) {
    return res.status(401).json({ success: false, code: 'CMS_AUTH_REQUIRED', error: 'Admin session required.' });
  }

  const provided = String(req.headers['x-xh-csrf'] || '').trim();
  if (!provided || provided.length !== session.csrfToken.length) {
    return res.status(403).json({
      success: false,
      code: 'CSRF_INVALID',
      error: 'Missing or invalid X-XH-CSRF token.'
    });
  }

  try {
    if (!crypto.timingSafeEqual(Buffer.from(provided, 'utf8'), Buffer.from(session.csrfToken, 'utf8'))) {
      return res.status(403).json({
        success: false,
        code: 'CSRF_INVALID',
        error: 'Invalid X-XH-CSRF token.'
      });
    }
  } catch {
    return res.status(403).json({ success: false, code: 'CSRF_INVALID', error: 'Invalid X-XH-CSRF token.' });
  }

  return next();
}

export const CMS_IDLE_TIMEOUT_MS = IDLE_TIMEOUT_MS;
