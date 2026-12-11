import { doc, setDoc } from 'firebase/firestore';
import { auth, firestore, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  HealthAppConnection,
  HealthAppEcosystem,
  Language,
  ParsedHealthImportPreview,
  User,
  UserVitals,
  VitalLogPoint,
} from '../types';
import { evaluateHeartRate, evaluateSpO2, VitalsEvaluation } from '../utils/vitalsEvaluator';
import { api } from './api';
import { canPersistClientPhi } from '../utils/clientVaultCrypto';

export interface BaselineVitalsContext {
  systolicBP: number;
  diastolicBP: number;
  bloodGlucose: number;
  temperature: number;
  weightKg: number;
  altitudeMeters: number;
  heartRate: number;
  spO2: number;
}

export interface AbnormalVitalsAlert {
  isAbnormal: boolean;
  severity: 'critical' | 'warning' | 'normal';
  hrEval: VitalsEvaluation;
  spO2Eval: VitalsEvaluation;
  headline: string;
  summary: string;
  triagePrompt: string;
}

interface RawHealthSample {
  timestamp: string;
  heartRate?: number;
  spO2?: number;
  deviceName: string;
  source: HealthAppEcosystem;
}

function formatDateTimeLabels(isoTimestamp: string): { dateLabel: string; timeLabel: string } {
  const d = new Date(isoTimestamp);
  const safe = isNaN(d.getTime()) ? new Date() : d;
  const month = safe.toLocaleString('en-US', { month: 'short' });
  const day = safe.getDate();
  const hours = safe.getHours();
  const mins = safe.getMinutes().toString().padStart(2, '0');
  const ampm = hours >= 12 ? 'PM' : 'AM';
  const hour12 = hours % 12 || 12;
  return {
    dateLabel: `${month} ${day}`,
    timeLabel: `${hour12}:${mins} ${ampm}`,
  };
}

function normalizeSpO2Value(val: number): number | undefined {
  if (isNaN(val) || val <= 0) return undefined;
  const pct = val <= 1.0 ? Math.round(val * 100) : Math.round(val);
  if (pct < 50 || pct > 100) return undefined;
  return pct;
}

function normalizeHeartRateValue(val: number): number | undefined {
  if (isNaN(val)) return undefined;
  const bpm = Math.round(val);
  if (bpm < 30 || bpm > 220) return undefined;
  return bpm;
}

function parseIsoTimestamp(raw: string | undefined): string {
  if (!raw) return new Date().toISOString();
  const trimmed = raw.trim();
  // Apple Health dates often look like: "2026-11-17 08:15:22 +0545"
  const appleMatch = trimmed.match(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}:\d{2}:\d{2})(?:\s+([+-]\d{4}))?/);
  if (appleMatch) {
    const tz = appleMatch[3] ? `${appleMatch[3].slice(0, 3)}:${appleMatch[3].slice(3)}` : 'Z';
    const d = new Date(`${appleMatch[1]}T${appleMatch[2]}${tz}`);
    if (!isNaN(d.getTime())) return d.toISOString();
  }
  const d = new Date(trimmed);
  return isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

function aggregateSamplesToCheckpoints(
  samples: RawHealthSample[],
  ecosystem: HealthAppEcosystem,
  baseline: BaselineVitalsContext,
  maxCheckpoints = 45
): ParsedHealthImportPreview['checkpoints'] {
  if (samples.length === 0) return [];

  const sorted = [...samples].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );

  // Bucket samples into 30-minute windows so large wearable exports stay crisp on charts
  const bucketMap = new Map<
    string,
    {
      timestamp: string;
      hrs: number[];
      spo2s: number[];
      deviceName: string;
    }
  >();

  for (const s of sorted) {
    const ms = new Date(s.timestamp).getTime();
    const bucketKey = String(Math.floor(ms / (30 * 60 * 1000)));
    const existing = bucketMap.get(bucketKey);
    if (existing) {
      existing.timestamp = s.timestamp;
      if (s.heartRate !== undefined) existing.hrs.push(s.heartRate);
      if (s.spO2 !== undefined) existing.spo2s.push(s.spO2);
      if (s.deviceName) existing.deviceName = s.deviceName;
    } else {
      bucketMap.set(bucketKey, {
        timestamp: s.timestamp,
        hrs: s.heartRate !== undefined ? [s.heartRate] : [],
        spo2s: s.spO2 !== undefined ? [s.spO2] : [],
        deviceName: s.deviceName,
      });
    }
  }

  const buckets = Array.from(bucketMap.values()).slice(-maxCheckpoints);
  const ecosystemLabel = ecosystem === 'apple_health' ? 'Apple Health' : 'Samsung Health';

  let runningHr = baseline.heartRate || 74;
  let runningSpO2 = baseline.spO2 || 98;

  return buckets.map((b, idx) => {
    const hr =
      b.hrs.length > 0
        ? b.hrs[b.hrs.length - 1]
        : runningHr;
    const spo2 =
      b.spo2s.length > 0
        ? b.spo2s[b.spo2s.length - 1]
        : runningSpO2;

    runningHr = hr;
    runningSpO2 = spo2;

    const { dateLabel, timeLabel } = formatDateTimeLabels(b.timestamp);
    const tsMs = new Date(b.timestamp).getTime();

    return {
      id: `${ecosystem}_${tsMs}_${idx}`,
      timestamp: b.timestamp,
      dateLabel,
      timeLabel,
      heartRate: hr,
      spO2: spo2,
      systolicBP: baseline.systolicBP || 120,
      diastolicBP: baseline.diastolicBP || 80,
      bloodGlucose: baseline.bloodGlucose || 95,
      temperature: baseline.temperature || 98.4,
      weightKg: baseline.weightKg || 68,
      altitudeMeters: baseline.altitudeMeters || 1400,
      source: ecosystem,
      deviceName: b.deviceName,
      notes: `Synced from ${ecosystemLabel} (${b.deviceName})`,
    };
  });
}

function buildPreviewFromSamples(
  ecosystem: HealthAppEcosystem,
  fileName: string,
  totalRecordsScanned: number,
  samples: RawHealthSample[],
  baseline: BaselineVitalsContext
): ParsedHealthImportPreview {
  const hrValues = samples.map((s) => s.heartRate).filter((v): v is number => v !== undefined);
  const spo2Values = samples.map((s) => s.spO2).filter((v): v is number => v !== undefined);
  const devices = Array.from(new Set(samples.map((s) => s.deviceName).filter(Boolean)));
  const checkpoints = aggregateSamplesToCheckpoints(samples, ecosystem, baseline);

  const sortedByTime = [...samples].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );

  const latestHrSample = [...sortedByTime].reverse().find((s) => s.heartRate !== undefined);
  const latestSpO2Sample = [...sortedByTime].reverse().find((s) => s.spO2 !== undefined);

  return {
    ecosystem,
    fileName,
    totalRecordsScanned,
    heartRateSamplesCount: hrValues.length,
    spO2SamplesCount: spo2Values.length,
    checkpoints,
    latestHeartRate: latestHrSample?.heartRate,
    latestSpO2: latestSpO2Sample?.spO2,
    minHeartRate: hrValues.length ? Math.min(...hrValues) : undefined,
    maxHeartRate: hrValues.length ? Math.max(...hrValues) : undefined,
    minSpO2: spo2Values.length ? Math.min(...spo2Values) : undefined,
    maxSpO2: spo2Values.length ? Math.max(...spo2Values) : undefined,
    detectedDevices: devices.length > 0 ? devices : [ecosystem === 'apple_health' ? 'Apple Watch' : 'Samsung Galaxy Ring'],
    dateRange:
      sortedByTime.length > 0
        ? {
            start: sortedByTime[0].timestamp,
            end: sortedByTime[sortedByTime.length - 1].timestamp,
          }
        : undefined,
  };
}

function extractXmlAttr(tag: string, attrName: string): string | undefined {
  const match = tag.match(new RegExp(`${attrName}=["']([^"']*)["']`, 'i'));
  return match ? match[1] : undefined;
}

function extractAppleDeviceName(sourceName?: string, deviceAttr?: string): string {
  if (deviceAttr) {
    const modelMatch = deviceAttr.match(/name:([^,>]+)/i) || deviceAttr.match(/model:([^,>]+)/i);
    if (modelMatch && modelMatch[1]) return modelMatch[1].trim();
  }
  if (sourceName && sourceName.trim()) return sourceName.trim();
  return 'Apple Watch / iPhone Health';
}

/**
 * Chunked streaming Apple Health export parser (handles multi-MB export.xml & JSON without blocking UI)
 */
export async function parseAppleHealthFile(
  file: File,
  baseline: BaselineVitalsContext,
  onProgress?: (percent: number) => void
): Promise<ParsedHealthImportPreview> {
  const lowerName = file.name.toLowerCase();

  if (lowerName.endsWith('.json')) {
    const text = await file.text();
    onProgress?.(100);
    return parseHealthJsonText(text, 'apple_health', file.name, baseline);
  }

  // Stream export.xml in 512KB chunks
  const CHUNK_SIZE = 512 * 1024;
  const totalSize = file.size;
  let offset = 0;
  let carry = '';
  let totalRecordsScanned = 0;
  const samples: RawHealthSample[] = [];
  const recordRegex = /<Record\b[^>]*>/gi;

  while (offset < totalSize) {
    const end = Math.min(offset + CHUNK_SIZE, totalSize);
    const chunkText = await file.slice(offset, end).text();
    const combined = carry + chunkText;

    const lastBracket = combined.lastIndexOf('>');
    const processable = lastBracket >= 0 && end < totalSize ? combined.slice(0, lastBracket + 1) : combined;
    carry = lastBracket >= 0 && end < totalSize ? combined.slice(lastBracket + 1) : '';

    let match: RegExpExecArray | null;
    recordRegex.lastIndex = 0;
    while ((match = recordRegex.exec(processable)) !== null) {
      totalRecordsScanned++;
      const tag = match[0];
      const type = extractXmlAttr(tag, 'type');
      if (!type) continue;

      const isHR =
        type === 'HKQuantityTypeIdentifierHeartRate' ||
        type === 'HKQuantityTypeIdentifierRestingHeartRate';
      const isSpO2 = type === 'HKQuantityTypeIdentifierOxygenSaturation';

      if (!isHR && !isSpO2) continue;

      const valRaw = Number(extractXmlAttr(tag, 'value'));
      const timestamp = parseIsoTimestamp(
        extractXmlAttr(tag, 'startDate') || extractXmlAttr(tag, 'creationDate') || extractXmlAttr(tag, 'endDate')
      );
      const deviceName = extractAppleDeviceName(
        extractXmlAttr(tag, 'sourceName'),
        extractXmlAttr(tag, 'device')
      );

      if (isHR) {
        const hr = normalizeHeartRateValue(valRaw);
        if (hr !== undefined) {
          samples.push({ timestamp, heartRate: hr, deviceName, source: 'apple_health' });
        }
      } else if (isSpO2) {
        const spo2 = normalizeSpO2Value(valRaw);
        if (spo2 !== undefined) {
          samples.push({ timestamp, spO2: spo2, deviceName, source: 'apple_health' });
        }
      }
    }

    offset = end;
    onProgress?.(Math.round((offset / Math.max(1, totalSize)) * 100));
    await new Promise((r) => setTimeout(r, 0));
  }

  return buildPreviewFromSamples('apple_health', file.name, totalRecordsScanned, samples, baseline);
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

/**
 * Samsung Health CSV / JSON export parser (supports Galaxy Ring, Galaxy Watch, Health Connect JSON)
 */
export async function parseSamsungHealthFile(
  file: File,
  baseline: BaselineVitalsContext,
  onProgress?: (percent: number) => void
): Promise<ParsedHealthImportPreview> {
  const text = await file.text();
  onProgress?.(60);

  const lowerName = file.name.toLowerCase();
  const trimmed = text.trim();

  if (lowerName.endsWith('.json') || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    const preview = parseHealthJsonText(trimmed, 'samsung_health', file.name, baseline);
    onProgress?.(100);
    return preview;
  }

  // Parse CSV (handling Samsung Health's optional metadata first row: "com.samsung.health...,...")
  const lines = trimmed.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    onProgress?.(100);
    return buildPreviewFromSamples('samsung_health', file.name, 0, [], baseline);
  }

  let headerIdx = 0;
  if (lines[0].toLowerCase().startsWith('com.samsung.') && lines.length > 2) {
    headerIdx = 1;
  }

  const headers = parseCsvLine(lines[headerIdx]).map((h) => h.toLowerCase());
  const findCol = (candidates: string[]) =>
    headers.findIndex((h) => candidates.some((c) => h === c || h.endsWith(`.${c}`) || h.includes(c)));

  const hrCol = findCol(['heart_rate', 'bpm', 'pulse', 'heartrate']);
  const spo2Col = findCol(['spo2', 'oxygen_saturation', 'sp_o2', 'oxygen']);
  const timeCol = findCol(['start_time', 'create_time', 'update_time', 'timestamp', 'date', 'time']);
  const deviceCol = findCol(['device_name', 'device', 'model', 'source', 'comment', 'deviceuuid']);

  const samples: RawHealthSample[] = [];
  let scanned = 0;

  for (let i = headerIdx + 1; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    if (cols.length < 2) continue;
    scanned++;

    const hrRaw = hrCol >= 0 ? Number(cols[hrCol]) : NaN;
    const spo2Raw = spo2Col >= 0 ? Number(cols[spo2Col]) : NaN;
    const hr = normalizeHeartRateValue(hrRaw);
    const spo2 = normalizeSpO2Value(spo2Raw);

    if (hr === undefined && spo2 === undefined) continue;

    const timestamp = parseIsoTimestamp(timeCol >= 0 ? cols[timeCol] : undefined);
    const rawDev = deviceCol >= 0 ? cols[deviceCol] : '';
    const deviceName =
      rawDev && !/^[a-f0-9-]{16,}$/i.test(rawDev)
        ? rawDev
        : lowerName.includes('ring')
        ? 'Samsung Galaxy Ring'
        : 'Samsung Health / Galaxy Wearable';

    samples.push({
      timestamp,
      heartRate: hr,
      spO2: spo2,
      deviceName,
      source: 'samsung_health',
    });
  }

  onProgress?.(100);
  return buildPreviewFromSamples('samsung_health', file.name, scanned, samples, baseline);
}

export function parseHealthJsonText(
  jsonText: string,
  ecosystem: HealthAppEcosystem,
  fileName: string,
  baseline: BaselineVitalsContext
): ParsedHealthImportPreview {
  const parsed = JSON.parse(jsonText);
  const samples: RawHealthSample[] = [];
  let scanned = 0;

  const defaultDevice =
    ecosystem === 'apple_health' ? 'Apple Watch / Apple Health' : 'Samsung Galaxy Ring / Samsung Health';

  const ingestRecord = (rec: any, fallbackMetricType?: string) => {
    if (!rec || typeof rec !== 'object') return;
    scanned++;

    const timestamp = parseIsoTimestamp(
      rec.timestamp || rec.date || rec.startDate || rec.startTime || rec.start_time || rec.time
    );
    const deviceName = String(
      rec.deviceName || rec.device || rec.sourceName || rec.source || rec.metadata?.device?.model || defaultDevice
    ).slice(0, 120);

    // Health Auto Export or generic metric entry ({ type/name, qty/value })
    const metricType = String(rec.type || rec.name || fallbackMetricType || '').toLowerCase();
    const numericVal = rec.qty ?? rec.value ?? rec.avg ?? rec.beatsPerMinute ?? rec.percentage;

    if (metricType.includes('heart') || metricType.includes('bpm') || metricType.includes('pulse')) {
      const hr = normalizeHeartRateValue(Number(numericVal));
      if (hr !== undefined) {
        samples.push({ timestamp, heartRate: hr, deviceName, source: ecosystem });
      }
      return;
    }
    if (metricType.includes('oxygen') || metricType.includes('spo2')) {
      const spo2 = normalizeSpO2Value(Number(numericVal));
      if (spo2 !== undefined) {
        samples.push({ timestamp, spO2: spo2, deviceName, source: ecosystem });
      }
      return;
    }

    // Flat telemetry payload ({ heartRate, spO2, bpm, ... })
    const hr = normalizeHeartRateValue(Number(rec.heartRate ?? rec.heart_rate ?? rec.bpm ?? rec.pulse));
    const spo2 = normalizeSpO2Value(Number(rec.spO2 ?? rec.spo2 ?? rec.sp_o2 ?? rec.oxygenSaturation ?? rec.oxygen_saturation));

    if (hr !== undefined || spo2 !== undefined) {
      samples.push({ timestamp, heartRate: hr, spO2: spo2, deviceName, source: ecosystem });
    }

    // Android Health Connect HeartRateRecord samples[]
    if (Array.isArray(rec.samples)) {
      rec.samples.forEach((sub: any) => ingestRecord(sub, fallbackMetricType || 'heart_rate'));
    }
  };

  if (Array.isArray(parsed)) {
    parsed.forEach((item) => ingestRecord(item));
  } else if (parsed && typeof parsed === 'object') {
    if (Array.isArray(parsed.data?.metrics)) {
      for (const m of parsed.data.metrics) {
        if (Array.isArray(m.data)) {
          m.data.forEach((pt: any) => ingestRecord(pt, m.name));
        }
      }
    } else if (Array.isArray(parsed.records)) {
      parsed.records.forEach((r: any) => ingestRecord(r));
    } else if (Array.isArray(parsed.samples)) {
      parsed.samples.forEach((s: any) => ingestRecord(s));
    } else {
      ingestRecord(parsed);
    }
  }

  return buildPreviewFromSamples(ecosystem, fileName, scanned, samples, baseline);
}

export function getBaselineContextFromLogs(logs: VitalLogPoint[], user?: User | null): BaselineVitalsContext {
  const latest = logs.length > 0 ? logs[logs.length - 1] : null;
  const parsedBp = user?.vitals?.bp?.split('/') || [];
  return {
    systolicBP: latest?.systolicBP || Number(parsedBp[0]) || 120,
    diastolicBP: latest?.diastolicBP || Number(parsedBp[1]) || 80,
    bloodGlucose: latest?.bloodGlucose || parseFloat(user?.vitals?.blood_sugar || '') || 95,
    temperature: latest?.temperature || parseFloat(user?.vitals?.temperature || '') || 98.4,
    weightKg: latest?.weightKg || parseFloat(user?.vitals?.weight_kg || '') || 68,
    altitudeMeters: latest?.altitudeMeters || 1400,
    heartRate: latest?.heartRate || parseFloat(user?.vitals?.heart_rate || '') || 74,
    spO2: latest?.spO2 || parseFloat(user?.vitals?.sp_o2 || '') || 98,
  };
}

export function getHealthConnections(userId: string): Record<HealthAppEcosystem, HealthAppConnection> {
  const defaults: Record<HealthAppEcosystem, HealthAppConnection> = {
    apple_health: {
      ecosystem: 'apple_health',
      connected: false,
      deviceModel: 'Apple Watch / iPhone Health',
      lastSyncedAt: null,
      importedCount: 0,
      syncMethod: 'export_file',
    },
    samsung_health: {
      ecosystem: 'samsung_health',
      connected: false,
      deviceModel: 'Samsung Galaxy Ring / Galaxy Watch',
      lastSyncedAt: null,
      importedCount: 0,
      syncMethod: 'export_file',
    },
  };

  try {
    const raw = localStorage.getItem(`xenon_health_connections_${userId}`);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        apple_health: { ...defaults.apple_health, ...(parsed.apple_health || {}) },
        samsung_health: { ...defaults.samsung_health, ...(parsed.samsung_health || {}) },
      };
    }
  } catch {}

  return defaults;
}

async function persistToFirestoreIfSignedIn(
  checkpoints: VitalLogPoint[],
  connection: HealthAppConnection
) {
  const firebaseUser = auth?.currentUser;
  if (!firebaseUser) return;

  const uid = firebaseUser.uid;
  const connPath = `users/${uid}/health_connections/${connection.ecosystem}`;
  try {
    await setDoc(doc(firestore, connPath), {
      ecosystem: connection.ecosystem,
      userId: uid,
      connected: connection.connected,
      deviceModel: connection.deviceModel.slice(0, 120),
      lastSyncedAt: connection.lastSyncedAt || new Date().toISOString(),
      importedCount: connection.importedCount,
      ...(connection.latestHeartRate !== undefined ? { latestHeartRate: connection.latestHeartRate } : {}),
      ...(connection.latestSpO2 !== undefined ? { latestSpO2: connection.latestSpO2 } : {}),
      syncMethod: connection.syncMethod,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, connPath);
  }

  // Persist up to the 10 most recent synced checkpoints cleanly within blueprint constraints
  const recentCheckpoints = checkpoints.slice(-10);
  for (const pt of recentCheckpoints) {
    const cleanId = pt.id.replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 120);
    const logPath = `users/${uid}/vitals_logs/${cleanId}`;
    try {
      await setDoc(doc(firestore, logPath), {
        id: cleanId,
        userId: uid,
        timestamp: pt.timestamp,
        dateLabel: pt.dateLabel,
        timeLabel: pt.timeLabel,
        heartRate: pt.heartRate,
        spO2: pt.spO2,
        systolicBP: pt.systolicBP,
        diastolicBP: pt.diastolicBP,
        bloodGlucose: pt.bloodGlucose,
        temperature: pt.temperature,
        ...(pt.weightKg !== undefined ? { weightKg: pt.weightKg } : {}),
        ...(pt.altitudeMeters !== undefined ? { altitudeMeters: pt.altitudeMeters } : {}),
        source: pt.source || connection.ecosystem,
        deviceName: (pt.deviceName || connection.deviceModel).slice(0, 120),
        notes: (pt.notes || '').slice(0, 500),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, logPath);
    }
  }
}

export async function commitSyncedVitals(params: {
  userId: string;
  currentUser: User | null;
  ecosystem: HealthAppEcosystem;
  checkpoints: VitalLogPoint[];
  deviceModel: string;
  syncMethod: 'export_file' | 'mobile_bridge';
  onUpdateUserVitals?: (vitals: UserVitals) => void;
}): Promise<{
  mergedLogs: VitalLogPoint[];
  latestLog: VitalLogPoint;
  updatedVitals: UserVitals;
  connection: HealthAppConnection;
}> {
  const { userId, currentUser, ecosystem, checkpoints, deviceModel, syncMethod, onUpdateUserVitals } = params;

  let existingLogs: VitalLogPoint[] = [];
  if (canPersistClientPhi()) {
    try {
      const saved = localStorage.getItem(`telemed_vitals_logs_${userId}`);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) existingLogs = parsed;
      }
    } catch {}
  }

  const map = new Map<string, VitalLogPoint>();
  for (const l of existingLogs) {
    map.set(l.id, l);
  }
  for (const c of checkpoints) {
    map.set(c.id, c);
  }

  const mergedLogs = Array.from(map.values()).sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
  );

  if (canPersistClientPhi()) {
    try {
      localStorage.setItem(`telemed_vitals_logs_${userId}`, JSON.stringify(mergedLogs));
    } catch {}
  }

  const latestLog = mergedLogs[mergedLogs.length - 1];
  const prevConns = getHealthConnections(userId);
  const latestImported = checkpoints[checkpoints.length - 1] || latestLog;

  const updatedConnection: HealthAppConnection = {
    ecosystem,
    connected: true,
    deviceModel: deviceModel || prevConns[ecosystem].deviceModel,
    lastSyncedAt: new Date().toISOString(),
    importedCount: prevConns[ecosystem].importedCount + checkpoints.length,
    latestHeartRate: latestImported.heartRate,
    latestSpO2: latestImported.spO2,
    syncMethod,
  };

  const nextConns = {
    ...prevConns,
    [ecosystem]: updatedConnection,
  };
  if (canPersistClientPhi()) {
    try {
      localStorage.setItem(`xenon_health_connections_${userId}`, JSON.stringify(nextConns));
    } catch {}
  }

  const updatedVitals: UserVitals = {
    ...(currentUser?.vitals || {}),
    bp: `${latestLog.systolicBP}/${latestLog.diastolicBP}`,
    sp_o2: `${latestLog.spO2}%`,
    heart_rate: `${latestLog.heartRate} bpm`,
    blood_sugar: `${latestLog.bloodGlucose} mg/dL`,
    weight_kg: latestLog.weightKg ? `${latestLog.weightKg}` : currentUser?.vitals?.weight_kg || '68',
    temperature: `${latestLog.temperature} °F`,
    last_updated: latestLog.timestamp,
    heart_rate_source: latestLog.source || ecosystem,
    heart_rate_device: latestLog.deviceName || deviceModel,
    spo2_source: latestLog.source || ecosystem,
    spo2_device: latestLog.deviceName || deviceModel,
  };

  if (onUpdateUserVitals) {
    onUpdateUserVitals(updatedVitals);
  }

  if (currentUser && canPersistClientPhi()) {
    try {
      const safeUser: Record<string, any> = { ...currentUser, vitals: updatedVitals };
      delete safeUser.password;
      delete safeUser.password_hash;
      delete safeUser.password_salt;
      delete safeUser.pin;
      delete safeUser.pin_hash;
      delete safeUser.pin_salt;
      delete safeUser.sync_key;
      localStorage.setItem('telemed_current_user', JSON.stringify(safeUser));
    } catch {}
  }

  // Push to Express backend when an authenticated session is active
  if (api.getAuthToken()) {
    try {
      await api.saveVitals(userId, mergedLogs);
    } catch {}
  }

  // Persist to Firestore if Firebase Auth session is active
  try {
    await persistToFirestoreIfSignedIn(checkpoints, updatedConnection);
  } catch (fsErr) {
    console.warn('Firestore telemetry sync notice:', fsErr);
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('xenon-vitals-updated', {
        detail: {
          vitals: updatedVitals,
          logPoint: latestLog,
          connection: updatedConnection,
        },
      })
    );
  }

  return {
    mergedLogs,
    latestLog,
    updatedVitals,
    connection: updatedConnection,
  };
}

export async function fetchPendingMobileSync(params: {
  userId: string;
  currentUser: User | null;
  onUpdateUserVitals?: (vitals: UserVitals) => void;
}): Promise<{ newCount: number; latestLog?: VitalLogPoint }> {
  const { userId, currentUser, onUpdateUserVitals } = params;
  const syncRes = await api.getHealthSync(userId);
  if (!syncRes.success) {
    throw new Error(syncRes.error || 'Unable to reach mobile health sync service.');
  }
  const readings: VitalLogPoint[] = Array.isArray(syncRes.readings) ? syncRes.readings : [];

  if (readings.length === 0) {
    return { newCount: 0 };
  }

  let existingLogs: VitalLogPoint[] = [];
  if (canPersistClientPhi()) {
    try {
      const saved = localStorage.getItem(`telemed_vitals_logs_${userId}`);
      if (saved) existingLogs = JSON.parse(saved);
    } catch {}
  }

  const existingIds = new Set(existingLogs.map((l) => l.id));
  const brandNew = readings.filter((r) => !existingIds.has(r.id));

  if (brandNew.length === 0) {
    return { newCount: 0, latestLog: existingLogs[existingLogs.length - 1] };
  }

  const lastReading = brandNew[brandNew.length - 1];
  const ecosystem: HealthAppEcosystem =
    lastReading.source === 'samsung_health' ? 'samsung_health' : 'apple_health';

  const committed = await commitSyncedVitals({
    userId,
    currentUser,
    ecosystem,
    checkpoints: brandNew,
    deviceModel: lastReading.deviceName || (ecosystem === 'apple_health' ? 'Apple Watch' : 'Samsung Galaxy Ring'),
    syncMethod: 'mobile_bridge',
    onUpdateUserVitals,
  });

  return {
    newCount: brandNew.length,
    latestLog: committed.latestLog,
  };
}

export function evaluateHealthAppAlert(params: {
  heartRate: number;
  spO2: number;
  altitudeMeters?: number;
  source?: string;
  deviceName?: string;
  district?: string;
  language: Language;
}): AbnormalVitalsAlert {
  const {
    heartRate,
    spO2,
    altitudeMeters = 1400,
    source = 'apple_health',
    deviceName = 'Wearable Health App',
    district = 'Kathmandu, Nepal',
    language,
  } = params;

  const hrEval = evaluateHeartRate(heartRate);
  const spO2Eval = evaluateSpO2(spO2, altitudeMeters);

  const hrAbnormal = hrEval.status === 'critical' || hrEval.status === 'warning';
  const spO2Abnormal = spO2Eval.status === 'critical' || spO2Eval.status === 'warning';
  const isAbnormal = hrAbnormal || spO2Abnormal;

  const severity: 'critical' | 'warning' | 'normal' =
    hrEval.status === 'critical' || spO2Eval.status === 'critical'
      ? 'critical'
      : isAbnormal
      ? 'warning'
      : 'normal';

  const sourceTitle =
    source === 'samsung_health'
      ? 'Samsung Health'
      : source === 'apple_health'
      ? 'Apple Health'
      : 'Health Tracker';

  const issues: string[] = [];
  if (hrAbnormal) issues.push(`${hrEval.label} (${heartRate} bpm)`);
  if (spO2Abnormal) issues.push(`${spO2Eval.label} (${spO2}%)`);

  const headline = isAbnormal
    ? language === 'np'
      ? `असामान्य मुटु वा अक्सिजन संकेत: ${issues.join(' · ')}`
      : `Abnormal Wearable Reading: ${issues.join(' · ')}`
    : language === 'np'
    ? 'मुटु र अक्सिजन स्तर सामान्य दायरामा छ'
    : 'Heart Rate & Blood Oxygen Within Safe Range';

  const summary = isAbnormal
    ? language === 'np'
      ? `${sourceTitle} (${deviceName}) बाट प्राप्त मान अनुसार तत्काल क्लिनिकल मूल्याङ्कन सिफारिस गरिन्छ।`
      : `Detected via ${sourceTitle} (${deviceName}) at ~${altitudeMeters}m elevation. Clinical triage review recommended.`
    : `${sourceTitle} · ${deviceName}`;

  const triagePrompt =
    language === 'np'
      ? `मेरो ${sourceTitle} (${deviceName}) बाट सिंक भएको भाइटल रिडिङ असामान्य देखिएको छ: मुटुको चाल (Heart Rate) ${heartRate} bpm र रगतमा अक्सिजन (SpO2) ${spO2}% छ। स्थान: ${district} (उचाइ ~${altitudeMeters} मिटर)। कृपया तत्काल प्राथमिक मूल्याङ्कन, जोखिम संकेत र उपयुक्त अस्पताल/डाक्टर परामर्श दिनुहोस्।`
      : `Abnormal vitals alert from my ${sourceTitle} (${deviceName}): Heart Rate is ${heartRate} bpm (${hrEval.label}) and Blood Oxygen (SpO2) is ${spO2}% (${spO2Eval.label}). Location: ${district} (~${altitudeMeters}m altitude). Please evaluate clinical urgency, immediate next steps, red flags, and whether I should consult a specialist or emergency hospital.`;

  return {
    isAbnormal,
    severity,
    hrEval,
    spO2Eval,
    headline,
    summary,
    triagePrompt,
  };
}
