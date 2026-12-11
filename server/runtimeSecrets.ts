import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export type RuntimeSecretName = 'SESSION_SECRET' | 'HMAC_SECRET' | 'TOTP_ENCRYPTION_KEY';

const SECRET_FILE_PATH = path.join(process.cwd(), 'data', '.runtime-secrets.json');
const memoryCache = new Map<string, string>();
let warnedMissing = false;

function readPersistedSecrets(): Record<string, string> {
  try {
    if (fs.existsSync(SECRET_FILE_PATH)) {
      const raw = fs.readFileSync(SECRET_FILE_PATH, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        return parsed as Record<string, string>;
      }
    }
  } catch {}
  return {};
}

function writePersistedSecrets(next: Record<string, string>): void {
  try {
    const dir = path.dirname(SECRET_FILE_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmp = `${SECRET_FILE_PATH}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, SECRET_FILE_PATH);
  } catch {
    // Non-fatal on read-only container filesystems; process memory cache remains active
  }
}

/**
 * Resolves a cryptographic runtime secret (>= 32 chars).
 * Priority: process.env[name] -> persisted CSPRNG key in data/.runtime-secrets.json -> process-scoped CSPRNG key.
 */
export function getRuntimeSecret(name: RuntimeSecretName): string {
  const envVal = (process.env[name] || '').trim();
  if (envVal.length >= 32) {
    return envVal;
  }

  const cached = memoryCache.get(name);
  if (cached && cached.length >= 32) {
    return cached;
  }

  const persisted = readPersistedSecrets();
  const stored = typeof persisted[name] === 'string' ? persisted[name].trim() : '';
  if (stored.length >= 32) {
    memoryCache.set(name, stored);
    return stored;
  }

  const generated = crypto.randomBytes(32).toString('hex');
  memoryCache.set(name, generated);
  persisted[name] = generated;
  writePersistedSecrets(persisted);

  if (process.env.NODE_ENV === 'production' && !warnedMissing) {
    warnedMissing = true;
    console.warn(
      '[security] Optional production secret env vars (SESSION_SECRET/HMAC_SECRET/TOTP_ENCRYPTION_KEY) were not provided; initialized persistent CSPRNG runtime keys.'
    );
  }

  return generated;
}
