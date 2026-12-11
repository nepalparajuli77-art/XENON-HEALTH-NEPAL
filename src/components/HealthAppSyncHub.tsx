import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  HeartPulse,
  Droplets,
  Upload,
  Smartphone,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Sparkles,
  Copy,
  Check,
  ArrowRight,
  Watch,
  X,
  FileCode2,
  Trash2,
} from 'lucide-react';
import {
  HealthAppConnection,
  HealthAppEcosystem,
  Language,
  ParsedHealthImportPreview,
  User,
  UserVitals,
  VitalLogPoint,
} from '../types';
import {
  commitSyncedVitals,
  evaluateHealthAppAlert,
  fetchPendingMobileSync,
  getBaselineContextFromLogs,
  getHealthConnections,
  parseAppleHealthFile,
  parseHealthJsonText,
  parseSamsungHealthFile,
} from '../services/healthAppSyncService';
import { triggerHaptic } from '../utils/haptics';
import { api } from '../services/api';
import { canPersistClientPhi } from '../utils/clientVaultCrypto';

interface HealthAppSyncHubProps {
  currentUser: User | null;
  language: Language;
  variant?: 'dashboard' | 'full';
  onNavigateToVitals?: () => void;
  onConsultXenonAi?: (prompt: string) => void;
  onUpdateUserVitals?: (vitals: UserVitals) => void;
  onVitalsSynced?: (logs: VitalLogPoint[]) => void;
}

function formatSyncTimestamp(iso: string | null | undefined): string {
  if (!iso) return 'Not synced yet';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return 'Recently';
  return d.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function getSourceDisplayName(source?: string): string {
  if (source === 'apple_health') return 'Apple Health';
  if (source === 'samsung_health') return 'Samsung Health';
  return 'Manual Entry';
}

function getStatusGlyphAndColor(status: 'normal' | 'warning' | 'critical' | 'low'): {
  glyph: string;
  textClass: string;
} {
  if (status === 'critical') {
    return { glyph: '✖', textClass: 'text-rose-700 dark:text-rose-400' };
  }
  if (status === 'warning') {
    return { glyph: '▲', textClass: 'text-amber-700 dark:text-amber-400' };
  }
  if (status === 'low') {
    return { glyph: '▼', textClass: 'text-sky-700 dark:text-sky-400' };
  }
  return { glyph: '●', textClass: 'text-emerald-700 dark:text-emerald-400' };
}

export const HealthAppSyncHub: React.FC<HealthAppSyncHubProps> = ({
  currentUser,
  language,
  variant = 'dashboard',
  onNavigateToVitals,
  onConsultXenonAi,
  onUpdateUserVitals,
  onVitalsSynced,
}) => {
  const userId = currentUser?.id || 'usr_nepal';

  const [logs, setLogs] = useState<VitalLogPoint[]>(() => {
    if (canPersistClientPhi()) {
      try {
        const saved = localStorage.getItem(`telemed_vitals_logs_${userId}`);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) return parsed;
        }
      } catch {}
    }
    return [];
  });

  const [connections, setConnections] = useState<Record<HealthAppEcosystem, HealthAppConnection>>(() =>
    getHealthConnections(userId)
  );

  // Sync drawer on dashboard or active mode on full view
  const [drawerEcosystem, setDrawerEcosystem] = useState<HealthAppEcosystem | null>(null);
  const [appleMode, setAppleMode] = useState<'file' | 'bridge'>('file');
  const [samsungMode, setSamsungMode] = useState<'file' | 'bridge'>('file');

  // Parsing & upload states per ecosystem
  const [parsingEco, setParsingEco] = useState<HealthAppEcosystem | null>(null);
  const [parseProgress, setParseProgress] = useState<number>(0);
  const [previews, setPreviews] = useState<Partial<Record<HealthAppEcosystem, ParsedHealthImportPreview>>>({});
  const [jsonDrafts, setJsonDrafts] = useState<Record<HealthAppEcosystem, string>>({
    apple_health: '',
    samsung_health: '',
  });
  const [committingEco, setCommittingEco] = useState<HealthAppEcosystem | null>(null);
  const [checkingBridge, setCheckingBridge] = useState(false);
  const [syncKey, setSyncKey] = useState<string | null>(null);
  const [rotatingSyncKey, setRotatingSyncKey] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  const appleFileInputRef = useRef<HTMLInputElement>(null);
  const samsungFileInputRef = useRef<HTMLInputElement>(null);

  const reloadLocalState = () => {
    if (canPersistClientPhi()) {
      try {
        const saved = localStorage.getItem(`telemed_vitals_logs_${userId}`);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) setLogs(parsed);
        }
      } catch {}
    }
    setConnections(getHealthConnections(userId));
  };

  useEffect(() => {
    reloadLocalState();

    let cancelled = false;
    if (api.getAuthToken()) {
      api.getSyncKey(userId).then((res) => {
        if (!cancelled && res.success && res.syncKey) {
          setSyncKey(res.syncKey);
        }
      });

      // Quietly pull any queued companion sync readings sent from phone shortcuts/Health Connect
      fetchPendingMobileSync({
        userId,
        currentUser,
        onUpdateUserVitals,
      })
        .then((res) => {
          if (!cancelled && res.newCount > 0) {
            reloadLocalState();
            if (canPersistClientPhi()) {
              const saved = localStorage.getItem(`telemed_vitals_logs_${userId}`);
              if (saved && onVitalsSynced) {
                onVitalsSynced(JSON.parse(saved));
              }
            }
            setFeedback({
              type: 'success',
              text:
                language === 'np'
                  ? `मोबाइल हेल्थ एपबाट ${res.newCount} नयाँ रिडिङ सिंक भयो।`
                  : `Synced ${res.newCount} new reading${res.newCount > 1 ? 's' : ''} from mobile health bridge.`,
            });
          }
        })
        .catch(() => {});
    } else {
      setSyncKey(null);
    }

    const handleExternalUpdate = () => {
      reloadLocalState();
    };
    const handleSharedChange = () => {
      if (!canPersistClientPhi()) {
        setLogs([]);
      }
    };
    window.addEventListener('xenon-vitals-updated', handleExternalUpdate);
    window.addEventListener('xenon-shared-device-changed', handleSharedChange);
    return () => {
      cancelled = true;
      window.removeEventListener('xenon-vitals-updated', handleExternalUpdate);
      window.removeEventListener('xenon-shared-device-changed', handleSharedChange);
    };
  }, [userId, currentUser?.id]);

  const showStatusFeedback = (type: 'success' | 'error' | 'info', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => {
      setFeedback((curr) => (curr?.text === text ? null : curr));
    }, 5000);
  };

  // Resolve latest real HR and SpO2 from logs or user profile vitals
  const latestTelemetry = useMemo(() => {
    const latestLog = logs.length > 0 ? logs[logs.length - 1] : null;
    const hrFromProfile = parseInt(String(currentUser?.vitals?.heart_rate || ''), 10);
    const spO2FromProfile = parseInt(String(currentUser?.vitals?.sp_o2 || ''), 10);

    const heartRate = latestLog?.heartRate ?? (!isNaN(hrFromProfile) ? hrFromProfile : 74);
    const spO2 = latestLog?.spO2 ?? (!isNaN(spO2FromProfile) ? spO2FromProfile : 98);
    const altitudeMeters = latestLog?.altitudeMeters ?? 1400;
    const source = latestLog?.source || currentUser?.vitals?.heart_rate_source || 'manual';
    const deviceName =
      latestLog?.deviceName ||
      currentUser?.vitals?.heart_rate_device ||
      (source === 'apple_health'
        ? 'Apple Watch / iPhone Health'
        : source === 'samsung_health'
        ? 'Samsung Galaxy Ring / Watch'
        : 'Manual Entry');
    const timestamp = latestLog?.timestamp || currentUser?.vitals?.last_updated || null;

    return {
      heartRate,
      spO2,
      altitudeMeters,
      source,
      deviceName,
      timestamp,
      hasRealSync:
        source === 'apple_health' ||
        source === 'samsung_health' ||
        connections.apple_health.connected ||
        connections.samsung_health.connected,
    };
  }, [logs, currentUser, connections]);

  const clinicalAlert = useMemo(() => {
    return evaluateHealthAppAlert({
      heartRate: latestTelemetry.heartRate,
      spO2: latestTelemetry.spO2,
      altitudeMeters: latestTelemetry.altitudeMeters,
      source: latestTelemetry.source,
      deviceName: latestTelemetry.deviceName,
      district: currentUser?.district || 'Kathmandu, Nepal',
      language,
    });
  }, [latestTelemetry, currentUser?.district, language]);

  const baseline = useMemo(() => getBaselineContextFromLogs(logs, currentUser), [logs, currentUser]);

  const bridgeEndpoint =
    typeof window !== 'undefined' ? `${window.location.origin}/api/vitals/health-sync` : '/api/vitals/health-sync';

  const getSamplePayload = (eco: HealthAppEcosystem) => {
    if (eco === 'apple_health') {
      return JSON.stringify(
        {
          userId,
          source: 'apple_health',
          deviceName: 'Apple Watch Series 10',
          heartRate: 76,
          oxygenSaturation: 0.98,
          timestamp: new Date().toISOString(),
        },
        null,
        2
      );
    }
    return JSON.stringify(
      {
        userId,
        source: 'samsung_health',
        deviceName: 'Samsung Galaxy Ring',
        heartRate: 74,
        spO2: 98,
        timestamp: new Date().toISOString(),
      },
      null,
      2
    );
  };

  const handleCopy = (key: string, value: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(value).then(() => {
        setCopiedKey(key);
        triggerHaptic('light');
        setTimeout(() => setCopiedKey(null), 2000);
      });
    }
  };

  const handleFileImport = async (eco: HealthAppEcosystem, file: File | undefined) => {
    if (!file) return;
    setParsingEco(eco);
    setParseProgress(5);
    triggerHaptic('light');

    try {
      const preview =
        eco === 'apple_health'
          ? await parseAppleHealthFile(file, baseline, (pct) => setParseProgress(pct))
          : await parseSamsungHealthFile(file, baseline, (pct) => setParseProgress(pct));

      if (preview.checkpoints.length === 0) {
        showStatusFeedback(
          'error',
          eco === 'apple_health'
            ? 'No Heart Rate or Oxygen Saturation records found in this Apple Health file. Ensure it is export.xml or Health JSON.'
            : 'No Heart Rate or SpO2 rows found in this Samsung Health file. Export tracker CSV or Health Connect JSON.'
        );
      } else {
        setPreviews((prev) => ({ ...prev, [eco]: preview }));
        triggerHaptic('success');
      }
    } catch (err: any) {
      showStatusFeedback('error', err?.message || 'Unable to parse health export file.');
    } finally {
      setParsingEco(null);
      setParseProgress(0);
    }
  };

  const handleParseJsonDraft = (eco: HealthAppEcosystem) => {
    const raw = jsonDrafts[eco].trim();
    if (!raw) {
      showStatusFeedback('error', 'Paste JSON telemetry exported from Apple Health or Samsung Health first.');
      return;
    }
    try {
      const preview = parseHealthJsonText(
        raw,
        eco,
        eco === 'apple_health' ? 'apple-health-paste.json' : 'samsung-health-paste.json',
        baseline
      );
      if (preview.checkpoints.length === 0) {
        showStatusFeedback('error', 'JSON parsed, but no valid heartRate (30–220) or spO2 (50–100 / 0.5–1.0) values were found.');
        return;
      }
      setPreviews((prev) => ({ ...prev, [eco]: preview }));
      triggerHaptic('success');
    } catch (err: any) {
      showStatusFeedback('error', 'Invalid JSON format: ' + (err?.message || 'Check syntax'));
    }
  };

  const handleCommitPreview = async (eco: HealthAppEcosystem) => {
    const preview = previews[eco];
    if (!preview || preview.checkpoints.length === 0) return;

    setCommittingEco(eco);
    triggerHaptic('medium');
    try {
      const result = await commitSyncedVitals({
        userId,
        currentUser,
        ecosystem: eco,
        checkpoints: preview.checkpoints,
        deviceModel: preview.detectedDevices[0] || (eco === 'apple_health' ? 'Apple Watch' : 'Samsung Galaxy Ring'),
        syncMethod: preview.fileName.includes('paste') ? 'mobile_bridge' : 'export_file',
        onUpdateUserVitals,
      });

      setLogs(result.mergedLogs);
      setConnections(getHealthConnections(userId));
      onVitalsSynced?.(result.mergedLogs);
      setPreviews((prev) => {
        const copy = { ...prev };
        delete copy[eco];
        return copy;
      });
      setJsonDrafts((prev) => ({ ...prev, [eco]: '' }));
      triggerHaptic('success');

      showStatusFeedback(
        'success',
        language === 'np'
          ? `${preview.checkpoints.length} भाइटल चेकपोइन्ट सुरक्षित गरियो (${result.latestLog.heartRate} bpm · ${result.latestLog.spO2}% SpO2)।`
          : `Imported ${preview.checkpoints.length} checkpoint${preview.checkpoints.length > 1 ? 's' : ''} (${result.latestLog.heartRate} bpm · ${result.latestLog.spO2}% SpO2).`
      );
    } catch (err: any) {
      showStatusFeedback('error', err?.message || 'Failed to save synced telemetry.');
    } finally {
      setCommittingEco(null);
    }
  };

  const handleRotateSyncKey = async () => {
    if (!api.getAuthToken()) {
      showStatusFeedback('info', 'Sign in to generate or rotate your mobile health sync key.');
      return;
    }
    setRotatingSyncKey(true);
    try {
      const res = await api.rotateSyncKey(userId);
      if (res.success && res.syncKey) {
        setSyncKey(res.syncKey);
        triggerHaptic('success');
        showStatusFeedback('success', 'Mobile health x-sync-key rotated.');
      } else {
        showStatusFeedback('error', res.error || 'Unable to rotate sync key.');
      }
    } catch (err: any) {
      showStatusFeedback('error', err?.message || 'Unable to rotate sync key.');
    } finally {
      setRotatingSyncKey(false);
    }
  };

  const handleCheckMobileSync = async () => {
    if (!api.getAuthToken()) {
      showStatusFeedback(
        'info',
        'Please sign in to your patient account to check mobile health bridge readings.'
      );
      return;
    }
    setCheckingBridge(true);
    triggerHaptic('light');
    try {
      const res = await fetchPendingMobileSync({
        userId,
        currentUser,
        onUpdateUserVitals,
      });
      reloadLocalState();
      if (res.newCount > 0 && res.latestLog) {
        const saved = localStorage.getItem(`telemed_vitals_logs_${userId}`);
        if (saved && onVitalsSynced) {
          onVitalsSynced(JSON.parse(saved));
        }
        triggerHaptic('success');
        showStatusFeedback(
          'success',
          `Pulled ${res.newCount} new mobile health reading${res.newCount > 1 ? 's' : ''} (${res.latestLog.heartRate} bpm · ${res.latestLog.spO2}% SpO2).`
        );
      } else {
        showStatusFeedback(
          'info',
          'Up to date. No unread mobile health bridge readings queued for this patient ID.'
        );
      }
    } catch (err: any) {
      showStatusFeedback('error', err?.message || 'Unable to check mobile sync endpoint.');
    } finally {
      setCheckingBridge(false);
    }
  };

  const renderEcosystemSyncPanel = (eco: HealthAppEcosystem) => {
    const isApple = eco === 'apple_health';
    const title = isApple ? 'Apple Health' : 'Samsung Health';
    const subtitle = isApple
      ? 'Apple Watch & iPhone Health (Heart Rate & SpO2)'
      : 'Samsung Galaxy Ring, Galaxy Watch & Health Connect';
    const mode = isApple ? appleMode : samsungMode;
    const setMode = isApple ? setAppleMode : setSamsungMode;
    const conn = connections[eco];
    const preview = previews[eco];
    const isParsing = parsingEco === eco;
    const isCommitting = committingEco === eco;
    const inputRef = isApple ? appleFileInputRef : samsungFileInputRef;
    const acceptAttr = isApple ? '.xml,.json,text/xml,application/json' : '.csv,.json,text/csv,application/json';

    const previewAlert =
      preview && preview.latestHeartRate !== undefined
        ? evaluateHealthAppAlert({
            heartRate: preview.latestHeartRate ?? latestTelemetry.heartRate,
            spO2: preview.latestSpO2 ?? latestTelemetry.spO2,
            altitudeMeters: latestTelemetry.altitudeMeters,
            source: eco,
            deviceName: preview.detectedDevices[0],
            district: currentUser?.district || 'Kathmandu, Nepal',
            language,
          })
        : null;

    return (
      <div
        key={eco}
        className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 flex flex-col justify-between gap-4"
      >
        <div className="space-y-4">
          {/* Panel Header */}
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 pb-3 border-b border-slate-100 dark:border-slate-800">
            <div className="flex items-start gap-3 min-w-0">
              <div
                className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                  isApple
                    ? 'bg-rose-50 dark:bg-rose-950/50 border-rose-200 dark:border-rose-900 text-rose-600 dark:text-rose-400'
                    : 'bg-sky-50 dark:bg-sky-950/50 border-sky-200 dark:border-sky-900 text-sky-600 dark:text-sky-400'
                }`}
              >
                {isApple ? <HeartPulse className="w-5 h-5" /> : <Watch className="w-5 h-5" />}
              </div>
              <div className="min-w-0">
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">{title}</h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{subtitle}</p>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-1.5">
                  <span className={conn.connected ? 'text-emerald-700 dark:text-emerald-400 font-semibold' : ''}>
                    {conn.connected ? '● Synced' : '○ Ready to Import'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="truncate max-w-[180px]">{conn.deviceModel}</span>
                  {conn.lastSyncedAt && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{formatSyncTimestamp(conn.lastSyncedAt)}</span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* Mode Segmented Switcher */}
            <div className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 shrink-0 self-start">
              <button
                type="button"
                onClick={() => setMode('file')}
                className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  mode === 'file'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                File Export
              </button>
              <button
                type="button"
                onClick={() => setMode('bridge')}
                className={`px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  mode === 'bridge'
                    ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-2xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                Mobile Sync & JSON
              </button>
            </div>
          </div>

          {/* Mode Body */}
          {mode === 'file' ? (
            <div className="space-y-3">
              <input
                ref={inputRef}
                type="file"
                accept={acceptAttr}
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  handleFileImport(eco, file);
                  e.target.value = '';
                }}
              />

              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const file = e.dataTransfer.files?.[0];
                  handleFileImport(eco, file);
                }}
                onClick={() => inputRef.current?.click()}
                className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 hover:bg-slate-100/70 dark:hover:bg-slate-800/70 p-4 text-center cursor-pointer transition-colors"
              >
                <Upload className="w-5 h-5 mx-auto text-slate-500 dark:text-slate-400 mb-2" />
                <p className="text-xs font-semibold text-slate-900 dark:text-white">
                  {isApple
                    ? language === 'np'
                      ? 'Apple Health export.xml वा JSON छान्नुहोस्'
                      : 'Upload Apple Health export.xml or JSON'
                    : language === 'np'
                    ? 'Samsung Health CSV वा Health Connect JSON छान्नुहोस्'
                    : 'Upload Samsung Health CSV or Health Connect JSON'}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                  {isApple
                    ? 'iPhone Health app → Profile → Export All Health Data (extract export.xml). Parses locally without camera or mic.'
                    : 'Samsung Health → Settings → Download personal data (heart_rate / oxygen_saturation .csv) or Health Connect JSON.'}
                </p>
              </div>

              {isParsing && (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    <span>Parsing wearable telemetry stream...</span>
                    <span>{parseProgress}%</span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                    <div
                      className="h-full bg-sky-600 transition-all duration-150"
                      style={{ width: `${parseProgress}%` }}
                    />
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {/* Endpoint Copy */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  <span>
                    {isApple
                      ? 'iOS Shortcuts / Health Auto Export Webhook (POST)'
                      : 'Android Tasker / Health Connect Companion Webhook (POST)'}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopy(`${eco}_url`, bridgeEndpoint)}
                    className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-400 hover:underline cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {copiedKey === `${eco}_url` ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedKey === `${eco}_url` ? 'Copied' : 'Copy URL'}</span>
                  </button>
                </div>
                <div className="px-3 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[11px] text-slate-800 dark:text-slate-200 truncate">
                  {bridgeEndpoint}
                </div>
              </div>

              {/* Per-User Companion Header Key (x-sync-key) */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300">
                  <span className="font-semibold">
                    Header <code className="font-mono text-sky-700 dark:text-sky-400">x-sync-key</code>
                  </span>
                  <div className="flex items-center gap-2">
                    {syncKey && (
                      <button
                        type="button"
                        onClick={() => handleCopy(`${eco}_synckey`, syncKey)}
                        className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-400 hover:underline cursor-pointer whitespace-nowrap shrink-0"
                      >
                        {copiedKey === `${eco}_synckey` ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedKey === `${eco}_synckey` ? 'Key Copied' : 'Copy Key'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={handleRotateSyncKey}
                      disabled={rotatingSyncKey}
                      className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300 hover:underline cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <RefreshCw className={`w-3 h-3 ${rotatingSyncKey ? 'animate-spin' : ''}`} />
                      <span>Rotate Key</span>
                    </button>
                  </div>
                </div>
                <div className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[11px] text-slate-700 dark:text-slate-300 truncate">
                  {syncKey ? `${syncKey.slice(0, 8)}••••••••${syncKey.slice(-6)}` : 'Sign in to reveal your companion x-sync-key'}
                </div>
              </div>

              {/* Sample Payload */}
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span>Patient ID: <b className="font-mono text-slate-800 dark:text-slate-200">{userId}</b></span>
                <button
                  type="button"
                  onClick={() => handleCopy(`${eco}_payload`, getSamplePayload(eco))}
                  className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-200 hover:underline cursor-pointer whitespace-nowrap shrink-0"
                >
                  {copiedKey === `${eco}_payload` ? <Check className="w-3 h-3 text-emerald-600" /> : <FileCode2 className="w-3 h-3" />}
                  <span>{copiedKey === `${eco}_payload` ? 'Payload Copied' : 'Copy Sample JSON'}</span>
                </button>
              </div>

              {/* Paste JSON Directly */}
              <div className="space-y-2">
                <textarea
                  rows={3}
                  value={jsonDrafts[eco]}
                  onChange={(e) => setJsonDrafts((prev) => ({ ...prev, [eco]: e.target.value }))}
                  placeholder={
                    isApple
                      ? '{"heartRate": 78, "oxygenSaturation": 0.98, "deviceName": "Apple Watch"}'
                      : '{"heartRate": 74, "spO2": 98, "deviceName": "Samsung Galaxy Ring"}'
                  }
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 font-mono text-[11px] text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-sky-600"
                />
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => handleParseJsonDraft(eco)}
                    className="px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Parse & Preview JSON
                  </button>
                  <button
                    type="button"
                    onClick={handleCheckMobileSync}
                    disabled={checkingBridge}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-semibold border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${checkingBridge ? 'animate-spin' : ''}`} />
                    <span>{checkingBridge ? 'Checking...' : 'Check Mobile Sync'}</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Parsed Import Preview */}
          {preview && (
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    Preview: {preview.fileName}
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {preview.checkpoints.length} checkpoints · {preview.heartRateSamplesCount} HR · {preview.spO2SamplesCount} SpO2 · {preview.detectedDevices.join(', ')}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setPreviews((prev) => {
                      const next = { ...prev };
                      delete next[eco];
                      return next;
                    })
                  }
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  title="Discard preview"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
                  <span className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                    Latest / Range Heart Rate
                  </span>
                  <div className="mt-0.5 font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                    {preview.latestHeartRate ?? '—'} <span className="text-[10px] font-normal text-slate-400">BPM</span>
                    {preview.minHeartRate !== undefined && preview.maxHeartRate !== undefined && (
                      <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400 ml-2">
                        ({preview.minHeartRate}–{preview.maxHeartRate})
                      </span>
                    )}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800">
                  <span className="text-[10px] uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                    Latest / Range SpO2
                  </span>
                  <div className="mt-0.5 font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                    {preview.latestSpO2 ?? '—'}
                    <span className="text-[10px] font-normal text-slate-400 ml-0.5">%</span>
                    {preview.minSpO2 !== undefined && preview.maxSpO2 !== undefined && (
                      <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400 ml-2">
                        ({preview.minSpO2}–{preview.maxSpO2}%)
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {previewAlert?.isAbnormal && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs">
                  <div className="text-rose-800 dark:text-rose-200">
                    <p className="font-bold">{previewAlert.headline}</p>
                    <p className="text-[11px] opacity-90 mt-0.5">{previewAlert.summary}</p>
                  </div>
                  {onConsultXenonAi && (
                    <button
                      type="button"
                      onClick={() => onConsultXenonAi(previewAlert.triagePrompt)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>Consult Xenon AI</span>
                    </button>
                  )}
                </div>
              )}

              <button
                type="button"
                disabled={isCommitting}
                onClick={() => handleCommitPreview(eco)}
                className="w-full py-2.5 px-4 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white text-xs font-semibold transition-colors cursor-pointer flex items-center justify-center gap-1.5 whitespace-nowrap"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>
                  {isCommitting
                    ? 'Saving Checkpoints...'
                    : `Import ${preview.checkpoints.length} Checkpoint${preview.checkpoints.length > 1 ? 's' : ''} to Vitals Log`}
                </span>
              </button>
            </div>
          )}
        </div>
      </div>
    );
  };

  const hrBadge = getStatusGlyphAndColor(clinicalAlert.hrEval.status);
  const spo2Badge = getStatusGlyphAndColor(clinicalAlert.spO2Eval.status);

  // ============================================================================
  // COMPACT PATIENT DASHBOARD WIDGET
  // ============================================================================
  if (variant === 'dashboard') {
    return (
      <section className="rounded-[24px] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-6 shadow-xs w-full space-y-4">
        {/* Header Row */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-3.5 border-b border-slate-100 dark:border-slate-800">
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <HeartPulse className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
              <span>
                {language === 'np'
                  ? 'एप्पल हेल्थ र सामसुङ हेल्थ भाइटल्स'
                  : 'Apple Health & Samsung Health Vitals'}
              </span>
            </h3>
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono tabular-nums">
              <span>{getSourceDisplayName(latestTelemetry.source)}</span>
              <span aria-hidden="true">·</span>
              <span className="truncate max-w-[220px]">{latestTelemetry.deviceName}</span>
              <span aria-hidden="true">·</span>
              <span>{formatSyncTimestamp(latestTelemetry.timestamp)}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <button
              type="button"
              onClick={() => setDrawerEcosystem(drawerEcosystem === 'apple_health' ? null : 'apple_health')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                drawerEcosystem === 'apple_health'
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                  : 'bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700'
              }`}
            >
              <HeartPulse className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400" />
              <span>Sync Apple Health</span>
            </button>

            <button
              type="button"
              onClick={() => setDrawerEcosystem(drawerEcosystem === 'samsung_health' ? null : 'samsung_health')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                drawerEcosystem === 'samsung_health'
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                  : 'bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 border-slate-200 dark:border-slate-700'
              }`}
            >
              <Watch className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
              <span>Sync Samsung Health</span>
            </button>

            <button
              type="button"
              onClick={handleCheckMobileSync}
              disabled={checkingBridge}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold border border-slate-200 dark:border-slate-700 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${checkingBridge ? 'animate-spin' : ''}`} />
              <span>{checkingBridge ? 'Checking...' : 'Check Mobile Sync'}</span>
            </button>

            {onNavigateToVitals && (
              <button
                type="button"
                onClick={onNavigateToVitals}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-semibold text-sky-700 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/40 transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <span>Vitals Log</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Status Toast / Feedback */}
        {feedback && (
          <div
            className={`px-3.5 py-2.5 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 ${
              feedback.type === 'error'
                ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200'
                : feedback.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200'
                : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
            }`}
          >
            <span>{feedback.text}</span>
            <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer opacity-70 hover:opacity-100">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Primary Telemetry Split: Heart Rate & SpO2 */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
            <div>
              <span className="text-[11px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400 block">
                {language === 'np' ? 'मुटुको चाल (Heart Rate)' : 'Heart Rate'}
              </span>
              <div className="mt-1 flex items-baseline">
                <span className="text-3xl font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                  {latestTelemetry.heartRate}
                </span>
                <span className="text-xs font-mono uppercase text-slate-400 ml-1.5">bpm</span>
              </div>
              <p className={`text-xs font-semibold mt-1 ${hrBadge.textClass}`}>
                {hrBadge.glyph} {language === 'np' ? clinicalAlert.hrEval.labelNp : clinicalAlert.hrEval.label}
              </p>
            </div>
            <div className="text-right text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums space-y-1">
              <div className="inline-flex items-center gap-1 justify-end text-slate-700 dark:text-slate-300 font-sans font-semibold">
                <HeartPulse className="w-3.5 h-3.5 text-rose-500" />
                <span>{getSourceDisplayName(latestTelemetry.source)}</span>
              </div>
              <div className="truncate max-w-[160px]">{latestTelemetry.deviceName}</div>
            </div>
          </div>

          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
            <div>
              <span className="text-[11px] uppercase tracking-wider font-semibold text-slate-500 dark:text-slate-400 block">
                {language === 'np' ? 'रगत अक्सिजन (SpO2)' : 'Blood Oxygen (SpO2)'}
              </span>
              <div className="mt-1 flex items-baseline">
                <span className="text-3xl font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                  {latestTelemetry.spO2}
                </span>
                <span className="text-xs font-mono uppercase text-slate-400 ml-1">%</span>
              </div>
              <p className={`text-xs font-semibold mt-1 ${spo2Badge.textClass}`}>
                {spo2Badge.glyph} {language === 'np' ? clinicalAlert.spO2Eval.labelNp : clinicalAlert.spO2Eval.label}
              </p>
            </div>
            <div className="text-right text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums space-y-1">
              <div className="inline-flex items-center gap-1 justify-end text-slate-700 dark:text-slate-300 font-sans font-semibold">
                <Droplets className="w-3.5 h-3.5 text-cyan-500" />
                <span>Altitude {latestTelemetry.altitudeMeters}m</span>
              </div>
              <div>
                {connections.apple_health.connected || connections.samsung_health.connected
                  ? `${connections.apple_health.importedCount + connections.samsung_health.importedCount} synced`
                  : 'Ready for health export'}
              </div>
            </div>
          </div>
        </div>

        {/* Abnormal Heart Rate / SpO2 Clinical Alert with AI Triage Action */}
        {clinicalAlert.isAbnormal && (
          <div
            className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              clinicalAlert.severity === 'critical'
                ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800 text-rose-900 dark:text-rose-100'
                : 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-100'
            }`}
          >
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
              <div>
                <p className="text-xs sm:text-sm font-bold">{clinicalAlert.headline}</p>
                <p className="text-xs opacity-90 mt-0.5">{clinicalAlert.summary}</p>
              </div>
            </div>
            {onConsultXenonAi && (
              <button
                type="button"
                onClick={() => onConsultXenonAi(clinicalAlert.triagePrompt)}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{language === 'np' ? 'Xenon AI ट्राइएज परामर्श' : 'Consult Xenon AI Triage'}</span>
              </button>
            )}
          </div>
        )}

        {/* Inline Expandable Sync Drawer */}
        {drawerEcosystem && (
          <div className="pt-2 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                {drawerEcosystem === 'apple_health'
                  ? 'Apple Health Sync Drawer (Zero camera/mic — reads Apple Health export or Shortcuts webhook)'
                  : 'Samsung Health Sync Drawer (Zero camera/mic — reads Galaxy Ring / Watch CSV or JSON)'}
              </span>
              <button
                type="button"
                onClick={() => setDrawerEcosystem(null)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>Close</span>
              </button>
            </div>
            {renderEcosystemSyncPanel(drawerEcosystem)}
          </div>
        )}
      </section>
    );
  }

  // ============================================================================
  // FULL VITALS TRACKER HUB
  // ============================================================================
  return (
    <div className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 shadow-xs space-y-5">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
        <div>
          <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Smartphone className="w-4 h-4 text-sky-600 dark:text-sky-400" />
            <span>
              {language === 'np'
                ? 'Apple Health र Samsung Health डाटा सिंक हब'
                : 'Apple Health & Samsung Health Telemetry Hub'}
            </span>
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {language === 'np'
              ? 'क्यामेरा वा माइक्रोफोन बिना नै तपाईंको Apple Watch, iPhone Health, Galaxy Ring वा Galaxy Watch बाट मुटुको चाल र SpO2 सिंक गर्नुहोस्।'
              : 'Sync Heart Rate (BPM) and Blood Oxygen (SpO2) directly from Apple Watch, iPhone Health, Samsung Galaxy Ring, or Galaxy Watch exports. No camera or microphone permissions required.'}
          </p>
        </div>

        <button
          type="button"
          onClick={handleCheckMobileSync}
          disabled={checkingBridge}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${checkingBridge ? 'animate-spin' : ''}`} />
          <span>{checkingBridge ? 'Checking Mobile Sync...' : 'Check Mobile Sync'}</span>
        </button>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`px-4 py-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 ${
            feedback.type === 'error'
              ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-200'
              : feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200'
              : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
          }`}
        >
          <span>{feedback.text}</span>
          <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer opacity-70 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Abnormal Alert Banner */}
      {clinicalAlert.isAbnormal && (
        <div
          className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
            clinicalAlert.severity === 'critical'
              ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-800 text-rose-900 dark:text-rose-100'
              : 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-100'
          }`}
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
            <div>
              <p className="text-xs sm:text-sm font-bold">{clinicalAlert.headline}</p>
              <p className="text-xs opacity-90 mt-0.5">{clinicalAlert.summary}</p>
            </div>
          </div>
          {onConsultXenonAi && (
            <button
              type="button"
              onClick={() => onConsultXenonAi(clinicalAlert.triagePrompt)}
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{language === 'np' ? 'Xenon AI ट्राइएज परामर्श' : 'Consult Xenon AI Triage'}</span>
            </button>
          )}
        </div>
      )}

      {/* Side-by-Side Apple Health & Samsung Health Panels */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {renderEcosystemSyncPanel('apple_health')}
        {renderEcosystemSyncPanel('samsung_health')}
      </div>
    </div>
  );
};
