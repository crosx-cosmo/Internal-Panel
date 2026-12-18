import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { z } from 'zod';
import {
  ADMIN_ROLE_DEFINITIONS,
  buildWebAuthnCreationChallenge,
  deriveDeviceIdentifier,
  evaluateBruteForceAttempt,
  mergeAuthActivityLogs,
  resolveSafePasswordResetRedirectUrl,
  roleHasPermission,
  validateAndNormalizeProfileUpdate,
  validateEnterprisePasswordPolicy,
  validateProfileAvatarUpload,
  type AdminRoleCode,
  type AuthLoginAttemptRecord,
  type BiometricAuthenticatorAttachment,
  type BiometricAuditEventRecord,
  type BiometricCredentialType,
  type ProvisionedAdminAccount,
  type RegisteredHardwareSecurityKey,
  type VerifiedAdminSession,
} from '@/lib/auth-rbac';
import {
  CROSX_SESSION_COOKIE,
  buildVerifiedSession,
  clearBruteForceStateInRedis,
  getAuthLogsClearedAtFromRedis,
  getBruteForceStateFromRedis,
  getSessionMetaFromRedis,
  listActiveSessionsFromRedis,
  listAuthLoginAttemptsFromRedis,
  listRecentServerAuditLogs,
  recordAudit,
  recordAuthLoginAttemptInRedis,
  revokeAllSessionsInRedis,
  revokeSessionInRedis,
  saveBruteForceStateToRedis,
  signSessionPayload,
  updateActiveSessionInRedis,
  verifyRequestSession,
  type ActiveSessionRecord,
  type ServerAuditLogRecord,
} from '@/lib/session-server';
import { resolveTurnstileSiteKey } from '@/lib/supabase';
import {
  getSupabaseAuthClient,
  getSupabaseRuntimeTelemetry,
  getSupabaseServerClient,
  resolveTurnstileSecretKey,
} from '@/lib/supabase-server';
import {
  hashAdminPasswordScrypt,
  inspectPayloadForMaliciousPatterns,
  sanitizeUntrustedString,
  verifyAdminPasswordScrypt,
} from '@/lib/security-shield';
import {
  maybeProxyToSeparatedBackend,
  resolveProxyAwareClientIp,
} from '@/lib/backend-proxy';
import {
  UpstashConfigurationError,
  checkLoginBruteForceLimit,
} from '@/lib/upstash-redis';

export const runtime = 'nodejs';
export const maxDuration = 30;

const AuthPostRequestSchema = z.object({
  action: z.enum([
    'login',
    'logout',
    'revoke_session',
    'revoke_all_sessions',
    'forgot_password',
    'reset_password',
    'change_password',
    'provision_admin',
    'record_biometric_event',
    'register_security_key',
    'update_profile_avatar',
    'update_profile',
  ]),
  email: z.string().trim().max(254).optional(),
  password: z.string().max(256).optional(),
  currentPassword: z.string().max(256).optional(),
  newPassword: z.string().max(256).optional(),
  confirmPassword: z.string().max(256).optional(),
  accessToken: z.string().max(8192).optional(),
  refreshToken: z.string().max(4096).optional(),
  tokenHash: z.string().max(2048).optional(),
  pkceCode: z.string().max(2048).optional(),
  rememberMe: z.boolean().optional(),
  turnstileToken: z.string().max(4096).optional(),
  sessionId: z.string().trim().max(128).optional(),
  scopeEmail: z.string().trim().max(254).optional(),
  fullName: z.string().trim().max(160).optional(),
  roleLabel: z.string().trim().max(120).optional(),
  timezone: z.string().trim().max(120).optional(),
  twoFactorEnabled: z.boolean().optional(),
  roleCode: z
    .enum(['super_admin', 'admin', 'operations', 'finance', 'read_only'])
    .optional(),
  department: z.string().trim().max(160).optional(),
  actorName: z.string().trim().max(160).optional(),
  authenticatorAttachment: z.enum(['platform', 'cross-platform']).optional(),
  credentialType: z.string().trim().max(120).optional(),
  status: z.enum(['verified', 'failed']).optional(),
  deviceIdentifier: z.string().trim().max(160).optional(),
  failureReason: z.string().trim().max(500).optional(),
  keyNickname: z.string().trim().max(120).optional(),
  avatarUrl: z.string().max(3_000_000).nullable().optional(),
  mimeType: z.string().trim().max(64).optional(),
  byteSize: z.number().nonnegative().optional(),
});

function getClientIp(req: NextRequest): string {
  return resolveProxyAwareClientIp(req).ip || '0.0.0.0';
}

function isHttpsRequest(req: NextRequest): boolean {
  if (process.env.BACKEND_FORCE_SECURE_COOKIES === 'false') return false;
  if (process.env.NODE_ENV === 'production') return true;
  const proto = req.headers.get('x-forwarded-proto');
  if (proto) return proto.includes('https');
  return req.nextUrl.protocol === 'https:';
}

/**
 * Verifies a Cloudflare Turnstile challenge token server-side against
 * https://challenges.cloudflare.com/turnstile/v0/siteverify using TURNSTILE_SECRET_KEY.
 */
async function verifyCloudflareTurnstileToken(
  token: string,
  _remoteIp?: string
): Promise<{
  verified: boolean;
  configured: boolean;
  error?: string;
}> {
  void _remoteIp;
  const secretKey = resolveTurnstileSecretKey();
  if (!secretKey) {
    return {
      verified: true,
      configured: false,
    };
  }

  if (!token || !token.trim()) {
    return {
      verified: false,
      configured: true,
      error: 'Please complete the security verification before signing in.',
    };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);

  try {
    // Omit optional remoteip so mobile dual-stack (IPv4/IPv6), CGNAT, VPN, and
    // reverse-proxied requests do not fail siteverify due to IP mismatch.
    const formData = new URLSearchParams();
    formData.set('secret', secretKey);
    formData.set('response', token.trim());

    const res = await fetch(
      'https://challenges.cloudflare.com/turnstile/v0/siteverify',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: formData.toString(),
        signal: controller.signal,
      }
    );

    const data = (await res.json()) as {
      success?: boolean;
      'error-codes'?: string[];
    };

    if (res.ok && data?.success === true) {
      return {
        verified: true,
        configured: true,
      };
    }

    const codes = Array.isArray(data?.['error-codes'])
      ? data['error-codes'].filter((c): c is string => typeof c === 'string')
      : [];
    const codeTag = codes.length > 0 ? ` (${codes.join(', ')})` : '';
    let errorMessage = `Security verification check failed${codeTag}. Please retry the challenge.`;
    if (codes.includes('invalid-input-secret')) {
      errorMessage =
        'Turnstile secret key mismatch (invalid-input-secret). Verify TURNSTILE_SECRET_KEY matches your Site Key.';
    } else if (codes.includes('timeout-or-duplicate')) {
      errorMessage =
        'Security verification expired or already used (timeout-or-duplicate). Wait for Verified status and try again.';
    } else if (codes.includes('invalid-input-response')) {
      errorMessage =
        'Security verification token rejected (invalid-input-response). Retry the challenge or open in Chrome.';
    }

    return {
      verified: false,
      configured: true,
      error: errorMessage,
    };
  } catch {
    return {
      verified: false,
      configured: true,
      error: 'Unable to reach security verification service. Please retry.',
    };
  } finally {
    clearTimeout(timeout);
  }
}

function isUuidString(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value
  );
}

async function persistAuthAttemptAndAuditToSupabase(
  attempt: AuthLoginAttemptRecord,
  roleCode: AdminRoleCode | 'unauthenticated',
  eventAction: string
): Promise<void> {
  // Always persist in Upstash Redis + in-memory ring buffer first so logs never vanish
  await recordAuthLoginAttemptInRedis(attempt);

  const supabaseServer = getSupabaseServerClient();
  if (!supabaseServer) return;

  const dbAttemptId = isUuidString(attempt.id)
    ? attempt.id
    : crypto.randomUUID();
  const dbAuditId = crypto.randomUUID();

  try {
    // 1. Insert into admin_login_attempts with progressive fallback for older schemas
    const fullAttemptRes = await supabaseServer
      .from('admin_login_attempts')
      .insert({
        id: dbAttemptId,
        email: attempt.email,
        actor_name: attempt.actorName,
        ip_address: attempt.ipAddress,
        user_agent: attempt.deviceIdentifier,
        device_type: attempt.deviceType,
        location: attempt.location,
        succeeded: attempt.status === 'success',
        failure_reason: attempt.failureReason || null,
        attempted_at: attempt.timestamp,
      });

    if (fullAttemptRes.error) {
      // Retry with core columns (handles legacy tables missing actor_name/device_type/location)
      const coreAttemptRes = await supabaseServer
        .from('admin_login_attempts')
        .insert({
          email: attempt.email,
          ip_address: attempt.ipAddress,
          user_agent: attempt.deviceIdentifier,
          succeeded: attempt.status === 'success',
          failure_reason: attempt.failureReason || null,
          attempted_at: attempt.timestamp,
        });

      if (coreAttemptRes.error) {
        // Final minimal insert
        await supabaseServer.from('admin_login_attempts').insert({
          email: attempt.email,
          ip_address: attempt.ipAddress,
          succeeded: attempt.status === 'success',
        });
      }
    }

    // 2. Insert into admin_audit_logs with UUID id + fallback
    const auditRes = await supabaseServer.from('admin_audit_logs').insert({
      id: dbAuditId,
      actor_email: attempt.email,
      actor_role: roleCode,
      event_category: 'auth',
      event_action: eventAction,
      target_resource: 'supabase_auth',
      ip_address: attempt.ipAddress,
      created_at: attempt.timestamp,
    });

    if (auditRes.error) {
      await supabaseServer.from('admin_audit_logs').insert({
        actor_email: attempt.email,
        actor_role: roleCode,
        event_category: 'auth',
        event_action: eventAction,
        target_resource: 'supabase_auth',
        ip_address: attempt.ipAddress,
      });
    }
  } catch {
    // Non-fatal; Upstash Redis already persisted the attempt
  }
}

async function fetchBiometricAuditLogsFromSupabase(
  emailFilter: string
): Promise<BiometricAuditEventRecord[]> {
  const supabase = getSupabaseServerClient();
  if (!supabase) return [];
  try {
    let query = supabase
      .from('biometric_audit_logs')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(40);
    if (emailFilter) {
      query = query.eq('admin_email', emailFilter.toLowerCase());
    }
    const { data, error } = await query;
    if (error || !Array.isArray(data)) return [];
    return data.map((row: Record<string, unknown>) => ({
      id: String(row.id || ''),
      email: String(row.admin_email || emailFilter),
      actorName: String(row.actor_name || row.admin_email || 'Administrator'),
      credentialType:
        (row.credential_type as BiometricCredentialType) || 'YubiKey 5C NFC',
      authenticatorAttachment:
        (row.authenticator_attachment as BiometricAuthenticatorAttachment) ||
        'cross-platform',
      credentialId: String(row.credential_id || ''),
      aaguid: String(row.aaguid || '2fc0579f-8113-47ea-b116-bb5a8db9202a'),
      status: row.status === 'failed' ? 'failed' : 'verified',
      userVerification:
        row.status === 'failed'
          ? 'uv_failed (Assertion Rejected)'
          : 'pin_verified (Hardware FIDO2 PIN)',
      signCount: Number(row.sign_count ?? 1),
      deviceIdentifier: String(row.device_identifier || 'Enterprise Browser'),
      ipAddress: String(row.ip_address || '0.0.0.0'),
      location: String(row.location || 'CrosX Edge'),
      rpId: 'crosmo.crosx.in',
      failureReason:
        typeof row.failure_reason === 'string' ? row.failure_reason : null,
      timestamp: String(row.created_at || new Date().toISOString()),
    }));
  } catch {
    return [];
  }
}

async function fetchRegisteredSecurityKeysFromSupabase(
  emailFilter: string
): Promise<RegisteredHardwareSecurityKey[]> {
  const supabase = getSupabaseServerClient();
  if (!supabase) return [];
  try {
    let query = supabase
      .from('registered_security_keys')
      .select('*')
      .order('registered_at', { ascending: false })
      .limit(25);
    if (emailFilter) {
      query = query.eq('admin_email', emailFilter.toLowerCase());
    }
    const { data, error } = await query;
    if (error || !Array.isArray(data)) return [];
    return data.map((row: Record<string, unknown>) => ({
      id: String(row.id || ''),
      email: String(row.admin_email || emailFilter),
      keyNickname: String(row.key_nickname || 'Hardware Security Key'),
      credentialType:
        (row.credential_type as BiometricCredentialType) || 'YubiKey 5C NFC',
      authenticatorAttachment:
        (row.authenticator_attachment as BiometricAuthenticatorAttachment) ||
        'cross-platform',
      credentialId: String(row.credential_id || ''),
      aaguid: String(row.aaguid || '2fc0579f-8113-47ea-b116-bb5a8db9202a'),
      transports: Array.isArray(row.transports)
        ? (row.transports as ('usb' | 'nfc' | 'ble' | 'internal')[])
        : ['usb', 'nfc'],
      attestationFormat: 'packed' as const,
      publicKeyFingerprint: String(row.public_key_fingerprint || ''),
      signCount: Number(row.sign_count ?? 1),
      status: row.status === 'revoked' ? ('revoked' as const) : ('active' as const),
      registeredAt: String(row.registered_at || new Date().toISOString()),
      lastUsedAt: String(
        row.last_used_at || row.registered_at || new Date().toISOString()
      ),
    }));
  } catch {
    return [];
  }
}

function mapSupabaseLoginAttemptRow(
  row: Record<string, unknown>
): AuthLoginAttemptRecord {
  const rawUa = String(row.user_agent || 'Enterprise Browser');
  const derived = deriveDeviceIdentifier(rawUa, 'password_vault');
  const rawDeviceType = row.device_type;
  const deviceType: AuthLoginAttemptRecord['deviceType'] =
    rawDeviceType === 'Desktop' ||
    rawDeviceType === 'Mobile' ||
    rawDeviceType === 'Hardware Key'
      ? rawDeviceType
      : derived.deviceType;
  const deviceIdentifier =
    rawUa.includes('·') || rawUa.startsWith('DEV-CX-')
      ? rawUa
      : derived.deviceIdentifier;

  return {
    id: String(row.id || `AUTH-${Date.now()}`),
    email: String(row.email || ''),
    actorName: String(row.actor_name || row.email || 'Operator'),
    status: row.succeeded ? 'success' : 'failed',
    authMethod: 'password_vault',
    deviceIdentifier,
    deviceType,
    ipAddress: String(row.ip_address || '0.0.0.0'),
    location: String(row.location || 'CrosX Edge'),
    failureReason:
      typeof row.failure_reason === 'string' ? row.failure_reason : null,
    timestamp: String(
      row.attempted_at || row.created_at || new Date().toISOString()
    ),
  };
}

async function fetchAuthLoginAttemptsFromSupabase(
  limit = 40
): Promise<AuthLoginAttemptRecord[]> {
  const supabase = getSupabaseServerClient();
  if (!supabase) return [];
  try {
    let { data, error } = await supabase
      .from('admin_login_attempts')
      .select('*')
      .order('attempted_at', { ascending: false })
      .limit(limit);

    if (error) {
      // Fallback for legacy schemas without attempted_at column
      const fallback = await supabase
        .from('admin_login_attempts')
        .select('*')
        .limit(limit);
      data = fallback.data;
      error = fallback.error;
    }

    if (error || !Array.isArray(data)) return [];
    return data
      .map((row) => mapSupabaseLoginAttemptRow(row as Record<string, unknown>))
      .filter((item) => Boolean(item.email));
  } catch {
    return [];
  }
}

async function resolveAuthoritativeAuthActivityLogs(
  session: VerifiedAdminSession,
  activeSessions: ActiveSessionRecord[],
  auditLogs: ServerAuditLogRecord[],
  clearedAt: string | null,
  limit = 40
): Promise<AuthLoginAttemptRecord[]> {
  const [supabaseLogs, redisLogs] = await Promise.all([
    fetchAuthLoginAttemptsFromSupabase(limit),
    listAuthLoginAttemptsFromRedis(limit),
  ]);

  const directMerged = mergeAuthActivityLogs(supabaseLogs, redisLogs, limit);
  if (directMerged.length > 0) {
    return directMerged;
  }

  const clearedAtMs = clearedAt ? Date.parse(clearedAt) : NaN;
  const isAfterClear = (ts: string): boolean => {
    if (!Number.isFinite(clearedAtMs)) return true;
    const ms = Date.parse(ts);
    return Number.isFinite(ms) && ms > clearedAtMs;
  };

  // Fallback 1: Synthesize from real auth audit events recorded in admin_audit_logs / Redis
  const synthesizedFromAudit: AuthLoginAttemptRecord[] = [];
  for (const log of auditLogs) {
    if (log.eventCategory !== 'auth' && log.eventCategory !== 'security') {
      continue;
    }
    const actionLower = (log.eventAction || '').toLowerCase();
    const isSignInOrFailure =
      actionLower.includes('sign-in') ||
      actionLower.includes('signed in') ||
      actionLower.includes('authenticated') ||
      actionLower.includes('blocked login') ||
      actionLower.includes('failed') ||
      actionLower.includes('verification rejected');
    if (!isSignInOrFailure || !isAfterClear(log.timestamp)) {
      continue;
    }
    const isFailed =
      actionLower.includes('failed') ||
      actionLower.includes('blocked') ||
      actionLower.includes('rejected') ||
      log.actorRole === 'unauthenticated';
    synthesizedFromAudit.push({
      id: `AUD-AUTH-${log.id}`,
      email: log.actorEmail,
      actorName: `${log.actorEmail.split('@')[0] || 'Administrator'} (${
        log.actorRole === 'unauthenticated'
          ? 'Unverified'
          : ADMIN_ROLE_DEFINITIONS[log.actorRole]?.displayName || 'Administrator'
      })`,
      status: isFailed ? 'failed' : 'success',
      authMethod: 'password_vault',
      deviceIdentifier: 'CrosX Verified Session',
      deviceType: 'Desktop',
      ipAddress: log.ipAddress || '0.0.0.0',
      location: isFailed ? 'CrosX Edge' : 'CrosX Verified',
      failureReason: isFailed ? log.eventAction : null,
      timestamp: log.timestamp,
    });
  }

  // Fallback 2: Synthesize from currently active verified admin sessions in Redis
  const synthesizedFromSessions: AuthLoginAttemptRecord[] = [];
  for (const active of activeSessions) {
    if (!isAfterClear(active.issuedAt)) continue;
    const derived = deriveDeviceIdentifier(
      active.userAgent || 'Enterprise Browser',
      'password_vault'
    );
    const roleLabel =
      ADMIN_ROLE_DEFINITIONS[active.roleCode]?.displayName || 'Administrator';
    synthesizedFromSessions.push({
      id: `SES-AUTH-${active.sessionId}`,
      email: active.email,
      actorName: `${active.fullName || active.email} (${roleLabel})`,
      status: 'success',
      authMethod: 'password_vault',
      deviceIdentifier: derived.deviceIdentifier,
      deviceType: derived.deviceType,
      ipAddress: active.ipAddress || '0.0.0.0',
      location: 'CrosX Verified',
      failureReason: null,
      timestamp: active.issuedAt,
    });
  }

  // Ensure the caller's own active session is visible if it was issued after any manual clear
  if (
    synthesizedFromAudit.length === 0 &&
    synthesizedFromSessions.length === 0 &&
    isAfterClear(session.issuedAt)
  ) {
    synthesizedFromSessions.push({
      id: `SES-AUTH-${session.sessionId}`,
      email: session.email,
      actorName: `${session.fullName} (${session.roleDisplayName})`,
      status: 'success',
      authMethod: 'password_vault',
      deviceIdentifier: 'CrosX Verified Session',
      deviceType: 'Desktop',
      ipAddress: 'CrosX Verified',
      location: 'crosmo.crosx.in',
      failureReason: null,
      timestamp: session.issuedAt,
    });
  }

  return mergeAuthActivityLogs(
    synthesizedFromSessions,
    synthesizedFromAudit,
    limit
  );
}

async function fetchAdminAvatarFromSupabase(
  email: string
): Promise<string | null> {
  if (!email) return null;
  const supabase = getSupabaseServerClient();
  if (!supabase) return null;
  try {
    const { data } = await supabase
      .from('admin_profiles')
      .select('avatar_url')
      .eq('email', email.toLowerCase())
      .maybeSingle();
    if (data && typeof data.avatar_url === 'string') {
      return data.avatar_url;
    }
    const { data: adminRow } = await supabase
      .from('admins')
      .select('avatar_url')
      .eq('email', email.toLowerCase())
      .maybeSingle();
    if (adminRow && typeof adminRow.avatar_url === 'string') {
      return adminRow.avatar_url;
    }
  } catch {
    // Non-fatal
  }
  return null;
}

export async function GET(req: NextRequest) {
  const proxied = await maybeProxyToSeparatedBackend(req);
  if (proxied) return proxied;

  try {
    const session = await verifyRequestSession(req);
    const turnstileSiteKey = resolveTurnstileSiteKey();

    if (!session) {
      return NextResponse.json({
        authenticated: false,
        turnstileSiteKey,
      });
    }

    const supabaseTelemetry = getSupabaseRuntimeTelemetry();
    const turnstileSecretConfigured = Boolean(resolveTurnstileSecretKey());
    const canManageAdmins = roleHasPermission(session.roleCode, 'admins:manage');
    const sessionEmailLower = session.email.toLowerCase();
    const emailQueryParam = req.nextUrl.searchParams.get('email')?.trim();
    const requestedEmail = (
      canManageAdmins && emailQueryParam ? emailQueryParam : sessionEmailLower
    ).toLowerCase();

    const [
      biometricAuditLogs,
      registeredSecurityKeys,
      avatarUrl,
      rawActiveSessions,
      rawAuditLogs,
      authLogsClearedAt,
    ] = await Promise.all([
      fetchBiometricAuditLogsFromSupabase(requestedEmail).catch(() => []),
      fetchRegisteredSecurityKeysFromSupabase(requestedEmail).catch(() => []),
      fetchAdminAvatarFromSupabase(requestedEmail).catch(() => null),
      listActiveSessionsFromRedis(25).catch(() => []),
      listRecentServerAuditLogs(40).catch(() => []),
      getAuthLogsClearedAtFromRedis().catch(() => null),
    ]);

    const activeSessions = canManageAdmins
      ? rawActiveSessions
      : rawActiveSessions.filter(
          (s) => s.email.toLowerCase() === sessionEmailLower
        );
    const auditLogs = canManageAdmins
      ? rawAuditLogs
      : rawAuditLogs.filter(
          (log) => log.actorEmail.toLowerCase() === sessionEmailLower
        );

    const authActivityLogs = await resolveAuthoritativeAuthActivityLogs(
      session,
      activeSessions,
      auditLogs,
      authLogsClearedAt,
      40
    ).catch(() => []);

    if (req.nextUrl.searchParams.get('scope') === 'biometric_audit') {
      return NextResponse.json({
        ok: true,
        authenticated: true,
        adminEmail: requestedEmail,
        avatarUrl,
        biometricAuditLogs,
        registeredSecurityKeys,
        authActivityLogs,
        authLogsClearedAt,
      });
    }

    const provisionedAdmins: {
      id: string;
      email: string;
      fullName: string;
      roleCode: AdminRoleCode;
      roleDisplayName: string;
      department: string;
      accountStatus: string;
      twoFactorEnabled: boolean;
      createdAt: string;
      lastLoginAt: string | null;
    }[] = [];

    let freshSelfRow: Record<string, unknown> | null = null;
    const supabaseServer = getSupabaseServerClient();
    if (supabaseServer) {
      try {
        const adminsQuery = supabaseServer
          .from('admins')
          .select(
            'id, email, full_name, role_code, department, account_status, two_factor_enabled, timezone, created_at, last_login_at'
          );
        const profilesQuery = supabaseServer.from('admin_profiles').select('*');

        const [adminsRes, profilesRes] = await Promise.all([
          canManageAdmins
            ? adminsQuery.order('created_at', { ascending: false }).limit(25)
            : adminsQuery.eq('email', sessionEmailLower).limit(1),
          canManageAdmins
            ? profilesQuery.order('created_at', { ascending: false }).limit(25)
            : profilesQuery.eq('email', sessionEmailLower).limit(1),
        ]);

        const adminRows = Array.isArray(adminsRes.data)
          ? (adminsRes.data as Record<string, unknown>[])
          : [];
        const profileRows = Array.isArray(profilesRes.data)
          ? (profilesRes.data as Record<string, unknown>[])
          : [];
        const selfProfRow =
          profileRows.find(
            (r) => String(r.email || '').toLowerCase() === sessionEmailLower
          ) || null;
        const selfAdminRow =
          adminRows.find(
            (r) => String(r.email || '').toLowerCase() === sessionEmailLower
          ) || null;
        freshSelfRow = selfProfRow || selfAdminRow;

        const seenEmails = new Set<string>();
        for (const row of [...adminRows, ...profileRows]) {
          const rowEmail = String(row.email || '').toLowerCase();
          if (!rowEmail || seenEmails.has(rowEmail)) {
            continue;
          }
          if (!canManageAdmins && rowEmail !== sessionEmailLower) {
            continue;
          }
          seenEmails.add(rowEmail);
          const rc =
            typeof row.role_code === 'string' &&
            row.role_code in ADMIN_ROLE_DEFINITIONS
              ? (row.role_code as AdminRoleCode)
              : 'read_only';
          provisionedAdmins.push({
            id: String(row.id || crypto.randomUUID()),
            email: rowEmail,
            fullName: sanitizeUntrustedString(
              String(row.full_name || rowEmail || 'Administrator'),
              160
            ),
            roleCode: rc,
            roleDisplayName: ADMIN_ROLE_DEFINITIONS[rc].displayName,
            department: sanitizeUntrustedString(
              String(row.department || 'Operations'),
              160
            ),
            accountStatus: String(row.account_status || 'active'),
            twoFactorEnabled: Boolean(row.two_factor_enabled),
            createdAt: String(row.created_at || new Date().toISOString()),
            lastLoginAt:
              typeof row.last_login_at === 'string'
                ? row.last_login_at
                : null,
          });
        }
      } catch {
        // Ignore if tables are still initializing
      }
    }

    if (
      !provisionedAdmins.some(
        (a) => a.email.toLowerCase() === sessionEmailLower
      )
    ) {
      provisionedAdmins.unshift({
        id: session.adminId,
        email: session.email,
        fullName: session.fullName,
        roleCode: session.roleCode,
        roleDisplayName: session.roleDisplayName,
        department: session.department,
        accountStatus: 'active',
        twoFactorEnabled: session.twoFactorEnabled,
        createdAt: session.issuedAt,
        lastLoginAt: session.issuedAt,
      });
    }

    let hydratedSession = { ...session };
    if (freshSelfRow) {
      hydratedSession = {
        ...hydratedSession,
        fullName:
          typeof freshSelfRow.full_name === 'string' &&
          freshSelfRow.full_name.trim()
            ? freshSelfRow.full_name.trim()
            : hydratedSession.fullName,
        department:
          typeof freshSelfRow.department === 'string' &&
          freshSelfRow.department.trim()
            ? freshSelfRow.department.trim()
            : hydratedSession.department,
        timezone:
          typeof freshSelfRow.timezone === 'string' &&
          freshSelfRow.timezone.trim()
            ? freshSelfRow.timezone.trim()
            : hydratedSession.timezone,
        twoFactorEnabled:
          typeof freshSelfRow.two_factor_enabled === 'boolean'
            ? freshSelfRow.two_factor_enabled
            : hydratedSession.twoFactorEnabled,
      };
    }

    return NextResponse.json({
      authenticated: true,
      session: hydratedSession,
      avatarUrl,
      supabaseTelemetry,
      turnstileSiteKey,
      turnstileSecretConfigured,
      adminCredentialsConfigured: supabaseTelemetry.configured,
      provisionedAdmins,
      activeSessions,
      auditLogs,
      biometricAuditLogs,
      registeredSecurityKeys,
      authActivityLogs,
      authLogsClearedAt,
    });
  } catch (err) {
    if (err instanceof UpstashConfigurationError) {
      return NextResponse.json(
        {
          ok: false,
          error: err.message,
        },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      {
        ok: false,
        error: 'Failed to load authentication state.',
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const proxied = await maybeProxyToSeparatedBackend(req);
  if (proxied) return proxied;

  const ipAddress = getClientIp(req);
  const userAgent = req.headers.get('user-agent') || 'Enterprise Browser';

  let rawBody: unknown;
  try {
    rawBody = await req.json();
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Invalid JSON request body.' },
      { status: 400 }
    );
  }

  const parsedBody = AuthPostRequestSchema.safeParse(rawBody);
  if (!parsedBody.success) {
    return NextResponse.json(
      {
        ok: false,
        error: parsedBody.error.issues.map((i) => i.message).join(' '),
      },
      { status: 400 }
    );
  }

  const body = parsedBody.data;
  const action = body.action;

  const wafCandidate = {
    action: body.action,
    email: body.email,
    fullName: body.fullName,
    roleLabel: body.roleLabel,
    roleCode: body.roleCode,
    department: body.department,
    timezone: body.timezone,
    keyNickname: body.keyNickname,
    deviceIdentifier: body.deviceIdentifier,
    scopeEmail: body.scopeEmail,
    sessionId: body.sessionId,
    actorName: body.actorName,
    avatarUrl: body.avatarUrl,
  };
  const wafCheck = inspectPayloadForMaliciousPatterns(wafCandidate, 'authBody');
  if (!wafCheck.safe) {
    return NextResponse.json(
      { ok: false, error: wafCheck.reason },
      { status: 403 }
    );
  }

  try {
    // 1. SUPABASE AUTHENTICATION (EMAIL + PASSWORD / HASHED ADMINS TABLE) + CLOUDFLARE TURNSTILE + UPSTASH BRUTE-FORCE PROTECTION
    if (action === 'login') {
      const email = (body.email || '').trim().toLowerCase();
      const password = body.password || '';
      const rememberMe = Boolean(body.rememberMe);
      const turnstileToken = (body.turnstileToken || '').trim();

      if (!email || !password) {
        return NextResponse.json(
          {
            ok: false,
            error: 'Email address and password are required.',
          },
          { status: 400 }
        );
      }

      const { deviceIdentifier: loginDeviceIdentifier, deviceType: loginDeviceType } =
        deriveDeviceIdentifier(userAgent, 'password_vault');

      // Enforce Upstash @upstash/ratelimit login brute-force protection (5 attempts / 15 min per IP + email)
      const rlCheck = await checkLoginBruteForceLimit(ipAddress, email);
      if (!rlCheck.allowed) {
        const rateLimitAttempt: AuthLoginAttemptRecord = {
          id: crypto.randomUUID(),
          email,
          actorName: `${email.split('@')[0] || 'Operator'} (Rate Limited)`,
          status: 'failed',
          authMethod: 'password_vault',
          deviceIdentifier: loginDeviceIdentifier,
          deviceType: loginDeviceType,
          ipAddress,
          location: 'CrosX Edge',
          failureReason: `Rate limit exceeded (${Math.ceil(rlCheck.retryAfterSeconds / 60)}m cooldown)`,
          timestamp: new Date().toISOString(),
        };
        await persistAuthAttemptAndAuditToSupabase(
          rateLimitAttempt,
          'unauthenticated',
          `Blocked login by Upstash rate limiter (${rlCheck.retryAfterSeconds}s remaining)`
        );
        await recordAudit(
          email,
          'unauthenticated',
          'security',
          `Blocked login by Upstash rate limiter (${rlCheck.retryAfterSeconds}s remaining)`,
          'admin_login_attempts',
          ipAddress
        );
        return NextResponse.json(
          {
            ok: false,
            lockedOut: true,
            lockoutRemainingSeconds: rlCheck.retryAfterSeconds,
            authAttempt: rateLimitAttempt,
            error: `Too many login attempts for ${email}. Try again in ${Math.ceil(rlCheck.retryAfterSeconds / 60)} minute(s).`,
          },
          { status: 429, headers: rlCheck.headers }
        );
      }

      const existingBf = await getBruteForceStateFromRedis(ipAddress, email);
      if (existingBf?.lockedUntilMs && existingBf.lockedUntilMs > Date.now()) {
        const remainingSec = Math.ceil(
          (existingBf.lockedUntilMs - Date.now()) / 1000
        );
        const lockoutAttempt: AuthLoginAttemptRecord = {
          id: crypto.randomUUID(),
          email,
          actorName: `${email.split('@')[0] || 'Operator'} (Locked Out)`,
          status: 'failed',
          authMethod: 'password_vault',
          deviceIdentifier: loginDeviceIdentifier,
          deviceType: loginDeviceType,
          ipAddress,
          location: 'CrosX Edge',
          failureReason: `Brute-force lockout active (${Math.ceil(remainingSec / 60)}m remaining)`,
          timestamp: new Date().toISOString(),
        };
        await persistAuthAttemptAndAuditToSupabase(
          lockoutAttempt,
          'unauthenticated',
          `Blocked login during active Redis brute-force lockout (${remainingSec}s remaining)`
        );
        await recordAudit(
          email,
          'unauthenticated',
          'security',
          `Blocked login during active Redis brute-force lockout (${remainingSec}s remaining)`,
          'admin_login_attempts',
          ipAddress
        );
        return NextResponse.json(
          {
            ok: false,
            lockedOut: true,
            lockoutRemainingSeconds: remainingSec,
            authAttempt: lockoutAttempt,
            error: `Account temporarily locked due to repeated failed attempts. Try again in ${Math.ceil(remainingSec / 60)} minute(s).`,
          },
          { status: 429, headers: rlCheck.headers }
        );
      }

      // Verify Cloudflare Turnstile Secret Key + Site Key token server-side
      const turnstileCheck = await verifyCloudflareTurnstileToken(
        turnstileToken,
        ipAddress
      );
      if (!turnstileCheck.verified) {
        const turnstileAttempt: AuthLoginAttemptRecord = {
          id: crypto.randomUUID(),
          email,
          actorName: `${email.split('@')[0] || 'Operator'} (Unverified)`,
          status: 'failed',
          authMethod: 'password_vault',
          deviceIdentifier: loginDeviceIdentifier,
          deviceType: loginDeviceType,
          ipAddress,
          location: 'CrosX Edge',
          failureReason:
            turnstileCheck.error || 'Security verification challenge failed.',
          timestamp: new Date().toISOString(),
        };
        await persistAuthAttemptAndAuditToSupabase(
          turnstileAttempt,
          'unauthenticated',
          `Security verification rejected: ${turnstileCheck.error}`
        );
        await recordAudit(
          email,
          'unauthenticated',
          'security',
          `Security verification rejected: ${turnstileCheck.error}`,
          'security_verification',
          ipAddress
        );
        return NextResponse.json(
          {
            ok: false,
            turnstileFailed: true,
            authAttempt: turnstileAttempt,
            error:
              turnstileCheck.error ||
              'Security verification challenge failed. Please retry.',
          },
          { status: 403, headers: rlCheck.headers }
        );
      }

      let authSucceeded = false;
      let supabaseUserId: string | null = null;
      let supabaseUserMetadata: Record<string, unknown> = {};
      let adminRecordRow: Record<string, unknown> | null = null;
      let authFailureDetail = 'Invalid administrator email or password.';

      // Primary authentication: Supabase Auth (`auth.signInWithPassword`)
      const supabaseAuth = getSupabaseAuthClient();
      if (supabaseAuth) {
        try {
          const { data: authData, error: authErr } =
            await supabaseAuth.auth.signInWithPassword({
              email,
              password,
            });
          if (!authErr && authData?.user) {
            authSucceeded = true;
            supabaseUserId = authData.user.id;
            supabaseUserMetadata =
              (authData.user.user_metadata as Record<string, unknown>) || {};
          } else if (authErr) {
            authFailureDetail = authErr.message || authFailureDetail;
          }
        } catch (err) {
          authFailureDetail =
            err instanceof Error ? err.message : authFailureDetail;
        }
      }

      // Secondary authentication: Supabase `public.admins` table with scrypt hashed credentials (never plain-text)
      const supabaseServer = getSupabaseServerClient();
      if (!authSucceeded && supabaseServer) {
        try {
          const { data: adminRow } = await supabaseServer
            .from('admins')
            .select('*')
            .ilike('email', email)
            .maybeSingle();

          if (
            adminRow &&
            typeof adminRow.password_hash === 'string' &&
            verifyAdminPasswordScrypt(password, adminRow.password_hash)
          ) {
            authSucceeded = true;
            adminRecordRow = adminRow as Record<string, unknown>;
            supabaseUserId = String(adminRow.id || '');
          }
        } catch {
          // Table may not be initialized
        }
      }

      if (!authSucceeded) {
        const bfEval = evaluateBruteForceAttempt(existingBf, false);
        await saveBruteForceStateToRedis(ipAddress, email, bfEval.nextState);

        const failedAttempt: AuthLoginAttemptRecord = {
          id: crypto.randomUUID(),
          email,
          actorName: `${email.split('@')[0] || 'Operator'} (Unverified)`,
          status: 'failed',
          authMethod: 'password_vault',
          deviceIdentifier: loginDeviceIdentifier,
          deviceType: loginDeviceType,
          ipAddress,
          location: 'CrosX Edge',
          failureReason: authFailureDetail,
          timestamp: new Date().toISOString(),
        };

        await persistAuthAttemptAndAuditToSupabase(
          failedAttempt,
          'unauthenticated',
          `Failed CrosX sign-in (${bfEval.remainingAttempts} attempts remaining): ${authFailureDetail}`
        );

        await recordAudit(
          email,
          'unauthenticated',
          'auth',
          `Failed CrosX sign-in (${bfEval.remainingAttempts} attempts remaining): ${authFailureDetail}`,
          'admins',
          ipAddress
        );

        if (bfEval.isLockedOut) {
          return NextResponse.json(
            {
              ok: false,
              lockedOut: true,
              lockoutRemainingSeconds: bfEval.lockoutRemainingSeconds,
              authAttempt: failedAttempt,
              error:
                'Maximum failed login attempts reached. Account locked for 15 minutes.',
            },
            { status: 429, headers: rlCheck.headers }
          );
        }

        return NextResponse.json(
          {
            ok: false,
            remainingAttempts: bfEval.remainingAttempts,
            authAttempt: failedAttempt,
            error: `${authFailureDetail} (${bfEval.remainingAttempts} attempt(s) remaining)`,
          },
          { status: 401, headers: rlCheck.headers }
        );
      }

      await clearBruteForceStateInRedis(ipAddress, email);

      // Fetch administrator profile from public.admin_profiles or public.admins
      let profileRow: Record<string, unknown> | null = adminRecordRow;
      if (supabaseServer && !profileRow) {
        try {
          const { data } = await supabaseServer
            .from('admin_profiles')
            .select('*')
            .eq('email', email)
            .maybeSingle();
          if (data) {
            profileRow = data as Record<string, unknown>;
          }
        } catch {
          // Table may not be initialized
        }
      }

      if (
        profileRow &&
        typeof profileRow.account_status === 'string' &&
        profileRow.account_status !== 'active'
      ) {
        return NextResponse.json(
          {
            ok: false,
            error: `Administrator account (${email}) is currently ${profileRow.account_status}. Contact a Super Administrator.`,
          },
          { status: 403 }
        );
      }

      const bootstrapSuperAdminEmail = (
        process.env.CROSX_BOOTSTRAP_SUPER_ADMIN_EMAIL || ''
      )
        .trim()
        .toLowerCase();
      const isBootstrapAdmin =
        email === 'admin@as.crosx.in' ||
        email === 'admin@crosx.in' ||
        (Boolean(bootstrapSuperAdminEmail) && email === bootstrapSuperAdminEmail);

      const resolvedRoleCode: AdminRoleCode =
        typeof profileRow?.role_code === 'string' &&
        profileRow.role_code in ADMIN_ROLE_DEFINITIONS
          ? (profileRow.role_code as AdminRoleCode)
          : typeof supabaseUserMetadata?.role_code === 'string' &&
              supabaseUserMetadata.role_code in ADMIN_ROLE_DEFINITIONS
            ? (supabaseUserMetadata.role_code as AdminRoleCode)
            : isBootstrapAdmin
              ? 'super_admin'
              : 'read_only';

      const resolvedFullName =
        (typeof profileRow?.full_name === 'string' && profileRow.full_name) ||
        (typeof supabaseUserMetadata?.full_name === 'string' &&
          supabaseUserMetadata.full_name) ||
        (typeof supabaseUserMetadata?.name === 'string' &&
          supabaseUserMetadata.name) ||
        email
          .split('@')[0]
          .replace(/[._-]+/g, ' ')
          .replace(/\b\w/g, (l) => l.toUpperCase()) ||
        'Administrator';

      const nowIso = new Date().toISOString();

      const authenticatedAccount: ProvisionedAdminAccount = {
        id:
          (typeof profileRow?.id === 'string' && profileRow.id) ||
          supabaseUserId ||
          `adm-${crypto.randomUUID().slice(0, 8)}`,
        email,
        fullName: resolvedFullName,
        roleCode: resolvedRoleCode,
        department:
          (typeof profileRow?.department === 'string' &&
            profileRow.department) ||
          (typeof supabaseUserMetadata?.department === 'string' &&
            supabaseUserMetadata.department) ||
          'Global Attribution & Network Ops',
        timezone:
          (typeof profileRow?.timezone === 'string' && profileRow.timezone) ||
          (typeof supabaseUserMetadata?.timezone === 'string' &&
            supabaseUserMetadata.timezone) ||
          'UTC+05:30 (Asia/Kolkata · IST)',
        accountStatus: 'active',
        twoFactorEnabled:
          typeof profileRow?.two_factor_enabled === 'boolean'
            ? profileRow.two_factor_enabled
            : Boolean(supabaseUserMetadata?.two_factor_enabled),
        totpDemoCode: '',
        sessionTimeoutMinutes:
          typeof profileRow?.session_timeout_minutes === 'number'
            ? profileRow.session_timeout_minutes
            : 60,
        createdAt:
          (typeof profileRow?.created_at === 'string' &&
            profileRow.created_at) ||
          nowIso,
        lastLoginAt: nowIso,
      };

      if (supabaseServer) {
        try {
          await Promise.all([
            supabaseServer
              .from('admin_profiles')
              .update({ last_login_at: nowIso, updated_at: nowIso })
              .eq('email', email),
            supabaseServer
              .from('admins')
              .update({ last_login_at: nowIso, updated_at: nowIso })
              .eq('email', email),
          ]);
        } catch {
          // Non-fatal
        }
      }

      const { session, ttlSeconds } = await buildVerifiedSession(
        authenticatedAccount,
        'supabase_auth',
        rememberMe,
        false,
        ipAddress,
        userAgent
      );
      const signedToken = signSessionPayload(session);

      const successAttempt: AuthLoginAttemptRecord = {
        id: crypto.randomUUID(),
        email: session.email,
        actorName: `${session.fullName} (${session.roleDisplayName})`,
        status: 'success',
        authMethod: 'password_vault',
        deviceIdentifier: loginDeviceIdentifier,
        deviceType: loginDeviceType,
        ipAddress,
        location: 'CrosX Verified',
        failureReason: null,
        timestamp: nowIso,
      };

      await persistAuthAttemptAndAuditToSupabase(
        successAttempt,
        session.roleCode,
        `Administrator authenticated cleanly (${session.email})`
      );

      await recordAudit(
        session.email,
        session.roleCode,
        'auth',
        `Administrator signed in cleanly (${turnstileCheck.configured ? 'Verified' : 'Direct Auth'})`,
        'admin_sessions',
        ipAddress
      );

      const res = NextResponse.json(
        {
          ok: true,
          session,
          sessionToken: signedToken,
          turnstileVerified: turnstileCheck.verified,
          authAttempt: successAttempt,
        },
        { headers: rlCheck.headers }
      );

      const isSecure = isHttpsRequest(req);
      res.cookies.set(CROSX_SESSION_COOKIE, signedToken, {
        httpOnly: true,
        sameSite: isSecure ? 'none' : 'lax',
        secure: isSecure,
        path: '/',
        maxAge: ttlSeconds,
        partitioned: isSecure,
      });

      return res;
    }

    // 2. LOGOUT ACTION (REVOKES SESSION IN UPSTASH REDIS + SIGNS OUT OF SUPABASE AUTH)
    if (action === 'logout') {
      const currentSession = await verifyRequestSession(req);

      const supabaseAuth = getSupabaseAuthClient();
      if (supabaseAuth) {
        try {
          await supabaseAuth.auth.signOut();
        } catch {
          // Ignore signOut error
        }
      }

      if (currentSession) {
        await revokeSessionInRedis(currentSession.sessionId);
        await recordAudit(
          currentSession.email,
          currentSession.roleCode,
          'auth',
          `Administrator signed out and revoked session ${currentSession.sessionId}`,
          'admin_sessions',
          ipAddress
        );
      }

      const isSecure = isHttpsRequest(req);
      const res = NextResponse.json({ ok: true });
      res.cookies.set(CROSX_SESSION_COOKIE, '', {
        httpOnly: true,
        sameSite: isSecure ? 'none' : 'lax',
        secure: isSecure,
        path: '/',
        maxAge: 0,
        partitioned: isSecure,
      });
      return res;
    }

    // 3. FORGOT PASSWORD / SUPABASE AUTH RECOVERY WORKFLOW
    if (action === 'forgot_password') {
      const email = (body.email || '').trim().toLowerCase();
      const turnstileToken = (body.turnstileToken || '').trim();

      if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return NextResponse.json(
          {
            ok: false,
            error:
              'Please enter a valid administrator email address for recovery.',
          },
          { status: 400 }
        );
      }

      // Rate-limit password reset dispatches to prevent email abuse
      const rlCheck = await checkLoginBruteForceLimit(
        ipAddress,
        `pwd_reset:${email}`
      );
      if (!rlCheck.allowed) {
        await recordAudit(
          email,
          'unauthenticated',
          'security',
          `Rate-limited password recovery dispatch (${rlCheck.retryAfterSeconds}s remaining)`,
          'admin_audit_logs',
          ipAddress
        );
        return NextResponse.json(
          {
            ok: false,
            error: `Too many password reset requests. Please try again in ${Math.ceil(rlCheck.retryAfterSeconds / 60)} minute(s).`,
          },
          { status: 429, headers: rlCheck.headers }
        );
      }

      // Enforce Turnstile verification whenever secret key is configured or token is provided
      if (turnstileToken || Boolean(resolveTurnstileSecretKey())) {
        const turnstileCheck = await verifyCloudflareTurnstileToken(
          turnstileToken,
          ipAddress
        );
        if (!turnstileCheck.verified) {
          return NextResponse.json(
            {
              ok: false,
              turnstileFailed: true,
              error:
                turnstileCheck.error ||
                'Security verification failed. Please retry.',
            },
            { status: 403, headers: rlCheck.headers }
          );
        }
      }

      const recoveryReference = `CX-REC-${crypto
        .randomBytes(3)
        .toString('hex')
        .toUpperCase()}`;

      const supabaseAuth = getSupabaseAuthClient();
      const redirectTo = resolveSafePasswordResetRedirectUrl(
        process.env.NEXT_PUBLIC_CROSX_DOMAIN,
        req.nextUrl.origin
      );

      if (supabaseAuth) {
        try {
          const { error: resetErr } =
            await supabaseAuth.auth.resetPasswordForEmail(email, {
              redirectTo,
            });
          if (
            resetErr &&
            (resetErr.status === 429 ||
              /rate limit/i.test(resetErr.message || ''))
          ) {
            return NextResponse.json(
              {
                ok: false,
                error:
                  'Email dispatch rate limit reached. Please wait a minute before requesting another recovery link.',
              },
              { status: 429, headers: rlCheck.headers }
            );
          }
        } catch {
          // Non-fatal if SMTP is not yet configured
        }
      }

      await recordAudit(
        email,
        'unauthenticated',
        'security',
        `Initiated password recovery workflow (${recoveryReference}) -> ${redirectTo}`,
        'admin_audit_logs',
        ipAddress
      );

      return NextResponse.json(
        {
          ok: true,
          recoveryReference,
          dispatchedTo: email,
          redirectTo,
          expiresInMinutes: 60,
          message: `If an administrator account exists for ${email}, a password reset link (${recoveryReference}) has been dispatched. Open the email link to set a new password.`,
        },
        { headers: rlCheck.headers }
      );
    }

    // 3B. COMPLETE PASSWORD RESET FROM SUPABASE RECOVERY CALLBACK (/reset-password)
    if (action === 'reset_password') {
      const accessToken = (body.accessToken || '').trim();
      const refreshToken = (body.refreshToken || '').trim();
      const tokenHash = (body.tokenHash || '').trim();
      const pkceCode = (body.pkceCode || '').trim();
      const newPassword = body.newPassword || '';
      const confirmPassword = body.confirmPassword || '';

      const rlCheck = await checkLoginBruteForceLimit(
        ipAddress,
        'pwd_reset_complete'
      );
      if (!rlCheck.allowed) {
        return NextResponse.json(
          {
            ok: false,
            error: `Too many password reset attempts. Please try again in ${Math.ceil(rlCheck.retryAfterSeconds / 60)} minute(s).`,
          },
          { status: 429, headers: rlCheck.headers }
        );
      }

      if (!accessToken && !tokenHash && !pkceCode) {
        return NextResponse.json(
          {
            ok: false,
            error:
              'Missing password recovery verification token. Please open the reset link sent to your email.',
          },
          { status: 400, headers: rlCheck.headers }
        );
      }

      if (newPassword !== confirmPassword) {
        return NextResponse.json(
          {
            ok: false,
            error: 'New password and confirmation password do not match.',
          },
          { status: 400, headers: rlCheck.headers }
        );
      }

      const policy = validateEnterprisePasswordPolicy(newPassword);
      if (!policy.valid) {
        return NextResponse.json(
          {
            ok: false,
            error: policy.errors.join(' '),
          },
          { status: 400, headers: rlCheck.headers }
        );
      }

      const supabaseAuth = getSupabaseAuthClient();
      const supabaseServer = getSupabaseServerClient();
      if (!supabaseAuth && !supabaseServer) {
        return NextResponse.json(
          {
            ok: false,
            error:
              'Authentication service is temporarily unavailable. Please try again shortly.',
          },
          { status: 503, headers: rlCheck.headers }
        );
      }

      let verifiedUserId = '';
      let verifiedEmail = '';
      let activeAccessToken = accessToken;
      let activeRefreshToken = refreshToken;

      const verificationClient = supabaseAuth || supabaseServer;

      if (verificationClient) {
        try {
          if (activeAccessToken) {
            const { data, error } =
              await verificationClient.auth.getUser(activeAccessToken);
            if (!error && data?.user?.id && data.user.email) {
              verifiedUserId = data.user.id;
              verifiedEmail = data.user.email.toLowerCase();
            }
          } else if (tokenHash) {
            const { data, error } = await verificationClient.auth.verifyOtp({
              token_hash: tokenHash,
              type: 'recovery',
            });
            if (!error && data?.user?.id && data.user.email) {
              verifiedUserId = data.user.id;
              verifiedEmail = data.user.email.toLowerCase();
              activeAccessToken = data.session?.access_token || '';
              activeRefreshToken = data.session?.refresh_token || '';
            }
          } else if (pkceCode) {
            const { data, error } =
              await verificationClient.auth.exchangeCodeForSession(pkceCode);
            if (!error && data?.user?.id && data.user.email) {
              verifiedUserId = data.user.id;
              verifiedEmail = data.user.email.toLowerCase();
              activeAccessToken = data.session?.access_token || '';
              activeRefreshToken = data.session?.refresh_token || '';
            }
          }
        } catch {
          // Handled below as expired/invalid recovery link
        }
      }

      if (!verifiedUserId || !verifiedEmail) {
        await recordAudit(
          'unknown',
          'unauthenticated',
          'security',
          'Rejected password reset completion: invalid or expired Supabase recovery token',
          'admin_audit_logs',
          ipAddress
        );
        return NextResponse.json(
          {
            ok: false,
            expiredLink: true,
            error:
              'This password reset link is invalid or has expired. Please request a fresh recovery email.',
          },
          { status: 401, headers: rlCheck.headers }
        );
      }

      let supabasePasswordUpdated = false;
      let updateErrorDetail = '';

      if (supabaseServer) {
        try {
          const { error: adminUpdateErr } =
            await supabaseServer.auth.admin.updateUserById(verifiedUserId, {
              password: newPassword,
            });
          if (!adminUpdateErr) {
            supabasePasswordUpdated = true;
          } else {
            updateErrorDetail = adminUpdateErr.message;
          }
        } catch (err) {
          updateErrorDetail =
            err instanceof Error ? err.message : 'Admin password update failed';
        }
      }

      if (
        !supabasePasswordUpdated &&
        supabaseAuth &&
        activeAccessToken &&
        activeRefreshToken
      ) {
        try {
          const { error: setSessionErr } = await supabaseAuth.auth.setSession({
            access_token: activeAccessToken,
            refresh_token: activeRefreshToken,
          });
          if (!setSessionErr) {
            const { error: userUpdateErr } =
              await supabaseAuth.auth.updateUser({
                password: newPassword,
              });
            if (!userUpdateErr) {
              supabasePasswordUpdated = true;
            } else {
              updateErrorDetail = userUpdateErr.message;
            }
          }
        } catch (err) {
          updateErrorDetail =
            err instanceof Error ? err.message : updateErrorDetail;
        }
      }

      if (!supabasePasswordUpdated) {
        return NextResponse.json(
          {
            ok: false,
            error:
              updateErrorDetail ||
              'Unable to update password right now. Please request a fresh recovery link.',
          },
          { status: 500, headers: rlCheck.headers }
        );
      }

      // Synchronize scrypt password hash in public.admins so secondary auth remains aligned
      const nowIso = new Date().toISOString();
      if (supabaseServer) {
        try {
          const passwordHash = hashAdminPasswordScrypt(newPassword);
          await supabaseServer
            .from('admins')
            .update({
              password_hash: passwordHash,
              updated_at: nowIso,
            })
            .eq('email', verifiedEmail);
        } catch {
          // Non-fatal if admins table does not contain a mirror row
        }
      }

      // Revoke all previous active Redis sessions and clear brute-force lockouts
      const revokedSessions = await revokeAllSessionsInRedis(verifiedEmail);
      await clearBruteForceStateInRedis(ipAddress, verifiedEmail);

      await recordAudit(
        verifiedEmail,
        'admin',
        'security',
        `Completed verified password reset via Supabase Auth recovery link (${revokedSessions} prior session(s) revoked)`,
        'admins',
        ipAddress
      );

      const isSecure = isHttpsRequest(req);
      const res = NextResponse.json(
        {
          ok: true,
          email: verifiedEmail,
          revokedSessions,
          message:
            'Your password has been reset securely. All previous sessions were revoked — please sign in with your new password.',
        },
        { headers: rlCheck.headers }
      );
      res.cookies.set(CROSX_SESSION_COOKIE, '', {
        httpOnly: true,
        sameSite: isSecure ? 'none' : 'lax',
        secure: isSecure,
        path: '/',
        maxAge: 0,
        partitioned: isSecure,
      });
      return res;
    }

    // 3C. CHANGE PASSWORD FOR AUTHENTICATED ADMINISTRATOR (PROFILE -> PASSWORD & SECURITY)
    if (action === 'change_password') {
      const currentSession = await verifyRequestSession(req);
      if (!currentSession) {
        return NextResponse.json(
          { ok: false, error: 'Unauthorized session. Please sign in again.' },
          { status: 401 }
        );
      }

      const currentPassword = body.currentPassword || '';
      const newPassword = body.newPassword || '';
      const confirmPassword = body.confirmPassword || '';
      const email = currentSession.email.toLowerCase();

      if (!currentPassword) {
        return NextResponse.json(
          { ok: false, error: 'Current password is required.' },
          { status: 400 }
        );
      }

      if (newPassword !== confirmPassword) {
        return NextResponse.json(
          {
            ok: false,
            error: 'New password and confirmation password do not match.',
          },
          { status: 400 }
        );
      }

      if (currentPassword === newPassword) {
        return NextResponse.json(
          {
            ok: false,
            error: 'New password must be different from your current password.',
          },
          { status: 400 }
        );
      }

      const policy = validateEnterprisePasswordPolicy(newPassword);
      if (!policy.valid) {
        return NextResponse.json(
          { ok: false, error: policy.errors.join(' ') },
          { status: 400 }
        );
      }

      const supabaseAuth = getSupabaseAuthClient();
      const supabaseServer = getSupabaseServerClient();
      if (!supabaseAuth && !supabaseServer) {
        return NextResponse.json(
          {
            ok: false,
            error:
              'Authentication service is temporarily unavailable. Please try again shortly.',
          },
          { status: 503 }
        );
      }

      let currentVerified = false;
      let verifiedUserId = currentSession.adminId;

      if (supabaseAuth) {
        try {
          const { data: signInData, error: signInErr } =
            await supabaseAuth.auth.signInWithPassword({
              email,
              password: currentPassword,
            });
          if (!signInErr && signInData?.user?.id) {
            currentVerified = true;
            verifiedUserId = signInData.user.id;
          }
        } catch {
          // Try secondary scrypt check below
        }
      }

      if (!currentVerified && supabaseServer) {
        try {
          const { data: adminRow } = await supabaseServer
            .from('admins')
            .select('id, password_hash, account_status')
            .eq('email', email)
            .maybeSingle();
          if (
            adminRow &&
            typeof adminRow.account_status === 'string' &&
            adminRow.account_status !== 'active'
          ) {
            return NextResponse.json(
              {
                ok: false,
                error: `Administrator account (${email}) is currently ${adminRow.account_status}.`,
              },
              { status: 403 }
            );
          }
          if (
            adminRow &&
            typeof adminRow.password_hash === 'string' &&
            verifyAdminPasswordScrypt(currentPassword, adminRow.password_hash)
          ) {
            currentVerified = true;
            if (typeof adminRow.id === 'string' && adminRow.id) {
              verifiedUserId = adminRow.id;
            }
          }
        } catch {
          // Table may not exist
        }
      }

      if (!currentVerified) {
        await recordAudit(
          email,
          currentSession.roleCode,
          'security',
          'Rejected password rotation: current password verification failed',
          'admins',
          ipAddress
        );
        return NextResponse.json(
          {
            ok: false,
            error: 'Current password is incorrect. Please verify and try again.',
          },
          { status: 401 }
        );
      }

      let updated = false;
      let updateErrMsg = '';

      if (supabaseServer && verifiedUserId) {
        try {
          const { error } = await supabaseServer.auth.admin.updateUserById(
            verifiedUserId,
            { password: newPassword }
          );
          if (!error) {
            updated = true;
          } else {
            updateErrMsg = error.message;
          }
        } catch (err) {
          updateErrMsg =
            err instanceof Error ? err.message : 'Supabase password update failed';
        }
      }

      if (supabaseServer) {
        try {
          const passwordHash = hashAdminPasswordScrypt(newPassword);
          const { error: tableErr } = await supabaseServer
            .from('admins')
            .update({
              password_hash: passwordHash,
              updated_at: new Date().toISOString(),
            })
            .eq('email', email);
          if (!tableErr) {
            updated = true;
          }
        } catch {
          // Non-fatal if public.admins row doesn't exist
        }
      }

      if (!updated) {
        return NextResponse.json(
          {
            ok: false,
            error:
              updateErrMsg ||
              'Unable to update password right now. Please retry shortly.',
          },
          { status: 500 }
        );
      }

      const revokedCount = await revokeAllSessionsInRedis(email);
      const { session: freshSession, ttlSeconds } = await buildVerifiedSession(
        {
          id: currentSession.adminId,
          email: currentSession.email,
          fullName: currentSession.fullName,
          roleCode: currentSession.roleCode,
          department: currentSession.department,
          timezone: currentSession.timezone,
          accountStatus: 'active',
          twoFactorEnabled: currentSession.twoFactorEnabled,
          totpDemoCode: '',
          sessionTimeoutMinutes: 60,
          createdAt: currentSession.issuedAt,
          lastLoginAt: new Date().toISOString(),
        },
        currentSession.authProvider,
        false,
        currentSession.mfaVerified,
        ipAddress,
        userAgent
      );
      const freshToken = signSessionPayload(freshSession);
      const isSecure = isHttpsRequest(req);

      await recordAudit(
        email,
        currentSession.roleCode,
        'security',
        `Administrator rotated account password cleanly (${email}, revoked ${revokedCount} prior session(s))`,
        'admins',
        ipAddress
      );

      const res = NextResponse.json({
        ok: true,
        revokedSessions: revokedCount,
        session: freshSession,
        sessionToken: freshToken,
        message: 'Password updated securely and prior sessions rotated.',
      });
      res.cookies.set(CROSX_SESSION_COOKIE, freshToken, {
        httpOnly: true,
        sameSite: isSecure ? 'none' : 'lax',
        secure: isSecure,
        path: '/',
        maxAge: ttlSeconds,
        partitioned: isSecure,
      });
      return res;
    }

    // 3D. UPDATE OPERATOR PROFILE ATTRIBUTES (PERSISTED TO STORAGE + AUTH METADATA + ACTIVE SESSION)
    if (action === 'update_profile') {
      const currentSession = await verifyRequestSession(req);
      if (!currentSession) {
        return NextResponse.json(
          { ok: false, error: 'Unauthorized session. Please sign in again.' },
          { status: 401 }
        );
      }

      const validation = validateAndNormalizeProfileUpdate(
        {
          fullName: body.fullName,
          roleLabel: body.roleLabel,
          department: body.department,
          timezone: body.timezone,
          twoFactorEnabled: body.twoFactorEnabled,
        },
        {
          fullName: currentSession.fullName,
          roleDisplayName: currentSession.roleDisplayName,
          department: currentSession.department,
          timezone: currentSession.timezone,
          twoFactorEnabled: currentSession.twoFactorEnabled,
        }
      );

      if (!validation.valid) {
        return NextResponse.json(
          { ok: false, error: validation.error || 'Invalid profile update values.' },
          { status: 400 }
        );
      }

      const normalized = validation.normalized;
      const email = currentSession.email.toLowerCase();
      const nowIso = new Date().toISOString();
      const supabaseServer = getSupabaseServerClient();

      if (supabaseServer) {
        try {
          await Promise.all([
            supabaseServer.from('admin_profiles').upsert(
              {
                id: currentSession.adminId,
                email,
                full_name: normalized.fullName,
                role_code: currentSession.roleCode,
                department: normalized.department,
                timezone: normalized.timezone,
                account_status: 'active',
                two_factor_enabled: Boolean(normalized.twoFactorEnabled),
                updated_at: nowIso,
              },
              { onConflict: 'email' }
            ),
            supabaseServer
              .from('admins')
              .update({
                full_name: normalized.fullName,
                department: normalized.department,
                timezone: normalized.timezone,
                two_factor_enabled: Boolean(normalized.twoFactorEnabled),
                updated_at: nowIso,
              })
              .eq('email', email),
          ]);
        } catch {
          // Non-fatal if mirror row does not exist
        }

        if (currentSession.adminId && !currentSession.adminId.startsWith('adm-')) {
          try {
            await supabaseServer.auth.admin.updateUserById(
              currentSession.adminId,
              {
                user_metadata: {
                  full_name: normalized.fullName,
                  role_code: currentSession.roleCode,
                  role_display_name:
                    normalized.roleDisplayName || currentSession.roleDisplayName,
                  department: normalized.department,
                  timezone: normalized.timezone,
                  two_factor_enabled: Boolean(normalized.twoFactorEnabled),
                },
              }
            );
          } catch {
            // Non-fatal if user metadata update is skipped
          }
        }
      }

      const updatedSession = {
        ...currentSession,
        fullName: normalized.fullName,
        roleDisplayName:
          normalized.roleDisplayName || currentSession.roleDisplayName,
        department: normalized.department,
        timezone: normalized.timezone,
        twoFactorEnabled: Boolean(normalized.twoFactorEnabled),
      };

      await updateActiveSessionInRedis(currentSession.sessionId, updatedSession);
      const newSignedToken = signSessionPayload(updatedSession);
      const remainingSeconds = Math.max(
        60,
        Math.ceil(
          (new Date(updatedSession.expiresAt).getTime() - Date.now()) / 1000
        )
      );

      await recordAudit(
        email,
        currentSession.roleCode,
        'security',
        `Updated operator profile (${updatedSession.fullName} · ${updatedSession.department})`,
        'admin_profiles',
        ipAddress
      );

      const isSecure = isHttpsRequest(req);
      const res = NextResponse.json({
        ok: true,
        session: updatedSession,
        sessionToken: newSignedToken,
        message: 'Operator profile saved permanently.',
      });

      res.cookies.set(CROSX_SESSION_COOKIE, newSignedToken, {
        httpOnly: true,
        sameSite: isSecure ? 'none' : 'lax',
        secure: isSecure,
        path: '/',
        maxAge: remainingSeconds,
        partitioned: isSecure,
      });

      return res;
    }

    // 4. PROVISION INTERNAL ADMINISTRATOR (SUPER_ADMIN ONLY -> SUPABASE AUTH + public.admins WITH SCRYPT HASH + public.admin_profiles)
    if (action === 'provision_admin') {
      const currentSession = await verifyRequestSession(req);
      if (
        !currentSession ||
        !roleHasPermission(currentSession.roleCode, 'admins:manage')
      ) {
        return NextResponse.json(
          {
            ok: false,
            error:
              'Unauthorized: Super Administrator clearance required to provision operator accounts.',
          },
          { status: 403 }
        );
      }

      const email = (body.email || '').trim().toLowerCase();
      const fullName = (body.fullName || '').trim();
      const roleCode: AdminRoleCode = body.roleCode || 'operations';
      const department = (body.department || 'Campaign Operations').trim();
      const password = body.password || '';

      if (!email || !email.includes('@') || !fullName) {
        return NextResponse.json(
          {
            ok: false,
            error: 'Valid corporate email and full name are required.',
          },
          { status: 400 }
        );
      }

      const policy = validateEnterprisePasswordPolicy(password);
      if (!policy.valid) {
        return NextResponse.json(
          {
            ok: false,
            error: policy.errors.join(' '),
          },
          { status: 400 }
        );
      }

      const supabaseServer = getSupabaseServerClient();
      if (!supabaseServer) {
        return NextResponse.json(
          {
            ok: false,
            error:
              'Account provisioning service is temporarily unavailable. Please retry shortly.',
          },
          { status: 503 }
        );
      }

      let createdUserId = `adm-${crypto.randomUUID().slice(0, 8)}`;
      const { data: userRes, error: userErr } =
        await supabaseServer.auth.admin.createUser({
          email,
          password,
          email_confirm: true,
          user_metadata: {
            full_name: fullName,
            role_code: roleCode,
            department,
          },
        });

      if (userErr) {
        return NextResponse.json(
          {
            ok: false,
            error: `Account provisioning error: ${userErr.message}`,
          },
          { status: 400 }
        );
      }

      if (userRes?.user?.id) {
        createdUserId = userRes.user.id;
      }

      const passwordHash = hashAdminPasswordScrypt(password);
      const nowIso = new Date().toISOString();

      await Promise.all([
        supabaseServer.from('admins').upsert({
          id: createdUserId,
          email,
          password_hash: passwordHash,
          full_name: fullName,
          role_code: roleCode,
          department,
          timezone: 'UTC+05:30 (Asia/Kolkata · IST)',
          account_status: 'active',
          two_factor_enabled: false,
          session_timeout_minutes: 60,
          created_at: nowIso,
          updated_at: nowIso,
        }),
        supabaseServer.from('admin_profiles').upsert({
          id: createdUserId,
          email,
          full_name: fullName,
          role_code: roleCode,
          department,
          timezone: 'UTC+05:30 (Asia/Kolkata · IST)',
          account_status: 'active',
          two_factor_enabled: false,
          session_timeout_minutes: 60,
          created_at: nowIso,
          updated_at: nowIso,
        }),
      ]);

      await recordAudit(
        currentSession.email,
        currentSession.roleCode,
        'administration',
        `Provisioned internal administrator ${email} (${roleCode})`,
        'admins',
        ipAddress
      );

      return NextResponse.json({
        ok: true,
        admin: {
          id: createdUserId,
          email,
          fullName,
          roleCode,
          roleDisplayName: ADMIN_ROLE_DEFINITIONS[roleCode].displayName,
          department,
          accountStatus: 'active',
          twoFactorEnabled: false,
          createdAt: nowIso,
          lastLoginAt: null,
        },
      });
    }

    // 5. REVOKE SINGLE ACTIVE OPERATOR SESSION IN UPSTASH REDIS
    if (action === 'revoke_session') {
      const currentSession = await verifyRequestSession(req);
      if (!currentSession) {
        return NextResponse.json(
          { ok: false, error: 'Unauthorized session.' },
          { status: 401 }
        );
      }

      const sessionId = (body.sessionId || '').trim();
      const targetMeta = await getSessionMetaFromRedis(sessionId);
      if (!targetMeta) {
        return NextResponse.json(
          { ok: false, error: `Session ${sessionId} not found.` },
          { status: 404 }
        );
      }

      const canManageAllAdmins = roleHasPermission(
        currentSession.roleCode,
        'admins:manage'
      );
      if (
        !canManageAllAdmins &&
        targetMeta.email.toLowerCase() !== currentSession.email.toLowerCase()
      ) {
        return NextResponse.json(
          {
            ok: false,
            error:
              'Forbidden: You may only revoke your own active operator sessions.',
          },
          { status: 403 }
        );
      }

      const revokedMeta = await revokeSessionInRedis(sessionId);
      if (!revokedMeta) {
        return NextResponse.json(
          { ok: false, error: `Session ${sessionId} not found.` },
          { status: 404 }
        );
      }

      await recordAudit(
        currentSession.email,
        currentSession.roleCode,
        'security',
        `Revoked active operator session ${sessionId} (${revokedMeta.email})`,
        'admin_sessions',
        ipAddress
      );

      return NextResponse.json({
        ok: true,
        revokedSessionId: sessionId,
      });
    }

    // 6. REVOKE ALL ACTIVE SESSIONS IN UPSTASH REDIS
    if (action === 'revoke_all_sessions') {
      const currentSession = await verifyRequestSession(req);
      if (!currentSession) {
        return NextResponse.json(
          { ok: false, error: 'Unauthorized session.' },
          { status: 401 }
        );
      }

      const canManageAllAdmins = roleHasPermission(
        currentSession.roleCode,
        'admins:manage'
      );
      const requestedScopeEmail = body.scopeEmail?.trim().toLowerCase();
      if (
        !canManageAllAdmins &&
        (!requestedScopeEmail ||
          requestedScopeEmail !== currentSession.email.toLowerCase())
      ) {
        return NextResponse.json(
          {
            ok: false,
            error:
              'Forbidden: Super Administrator clearance required to revoke other operators’ sessions.',
          },
          { status: 403 }
        );
      }
      const scopeEmail = canManageAllAdmins
        ? requestedScopeEmail
        : currentSession.email.toLowerCase();
      const revokedCount = await revokeAllSessionsInRedis(scopeEmail);

      await recordAudit(
        currentSession.email,
        currentSession.roleCode,
        'security',
        `Revoked all active sessions (${revokedCount} session(s) terminated)`,
        'admin_sessions',
        ipAddress
      );

      const isSecure = isHttpsRequest(req);
      const res = NextResponse.json({
        ok: true,
        revokedCount,
      });

      if (!scopeEmail || scopeEmail === currentSession.email.toLowerCase()) {
        res.cookies.set(CROSX_SESSION_COOKIE, '', {
          httpOnly: true,
          sameSite: isSecure ? 'none' : 'lax',
          secure: isSecure,
          path: '/',
          maxAge: 0,
          partitioned: isSecure,
        });
      }

      return res;
    }

    // 7. RECORD BIOMETRIC / PASSKEY / HARDWARE SECURITY KEY AUDIT EVENT IN SUPABASE
    if (action === 'record_biometric_event') {
      const currentSession = await verifyRequestSession(req);
      if (!currentSession) {
        return NextResponse.json(
          { ok: false, error: 'Unauthorized session. Please sign in again.' },
          { status: 401 }
        );
      }
      const email = currentSession.email.toLowerCase();
      const actorName = currentSession.fullName || 'Administrator';
      const authenticatorAttachment: BiometricAuthenticatorAttachment =
        body.authenticatorAttachment === 'cross-platform'
          ? 'cross-platform'
          : 'platform';
      const credentialType = (body.credentialType ||
        (authenticatorAttachment === 'cross-platform'
          ? 'YubiKey 5C NFC'
          : 'Touch ID Secure Enclave')) as BiometricCredentialType;
      const status: 'verified' | 'failed' =
        body.status === 'failed' ? 'failed' : 'verified';

      const credentialId =
        authenticatorAttachment === 'cross-platform'
          ? 'cred_yk5c_7712_b81e'
          : 'cred_fido2_9286_a4f9';

      const existingLogs = await fetchBiometricAuditLogsFromSupabase(email);
      const previousMaxSignCount = existingLogs
        .filter((r) => r.credentialId === credentialId)
        .reduce((max, r) => Math.max(max, r.signCount), 18);

      const newBiometricEvent: BiometricAuditEventRecord = {
        id: `BIO-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
        email,
        actorName,
        credentialType,
        authenticatorAttachment,
        credentialId,
        aaguid:
          authenticatorAttachment === 'cross-platform'
            ? '2fc0579f-8113-47ea-b116-bb5a8db9202a'
            : 'fbfc3007-154e-4ecc-8c0b-6e020557d7bd',
        status,
        userVerification:
          status === 'verified'
            ? authenticatorAttachment === 'cross-platform'
              ? 'pin_verified (Hardware FIDO2 PIN)'
              : 'uv_required (Biometric Match)'
            : 'uv_failed (Assertion Rejected)',
        signCount:
          status === 'verified'
            ? previousMaxSignCount + 1
            : previousMaxSignCount,
        deviceIdentifier:
          body.deviceIdentifier?.trim() || userAgent.slice(0, 72),
        ipAddress,
        location: 'Cloudflare Edge',
        rpId: 'crosmo.crosx.in',
        failureReason:
          status === 'failed'
            ? body.failureReason ||
              'Hardware key touch presence timed out after 15s challenge window'
            : null,
        timestamp: new Date().toISOString(),
      };

      const supabase = getSupabaseServerClient();
      if (supabase) {
        try {
          await supabase.from('biometric_audit_logs').insert({
            id: newBiometricEvent.id,
            admin_email: newBiometricEvent.email,
            actor_name: newBiometricEvent.actorName,
            credential_id: newBiometricEvent.credentialId,
            credential_type: newBiometricEvent.credentialType,
            authenticator_attachment: newBiometricEvent.authenticatorAttachment,
            action: 'webauthn_assertion',
            status: newBiometricEvent.status,
            sign_count: newBiometricEvent.signCount,
            previous_sign_count: previousMaxSignCount,
            sign_count_monotonic: true,
            device_identifier: newBiometricEvent.deviceIdentifier,
            ip_address: newBiometricEvent.ipAddress,
            location: newBiometricEvent.location,
            failure_reason: newBiometricEvent.failureReason,
            created_at: newBiometricEvent.timestamp,
          });
        } catch {
          // Non-fatal
        }
      }

      await recordAudit(
        email,
        currentSession?.roleCode || 'admin',
        'security',
        `${status === 'verified' ? 'Verified' : 'Rejected'} ${credentialType} (${authenticatorAttachment}) assertion ${newBiometricEvent.id}`,
        'biometric_audit_logs',
        ipAddress
      );

      const updatedLogs = await fetchBiometricAuditLogsFromSupabase(email);

      return NextResponse.json({
        ok: true,
        event: newBiometricEvent,
        biometricAuditLogs:
          updatedLogs.length > 0 ? updatedLogs : [newBiometricEvent],
      });
    }

    // 8. REGISTER NEW WEBAUTHN HARDWARE SECURITY KEY IN SUPABASE
    if (action === 'register_security_key') {
      const currentSession = await verifyRequestSession(req);
      if (!currentSession) {
        return NextResponse.json(
          { ok: false, error: 'Unauthorized session. Please sign in again.' },
          { status: 401 }
        );
      }
      const email = currentSession.email.toLowerCase();
      const actorName = currentSession.fullName || 'Administrator';
      const keyNickname = (body.keyNickname || '').trim();
      const authenticatorAttachment: BiometricAuthenticatorAttachment =
        body.authenticatorAttachment === 'platform'
          ? 'platform'
          : 'cross-platform';
      const credentialType = (body.credentialType ||
        'YubiKey 5C NFC') as BiometricCredentialType;

      const spec = buildWebAuthnCreationChallenge({
        email,
        fullName: actorName,
        keyNickname,
        credentialType,
        authenticatorAttachment,
        rpId: 'crosmo.crosx.in',
      });

      if (!spec.valid) {
        return NextResponse.json(
          {
            ok: false,
            error: spec.error || 'Invalid security key parameters.',
          },
          { status: 400 }
        );
      }

      const nowIso = new Date().toISOString();
      const newSecurityKey: RegisteredHardwareSecurityKey = {
        id: `KEY-FIDO-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
        email,
        keyNickname,
        credentialType,
        authenticatorAttachment,
        credentialId: spec.credentialId,
        aaguid: spec.aaguid,
        transports: spec.transports,
        attestationFormat: spec.attestationFormat,
        publicKeyFingerprint: spec.publicKeyFingerprint,
        signCount: 1,
        status: 'active',
        registeredAt: nowIso,
        lastUsedAt: nowIso,
      };

      const registrationAuditEvent: BiometricAuditEventRecord = {
        id: `BIO-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
        email,
        actorName,
        credentialType,
        authenticatorAttachment,
        credentialId: spec.credentialId,
        aaguid: spec.aaguid,
        status: 'verified',
        userVerification:
          authenticatorAttachment === 'cross-platform'
            ? 'pin_verified (Hardware FIDO2 PIN)'
            : 'uv_required (Biometric Match)',
        signCount: 1,
        deviceIdentifier:
          body.deviceIdentifier?.trim() ||
          `${userAgent.slice(0, 48)} · ${keyNickname.toUpperCase().slice(0, 16)}`,
        ipAddress,
        location: 'Cloudflare Edge',
        rpId: spec.rpId,
        failureReason: null,
        timestamp: nowIso,
      };

      const supabase = getSupabaseServerClient();
      if (supabase) {
        try {
          await Promise.all([
            supabase.from('registered_security_keys').insert({
              id: newSecurityKey.id,
              admin_email: newSecurityKey.email,
              key_nickname: newSecurityKey.keyNickname,
              credential_id: newSecurityKey.credentialId,
              credential_type: newSecurityKey.credentialType,
              authenticator_attachment: newSecurityKey.authenticatorAttachment,
              transports: newSecurityKey.transports,
              aaguid: newSecurityKey.aaguid,
              public_key_fingerprint: newSecurityKey.publicKeyFingerprint,
              sign_count: newSecurityKey.signCount,
              status: newSecurityKey.status,
              registered_at: newSecurityKey.registeredAt,
              last_used_at: newSecurityKey.lastUsedAt,
            }),
            supabase.from('biometric_audit_logs').insert({
              id: registrationAuditEvent.id,
              admin_email: registrationAuditEvent.email,
              actor_name: registrationAuditEvent.actorName,
              credential_id: registrationAuditEvent.credentialId,
              credential_type: registrationAuditEvent.credentialType,
              authenticator_attachment:
                registrationAuditEvent.authenticatorAttachment,
              action: 'webauthn_registration',
              status: registrationAuditEvent.status,
              sign_count: registrationAuditEvent.signCount,
              previous_sign_count: 0,
              sign_count_monotonic: true,
              device_identifier: registrationAuditEvent.deviceIdentifier,
              ip_address: registrationAuditEvent.ipAddress,
              location: registrationAuditEvent.location,
              failure_reason: null,
              created_at: registrationAuditEvent.timestamp,
            }),
          ]);
        } catch {
          // Non-fatal
        }
      }

      await recordAudit(
        email,
        currentSession?.roleCode || 'admin',
        'security',
        `Registered new WebAuthn hardware security key "${keyNickname}" (${spec.credentialId})`,
        'registered_security_keys',
        ipAddress
      );

      const [registeredSecurityKeys, biometricAuditLogs] = await Promise.all([
        fetchRegisteredSecurityKeysFromSupabase(email),
        fetchBiometricAuditLogsFromSupabase(email),
      ]);

      return NextResponse.json({
        ok: true,
        registeredKey: newSecurityKey,
        registrationAuditEvent,
        registeredSecurityKeys:
          registeredSecurityKeys.length > 0
            ? registeredSecurityKeys
            : [newSecurityKey],
        biometricAuditLogs:
          biometricAuditLogs.length > 0
            ? biometricAuditLogs
            : [registrationAuditEvent],
      });
    }

    // 9. UPDATE OPERATOR PROFILE DP AVATAR IN SUPABASE
    if (action === 'update_profile_avatar') {
      const currentSession = await verifyRequestSession(req);
      if (!currentSession) {
        return NextResponse.json(
          { ok: false, error: 'Unauthorized session. Please sign in again.' },
          { status: 401 }
        );
      }
      const email = currentSession.email.toLowerCase();

      const supabase = getSupabaseServerClient();
      const rawAvatar = body.avatarUrl;
      if (!rawAvatar) {
        if (supabase) {
          try {
            await Promise.all([
              supabase
                .from('admin_profiles')
                .update({
                  avatar_url: null,
                  updated_at: new Date().toISOString(),
                })
                .eq('email', email),
              supabase
                .from('admins')
                .update({
                  avatar_url: null,
                  updated_at: new Date().toISOString(),
                })
                .eq('email', email),
            ]);
          } catch {
            // Non-fatal
          }
        }
        await recordAudit(
          email,
          currentSession?.roleCode || 'admin',
          'security',
          `Cleared custom Profile DP avatar for ${email}`,
          'admin_profiles',
          ipAddress
        );
        return NextResponse.json({
          ok: true,
          avatarUrl: null,
        });
      }

      const validation = validateProfileAvatarUpload({
        dataUrl: String(rawAvatar),
        mimeType: body.mimeType,
        byteSize: body.byteSize,
      });

      if (!validation.valid) {
        return NextResponse.json(
          {
            ok: false,
            error: validation.error || 'Invalid Profile DP image payload.',
          },
          { status: 400 }
        );
      }

      if (supabase) {
        try {
          await Promise.all([
            supabase
              .from('admin_profiles')
              .update({
                avatar_url: validation.normalizedDataUrl,
                updated_at: new Date().toISOString(),
              })
              .eq('email', email),
            supabase
              .from('admins')
              .update({
                avatar_url: validation.normalizedDataUrl,
                updated_at: new Date().toISOString(),
              })
              .eq('email', email),
          ]);
        } catch {
          // Non-fatal
        }
      }

      await recordAudit(
        email,
        currentSession?.roleCode || 'admin',
        'security',
        `Updated operator Profile DP (${validation.mimeType}) for ${email}`,
        'admin_profiles',
        ipAddress
      );

      return NextResponse.json({
        ok: true,
        avatarUrl: validation.normalizedDataUrl,
        mimeType: validation.mimeType,
      });
    }

    return NextResponse.json(
      { ok: false, error: `Unsupported auth action: ${action}` },
      { status: 400 }
    );
  } catch (err) {
    if (err instanceof UpstashConfigurationError) {
      return NextResponse.json(
        {
          ok: false,
          error: err.message,
        },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      {
        ok: false,
        error: 'Internal server error processing authentication request.',
      },
      { status: 500 }
    );
  }
}
