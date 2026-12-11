// Client-side PHI protection: WebCrypto PBKDF2 + AES-GCM encryption,
// shared-device offline opt-out, and sign-out / idle PHI wipe helpers.

const SHARED_DEVICE_KEY = 'xenon_shared_device';
const PRIVACY_PIN_HASH_KEY = 'telemed_privacy_pin_hash';
const LEGACY_PLAINTEXT_PIN_KEY = 'telemed_privacy_pin';

const PHI_EXACT_KEYS = [
  'telemed_current_user',
  'xenon_logged_doctor_id',
  'xenon_users',
  'telemed_users',
  'telemed_appointments',
  'telemed_prescriptions',
  'xenon_custom_lab_reports',
  'xenon_dynamic_activity_logs',
  'xenon_auto_backups_history',
  'telemed_privacy_pin',
  'telemed_privacy_pin_hash',
  'telemed_records_unlocked'
];

const PHI_PREFIXES = [
  'telemed_vitals_logs_',
  'telemed_vitals_checklist_',
  'xenon_health_vault_',
  'telemed_doses_',
  'telemed_sync_',
  'xenon_offline_queue_'
];

const PBKDF2_ITERATIONS = 210_000;
const ENCRYPTED_PREFIX = 'xh_enc_v1$';

// In-memory session passphrase for encrypting client-side vault items while unlocked
let memoryVaultPassphrase: string | null = null;

export function setMemoryVaultPassphrase(passphrase: string | null): void {
  memoryVaultPassphrase = passphrase && passphrase.length > 0 ? passphrase : null;
}

export function getMemoryVaultPassphrase(): string | null {
  return memoryVaultPassphrase;
}

export function isSharedDeviceMode(): boolean {
  try {
    return localStorage.getItem(SHARED_DEVICE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function canPersistClientPhi(): boolean {
  return !isSharedDeviceMode();
}

export function setSharedDeviceMode(enabled: boolean): void {
  try {
    localStorage.setItem(SHARED_DEVICE_KEY, String(enabled));
    if (enabled) {
      clearAllClientPhiStorage();
    }
    window.dispatchEvent(new CustomEvent('xenon-shared-device-changed', { detail: { enabled } }));
  } catch {}
}

export function clearAllClientPhiStorage(): void {
  memoryVaultPassphrase = null;
  try {
    for (const key of PHI_EXACT_KEYS) {
      localStorage.removeItem(key);
      sessionStorage.removeItem(key);
    }
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && PHI_PREFIXES.some((prefix) => k.startsWith(prefix))) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      localStorage.removeItem(k);
    }

    const sessionKeysToRemove: string[] = [];
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i);
      if (k && PHI_PREFIXES.some((prefix) => k.startsWith(prefix))) {
        sessionKeysToRemove.push(k);
      }
    }
    for (const k of sessionKeysToRemove) {
      sessionStorage.removeItem(k);
    }
  } catch {}

  // Clear offline IndexedDB vaults if any exist
  try {
    if (typeof indexedDB !== 'undefined') {
      indexedDB.deleteDatabase('xenon_offline_vault');
      indexedDB.deleteDatabase('telemed_offline_db');
    }
  } catch {}
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

async function derivePbkdf2Bits(secret: string, salt: Uint8Array, bits: number): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const baseKey = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'PBKDF2' },
    false,
    ['deriveBits']
  );
  const derived = await window.crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256'
    },
    baseKey,
    bits
  );
  return new Uint8Array(derived);
}

async function deriveAesKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await window.crypto.subtle.importKey(
    'raw',
    enc.encode(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveKey']
  );
  return window.crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: salt as unknown as BufferSource,
      iterations: PBKDF2_ITERATIONS,
      hash: 'SHA-256'
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function hashPrivacyPin(pin: string): Promise<string> {
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    const salt = window.crypto.getRandomValues(new Uint8Array(16));
    const derived = await derivePbkdf2Bits(pin, salt, 256);
    return `pbkdf2-sha256$${PBKDF2_ITERATIONS}$${bytesToBase64(salt)}$${bytesToBase64(derived)}`;
  }
  throw new Error('WebCrypto is required to hash privacy PIN.');
}

export async function verifyPrivacyPin(pin: string, storedHash: string): Promise<boolean> {
  try {
    if (!storedHash || !storedHash.startsWith('pbkdf2-sha256$')) {
      return false;
    }
    const parts = storedHash.split('$');
    if (parts.length !== 4) return false;
    const iterations = Number(parts[1]);
    const salt = base64ToBytes(parts[2]);
    const expected = base64ToBytes(parts[3]);
    const enc = new TextEncoder();
    const baseKey = await window.crypto.subtle.importKey(
      'raw',
      enc.encode(pin),
      { name: 'PBKDF2' },
      false,
      ['deriveBits']
    );
    const derivedBuf = await window.crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: salt as unknown as BufferSource,
        iterations,
        hash: 'SHA-256'
      },
      baseKey,
      expected.length * 8
    );
    const actual = new Uint8Array(derivedBuf);
    if (actual.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < actual.length; i++) {
      diff |= actual[i] ^ expected[i];
    }
    return diff === 0;
  } catch {
    return false;
  }
}

export function getStoredPrivacyPinHash(): string | null {
  try {
    // Always remove any legacy plaintext PIN if present
    localStorage.removeItem(LEGACY_PLAINTEXT_PIN_KEY);
    return localStorage.getItem(PRIVACY_PIN_HASH_KEY);
  } catch {
    return null;
  }
}

export function saveStoredPrivacyPinHash(hash: string): void {
  try {
    localStorage.removeItem(LEGACY_PLAINTEXT_PIN_KEY);
    localStorage.setItem(PRIVACY_PIN_HASH_KEY, hash);
  } catch {}
}

export async function encryptWithPassphrase(plaintext: string, passphrase: string): Promise<string> {
  const salt = window.crypto.getRandomValues(new Uint8Array(16));
  const iv = window.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt);
  const enc = new TextEncoder();
  const cipherBuf = await window.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv as unknown as BufferSource },
    key,
    enc.encode(plaintext)
  );
  return `${ENCRYPTED_PREFIX}${bytesToBase64(salt)}$${bytesToBase64(iv)}$${bytesToBase64(new Uint8Array(cipherBuf))}`;
}

export async function decryptWithPassphrase(payload: string, passphrase: string): Promise<string | null> {
  try {
    if (!payload.startsWith(ENCRYPTED_PREFIX)) {
      return null;
    }
    const rest = payload.slice(ENCRYPTED_PREFIX.length);
    const [saltB64, ivB64, cipherB64] = rest.split('$');
    if (!saltB64 || !ivB64 || !cipherB64) return null;
    const salt = base64ToBytes(saltB64);
    const iv = base64ToBytes(ivB64);
    const cipher = base64ToBytes(cipherB64);
    const key = await deriveAesKey(passphrase, salt);
    const plainBuf = await window.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as unknown as BufferSource },
      key,
      cipher as unknown as BufferSource
    );
    return new TextDecoder().decode(plainBuf);
  } catch {
    return null;
  }
}

export function isEncryptedVaultPayload(value: string | null): boolean {
  return Boolean(value && value.startsWith(ENCRYPTED_PREFIX));
}

export function persistClientPhiItem(key: string, jsonValue: unknown): void {
  if (!canPersistClientPhi()) {
    try {
      localStorage.removeItem(key);
    } catch {}
    return;
  }
  const serialized = JSON.stringify(jsonValue);
  if (memoryVaultPassphrase && typeof window !== 'undefined' && window.crypto?.subtle) {
    encryptWithPassphrase(serialized, memoryVaultPassphrase)
      .then((encrypted) => {
        try {
          if (canPersistClientPhi()) {
            localStorage.setItem(key, encrypted);
          }
        } catch {}
      })
      .catch(() => {});
    return;
  }
  try {
    localStorage.setItem(key, serialized);
  } catch {}
}
