import crypto from 'node:crypto';
import {
  ADMIN_ROLE_DEFINITIONS,
  mergeAuthActivityLogs,
  type AdminRoleCode,
  type AuthLoginAttemptRecord,
  type BruteForceState,
  type ProvisionedAdminAccount,
  type VerifiedAdminSession,
} from './auth-rbac';
import { getSupabaseServerClient } from './supabase-server';
import { getUpstashRedis } from './upstash-redis';

export const CROSX_SESSION_COOKIE = 'crosx_admin_session';
export const CROSX_SESSION_HEADER = 'x-crosx-session-token';

const REDIS_SESSION_PREFIX = 'crosx:session:';
const REDIS_SESSION_META_PREFIX = 'crosx:session_meta:';
const REDIS_SESSIONS_INDEX_KEY = 'crosx:sessions:active_ids';
const REDIS_ADMIN_SESSIONS_PREFIX = 'crosx:admin_sessions:';
const REDIS_BRUTEFORCE_PREFIX = 'crosx:bruteforce:';
const REDIS_AUDIT_LIST_KEY = 'crosx:audit_logs:recent';
const REDIS_AUTH_ATTEMPTS_LIST_KEY = 'crosx:auth_login_attempts:recent';
const REDIS_AUTH_ATTEMPTS_CLEARED_AT_KEY = 'crosx:auth_login_attempts:cleared_at';

let inMemoryAuthLoginAttempts: AuthLoginAttemptRecord[] = [];
let inMemoryAuthLogsClearedAt: string | null = null;

export class SessionConfigurationError extends Error {
  public readonly statusCode = 503;

  constructor(message: string) {
    super(message);
    this.name = 'SessionConfigurationError';
  }
}

function getSessionHmacSecret(): string {
  const explicit = (process.env.CROSX_SESSION_SECRET || '').trim();
  if (explicit.length >= 32) {
    return explicit;
  }
  const serverEnvSeed = (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.KV_REST_API_TOKEN ||
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    ''
  ).trim();
  if (serverEnvSeed.length >= 16) {
    return crypto
      .createHash('sha256')
      .update(`crosx_session_hmac_v1:${serverEnvSeed}`)
      .digest('hex');
  }
  throw new SessionConfigurationError(
    'Server configuration error: CROSX_SESSION_SECRET environment variable must be set and at least 32 characters long.'
  );
}

export interface ServerAuditLogRecord {
  id: string;
  actorEmail: string;
  actorRole: AdminRoleCode | 'unauthenticated';
  eventCategory: 'auth' | 'security' | 'administration' | 'database';
  eventAction: string;
  targetResource: string;
  ipAddress: string;
  timestamp: string;
}

export interface ActiveSessionRecord {
  sessionId: string;
  adminId: string;
  email: string;
  fullName: string;
  roleCode: AdminRoleCode;
  ipAddress: string;
  userAgent: string;
  issuedAt: string;
  expiresAt: string;
  revokedAt: string | null;
}

export function isValidSessionIdFormat(
  value: string | null | undefined
): boolean {
  return typeof value === 'string' && /^SES-[A-Za-z0-9_-]{8,96}$/.test(value.trim());
}

/**
 * Persists an operational audit event to Supabase PostgreSQL (public.admin_audit_logs)
 * and pushes to Upstash Redis recent audit list (TTL 24h).
 */
export async function recordAudit(
  actorEmail: string,
  actorRole: AdminRoleCode | 'unauthenticated',
  eventCategory: ServerAuditLogRecord['eventCategory'],
  eventAction: string,
  targetResource: string,
  ipAddress: string
): Promise<void> {
  const entry: ServerAuditLogRecord = {
    id: `AUD-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    actorEmail,
    actorRole,
    eventCategory,
    eventAction,
    targetResource,
    ipAddress,
    timestamp: new Date().toISOString(),
  };

  const supabase = getSupabaseServerClient();
  if (supabase) {
    try {
      await supabase.from('admin_audit_logs').insert({
        id: entry.id,
        actor_email: entry.actorEmail,
        actor_role: entry.actorRole,
        event_category: entry.eventCategory,
        event_action: entry.eventAction,
        target_resource: entry.targetResource,
        ip_address: entry.ipAddress,
        created_at: entry.timestamp,
      });
    } catch {
      // Non-fatal if table is initializing
    }
  }

  try {
    const redis = getUpstashRedis();
    await redis.lpush(REDIS_AUDIT_LIST_KEY, JSON.stringify(entry));
    await redis.ltrim(REDIS_AUDIT_LIST_KEY, 0, 99);
    await redis.expire(REDIS_AUDIT_LIST_KEY, 24 * 60 * 60);
  } catch {
    // Non-fatal if audit cache write fails
  }
}

export async function listRecentServerAuditLogs(
  limit = 40
): Promise<ServerAuditLogRecord[]> {
  const supabase = getSupabaseServerClient();
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('admin_audit_logs')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(limit);
      if (!error && Array.isArray(data) && data.length > 0) {
        return data.map((row: Record<string, unknown>) => ({
          id: String(row.id || `AUD-${Date.now()}`),
          actorEmail: String(row.actor_email || 'admin@as.crosx.in'),
          actorRole: (row.actor_role as AdminRoleCode) || 'admin',
          eventCategory:
            (row.event_category as ServerAuditLogRecord['eventCategory']) ||
            'security',
          eventAction: String(row.event_action || ''),
          targetResource: String(row.target_resource || ''),
          ipAddress: String(row.ip_address || '0.0.0.0'),
          timestamp: String(row.created_at || new Date().toISOString()),
        }));
      }
    } catch {
      // Fall through to Redis audit cache
    }
  }

  const redis = getUpstashRedis();
  const rawItems = await redis.lrange<string | ServerAuditLogRecord>(
    REDIS_AUDIT_LIST_KEY,
    0,
    Math.max(0, limit - 1)
  );
  if (!Array.isArray(rawItems)) return [];
  const parsed: ServerAuditLogRecord[] = [];
  for (const item of rawItems) {
    if (typeof item === 'string') {
      try {
        parsed.push(JSON.parse(item) as ServerAuditLogRecord);
      } catch {
        // skip invalid entry
      }
    } else if (item && typeof item === 'object') {
      parsed.push(item as ServerAuditLogRecord);
    }
  }
  return parsed;
}

/**
 * Persists an authentication login attempt in Upstash Redis (30-day rolling list)
 * with an in-memory fallback ring buffer so Authentication Activity Logs remain
 * available even if Supabase table schemas differ or lag.
 */
export async function recordAuthLoginAttemptInRedis(
  attempt: AuthLoginAttemptRecord
): Promise<void> {
  inMemoryAuthLoginAttempts = mergeAuthActivityLogs(
    [attempt],
    inMemoryAuthLoginAttempts,
    100
  );

  try {
    const redis = getUpstashRedis();
    await redis.lpush(REDIS_AUTH_ATTEMPTS_LIST_KEY, JSON.stringify(attempt));
    await redis.ltrim(REDIS_AUTH_ATTEMPTS_LIST_KEY, 0, 99);
    await redis.expire(REDIS_AUTH_ATTEMPTS_LIST_KEY, 30 * 24 * 60 * 60);
  } catch {
    // In-memory ring buffer retains the event if Redis is temporarily unavailable
  }
}

export async function listAuthLoginAttemptsFromRedis(
  limit = 50
): Promise<AuthLoginAttemptRecord[]> {
  let redisEntries: AuthLoginAttemptRecord[] = [];
  try {
    const redis = getUpstashRedis();
    const rawItems = await redis.lrange<string | AuthLoginAttemptRecord>(
      REDIS_AUTH_ATTEMPTS_LIST_KEY,
      0,
      Math.max(0, limit - 1)
    );
    if (Array.isArray(rawItems)) {
      for (const item of rawItems) {
        if (typeof item === 'string') {
          try {
            const parsed = JSON.parse(item) as AuthLoginAttemptRecord;
            if (parsed && parsed.id && parsed.email) {
              redisEntries.push(parsed);
            }
          } catch {
            // Skip malformed JSON item
          }
        } else if (item && typeof item === 'object' && item.id && item.email) {
          redisEntries.push(item as AuthLoginAttemptRecord);
        }
      }
    }
  } catch {
    // Fall back to in-memory ring buffer
  }

  return mergeAuthActivityLogs(redisEntries, inMemoryAuthLoginAttempts, limit);
}

export async function getAuthLogsClearedAtFromRedis(): Promise<string | null> {
  try {
    const redis = getUpstashRedis();
    const val = await redis.get<string>(REDIS_AUTH_ATTEMPTS_CLEARED_AT_KEY);
    if (typeof val === 'string' && val.trim()) {
      return val.trim();
    }
  } catch {
    // Fall back to in-memory marker
  }
  return inMemoryAuthLogsClearedAt;
}

export async function clearAuthTelemetryInRedis(): Promise<number> {
  const prevCount = inMemoryAuthLoginAttempts.length;
  const nowIso = new Date().toISOString();
  inMemoryAuthLoginAttempts = [];
  inMemoryAuthLogsClearedAt = nowIso;

  let redisCount = 0;
  try {
    const redis = getUpstashRedis();
    const existing = await redis.lrange<string | AuthLoginAttemptRecord>(
      REDIS_AUTH_ATTEMPTS_LIST_KEY,
      0,
      99
    );
    redisCount = Array.isArray(existing) ? existing.length : 0;
    await Promise.allSettled([
      redis.del(REDIS_AUTH_ATTEMPTS_LIST_KEY),
      redis.del(REDIS_AUDIT_LIST_KEY),
      redis.set(REDIS_AUTH_ATTEMPTS_CLEARED_AT_KEY, nowIso, {
        ex: 30 * 24 * 60 * 60,
      }),
    ]);
  } catch {
    // Non-fatal if Redis is unavailable
  }

  return Math.max(prevCount, redisCount);
}

export async function getBruteForceStateFromRedis(
  ipAddress: string,
  email: string
): Promise<BruteForceState | undefined> {
  const redis = getUpstashRedis();
  const key = `${REDIS_BRUTEFORCE_PREFIX}${(ipAddress || '0.0.0.0').trim()}:${email.trim().toLowerCase()}`;
  const state = await redis.get<BruteForceState>(key);
  return state ?? undefined;
}

export async function saveBruteForceStateToRedis(
  ipAddress: string,
  email: string,
  state: BruteForceState
): Promise<void> {
  const redis = getUpstashRedis();
  const key = `${REDIS_BRUTEFORCE_PREFIX}${(ipAddress || '0.0.0.0').trim()}:${email.trim().toLowerCase()}`;
  await redis.set(key, state, { ex: 15 * 60 });
}

export async function clearBruteForceStateInRedis(
  ipAddress: string,
  email: string
): Promise<void> {
  const redis = getUpstashRedis();
  const key = `${REDIS_BRUTEFORCE_PREFIX}${(ipAddress || '0.0.0.0').trim()}:${email.trim().toLowerCase()}`;
  await redis.del(key);
}

export function signSessionPayload(session: VerifiedAdminSession): string {
  const payloadBase64 = Buffer.from(JSON.stringify(session), 'utf8').toString(
    'base64url'
  );
  const sig = crypto
    .createHmac('sha256', getSessionHmacSecret())
    .update(payloadBase64)
    .digest('base64url');
  return `${payloadBase64}.${sig}`;
}

export function extractSessionIdFromCookieOrToken(
  rawCookieOrToken: string | undefined
): {
  sessionId: string | null;
  embeddedSession: VerifiedAdminSession | null;
} {
  if (!rawCookieOrToken) {
    return { sessionId: null, embeddedSession: null };
  }
  const trimmed = rawCookieOrToken.trim();
  if (isValidSessionIdFormat(trimmed)) {
    return { sessionId: trimmed, embeddedSession: null };
  }

  if (!trimmed.includes('.')) {
    return { sessionId: null, embeddedSession: null };
  }

  const [payloadBase64, providedSig] = trimmed.split('.');
  if (!payloadBase64 || !providedSig) {
    return { sessionId: null, embeddedSession: null };
  }

  const expectedSig = crypto
    .createHmac('sha256', getSessionHmacSecret())
    .update(payloadBase64)
    .digest('base64url');

  const bufProvided = Buffer.from(providedSig, 'utf8');
  const bufExpected = Buffer.from(expectedSig, 'utf8');
  if (
    bufProvided.length !== bufExpected.length ||
    bufProvided.length === 0 ||
    !crypto.timingSafeEqual(bufProvided, bufExpected)
  ) {
    return { sessionId: null, embeddedSession: null };
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadBase64, 'base64url').toString('utf8')
    ) as VerifiedAdminSession;
    if (
      !parsed ||
      !isValidSessionIdFormat(parsed.sessionId) ||
      !parsed.email ||
      !parsed.roleCode
    ) {
      return { sessionId: null, embeddedSession: null };
    }
    if (new Date(parsed.expiresAt).getTime() <= Date.now()) {
      return { sessionId: null, embeddedSession: null };
    }
    return { sessionId: parsed.sessionId.trim(), embeddedSession: parsed };
  } catch {
    return { sessionId: null, embeddedSession: null };
  }
}

/**
 * Verifies an active administrator session against Upstash Redis.
 * Supports both raw session IDs stored in httpOnly cookies and signed session tokens.
 */
export async function verifySignedSessionCookie(
  rawCookie: string | undefined
): Promise<VerifiedAdminSession | null> {
  const { sessionId, embeddedSession } =
    extractSessionIdFromCookieOrToken(rawCookie);
  if (!sessionId) return null;

  try {
    const redis = getUpstashRedis();
    const [storedSession, meta] = await Promise.all([
      redis.get<VerifiedAdminSession>(`${REDIS_SESSION_PREFIX}${sessionId}`),
      redis.get<ActiveSessionRecord>(`${REDIS_SESSION_META_PREFIX}${sessionId}`),
    ]);

    if (meta && meta.revokedAt) {
      return null;
    }

    const candidate = storedSession || embeddedSession;
    if (!candidate) {
      return null;
    }

    if (new Date(candidate.expiresAt).getTime() <= Date.now()) {
      await redis.del(`${REDIS_SESSION_PREFIX}${sessionId}`);
      return null;
    }

    return candidate;
  } catch {
    // If Redis is temporarily unreachable, fall back to cryptographically verified HMAC session
    if (
      embeddedSession &&
      new Date(embeddedSession.expiresAt).getTime() > Date.now()
    ) {
      return embeddedSession;
    }
    return null;
  }
}

export async function verifyRequestSession(req: {
  cookies: { get: (name: string) => { value?: string } | undefined };
  headers?: { get: (name: string) => string | null };
}): Promise<VerifiedAdminSession | null> {
  const cookieVal = req.cookies.get(CROSX_SESSION_COOKIE)?.value;
  if (cookieVal) {
    const fromCookie = await verifySignedSessionCookie(cookieVal);
    if (fromCookie) return fromCookie;
  }
  const headerVal = req.headers?.get(CROSX_SESSION_HEADER)?.trim();
  if (headerVal) {
    return verifySignedSessionCookie(headerVal);
  }
  return null;
}

export const readSessionFromRequest = verifyRequestSession;

/**
 * Creates a new verified administrator session and persists it in Upstash Redis with TTL.
 */
export async function buildVerifiedSession(
  account: ProvisionedAdminAccount,
  authProvider: VerifiedAdminSession['authProvider'],
  rememberMe: boolean,
  mfaVerified: boolean,
  ipAddress: string,
  userAgent: string
): Promise<{
  session: VerifiedAdminSession;
  ttlSeconds: number;
}> {
  const roleDef =
    ADMIN_ROLE_DEFINITIONS[account.roleCode] ??
    ADMIN_ROLE_DEFINITIONS.read_only;
  const durationMinutes = rememberMe
    ? 7 * 24 * 60
    : account.sessionTimeoutMinutes || 60;
  const ttlSeconds = durationMinutes * 60;
  const now = new Date();
  const expires = new Date(now.getTime() + ttlSeconds * 1000);
  const sessionId = `SES-${crypto.randomBytes(16).toString('hex').toUpperCase()}`;

  const session: VerifiedAdminSession = {
    sessionId,
    adminId: account.id,
    email: account.email,
    fullName: account.fullName,
    roleCode: account.roleCode,
    roleDisplayName: roleDef.displayName,
    clearanceLevel: roleDef.clearanceLevel,
    department: account.department,
    timezone: account.timezone,
    twoFactorEnabled: account.twoFactorEnabled,
    mfaVerified,
    permissions: roleDef.permissions,
    authProvider,
    issuedAt: now.toISOString(),
    expiresAt: expires.toISOString(),
  };

  const meta: ActiveSessionRecord = {
    sessionId,
    adminId: account.id,
    email: account.email,
    fullName: account.fullName,
    roleCode: account.roleCode,
    ipAddress,
    userAgent,
    issuedAt: session.issuedAt,
    expiresAt: session.expiresAt,
    revokedAt: null,
  };

  const redis = getUpstashRedis();
  await redis.set(`${REDIS_SESSION_PREFIX}${sessionId}`, session, {
    ex: ttlSeconds,
  });
  await redis.set(`${REDIS_SESSION_META_PREFIX}${sessionId}`, meta, {
    ex: ttlSeconds,
  });
  await redis.sadd(REDIS_SESSIONS_INDEX_KEY, sessionId);
  await redis.sadd(
    `${REDIS_ADMIN_SESSIONS_PREFIX}${account.email.toLowerCase()}`,
    sessionId
  );

  return { session, ttlSeconds };
}

/**
 * Updates an active administrator session in Redis while preserving its remaining TTL.
 */
export async function updateActiveSessionInRedis(
  sessionId: string,
  updatedSession: VerifiedAdminSession
): Promise<void> {
  const cleanId = (sessionId || '').trim();
  if (!isValidSessionIdFormat(cleanId)) return;

  const remainingMs = Math.max(
    60_000,
    new Date(updatedSession.expiresAt).getTime() - Date.now()
  );
  const ttlSeconds = Math.ceil(remainingMs / 1000);

  try {
    const redis = getUpstashRedis();
    await redis.set(`${REDIS_SESSION_PREFIX}${cleanId}`, updatedSession, {
      ex: ttlSeconds,
    });
    const existingMeta = await redis.get<ActiveSessionRecord>(
      `${REDIS_SESSION_META_PREFIX}${cleanId}`
    );
    if (existingMeta && !existingMeta.revokedAt) {
      const nextMeta: ActiveSessionRecord = {
        ...existingMeta,
        fullName: updatedSession.fullName,
        roleCode: updatedSession.roleCode,
      };
      await redis.set(`${REDIS_SESSION_META_PREFIX}${cleanId}`, nextMeta, {
        ex: ttlSeconds,
      });
    }
  } catch {
    // Non-fatal if cache update fails; signed cookie still carries updated session
  }
}

/**
 * Fetches metadata for a single active session in Redis (used for ownership checks before revocation).
 */
export async function getSessionMetaFromRedis(
  sessionId: string
): Promise<ActiveSessionRecord | null> {
  const cleanId = (sessionId || '').trim();
  if (!isValidSessionIdFormat(cleanId)) return null;
  const redis = getUpstashRedis();
  const meta = await redis.get<ActiveSessionRecord>(
    `${REDIS_SESSION_META_PREFIX}${cleanId}`
  );
  return meta ?? null;
}

/**
 * Revokes a single session in Upstash Redis by sessionId.
 */
export async function revokeSessionInRedis(
  sessionId: string
): Promise<ActiveSessionRecord | null> {
  const cleanId = (sessionId || '').trim();
  if (!isValidSessionIdFormat(cleanId)) return null;

  const redis = getUpstashRedis();
  const meta = await redis.get<ActiveSessionRecord>(
    `${REDIS_SESSION_META_PREFIX}${cleanId}`
  );

  await redis.del(`${REDIS_SESSION_PREFIX}${cleanId}`);
  await redis.srem(REDIS_SESSIONS_INDEX_KEY, cleanId);

  if (meta) {
    meta.revokedAt = new Date().toISOString();
    await redis.set(`${REDIS_SESSION_META_PREFIX}${cleanId}`, meta, {
      ex: 300,
    });
    await redis.srem(
      `${REDIS_ADMIN_SESSIONS_PREFIX}${meta.email.toLowerCase()}`,
      cleanId
    );
  }

  return meta ?? null;
}

/**
 * Revokes all active sessions in Upstash Redis (optionally filtered to a single admin email).
 */
export async function revokeAllSessionsInRedis(
  emailFilter?: string
): Promise<number> {
  const redis = getUpstashRedis();
  const setKey = emailFilter
    ? `${REDIS_ADMIN_SESSIONS_PREFIX}${emailFilter.trim().toLowerCase()}`
    : REDIS_SESSIONS_INDEX_KEY;

  const sessionIds = await redis.smembers(setKey);
  if (!Array.isArray(sessionIds) || sessionIds.length === 0) {
    return 0;
  }

  const cleanIds = sessionIds
    .map((id) => String(id || '').trim())
    .filter(Boolean);

  // Revoke sessions in parallel chunks instead of sequential N+1 round-trips
  const CHUNK_SIZE = 12;
  for (let i = 0; i < cleanIds.length; i += CHUNK_SIZE) {
    await Promise.all(
      cleanIds.slice(i, i + CHUNK_SIZE).map((sid) => revokeSessionInRedis(sid))
    );
  }

  if (emailFilter) {
    await redis.del(setKey);
  }
  return cleanIds.length;
}

/**
 * Lists active session metadata records stored in Upstash Redis (parallel fetch, zero N+1).
 */
export async function listActiveSessionsFromRedis(
  limit = 25
): Promise<ActiveSessionRecord[]> {
  const redis = getUpstashRedis();
  const sessionIds = await redis.smembers(REDIS_SESSIONS_INDEX_KEY);
  if (!Array.isArray(sessionIds) || sessionIds.length === 0) {
    return [];
  }

  const candidateIds = sessionIds
    .slice(0, limit)
    .map((rawId) => String(rawId || '').trim())
    .filter(Boolean);

  if (candidateIds.length === 0) return [];

  const nowMs = Date.now();
  const metas = await Promise.all(
    candidateIds.map((sid) =>
      redis.get<ActiveSessionRecord>(`${REDIS_SESSION_META_PREFIX}${sid}`)
    )
  );

  const results: ActiveSessionRecord[] = [];
  const expiredIds: string[] = [];

  for (let i = 0; i < candidateIds.length; i++) {
    const meta = metas[i];
    if (meta && !meta.revokedAt) {
      if (Date.parse(meta.expiresAt) > nowMs) {
        results.push(meta);
      } else {
        expiredIds.push(candidateIds[i]);
      }
    }
  }

  if (expiredIds.length > 0) {
    await Promise.allSettled(
      expiredIds.map((sid) => redis.srem(REDIS_SESSIONS_INDEX_KEY, sid))
    );
  }

  return results.sort(
    (a, b) => Date.parse(b.issuedAt) - Date.parse(a.issuedAt)
  );
}
