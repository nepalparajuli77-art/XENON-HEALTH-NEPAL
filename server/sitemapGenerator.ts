import { INITIAL_DOCTORS, INITIAL_HOSPITALS } from '../src/data/mockData';
import type {
  SitemapCategory,
  SitemapChangeFreq,
  SitemapConfigState,
  SitemapCustomRoute,
  SitemapInspectionPayload,
  SitemapRouteEntry
} from '../src/types';

export const ALLOWED_CHANGEFREQ: SitemapChangeFreq[] = [
  'always',
  'hourly',
  'daily',
  'weekly',
  'monthly',
  'yearly',
  'never'
];

interface BaseRouteDefinition {
  path: string;
  label: string;
  category: SitemapCategory;
  changefreq: SitemapChangeFreq;
  priority: string;
  multilingual: boolean;
  locked: boolean;
}

export const PRIMARY_HEALTHCARE_ROUTES: BaseRouteDefinition[] = [
  {
    path: '/',
    label: 'XENON HEALTH Home & AI Triage Landing',
    category: 'primary',
    changefreq: 'daily',
    priority: '1.0',
    multilingual: true,
    locked: true
  },
  {
    path: '/xenon',
    label: 'Xenon AI 24/7 Clinical Triage',
    category: 'primary',
    changefreq: 'daily',
    priority: '0.95',
    multilingual: true,
    locked: true
  },
  {
    path: '/doctors',
    label: 'NMC Verified Specialist Doctors',
    category: 'primary',
    changefreq: 'daily',
    priority: '0.95',
    multilingual: true,
    locked: true
  },
  {
    path: '/hospitals',
    label: 'Nepal Hospitals & Emergency ICU Directory',
    category: 'primary',
    changefreq: 'weekly',
    priority: '0.90',
    multilingual: true,
    locked: true
  },
  {
    path: '/emergency',
    label: 'Emergency 102 Ambulance & Trauma Dispatch',
    category: 'primary',
    changefreq: 'weekly',
    priority: '0.90',
    multilingual: true,
    locked: true
  }
];

export const CLINICAL_GUIDE_ROUTES: BaseRouteDefinition[] = [
  {
    path: '/nmc',
    label: 'Nepal Medical Council (NMC) License Engine',
    category: 'guide',
    changefreq: 'daily',
    priority: '0.95',
    multilingual: true,
    locked: false
  },
  {
    path: '/altitude',
    label: 'High Altitude Sickness (AMS/HAPE/HACE) Guide',
    category: 'guide',
    changefreq: 'weekly',
    priority: '0.85',
    multilingual: true,
    locked: false
  },
  {
    path: '/location-medevac',
    label: 'Live GPS Hospital & Air Medevac Map',
    category: 'guide',
    changefreq: 'weekly',
    priority: '0.85',
    multilingual: true,
    locked: false
  },
  {
    path: '/book',
    label: 'Book Specialist OPD Video Consultation',
    category: 'guide',
    changefreq: 'weekly',
    priority: '0.80',
    multilingual: false,
    locked: false
  },
  {
    path: '/records',
    label: 'Patient Medical Records & Vitals Vault',
    category: 'guide',
    changefreq: 'monthly',
    priority: '0.75',
    multilingual: false,
    locked: false
  },
  {
    path: '/lab',
    label: 'Diagnostic Lab & Radiology Archive',
    category: 'guide',
    changefreq: 'monthly',
    priority: '0.75',
    multilingual: false,
    locked: false
  }
];

export function escapeXml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function normalizePriority(value: unknown, fallback = '0.80'): string {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0 || num > 1) return fallback;
  return num.toFixed(num === 1 || num === 0 ? 1 : 2);
}

export function normalizeChangefreq(value: unknown, fallback: SitemapChangeFreq = 'weekly'): SitemapChangeFreq {
  const str = String(value || '').trim().toLowerCase() as SitemapChangeFreq;
  return ALLOWED_CHANGEFREQ.includes(str) ? str : fallback;
}

export function isDisallowedSitemapPath(rawPath: string): boolean {
  const normalized = String(rawPath || '').trim().toLowerCase();
  if (!normalized.startsWith('/')) return true;
  if (normalized.startsWith('//')) return true;
  if (
    normalized === '/developer' ||
    normalized.startsWith('/developer/') ||
    normalized.startsWith('/developer?') ||
    normalized === '/cms' ||
    normalized.startsWith('/cms/') ||
    normalized.startsWith('/cms?')
  ) {
    return true;
  }
  if (normalized === '/api' || normalized.startsWith('/api/')) {
    return true;
  }
  return false;
}

export function appendQueryParam(baseUrl: string, key: string, value: string): string {
  const sep = baseUrl.includes('?') ? '&' : '?';
  return `${baseUrl}${sep}${encodeURIComponent(key)}=${encodeURIComponent(value)}`;
}

export function mergeRegistryDoctors(dbDoctors: any[]): any[] {
  const list = Array.isArray(dbDoctors) ? dbDoctors : [];
  const seen = new Set(list.map((d) => d?.id).filter(Boolean));
  return [...list, ...INITIAL_DOCTORS.filter((d) => !seen.has(d.id))];
}

export function mergeRegistryHospitals(dbHospitals: any[]): any[] {
  const list = Array.isArray(dbHospitals) ? dbHospitals : [];
  const seen = new Set(list.map((h) => h?.id).filter(Boolean));
  return [...list, ...INITIAL_HOSPITALS.filter((h) => !seen.has(h.id))];
}

export function defaultSitemapConfig(): SitemapConfigState {
  return {
    routeOverrides: {},
    customRoutes: [],
    lastSyncedAt: null
  };
}

export function buildSitemapEntries(params: {
  origin: string;
  dbDoctors?: any[];
  dbHospitals?: any[];
  config?: SitemapConfigState;
  todayIso?: string;
}): SitemapRouteEntry[] {
  const origin = params.origin.replace(/\/+$/, '');
  const today = params.todayIso || new Date().toISOString().slice(0, 10);
  const config = params.config || defaultSitemapConfig();
  const overrides = config.routeOverrides || {};

  const applyEntry = (def: BaseRouteDefinition, id: string, extra?: { lastmod?: string; isCustom?: boolean }): SitemapRouteEntry => {
    const ov = overrides[def.path] || {};
    const enabled = def.locked ? true : ov.enabled !== undefined ? Boolean(ov.enabled) : true;
    const changefreq = normalizeChangefreq(ov.changefreq, def.changefreq);
    const priority = normalizePriority(ov.priority, def.priority);
    const fullUrl = origin ? `${origin}${def.path}` : def.path;

    return {
      id,
      path: def.path,
      fullUrl,
      label: def.label,
      category: def.category,
      changefreq,
      priority,
      lastmod: extra?.lastmod || today,
      multilingual: def.multilingual,
      enabled,
      locked: def.locked,
      isCustom: Boolean(extra?.isCustom)
    };
  };

  const entries: SitemapRouteEntry[] = [];

  for (const r of PRIMARY_HEALTHCARE_ROUTES) {
    entries.push(applyEntry(r, `primary:${r.path}`));
  }

  for (const r of CLINICAL_GUIDE_ROUTES) {
    entries.push(applyEntry(r, `guide:${r.path}`));
  }

  const doctors = mergeRegistryDoctors(params.dbDoctors || []).slice(0, 40);
  for (const doc of doctors) {
    if (!doc?.id) continue;
    const path = `/doctors?doctor=${encodeURIComponent(String(doc.id))}`;
    const docDate = typeof doc.updated_at === 'string' && /^\d{4}-\d{2}-\d{2}/.test(doc.updated_at)
      ? doc.updated_at.slice(0, 10)
      : today;
    entries.push(
      applyEntry(
        {
          path,
          label: `${doc.name}${doc.specialty ? ` · ${doc.specialty}` : ''}`,
          category: 'doctor',
          changefreq: 'weekly',
          priority: '0.80',
          multilingual: true,
          locked: false
        },
        `doctor:${doc.id}`,
        { lastmod: docDate }
      )
    );
  }

  const hospitals = mergeRegistryHospitals(params.dbHospitals || []).slice(0, 200);
  for (const hosp of hospitals) {
    if (!hosp?.id) continue;
    const path = `/hospitals?hospital=${encodeURIComponent(String(hosp.id))}`;
    const hospDate = typeof hosp.updated_at === 'string' && /^\d{4}-\d{2}-\d{2}/.test(hosp.updated_at)
      ? hosp.updated_at.slice(0, 10)
      : typeof hosp.created_at === 'string' && /^\d{4}-\d{2}-\d{2}/.test(hosp.created_at)
        ? hosp.created_at.slice(0, 10)
        : today;
    entries.push(
      applyEntry(
        {
          path,
          label: `${hosp.name}${hosp.district ? ` · ${hosp.district}` : ''}`,
          category: 'hospital',
          changefreq: 'weekly',
          priority: '0.80',
          multilingual: true,
          locked: false
        },
        `hospital:${hosp.id}`,
        { lastmod: hospDate }
      )
    );
  }

  const customRoutes: SitemapCustomRoute[] = Array.isArray(config.customRoutes) ? config.customRoutes : [];
  for (const custom of customRoutes) {
    if (!custom?.path || isDisallowedSitemapPath(custom.path)) continue;
    const ov = overrides[custom.path] || {};
    const enabled = ov.enabled !== undefined ? Boolean(ov.enabled) : custom.enabled !== false;
    const changefreq = normalizeChangefreq(ov.changefreq ?? custom.changefreq, 'weekly');
    const priority = normalizePriority(ov.priority ?? custom.priority, '0.75');
    const fullUrl = origin ? `${origin}${custom.path}` : custom.path;
    const customLastmod = typeof custom.updatedAt === 'string' && /^\d{4}-\d{2}-\d{2}/.test(custom.updatedAt)
      ? custom.updatedAt.slice(0, 10)
      : today;

    entries.push({
      id: custom.id || `custom:${custom.path}`,
      path: custom.path,
      fullUrl,
      label: custom.label || custom.path,
      category: 'custom',
      changefreq,
      priority,
      lastmod: customLastmod,
      multilingual: Boolean(custom.multilingual),
      enabled,
      locked: false,
      isCustom: true
    });
  }

  return entries;
}

export function generateSitemapXml(entries: SitemapRouteEntry[]): string {
  const activeEntries = entries.filter((e) => e.enabled && !isDisallowedSitemapPath(e.path));

  const urlsXml = activeEntries
    .map((entry) => {
      const loc = entry.fullUrl;
      const hreflangXml = entry.multilingual
        ? [
            `    <xhtml:link rel="alternate" hreflang="en" href="${escapeXml(appendQueryParam(loc, 'lang', 'en'))}"/>`,
            `    <xhtml:link rel="alternate" hreflang="ne" href="${escapeXml(appendQueryParam(loc, 'lang', 'np'))}"/>`,
            `    <xhtml:link rel="alternate" hreflang="x-default" href="${escapeXml(loc)}"/>`
          ].join('\n')
        : '';

      return [
        '  <url>',
        `    <loc>${escapeXml(loc)}</loc>`,
        `    <lastmod>${escapeXml(entry.lastmod)}</lastmod>`,
        `    <changefreq>${escapeXml(entry.changefreq)}</changefreq>`,
        `    <priority>${escapeXml(entry.priority)}</priority>`,
        hreflangXml,
        '  </url>'
      ]
        .filter(Boolean)
        .join('\n');
    })
    .join('\n');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"',
    '        xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    urlsXml,
    '</urlset>',
    ''
  ].join('\n');
}

export function buildSitemapInspectionPayload(params: {
  origin: string;
  dbDoctors?: any[];
  dbHospitals?: any[];
  config?: SitemapConfigState;
}): SitemapInspectionPayload {
  const entries = buildSitemapEntries(params);
  const xml = generateSitemapXml(entries);
  const active = entries.filter((e) => e.enabled);
  const primarySet = new Set(active.filter((e) => e.category === 'primary').map((e) => e.path));

  return {
    origin: params.origin.replace(/\/+$/, ''),
    generatedAt: new Date().toISOString(),
    lastSyncedAt: params.config?.lastSyncedAt || null,
    stats: {
      totalUrls: entries.length,
      enabledUrls: active.length,
      primaryUrls: active.filter((e) => e.category === 'primary').length,
      guideUrls: active.filter((e) => e.category === 'guide').length,
      doctorUrls: active.filter((e) => e.category === 'doctor').length,
      hospitalUrls: active.filter((e) => e.category === 'hospital').length,
      customUrls: active.filter((e) => e.category === 'custom').length,
      multilingualUrls: active.filter((e) => e.multilingual).length,
      xmlBytes: Buffer.byteLength(xml, 'utf8')
    },
    validation: {
      xmlWellFormed: xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>') && xml.includes('</urlset>'),
      withinUrlLimit: active.length > 0 && active.length <= 50000,
      primaryRoutesPresent:
        primarySet.has('/') &&
        primarySet.has('/xenon') &&
        primarySet.has('/doctors') &&
        primarySet.has('/hospitals') &&
        primarySet.has('/emergency'),
      privateRoutesExcluded: !entries.some((e) => isDisallowedSitemapPath(e.path)),
      multilingualReady: active.some((e) => e.multilingual)
    },
    entries,
    xml
  };
}
