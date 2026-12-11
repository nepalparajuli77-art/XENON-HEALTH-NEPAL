import crypto from 'crypto';

const SCRYPT_N = 32768; // 2^15
const SCRYPT_R = 8;
const SCRYPT_P = 3;
const SCRYPT_KEYLEN = 64;
const SCRYPT_MAXMEM = 128 * 1024 * 1024;

export async function hashPasswordScrypt(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      SCRYPT_KEYLEN,
      { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: SCRYPT_MAXMEM },
      (err, buf) => {
        if (err) reject(err);
        else resolve(buf);
      }
    );
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('base64')}$${derived.toString('base64')}`;
}

export function isScryptHash(stored?: string): boolean {
  return typeof stored === 'string' && stored.startsWith('scrypt$');
}

export async function verifyStoredPassword(
  password: string,
  storedHash?: string,
  legacySalt?: string
): Promise<{ valid: boolean; needsRehash: boolean }> {
  if (!password || !storedHash) {
    return { valid: false, needsRehash: false };
  }

  if (storedHash.startsWith('scrypt$')) {
    const parts = storedHash.split('$');
    if (parts.length !== 6) {
      return { valid: false, needsRehash: false };
    }
    const n = Number(parts[1]);
    const r = Number(parts[2]);
    const p = Number(parts[3]);
    const salt = Buffer.from(parts[4], 'base64');
    const expected = Buffer.from(parts[5], 'base64');
    if (!n || !r || !p || salt.length === 0 || expected.length === 0) {
      return { valid: false, needsRehash: false };
    }
    try {
      const derived = await new Promise<Buffer>((resolve, reject) => {
        crypto.scrypt(password, salt, expected.length, { N: n, r, p, maxmem: SCRYPT_MAXMEM }, (err, buf) => {
          if (err) reject(err);
          else resolve(buf);
        });
      });
      if (derived.length !== expected.length) {
        return { valid: false, needsRehash: false };
      }
      const valid = crypto.timingSafeEqual(derived, expected);
      return { valid, needsRehash: valid && n < SCRYPT_N };
    } catch {
      return { valid: false, needsRehash: false };
    }
  }

  if (legacySalt) {
    const legacyHash = crypto.pbkdf2Sync(password, legacySalt, 10000, 64, 'sha512').toString('hex');
    try {
      const valid = crypto.timingSafeEqual(Buffer.from(legacyHash, 'utf8'), Buffer.from(storedHash, 'utf8'));
      return { valid, needsRehash: valid };
    } catch {
      return { valid: false, needsRehash: false };
    }
  }

  return { valid: false, needsRehash: false };
}
