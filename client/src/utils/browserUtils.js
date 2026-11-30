/**
 * StudyShield Browser & Restriction Engine Utilities
 * Centralized RFC-compliant domain matching, URL normalization, and security checks.
 */

// Default restricted domains when none explicitly provided
export const STANDARD_BLOCKED_DOMAINS = [
  'youtube.com',
  'instagram.com',
  'tiktok.com',
  'snapchat.com',
  'threads.net',
  'facebook.com',
  'twitter.com',
  'x.com',
  'reddit.com',
  'netflix.com',
  'hulu.com',
  'primevideo.com'
];

// App name to canonical domain map
export const APP_DOMAIN_MAP = {
  'youtube': 'youtube.com',
  'instagram': 'instagram.com',
  'tiktok': 'tiktok.com',
  'snapchat': 'snapchat.com',
  'threads': 'threads.net',
  'facebook': 'facebook.com',
  'twitter': 'twitter.com',
  'x': 'x.com',
  'reddit': 'reddit.com',
  'netflix': 'netflix.com'
};

// Dangerous URI schemes that must be strictly rejected
const DANGEROUS_SCHEMES = [
  'javascript:',
  'data:',
  'file:',
  'vbscript:',
  'blob:',
  'about:',
  'chrome:',
  'view-source:'
];

/**
 * Checks if a URL string contains dangerous or unsupported protocol schemes.
 */
export function isDangerousScheme(rawInput) {
  if (!rawInput || typeof rawInput !== 'string') return false;
  const trimmed = rawInput.trim().toLowerCase();
  return DANGEROUS_SCHEMES.some(scheme => trimmed.startsWith(scheme));
}

/**
 * Extracts and cleans hostname from a raw URL or domain string.
 */
export function extractHostname(urlOrHost) {
  if (!urlOrHost || typeof urlOrHost !== 'string') return '';
  let str = urlOrHost.trim().toLowerCase();

  // If protocol-relative or starts with www., prepend https:// for parsing
  if (str.startsWith('//')) {
    str = 'https:' + str;
  } else if (!/^https?:\/\//i.test(str)) {
    str = 'https://' + str;
  }

  try {
    const parsed = new URL(str);
    return parsed.hostname.toLowerCase();
  } catch (e) {
    // Fallback: strip paths and ports manually
    return str.replace(/^https?:\/\//i, '').split('/')[0].split('?')[0].split(':')[0];
  }
}

/**
 * Centralized Domain Restriction Matcher (Parsed hostname matching, NOT substring).
 * 
 * Rules:
 * - youtube.com -> MATCHES youtube.com, www.youtube.com, m.youtube.com
 * - DOES NOT MATCH youtube.com.example.org
 * - DOES NOT MATCH notyoutube.com
 * - DOES NOT MATCH fakeyoutube.com
 */
export function isHostRestricted(targetUrlOrHost, blockedList = STANDARD_BLOCKED_DOMAINS) {
  if (!targetUrlOrHost) return false;

  const targetHost = extractHostname(targetUrlOrHost);
  if (!targetHost) return false;

  const normalizedBlockedList = (Array.isArray(blockedList) && blockedList.length > 0 ? blockedList : STANDARD_BLOCKED_DOMAINS)
    .map(entry => {
      if (!entry || typeof entry !== 'string') return '';
      const clean = entry.trim().toLowerCase();
      // Map friendly app names (e.g. 'YouTube' -> 'youtube.com')
      if (APP_DOMAIN_MAP[clean]) return APP_DOMAIN_MAP[clean];
      return clean.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0].split(':')[0];
    })
    .filter(Boolean);

  return normalizedBlockedList.some(blockedDomain => {
    // 1. Exact hostname match: "youtube.com" === "youtube.com"
    if (targetHost === blockedDomain) return true;

    // 2. Subdomain match: "www.youtube.com" ends with ".youtube.com"
    if (targetHost.endsWith('.' + blockedDomain)) return true;

    return false;
  });
}

/**
 * Builds search engine URL for a query string based on user's configured engine.
 */
export function getSearchEngineUrl(query, engine = 'duckduckgo') {
  const q = encodeURIComponent((query || '').trim());
  switch ((engine || '').toLowerCase()) {
    case 'google':
      return `https://www.google.com/search?q=${q}`;
    case 'bing':
      return `https://www.bing.com/search?q=${q}`;
    case 'wikipedia':
      return `https://en.wikipedia.org/wiki/Special:Search?search=${q}`;
    case 'duckduckgo':
    default:
      return `https://duckduckgo.com/?q=${q}`;
  }
}

/**
 * Normalizes user input from the address bar into a valid URL or search engine query.
 * 
 * Returns:
 * {
 *   isValid: boolean,
 *   isSearch: boolean,
 *   isDangerousScheme: boolean,
 *   url: string,
 *   hostname: string,
 *   displayUrl: string,
 *   query?: string,
 *   error?: string
 * }
 */
export function normalizeInputToUrl(input, searchEngine = 'duckduckgo') {
  if (!input || typeof input !== 'string' || !input.trim()) {
    return {
      isValid: false,
      isSearch: false,
      isDangerousScheme: false,
      url: '',
      hostname: '',
      displayUrl: '',
      error: 'Empty input.'
    };
  }

  const raw = input.trim();

  // 1. Check for dangerous schemes (javascript:, file:, data:, etc.)
  if (isDangerousScheme(raw)) {
    return {
      isValid: false,
      isSearch: false,
      isDangerousScheme: true,
      url: '',
      hostname: '',
      displayUrl: raw,
      error: 'Unsafe protocol blocked. Only standard HTTP and HTTPS websites are permitted.'
    };
  }

  // 2. Detect plain search queries:
  // - Contains spaces
  // - Does not contain a dot
  // - Starts with '?' or search keywords
  const hasSpaces = /\s/.test(raw);
  const hasDot = raw.includes('.');
  const isExplicitSearch = raw.startsWith('?') || raw.startsWith('search ');

  if (hasSpaces || !hasDot || isExplicitSearch) {
    const cleanQuery = raw.replace(/^\?|^search\s+/i, '').trim();
    const searchUrl = getSearchEngineUrl(cleanQuery, searchEngine);
    const host = extractHostname(searchUrl);

    return {
      isValid: true,
      isSearch: true,
      isDangerousScheme: false,
      url: searchUrl,
      hostname: host,
      displayUrl: cleanQuery,
      query: cleanQuery
    };
  }

  // 3. Normalize domain or full URL
  let candidate = raw;
  if (!/^https?:\/\//i.test(candidate)) {
    // Default to HTTPS
    candidate = 'https://' + candidate;
  }

  try {
    const parsed = new URL(candidate);

    // Only allow http: and https: protocols
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        isValid: false,
        isSearch: false,
        isDangerousScheme: true,
        url: '',
        hostname: '',
        displayUrl: raw,
        error: `Protocol "${parsed.protocol}" is not supported. Only HTTP and HTTPS are permitted.`
      };
    }

    // Hostname must be valid and contain at least one dot or be localhost
    if (!parsed.hostname || (!parsed.hostname.includes('.') && parsed.hostname !== 'localhost')) {
      const searchUrl = getSearchEngineUrl(raw, searchEngine);
      return {
        isValid: true,
        isSearch: true,
        isDangerousScheme: false,
        url: searchUrl,
        hostname: extractHostname(searchUrl),
        displayUrl: raw,
        query: raw
      };
    }

    return {
      isValid: true,
      isSearch: false,
      isDangerousScheme: false,
      url: parsed.href,
      hostname: parsed.hostname.toLowerCase(),
      displayUrl: parsed.href
    };
  } catch (err) {
    // Malformed URL -> fallback to search query
    const searchUrl = getSearchEngineUrl(raw, searchEngine);
    return {
      isValid: true,
      isSearch: true,
      isDangerousScheme: false,
      url: searchUrl,
      hostname: extractHostname(searchUrl),
      displayUrl: raw,
      query: raw
    };
  }
}

/**
 * Returns a human-friendly display label for a URL.
 */
export function formatDisplayUrl(url) {
  if (!url) return '';
  return url
    .replace(/^https?:\/\//i, '')
    .replace(/^www\./i, '')
    .replace(/\/$/, '');
}
