import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { getRuntimeSecret } from '../../server/runtimeSecrets';

export type AuthRole = 'patient' | 'doctor';

export interface SessionPayload {
  sub: string;
  username: string;
  role: AuthRole;
  doctorId?: string;
  iat: number;
  exp: number;
  jti: string;
}

export interface AuthenticatedRequest extends Request {
  session?: SessionPayload;
}

const SESSION_SECRET = getRuntimeSecret('SESSION_SECRET');
const SESSION_TTL_SECONDS = 8 * 60 * 60; // 8 hours absolute lifetime
const PATIENT_IDLE_MS = 30 * 60 * 1000; // 30 minutes
const DOCTOR_IDLE_MS = 15 * 60 * 1000; // 15 minutes

const revokedTokens = new Map<string, number>();
const lastActiveByJti = new Map<string, number>();

setInterval(() => {
  const now = Date.now();
  const nowSec = Math.floor(now / 1000);
  for (const [jti, exp] of revokedTokens.entries()) {
    if (nowSec > exp) {
      revokedTokens.delete(jti);
    }
  }
  for (const [jti, lastActive] of lastActiveByJti.entries()) {
    if (now - lastActive > SESSION_TTL_SECONDS * 1000) {
      lastActiveByJti.delete(jti);
    }
  }
}, 5 * 60 * 1000).unref();

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === 'string' ? Buffer.from(input, 'utf8') : input;
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlDecode(input: string): string {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  return Buffer.from(normalized + '='.repeat(padLen), 'base64').toString('utf8');
}

function signSegment(encodedPayload: string): string {
  const mac = crypto.createHmac('sha256', SESSION_SECRET).update(encodedPayload).digest();
  return base64UrlEncode(mac);
}

export function issueSessionToken(params: {
  userId: string;
  username: string;
  role: AuthRole;
  doctorId?: string;
}): { token: string; expiresAt: number } {
  const nowSec = Math.floor(Date.now() / 1000);
  const jti = crypto.randomBytes(16).toString('hex');
  const payload: SessionPayload = {
    sub: params.userId,
    username: params.username,
    role: params.role,
    ...(params.doctorId ? { doctorId: params.doctorId } : {}),
    iat: nowSec,
    exp: nowSec + SESSION_TTL_SECONDS,
    jti
  };

  lastActiveByJti.set(jti, Date.now());
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signature = signSegment(encodedPayload);
  return {
    token: `${encodedPayload}.${signature}`,
    expiresAt: payload.exp * 1000
  };
}

export function verifySessionToken(token: string | null | undefined): SessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 2) return null;

  const [encodedPayload, providedSig] = parts;
  if (!encodedPayload || !providedSig) return null;

  const expectedSig = signSegment(encodedPayload);
  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (providedBuf.length !== expectedBuf.length) return null;

  try {
    if (!crypto.timingSafeEqual(providedBuf, expectedBuf)) {
      return null;
    }
    const decoded = JSON.parse(base64UrlDecode(encodedPayload)) as SessionPayload;
    if (!decoded || typeof decoded.sub !== 'string' || typeof decoded.role !== 'string' || typeof decoded.exp !== 'number') {
      return null;
    }
    const nowMs = Date.now();
    const nowSec = Math.floor(nowMs / 1000);
    if (decoded.exp <= nowSec) {
      return null;
    }
    if (decoded.jti && revokedTokens.has(decoded.jti)) {
      return null;
    }
    if (decoded.jti) {
      const idleLimit = decoded.role === 'doctor' ? DOCTOR_IDLE_MS : PATIENT_IDLE_MS;
      const lastActive = lastActiveByJti.get(decoded.jti);
      if (lastActive && nowMs - lastActive > idleLimit) {
        revokedTokens.set(decoded.jti, decoded.exp);
        lastActiveByJti.delete(decoded.jti);
        return null;
      }
      lastActiveByJti.set(decoded.jti, nowMs);
    }
    return decoded;
  } catch {
    return null;
  }
}

export function revokeSessionToken(token: string | null | undefined): boolean {
  const verified = verifySessionToken(token);
  if (!verified || !verified.jti) return false;
  revokedTokens.set(verified.jti, verified.exp);
  lastActiveByJti.delete(verified.jti);
  return true;
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || typeof authHeader !== 'string') return null;
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const token = extractBearerToken(req);
  const session = verifySessionToken(token);
  if (!session) {
    return res.status(401).json({
      success: false,
      error: 'Authentication required. Please sign in to continue.'
    });
  }
  req.session = session;
  return next();
}

export function requireRoles(allowedRoles: AuthRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.session) {
      return res.status(401).json({
        success: false,
        error: 'Authentication required.'
      });
    }
    if (!allowedRoles.includes(req.session.role)) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: insufficient privileges for this operation.'
      });
    }
    return next();
  };
}
