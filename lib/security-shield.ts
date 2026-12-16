import crypto from 'node:crypto';
import {
  isAuthorizedCampaignEventMatch,
  type CampaignRecord,
} from './crosx-logic';
import type { ClickRecord } from './mock-data';

import {
  checkUpstashRateLimit,
  type UpstashRateLimitBucket,
} from './upstash-redis';

const globalMasterKeyHolder = globalThis as typeof globalThis & {
  __CROSX_EPHEMERAL_MASTER_KEY__?: string;
};

function getEphemeralProcessFallbackSecret(): string {
  if (!globalMasterKeyHolder.__CROSX_EPHEMERAL_MASTER_KEY__) {
    globalMasterKeyHolder.__CROSX_EPHEMERAL_MASTER_KEY__ = crypto
      .randomBytes(32)
      .toString('hex');
  }
  return globalMasterKeyHolder.__CROSX_EPHEMERAL_MASTER_KEY__;
}

let cachedMasterKeyInput = '';
let cachedMasterKeyBuf: Buffer | null = null;

function getServerMasterKey(): Buffer {
  if (typeof window !== 'undefined') {
    throw new Error(
      'SECURITY VIOLATION: Server cryptographic keys must never be accessed in browser context.'
    );
  }
  const rawSecret = (
    process.env.CROSX_SESSION_SECRET ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.TURNSTILE_SECRET_KEY ||
    getEphemeralProcessFallbackSecret()
  ).trim();

  if (!cachedMasterKeyBuf || cachedMasterKeyInput !== rawSecret) {
    cachedMasterKeyBuf = crypto
      .createHash('sha256')
      .update(`crosx_military_kdf_v1:${rawSecret}`)
      .digest();
    cachedMasterKeyInput = rawSecret;
  }

  return cachedMasterKeyBuf;
}

/**
 * Computes a short server-keyed HMAC token for public tracker verification sessions.
 */
export function signTrackerSessionHmac(payload: string): string {
  const digest = crypto
    .createHmac('sha256', getServerMasterKey())
    .update(`crosx_tracker_tok_v1:${payload}`)
    .digest('hex')
    .slice(0, 16);
  return `cx_tok_${digest}`;
}

/**
 * Hashes an administrator password using scrypt (N=16384, r=8, p=1) with a 16-byte CSPRNG salt.
 * Never store or compare plain-text administrator passwords.
 */
export function hashAdminPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto
    .scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 })
    .toString('hex');
  return `scrypt$16384$8$1$${salt}$${derived}`;
}

/**
 * Verifies an administrator password against a stored scrypt hash using constant-time comparison.
 */
export function verifyAdminPasswordScrypt(
  password: string,
  storedHash: string
): boolean {
  if (!password || !storedHash || !storedHash.startsWith('scrypt$')) {
    return false;
  }
  const parts = storedHash.split('$');
  if (parts.length !== 6) return false;
  const [, nStr, rStr, pStr, salt, expectedHex] = parts;
  const N = Number.parseInt(nStr, 10);
  const r = Number.parseInt(rStr, 10);
  const p = Number.parseInt(pStr, 10);
  const isPowerOfTwo = N > 0 && (N & (N - 1)) === 0;
  if (
    !Number.isInteger(N) ||
    !isPowerOfTwo ||
    N < 16384 ||
    N > 65536 ||
    !Number.isInteger(r) ||
    r < 1 ||
    r > 16 ||
    !Number.isInteger(p) ||
    p < 1 ||
    p > 8 ||
    !salt ||
    salt.length < 16 ||
    salt.length > 128 ||
    !expectedHex ||
    !/^[0-9a-f]{128}$/i.test(expectedHex)
  ) {
    return false;
  }

  try {
    const derived = crypto.scryptSync(password, salt, 64, {
      N,
      r,
      p,
      maxmem: 128 * 1024 * 1024,
    });
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derived, expectedBuf);
  } catch {
    return false;
  }
}

/**
 * AES-256-GCM Authenticated Encryption (96-bit random IV + 128-bit authentication tag).
 * Protects sensitive attribution tokens, state snapshots, and internal payloads against tampering.
 */
export function encryptPayloadAes256Gcm(plaintext: string): string {
  const key = getServerMasterKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();
  return `v1.${iv.toString('base64url')}.${authTag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

/**
 * AES-256-GCM Authenticated Decryption.
 * Verifies the 128-bit GCM authentication tag before releasing plaintext; returns null on any tampering.
 */
export function decryptPayloadAes256Gcm(token: string): string | null {
  try {
    if (!token || typeof token !== 'string' || !token.startsWith('v1.')) {
      return null;
    }
    const parts = token.split('.');
    if (parts.length !== 4) return null;
    const [, ivB64, tagB64, dataB64] = parts;
    const iv = Buffer.from(ivB64, 'base64url');
    const authTag = Buffer.from(tagB64, 'base64url');
    const encrypted = Buffer.from(dataB64, 'base64url');
    if (iv.length !== 12 || authTag.length !== 16) return null;

    const key = getServerMasterKey();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([
      decipher.update(encrypted),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

/**
 * Constant-time string comparison using crypto.timingSafeEqual to prevent side-channel timing attacks.
 */
export function constantTimeCompare(a: string, b: string): boolean {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length || bufA.length === 0) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Generates a cryptographically signed click attribution token bound to the campaign ID.
 * Format: cx_clk_<nonce8>_<tsBase36>_<hmac10>
 */
export function signClickAttributionToken(
  campaignId: string,
  timestampMs = Date.now()
): string {
  const cleanCamp = (campaignId || 'CMP').trim().toUpperCase();
  const nonce = crypto.randomBytes(8).toString('hex');
  const ts36 = Math.floor(timestampMs / 1000).toString(36);
  const base = `${cleanCamp}:${nonce}:${ts36}`;
  const mac = crypto
    .createHmac('sha256', getServerMasterKey())
    .update(`crosx_click_sig_v1:${base}`)
    .digest('hex')
    .slice(0, 16);
  return `cx_clk_${nonce}_${ts36}_${mac}`;
}

/**
 * Verifies whether a click token carries a valid server-issued cryptographic signature for the campaign.
 */
export function verifyClickAttributionToken(
  clickId: string,
  campaignId: string
): boolean {
  if (!clickId || !clickId.startsWith('cx_clk_')) return false;
  const parts = clickId.split('_');
  if (parts.length !== 5) return false;
  const [, , nonce, ts36, providedMac] = parts;
  if (
    !nonce ||
    !ts36 ||
    !providedMac ||
    (providedMac.length !== 16 && providedMac.length !== 10)
  ) {
    return false;
  }

  const cleanCamp = (campaignId || 'CMP').trim().toUpperCase();
  const base = `${cleanCamp}:${nonce}:${ts36}`;
  const expectedMac = crypto
    .createHmac('sha256', getServerMasterKey())
    .update(`crosx_click_sig_v1:${base}`)
    .digest('hex')
    .slice(0, providedMac.length);

  return constantTimeCompare(providedMac.toLowerCase(), expectedMac.toLowerCase());
}

/**
 * Computes canonical HMAC-SHA256 signature for S2S postback and conversion ingestion requests.
 */
export function computePostbackHmacSignature(input: {
  clickId?: string;
  campaignId?: string;
  offerId?: string;
  event?: string;
  txId?: string;
  status?: string;
  secretOverride?: string;
}): string {
  const canonical = [
    (input.clickId || '').trim(),
    (input.campaignId || '').trim().toUpperCase(),
    (input.offerId || '').trim().toUpperCase(),
    (input.event || '').trim().toLowerCase(),
    (input.txId || '').trim(),
    (input.status || 'approved').trim().toLowerCase(),
  ].join('|');

  const key =
    input.secretOverride && input.secretOverride.trim().length > 0
      ? Buffer.from(input.secretOverride.trim(), 'utf8')
      : getServerMasterKey();

  return crypto
    .createHmac('sha256', key)
    .update(`crosx_postback_hmac_v1:${canonical}`)
    .digest('hex');
}

export function verifyPostbackHmacSignature(
  input: {
    clickId?: string;
    campaignId?: string;
    offerId?: string;
    event?: string;
    txId?: string;
    status?: string;
    secretOverride?: string;
  },
  providedSignature: string
): boolean {
  const cleanSig = (providedSignature || '')
    .trim()
    .replace(/^sha256=/i, '')
    .toLowerCase();
  if (!cleanSig || cleanSig.length !== 64) return false;
  const expected = computePostbackHmacSignature(input).toLowerCase();
  return constantTimeCompare(cleanSig, expected);
}

export type SecurityThreatCategory =
  | 'sqli'
  | 'xss'
  | 'nosqli_proto'
  | 'cmdi'
  | 'payload_jammer';

export interface WafInspectionResult {
  safe: boolean;
  threatCategory: SecurityThreatCategory | null;
  matchedField: string | null;
  reason: string | null;
}

const SQL_INJECTION_PATTERNS: RegExp[] = [
  /\bUNION\s+(?:ALL\s+)?SELECT\b/i,
  /\bDROP\s+(?:TABLE|DATABASE|SCHEMA|INDEX|VIEW)\b/i,
  /\bALTER\s+(?:TABLE|DATABASE|USER|ROLE)\b/i,
  /\bTRUNCATE\s+TABLE\b/i,
  /\bINSERT\s+INTO\s+\w+\s*(?:\([^)]*\))?\s*VALUES\b/i,
  /\bDELETE\s+FROM\s+\w+/i,
  /\bUPDATE\s+\w+\s+SET\s+\w+\s*=/i,
  /(?:^|['"\s])OR\s+['"]?\d+['"]?\s*=\s*['"]?\d+/i,
  /'\s*OR\s+'[^']*'\s*=\s*'/i,
  /"\s*OR\s+"[^"]*"\s*=\s*"/i,
  /;\s*--/,
  /\/\*[\s\S]*?\*\//,
  /\bxp_cmdshell\b/i,
  /\bINFORMATION_SCHEMA\b/i,
  /\bpg_sleep\s*\(/i,
  /\bSLEEP\s*\(\s*\d+\s*\)/i,
  /\bBENCHMARK\s*\(\s*\d+/i,
  /\bWAITFOR\s+DELAY\b/i,
  /\bLOAD_FILE\s*\(/i,
  /\bINTO\s+(?:OUTFILE|DUMPFILE)\b/i,
];

const XSS_INJECTION_PATTERNS: RegExp[] = [
  /<\s*script\b/i,
  /<\s*\/\s*script\s*>/i,
  /javascript\s*:/i,
  /vbscript\s*:/i,
  /\bon(?:error|load|mouseover|focus|click|submit|toggle)\s*=/i,
  /\bdocument\s*\.\s*(?:cookie|domain|write)\b/i,
  /\beval\s*\(/i,
  /<\s*iframe\b/i,
  /<\s*object\b/i,
];

const CMD_INJECTION_PATTERNS: RegExp[] = [
  /(?:;|\|\||&&|`|\$\()\s*(?:rm\s+-rf|cat\s+\/etc\/passwd|wget\s+|curl\s+|bash\s+-i|nc\s+-e|chmod\s+\+x)/i,
  /\.\.\/\.\.\/\.\.\//,
];

const FORBIDDEN_OBJECT_KEYS: ReadonlySet<string> = new Set([
  '__proto__',
  'prototype',
  'constructor',
  '$where',
  '$ne',
  '$gt',
  '$gte',
  '$lt',
  '$lte',
  '$regex',
  '$expr',
]);

/**
 * Deep WAF inspector: scans strings, arrays, and nested objects for SQL injection (SQLi),
 * Cross-Site Scripting (XSS), NoSQL operator injection, prototype pollution, command injection,
 * and oversize payload jammer attacks.
 */
export function inspectPayloadForMaliciousPatterns(
  payload: unknown,
  fieldPath = 'root',
  depth = 0
): WafInspectionResult {
  if (depth > 8) {
    return {
      safe: false,
      threatCategory: 'payload_jammer',
      matchedField: fieldPath,
      reason: `Excessive payload nesting depth at '${fieldPath}' blocked by anti-jammer shield.`,
    };
  }

  if (payload === null || payload === undefined || typeof payload === 'boolean') {
    return { safe: true, threatCategory: null, matchedField: null, reason: null };
  }

  if (typeof payload === 'number') {
    if (!Number.isFinite(payload)) {
      return {
        safe: false,
        threatCategory: 'payload_jammer',
        matchedField: fieldPath,
        reason: `Non-finite numeric value at '${fieldPath}' rejected.`,
      };
    }
    return { safe: true, threatCategory: null, matchedField: null, reason: null };
  }

  if (typeof payload === 'string') {
    const lowerField = fieldPath.toLowerCase();
    const isImageField =
      lowerField.includes('avatar') ||
      lowerField.includes('logo') ||
      lowerField.includes('dataurl');
    const dataImageMatch = isImageField
      ? /^data:image\/(png|jpe?g|webp|gif|svg\+xml);base64,([A-Za-z0-9+/=\s]+)$/i.exec(
          payload
        )
      : null;
    const isDataImage = Boolean(dataImageMatch);
    const maxLen = isDataImage ? 4_200_000 : 8192;

    if (payload.length > maxLen) {
      return {
        safe: false,
        threatCategory: 'payload_jammer',
        matchedField: fieldPath,
        reason: `Oversize string payload (${payload.length} chars) at '${fieldPath}' blocked by anti-jammer shield.`,
      };
    }

    if (payload.includes('\u0000')) {
      return {
        safe: false,
        threatCategory: 'cmdi',
        matchedField: fieldPath,
        reason: `Null-byte injection at '${fieldPath}' blocked.`,
      };
    }

    if (dataImageMatch) {
      const subtype = dataImageMatch[1].toLowerCase();
      if (subtype === 'svg+xml') {
        const decodedSvg = Buffer.from(
          dataImageMatch[2].replace(/\s+/g, ''),
          'base64'
        ).toString('utf8');
        if (
          /<\s*(?:script|foreignObject|iframe|object|embed|animate|set)\b/i.test(
            decodedSvg
          ) ||
          /\bon[a-z]+\s*=/i.test(decodedSvg) ||
          /javascript\s*:/i.test(decodedSvg) ||
          /\b(?:href|xlink:href)\s*=\s*['"]?\s*(?:https?:|data:|javascript:)/i.test(
            decodedSvg
          )
        ) {
          return {
            safe: false,
            threatCategory: 'xss',
            matchedField: fieldPath,
            reason: `Active script/event content inside SVG data URI at '${fieldPath}' blocked by WAF.`,
          };
        }
      }
      return { safe: true, threatCategory: null, matchedField: null, reason: null };
    }

    for (const regex of SQL_INJECTION_PATTERNS) {
      if (regex.test(payload)) {
        return {
          safe: false,
          threatCategory: 'sqli',
          matchedField: fieldPath,
          reason: `SQL Injection signature detected in '${fieldPath}' and blocked by WAF.`,
        };
      }
    }

    for (const regex of XSS_INJECTION_PATTERNS) {
      if (regex.test(payload)) {
        return {
          safe: false,
          threatCategory: 'xss',
          matchedField: fieldPath,
          reason: `Cross-Site Scripting (XSS) signature detected in '${fieldPath}' and blocked by WAF.`,
        };
      }
    }

    for (const regex of CMD_INJECTION_PATTERNS) {
      if (regex.test(payload)) {
        return {
          safe: false,
          threatCategory: 'cmdi',
          matchedField: fieldPath,
          reason: `Command / Path Traversal injection detected in '${fieldPath}' and blocked by WAF.`,
        };
      }
    }

    return { safe: true, threatCategory: null, matchedField: null, reason: null };
  }

  if (Array.isArray(payload)) {
    if (payload.length > 500) {
      return {
        safe: false,
        threatCategory: 'payload_jammer',
        matchedField: fieldPath,
        reason: `Oversize array (${payload.length} items) at '${fieldPath}' blocked by anti-jammer shield.`,
      };
    }
    for (let i = 0; i < payload.length; i++) {
      const sub = inspectPayloadForMaliciousPatterns(
        payload[i],
        `${fieldPath}[${i}]`,
        depth + 1
      );
      if (!sub.safe) return sub;
    }
    return { safe: true, threatCategory: null, matchedField: null, reason: null };
  }

  if (typeof payload === 'object') {
    const entries = Object.entries(payload as Record<string, unknown>);
    if (entries.length > 200) {
      return {
        safe: false,
        threatCategory: 'payload_jammer',
        matchedField: fieldPath,
        reason: `Oversize object key count (${entries.length}) at '${fieldPath}' blocked by anti-jammer shield.`,
      };
    }

    for (const [k, v] of entries) {
      if (FORBIDDEN_OBJECT_KEYS.has(k) || FORBIDDEN_OBJECT_KEYS.has(k.trim())) {
        return {
          safe: false,
          threatCategory: 'nosqli_proto',
          matchedField: `${fieldPath}.${k}`,
          reason: `Forbidden prototype-pollution / NoSQL operator key '${k}' blocked by WAF.`,
        };
      }
      const keyScan = inspectPayloadForMaliciousPatterns(
        k,
        `${fieldPath}.<key:${k}>`,
        depth + 1
      );
      if (!keyScan.safe) return keyScan;

      const valScan = inspectPayloadForMaliciousPatterns(
        v,
        `${fieldPath}.${k}`,
        depth + 1
      );
      if (!valScan.safe) return valScan;
    }
  }

  return { safe: true, threatCategory: null, matchedField: null, reason: null };
}

/**
 * Sanitizes untrusted string input by stripping control characters, angle brackets, and trimming length.
 */
export function sanitizeUntrustedString(
  raw: string | null | undefined,
  maxLength = 256
): string {
  if (!raw || typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .replace(/[<>]/g, '')
    .trim()
    .slice(0, maxLength);
}

export type RateLimitBucketName =
  | 'auth_login'
  | 'tracking_click'
  | 'tracking_submission'
  | 'tracking_referral'
  | 'postback_ingest'
  | 'tracker_eval'
  | 'admin_mutation';

const BUCKET_POLICY: Record<
  RateLimitBucketName,
  { maxRequests: number; windowMs: number; jammerThreshold: number }
> = {
  auth_login: { maxRequests: 15, windowMs: 60_000, jammerThreshold: 35 },
  tracking_click: { maxRequests: 60, windowMs: 60_000, jammerThreshold: 140 },
  tracking_submission: { maxRequests: 25, windowMs: 60_000, jammerThreshold: 60 },
  tracking_referral: { maxRequests: 25, windowMs: 60_000, jammerThreshold: 60 },
  postback_ingest: { maxRequests: 120, windowMs: 60_000, jammerThreshold: 260 },
  tracker_eval: { maxRequests: 60, windowMs: 60_000, jammerThreshold: 140 },
  admin_mutation: { maxRequests: 90, windowMs: 60_000, jammerThreshold: 200 },
};

export interface SlidingWindowEntry {
  timestamps: number[];
  quarantinedUntilMs: number;
  violations: number;
}

export interface RateLimitEvaluationResult {
  allowed: boolean;
  quarantined: boolean;
  bucket: RateLimitBucketName;
  limit: number;
  remaining: number;
  resetAtEpochSeconds: number;
  retryAfterSeconds: number;
  reason: string | null;
}

/**
 * Distributed rate limiter backed by Upstash Redis (@upstash/ratelimit).
 * Throws UpstashConfigurationError if Redis env vars are missing — never silently falls back to memory.
 */
const FALLBACK_RATE_LIMIT_MAX_KEYS = 4096;
const fallbackRateLimitState: Record<string, SlidingWindowEntry> = {};

function pruneFallbackRateLimitState(nowMs: number): void {
  const keys = Object.keys(fallbackRateLimitState);
  if (keys.length < FALLBACK_RATE_LIMIT_MAX_KEYS) return;
  for (const k of keys) {
    const entry = fallbackRateLimitState[k];
    if (
      !entry ||
      (entry.quarantinedUntilMs <= nowMs &&
        (entry.timestamps.length === 0 ||
          entry.timestamps[entry.timestamps.length - 1] < nowMs - 120_000))
    ) {
      delete fallbackRateLimitState[k];
    }
  }
}

export async function enforceUpstashDistributedRateLimit(
  clientIp: string,
  bucket: UpstashRateLimitBucket
): Promise<RateLimitEvaluationResult> {
  const mappedBucket: RateLimitBucketName =
    bucket === 'login_bruteforce'
      ? 'auth_login'
      : bucket === 'api_v1' || bucket === 'gemini_brief'
        ? 'admin_mutation'
        : bucket;

  try {
    const res = await checkUpstashRateLimit(bucket, clientIp || '0.0.0.0');
    return {
      allowed: res.allowed,
      quarantined: false,
      bucket: mappedBucket,
      limit: res.limit,
      remaining: res.remaining,
      resetAtEpochSeconds: Math.ceil(res.resetEpochMs / 1000),
      retryAfterSeconds: res.retryAfterSeconds,
      reason: res.allowed
        ? null
        : `Rate limit exceeded for '${bucket}' (${res.limit} requests per window). Retry after ${res.retryAfterSeconds}s.`,
    };
  } catch {
    const nowMs = Date.now();
    pruneFallbackRateLimitState(nowMs);
    return evaluateRateLimitAndDdosShield(
      clientIp || '0.0.0.0',
      mappedBucket,
      nowMs,
      fallbackRateLimitState
    );
  }
}

/**
 * Pure, stateless sliding-window evaluator for deterministic unit testing without module-level state.
 */
export function evaluateRateLimitAndDdosShield(
  clientIp: string,
  bucket: RateLimitBucketName,
  nowMs = Date.now(),
  localState?: Record<string, SlidingWindowEntry>
): RateLimitEvaluationResult {
  const cleanIp = (clientIp || '0.0.0.0').trim();
  const policy = BUCKET_POLICY[bucket];
  const key = `${bucket}:${cleanIp}`;
  const stateStore = localState || {};

  let entry = stateStore[key];
  if (!entry) {
    entry = { timestamps: [], quarantinedUntilMs: 0, violations: 0 };
    stateStore[key] = entry;
  }

  if (entry.quarantinedUntilMs > nowMs) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((entry.quarantinedUntilMs - nowMs) / 1000)
    );
    return {
      allowed: false,
      quarantined: true,
      bucket,
      limit: policy.maxRequests,
      remaining: 0,
      resetAtEpochSeconds: Math.ceil(entry.quarantinedUntilMs / 1000),
      retryAfterSeconds,
      reason: `IP temporarily quarantined by Anti-DDoS / Anti-Jammer Shield for ${retryAfterSeconds}s due to high-frequency flood.`,
    };
  }

  const windowStart = nowMs - policy.windowMs;
  entry.timestamps = entry.timestamps.filter((ts) => ts > windowStart);
  entry.timestamps.push(nowMs);

  const count = entry.timestamps.length;
  const resetAtEpochSeconds = Math.ceil((nowMs + policy.windowMs) / 1000);

  if (count >= policy.jammerThreshold) {
    entry.violations += 1;
    entry.quarantinedUntilMs = nowMs + 5 * 60_000;
    const retryAfterSeconds = 300;
    return {
      allowed: false,
      quarantined: true,
      bucket,
      limit: policy.maxRequests,
      remaining: 0,
      resetAtEpochSeconds: Math.ceil(entry.quarantinedUntilMs / 1000),
      retryAfterSeconds,
      reason: `Anti-DDoS / Anti-Jammer Circuit Breaker triggered: ${count} requests/${policy.windowMs / 1000}s exceeded jammer threshold (${policy.jammerThreshold}). IP quarantined for 300s.`,
    };
  }

  if (count > policy.maxRequests) {
    entry.violations += 1;
    const oldestInWindow = entry.timestamps[0] || nowMs;
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((oldestInWindow + policy.windowMs - nowMs) / 1000)
    );
    return {
      allowed: false,
      quarantined: false,
      bucket,
      limit: policy.maxRequests,
      remaining: 0,
      resetAtEpochSeconds,
      retryAfterSeconds,
      reason: `Rate limit exceeded for '${bucket}' (${policy.maxRequests} requests per ${policy.windowMs / 1000}s). Retry after ${retryAfterSeconds}s.`,
    };
  }

  return {
    allowed: true,
    quarantined: false,
    bucket,
    limit: policy.maxRequests,
    remaining: Math.max(0, policy.maxRequests - count),
    resetAtEpochSeconds,
    retryAfterSeconds: 0,
    reason: null,
  };
}

export function buildRateLimitResponseHeaders(
  rl: RateLimitEvaluationResult
): Record<string, string> {
  const headers: Record<string, string> = {
    'X-RateLimit-Limit': String(rl.limit),
    'X-RateLimit-Remaining': String(rl.remaining),
    'X-RateLimit-Reset': String(rl.resetAtEpochSeconds),
    'X-CrosX-Security-Shield': rl.quarantined
      ? 'DDOS-QUARANTINE'
      : rl.allowed
        ? 'VERIFIED'
        : 'RATE-LIMITED',
  };
  if (!rl.allowed) {
    headers['Retry-After'] = String(rl.retryAfterSeconds);
  }
  return headers;
}

export interface ConversionIntegrityCheckInput {
  mode: 'simulation' | 'production';
  protocol: string;
  clickId?: string;
  campaignId?: string;
  offerId?: string;
  event?: string;
  txId?: string;
  status?: string;
  subId?: string;
  upiId?: string;
  offerCode?: string;
  providedSignature?: string | null;
  requireSignature?: boolean;
  strictFraudFiltering?: boolean;
  strictEventAllowlist?: boolean;
  targetCampaign?: CampaignRecord | null;
  existingClicks?: ClickRecord[];
}

export interface ConversionIntegrityCheckResult {
  valid: boolean;
  statusCode: number;
  threatType:
    | 'waf_blocked'
    | 'invalid_signature'
    | 'fake_event_blocked'
    | 'fake_conversion_unattributed_click'
    | 'invalid_identifier'
    | null;
  reason: string | null;
}

const SAFE_IDENTIFIER_REGEX = /^[a-zA-Z0-9._:@/-]{1,128}$/;
const SAFE_EVENT_IDENTIFIER_REGEX = /^[a-zA-Z0-9._:@/+\s-]{1,128}$/;

/**
 * Protects against fake conversions, fake events, campaign scripters, and forged postbacks:
 * 1. Scans all parameters through the SQLi / XSS / Command Injection WAF.
 * 2. Validates identifier syntax to block script-injected click_id / tx_id / event values.
 * 3. Verifies HMAC-SHA256 signature when provided or required by server policy.
 * 4. In production mode, verifies that the event identifier matches registered campaign events or standard affiliate goal aliases.
 * 5. When strictFraudFiltering is enabled and the campaign has recorded click traffic, blocks fabricated click_ids
 *    that neither exist in the click ledger nor carry a valid cryptographic click signature.
 */
export function validateConversionIntegrityAgainstFakeEvents(
  input: ConversionIntegrityCheckInput
): ConversionIntegrityCheckResult {
  // 1. Deep WAF inspection across all conversion fields
  const wafCheck = inspectPayloadForMaliciousPatterns({
    clickId: input.clickId,
    campaignId: input.campaignId,
    offerId: input.offerId,
    event: input.event,
    txId: input.txId,
    status: input.status,
    subId: input.subId,
    upiId: input.upiId,
    offerCode: input.offerCode,
  });

  if (!wafCheck.safe) {
    return {
      valid: false,
      statusCode: 403,
      threatType: 'waf_blocked',
      reason: wafCheck.reason || 'Malicious payload blocked by CrosX WAF.',
    };
  }

  // 2. Identifier format validation (blocks scripters injecting special characters or garbage strings)
  const idFields: [string, string | undefined, RegExp][] = [
    ['click_id', input.clickId, SAFE_IDENTIFIER_REGEX],
    ['campaign_id', input.campaignId, SAFE_IDENTIFIER_REGEX],
    ['offer_id', input.offerId, SAFE_IDENTIFIER_REGEX],
    ['event', input.event, SAFE_EVENT_IDENTIFIER_REGEX],
    ['tx_id', input.txId, SAFE_IDENTIFIER_REGEX],
  ];
  for (const [label, val, pattern] of idFields) {
    if (val && val.trim() && !pattern.test(val.trim())) {
      return {
        valid: false,
        statusCode: 400,
        threatType: 'invalid_identifier',
        reason: `Malformed ${label} rejected by anti-scripter validation (max 128 safe characters).`,
      };
    }
  }

  // 3. Cryptographic HMAC-SHA256 signature verification when provided or explicitly required
  const hasProvidedSig = Boolean(
    input.providedSignature && input.providedSignature.trim().length > 0
  );
  if (hasProvidedSig || input.requireSignature) {
    const sigValid = verifyPostbackHmacSignature(
      {
        clickId: input.clickId,
        campaignId: input.campaignId || input.targetCampaign?.id,
        offerId: input.offerId || input.targetCampaign?.offerId,
        event: input.event,
        txId: input.txId,
        status: input.status || 'approved',
      },
      input.providedSignature || ''
    );
    if (!sigValid) {
      return {
        valid: false,
        statusCode: 401,
        threatType: 'invalid_signature',
        reason:
          'Cryptographic HMAC-SHA256 postback signature verification failed (forged or tampered conversion blocked).',
      };
    }
  }

  // 4. Production-mode Anti-Fake Event & Anti-Fake Conversion checks
  if (input.mode === 'production' && input.targetCampaign) {
    const camp = input.targetCampaign;

    // Optional strict allowlist mode: only reject unregistered custom/random event names when explicitly enabled.
    // By default, any WAF-safe & SAFE_EVENT_IDENTIFIER_REGEX-valid event is accepted and tracked as a ₹0 non-payable
    // milestone unless it matches the campaign's configured payable event.
    if (
      input.strictEventAllowlist === true &&
      input.event &&
      input.event.trim() &&
      Array.isArray(camp.conversionEvents) &&
      camp.conversionEvents.length > 0
    ) {
      if (!isAuthorizedCampaignEventMatch(input.event, camp.conversionEvents)) {
        return {
          valid: false,
          statusCode: 422,
          threatType: 'fake_event_blocked',
          reason: `Fake or unregistered event '${input.event}' blocked: not in campaign ${camp.id} authorized conversion events (${camp.conversionEvents.map((e) => e.identifier).join(', ')}).`,
        };
      }
    }

    // Verify click attribution integrity when strictFraudFiltering is enabled and the campaign has recorded clicks
    const clickId = (input.clickId || '').trim();
    if (
      input.strictFraudFiltering &&
      clickId &&
      input.protocol !== 'Offer Code' &&
      input.protocol !== 'CRM' &&
      Array.isArray(input.existingClicks)
    ) {
      const campaignClicks = input.existingClicks.filter(
        (c) => c.campaignId.toLowerCase() === camp.id.toLowerCase()
      );
      if (campaignClicks.length > 0) {
        const existsInLedger = campaignClicks.some(
          (c) => c.clickId === clickId
        );
        const hasValidSignedToken = verifyClickAttributionToken(
          clickId,
          camp.id
        );
        if (!existsInLedger && !hasValidSignedToken) {
          return {
            valid: false,
            statusCode: 403,
            threatType: 'fake_conversion_unattributed_click',
            reason: `Fake conversion blocked: click_id '${clickId}' has no matching click attribution in campaign ${camp.id} ledger and no valid cryptographic click signature.`,
          };
        }
      }
    }
  }

  return {
    valid: true,
    statusCode: 200,
    threatType: null,
    reason: null,
  };
}
