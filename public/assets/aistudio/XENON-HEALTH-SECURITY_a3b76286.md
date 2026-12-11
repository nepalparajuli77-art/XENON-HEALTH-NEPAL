# XENON HEALTH Nepal: security plan and /cms/admin console

Version 1.0, 11 December 2026

One reference for securing the platform (web app, API, patient data, AI triage), the new `/cms/admin` console (security rules and visual design), and how code is pushed to GitHub.

**Priorities:** P0 = today, P1 = this week, P2 = this month. Each fix says how to tell it is done. This file holds no secret values. Keep it that way.

> **Real patient data:** until the P0 and P1 items are done and you have checked Nepal’s privacy rules for your use (the Privacy Act, 2075 (2018) and the Electronic Transactions Act, 2063 are the starting points), run the platform with fake data only. This is general guidance, not legal advice.

## Contents

1. System snapshot and threat model
2. Priority fix list
3. Secrets and configuration
4. Authentication and sessions
5. Authorization
6. API, browser and input security
7. Patient data protection
8. AI triage (Gemini) security
9. /cms/admin: security requirements
10. /cms/admin: design
11. GitHub repo and push security
12. Logging, monitoring and incident response
13. Verification tests
- Appendix A. Endpoint inventory

---

## 1. System snapshot and threat model

### 1.1 What exists today

| Layer | What it is | Where |
|---|---|---|
| Web app | React 19, Vite, Tailwind, offline service worker | `src/`, `public/sw.js` |
| API | One Express server: auth, vitals, appointments, hospitals, doctors, sitemap, email, AI triage | `server.ts`, `server/`, `src/middleware/auth.ts` |
| Sessions | Custom HMAC-signed bearer tokens (roles: patient, doctor, developer) plus Firebase Auth for Google sign-in | `src/middleware/auth.ts`, `src/lib/firebase.ts` |
| Data | Firestore (rules in `firestore.rules`), Postgres through Drizzle, and a JSON file store under `data/` | `src/db/`, `data/` |
| AI | Gemini through `@google/genai`, called from the server only | `/api/xenon` in `server.ts` |
| Email | Nodemailer (SMTP) and Gmail API | `server/emailService.ts` |
| Mobile | Android app (Kotlin, Room) | `app/` |
| Admin | Password-gated console at `/developer` | `AdminPasswordGate.tsx`, `DeveloperConsoleView.tsx` |

### 1.2 What is already good (keep it)

- Firestore rules: default deny, field validation with `hasOnly`, self-signup limited to role `patient`, users can’t change their own role, no deletes, `email_verified` required.
- The Gemini key stays on the server. Nothing in `vite.config.ts` copies it into the browser bundle.
- Timing-safe comparisons, per-endpoint rate limits, a 512 KB body limit, HSTS, `nosniff`, and no `dangerouslySetInnerHTML` anywhere in `src/`.
- Role checks (`requireRoles`) and owner checks on most patient-data routes.
- The admin password is required on every entry, and the public “claim admin” and “reset admin” routes are blocked and logged.
- `.env*`, key files and `data/server-db.json` are ignored by Git.

### 1.3 The one rule that matters most

The browser is untrusted. Anyone can edit the React code in DevTools, so a hidden route, a disabled button or a client-side check is not security. Every permission must be enforced in `server.ts` or in `firestore.rules`.

### 1.4 Main threats

| Threat | Example | Covered in |
|---|---|---|
| Admin takeover | guessed or cracked admin password, no second factor | §4, §9 |
| Reading someone else’s health data | a doctor or patient changes an ID in a request | §5 |
| Secrets in Git | a key, hash or token pushed to a public repo | §3, §11 |
| Platform abused | AI endpoint drained, email endpoint used for spam or phishing | §6, §8 |
| Script injection (XSS) | stolen session or data because of a weak CSP | §6 |
| Data loss or leak at rest | everything in one JSON file on a short-lived server disk | §7 |
| Wrong emergency information | an edited hotline number or guide goes live unreviewed | §9 |
| Insider mistakes | one shared admin login, no record of who changed what | §9, §12 |

---

## 2. Priority fix list

### P0: today, about one hour, in this order

- [ ] **Stop tracking runtime data.** `git rm --cached data/admin-auth.json`, add `data/*` and `!data/hospitals-seed.json` to `.gitignore`, commit. Done when `git ls-files data/` lists only the seed file.
- [ ] **Rotate the admin password** (new random passphrase, 16+ characters). The admin username, salt and password hash are already public in Git history, so treat the old password as known. Do this after the step above, or the new hash gets committed too. Also change `DEVELOPER_PASSCODE` if it is set. Done when the old password is rejected.
- [ ] **Purge the file from Git history** (§11.6) and force-push once. Done when a fresh clone prints nothing for `git log --all -- data/admin-auth.json`.
- [ ] **Turn on GitHub protections** (§11.1 to 11.3): passkey or 2FA, secret scanning with push protection, branch protection on `main`.
- [ ] **Check production is not running the Vite dev server** (§13, test 1). `server.ts` starts it unless `NODE_ENV=production`, and the `start` script doesn’t set that.

### P1: this week

- [ ] **Fix client-IP detection and lockout** (§4.4). Rate limits and lockouts key on the first `X-Forwarded-For` value, which a caller can set to anything, so guesses can be spread across fake IPs. Done when test 2 returns 429 after five bad attempts on one account.
- [ ] **Stronger hashing** for the admin password and doctor PINs (§4.3). PBKDF2 at 10,000 iterations is far below current guidance (210,000 for SHA-512, or use scrypt). Rehash on next login. Doctor PINs of 4 characters should go.
- [ ] **Doctor access to vitals needs a care relationship** (§5.3). `GET /api/vitals/:userId` currently lets any doctor read any patient.
- [ ] **Email endpoint:** `POST /api/auth/send-security-email` as written takes any recipient from any signed-in user. Restrict it to the user’s own verified address, 3 per hour.
- [ ] **Audit endpoint:** `POST /api/security/audit-event` lets any signed-in user write any event name and severity. Allowlist event names and set severity on the server.
- [ ] **CSP:** drop `'unsafe-inline'` and `'unsafe-eval'` from `script-src` and narrow `frame-ancestors` (§6.2). Trial in Report-Only first.
- [ ] **Required secrets:** add `SESSION_SECRET`, `HMAC_SECRET` and `GEMINI_API_KEY` to `.env.example` and stop the server at startup in production if the first two are missing (§3). Without them a random key is made on every boot, so sessions die on restart and break across instances.
- [ ] **Firestore rules:** remove the hard-coded email from `isAdmin()` and use the `admins/{uid}` document only (§5.4). Create `admins/<your-uid>` before deploying the rules or you lock yourself out.
- [ ] **`.env.example`:** make sure `SMTP_USER` is a placeholder, not a real address.
- [ ] **Public AI endpoint:** `/api/xenon` needs a sign-in or a strict anonymous quota plus a daily cap (§8).
- [ ] **Delete dead routes:** `claim-admin`, `admin-request-reset` and `admin-reset-password` already return 403. Remove them and trim `admin-status`.
- [ ] **Add repo files:** CI workflow, Dependabot, CODEOWNERS, SECURITY.md, pre-commit hook (§11.4).
- [ ] **Commit identity:** switch to your GitHub `noreply` address (§11.1). A personal address is in the commit history today.

### P2: this month

- [ ] Build `/cms/admin` (§9, §10) and retire `/developer`.
- [ ] Move health data out of `data/server-db.json` into one managed database (§7.2).
- [ ] Encrypt, or stop storing, health data in the browser (§7.4).
- [ ] Android hardening (§7.6).
- [ ] Move rate-limit and session-revocation state out of memory (database or Redis).
- [ ] Add Firestore rules tests and API authorization tests (§13).

---

## 3. Secrets and configuration

**Rules**

1. Secrets live only in environment variables or the hosting platform’s secret store. Never in code, in JSON files inside the repo, in the README, in screenshots, or pasted into chat tools.
2. Anything starting with `VITE_` is copied into the browser bundle, so it is public. Put only identifiers there (Firebase web config, the Maps browser key).
3. The Maps key is public by nature, so restrict it in Google Cloud: HTTP referrers = your domains, API = Maps JavaScript API only, plus a daily quota cap.
4. The Gemini key stays server-side. Never add a `define` in `vite.config.ts` that copies it to the client.
5. `.env.example` has variable names and obviously fake values only. CI scans it like any other file.

| Variable | Secret? | Notes |
|---|---|---|
| `GEMINI_API_KEY` | Yes | Server only. Restrict to the Generative Language API, set a budget alert. |
| `SESSION_SECRET` | Yes | 32+ random bytes. Required in production. Changing it signs everyone out (a fast kill switch). |
| `HMAC_SECRET` | Yes | Record-integrity seals. 32+ bytes. Keep stable or old seals stop verifying. |
| `DEVELOPER_PASSCODE` | Yes | A second way into the admin. Remove it once `/cms/admin` with MFA is live. |
| `SQL_HOST`, `SQL_DB_NAME` | No, but private | |
| `SQL_USER`, `SQL_PASSWORD` | Yes | Least privilege: read/write on app tables, no DDL. |
| `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD` | Yes | Migrations only. Never set on the running server. |
| `SMTP_USER`, `SMTP_PASS` | Yes | Dedicated sender account, app-specific password. |
| `VITE_FIREBASE_*` | No (public IDs) | Protected by Auth + rules + App Check, not by secrecy. |
| `VITE_GOOGLE_MAPS_API_KEY` | Public, restrict it | See rule 3. |
| `NODE_ENV` | No | Must be `production` in production. |

Generate a secret:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

Fail fast when production is missing secrets:

```ts
if (process.env.NODE_ENV === 'production') {
  for (const name of ['SESSION_SECRET', 'HMAC_SECRET']) {
    if ((process.env[name] ?? '').length < 32) {
      console.error(`${name} is missing or too short`);
      process.exit(1);
    }
  }
}
```

**Rotation:** API keys every 90 days and immediately if exposed. After any exposure, rotate first, investigate second.

---

## 4. Authentication and sessions

### 4.1 Sign-in by role

| Role | Today | Target |
|---|---|---|
| Patient | Google sign-in or username and password | Same, with email verification. Optional TOTP. |
| Doctor | NMC number and PIN (4 to 16 characters) | Password plus TOTP. NMC number checked at registration. |
| Staff and admin | One shared `developer` password at `/developer` | Named accounts, password plus TOTP, at `/cms/admin` (§9). |

### 4.2 Session rules

| Role | Idle timeout | Absolute limit |
|---|---|---|
| Patient | 30 min | 12 h |
| Doctor | 15 min | 8 h |
| Staff | 15 min | 8 h, plus re-entering password and code for risky actions (§9.4) |

Target: server-side sessions stored in the database and sent as an `HttpOnly; Secure; SameSite` cookie, so scripts can’t read them. The current bearer token (8 hours, HMAC-signed) is an acceptable interim. Check where the client keeps it (`src/services/api.ts`) and prefer memory over `localStorage`. Revoked tokens and rate-limit counters live in memory today, so a restart clears them and multiple instances don’t share them.

### 4.3 Password and PIN hashing

The current scheme is PBKDF2-SHA512 with 10,000 iterations. Move to scrypt (built into Node, no new package) and store the parameters in the hash string so you can raise them later.

```ts
import crypto from 'crypto';

const P = { N: 2 ** 15, r: 8, p: 3, keylen: 64, maxmem: 128 * 1024 * 1024 };

export function hashSecret(secret: string): string {
  const salt = crypto.randomBytes(16);
  const dk = crypto.scryptSync(secret, salt, P.keylen, { N: P.N, r: P.r, p: P.p, maxmem: P.maxmem });
  return ['scrypt', P.N, P.r, P.p, salt.toString('base64'), dk.toString('base64')].join('$');
}

export function verifySecret(secret: string, stored: string): boolean {
  try {
    const [alg, N, r, p, saltB64, hashB64] = stored.split('$');
    if (alg !== 'scrypt') return false; // old PBKDF2 record: verify the old way, then rehash
    const expected = Buffer.from(hashB64, 'base64');
    const dk = crypto.scryptSync(secret, Buffer.from(saltB64, 'base64'), expected.length,
      { N: +N, r: +r, p: +p, maxmem: P.maxmem });
    return crypto.timingSafeEqual(dk, expected);
  } catch {
    return false;
  }
}
```

- Use the async `crypto.scrypt` inside request handlers so a burst of sign-ins doesn’t block the server.
- After a successful sign-in with an old `pbkdf2-sha512-10000` record, store a fresh `hashSecret()` value.
- Passwords: 12+ characters (16+ for staff), passphrases welcome, no forced symbol rules, optionally check against the Have I Been Pwned range API.
- Doctor PINs: replace with password plus TOTP. If PINs stay, 8+ characters and the lockout in §4.4.

### 4.4 Client IP, rate limits and lockout

Today the server reads `X-Forwarded-For` itself and takes the first value. A caller can send that header with any value, so every request can look like a new person. Let Express work out the real address:

```ts
// Number of proxies in front of the app. Cloud Run or AI Studio is usually 1;
// behind a Google load balancer it can be 2. Confirm with a real request.
app.set('trust proxy', 1);

// Use req.ip everywhere. Never parse X-Forwarded-For by hand.
export const clientIp = (req: express.Request) => req.ip ?? req.socket.remoteAddress ?? 'unknown';
```

Lockout rules for any sign-in route:

- Count failures **per account and per IP**. Account: 5 failures, lock 15 minutes, doubling on repeats up to 24 hours, reset on success. IP: 30 failures in 15 minutes, block that IP for 15 minutes.
- Same message and similar timing for “no such account” and “wrong password”.
- Keep counters in the database, not only in memory.
- Locking an account can itself be abused to lock the owner out. MFA, a recovery code, and a second owner account are the way back in.

| Endpoint | Limit |
|---|---|
| Staff sign-in | lockout rules above |
| Staff MFA code | 5 tries per sign-in attempt |
| Doctor sign-in | 5 per account per 15 min, 30 per IP per 15 min |
| Patient sign-in | 10 per account per 15 min |
| Reset or OTP request | 3 per account per hour. Code valid 10 min, single use, 5 tries. |
| Security email | 3 per user per hour |
| AI triage | signed in: 20 per minute and 200 per day. Anonymous: 5 per minute and 30 per day per IP. |
| NMC lookup | 20 per minute per IP |

### 4.5 Second factor

Required for all staff, recommended for doctors.

- TOTP with `otplib`: random 20-byte secret shown once as a QR code, stored encrypted (AES-256-GCM, key from env), 30-second window with ±1 step.
- Ten single-use recovery codes, shown once, stored hashed.
- Passkeys (WebAuthn) are the later upgrade.

### 4.6 Reset flows and Google sign-in

- Reset codes: 6 to 8 digits, hashed in storage, expire in 10 minutes, single use, 5 tries. Same reply whether or not the account exists (“If this account exists, we sent a code.”).
- `/api/auth/google` must verify the Google ID token on the server: signature, audience = your OAuth client ID, `email_verified = true`. It must never trust an email address sent by the browser.
- The `googleAccessToken` accepted by the email routes is the user’s own Google token. Use it only to send as that user, never log it, never store it.

---

## 5. Authorization

### 5.1 Rules

1. Deny by default. Add access, not exceptions.
2. Check the role **and** the object. “Is this a doctor?” is not enough. Ask “is this doctor allowed to see this patient?” Changing an ID in a request must never return someone else’s data (this bug class is called IDOR or BOLA).
3. Enforce on the server and in Firestore rules, never only in React.
4. Log denials, and log every read of health data by anyone other than its owner.

### 5.2 Who can see what

| Data | Patient | Doctor | Staff (`/cms/admin`) |
|---|---|---|---|
| Own profile | read, write | own doctor profile | none |
| Vitals, lab reports, records | own only | only with an active care relationship (§5.3) | none by default. Break-glass only (§9.7). |
| Appointments | own | their own patients | masked list for support |
| Prescriptions | own | write for their own patients | none |
| Hospital and doctor directory | read | read | write through the CMS |
| Audit logs | none | none | owner and auditor |

### 5.3 Doctor and patient rule

A doctor may read patient X only if there is a real link, such as a non-cancelled appointment in the last 90 days or a prescription the doctor wrote. Every such read writes an audit entry.

```ts
// Adjust field names to your schema.
function hasCareRelationship(doctorId: string, patientId: string): boolean {
  const since = Date.now() - 90 * 24 * 3600 * 1000;
  return serverDb.appointments.some(a =>
    a.doctor_id === doctorId &&
    a.patient_id === patientId &&
    a.status !== 'cancelled' &&
    Date.parse(a.date) >= since);
}

// in GET /api/vitals/:userId
const isOwner = resolveUserIdentityMatch(req.session, userId);
const isTreatingDoctor = req.session.role === 'doctor' &&
  hasCareRelationship(req.session.doctorId!, userId);
if (!isOwner && !isTreatingDoctor) return res.status(403).json({ success: false, error: 'Forbidden.' });
if (!isOwner) logSecurityEvent(clientIp(req), 'PHI_READ', req.session.username, 'info', `vitals of ${userId}`);
```

### 5.4 Firestore rules

Keep default deny, the validators and the field-level update checks. One change: stop identifying the admin by a hard-coded email address.

```
function isAdmin() {
  return isEmailVerified()
    && exists(/databases/$(database)/documents/admins/$(request.auth.uid));
}
```

Create `admins/<uid>` documents in the Firebase console or with the Admin SDK (the rules already block client writes there). Test with the emulator (§13, test 7).

---

## 6. API, browser and input security

### 6.1 Input

- Validate every request body with a schema (`zod`) at the top of the route. Reject unknown keys. Cap string lengths and array sizes.
- The current `sanitizeData` function strips `<script>` tags with a regex. That is not an XSS defence (many payloads don’t use that tag) and it silently edits medical text. Keep its prototype-pollution key check, drop the rest, and rely on React’s output escaping plus CSP.

### 6.2 Headers and CSP

Change these:

- `script-src`: remove `'unsafe-inline'` and `'unsafe-eval'`. Use a per-response nonce (the server already builds the HTML in `renderSeoHtml`, so add the nonce there). The Maps loader may need `'unsafe-eval'`. Test in Report-Only and read the console before deciding.
- `frame-ancestors`: today it includes `https://*.google.com`, which matches any Google subdomain, including ones that host user content. Use `https://aistudio.google.com` only while developing in AI Studio and `'none'` in production.
- `X-XSS-Protection`: set to `0` (the old filter is removed from modern browsers and caused bugs).
- Add `form-action 'self'` and `upgrade-insecure-requests`.

Target policy:

```
default-src 'self';
script-src 'self' 'nonce-<per-response>' https://apis.google.com https://maps.googleapis.com https://maps.gstatic.com;
style-src 'self' https://fonts.googleapis.com;
style-src-attr 'unsafe-inline';
img-src 'self' data: blob: https://*.googleapis.com https://*.gstatic.com https://*.googleusercontent.com;
font-src 'self' data: https://fonts.gstatic.com;
connect-src 'self' https://*.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com;
frame-src 'self' https://accounts.google.com https://*.firebaseapp.com;
frame-ancestors 'none';
base-uri 'self'; object-src 'none'; form-action 'self'; upgrade-insecure-requests
```

Roll out with the header name `Content-Security-Policy-Report-Only` for a few days, fix what breaks, then switch to enforcing.

### 6.3 Other API rules

- **CORS:** no global `cors()`. Same-origin only. If a partner or mobile client needs it, use an allowlist from `ALLOWED_ORIGINS`.
- **Email:** keep the CRLF stripping, escape user text in HTML templates, restrict recipients (§2), and set SPF, DKIM and DMARC on the sender domain.
- **Uploads (lab reports):** allow PDF, JPEG and PNG only, cap size, check the file’s magic bytes, use random server-side names, never serve from a path that executes, strip EXIF location data.
- **Outbound calls (NMC and others):** fixed hostnames, timeouts and size limits. Never fetch a URL supplied by a user.
- **Errors:** generic text to users, details only in logs, no stack traces.
- **Production mode:** `"start": "NODE_ENV=production node dist/server.cjs"`.
- **Dependencies:** commit a lockfile that CI actually uses, run `npm audit`, merge Dependabot PRs weekly, remove unused packages.

---

## 7. Patient data protection

### 7.1 Data classes

| Class | Examples | Controls |
|---|---|---|
| Public | hospital directory, published guides | integrity: changes reviewed and audited |
| Personal | name, phone, email, district | access by owner and treating doctor, masked in staff views |
| Health data | vitals, lab reports, prescriptions, triage chats, appointments | everything below |
| Credentials | password and PIN hashes, TOTP secrets, OTP codes, sessions | hashed or encrypted, never logged, never in Git |

### 7.2 At rest

- Users, vitals, appointments and messages sit in `data/server-db.json`, a plain file on the app’s disk. On a hosted container that disk is short-lived and unencrypted by you, and there are no backups. Choose one system of record (Postgres or Firestore, both already in the project) and move health data there.
- Use a managed database with encryption at rest, automated backups, and an app user with no DDL rights.
- For the most sensitive fields (lab report files, doctor notes) add field-level encryption: AES-256-GCM, key from the secret store, key ID stored beside each record so keys can rotate.
- Backups: daily, encrypted, 30-day retention, stored separately from production credentials, restore tested every quarter.
- No real patient data in development or test environments.

### 7.3 In transit

- HTTPS only (HSTS is already set).
- `src/db/index.ts` sets no `ssl` option. For a remote Postgres, require TLS (`ssl: { rejectUnauthorized: true }`) or use the cloud provider’s connector.

### 7.4 In the browser

Health data is currently kept in readable form in `localStorage` (keys such as `telemed_vitals_logs_<id>`, `xenon_health_vault_<id>`, `telemed_current_user`). The privacy lock stores its PIN in `localStorage` too. A PIN checked by JavaScript on the same device does not protect data from anyone who can open DevTools. It is a screen lock, not encryption.

Pick one:

- **Encrypt it.** Keep the offline cache in IndexedDB, encrypted with WebCrypto AES-GCM using a key derived from the user’s PIN or passphrase (scrypt or PBKDF2 with a high iteration count). Without the passphrase the cache is unreadable.
- **Stop storing it** on shared devices: add a “This is a shared device” switch that turns off offline caching.
- In both cases wipe the cache on sign-out and after the idle timeout, and never put tokens or full records in `localStorage`.

### 7.5 Retention and deletion

Decide and write down: triage chats kept 90 days unless the patient saves them, audit logs 12 months, application logs 30 to 90 days. Patients can export and delete their data. Deletions by staff are audited. Backups expire on schedule.

### 7.6 Android app

Verify each item in `AndroidManifest.xml` and the Gradle files:

- `android:allowBackup="false"` and `usesCleartextTraffic="false"`.
- Encrypt the Room database (SQLCipher) or keep health data on the server only.
- `FLAG_SECURE` on screens that show records.
- No keys in `strings.xml` or `BuildConfig`.
- The release keystore never enters Git (`*.jks`, `*.keystore`, `local.properties` ignored).
- R8 shrinking and obfuscation on for release builds.

---

## 8. AI triage (Gemini) security

- **Key:** server only, restricted to the Generative Language API, with a budget alert. Separate keys for development and production.
- **Access:** signed-in users get normal limits. Anonymous users get a small quota. Add a global circuit breaker that stops calling Gemini when usage spikes (“denial of wallet” protection).
- **Input:** at most 2,000 characters per message and 20 turns of history. Strip control characters. Reject anything that isn’t text.
- **Output:** set `maxOutputTokens`. When the triage level is Emergency, the **server** appends the emergency text (102 ambulance and the other hotlines). That text must not depend on the model remembering it.
- **Prompt injection:** treat user messages and uploaded documents (lab report text) as untrusted data. The system prompt tells the model to ignore instructions found inside them. The model has no tools that write data or send email. If tools are added later, every tool call is authorised on the server and risky ones need human confirmation.
- **Privacy:** don’t send names, phone numbers or IDs to Gemini unless the feature needs them. Check the current Gemini API terms: the free tier and paid tier handle prompt data differently. Use a paid-tier project before real patient text goes through it.
- **Logs:** keep triage level, time, language and a hashed user ID. Don’t keep raw text unless the patient saves it to their own record.
- **Honesty in the UI:** triage is guidance, not a diagnosis. Say so on every result, in English and Nepali.

---

## 9. /cms/admin: security requirements

### 9.1 Principles

1. Named accounts, never a shared login.
2. Password plus second factor. Short sessions. Re-confirm for risky actions.
3. Least privilege. No staff role sees patient health data by default.
4. Safety-critical content needs a second person.
5. Every change leaves a receipt in an append-only audit log.

### 9.2 Route and exposure

- Gate and console live under `/cms/admin`. The API lives under `/api/cms/*` in its own router. Patient and doctor endpoints are never reused for staff.
- `/developer` is retired and returns 404. No redirect: a redirect advertises where the new door is.
- Send `X-Robots-Tag: noindex, nofollow, noarchive`, `Cache-Control: no-store` and `frame-ancestors 'none'` for `/cms` and `/api/cms`.
- Do **not** list the admin path in `robots.txt`. That file is public, so a `Disallow` line tells everyone where the door is. The header plus authentication does the job.
- Load the console code only after sign-in (`React.lazy` and dynamic `import()`), so the public bundle doesn’t contain admin screens.
- Renaming checklist (everything that mentions `/developer` today):
  - `src/utils/urlRouting.ts` (route maps)
  - `src/App.tsx` (gate logic and the standalone console shell)
  - `server.ts` (robots header check in the headers middleware, the SEO route case, the dynamic `robots.txt`, the sitemap block list)
  - `public/robots.txt`
  - `src/components/SitemapConsoleTabView.tsx` (blocked-path check and message)

### 9.3 Sign-in flow

1. Email and password. Checked with scrypt (§4.3), lockout rules from §4.4.
2. Authenticator code, or a recovery code.
3. Server creates a session: random 32-byte ID, stored hashed in the database with `authAt`, `lastSeenAt`, role, and hashes of IP and user agent. A fresh ID is issued at sign-in and whenever the role changes.
4. Cookie: `__Host-xh_admin`, `HttpOnly`, `Secure`, `SameSite=Strict`, `Path=/`, no `Domain`. Idle 15 minutes, absolute 8 hours.
5. CSRF: every state-changing request carries an `X-XH-CSRF` header bound to the session, and the server checks that `Origin` equals the site origin.
6. Sign-in alert: email the account owner on a new device or a new country.

```ts
// sketch: server/cms/session.ts
export const requireCmsRole = (...roles: CmsRole[]) => (req: any, res: any, next: any) => {
  const s = req.cmsSession;
  if (!s) return res.status(401).json({ error: 'Sign in to continue.' });
  if (!roles.includes(s.role)) return res.status(403).json({ error: 'Your role can’t do this.' });
  next();
};

export const requireFreshAuth = (maxAgeSec = 300) => (req: any, res: any, next: any) =>
  Date.now() / 1000 - req.cmsSession.authAt <= maxAgeSec
    ? next()
    : res.status(401).json({ error: 'Confirm your password and code to continue.', code: 'STEP_UP' });
```

### 9.4 Step-up confirmation

Password and code re-entered within the last 5 minutes (`requireFreshAuth(300)`) for: changing roles, inviting or removing staff, resetting a doctor’s credentials, revealing health data (break-glass), exporting data or logs, restoring a backup, changing email or system settings, and publishing safety-critical content.

### 9.5 Staff roles

| Capability | Owner | Clinical reviewer | Content editor | Support | Auditor |
|---|---|---|---|---|---|
| See the review queue | Yes | Yes | Own drafts | Support items | No |
| Verify or suspend doctors | Yes | Yes | No | No | No |
| Reset a doctor’s credentials | Yes | Yes (step-up) | No | No | No |
| Edit hospitals and ICU data | Yes | Yes | Draft | No | No |
| Edit safety-critical content | Draft, approve* | Draft, approve* | Draft | No | No |
| Edit other content and SEO | Yes | Yes | Yes | No | No |
| View patient list (masked) | Yes | No | No | Yes | No |
| Reveal patient health data | Break-glass | Break-glass | No | No | No |
| View appointments (masked) | Yes | Yes | No | Yes | No |
| View audit log | Yes | Own area | No | No | Yes |
| Export data or logs | Yes (step-up) | No | No | No | Logs only (step-up) |
| Manage staff and roles | Yes (step-up) | No | No | No | No |
| Backups and restore | Yes (step-up; restore needs a second approver) | No | No | No | No |
| Email and system settings | Yes | No | No | No | No |

\* The approver must be a different person from the author. The server enforces it.

### 9.6 Safety-critical content

Emergency numbers, offline emergency guides (altitude sickness, snakebite, cardiac, trauma), red-flag triage rules and emergency hospital contacts are safety-critical. A wrong number here can cost a life, so they get stricter handling:

- Two people: author and a different approver (clinical reviewer or owner).
- Each item stores `lastVerifiedAt` and `verifiedBy`. The console reminds the owner after 180 days.
- A short, required “why are you changing this” note.
- English and Nepali must both be updated, or the item carries an explicit “Nepali pending” flag that shows in the queue.
- Publishing creates a receipt (§9.8).

### 9.7 Break-glass access to health data

Staff don’t see health data. For a real emergency (legal request, patient safety):

1. The requester gives a reason (20+ characters) and the patient or record ID.
2. A second owner approves. Access is time-boxed to 30 minutes and covers only that record.
3. Event `PHI_BREAKGLASS` is logged as critical and emailed to all owners.
4. The patient is informed afterwards unless a legal rule prevents it.

### 9.8 Audit trail and receipts

- Log: actor, role, action, target, before and after (as a diff), IP (from `req.ip`), user agent, result, request ID.
- Append-only: the app’s database user has no `UPDATE` or `DELETE` on the audit table, and logs are also shipped to Cloud Logging.
- Every publish returns a receipt such as `R-20261211-0042` containing a SHA-256 of the change. P2 option: chain each row to the previous row’s hash so tampering is detectable.
- Never log passwords, codes, tokens or raw health text.

### 9.9 Accounts

- Invite-only. An owner creates the account and the person sets their password and MFA through a one-time link that expires in 24 hours.
- Retire the single `developer` login and `DEVELOPER_PASSCODE`.
- Two owners, so there is no single point of failure. Keep printed recovery codes somewhere physical.
- Remove access on the day someone leaves the team.

### 9.10 From `/developer` to `/cms/admin`

| Old tab | New home |
|---|---|
| Telemetry and Mailer | System: Health, Email |
| Accounts and RBAC | People: Staff, Patients (masked) |
| Doctor Registry | Directory: Doctors (verification queue) |
| Appointments and Sync | People: Appointments (masked) |
| Security and Audit | Safety: Audit log, Security |
| Backups and Recovery | System: Backups |
| SEO and Sitemap | Content: SEO |
| (new) | Directory: Hospitals. Content: Emergency numbers, Offline guides. |

---

## 10. /cms/admin: design

### 10.1 Brief

Who: a small team (owner, clinical reviewers, editors, support) using a laptop most of the time and a phone for approvals. What it manages: the NMC-verified doctor directory, hospital and ICU data, emergency numbers and offline guides, SEO, staff, and the security record. The console’s job is keeping what patients rely on correct, and proving who changed what.

### 10.2 Principles

1. **Review first, not table first.** The home screen is a queue of decisions, not a grid of numbers.
2. **Safety-critical content looks stricter.** A red edge, a “last verified” date and a required second approver set it apart from ordinary content.
3. **Every change leaves a receipt.** Edits wait in a Change tray, show a diff, and end in an audit entry.
4. **The session is always visible.** Environment strip, role and countdown never leave the screen.
5. **One accent.** Blue is for actions, red only for danger and emergencies, green only for verified.

The one memorable element is the **Change tray**. Everything else stays quiet.

### 10.3 Tokens

Reuse the existing Tailwind `apple-*` tokens, the `dark` class and the fonts already loaded in `index.html`. Add only these semantic variables:

```css
:root {
  --cms-ink: #0F172A;        /* slate-900 */
  --cms-ink-muted: #475569;  /* slate-600 */
  --cms-canvas: #F8FAFC;
  --cms-surface: #FFFFFF;
  --cms-raised: #F1F5F9;
  --cms-line: rgba(15, 23, 42, 0.10);
  --cms-primary: #2563EB;    /* blue-600 */
  --cms-danger: #DC2626;     /* red-600 */
  --cms-verified: #047857;   /* emerald-700, text-safe */
  --cms-warn: #B45309;       /* amber-700, text-safe */
}
.dark {
  --cms-ink: #F1F5F9;
  --cms-ink-muted: #94A3B8;
  --cms-canvas: #070A12;
  --cms-surface: #0F172A;
  --cms-raised: #1E293B;
  --cms-line: rgba(255, 255, 255, 0.10);
  --cms-primary: #60A5FA;
  --cms-danger: #F87171;
  --cms-verified: #34D399;
  --cms-warn: #FBBF24;
}
```

Approximate contrast on white: primary 5.2:1, danger 4.8:1, verified text 5.5:1, warn text 5.0:1, muted text 7.6:1. On the dark surface: primary about 7:1, danger about 6.4:1. Check with a contrast tool before shipping. Don’t use `emerald-600` for small text (3.8:1).

**Type**

| Role | Font | Use |
|---|---|---|
| Titles | Plus Jakarta Sans 600 to 700 | page titles, section titles |
| Interface | DM Sans 400 to 600 | everything else |
| Data | JetBrains Mono 400 to 500 | IDs, hashes, timestamps, log lines only |
| Nepali | Noto Sans Devanagari (add to the font link in `index.html`) | the NP editor and previews |

Scale: 12, 13, 14 (default), 16 (inputs, prose), 20, 24, 32 (sign-in title). Line height 1.5 for text and 1.25 for titles. Devanagari gets 1.6 and a 16 px minimum. Use `font-variant-numeric: tabular-nums` in tables and counters. Keep reading columns under 70 characters.

**Shape and depth**

- Radius by role: inputs and buttons 8 px, panels 12 px, tray and dialogs 16 px, status pills fully round.
- Panels use a 1 px `--cms-line` border and no shadow. Shadow is only for layers that float: tray, menus, dialogs.

**Motion**

- One moment: the Change tray slides up (180 ms, ease-out) when the first change is staged.
- Everything else answers an action in 120 ms or less (open, expand, confirm), and nothing animates on page load.
- Respect `prefers-reduced-motion`.

### 10.4 Layout

- **Environment strip:** 4 px at the very top. Red = Production, blue = Staging, grey = Local. The top bar also names it.
- **Top bar (56 px):** breadcrumb, search (⌘K), session countdown, user menu.
- **Left rail:** 232 px at 1100 px and wider, 64 px icons from 768 to 1099, and a bottom bar (Review, Directory, Content, More) below 768.
- **Content:** max width 1180 px, left-aligned. Tables use the full content width and scroll inside their own container.
- **Navigation groups** (sentence case):
  - Review (with a count)
  - Directory: Doctors, Hospitals
  - Content: Emergency numbers, Offline guides, SEO
  - People: Staff, Patients (masked), Appointments
  - Safety: Audit log, Security
  - System: Health, Email, Backups

### 10.5 Wireframes

Sample data only.

**Sign-in, step 2**

```
┌────────────────────────────────────────────────┐
│▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀ Production ▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀│
│                                                │
│   XENON HEALTH  Admin                          │
│                                                │
│   Enter your verification code                 │
│   Open your authenticator app and type the     │
│   6-digit code.                                │
│                                                │
│   [ _ ] [ _ ] [ _ ] [ _ ] [ _ ] [ _ ]          │
│                                                │
│   [ Verify and sign in ]                       │
│   Use a recovery code instead                  │
│                                                │
│   Sessions are recorded.                       │
└────────────────────────────────────────────────┘
```

**Shell and review queue (home)**

```
┌────────────────────────────────────────────────────────────────────────────┐
│▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀ Production ▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀▀│
├───────────────┬────────────────────────────────────────────────────────────┤
│ XENON Admin   │ Review                   Search ⌘K    ◔ 14:32    Bikram ▾  │
│               ├────────────────────────────────────────────────────────────┤
│ Review     4  │ Needs a decision                                           │
│               │ ┌────────────────────────────────────────────────────────┐ │
│ Directory     │ │ Doctor verification   Dr. A. Sharma, NMC 12345      2 h│ │
│  Doctors      │ │ Doctor verification   Dr. R. Gurung, NMC 23456      5 h│ │
│  Hospitals    │ │▌Emergency numbers     Edited by Asha, needs approver 1 d│ │
│               │ │ Security              3 failed sign-ins, new device  30m│ │
│ Content       │ └────────────────────────────────────────────────────────┘ │
│ People        │                                                            │
│ Safety        │ System                                                     │
│ System        │  API ok   Gemini ok   Email ok   Database ok               │
│               │  Last backup 6 hours ago                                   │
└───────────────┴────────────────────────────────────────────────────────────┘
```

**Doctor verification (split review)**

```
Review > Doctor verification > Dr. A. Sharma

┌─ Submitted by the doctor ───────────┬─ NMC registry (checked 10:42 NPT) ──┐
│ Name         Anil Sharma            │ Name       Anil Sharma      match   │
│ NMC number   12345                  │ Number     12345            match   │
│ Specialty    Cardiology             │ Status     Active           ok      │
│ District     Kathmandu              │ Field      Cardiology       match   │
│ Certificate  [ thumbnail ]  Open    │ Source     nmc.org.np (live check)  │
│                                     │ [ Check again ]                     │
├─────────────────────────────────────┴─────────────────────────────────────┤
│ [ Reject... ]  [ Ask for more information ]        [ Approve and publish ] │
└───────────────────────────────────────────────────────────────────────────┘
```

**Content editor with the Change tray**

```
Content > Emergency numbers > Ambulance      Safety-critical   Last verified 3 Oct
┌─ English ────────────────────────────┬─ नेपाली ──────────────────────────────┐
│ National ambulance                   │ राष्ट्रिय एम्बुलेन्स                      │
│ Number  [ 102 ]                      │ नम्बर  [ १०२ ]                          │
│ Notes   [ Nepal Red Cross ... ]      │ टिप्पणी [ ... ]                         │
├──────────────────────────────────────┴─────────────────────────────────────┤
│ Preview (phone)   [ EN | NP ]                                              │
╔═ Change tray: 1 staged ════════════════════════════════════════════════════╗
║ Ambulance notes: 2 lines changed                    [ View diff ] [ Discard ]║
║ Why are you changing this?  [ ______________________________ ]              ║
║ Second approver  [ Choose a clinical reviewer ▾ ]     [ Submit for review ] ║
╚════════════════════════════════════════════════════════════════════════════╝
```

**Audit log**

```
Safety > Audit log                                  [ Export (asks to confirm) ]
[ Last 7 days ▾ ] [ Any actor ▾ ] [ Any action ▾ ] [ Any result ▾ ]

Time (NPT)       Actor            Action                 Target            Result
11 Dec 14:05:12  Asha (editor)    Content published      Guide: snakebite  ok
11 Dec 13:58:40  unknown          Sign-in failed         account: bikram   blocked
11 Dec 13:12:03  Bikram (owner)   Role changed           Asha              ok
 ▾ Receipt R-20261211-0042   hash 9f2c…   IP 203.0.113.x   Chrome, Windows
   Before / after diff ...
```

### 10.6 Screens

| Screen | Job | Rules |
|---|---|---|
| Sign-in | Get a named person in safely | Two steps. Errors never say which part was wrong. Lockout shows time left. |
| Review queue | Decide what is waiting | Oldest first. Each row opens its review screen. Counts in the nav match the list. |
| Doctor verification | Approve, reject or ask for more | Submitted data and the live NMC result sit side by side, mismatches are marked. Reject needs a reason. Approve publishes to the directory. |
| Hospitals | Keep ICU and bed data current | Each row shows “beds as of” time and who updated it. Rows older than 24 h are flagged. Edits go to the Change tray. |
| Emergency numbers and guides | Edit safety-critical content | English and Nepali side by side, phone preview, “last verified”, Change tray with a second approver. |
| Staff | Manage people and roles | Invite, change role (step-up), remove. Shows MFA status and last sign-in. |
| Patients and appointments | Support, with masked data | Shows initials and a masked phone. “Reveal” is break-glass, not a click. |
| Audit log | Prove what happened | Filter, expand to a receipt, export with step-up. Read-only for everyone. |
| Security | Control your own access | Active sessions with “Sign out everywhere”, MFA and recovery codes, trusted devices. |
| Backups | Recover safely | Last backup, restore test date. Restore needs step-up and a second approver. |

### 10.7 Components

`EnvStrip`, `NavRail`, `SessionTimer` (turns amber under 2 minutes with a “Stay signed in” button), `QueueList`, `StatusPill`, `SplitReview`, `DiffView`, `ChangeTray`, `ReasonDialog` (required note), `StepUpDialog` (password and code), `MaskedField` (reveal asks for a reason and writes an audit entry), `AuditRow` (expands to a receipt), `RoleBadge`, `EmptyState`, `ErrorState`.

### 10.8 States and copy

- Name the action by what happens: “Approve and publish”, then the confirmation says “Published”. Same word through the whole flow.
- Sentence case everywhere. Plain verbs. No “Oops”, no apologies.
- Errors say what went wrong and what to do: “Couldn’t reach the NMC registry. The last successful check was 10:42. Try again, or review the certificate by hand.”
- Empty states invite an action: “No doctors are waiting. New registrations appear here.”
- Destructive actions in Production ask the person to type the item’s name.
- Times show Nepal time (UTC+5:45). Hover shows the full ISO time. Offer the Bikram Sambat date as a tooltip.
- Success toast after publishing: “Published. Receipt R-20261211-0042 saved to the audit log.”

### 10.9 Accessibility and responsive

- WCAG 2.2 AA. Visible focus ring (2 px primary with 2 px offset). Full keyboard use: Tab order follows reading order, Esc closes tray and dialogs, ⌘K opens search.
- Controls at least 40 px high. Never use colour as the only signal: status pills carry an icon and text.
- Tables use real `<th scope>` headers. Toasts use `aria-live="polite"`. Works at 200% zoom without sideways scrolling.
- Phone (below 768 px): the queue, the doctor review and approve screens, and the audit log (read-only) work fully. Editing long content and exports are laptop-only.

### 10.10 Build prompt for AI Studio

Paste sections 9 and 10 of this file together with:

> Build the /cms/admin console described in sections 9 and 10 of XENON-HEALTH-SECURITY.md. Reuse the existing Tailwind apple-* tokens and the fonts already loaded in index.html. Create src/cms/ (lazy-loaded, mounted at /cms/admin) and server/cms/ (router mounted at /api/cms). Do not reuse patient endpoints. Every route uses requireCmsSession and requireCmsRole. State-changing routes check the CSRF header and Origin. Risky actions use requireFreshAuth(300). Safety-critical content needs an approver who is not the author. Every write creates an audit entry with a receipt ID. No secrets in code and no runtime JSON files in the repo. Add tests for the permission matrix. Start with: sign-in plus TOTP, the shell, the review queue, and the audit log.

---

## 11. GitHub repo and push security

### 11.1 Your account

- [ ] Passkey or security key as the main second factor. Keep recovery codes offline.
- [ ] SSH key (`ed25519`, with a passphrase) or the GitHub CLI credential manager. No classic personal access tokens. Scripts get fine-grained tokens with an expiry.
- [ ] Settings > Emails: “Keep my email addresses private” and “Block command line pushes that expose my email”.
- [ ] Set your commit identity to the `noreply` address:

```bash
git config --global user.email "<id>+<username>@users.noreply.github.com"
git config --global user.name "Your Name"
```

- [ ] Sign commits with your SSH key:

```bash
git config --global gpg.format ssh
git config --global user.signingkey ~/.ssh/id_ed25519.pub
git config --global commit.gpgsign true
```

### 11.2 Repository settings

- [ ] Settings > Code security: enable Dependabot alerts and security updates, **secret scanning and push protection**, code scanning (CodeQL default setup), and private vulnerability reporting.
- [ ] Settings > Actions > General: workflow token permissions = read-only; allow GitHub-owned and verified actions only.
- [ ] Review deploy keys, webhooks and installed apps. Remove what you don’t use.
- [ ] Never store secrets in workflow files. Use Settings > Secrets and variables > Actions.

### 11.3 Branch protection for `main`

Settings > Rules (a ruleset on `main`):

- [ ] Require a pull request before merging.
- [ ] Require status checks: `secrets`, `build`.
- [ ] Block force pushes and branch deletion.
- [ ] Optional: require signed commits and linear history.

If you are the only maintainer you can still open PRs to yourself so CI runs. Add a second maintainer when you can, so security-sensitive files get a real second reader.

### 11.4 Files to add

**`.gitignore` additions**

```
# runtime data the app writes: never commit
data/*
!data/hospitals-seed.json

# keys and signing material
*.jks
*.keystore
local.properties
serviceAccount*.json
*-adminsdk-*.json
.gradle/
```

Ignoring doesn’t remove files that are already tracked. Run `git rm --cached <file>` for those.

**`.githooks/pre-commit`** (turn on once with `git config core.hooksPath .githooks`)

```bash
#!/usr/bin/env bash
set -euo pipefail

blocked='^(\.env($|\.)|data/(admin-auth|server-db)\.json$|.*\.(pem|key|p12|pfx|jks|keystore)$)'
bad=$(git diff --cached --name-only | grep -E "$blocked" | grep -v '^\.env\.example$' || true)
if [ -n "$bad" ]; then
  echo "Blocked: these files must not be committed:"; echo "$bad"; exit 1
fi

if command -v gitleaks >/dev/null 2>&1; then
  gitleaks protect --staged --redact -v   # newer versions: gitleaks git --staged --redact -v
else
  echo "Install gitleaks first: https://github.com/gitleaks/gitleaks"; exit 1
fi
```

**`.github/workflows/security.yml`**

```yaml
name: security
on:
  pull_request:
  push:
    branches: [main]
permissions:
  contents: read
jobs:
  secrets:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with: { fetch-depth: 0 }
      - uses: gitleaks/gitleaks-action@v2
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
  build:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - run: npm install --no-audit --no-fund
      - run: npm run lint
      - run: npm run build
      - run: npm audit --audit-level=high
        continue-on-error: true   # remove once existing findings are fixed
```

Pin each `uses:` to a full commit SHA once the workflow works (Dependabot keeps them updated).

**`.github/dependabot.yml`**

```yaml
version: 2
updates:
  - package-ecosystem: npm
    directory: /
    schedule: { interval: weekly }
    open-pull-requests-limit: 5
  - package-ecosystem: gradle
    directory: /
    schedule: { interval: weekly }
  - package-ecosystem: github-actions
    directory: /
    schedule: { interval: weekly }
```

**`.github/CODEOWNERS`**

```
/server.ts            @nepalparajuli77-art
/server/              @nepalparajuli77-art
/firestore.rules      @nepalparajuli77-art
/src/middleware/      @nepalparajuli77-art
/.github/             @nepalparajuli77-art
```

CODEOWNERS only forces a review when someone else is able to review. It becomes useful with a second maintainer.

**`SECURITY.md`** (the short public policy that GitHub shows in the Security tab)

```markdown
# Security policy

XENON HEALTH handles health-related data, so we take reports seriously.

## Reporting a vulnerability
Please don’t open a public issue. Use GitHub’s private reporting:
Security tab, then “Report a vulnerability”. Say what you found, how to
reproduce it, and what data could be affected.

## What to expect
- Acknowledgement within 3 days.
- A fix or a mitigation plan within 14 days for high-severity issues.
- Credit in the release notes if you want it.

## Scope
In scope: the web app, the API and the Android app in this repository.
Out of scope: denial-of-service tests, social engineering, third-party
services (Google, Firebase). Use test accounts only and never access real
patient data.
```

### 11.5 Safe push routine (every time)

```bash
git status                     # anything unexpected? data/, .env, *.json?
git diff --staged --stat       # what is about to be committed
git commit -m "feat: ..."      # the pre-commit hook scans staged changes
git push -u origin my-branch   # push a branch, not main
# open a pull request, wait for the security workflow, then merge
```

- Add files by name or with `git add -p`, not a blind `git add .`.
- Never `git push --force` to `main`. On your own branches use `--force-with-lease`.
- Tools that commit the whole workspace (some editors, AI Studio’s GitHub sync) commit anything `.gitignore` doesn’t exclude. That is how runtime files such as `data/admin-auth.json` end up in Git. Anything the running app writes must be ignored by pattern or written outside the project folder or to a database.
- After pushing, glance at the repo’s Security tab for alerts.

### 11.6 If a secret was pushed

Deleting the commit doesn’t un-leak it. Bots scrape public repos within minutes, and a hash is crackable offline. In order:

1. **Rotate first.** New password, key or token. Revoke the old one.
2. **Stop tracking and ignore it:**

```bash
git rm --cached data/admin-auth.json
printf 'data/*\n!data/hospitals-seed.json\n' >> .gitignore
git commit -am "chore: stop tracking runtime data"
```

3. **Purge it from history.** `git filter-repo` refuses to run on anything but a fresh clone:

```bash
git clone <repo-url> xenon-clean && cd xenon-clean
git filter-repo --path data/admin-auth.json --invert-paths
git remote add origin <repo-url>      # filter-repo removes the remote on purpose
git push --force --all && git push --force --tags
```

4. Ask GitHub Support to purge cached views and pull-request refs. Re-clone your own copies. Check for forks.
5. Check logs for use of the secret during the exposure window.
6. Write three lines: what leaked, how long it was exposed, what you changed.

---

## 12. Logging, monitoring and incident response

### 12.1 What to log

| Event | Severity | Notes |
|---|---|---|
| `LOGIN_SUCCESS`, `LOGIN_FAILURE`, `ACCOUNT_LOCKED`, `MFA_FAILED` | info, warning, critical | account, IP, device |
| `SESSION_REVOKED`, `ROLE_CHANGED`, `STAFF_INVITED`, `STAFF_REMOVED` | warning | who did it, who it affected |
| `PHI_READ` (by anyone other than the owner) | info | who, which patient, which resource |
| `PHI_BREAKGLASS` | critical | reason, approver, expiry |
| `CONTENT_PUBLISHED`, `DOCTOR_VERIFIED` | info | receipt ID, change hash |
| `EXPORT`, `BACKUP_RESTORE`, `SETTINGS_CHANGED` | warning | step-up confirmed |
| `RATE_LIMIT_HIT`, `TAMPER_ALERT` | warning | endpoint, IP |

Never log passwords, PINs, codes, tokens, or raw health text.

### 12.2 Alerts (email or a chat message to the owners)

- 5 or more failed staff sign-ins in 10 minutes, or any lockout.
- Staff sign-in from a new device or country.
- Any role change, staff invite, break-glass access, export or restore.
- Backup failed or older than 36 hours.
- AI endpoint usage over 3 times the normal rate.
- 5xx errors above 2% for 5 minutes.

### 12.3 Retention

Audit log 12 months or longer. Application logs 30 to 90 days. Access to logs limited to owner and auditor roles.

### 12.4 Incident response

1. **Triage:** what is affected (health data, credentials, availability, content), and how bad.
2. **Contain:** sign everyone out by changing `SESSION_SECRET`, disable the affected account, block the route.
3. **Eradicate:** fix the cause, rotate every secret that could have been seen.
4. **Recover:** restore from backup if needed, then verify with the tests in §13.
5. **Notify:** affected people, and any authority your legal advice says you must. Decide who does this before you need to.
6. **Review:** short write-up within 7 days, with one concrete change that prevents a repeat.

Build three kill switches as environment flags: `CMS_DISABLED=true` (503 for `/cms` and `/api/cms`), `AI_DISABLED=true` (triage returns the emergency numbers only), `READ_ONLY=true` (all writes return 503).

---

## 13. Verification tests

Run these against your **own** deployment or staging. Replace `<site>`.

1. **Dev server is not running in production**

```bash
curl -sI https://<site>/@vite/client | grep -i content-type
# expected: text/html. "javascript" means the Vite dev server is live.
```

2. **A spoofed header must not bypass the lockout.** This locks the admin account for 15 minutes once it works, so use a wrong password on purpose and expect to wait.

```bash
for i in $(seq 1 8); do
  curl -s -o /dev/null -w "%{http_code} " -X POST https://<site>/api/auth/admin-unlock \
    -H 'Content-Type: application/json' -H "X-Forwarded-For: 203.0.113.$i" \
    -d '{"password":"wrong-on-purpose"}'
done; echo
# before the fix: 401 on every request (each fake IP gets a fresh counter)
# after the fix:  401 401 401 401 401 429 429 429
```

(After the migration, use the `/api/cms` sign-in route.)

3. **Headers**

```bash
curl -sI https://<site>/ | grep -iE 'content-security|strict-transport|referrer|permissions|frame'
```

Paste the CSP into Google’s CSP Evaluator and fix what it flags.

4. **Authorization matrix.** With two patient accounts A and B, and a doctor with no appointment with B:
   - A calls `/api/vitals/<B-id>` and `PUT /api/users/<B-id>`: expect 403.
   - The doctor calls `/api/vitals/<B-id>`: expect 403 (200 only with a care relationship, and an audit entry).
   - No token on any `requireAuth` route: expect 401.
   - A patient token on any `/api/cms/*` route: expect 403.

5. **Email endpoint:** a signed-in user posts someone else’s address as `toEmail`: expect 400 or 403.

6. **AI limits:** the 6th anonymous request in a minute returns 429. A signed-in user passes the daily cap and gets 429.

7. **Firestore rules** with the emulator and `@firebase/rules-unit-testing`:
   - a patient can’t create a user document with role `doctor`;
   - a patient can’t read another patient’s appointments;
   - a doctor can update only `status`, `meetingUrl` and `scheduledTime` on their own appointments;
   - a non-admin can’t read `audit_logs`.

8. **Secrets in Git:** in a fresh clone, `gitleaks detect --source . --log-opts="--all" --redact` reports 0 leaks.

9. **Dependencies:** `npm audit --audit-level=high` shows no high or critical findings.

10. **Browser storage:** after signing out, DevTools > Application shows no tokens and no health data in `localStorage`, `sessionStorage` or IndexedDB.

11. **Admin session:** the cookie shows `HttpOnly`, `Secure`, `SameSite=Strict`. After 15 idle minutes the next request returns 401. A state-changing request without the CSRF header fails.

12. **Scanner pass (staging only):** `docker run -t ghcr.io/zaproxy/zaproxy:stable zap-baseline.py -t https://<staging-site>`

---

## Appendix A. Endpoint inventory

| Route | Today | Target |
|---|---|---|
| `GET /api/auth/admin-status` | public, reveals whether admin credentials exist | remove, or return only `{ ok: true }` |
| `POST /api/auth/admin-unlock` | public, 20 per minute keyed on a spoofable IP | replaced by `POST /api/cms/auth/login` plus MFA |
| `POST /api/auth/claim-admin`, `admin-request-reset`, `admin-reset-password` | disabled stubs that return 403 | delete |
| `POST /api/auth/admin-change-password` | developer role | `/api/cms/me/password` with step-up |
| `GET /api/auth/users`, `POST /api/auth/register-doctor` | developer role | CMS owner or clinical reviewer, masked output |
| `POST/PUT/DELETE /api/hospitals` | developer role | CMS content editor (draft) with approval |
| `POST /api/doctors`, `DELETE /api/doctors/:id` | developer, or the doctor for their own profile | plus clinical reviewer for verification |
| `/api/seo/sitemap/*` | developer role | CMS content editor or owner |
| `GET /api/security/audit-logs`, `/api/admin/email-logs`, `/api/database/status` | developer role | auditor or owner |
| `POST /api/security/audit-event` | any signed-in user, any event name | server-side only, allowlist |
| `POST /api/auth/send-security-email` | any signed-in user, any recipient | recipient = the user’s own verified email, 3 per hour |
| `GET /api/vitals/:userId` | owner, or any doctor | owner, or a doctor with an active care relationship, audited |
| `POST /api/xenon` | public, 30 per minute per IP (spoofable) | signed in or a strict anonymous quota, daily cap |
| `GET /api/maps-key` | public | fine, if the key is restricted by referrer and API |
| `/api/appointments`, `/api/messages`, `/api/sync`, `/api/calendar/events` | signed in, ownership checks | keep, and audit doctor reads |
| `GET /api/hospitals`, `GET /api/doctors`, `/api/nmc/*` | public, NMC routes rate-limited | keep, with limits and fixed outbound hosts |
