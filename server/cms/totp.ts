import crypto from 'crypto';
import { generateSecret as otplibGenerateSecret, generateURI, verifySync } from 'otplib';
import { hashPasswordScrypt, verifyStoredPassword } from './password';
import { getRuntimeSecret } from '../runtimeSecrets';

function getEncryptionKey(): Buffer {
  const seed = getRuntimeSecret('TOTP_ENCRYPTION_KEY');
  return crypto.createHash('sha256').update(seed).digest();
}

export function generateTotpSetup(email: string): {
  secret: string;
  encryptedSecret: string;
  otpauthUrl: string;
} {
  const secret = otplibGenerateSecret();
  const otpauthUrl = generateURI({
    issuer: 'Xenon Health Admin',
    label: email,
    secret
  });
  const encryptedSecret = encryptTotpSecret(secret);
  return { secret, encryptedSecret, otpauthUrl };
}

export function encryptTotpSecret(secret: string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `aes256gcm$${iv.toString('base64')}$${tag.toString('base64')}$${enc.toString('base64')}`;
}

export function decryptTotpSecret(encrypted: string): string | null {
  if (!encrypted || !encrypted.startsWith('aes256gcm$')) return null;
  const parts = encrypted.split('$');
  if (parts.length !== 4) return null;
  try {
    const key = getEncryptionKey();
    const iv = Buffer.from(parts[1], 'base64');
    const tag = Buffer.from(parts[2], 'base64');
    const data = Buffer.from(parts[3], 'base64');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const plain = Buffer.concat([decipher.update(data), decipher.final()]);
    return plain.toString('utf8');
  } catch {
    return null;
  }
}

export function verifyTotpCode(code: string, encryptedSecret?: string): boolean {
  if (!encryptedSecret) return false;
  const clean = String(code || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(clean)) return false;
  const secret = decryptTotpSecret(encryptedSecret);
  if (!secret) return false;
  try {
    const res = verifySync({ token: clean, secret, epochTolerance: 30 });
    return Boolean(res && res.valid);
  } catch {
    return false;
  }
}

export async function generateRecoveryCodes(count = 8): Promise<{
  plainCodes: string[];
  hashedCodes: string[];
}> {
  const plainCodes: string[] = [];
  const hashedCodes: string[] = [];
  for (let i = 0; i < count; i++) {
    const partA = crypto.randomBytes(2).toString('hex').toUpperCase();
    const partB = crypto.randomBytes(2).toString('hex').toUpperCase();
    const code = `${partA}-${partB}`;
    plainCodes.push(code);
    hashedCodes.push(await hashPasswordScrypt(code));
  }
  return { plainCodes, hashedCodes };
}

export async function consumeRecoveryCode(
  candidate: string,
  hashes?: string[]
): Promise<{ matched: boolean; remainingHashes: string[] }> {
  if (!Array.isArray(hashes) || hashes.length === 0) {
    return { matched: false, remainingHashes: [] };
  }
  const normalized = String(candidate || '').trim().toUpperCase();
  if (!normalized) {
    return { matched: false, remainingHashes: hashes };
  }
  for (let i = 0; i < hashes.length; i++) {
    const res = await verifyStoredPassword(normalized, hashes[i]);
    if (res.valid) {
      const remaining = [...hashes.slice(0, i), ...hashes.slice(i + 1)];
      return { matched: true, remainingHashes: remaining };
    }
  }
  return { matched: false, remainingHashes: hashes };
}
