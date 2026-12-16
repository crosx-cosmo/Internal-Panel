import { Redis } from '@upstash/redis';
import { Ratelimit } from '@upstash/ratelimit';

export class UpstashConfigurationError extends Error {
  public readonly statusCode = 503;

  constructor(message: string) {
    super(message);
    this.name = 'UpstashConfigurationError';
  }
}

/**
 * Resolves Upstash Redis REST credentials from either standard Upstash variables
 * (UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN) or Vercel KV integration variables
 * (KV_REST_API_URL, KV_REST_API_TOKEN) and initializes Redis.fromEnv().
 * Fails safely with a clear server error when missing — never falls back to in-memory state.
 */
let cachedRedisKey = '';
let cachedRedisClient: Redis | null = null;
const cachedRateLimiters = new Map<string, Ratelimit>();

export function getUpstashRedis(): Redis {
  if (typeof window !== 'undefined') {
    throw new Error(
      'SECURITY VIOLATION: Upstash Redis client must only be used in server code.'
    );
  }

  const url = (
    process.env.UPSTASH_REDIS_REST_URL ||
    process.env.KV_REST_API_URL ||
    ''
  ).trim();
  const token = (
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    process.env.KV_REST_API_TOKEN ||
    ''
  ).trim();

  if (!url || !token) {
    throw new UpstashConfigurationError(
      'Upstash Redis environment variables are not configured. Set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN (or KV_REST_API_URL and KV_REST_API_TOKEN) in your server environment.'
    );
  }

  if (!process.env.UPSTASH_REDIS_REST_URL) {
    process.env.UPSTASH_REDIS_REST_URL = url;
  }
  if (!process.env.UPSTASH_REDIS_REST_TOKEN) {
    process.env.UPSTASH_REDIS_REST_TOKEN = token;
  }

  const credKey = `${url}\0${token}`;
  if (!cachedRedisClient || cachedRedisKey !== credKey) {
    cachedRedisClient = new Redis({ url, token });
    cachedRedisKey = credKey;
    cachedRateLimiters.clear();
  }

  return cachedRedisClient;
}

export type UpstashRateLimitBucket =
  | 'login_bruteforce'
  | 'api_v1'
  | 'tracking_click'
  | 'tracking_submission'
  | 'tracking_referral'
  | 'postback_ingest'
  | 'tracker_eval'
  | 'admin_mutation'
  | 'gemini_brief';

const BUCKET_CONFIG: Record<
  UpstashRateLimitBucket,
  { requests: number; window: `${number} s` | `${number} m` }
> = {
  login_bruteforce: { requests: 5, window: '15 m' },
  api_v1: { requests: 60, window: '60 s' },
  tracking_click: { requests: 180, window: '60 s' },
  tracking_submission: { requests: 30, window: '60 s' },
  tracking_referral: { requests: 30, window: '60 s' },
  postback_ingest: { requests: 120, window: '60 s' },
  tracker_eval: { requests: 60, window: '60 s' },
  admin_mutation: { requests: 90, window: '60 s' },
  gemini_brief: { requests: 20, window: '60 m' },
};

export interface UpstashRateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  resetEpochMs: number;
  retryAfterSeconds: number;
  headers: Record<string, string>;
}

/**
 * Stateless distributed rate limiting powered by @upstash/ratelimit and @upstash/redis.
 */
export async function checkUpstashRateLimit(
  bucket: UpstashRateLimitBucket,
  identifier: string
): Promise<UpstashRateLimitResult> {
  const redis = getUpstashRedis();
  const cfg = BUCKET_CONFIG[bucket];
  let ratelimit = cachedRateLimiters.get(bucket);
  if (!ratelimit) {
    ratelimit = new Ratelimit({
      redis,
      limiter: Ratelimit.slidingWindow(cfg.requests, cfg.window),
      analytics: false,
      prefix: `crosx:ratelimit:${bucket}`,
    });
    cachedRateLimiters.set(bucket, ratelimit);
  }

  const cleanId = (identifier || 'anonymous').trim().toLowerCase();
  const { success, limit, remaining, reset } = await ratelimit.limit(cleanId);
  const nowMs = Date.now();
  const retryAfterSeconds = success
    ? 0
    : Math.max(1, Math.ceil((reset - nowMs) / 1000));

  const headers: Record<string, string> = {
    'X-RateLimit-Limit': String(limit),
    'X-RateLimit-Remaining': String(Math.max(0, remaining)),
    'X-RateLimit-Reset': String(Math.ceil(reset / 1000)),
    'X-CrosX-Security-Shield': success ? 'VERIFIED' : 'RATE-LIMITED',
  };
  if (!success) {
    headers['Retry-After'] = String(retryAfterSeconds);
  }

  return {
    allowed: success,
    limit,
    remaining: Math.max(0, remaining),
    resetEpochMs: reset,
    retryAfterSeconds,
    headers,
  };
}

/**
 * Login brute-force limiter: 5 attempts per 15 minutes per IP + email pair.
 */
export async function checkLoginBruteForceLimit(
  ipAddress: string,
  email: string
): Promise<UpstashRateLimitResult> {
  const compositeKey = `${(ipAddress || '0.0.0.0').trim()}:${email.trim().toLowerCase()}`;
  return checkUpstashRateLimit('login_bruteforce', compositeKey);
}

export const REDIS_CACHE_KEYS = {
  BACKEND_SNAPSHOT: 'crosx:cache:backend_snapshot:v1',
  DASHBOARD_STATS: 'crosx:cache:dashboard_stats:v1',
  REPORTS_SUMMARY: 'crosx:cache:reports_summary:v1',
  PUBLIC_CATALOG: 'crosx:cache:public_catalog:v1',
} as const;

/**
 * Reads a JSON-serialized cached value from Upstash Redis.
 */
export async function getRedisCache<T>(key: string): Promise<T | null> {
  const redis = getUpstashRedis();
  const cached = await redis.get<T>(key);
  return cached ?? null;
}

/**
 * Stores a value in Upstash Redis with a short TTL (30–120 seconds).
 */
export async function setRedisCache<T>(
  key: string,
  value: T,
  ttlSeconds = 60
): Promise<void> {
  const redis = getUpstashRedis();
  const clampedTtl = Math.max(30, Math.min(120, Math.round(ttlSeconds)));
  await redis.set(key, value, { ex: clampedTtl });
}

/**
 * Invalidates cached Supabase reads (dashboard stats, reports, public catalog, and state snapshot) on writes.
 */
export async function invalidateSupabaseReadCaches(): Promise<void> {
  const redis = getUpstashRedis();
  await redis.del(
    REDIS_CACHE_KEYS.BACKEND_SNAPSHOT,
    REDIS_CACHE_KEYS.DASHBOARD_STATS,
    REDIS_CACHE_KEYS.REPORTS_SUMMARY,
    REDIS_CACHE_KEYS.PUBLIC_CATALOG
  );
}
