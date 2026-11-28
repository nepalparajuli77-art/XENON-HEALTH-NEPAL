import React, { useState, useEffect, useMemo } from 'react';
import {
  Globe,
  RefreshCw,
  UploadCloud,
  Copy,
  Download,
  ExternalLink,
  CheckCircle2,
  AlertCircle,
  Plus,
  Trash2,
  Lock,
  Search,
  Code2
} from 'lucide-react';
import type {
  SitemapCategory,
  SitemapChangeFreq,
  SitemapInspectionPayload,
  SitemapRouteEntry
} from '../types';

interface SitemapConsoleTabViewProps {
  showToast: (msg: string) => void;
}

const CHANGEFREQ_OPTIONS: SitemapChangeFreq[] = [
  'always',
  'hourly',
  'daily',
  'weekly',
  'monthly',
  'yearly',
  'never'
];

const PRIORITY_OPTIONS = ['1.0', '0.95', '0.90', '0.85', '0.80', '0.75', '0.60', '0.50'];

const CATEGORY_LABELS: Record<'all' | SitemapCategory, string> = {
  all: 'All',
  primary: 'Primary',
  guide: 'Guides',
  doctor: 'Doctors',
  hospital: 'Hospitals',
  custom: 'Custom'
};

export const SitemapConsoleTabView: React.FC<SitemapConsoleTabViewProps> = ({ showToast }) => {
  const [payload, setPayload] = useState<SitemapInspectionPayload | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [busyPath, setBusyPath] = useState<string | null>(null);

  const [categoryFilter, setCategoryFilter] = useState<'all' | SitemapCategory>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showAddForm, setShowAddForm] = useState<boolean>(false);
  const [showXmlPreview, setShowXmlPreview] = useState<boolean>(true);

  const [customPath, setCustomPath] = useState<string>('');
  const [customLabel, setCustomLabel] = useState<string>('');
  const [customChangefreq, setCustomChangefreq] = useState<SitemapChangeFreq>('weekly');
  const [customPriority, setCustomPriority] = useState<string>('0.85');
  const [customMultilingual, setCustomMultilingual] = useState<boolean>(true);
  const [customFormError, setCustomFormError] = useState<string | null>(null);
  const [savingCustom, setSavingCustom] = useState<boolean>(false);

  const fetchSitemap = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/seo/sitemap');
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to inspect live sitemap.xml.');
      }
      setPayload(data);
    } catch (err: any) {
      setError(err?.message || 'Unable to load sitemap configuration.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSitemap();
  }, []);

  const handleSyncStatic = async () => {
    setSyncing(true);
    try {
      const res = await fetch('/api/seo/sitemap/sync', { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to write static sitemap snapshot.');
      }
      setPayload(data);
      showToast(`Synced ${data.syncedFiles?.join(', ') || 'public/sitemap.xml'} (${data.stats?.enabledUrls || 0} URLs)`);
    } catch (err: any) {
      showToast(err?.message || 'Static sitemap sync failed.');
    } finally {
      setSyncing(false);
    }
  };

  const handleCopyXml = async () => {
    if (!payload?.xml) return;
    try {
      await navigator.clipboard.writeText(payload.xml);
      showToast('Copied live sitemap.xml to clipboard.');
    } catch {
      showToast('Clipboard copy blocked by browser permissions.');
    }
  };

  const handleDownloadXml = () => {
    if (!payload?.xml) return;
    const blob = new Blob([payload.xml], { type: 'application/xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'sitemap.xml';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Downloaded sitemap.xml snapshot.');
  };

  const handleUpdateRouteConfig = async (
    entry: SitemapRouteEntry,
    updates: { enabled?: boolean; changefreq?: SitemapChangeFreq; priority?: string }
  ) => {
    setBusyPath(entry.path);
    try {
      const res = await fetch('/api/seo/sitemap/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: entry.path,
          ...updates
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to update route configuration.');
      }
      setPayload(data);
      showToast(`Updated SEO metadata for ${entry.path}`);
    } catch (err: any) {
      showToast(err?.message || 'Failed to update route configuration.');
    } finally {
      setBusyPath(null);
    }
  };

  const handleAddCustomRoute = async (e: React.FormEvent) => {
    e.preventDefault();
    setCustomFormError(null);

    const trimmed = customPath.trim();
    if (!trimmed) {
      setCustomFormError('Enter a URL path such as /telemedicine-pokhara.');
      return;
    }
    const normalized = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
    if (normalized.startsWith('/developer') || normalized.startsWith('/api')) {
      setCustomFormError('Private routes (/developer, /api) are excluded from search indexation.');
      return;
    }

    setSavingCustom(true);
    try {
      const res = await fetch('/api/seo/sitemap/custom', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          path: normalized,
          label: customLabel.trim() || normalized,
          changefreq: customChangefreq,
          priority: customPriority,
          multilingual: customMultilingual,
          enabled: true
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Unable to save custom route.');
      }
      setPayload(data);
      setCustomPath('');
      setCustomLabel('');
      setShowAddForm(false);
      showToast(`Added ${normalized} to dynamic sitemap.xml`);
    } catch (err: any) {
      setCustomFormError(err?.message || 'Unable to save custom route.');
    } finally {
      setSavingCustom(false);
    }
  };

  const handleDeleteCustomRoute = async (entry: SitemapRouteEntry) => {
    setBusyPath(entry.path);
    try {
      const res = await fetch(`/api/seo/sitemap/custom/${encodeURIComponent(entry.id)}`, {
        method: 'DELETE'
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Unable to remove custom route.');
      }
      setPayload(data);
      showToast(`Removed ${entry.path} from sitemap.`);
    } catch (err: any) {
      showToast(err?.message || 'Unable to remove custom route.');
    } finally {
      setBusyPath(null);
    }
  };

  const filteredEntries = useMemo(() => {
    if (!payload?.entries) return [];
    const q = searchQuery.trim().toLowerCase();
    return payload.entries.filter((entry) => {
      if (categoryFilter !== 'all' && entry.category !== categoryFilter) {
        return false;
      }
      if (q) {
        const haystack = `${entry.path} ${entry.label} ${entry.category}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [payload, categoryFilter, searchQuery]);

  if (loading && !payload) {
    return (
      <div className="space-y-4">
        <div className="h-24 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((idx) => (
            <div
              key={idx}
              className="h-24 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 animate-pulse"
            />
          ))}
        </div>
        <div className="h-72 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 animate-pulse" />
      </div>
    );
  }

  if (error && !payload) {
    return (
      <div className="p-6 rounded-xl bg-white dark:bg-[#0F172A] border border-red-200 dark:border-red-900/50 text-center space-y-3">
        <AlertCircle className="w-8 h-8 text-red-600 dark:text-red-400 mx-auto" />
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
          Unable to Load Sitemap Engine
        </h3>
        <p className="text-xs text-slate-600 dark:text-slate-400">{error}</p>
        <button
          type="button"
          onClick={fetchSitemap}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold min-h-[40px] cursor-pointer whitespace-nowrap shrink-0"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Retry Inspection</span>
        </button>
      </div>
    );
  }

  const stats = payload?.stats;
  const validation = payload?.validation;
  const validationChecks = validation
    ? [
        { key: 'xmlWellFormed', label: 'XML Sitemap 0.9 Valid', ok: validation.xmlWellFormed },
        { key: 'primaryRoutesPresent', label: 'Primary Healthcare Routes', ok: validation.primaryRoutesPresent },
        { key: 'privateRoutesExcluded', label: 'Private Routes Excluded', ok: validation.privateRoutesExcluded },
        { key: 'multilingualReady', label: 'Bilingual hreflang (en / ne)', ok: validation.multilingualReady },
        { key: 'withinUrlLimit', label: 'Under 50,000 URL Limit', ok: validation.withinUrlLimit }
      ]
    : [];

  return (
    <div className="space-y-4">
      {/* Header & Action Controls */}
      <div className="p-4 sm:p-5 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              Dynamic XML Sitemap &amp; Search Engine Indexer
            </h3>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Live host: <span className="font-mono text-slate-800 dark:text-slate-200">{payload?.origin}/sitemap.xml</span>
            {' · '}
            Last synced:{' '}
            <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
              {payload?.lastSyncedAt ? new Date(payload.lastSyncedAt).toLocaleString() : 'Dynamic only'}
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={fetchSitemap}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-semibold min-h-[40px] cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh Live</span>
          </button>

          <button
            type="button"
            onClick={handleSyncStatic}
            disabled={syncing}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold min-h-[40px] cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <UploadCloud className="w-3.5 h-3.5" />
            <span>{syncing ? 'Syncing...' : 'Sync Static Snapshot'}</span>
          </button>

          <button
            type="button"
            onClick={handleCopyXml}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold min-h-[40px] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>Copy XML</span>
          </button>

          <button
            type="button"
            onClick={handleDownloadXml}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-semibold min-h-[40px] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download</span>
          </button>

          <a
            href="/sitemap.xml"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-slate-100 text-xs font-bold min-h-[40px] whitespace-nowrap shrink-0"
          >
            <ExternalLink className="w-3.5 h-3.5" />
            <span>Open /sitemap.xml</span>
          </a>
        </div>
      </div>

      {/* 4-Column Summary Metrics Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-4 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Indexed URLs
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {stats?.enabledUrls ?? 0}
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              / {stats?.totalUrls ?? 0} total
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {((stats?.xmlBytes ?? 0) / 1024).toFixed(1)} KB XML payload
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Primary &amp; Guides
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {(stats?.primaryUrls ?? 0) + (stats?.guideUrls ?? 0)}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              core · clinical
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {stats?.primaryUrls ?? 0} primary · {stats?.guideUrls ?? 0} guides
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Doctors &amp; Hospitals
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {(stats?.doctorUrls ?? 0) + (stats?.hospitalUrls ?? 0)}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              live registry
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {stats?.doctorUrls ?? 0} doctors · {stats?.hospitalUrls ?? 0} hospitals
          </div>
        </div>

        <div className="p-4 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Bilingual Alternates
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {stats?.multilingualUrls ?? 0}
            </span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              en · ne · x-default
            </span>
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {stats?.customUrls ?? 0} custom routes
          </div>
        </div>
      </div>

      {/* Validation Status Strip */}
      <div className="px-4 py-3 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 flex items-center gap-4 flex-wrap">
        {validationChecks.map((chk) => (
          <div key={chk.key} className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300">
            {chk.ok ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            ) : (
              <AlertCircle className="w-3.5 h-3.5 text-red-600 dark:text-red-400 shrink-0" />
            )}
            <span>{chk.label}</span>
          </div>
        ))}
      </div>

      {/* Route Filters + Custom Route Creator */}
      <div className="p-4 rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex items-center gap-1.5 flex-wrap">
            {(Object.keys(CATEGORY_LABELS) as Array<'all' | SitemapCategory>).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold min-h-[40px] cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                  categoryFilter === cat
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {CATEGORY_LABELS[cat]}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap">
            <div className="relative flex-1 sm:w-64">
              <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter sitemap routes..."
                className="w-full pl-8 pr-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600 min-h-[40px]"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                setShowAddForm((prev) => !prev);
                setCustomFormError(null);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-bold min-h-[40px] cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{showAddForm ? 'Close Form' : 'Add Custom Route'}</span>
            </button>
          </div>
        </div>

        {showAddForm && (
          <form
            onSubmit={handleAddCustomRoute}
            className="pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
          >
            <div className="md:col-span-3 space-y-1">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                Route Path
              </label>
              <input
                type="text"
                value={customPath}
                onChange={(e) => setCustomPath(e.target.value)}
                placeholder="/doctors?q=Cardiology"
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-white min-h-[40px]"
              />
            </div>

            <div className="md:col-span-3 space-y-1">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                SEO Title / Campaign Label
              </label>
              <input
                type="text"
                value={customLabel}
                onChange={(e) => setCustomLabel(e.target.value)}
                placeholder="Kathmandu Cardiology Landing"
                className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white min-h-[40px]"
              />
            </div>

            <div className="md:col-span-2 space-y-1">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                Changefreq
              </label>
              <select
                value={customChangefreq}
                onChange={(e) => setCustomChangefreq(e.target.value as SitemapChangeFreq)}
                className="w-full px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-white min-h-[40px]"
              >
                {CHANGEFREQ_OPTIONS.map((freq) => (
                  <option key={freq} value={freq}>
                    {freq}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2 space-y-1">
              <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
                Priority
              </label>
              <select
                value={customPriority}
                onChange={(e) => setCustomPriority(e.target.value)}
                className="w-full px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-white min-h-[40px]"
              >
                {PRIORITY_OPTIONS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2 flex items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer min-h-[40px]">
                <input
                  type="checkbox"
                  checked={customMultilingual}
                  onChange={(e) => setCustomMultilingual(e.target.checked)}
                  className="w-4 h-4 accent-teal-600"
                />
                <span>en/ne</span>
              </label>
              <button
                type="submit"
                disabled={savingCustom}
                className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold min-h-[40px] cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                {savingCustom ? 'Saving...' : 'Save Route'}
              </button>
            </div>

            {customFormError && (
              <div className="md:col-span-12 text-xs text-red-600 dark:text-red-400 font-medium">
                {customFormError}
              </div>
            )}
          </form>
        )}
      </div>

      {/* Route Inventory Table */}
      <div className="rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-4">URL &amp; Healthcare Route</th>
                <th className="py-2.5 px-3">Category</th>
                <th className="py-2.5 px-3">Changefreq</th>
                <th className="py-2.5 px-3">Priority</th>
                <th className="py-2.5 px-3">Lastmod</th>
                <th className="py-2.5 px-3">hreflang</th>
                <th className="py-2.5 px-4 text-right">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {filteredEntries.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500 dark:text-slate-400">
                    No sitemap routes match the current filter.
                  </td>
                </tr>
              ) : (
                filteredEntries.map((entry) => {
                  const isBusy = busyPath === entry.path;
                  return (
                    <tr
                      key={entry.id}
                      className={`h-[44px] hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors ${
                        !entry.enabled ? 'opacity-55' : ''
                      }`}
                    >
                      <td className="py-2 px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                            {entry.path}
                          </span>
                          {entry.locked && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-teal-50 dark:bg-teal-950/60 text-teal-700 dark:text-teal-300 text-[10px] font-semibold border border-teal-200 dark:border-teal-900/60">
                              <Lock className="w-2.5 h-2.5" />
                              Core
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-md">
                          {entry.label}
                        </div>
                      </td>

                      <td className="py-2 px-3">
                        <span className="inline-block px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px] font-medium capitalize">
                          {entry.category}
                        </span>
                      </td>

                      <td className="py-2 px-3">
                        <select
                          aria-label={`Changefreq for ${entry.path}`}
                          value={entry.changefreq}
                          disabled={isBusy}
                          onChange={(e) =>
                            handleUpdateRouteConfig(entry, {
                              changefreq: e.target.value as SitemapChangeFreq
                            })
                          }
                          className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-800 dark:text-slate-200 min-h-[34px] cursor-pointer"
                        >
                          {CHANGEFREQ_OPTIONS.map((freq) => (
                            <option key={freq} value={freq}>
                              {freq}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="py-2 px-3">
                        <select
                          aria-label={`Priority for ${entry.path}`}
                          value={entry.priority}
                          disabled={isBusy}
                          onChange={(e) =>
                            handleUpdateRouteConfig(entry, {
                              priority: e.target.value
                            })
                          }
                          className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono tabular-nums text-slate-800 dark:text-slate-200 min-h-[34px] cursor-pointer"
                        >
                          {PRIORITY_OPTIONS.map((p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="py-2 px-3 font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {entry.lastmod}
                      </td>

                      <td className="py-2 px-3 text-[11px] font-mono text-slate-600 dark:text-slate-400 whitespace-nowrap">
                        {entry.multilingual ? 'en · ne' : 'default'}
                      </td>

                      <td className="py-2 px-4 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {entry.locked ? (
                            <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                              Indexed
                            </span>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() =>
                                handleUpdateRouteConfig(entry, { enabled: !entry.enabled })
                              }
                              className={`px-2.5 py-1 rounded text-[11px] font-semibold min-h-[34px] cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
                                entry.enabled
                                  ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900/60'
                                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-700'
                              }`}
                            >
                              {entry.enabled ? 'Included' : 'Excluded'}
                            </button>
                          )}

                          {entry.isCustom && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleDeleteCustomRoute(entry)}
                              aria-label={`Delete custom route ${entry.path}`}
                              className="p-1.5 rounded text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 min-h-[34px] min-w-[34px] inline-flex items-center justify-center cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Live XML Preview Inspector */}
      <div className="rounded-xl bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Code2 className="w-4 h-4 text-slate-600 dark:text-slate-400" />
            <span className="text-xs font-bold text-slate-900 dark:text-white">
              Generated sitemap.xml Output
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowXmlPreview((prev) => !prev)}
            className="text-xs font-semibold text-teal-700 dark:text-teal-400 hover:underline cursor-pointer min-h-[34px] px-2"
          >
            {showXmlPreview ? 'Collapse XML' : 'Expand XML'}
          </button>
        </div>

        {showXmlPreview && (
          <pre className="p-4 text-[11px] leading-relaxed font-mono text-slate-800 dark:text-slate-200 bg-slate-50 dark:bg-slate-950/60 overflow-x-auto max-h-96">
            {payload?.xml || ''}
          </pre>
        )}
      </div>
    </div>
  );
};
