import nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';

export interface EmailDispatchLog {
  id: string;
  timestamp: string;
  from: string;
  to: string;
  subject: string;
  category:
    | 'welcome'
    | 'gmail_added'
    | 'recovery_otp'
    | 'security_alert'
    | 'appointment'
    | 'admin_test'
    | 'emergency_broadcast';
  provider: 'smtp' | 'gmail_oauth' | 'queued';
  status: 'sent' | 'queued_missing_smtp_pass' | 'failed';
  messageId?: string;
  error?: string;
}

export const DEFAULT_SENDER_EMAIL = '';

export function getEmailRuntimeConfig() {
  const host = (process.env.SMTP_HOST || 'smtp.gmail.com').trim();
  const portRaw = Number(process.env.SMTP_PORT || 465);
  const port = !isNaN(portRaw) && portRaw > 0 ? portRaw : 465;
  const senderEmail = (
    process.env.SMTP_USER ||
    process.env.GMAIL_SENDER_EMAIL ||
    ''
  ).trim();
  const smtpPass = (
    process.env.SMTP_PASS ||
    process.env.GMAIL_APP_PASSWORD ||
    ''
  ).trim();

  return {
    host,
    port,
    secure: port === 465,
    senderEmail,
    smtpConfigured: Boolean(senderEmail && smtpPass),
    smtpPass
  };
}

let cachedTransporter: Transporter | null = null;
let cachedConfigKey = '';

function getTransporter(): { transporter: Transporter | null; senderEmail: string } {
  const cfg = getEmailRuntimeConfig();
  if (!cfg.smtpConfigured) {
    return { transporter: null, senderEmail: cfg.senderEmail };
  }

  const key = `${cfg.host}:${cfg.port}:${cfg.senderEmail}:${cfg.smtpPass.length}`;
  if (!cachedTransporter || cachedConfigKey !== key) {
    cachedTransporter = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      auth: {
        user: cfg.senderEmail,
        pass: cfg.smtpPass
      }
    });
    cachedConfigKey = key;
  }

  return { transporter: cachedTransporter, senderEmail: cfg.senderEmail };
}

export function stripEmailHeaderCrlf(value: unknown): string {
  return String(value || '').replace(/[\r\n]+/g, ' ').trim();
}

export function isStrictEmail(value: unknown): boolean {
  if (typeof value !== 'string') return false;
  if (/[\r\n]/.test(value)) return false;
  return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value.trim());
}

export function escapeEmailHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildBrandedShell(title: string, badge: string, bodyHtml: string): string {
  return `
    <div style="font-family:'Plus Jakarta Sans',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:580px;margin:0 auto;padding:24px;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;color:#0f172a;">
      <div style="border-bottom:1px solid #e2e8f0;padding-bottom:14px;margin-bottom:18px;display:flex;align-items:center;justify-content:space-between;">
        <div>
          <div style="font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#0f766e;">${escapeEmailHtml(badge)}</div>
          <h2 style="margin:4px 0 0;font-size:20px;font-weight:800;color:#0f172a;">${escapeEmailHtml(title)}</h2>
        </div>
      </div>
      <div style="font-size:14px;line-height:1.65;color:#334155;">
        ${bodyHtml}
      </div>
      <hr style="border:none;border-top:1px solid #e2e8f0;margin:22px 0 14px;" />
      <p style="margin:0;font-size:11px;color:#64748b;text-align:center;">
        XENON HEALTH Nepal &bull; Clinical Telemedicine &amp; Emergency Network &bull; Dispatched via ${escapeEmailHtml(getEmailRuntimeConfig().senderEmail)}
      </p>
    </div>
  `;
}

export function buildWelcomeEmailHtml(params: { fullName: string; email: string; method: 'google' | 'registration' }): string {
  const safeName = escapeEmailHtml(params.fullName || 'Patient');
  const safeEmail = escapeEmailHtml(params.email);
  const intro =
    params.method === 'google'
      ? `You signed in to XENON HEALTH using your Google account (<strong>${safeEmail}</strong>).`
      : `Welcome to XENON HEALTH! Your patient account has been created with Gmail address <strong>${safeEmail}</strong>.`;

  return buildBrandedShell(
    'Welcome to XENON HEALTH Nepal',
    'Account Activated',
    `
      <p>Namaste ${safeName},</p>
      <p>${intro}</p>
      <p>You can now run 24/7 Xenon AI clinical triage, verify Nepal Medical Council (NMC) doctors, sync Apple Health &amp; Samsung Health vitals, and coordinate specialist OPD visits.</p>
      <p style="font-size:12px;color:#64748b;">For medical emergencies in Nepal, call <strong>102</strong> immediately.</p>
    `
  );
}

export function buildGmailLinkedEmailHtml(params: { fullName: string; email: string }): string {
  const safeName = escapeEmailHtml(params.fullName || 'Patient');
  const safeEmail = escapeEmailHtml(params.email);
  return buildBrandedShell(
    'Gmail Address Linked to Your Profile',
    'Email Notification Active',
    `
      <p>Namaste ${safeName},</p>
      <p>Your email address <strong>${safeEmail}</strong> has been added and verified on your XENON HEALTH profile.</p>
      <p>Appointment confirmations, consultation reminders, and account recovery alerts will be dispatched to this inbox from <strong>${escapeEmailHtml(getEmailRuntimeConfig().senderEmail)}</strong>.</p>
      <p style="font-size:12px;color:#64748b;">If you did not make this update, please sign in and review your account security settings immediately.</p>
    `
  );
}

export function buildSecurityAlertEmailHtml(params: { fullName: string; actionType: 'login' | 'register'; timestampIso: string }): string {
  const safeName = escapeEmailHtml(params.fullName || 'Patient');
  const safeAction = params.actionType === 'register' ? 'New Account Registration' : 'Account Sign-In';
  return buildBrandedShell(
    'XENON HEALTH Security Alert',
    'Security Notice',
    `
      <p>Hello ${safeName},</p>
      <p>A <strong>${escapeEmailHtml(safeAction)}</strong> event occurred on your XENON HEALTH account at <span style="font-family:monospace;">${escapeEmailHtml(params.timestampIso)}</span>.</p>
      <p style="font-size:12px;color:#64748b;">If this was not you, sign out of active sessions and reset your password immediately.</p>
    `
  );
}

export function buildOtpRecoveryEmailHtml(params: { fullName: string; otp: string }): string {
  const safeName = escapeEmailHtml(params.fullName || 'Patient');
  const safeOtp = escapeEmailHtml(params.otp);
  return buildBrandedShell(
    'Account Recovery Verification Code',
    'One-Time Passcode',
    `
      <p>Hello ${safeName},</p>
      <p>Use this one-time 6-digit verification code to reset your XENON HEALTH password. It expires in 10 minutes.</p>
      <div style="margin:18px 0;padding:16px;background:#f1f5f9;border:1px solid #cbd5e1;border-radius:12px;text-align:center;font-size:28px;font-weight:800;letter-spacing:6px;font-family:monospace;color:#0f172a;">
        ${safeOtp}
      </div>
      <p style="font-size:12px;color:#64748b;">Never share this verification code with anyone. If you did not request a reset, you can safely ignore this message.</p>
    `
  );
}

export function buildAppointmentEmailHtml(params: {
  patientName?: string;
  doctorName: string;
  date: string;
  time: string;
  type?: string;
}): string {
  return buildBrandedShell(
    'OPD Consultation Confirmed',
    'Appointment Confirmed',
    `
      <p>Namaste ${escapeEmailHtml(params.patientName || 'Patient')},</p>
      <p>Your ${escapeEmailHtml(params.type || 'Clinical')} appointment has been scheduled:</p>
      <div style="margin:14px 0;padding:14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;">
        <div><strong>Doctor:</strong> ${escapeEmailHtml(params.doctorName)}</div>
        <div><strong>Date:</strong> ${escapeEmailHtml(params.date)}</div>
        <div><strong>Time:</strong> ${escapeEmailHtml(params.time)}</div>
      </div>
      <p style="font-size:12px;color:#64748b;">Please keep your recent vital telemetry ready before joining the consultation.</p>
    `
  );
}

export function buildAdminTestEmailHtml(params: { recipientEmail: string; triggeredBy: string; timestampIso: string }): string {
  return buildBrandedShell(
    'SMTP Email Engine Verification',
    'System Diagnostics',
    `
      <p>This diagnostic confirmation verifies that XENON HEALTH server email dispatch via <strong>${escapeEmailHtml(getEmailRuntimeConfig().senderEmail)}</strong> is operational.</p>
      <div style="margin:14px 0;padding:12px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;font-size:12px;">
        <div><strong>Recipient:</strong> ${escapeEmailHtml(params.recipientEmail)}</div>
        <div><strong>Triggered By:</strong> ${escapeEmailHtml(params.triggeredBy)}</div>
        <div><strong>Timestamp:</strong> ${escapeEmailHtml(params.timestampIso)}</div>
      </div>
    `
  );
}

export function buildEmergencyBroadcastEmailHtml(params: {
  fullName?: string;
  subject: string;
  message: string;
  timestampIso: string;
  isShutdown: boolean;
}): string {
  const safeName = escapeEmailHtml(params.fullName || 'Patient');
  const badge = params.isShutdown ? 'Urgent Platform Security Notice' : 'Service Status Update';
  const paragraphs = String(params.message || '')
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map(
      (p) =>
        `<p style="margin:0 0 12px;">${escapeEmailHtml(p).replace(/\r?\n/g, '<br />')}</p>`
    )
    .join('');

  return buildBrandedShell(
    stripEmailHeaderCrlf(params.subject),
    badge,
    `
      <p style="margin:0 0 12px;">Namaste ${safeName},</p>
      ${paragraphs}
      <div style="margin:16px 0 0;padding:12px;background:${params.isShutdown ? '#fef2f2' : '#f0fdf4'};border:1px solid ${params.isShutdown ? '#fecaca' : '#bbf7d0'};border-radius:10px;font-size:12px;color:${params.isShutdown ? '#991b1b' : '#166534'};">
        <div><strong>Issued At:</strong> ${escapeEmailHtml(params.timestampIso)}</div>
        <div><strong>Medical Emergency Helpline (Nepal):</strong> Call <strong>102</strong> for ambulance or visit the nearest hospital emergency desk.</div>
      </div>
    `
  );
}

export async function dispatchSystemEmail(params: {
  to: string;
  subject: string;
  html: string;
  category: EmailDispatchLog['category'];
  googleAccessToken?: string | null;
  onLog?: (entry: EmailDispatchLog) => void;
}): Promise<{
  success: boolean;
  dispatched: boolean;
  provider: EmailDispatchLog['provider'];
  status: EmailDispatchLog['status'];
  sender: string;
  messageId?: string;
  error?: string;
}> {
  const { senderEmail, transporter } = getTransporter();
  const cleanTo = stripEmailHeaderCrlf(params.to);
  const cleanSubject = stripEmailHeaderCrlf(params.subject);

  if (!isStrictEmail(cleanTo)) {
    return {
      success: false,
      dispatched: false,
      provider: 'queued',
      status: 'failed',
      sender: senderEmail,
      error: 'Valid recipient email address is required.'
    };
  }

  // 1. Primary path: Server SMTP via configured SMTP_USER / GMAIL_SENDER_EMAIL env var
  if (transporter) {
    try {
      const info = await transporter.sendMail({
        from: `"XENON HEALTH Nepal" <${senderEmail}>`,
        replyTo: senderEmail,
        to: cleanTo,
        subject: cleanSubject,
        html: params.html
      });

      const entry: EmailDispatchLog = {
        id: `mail_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        from: senderEmail,
        to: cleanTo,
        subject: cleanSubject,
        category: params.category,
        provider: 'smtp',
        status: 'sent',
        messageId: info.messageId
      };
      params.onLog?.(entry);

      return {
        success: true,
        dispatched: true,
        provider: 'smtp',
        status: 'sent',
        sender: senderEmail,
        messageId: info.messageId
      };
    } catch (err: any) {
      const errMsg = err?.message || 'SMTP transport error';
      const entry: EmailDispatchLog = {
        id: `mail_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: new Date().toISOString(),
        from: senderEmail,
        to: cleanTo,
        subject: cleanSubject,
        category: params.category,
        provider: 'smtp',
        status: 'failed',
        error: errMsg
      };
      params.onLog?.(entry);
      return {
        success: false,
        dispatched: false,
        provider: 'smtp',
        status: 'failed',
        sender: senderEmail,
        error: errMsg
      };
    }
  }

  // 2. Fallback: Explicit Workspace Gmail OAuth token if caller already provided one
  if (params.googleAccessToken && params.googleAccessToken.trim().length > 10) {
    try {
      const emailLines = [
        `From: "XENON HEALTH Support" <me>`,
        `To: ${cleanTo}`,
        `Subject: =?utf-8?B?${Buffer.from(cleanSubject).toString('base64')}?=`,
        'MIME-Version: 1.0',
        'Content-Type: text/html; charset=UTF-8',
        '',
        params.html
      ];
      const raw = Buffer.from(emailLines.join('\r\n'))
        .toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');

      const gmailRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${params.googleAccessToken.trim()}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ raw })
      });

      if (gmailRes.ok) {
        const gData: any = await gmailRes.json();
        const entry: EmailDispatchLog = {
          id: `mail_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          timestamp: new Date().toISOString(),
          from: senderEmail,
          to: cleanTo,
          subject: cleanSubject,
          category: params.category,
          provider: 'gmail_oauth',
          status: 'sent',
          messageId: gData.id
        };
        params.onLog?.(entry);
        return {
          success: true,
          dispatched: true,
          provider: 'gmail_oauth',
          status: 'sent',
          sender: senderEmail,
          messageId: gData.id
        };
      }
    } catch {
      // Fall through cleanly to queued state
    }
  }

  // 3. Queued/Unconfigured SMTP fallback (Never claims email was sent when SMTP_PASS is missing)
  const queuedEntry: EmailDispatchLog = {
    id: `mail_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    timestamp: new Date().toISOString(),
    from: senderEmail,
    to: cleanTo,
    subject: cleanSubject,
    category: params.category,
    provider: 'queued',
    status: 'queued_missing_smtp_pass',
    error: `SMTP_PASS not set in server environment for ${senderEmail}`
  };
  params.onLog?.(queuedEntry);

  return {
    success: false,
    dispatched: false,
    provider: 'queued',
    status: 'queued_missing_smtp_pass',
    sender: senderEmail,
    error: `Configure SMTP_PASS (Gmail App Password for ${senderEmail}) in Settings -> Secrets to deliver live Gmail messages.`
  };
}
