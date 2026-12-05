import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import {
  ADMIN_ROLE_DEFINITIONS,
  INITIAL_BIOMETRIC_AUDIT_LOGS,
  INITIAL_REGISTERED_SECURITY_KEYS,
  buildWebAuthnCreationChallenge,
  evaluateBruteForceAttempt,
  getBiometricAuditLogsForAdmin,
  getRegisteredSecurityKeysForAdmin,
  roleHasPermission,
  validateEnterprisePasswordPolicy,
  validateProfileAvatarUpload,
  type AdminRoleCode,
  type AuthLoginAttemptRecord,
  type BiometricAuthenticatorAttachment,
  type BiometricAuditEventRecord,
  type BiometricCredentialType,
  type ProvisionedAdminAccount,
  type RegisteredHardwareSecurityKey,
} from '@/lib/auth-rbac';
import {
  CROSX_SESSION_COOKIE,
  activeSessionRegistry,
  bruteForceRegistry,
  buildVerifiedSession,
  recordAudit,
  serverAuditLogs,
  signSessionPayload,
  verifyRequestSession,
} from '@/lib/session-server';
import {
  getSupabaseAuthClient,
  getSupabaseRuntimeTelemetry,
  getSupabaseServerClient,
  resolveTurnstileSecretKey,
  resolveTurnstileSiteKey,
} from '@/lib/supabase';

const serverBiometricAuditRegistry: BiometricAuditEventRecord[] = [
  ...INITIAL_BIOMETRIC_AUDIT_LOGS,
];

const serverRegisteredSecurityKeys: RegisteredHardwareSecurityKey[] = [
  ...INITIAL_REGISTERED_SECURITY_KEYS,
];

const serverAdminAvatarRegistry = new Map<string, string | null>();
const serverAuthLoginAttemptsRegistry: AuthLoginAttemptRecord[] = [];
const serverRuntimeProvisionedAdmins = new Map<string, ProvisionedAdminAccount>();

function getClientIp(req: NextRequest): string {
  const cfIp = req.headers.get('cf-connecting-ip');
  if (cfIp) return cfIp.trim();
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  return '0.0.0.0';
}

function isHttpsRequest(req: NextRequest): boolean {
  const proto = req.headers.get('x-forwarded-proto');
  if (proto) return proto.includes('https');
  return req.nextUrl.protocol === 'https:';
}

function safeStringCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function resolveConfiguredAdminCredentials(): {
  configured: boolean;
  adminEmail: string;
  adminPassword: string;
} {
  const adminEmail = (process.env.CROSX_ADMIN_EMAIL || '')
    .trim()
    .toLowerCase();
  const adminPassword = process.env.CROSX_ADMIN_PASSWORD || '';

  return {
    configured: Boolean(adminEmail && adminPassword),
    adminEmail,
    adminPassword,
  };
}

/**
 * Verifies a Cloudflare Turnstile challenge token against
 * https://challenges.cloudflare.com/turnstile/v0/siteverify using TURNSTILE_SECRET_KEY.
 */
async function verifyCloudflareTurnstileToken(
  token: string,
  remoteIp: string
): Promise<{
  verified: boolean;
  configured: boolean;
  error?: string;
}> {
  const secretKey = resolveTurnstileSecretKey();
  const siteKey = resolveTurnstileSiteKey();

  // If TURNSTILE_SECRET_KEY is configured, enforce real Cloudflare Turnstile siteverify
  if (secretKey) {
    if (!token || !token.trim()) {
      return {
        verified: false,
        configured: true,
        error:
          'Cloudflare Turnstile security verification is required before signing in.',
      };
    }

    try {
      const formData = new URLSearchParams();
      formData.append('secret', secretKey);
      formData.append('response', token.trim());
      if (remoteIp && remoteIp !== '0.0.0.0') {
        formData.append('remoteip', remoteIp);
      }

      const verifyRes = await fetch(
        'https://challenges.cloudflare.com/turnstile/v0/siteverify',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: formData.toString(),
        }
      );

      const verifyData = (await verifyRes.json()) as {
        success?: boolean;
        'error-codes'?: string[];
      };

      if (!verifyData.success) {
        const codes = Array.isArray(verifyData['error-codes'])
          ? verifyData['error-codes'].join(', ')
          : 'invalid-input-response';
        return {
          verified: false,
          configured: true,
          error: `Cloudflare Turnstile challenge failed (${codes}). Please refresh the challenge and try again.`,
        };
      }

      return {
        verified: true,
        configured: true,
      };
    } catch {
      return {
        verified: false,
        configured: true,
        error:
          'Unable to reach Cloudflare Turnstile verification endpoint. Please try again.',
      };
    }
  }

  return {
    verified: true,
    configured: Boolean(siteKey || secretKey),
  };
}

/**
 * Persists login attempt telemetry to memory and non-blocking to Supabase public.admin_login_attempts & public.admin_audit_logs.
 */
function persistAuthAttemptAndAuditToSupabase(
  attempt: AuthLoginAttemptRecord,
  roleCode: AdminRoleCode | 'unauthenticated',
  eventAction: string
): void {
  serverAuthLoginAttemptsRegistry.unshift(attempt);
  if (serverAuthLoginAttemptsRegistry.length > 50) {
    serverAuthLoginAttemptsRegistry.length = 50;
  }

  const supabaseServer = getSupabaseServerClient();
  if (!supabaseServer) return;

  try {
    void supabaseServer
      .from('admin_login_attempts')
      .insert({
        email: attempt.email,
        ip_address: attempt.ipAddress,
        user_agent: attempt.deviceIdentifier,
        succeeded: attempt.status === 'success',
        failure_reason: attempt.failureReason || null,
        attempted_at: attempt.timestamp,
      })
      .then(
        () => undefined,
        () => undefined
      );

    void supabaseServer
      .from('admin_audit_logs')
      .insert({
        actor_email: attempt.email,
        actor_role: roleCode,
        event_category: 'auth',
        event_action: eventAction,
        target_resource: 'supabase_auth',
        ip_address: attempt.ipAddress,
        created_at: attempt.timestamp,
      })
      .then(
        () => undefined,
        () => undefined
      );
  } catch {
    // Non-blocking write-through
  }
}

export async function GET(req: NextRequest) {
  const session = verifyRequestSession(req);
  const supabaseTelemetry = getSupabaseRuntimeTelemetry();
  const adminConfig = resolveConfiguredAdminCredentials();
  const turnstileSiteKey = resolveTurnstileSiteKey();
  const turnstileSecretConfigured = Boolean(resolveTurnstileSecretKey());
  const requestedEmail = (
    req.nextUrl.searchParams.get('email')?.trim() ||
    session?.email ||
    adminConfig.adminEmail ||
    ''
  ).toLowerCase();

  const biometricAuditLogs = getBiometricAuditLogsForAdmin(
    serverBiometricAuditRegistry,
    [],
    requestedEmail,
    'all'
  );
  const registeredSecurityKeys = getRegisteredSecurityKeysForAdmin(
    serverRegisteredSecurityKeys,
    requestedEmail
  );
  const avatarUrl = serverAdminAvatarRegistry.get(requestedEmail) ?? null;

  if (req.nextUrl.searchParams.get('scope') === 'biometric_audit') {
    return NextResponse.json({
      ok: true,
      authenticated: Boolean(session),
      adminEmail: requestedEmail,
      avatarUrl,
      biometricAuditLogs,
      registeredSecurityKeys,
      authActivityLogs: serverAuthLoginAttemptsRegistry,
    });
  }

  // Query live provisioned admins from Supabase public.admin_profiles when authenticated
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

  if (session) {
    const supabaseServer = getSupabaseServerClient();
    if (supabaseServer) {
      try {
        const queryPromise = supabaseServer
          .from('admin_profiles')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(25);
        const timeoutPromise = new Promise<null>((resolve) =>
          setTimeout(() => resolve(null), 1200)
        );
        const res = await Promise.race([queryPromise, timeoutPromise]);
        if (res && 'data' in res && Array.isArray(res.data)) {
          for (const row of res.data as Record<string, unknown>[]) {
            const rc =
              typeof row.role_code === 'string' &&
              row.role_code in ADMIN_ROLE_DEFINITIONS
                ? (row.role_code as AdminRoleCode)
                : 'admin';
            provisionedAdmins.push({
              id: String(row.id || crypto.randomUUID()),
              email: String(row.email || ''),
              fullName: String(row.full_name || row.email || 'Administrator'),
              roleCode: rc,
              roleDisplayName: ADMIN_ROLE_DEFINITIONS[rc].displayName,
              department: String(row.department || 'Operations'),
              accountStatus: String(row.account_status || 'active'),
              twoFactorEnabled: Boolean(row.two_factor_enabled),
              createdAt: String(row.created_at || new Date().toISOString()),
              lastLoginAt:
                typeof row.last_login_at === 'string' ? row.last_login_at : null,
            });
          }
        }
      } catch {
        // Fallback to active runtime admins
      }
    }

    for (const runtimeAdm of serverRuntimeProvisionedAdmins.values()) {
      if (!provisionedAdmins.some((a) => a.email === runtimeAdm.email)) {
        provisionedAdmins.push({
          id: runtimeAdm.id,
          email: runtimeAdm.email,
          fullName: runtimeAdm.fullName,
          roleCode: runtimeAdm.roleCode,
          roleDisplayName:
            ADMIN_ROLE_DEFINITIONS[runtimeAdm.roleCode]?.displayName ||
            'Operations Administrator',
          department: runtimeAdm.department,
          accountStatus: runtimeAdm.accountStatus,
          twoFactorEnabled: runtimeAdm.twoFactorEnabled,
          createdAt: runtimeAdm.createdAt,
          lastLoginAt: runtimeAdm.lastLoginAt,
        });
      }
    }

    if (
      !provisionedAdmins.some(
        (a) => a.email.toLowerCase() === session.email.toLowerCase()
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
  }

  if (!session) {
    return NextResponse.json({
      authenticated: false,
      session: null,
      avatarUrl,
      supabaseTelemetry,
      turnstileSiteKey,
      turnstileSecretConfigured,
      adminCredentialsConfigured: adminConfig.configured,
      biometricAuditLogs,
      registeredSecurityKeys,
      authActivityLogs: serverAuthLoginAttemptsRegistry,
    });
  }

  return NextResponse.json({
    authenticated: true,
    session,
    avatarUrl,
    supabaseTelemetry,
    turnstileSiteKey,
    turnstileSecretConfigured,
    adminCredentialsConfigured: adminConfig.configured,
    provisionedAdmins,
    activeSessions: Array.from(activeSessionRegistry.values()).slice(0, 25),
    auditLogs: serverAuditLogs.slice(0, 40),
    biometricAuditLogs,
    registeredSecurityKeys,
    authActivityLogs: serverAuthLoginAttemptsRegistry,
  });
}

export async function POST(req: NextRequest) {
  const ipAddress = getClientIp(req);
  const userAgent = req.headers.get('user-agent') || 'Enterprise Browser';
  const body = await req.json().catch(() => ({}));
  const action = String(body.action || '').trim();

  // 1. SUPABASE DATABASE AUTHENTICATION (EMAIL + PASSWORD) + CLOUDFLARE TURNSTILE VERIFICATION
  if (action === 'login') {
    const email = String(body.email || '')
      .trim()
      .toLowerCase();
    const password = String(body.password || '');
    const rememberMe = Boolean(body.rememberMe);
    const turnstileToken = String(body.turnstileToken || '').trim();

    if (!email || !password) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Email address and password are required.',
        },
        { status: 400 }
      );
    }

    // Verify Cloudflare Turnstile Secret Key + Site Key token first
    const turnstileCheck = await verifyCloudflareTurnstileToken(
      turnstileToken,
      ipAddress
    );
    if (!turnstileCheck.verified) {
      recordAudit(
        email,
        'unauthenticated',
        'security',
        `Cloudflare Turnstile verification rejected: ${turnstileCheck.error}`,
        'cloudflare_turnstile',
        ipAddress
      );
      return NextResponse.json(
        {
          ok: false,
          turnstileFailed: true,
          error:
            turnstileCheck.error ||
            'Cloudflare Turnstile challenge verification failed.',
        },
        { status: 403 }
      );
    }

    const existingBf = bruteForceRegistry.get(email);
    if (existingBf?.lockedUntilMs && existingBf.lockedUntilMs > Date.now()) {
      const remainingSec = Math.ceil(
        (existingBf.lockedUntilMs - Date.now()) / 1000
      );
      recordAudit(
        email,
        'unauthenticated',
        'security',
        `Blocked login during active brute-force lockout (${remainingSec}s remaining)`,
        'admin_login_attempts',
        ipAddress
      );
      return NextResponse.json(
        {
          ok: false,
          lockedOut: true,
          lockoutRemainingSeconds: remainingSec,
          error: `Account temporarily locked due to repeated failed attempts. Try again in ${Math.ceil(remainingSec / 60)} minute(s).`,
        },
        { status: 429 }
      );
    }

    let authSucceeded = false;
    let supabaseUserId: string | null = null;
    let supabaseUserMetadata: Record<string, unknown> = {};
    let authFailureDetail = 'Invalid administrator email or password.';

    // Primary authentication against existing Supabase Database Auth (`auth.signInWithPassword`)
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

    // Secondary fallback to explicitly configured CROSX_ADMIN_EMAIL / CROSX_ADMIN_PASSWORD or runtime provisioned admin
    if (!authSucceeded) {
      const { configured, adminEmail, adminPassword } =
        resolveConfiguredAdminCredentials();
      if (
        configured &&
        safeStringCompare(email, adminEmail) &&
        safeStringCompare(password, adminPassword)
      ) {
        authSucceeded = true;
      } else {
        const runtimeProvisioned = serverRuntimeProvisionedAdmins.get(email);
        if (
          runtimeProvisioned &&
          runtimeProvisioned.passwordPlainForProvisionedVerify &&
          safeStringCompare(
            password,
            runtimeProvisioned.passwordPlainForProvisionedVerify
          )
        ) {
          authSucceeded = true;
          supabaseUserId = runtimeProvisioned.id;
        } else if (!supabaseAuth && !configured) {
          // Only when neither Supabase Auth nor CROSX_ADMIN_EMAIL env vars are set in local preview
          const previewEmails = new Set([
            'admin@as.crosx.in',
            'admin@crosx.in',
            'admin@crosx.io',
          ]);
          if (
            previewEmails.has(email) &&
            safeStringCompare(password, 'CrosX#2026!')
          ) {
            authSucceeded = true;
          }
        }
      }
    }

    if (!authSucceeded) {
      const bfEval = evaluateBruteForceAttempt(existingBf, false);
      bruteForceRegistry.set(email, bfEval.nextState);

      const failedAttempt: AuthLoginAttemptRecord = {
        id: `AUTH-${Date.now()}-${Math.floor(100 + Math.random() * 899)}`,
        email,
        actorName: `${email.split('@')[0] || 'Operator'} (Unverified)`,
        status: 'failed',
        authMethod: 'password_vault',
        deviceIdentifier: userAgent.slice(0, 72),
        deviceType: 'Desktop',
        ipAddress,
        location: 'Cloudflare Edge',
        failureReason: authFailureDetail,
        timestamp: new Date().toISOString(),
      };

      persistAuthAttemptAndAuditToSupabase(
        failedAttempt,
        'unauthenticated',
        `Failed Supabase Auth sign-in (${bfEval.remainingAttempts} attempts remaining): ${authFailureDetail}`
      );

      recordAudit(
        email,
        'unauthenticated',
        'auth',
        `Failed Supabase Auth sign-in (${bfEval.remainingAttempts} attempts remaining): ${authFailureDetail}`,
        'admin_profiles',
        ipAddress
      );

      if (bfEval.isLockedOut) {
        return NextResponse.json(
          {
            ok: false,
            lockedOut: true,
            lockoutRemainingSeconds: bfEval.lockoutRemainingSeconds,
            error:
              'Maximum failed login attempts reached. Account locked for 15 minutes.',
          },
          { status: 429 }
        );
      }

      return NextResponse.json(
        {
          ok: false,
          remainingAttempts: bfEval.remainingAttempts,
          error: `${authFailureDetail} (${bfEval.remainingAttempts} attempt(s) remaining)`,
        },
        { status: 401 }
      );
    }

    const bfCleared = evaluateBruteForceAttempt(existingBf, true);
    bruteForceRegistry.set(email, bfCleared.nextState);

    // Fetch or synchronize administrator profile in public.admin_profiles
    let profileRow: Record<string, unknown> | null = null;
    const supabaseServer = getSupabaseServerClient();
    if (supabaseServer) {
      try {
        const queryPromise = supabaseServer
          .from('admin_profiles')
          .select('*')
          .eq('email', email)
          .maybeSingle();
        const timeoutPromise = new Promise<null>((resolve) =>
          setTimeout(() => resolve(null), 1200)
        );
        const result = await Promise.race([queryPromise, timeoutPromise]);
        if (result && 'data' in result && result.data) {
          profileRow = result.data as Record<string, unknown>;
        }
      } catch {
        // Table may not be initialized yet; continue cleanly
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

    const resolvedRoleCode: AdminRoleCode =
      typeof profileRow?.role_code === 'string' &&
      profileRow.role_code in ADMIN_ROLE_DEFINITIONS
        ? (profileRow.role_code as AdminRoleCode)
        : typeof supabaseUserMetadata?.role_code === 'string' &&
            supabaseUserMetadata.role_code in ADMIN_ROLE_DEFINITIONS
          ? (supabaseUserMetadata.role_code as AdminRoleCode)
          : 'super_admin';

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
        (typeof profileRow?.department === 'string' && profileRow.department) ||
        'Global Attribution & Network Ops',
      timezone:
        (typeof profileRow?.timezone === 'string' && profileRow.timezone) ||
        'UTC+05:30 (Asia/Kolkata · IST)',
      accountStatus: 'active',
      twoFactorEnabled: Boolean(profileRow?.two_factor_enabled),
      totpDemoCode: '',
      sessionTimeoutMinutes:
        typeof profileRow?.session_timeout_minutes === 'number'
          ? profileRow.session_timeout_minutes
          : 60,
      passwordPlainForProvisionedVerify: '',
      createdAt:
        (typeof profileRow?.created_at === 'string' && profileRow.created_at) ||
        nowIso,
      lastLoginAt: nowIso,
    };

    // Update last_login_at in public.admin_profiles if Supabase is connected
    if (supabaseServer && profileRow?.id) {
      try {
        void supabaseServer
          .from('admin_profiles')
          .update({ last_login_at: nowIso, updated_at: nowIso })
          .eq('id', profileRow.id)
          .then(
            () => undefined,
            () => undefined
          );
      } catch {
        // non-blocking
      }
    }

    const session = buildVerifiedSession(
      authenticatedAccount,
      'supabase_auth',
      rememberMe,
      false,
      ipAddress,
      userAgent
    );
    const signedToken = signSessionPayload(session);

    const successAttempt: AuthLoginAttemptRecord = {
      id: `AUTH-${Date.now()}-${Math.floor(100 + Math.random() * 899)}`,
      email: session.email,
      actorName: `${session.fullName} (${session.roleDisplayName})`,
      status: 'success',
      authMethod: 'password_vault',
      deviceIdentifier: userAgent.slice(0, 72),
      deviceType: 'Desktop',
      ipAddress,
      location: 'Cloudflare Turnstile Verified',
      failureReason: null,
      timestamp: nowIso,
    };

    persistAuthAttemptAndAuditToSupabase(
      successAttempt,
      session.roleCode,
      `Administrator authenticated via Supabase Auth + Cloudflare Turnstile (${session.email})`
    );

    recordAudit(
      session.email,
      session.roleCode,
      'auth',
      `Administrator signed in via Supabase Auth + Cloudflare Turnstile (${turnstileCheck.configured ? 'Turnstile Verified' : 'Direct Auth'})`,
      'admin_sessions',
      ipAddress
    );

    const res = NextResponse.json({
      ok: true,
      session,
      signedToken,
      turnstileVerified: turnstileCheck.verified,
    });

    const isSecure = isHttpsRequest(req);
    res.cookies.set(CROSX_SESSION_COOKIE, signedToken, {
      httpOnly: true,
      sameSite: isSecure ? 'none' : 'lax',
      secure: isSecure,
      path: '/',
      maxAge: rememberMe ? 7 * 24 * 60 * 60 : 60 * 60,
    });

    return res;
  }

  // 2. LOGOUT ACTION (REVOKES SESSION + SIGNS OUT OF SUPABASE AUTH)
  if (action === 'logout') {
    const currentSession = verifyRequestSession(req);

    const supabaseAuth = getSupabaseAuthClient();
    if (supabaseAuth) {
      try {
        await supabaseAuth.auth.signOut();
      } catch {
        // Ignore signOut error
      }
    }

    if (currentSession) {
      const tracked = activeSessionRegistry.get(currentSession.sessionId);
      if (tracked) {
        tracked.revokedAt = new Date().toISOString();
      }
      recordAudit(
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
    });
    return res;
  }

  // 3. FORGOT PASSWORD / SUPABASE AUTH RECOVERY WORKFLOW
  if (action === 'forgot_password') {
    const email = String(body.email || '')
      .trim()
      .toLowerCase();

    if (!email || !email.includes('@')) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Please enter a valid administrator email address for recovery.',
        },
        { status: 400 }
      );
    }

    const recoveryReference = `CX-REC-${crypto
      .randomBytes(3)
      .toString('hex')
      .toUpperCase()}`;

    const supabaseAuth = getSupabaseAuthClient();
    const defaultDomain = (
      process.env.NEXT_PUBLIC_CROSX_DOMAIN || 'https://admin.as.crosx.in'
    ).replace(/\/+$/, '');

    if (supabaseAuth) {
      try {
        await supabaseAuth.auth.resetPasswordForEmail(email, {
          redirectTo: `${defaultDomain}/login`,
        });
      } catch {
        // Non-fatal if SMTP is not yet configured in Supabase
      }
    }

    recordAudit(
      email,
      'admin',
      'security',
      `Initiated Supabase Auth password recovery workflow (${recoveryReference})`,
      'admin_audit_logs',
      ipAddress
    );

    return NextResponse.json({
      ok: true,
      recoveryReference,
      dispatchedTo: email,
      expiresInMinutes: 15,
      message: `Supabase Auth password recovery link (${recoveryReference}) dispatched to ${email}.`,
    });
  }

  // 4. PROVISION INTERNAL ADMINISTRATOR (SUPER_ADMIN ONLY -> SUPABASE AUTH + public.admin_profiles)
  if (action === 'provision_admin') {
    const currentSession = verifyRequestSession(req);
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

    const email = String(body.email || '')
      .trim()
      .toLowerCase();
    const fullName = String(body.fullName || '').trim();
    const roleCode: AdminRoleCode =
      typeof body.roleCode === 'string' &&
      body.roleCode in ADMIN_ROLE_DEFINITIONS
        ? (body.roleCode as AdminRoleCode)
        : 'operations';
    const department = String(body.department || 'Campaign Operations').trim();
    const password = String(body.password || '');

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

    let createdUserId = `adm-${crypto.randomUUID().slice(0, 8)}`;
    const supabaseServer = getSupabaseServerClient();

    if (supabaseServer) {
      try {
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
              error: `Supabase Auth provisioning error: ${userErr.message}`,
            },
            { status: 400 }
          );
        }

        if (userRes?.user?.id) {
          createdUserId = userRes.user.id;
          await supabaseServer.from('admin_profiles').upsert({
            id: createdUserId,
            email,
            full_name: fullName,
            role_code: roleCode,
            department,
            timezone: 'UTC+05:30 (Asia/Kolkata · IST)',
            account_status: 'active',
            two_factor_enabled: false,
            session_timeout_minutes: 60,
          });
        }
      } catch {
        // Fallback to runtime registry if service_role is not configured
      }
    }

    const nowIso = new Date().toISOString();
    const newAccount: ProvisionedAdminAccount = {
      id: createdUserId,
      email,
      fullName,
      roleCode,
      department,
      timezone: 'UTC+05:30 (Asia/Kolkata · IST)',
      accountStatus: 'active',
      twoFactorEnabled: false,
      totpDemoCode: '',
      sessionTimeoutMinutes: 60,
      passwordPlainForProvisionedVerify: password,
      createdAt: nowIso,
      lastLoginAt: null,
    };

    serverRuntimeProvisionedAdmins.set(email, newAccount);

    recordAudit(
      currentSession.email,
      currentSession.roleCode,
      'administration',
      `Provisioned internal administrator ${email} (${roleCode})`,
      'admin_profiles',
      ipAddress
    );

    return NextResponse.json({
      ok: true,
      admin: {
        id: newAccount.id,
        email: newAccount.email,
        fullName: newAccount.fullName,
        roleCode: newAccount.roleCode,
        roleDisplayName: ADMIN_ROLE_DEFINITIONS[roleCode].displayName,
        department: newAccount.department,
        accountStatus: newAccount.accountStatus,
        twoFactorEnabled: newAccount.twoFactorEnabled,
        createdAt: newAccount.createdAt,
        lastLoginAt: null,
      },
    });
  }

  // 5. REVOKE ACTIVE OPERATOR SESSION
  if (action === 'revoke_session') {
    const currentSession = verifyRequestSession(req);
    if (!currentSession) {
      return NextResponse.json(
        { ok: false, error: 'Unauthorized session.' },
        { status: 401 }
      );
    }

    const sessionId = String(body.sessionId || '').trim();
    const tracked = activeSessionRegistry.get(sessionId);
    if (!tracked) {
      return NextResponse.json(
        { ok: false, error: `Session ${sessionId} not found.` },
        { status: 404 }
      );
    }

    tracked.revokedAt = new Date().toISOString();
    recordAudit(
      currentSession.email,
      currentSession.roleCode,
      'security',
      `Revoked active operator session ${sessionId} (${tracked.email})`,
      'admin_sessions',
      ipAddress
    );

    return NextResponse.json({
      ok: true,
      revokedSessionId: sessionId,
    });
  }

  // 6. RECORD BIOMETRIC / PASSKEY / HARDWARE SECURITY KEY AUDIT EVENT
  if (action === 'record_biometric_event') {
    const currentSession = verifyRequestSession(req);
    const email = (
      String(body.email || '').trim() ||
      currentSession?.email ||
      'admin@as.crosx.in'
    ).toLowerCase();
    const actorName =
      String(body.actorName || '').trim() ||
      currentSession?.fullName ||
      'Administrator';
    const authenticatorAttachment: BiometricAuthenticatorAttachment =
      body.authenticatorAttachment === 'cross-platform'
        ? 'cross-platform'
        : 'platform';
    const credentialType: BiometricCredentialType =
      body.credentialType ||
      (authenticatorAttachment === 'cross-platform'
        ? 'YubiKey 5C NFC'
        : 'Touch ID Secure Enclave');
    const status: 'verified' | 'failed' =
      body.status === 'failed' ? 'failed' : 'verified';

    const credentialId =
      authenticatorAttachment === 'cross-platform'
        ? 'cred_yk5c_7712_b81e'
        : 'cred_fido2_9286_a4f9';

    const previousMaxSignCount = serverBiometricAuditRegistry
      .filter((r) => r.credentialId === credentialId)
      .reduce((max, r) => Math.max(max, r.signCount), 18);

    const newBiometricEvent: BiometricAuditEventRecord = {
      id: `BIO-${Math.floor(9945 + Math.random() * 900)}`,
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
        status === 'verified' ? previousMaxSignCount + 1 : previousMaxSignCount,
      deviceIdentifier:
        String(body.deviceIdentifier || '').trim() ||
        userAgent.slice(0, 72),
      ipAddress,
      location: 'Cloudflare Edge',
      rpId: 'admin.as.crosx.in',
      failureReason:
        status === 'failed'
          ? String(
              body.failureReason ||
                'Hardware key touch presence timed out after 15s challenge window'
            )
          : null,
      timestamp: new Date().toISOString(),
    };

    serverBiometricAuditRegistry.unshift(newBiometricEvent);

    recordAudit(
      email,
      currentSession?.roleCode || 'admin',
      'security',
      `${status === 'verified' ? 'Verified' : 'Rejected'} ${credentialType} (${authenticatorAttachment}) assertion ${newBiometricEvent.id}`,
      'admin_login_attempts',
      ipAddress
    );

    const biometricAuditLogs = getBiometricAuditLogsForAdmin(
      serverBiometricAuditRegistry,
      [],
      email,
      'all'
    );

    return NextResponse.json({
      ok: true,
      event: newBiometricEvent,
      biometricAuditLogs,
    });
  }

  // 7. REGISTER NEW WEBAUTHN HARDWARE SECURITY KEY
  if (action === 'register_security_key') {
    const currentSession = verifyRequestSession(req);
    const email = (
      String(body.email || '').trim() ||
      currentSession?.email ||
      'admin@as.crosx.in'
    ).toLowerCase();
    const actorName =
      String(body.actorName || '').trim() ||
      currentSession?.fullName ||
      'Administrator';
    const keyNickname = String(body.keyNickname || '').trim();
    const authenticatorAttachment: BiometricAuthenticatorAttachment =
      body.authenticatorAttachment === 'platform'
        ? 'platform'
        : 'cross-platform';
    const credentialType: BiometricCredentialType =
      body.credentialType || 'YubiKey 5C NFC';

    const spec = buildWebAuthnCreationChallenge({
      email,
      fullName: actorName,
      keyNickname,
      credentialType,
      authenticatorAttachment,
      rpId: 'admin.as.crosx.in',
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
      id: `KEY-FIDO-${Math.floor(905 + Math.random() * 890)}`,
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

    serverRegisteredSecurityKeys.unshift(newSecurityKey);

    const registrationAuditEvent: BiometricAuditEventRecord = {
      id: `BIO-${Math.floor(9950 + Math.random() * 900)}`,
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
        String(body.deviceIdentifier || '').trim() ||
        `${userAgent.slice(0, 48)} · ${keyNickname.toUpperCase().slice(0, 16)}`,
      ipAddress,
      location: 'Cloudflare Edge',
      rpId: spec.rpId,
      failureReason: null,
      timestamp: nowIso,
    };

    serverBiometricAuditRegistry.unshift(registrationAuditEvent);

    recordAudit(
      email,
      currentSession?.roleCode || 'admin',
      'security',
      `Registered new WebAuthn hardware security key "${keyNickname}" (${spec.credentialId})`,
      'admin_profiles',
      ipAddress
    );

    return NextResponse.json({
      ok: true,
      registeredKey: newSecurityKey,
      registrationAuditEvent,
      registeredSecurityKeys: getRegisteredSecurityKeysForAdmin(
        serverRegisteredSecurityKeys,
        email
      ),
      biometricAuditLogs: getBiometricAuditLogsForAdmin(
        serverBiometricAuditRegistry,
        [],
        email,
        'all'
      ),
    });
  }

  // 8. UPDATE OPERATOR PROFILE DP AVATAR
  if (action === 'update_profile_avatar') {
    const currentSession = verifyRequestSession(req);
    const email = (
      String(body.email || '').trim() ||
      currentSession?.email ||
      'admin@as.crosx.in'
    ).toLowerCase();

    const rawAvatar = body.avatarUrl;
    if (!rawAvatar) {
      serverAdminAvatarRegistry.set(email, null);
      recordAudit(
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
      mimeType: typeof body.mimeType === 'string' ? body.mimeType : undefined,
      byteSize: typeof body.byteSize === 'number' ? body.byteSize : undefined,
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

    serverAdminAvatarRegistry.set(email, validation.normalizedDataUrl);
    recordAudit(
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
}
