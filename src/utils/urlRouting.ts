import { Language } from '../types';

export const TAB_ROUTE_MAP: Record<string, string> = {
  dashboard: '/dashboard',
  records: '/records',
  book: '/book',
  doctors: '/doctors',
  hospitals: '/hospitals',
  lab: '/lab',
  xenon: '/xenon',
  emergency: '/emergency',
  offlineGuide: '/altitude',
  locationMedevac: '/location-medevac'
};

export const ROUTE_TAB_MAP: Record<string, string> = {
  dashboard: 'dashboard',
  records: 'records',
  book: 'book',
  doctors: 'doctors',
  hospitals: 'hospitals',
  lab: 'lab',
  xenon: 'xenon',
  emergency: 'emergency',
  nmc: 'doctors',
  'nmc-verification': 'doctors',
  altitude: 'offlineGuide',
  'offline-guide': 'offlineGuide',
  'location-medevac': 'locationMedevac',
  map: 'locationMedevac'
};

export interface ParsedUrlState {
  tab: string | null;
  doctorId: string | null;
  hospitalId: string | null;
  authMode: 'login' | 'register-doctor' | 'register-patient' | null;
  lang: Language | null;
  subTab: string | null;
  searchQuery: string | null;
}

/**
 * Parses the current window.location (pathname, search params, and hash)
 * to determine the initial route and state.
 */
export function parseCurrentUrl(): ParsedUrlState {
  if (typeof window === 'undefined') {
    return {
      tab: null,
      doctorId: null,
      hospitalId: null,
      authMode: null,
      lang: null,
      subTab: null,
      searchQuery: null
    };
  }

  const pathname = window.location.pathname.toLowerCase().replace(/^\/+|\/+$/g, '');
  const searchParams = new URLSearchParams(window.location.search);
  const hash = window.location.hash.toLowerCase().replace(/^#\/?/, '');

  // 1. Resolve Tab from server-authorized admin entry, pathname, hash, or search params
  let detectedTab: string | null = null;

  if (Boolean((window as any).__XENON_ADMIN_ENTRY__)) {
    detectedTab = 'cmsAdmin';
  } else if (pathname === 'developer' || pathname.startsWith('developer/')) {
    detectedTab = 'notFound';
  } else if (pathname && ROUTE_TAB_MAP[pathname]) {
    detectedTab = ROUTE_TAB_MAP[pathname];
  } else if (pathname) {
    detectedTab = 'notFound';
  } else if (hash && ROUTE_TAB_MAP[hash]) {
    detectedTab = ROUTE_TAB_MAP[hash];
  } else if (searchParams.get('tab') && ROUTE_TAB_MAP[searchParams.get('tab')!]) {
    detectedTab = ROUTE_TAB_MAP[searchParams.get('tab')!];
  }

  // 2. Parse Deep-link parameters
  const doctorId = searchParams.get('doctor') || searchParams.get('doctor_id') || searchParams.get('doc');
  const hospitalId = searchParams.get('hospital') || searchParams.get('hospital_id') || searchParams.get('hosp');
  const authParam = searchParams.get('auth');
  let authMode: ParsedUrlState['authMode'] = null;
  if (authParam === 'login' || authParam === 'register-doctor' || authParam === 'register-patient') {
    authMode = authParam;
  }

  const langParam = searchParams.get('lang');
  const lang: Language | null = langParam === 'np' ? 'np' : langParam === 'en' ? 'en' : null;
  const subTab = searchParams.get('subtab') || searchParams.get('section');
  const searchQuery = searchParams.get('q') || searchParams.get('search');

  return {
    tab: detectedTab,
    doctorId,
    hospitalId,
    authMode,
    lang,
    subTab,
    searchQuery
  };
}

/**
 * Formats dynamic page title (strictly 30–60 chars in English) based on active tab & language
 */
export function getTabDocumentTitle(tab: string, language: Language = 'en'): string {
  const isNp = language === 'np';
  switch (tab) {
    case 'dashboard':
      return isNp ? 'स्वास्थ्य ड्यासबोर्ड | XENON HEALTH' : 'Patient Health & Vitals Dashboard | XENON HEALTH';
    case 'records':
      return isNp ? 'मेडिकल रेकर्ड र भाइटल्स | XENON HEALTH' : 'Medical Records & Vitals Vault | XENON HEALTH';
    case 'book':
      return isNp ? 'विशेषज्ञ डाक्टर बुकिङ | XENON HEALTH' : 'Book Specialist OPD Consultation | XENON HEALTH';
    case 'doctors':
      return isNp ? 'NMC प्रमाणित डाक्टर सूची | XENON HEALTH' : 'NMC Verified Doctors Nepal | XENON HEALTH';
    case 'hospitals':
      return isNp ? 'अस्पताल तथा आईसीयू सूची | XENON HEALTH' : 'Hospitals & Emergency ICU Nepal | XENON HEALTH';
    case 'lab':
      return isNp ? 'ल्याब र रेडियोलोजी रिपोर्ट | XENON HEALTH' : 'Diagnostic Lab & Radiology Reports | XENON HEALTH';
    case 'xenon':
      return isNp ? 'जेनोन AI स्वास्थ्य ट्राइएज | XENON HEALTH' : 'XENON HEALTH – AI Telemedicine & Doctors Nepal';
    case 'emergency':
      return isNp ? 'आपतकालीन १०२ एम्बुलेन्स | XENON HEALTH' : 'Emergency 102 Ambulance Nepal | XENON HEALTH';
    case 'offlineGuide':
      return isNp ? 'हिमाली प्राथमिक उपचार गाइड | XENON HEALTH' : 'Altitude Sickness First Aid Guide | XENON HEALTH';
    case 'locationMedevac':
      return isNp ? 'लाइभ जीपीएस अस्पताल र उद्धार नक्सा | XENON HEALTH' : 'Live GPS Hospital & Medevac Map | XENON HEALTH';
    case 'cmsAdmin':
      return 'Workspace | XENON HEALTH';
    case 'notFound':
      return 'Page Not Found | XENON HEALTH';
    default:
      return 'XENON HEALTH – AI Telemedicine & Doctors Nepal';
  }
}

/**
 * Provides targeted, keyword-rich meta descriptions (120–160 chars in English) for search snippets
 */
export function getTabMetaDescription(tab: string, language: Language = 'en'): string {
  const isNp = language === 'np';
  switch (tab) {
    case 'doctors':
      return isNp
        ? 'नेपाल मेडिकल काउन्सिल (NMC) बाट प्रमाणित विशेषज्ञ डाक्टरहरूको लाइसेन्स जाँच्नुहोस् र तत्काल भिडियो परामर्श लिनुहोस्।'
        : 'Search and verify Nepal Medical Council (NMC) registered specialist doctors, inspect credentials, and book OPD video consultations.';
    case 'emergency':
      return isNp
        ? 'नेपाल आपतकालीन १०२ एम्बुलेन्स सेवा, आपतकालीन वार्ड तथा जीवनरक्षक हटलाइन तत्काल सम्पर्क गर्नुहोस्।'
        : 'Instant 102 ambulance SOS dispatch in Nepal, live GPS trauma coordination, Nepal Army air rescue hotlines, and emergency contacts.';
    case 'hospitals':
      return isNp
        ? 'काठमाडौँ तथा नेपालभरिका अस्पतालहरू, आईसीयू बेड उपलब्धता तथा विशेषज्ञ सेवाहरूको विस्तृत विवरण।'
        : 'Explore accredited hospitals in Kathmandu and across Nepal with 24/7 ICU beds, trauma care, oxygen supply, and live GPS routing.';
    case 'offlineGuide':
      return isNp
        ? 'हिमाली यात्रामा लाग्ने लेक लाग्ने समस्या (AMS, HAPE, HACE) को प्राथमिक उपचार, रोकथाम तथा औषधी गाइड।'
        : 'Clinical high-altitude sickness (AMS, HAPE, HACE) first-aid protocols, Lake Louise calculator, and offline Nepal trekking safety.';
    case 'locationMedevac':
      return isNp
        ? 'तपाईंको जीपीएस स्थानबाट नजिकैको अस्पताल, एम्बुलेन्स मार्ग तथा हेलिकप्टर उद्धार बेस नक्सामा हेर्नुहोस्।'
        : 'Locate the nearest emergency hospitals, ambulance dispatch routes, and air medevac helipads across Nepal on an interactive map.';
    case 'dashboard':
      return isNp
        ? 'Apple Health र Samsung Health बाट मुटुको गति र SpO2 सिंक गर्नुहोस् र दैनिक स्वास्थ्य ट्र्याक गर्नुहोस्।'
        : 'Monitor daily heart rate and SpO2 from Apple Health or Samsung Health, review upcoming OPD visits, and access Xenon AI triage.';
    case 'records':
      return isNp
        ? 'तपाईंको डिजिटल मेडिकल रेकर्ड, भाइटल चेकलिस्ट तथा डिजिटल प्रेस्क्रिप्सन सुरक्षित रूपमा हेर्नुहोस्।'
        : 'Access your encrypted digital prescriptions, Apple & Samsung Health vitals history, and chronic care checklists in one vault.';
    case 'book':
      return isNp
        ? 'नेपालका प्रमाणित विशेषज्ञ डाक्टरहरूसँग अनलाइन भिडियो वा अस्पताल OPD अपोइन्टमेन्ट बुक गर्नुहोस्।'
        : 'Schedule online HD video or in-person OPD consultations with NMC-verified cardiologists, physicians, and specialists in Nepal.';
    case 'lab':
      return isNp
        ? 'रगत परीक्षण, एक्स-रे, एमआरआई तथा प्रयोगशाला रिपोर्टहरू सुरक्षित रूपमा भण्डारण र विश्लेषण गर्नुहोस्।'
        : 'Store, organize, and review blood panels, X-ray, MRI, and diagnostic lab reports securely with your Xenon Health profile.';
    case 'cmsAdmin':
      return 'Restricted clinical governance and content management console for XENON HEALTH.';
    case 'notFound':
      return 'The requested page does not exist on XENON HEALTH.';
    case 'xenon':
    default:
      return isNp
        ? 'नेपालका लागि AI टेलिमेडिसिन, NMC डाक्टर प्रमाणीकरण, १०२ एम्बुलेन्स तथा Apple/Samsung Health भाइटल्स सेवा।'
        : 'Consult NMC-verified doctors in Nepal, run 24/7 Xenon AI clinical triage, sync Apple & Samsung Health vitals, and find ICU care.';
  }
}

function upsertHeadLink(rel: string, href: string, hreflang?: string) {
  const selector = hreflang
    ? `link[rel="${rel}"][hreflang="${hreflang}"]`
    : `link[rel="${rel}"]:not([hreflang])`;
  let el = document.head.querySelector(selector) as HTMLLinkElement | null;
  if (!el) {
    el = document.createElement('link');
    el.rel = rel;
    if (hreflang) el.hreflang = hreflang;
    document.head.appendChild(el);
  }
  el.href = href;
}

/**
 * Dynamically pushes or replaces the URL in the browser without reloading the page
 * and updates canonical, hreflang, HTML lang, and OpenGraph/Twitter metadata.
 */
export function syncUrlWithState(
  tab: string,
  options?: {
    replace?: boolean;
    doctorId?: string | null;
    hospitalId?: string | null;
    searchQuery?: string | null;
    authMode?: string | null;
    lang?: Language;
  }
): void {
  if (typeof window === 'undefined') return;

  const basePath = tab === 'cmsAdmin' ? window.location.pathname : TAB_ROUTE_MAP[tab] || `/${tab}`;
  const urlParams = new URLSearchParams();

  if (options?.doctorId) {
    urlParams.set('doctor', options.doctorId);
  }
  if (options?.hospitalId) {
    urlParams.set('hospital', options.hospitalId);
  }
  if (options?.searchQuery) {
    urlParams.set('q', options.searchQuery);
  }
  if (options?.authMode) {
    urlParams.set('auth', options.authMode);
  }
  if (options?.lang && options.lang !== 'en' && tab !== 'cmsAdmin' && tab !== 'notFound') {
    urlParams.set('lang', options.lang);
  }

  const queryString = urlParams.toString();
  const targetUrl = tab === 'notFound' || tab === 'cmsAdmin'
    ? window.location.pathname
    : queryString
    ? `${basePath}?${queryString}`
    : basePath;

  const currentPathWithSearch = window.location.pathname + window.location.search;
  if (tab !== 'notFound' && tab !== 'cmsAdmin' && currentPathWithSearch !== targetUrl) {
    try {
      if (options?.replace) {
        window.history.replaceState({ tab }, '', targetUrl);
      } else {
        window.history.pushState({ tab }, '', targetUrl);
      }
    } catch (err) {
      console.warn('History navigation sync warning:', err);
    }
  }

  const activeLang: Language = tab === 'cmsAdmin' || tab === 'notFound' ? 'en' : options?.lang || 'en';
  document.documentElement.lang = activeLang === 'np' ? 'ne' : 'en';

  const docTitle = getTabDocumentTitle(tab, activeLang);
  const docDesc = getTabMetaDescription(tab, activeLang);
  const canonicalPath =
    options?.doctorId && (tab === 'doctors' || tab === 'book')
      ? `/doctors?doctor=${encodeURIComponent(options.doctorId)}`
      : options?.hospitalId && tab === 'hospitals'
      ? `/hospitals?hospital=${encodeURIComponent(options.hospitalId)}`
      : basePath;
  const canonicalUrl = `${window.location.origin}${canonicalPath}`;
  const isNoIndex = tab === 'cmsAdmin' || tab === 'notFound' || Boolean(options?.authMode);
  const robotsValue = isNoIndex
    ? 'noindex, nofollow, noarchive'
    : 'index, follow, max-snippet:-1, max-image-preview:large, max-video-preview:-1';

  document.title = docTitle;

  const metaDesc = document.querySelector('meta[name="description"]');
  if (metaDesc) metaDesc.setAttribute('content', docDesc);

  const metaRobots = document.querySelector('meta[name="robots"]');
  if (metaRobots) metaRobots.setAttribute('content', robotsValue);

  const metaGooglebot = document.querySelector('meta[name="googlebot"]');
  if (metaGooglebot) metaGooglebot.setAttribute('content', isNoIndex ? 'noindex, nofollow' : 'index, follow');

  const ogTitle = document.querySelector('meta[property="og:title"]');
  if (ogTitle) ogTitle.setAttribute('content', docTitle);

  const ogDesc = document.querySelector('meta[property="og:description"]');
  if (ogDesc) ogDesc.setAttribute('content', docDesc);

  const ogUrl = document.querySelector('meta[property="og:url"]');
  if (ogUrl) ogUrl.setAttribute('content', canonicalUrl);

  const twitterTitle = document.querySelector('meta[name="twitter:title"]');
  if (twitterTitle) twitterTitle.setAttribute('content', docTitle);

  const twitterDesc = document.querySelector('meta[name="twitter:description"]');
  if (twitterDesc) twitterDesc.setAttribute('content', docDesc);

  upsertHeadLink('canonical', canonicalUrl);
  const altJoin = canonicalUrl.includes('?') ? '&' : '?';
  upsertHeadLink('alternate', `${canonicalUrl}${altJoin}lang=en`, 'en');
  if (tab !== 'cmsAdmin' && tab !== 'notFound') {
    upsertHeadLink('alternate', `${canonicalUrl}${altJoin}lang=np`, 'ne');
  }
  upsertHeadLink('alternate', canonicalUrl, 'x-default');
}
