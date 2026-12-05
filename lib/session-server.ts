import crypto from 'node:crypto';
import {
  ADMIN_ROLE_DEFINITIONS,
  PROVISIONED_ADMIN_ACCOUNTS,
  type AdminRoleCode,
  type BruteForceState,
  type ProvisionedAdminAccount,
  type VerifiedAdminSession,
} from './auth-rbac';

export const CROSX_SESSION_COOKIE = 'crosx_admin_session';
export const CROSX_SESSION_HEADER = 'x-crosx-session-token';


const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

const SESSION_HMAC_SECRET =
  process.env.CROSX_SESSION_SECRET ||
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  EPHEMERAL_SESSION_SECRET;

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

export const bruteForceRegistry: Map<string, BruteForceState> = new Map();
export const activeSessionRegistry: Map<string, ActiveSessionRecord> = new Map();

export const serverAuditLogs: ServerAuditLogRecord[] = [];

export function recordAudit(
  actorEmail: string,
  actorRole: AdminRoleCode | 'unauthenticated',
  eventCategory: ServerAuditLogRecord['eventCategory'],
  eventAction: string,
  targetResource: string,
  ipAddress: string
) {
  serverAuditLogs.unshift({
    id: `AUD-${Date.now()}-${Math.floor(100 + Math.random() * 899)}`,
    actorEmail,
    actorRole,
    eventCategory,
    eventAction,
    targetResource,
    ipAddress,
    timestamp: new Date().toISOString(),
  });
  if (serverAuditLogs.length > 100) {
    serverAuditLogs.length = 100;
  }
}

export function signSessionPayload(session: VerifiedAdminSession): string {
  const payloadBase64 = Buffer.from(JSON.stringify(session), 'utf8').toString(
    'base64url'
  );
  const sig = crypto
    .createHmac('sha256', SESSION_HMAC_SECRET)
    .update(payloadBase64)
    .digest('base64url');
  return `${payloadBase64}.${sig}`;
}

export function verifySignedSessionCookie(
  rawCookie: string | undefined
): VerifiedAdminSession | null {
  if (!rawCookie || !rawCookie.includes('.')) return null;
  const [payloadBase64, providedSig] = rawCookie.split('.');
  if (!payloadBase64 || !providedSig) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_HMAC_SECRET)
    .update(payloadBase64)
    .digest('base64url');

  const bufProvided = Buffer.from(providedSig, 'utf8');
  const bufExpected = Buffer.from(expectedSig, 'utf8');
  if (
    bufProvided.length !== bufExpected.length ||
    bufProvided.length === 0 ||
    !crypto.timingSafeEqual(bufProvided, bufExpected)
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadBase64, 'base64url').toString('utf8')
    ) as VerifiedAdminSession;

    if (!parsed || !parsed.sessionId || !parsed.email || !parsed.roleCode) {
      return null;
    }

    if (new Date(parsed.expiresAt).getTime() <= Date.now()) {
      return null;
    }

    const tracked = activeSessionRegistry.get(parsed.sessionId);
    if (tracked && tracked.revokedAt) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}

export function verifyRequestSession(req: {
  cookies: { get: (name: string) => { value?: string } | undefined };
  headers: { get: (name: string) => string | null };
}): VerifiedAdminSession | null {
  const cookieVal = req.cookies.get(CROSX_SESSION_COOKIE)?.value;
  if (cookieVal) {
    const verifiedFromCookie = verifySignedSessionCookie(cookieVal);
    if (verifiedFromCookie) return verifiedFromCookie;
  }
  const headerVal = req.headers.get(CROSX_SESSION_HEADER) || undefined;
  return verifySignedSessionCookie(headerVal);
}

export const readSessionFromRequest = verifyRequestSession;


export function buildVerifiedSession(
  account: ProvisionedAdminAccount,
  authProvider: VerifiedAdminSession['authProvider'],
  rememberMe: boolean,
  mfaVerified: boolean,
  ipAddress: string,
  userAgent: string
): VerifiedAdminSession {
  const roleDef =
    ADMIN_ROLE_DEFINITIONS[account.roleCode] ??
    ADMIN_ROLE_DEFINITIONS.read_only;
  const durationMinutes = rememberMe
    ? 7 * 24 * 60
    : account.sessionTimeoutMinutes || 60;
  const now = new Date();
  const expires = new Date(now.getTime() + durationMinutes * 60 * 1000);
  const sessionId = `SES-${crypto.randomUUID().slice(0, 12).toUpperCase()}`;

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

  activeSessionRegistry.set(sessionId, {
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
  });

  account.lastLoginAt = now.toISOString();
  return session;
}
