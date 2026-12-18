/**
 * Edge-compatible perimeter security helpers (zero Node.js built-in imports).
 * Shared across Next.js middleware, API routes, client redirect guards, and unit tests.
 */

export const ZERO_SEO_ROBOTS_HEADER =
  'noindex, nofollow, noarchive, nosnippet, noimageindex';

const BLOCKED_PROBE_PATH_PATTERNS: RegExp[] = [
  /\.\.(?:\/|\\|%2f|%5c)/i,
  /%2e%2e/i,
  /%252e/i,
  /%00/,
  /\\/,
  /(?:^|\/)\.(?:env|git|svn|hg|htaccess|htpasswd|ds_store|npmrc|dockerignore|aws|ssh|vscode)(?:\/|$|\.)/i,
  /(?:^|\/)(?:wp-admin|wp-login|wp-content|wp-includes|xmlrpc\.php|phpmyadmin|pma|adminer|cgi-bin|server-status|server-info|actuator|boaform|eval-stdin\.php|vendor\/phpunit|telescope|horizon|config\.php|wp-config)(?:\/|$|\.)/i,
  /\.(?:sql|bak|old|orig|swp|dump|log|ini|yml|yaml|toml|pem|key|crt|p12|pfx|env|sh|bat|ps1)$/i,
  /(?:^|\/)(?:dockerfile|docker-compose|package-lock\.json|bun\.lock|yarn\.lock|composer\.json|id_rsa)$/i,
];

const MALICIOUS_SCANNER_UA_PATTERNS: RegExp[] = [
  /sqlmap/i,
  /\bnikto\b/i,
  /\bnmap\b/i,
  /\bmasscan\b/i,
  /\bzgrab\b/i,
  /\bdirbuster\b/i,
  /\bgobuster\b/i,
  /\bferoxbuster\b/i,
  /\bffuf\b/i,
  /\bwpscan\b/i,
  /\bacunetix\b/i,
  /\bnessus\b/i,
  /\bopenvas\b/i,
  /\bnuclei\b/i,
  /\bhydra\b/i,
  /\bmedusa\b/i,
  /\bburpsuite\b/i,
  /\bcommix\b/i,
  /\bwfuzz\b/i,
  /\bhavij\b/i,
  /\barachni\b/i,
  /\bnetsparker\b/i,
  /\bjaeles\b/i,
  /\bsubfinder\b/i,
  /\bamass\b/i,
];

const SEO_AND_AI_CRAWLER_UA_PATTERNS: RegExp[] = [
  /googlebot/i,
  /bingbot/i,
  /duckduckbot/i,
  /baiduspider/i,
  /yandexbot/i,
  /sogou/i,
  /exabot/i,
  /\bslurp\b/i,
  /ahrefsbot/i,
  /semrushbot/i,
  /mj12bot/i,
  /dotbot/i,
  /petalbot/i,
  /dataforseobot/i,
  /blexbot/i,
  /gptbot/i,
  /chatgpt-user/i,
  /ccbot/i,
  /claudebot/i,
  /anthropic-ai/i,
  /bytespider/i,
  /perplexitybot/i,
  /applebot-extended/i,
  /amazonbot/i,
  /meta-externalagent/i,
  /omgili/i,
  /diffbot/i,
];

const ALLOWED_NATIVE_DEEP_LINK_SCHEMES = new Set([
  'intent:',
  'upi:',
  'market:',
  'tg:',
  'whatsapp:',
  'phonepe:',
  'paytmmp:',
  'gpay:',
]);

const PRIVATE_OR_METADATA_HOST_PATTERNS: RegExp[] = [
  /^localhost$/i,
  /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/,
  /^0\.\d{1,3}\.\d{1,3}\.\d{1,3}$/,
  /^\[?::(?:1)?\]?$/,
  /^\[?(?:fc|fd)[0-9a-f]{2}:/i,
  /^\[?fe[89ab][0-9a-f]:/i,
  /^\[?::ffff:(?:127|10|0|169\.254|192\.168|172\.(?:1[6-9]|2\d|3[0-1])|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7]))/i,
  /^169\.254\.\d{1,3}\.\d{1,3}$/,
  /^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/,
  /^100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d{1,3}\.\d{1,3}$/,
  /^172\.(?:1[6-9]|2\d|3[0-1])\.\d{1,3}\.\d{1,3}$/,
  /^192\.168\.\d{1,3}\.\d{1,3}$/,
  /^0x[0-9a-f]+$/i,
  /^\d+$/,
  /\.internal$/i,
  /\.local$/i,
];

export function isBlockedExploitProbePath(rawPathname: string): boolean {
  if (!rawPathname || typeof rawPathname !== 'string') return false;
  let decoded = rawPathname;
  try {
    decoded = decodeURIComponent(rawPathname);
  } catch {
    // Malformed percent-encoding is itself a probe/evasion signal
    return true;
  }
  const candidates = [rawPathname, decoded];
  for (const candidate of candidates) {
    if (candidate.includes('\u0000')) return true;
    for (const pattern of BLOCKED_PROBE_PATH_PATTERNS) {
      if (pattern.test(candidate)) {
        return true;
      }
    }
  }
  return false;
}

export function isMaliciousScannerUserAgent(
  userAgent: string | null | undefined
): boolean {
  if (!userAgent || typeof userAgent !== 'string') return false;
  for (const pattern of MALICIOUS_SCANNER_UA_PATTERNS) {
    if (pattern.test(userAgent)) {
      return true;
    }
  }
  return false;
}

export function isSearchEngineOrAiCrawlerUserAgent(
  userAgent: string | null | undefined
): boolean {
  if (!userAgent || typeof userAgent !== 'string') return false;
  for (const pattern of SEO_AND_AI_CRAWLER_UA_PATTERNS) {
    if (pattern.test(userAgent)) {
      return true;
    }
  }
  return false;
}

export function isSafeExternalRedirectUrl(
  rawUrl: string | null | undefined,
  allowNativeDeepLinks = false
): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 4096) return false;
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return false;

  // Explicitly block dangerous schemes
  if (/^(?:javascript|data|vbscript|file|blob):/i.test(trimmed)) {
    return false;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  const protocol = parsed.protocol.toLowerCase();
  if (protocol === 'https:' || protocol === 'http:') {
    const hostname = parsed.hostname.toLowerCase();
    if (!hostname) return false;
    for (const blocked of PRIVATE_OR_METADATA_HOST_PATTERNS) {
      if (blocked.test(hostname)) {
        return false;
      }
    }
    return true;
  }

  if (allowNativeDeepLinks && ALLOWED_NATIVE_DEEP_LINK_SCHEMES.has(protocol)) {
    return !/javascript\s*:/i.test(trimmed);
  }

  return false;
}

export interface SameOriginMutationCheckInput {
  origin?: string | null;
  referer?: string | null;
  host?: string | null;
  forwardedHost?: string | null;
  trustedProxy?: boolean;
  allowedOrigins?: string[];
  requestedWith?: string | null;
  hasBearerOrApiKey?: boolean;
  hasSessionHeader?: boolean;
}

export function isSameOriginMutationRequest(
  input: SameOriginMutationCheckInput
): boolean {
  const requestedWith = (input.requestedWith || '').trim().toLowerCase();
  const originOrReferer = (input.origin || input.referer || '').trim();

  if (input.hasBearerOrApiKey || input.hasSessionHeader) {
    return true;
  }

  if (!originOrReferer) {
    return true;
  }

  let parsedOrigin: URL;
  try {
    parsedOrigin = new URL(originOrReferer);
  } catch {
    return false;
  }

  if (Array.isArray(input.allowedOrigins) && input.allowedOrigins.length > 0) {
    const normalizedOrigin = parsedOrigin.origin.toLowerCase();
    const normalizedOriginHost = parsedOrigin.host.toLowerCase();
    for (const candidate of input.allowedOrigins) {
      const cleanCandidate = String(candidate || '').trim().toLowerCase();
      if (!cleanCandidate) continue;
      if (
        cleanCandidate === normalizedOrigin ||
        cleanCandidate === normalizedOriginHost
      ) {
        return true;
      }
    }
  }

  const trustedForwardedHost =
    input.trustedProxy === false ? '' : (input.forwardedHost || '').trim();
  const rawHost = (trustedForwardedHost || input.host || '').trim();
  if (!rawHost) {
    return requestedWith === 'crosx-internal-client';
  }

  const hostClean = rawHost.split(',')[0].trim().toLowerCase();
  const originHost = parsedOrigin.host.toLowerCase();
  const originHostname = parsedOrigin.hostname.toLowerCase();

  if (originHost === hostClean) {
    return true;
  }

  const hostWithoutPort = hostClean.split(':')[0];
  const isLocalHost =
    hostWithoutPort === 'localhost' ||
    hostWithoutPort === '127.0.0.1' ||
    hostWithoutPort === '0.0.0.0';
  const isLocalOrigin =
    originHostname === 'localhost' ||
    originHostname === '127.0.0.1' ||
    originHostname === '0.0.0.0';

  if (isLocalHost && isLocalOrigin) {
    return true;
  }

  return false;
}
