export type NavSectionId =
  | 'dashboard'
  | 'campaign-create'
  | 'campaign-all'
  | 'reports-submission'
  | 'reports-click'
  | 'reports-conversion'
  | 'reports-crm'
  | 'management-referral'
  | 'management-tracker'
  | 'earning-payments'
  | 'earning-revenue'
  | 'postback-global'
  | 'postback-webhooks'
  | 'postback-ip'
  | 'template-create'
  | 'template-all'
  | 'profile'
  | 'api'
  | 'settings';

export type AdminRoleCode =
  | 'super_admin'
  | 'admin'
  | 'operations'
  | 'finance'
  | 'read_only';

export type AccountStatus =
  | 'active'
  | 'suspended'
  | 'locked'
  | 'invited'
  | 'revoked';

export type AdminPermissionKey =
  | 'dashboard:view'
  | 'campaigns:view'
  | 'campaigns:write'
  | 'submissions:view'
  | 'submissions:write'
  | 'conversions:view'
  | 'conversions:write'
  | 'tracker:view'
  | 'tracker:write'
  | 'referrals:view'
  | 'referrals:write'
  | 'payments:view'
  | 'payments:execute'
  | 'revenue:view'
  | 'revenue:write'
  | 'postback:manage'
  | 'templates:manage'
  | 'api:manage'
  | 'settings:manage'
  | 'admins:manage';

export interface AdminRoleDefinition {
  roleCode: AdminRoleCode;
  displayName: string;
  clearanceLevel: 1 | 2 | 3 | 4 | 5;
  description: string;
  permissions: AdminPermissionKey[];
}

export interface ProvisionedAdminAccount {
  id: string;
  email: string;
  fullName: string;
  roleCode: AdminRoleCode;
  department: string;
  timezone: string;
  accountStatus: AccountStatus;
  twoFactorEnabled: boolean;
  totpDemoCode: string;
  sessionTimeoutMinutes: number;
  passwordHash?: string;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface VerifiedAdminSession {
  sessionId: string;
  adminId: string;
  email: string;
  fullName: string;
  roleCode: AdminRoleCode;
  roleDisplayName: string;
  clearanceLevel: number;
  department: string;
  timezone: string;
  twoFactorEnabled: boolean;
  mfaVerified: boolean;
  permissions: AdminPermissionKey[];
  authProvider: 'supabase_auth' | 'provisioned_internal_vault';
  issuedAt: string;
  expiresAt: string;
}

export interface BruteForceState {
  failedAttempts: number;
  firstFailedAtMs: number;
  lockedUntilMs: number | null;
}

export const MAX_LOGIN_ATTEMPTS_BEFORE_LOCKOUT = 5;
export const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes
export const LOGIN_ATTEMPT_WINDOW_MS = 15 * 60 * 1000;

export const ALL_PERMISSIONS: AdminPermissionKey[] = [
  'dashboard:view',
  'campaigns:view',
  'campaigns:write',
  'submissions:view',
  'submissions:write',
  'conversions:view',
  'conversions:write',
  'tracker:view',
  'tracker:write',
  'referrals:view',
  'referrals:write',
  'payments:view',
  'payments:execute',
  'revenue:view',
  'revenue:write',
  'postback:manage',
  'templates:manage',
  'api:manage',
  'settings:manage',
  'admins:manage',
];

export const ADMIN_ROLE_DEFINITIONS: Record<AdminRoleCode, AdminRoleDefinition> = {
  super_admin: {
    roleCode: 'super_admin',
    displayName: 'Super Administrator',
    clearanceLevel: 5,
    description:
      'Unrestricted control over all CrosX modules, administrator provisioning, API keys, S2S postbacks, and INR settlements.',
    permissions: [...ALL_PERMISSIONS],
  },
  admin: {
    roleCode: 'admin',
    displayName: 'Operations Administrator',
    clearanceLevel: 4,
    description:
      'Full operational access across campaigns, trackers, postbacks, templates, and financial reporting.',
    permissions: ALL_PERMISSIONS.filter((p) => p !== 'admins:manage'),
  },
  operations: {
    roleCode: 'operations',
    displayName: 'Campaign & Attribution Operations',
    clearanceLevel: 3,
    description:
      'Manage campaigns, attribution trackers, submissions, conversions, referrals, and templates. No treasury payout execution or API/system administration.',
    permissions: [
      'dashboard:view',
      'campaigns:view',
      'campaigns:write',
      'submissions:view',
      'submissions:write',
      'conversions:view',
      'conversions:write',
      'tracker:view',
      'tracker:write',
      'referrals:view',
      'referrals:write',
      'templates:manage',
    ],
  },
  finance: {
    roleCode: 'finance',
    displayName: 'Treasury & INR Finance Controller',
    clearanceLevel: 3,
    description:
      'Manage advertiser billing, user/referral INR payouts, revenue ledger, and conversion audits. No campaign creation, postback, or API key mutation.',
    permissions: [
      'dashboard:view',
      'campaigns:view',
      'conversions:view',
      'payments:view',
      'payments:execute',
      'revenue:view',
      'revenue:write',
    ],
  },
  read_only: {
    roleCode: 'read_only',
    displayName: 'Read-Only Executive Auditor',
    clearanceLevel: 1,
    description:
      'Read-only visibility across dashboards, campaigns, submissions, conversions, trackers, and financial ledgers. Zero write permissions.',
    permissions: [
      'dashboard:view',
      'campaigns:view',
      'submissions:view',
      'conversions:view',
      'tracker:view',
      'referrals:view',
      'payments:view',
      'revenue:view',
    ],
  },
};

/**
 * Required permission to view/enter each internal panel navigation section.
 * Note: Profile is accessible to any authenticated active administrator so they can view/rotate their own credentials.
 */
export const SECTION_REQUIRED_PERMISSION: Record<
  NavSectionId,
  AdminPermissionKey | 'authenticated_self'
> = {
  dashboard: 'dashboard:view',
  'campaign-create': 'campaigns:write',
  'campaign-all': 'campaigns:view',
  'reports-submission': 'submissions:view',
  'reports-click': 'submissions:view',
  'reports-conversion': 'conversions:view',
  'reports-crm': 'conversions:view',
  'management-referral': 'referrals:view',
  'management-tracker': 'tracker:view',
  'earning-payments': 'payments:view',
  'earning-revenue': 'revenue:view',
  'postback-global': 'postback:manage',
  'postback-webhooks': 'postback:manage',
  'postback-ip': 'postback:manage',
  'template-create': 'templates:manage',
  'template-all': 'templates:manage',
  profile: 'authenticated_self',
  api: 'api:manage',
  settings: 'settings:manage',
};

/**
 * Pure function: Check whether a given role has a specific permission.
 */
export function roleHasPermission(
  roleCode: AdminRoleCode,
  permission: AdminPermissionKey
): boolean {
  const def = ADMIN_ROLE_DEFINITIONS[roleCode];
  if (!def) return false;
  if (roleCode === 'super_admin') return true;
  return def.permissions.includes(permission);
}

/**
 * Pure function: Check whether a role can access a given internal panel navigation section.
 */
export function canRoleAccessSection(
  roleCode: AdminRoleCode,
  section: NavSectionId
): { allowed: boolean; requiredPermission: string } {
  const req = SECTION_REQUIRED_PERMISSION[section];
  if (!req || req === 'authenticated_self') {
    return { allowed: true, requiredPermission: 'authenticated_self' };
  }
  return {
    allowed: roleHasPermission(roleCode, req),
    requiredPermission: req,
  };
}

/**
 * Pure function: Validate enterprise password policy.
 * Requires >= 10 characters, uppercase, lowercase, digit, and special character.
 */
export function validateEnterprisePasswordPolicy(password: string): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];
  if (password.length < 10) {
    errors.push('Password must be at least 10 characters long.');
  }
  if (!/[A-Z]/.test(password)) {
    errors.push('Password must include at least one uppercase letter.');
  }
  if (!/[a-z]/.test(password)) {
    errors.push('Password must include at least one lowercase letter.');
  }
  if (!/[0-9]/.test(password)) {
    errors.push('Password must include at least one number.');
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    errors.push('Password must include at least one special character.');
  }
  return {
    valid: errors.length === 0,
    errors,
  };
}

/**
 * Pure function: Evaluate brute-force login attempt state.
 */
export function evaluateBruteForceAttempt(
  currentState: BruteForceState | undefined,
  succeeded: boolean,
  nowMs: number = Date.now()
): {
  nextState: BruteForceState;
  isLockedOut: boolean;
  remainingAttempts: number;
  lockoutRemainingSeconds: number;
} {
  const base: BruteForceState = currentState
    ? { ...currentState }
    : {
        failedAttempts: 0,
        firstFailedAtMs: nowMs,
        lockedUntilMs: null,
      };

  // Check if currently locked out
  if (base.lockedUntilMs && base.lockedUntilMs > nowMs) {
    const lockoutRemainingSeconds = Math.ceil((base.lockedUntilMs - nowMs) / 1000);
    return {
      nextState: base,
      isLockedOut: true,
      remainingAttempts: 0,
      lockoutRemainingSeconds,
    };
  }

  // Reset window if previous failures were outside the 15-minute observation window
  if (
    base.lockedUntilMs &&
    base.lockedUntilMs <= nowMs
  ) {
    base.failedAttempts = 0;
    base.lockedUntilMs = null;
    base.firstFailedAtMs = nowMs;
  } else if (nowMs - base.firstFailedAtMs > LOGIN_ATTEMPT_WINDOW_MS) {
    base.failedAttempts = 0;
    base.firstFailedAtMs = nowMs;
  }

  if (succeeded) {
    return {
      nextState: {
        failedAttempts: 0,
        firstFailedAtMs: nowMs,
        lockedUntilMs: null,
      },
      isLockedOut: false,
      remainingAttempts: MAX_LOGIN_ATTEMPTS_BEFORE_LOCKOUT,
      lockoutRemainingSeconds: 0,
    };
  }

  const failedAttempts = base.failedAttempts + 1;
  const shouldLock = failedAttempts >= MAX_LOGIN_ATTEMPTS_BEFORE_LOCKOUT;
  const lockedUntilMs = shouldLock ? nowMs + LOCKOUT_DURATION_MS : null;

  return {
    nextState: {
      failedAttempts,
      firstFailedAtMs: base.failedAttempts === 0 ? nowMs : base.firstFailedAtMs,
      lockedUntilMs,
    },
    isLockedOut: shouldLock,
    remainingAttempts: Math.max(0, MAX_LOGIN_ATTEMPTS_BEFORE_LOCKOUT - failedAttempts),
    lockoutRemainingSeconds: shouldLock ? Math.ceil(LOCKOUT_DURATION_MS / 1000) : 0,
  };
}

/**
 * Catalog of all 38 relational tables across the 8 required database modules in crosx_supabase_setup.sql
 */
export interface SupabaseModuleTableSpec {
  moduleCode: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H';
  moduleTitle: string;
  tableName: string;
  primaryKey: string;
  rlsPolicySummary: string;
  description: string;
}

export const SUPABASE_RELATIONAL_SCHEMA_CATALOG: SupabaseModuleTableSpec[] = [
  // Module A: Authentication & Administration
  { moduleCode: 'A', moduleTitle: 'Authentication & Administration', tableName: 'admin_roles', primaryKey: 'id (UUID)', rlsPolicySummary: 'Read: active admins | Write: super_admin', description: '5-tier RBAC role definitions and security clearance levels' },
  { moduleCode: 'A', moduleTitle: 'Authentication & Administration', tableName: 'admin_permissions', primaryKey: 'id (UUID)', rlsPolicySummary: 'Read: active admins | Write: super_admin', description: 'Granular module & action permission keys' },
  { moduleCode: 'A', moduleTitle: 'Authentication & Administration', tableName: 'admin_role_permissions', primaryKey: '(role_code, permission_key)', rlsPolicySummary: 'Read: active admins | Write: super_admin', description: 'Many-to-many role-to-permission assignments' },
  { moduleCode: 'A', moduleTitle: 'Authentication & Administration', tableName: 'admin_profiles', primaryKey: 'id (UUID -> auth.users)', rlsPolicySummary: 'Read: self/admin/super_admin | Write: super_admin', description: 'Internal operator profiles linked 1:1 with Supabase Auth (no public signup)' },
  { moduleCode: 'A', moduleTitle: 'Authentication & Administration', tableName: 'admin_sessions', primaryKey: 'id (UUID)', rlsPolicySummary: 'Read/Revoke: self or super_admin', description: 'Server-validated operator sessions with instant revocation' },
  { moduleCode: 'A', moduleTitle: 'Authentication & Administration', tableName: 'admin_login_attempts', primaryKey: 'id (UUID)', rlsPolicySummary: 'Read: super_admin, admin', description: 'Brute-force rate limiting and IP lockout telemetry' },
  { moduleCode: 'A', moduleTitle: 'Authentication & Administration', tableName: 'admin_audit_logs', primaryKey: 'id (UUID)', rlsPolicySummary: 'Read: super_admin, admin | Insert: active admins', description: 'Immutable security & administrative audit log' },

  // Module B: Campaign Management
  { moduleCode: 'B', moduleTitle: 'Campaign Management', tableName: 'campaigns', primaryKey: 'id (TEXT)', rlsPolicySummary: 'Read: active admins | Write: super_admin, admin, operations', description: 'Master campaign contracts standardized in INR NUMERIC(18,2)' },
  { moduleCode: 'B', moduleTitle: 'Campaign Management', tableName: 'campaign_logos', primaryKey: 'id (UUID)', rlsPolicySummary: 'Read: active admins | Write: super_admin, admin, operations', description: 'Supabase Storage asset references for campaign logos' },
  { moduleCode: 'B', moduleTitle: 'Campaign Management', tableName: 'campaign_tracking_configs', primaryKey: 'id (UUID)', rlsPolicySummary: 'Read: active admins | Write: super_admin, admin, operations', description: 'S2S, Pixel, Redirect, and attribution window settings' },
  { moduleCode: 'B', moduleTitle: 'Campaign Management', tableName: 'campaign_events', primaryKey: 'id (UUID)', rlsPolicySummary: 'Read: active admins | Write: super_admin, admin, operations', description: 'Multi-step conversion milestones and INR payout tiers' },
  { moduleCode: 'B', moduleTitle: 'Campaign Management', tableName: 'campaign_caps', primaryKey: 'id (UUID)', rlsPolicySummary: 'Read: active admins | Write: super_admin, admin, operations', description: 'Daily/monthly click, conversion, and INR budget caps' },
  { moduleCode: 'B', moduleTitle: 'Campaign Management', tableName: 'campaign_payout_configs', primaryKey: 'id (UUID)', rlsPolicySummary: 'Read: active admins | Write: super_admin, admin, operations', description: 'Source currency, FX rate to INR, and hold period rules' },
  { moduleCode: 'B', moduleTitle: 'Campaign Management', tableName: 'campaign_links', primaryKey: 'id (UUID)', rlsPolicySummary: 'Read: active admins | Write: super_admin, admin, operations', description: 'Main Advertiser URL, User Submission URL, and Referral URL' },

  // Module C: Tracking & Attribution
  { moduleCode: 'C', moduleTitle: 'Tracking & Attribution', tableName: 'trackers', primaryKey: 'id (TEXT)', rlsPolicySummary: 'Read: active admins | Write: super_admin, admin, operations', description: 'Attribution tracker endpoints and latency telemetry' },
  { moduleCode: 'C', moduleTitle: 'Tracking & Attribution', tableName: 'tracker_events', primaryKey: 'id (TEXT)', rlsPolicySummary: 'Read: active admins | Write: service_role & ops', description: 'Universal Campaign & Referral Tracker open events with 30m dedup' },
  { moduleCode: 'C', moduleTitle: 'Tracking & Attribution', tableName: 'clicks', primaryKey: 'id (TEXT)', rlsPolicySummary: 'Read: active admins | Write: service_role & ops', description: 'Inbound click attribution records and device fingerprints' },
  { moduleCode: 'C', moduleTitle: 'Tracking & Attribution', tableName: 'submissions', primaryKey: 'id (TEXT)', rlsPolicySummary: 'Read: active admins | Write: super_admin, admin, operations', description: 'User lead submissions, UPI identifiers, and verification states' },
  { moduleCode: 'C', moduleTitle: 'Tracking & Attribution', tableName: 'submission_user_data', primaryKey: 'id (UUID)', rlsPolicySummary: 'Read: active admins | Write: super_admin, admin, operations', description: 'Normalized key-value submission form payload fields' },
  { moduleCode: 'C', moduleTitle: 'Tracking & Attribution', tableName: 'referral_attributions', primaryKey: 'id (UUID)', rlsPolicySummary: 'Read: active admins | Write: super_admin, admin, operations', description: 'Referrer-to-referee attribution bindings and Same-UPI checks' },
  { moduleCode: 'C', moduleTitle: 'Tracking & Attribution', tableName: 'conversion_events', primaryKey: 'id (TEXT)', rlsPolicySummary: 'Read: active admins | Write: super_admin, admin, operations', description: 'Confirmed conversion ledger with idempotency key protection' },
  { moduleCode: 'C', moduleTitle: 'Tracking & Attribution', tableName: 'conversion_tracking_logs', primaryKey: 'id (UUID)', rlsPolicySummary: 'Read: active admins | Write: service_role & ops', description: 'Raw S2S callback evaluation and deduplication logs' },

  // Module D: Templates
  { moduleCode: 'D', moduleTitle: 'Templates', tableName: 'templates', primaryKey: 'id (TEXT)', rlsPolicySummary: 'Read: active admins | Write: super_admin, admin, operations', description: 'Reusable Universal Tracker UI and form templates' },
  { moduleCode: 'D', moduleTitle: 'Templates', tableName: 'template_fields', primaryKey: 'id (UUID)', rlsPolicySummary: 'Read: active admins | Write: super_admin, admin, operations', description: 'Dynamic input fields and regex validation rules per template' },
  { moduleCode: 'D', moduleTitle: 'Templates', tableName: 'template_versions', primaryKey: 'id (UUID)', rlsPolicySummary: 'Read: active admins | Write: super_admin, admin, operations', description: 'Immutable version history for published templates' },

  // Module E: Referral Management
  { moduleCode: 'E', moduleTitle: 'Referral Management', tableName: 'referrals', primaryKey: 'id (TEXT)', rlsPolicySummary: 'Read: active admins | Write: super_admin, admin, operations', description: 'Referral links, referrer/referee UPI pairs, and Same-UPI fraud flags' },
  { moduleCode: 'E', moduleTitle: 'Referral Management', tableName: 'referral_payout_configs', primaryKey: 'id (UUID)', rlsPolicySummary: 'Read: active admins | Write: super_admin, admin, operations', description: 'Per-campaign referral reward amounts and qualification rules' },
  { moduleCode: 'E', moduleTitle: 'Referral Management', tableName: 'referral_transactions', primaryKey: 'id (UUID)', rlsPolicySummary: 'Read: active admins | Write: super_admin, admin, finance', description: 'Referral reward settlement ledger entries' },

  // Module F: Earnings & Payments
  { moduleCode: 'F', moduleTitle: 'Earnings & Payments', tableName: 'advertiser_billing', primaryKey: 'id (TEXT)', rlsPolicySummary: 'Read: super_admin, admin, finance, read_only | Write: finance+', description: 'Inbound advertiser invoices and settled INR receivables' },
  { moduleCode: 'F', moduleTitle: 'Earnings & Payments', tableName: 'user_earnings', primaryKey: 'id (UUID)', rlsPolicySummary: 'Read: super_admin, admin, finance, read_only | Write: finance+', description: 'Verified user conversion payout entitlements in INR' },
  { moduleCode: 'F', moduleTitle: 'Earnings & Payments', tableName: 'referral_earnings', primaryKey: 'id (UUID)', rlsPolicySummary: 'Read: super_admin, admin, finance, read_only | Write: finance+', description: 'Verified referrer reward entitlements in INR' },
  { moduleCode: 'F', moduleTitle: 'Earnings & Payments', tableName: 'payments', primaryKey: 'id (TEXT)', rlsPolicySummary: 'Read: super_admin, admin, finance, read_only | Write: finance+', description: 'Outbound User & Referral INR payout orders with idempotency keys' },
  { moduleCode: 'F', moduleTitle: 'Earnings & Payments', tableName: 'payment_transactions', primaryKey: 'id (TEXT)', rlsPolicySummary: 'Read: super_admin, admin, finance, read_only | Write: finance+', description: 'Step-by-step payment execution & bank/UPI UTR audit trail' },
  { moduleCode: 'F', moduleTitle: 'Earnings & Payments', tableName: 'payment_gateway_configs', primaryKey: 'id (UUID)', rlsPolicySummary: 'Read: super_admin, admin, finance | Write: super_admin, admin', description: 'Server-side payout gateway configuration metadata' },
  { moduleCode: 'F', moduleTitle: 'Earnings & Payments', tableName: 'revenue_ledger', primaryKey: 'id (UUID)', rlsPolicySummary: 'Read: super_admin, admin, finance, read_only | Write: finance+', description: 'Double-entry gross revenue, payout liability, and net INR margin' },

  // Module G: Postback & API
  { moduleCode: 'G', moduleTitle: 'Postback & API', tableName: 'postback_configs', primaryKey: 'id (UUID)', rlsPolicySummary: 'Read: active admins | Write: super_admin, admin', description: 'Global S2S callback URL, HMAC signing, and retry policy' },
  { moduleCode: 'G', moduleTitle: 'Postback & API', tableName: 'postback_logs', primaryKey: 'id (UUID)', rlsPolicySummary: 'Read: active admins | Write: super_admin, admin', description: 'Inbound/outbound S2S callback HTTP response telemetry' },
  { moduleCode: 'G', moduleTitle: 'Postback & API', tableName: 'api_keys', primaryKey: 'id (TEXT)', rlsPolicySummary: 'Read: active admins | Write: super_admin, admin', description: 'Hashed server-side operational API keys and scopes' },
  { moduleCode: 'G', moduleTitle: 'Postback & API', tableName: 'webhook_configs', primaryKey: 'id (UUID)', rlsPolicySummary: 'Read: active admins | Write: super_admin, admin', description: 'Outbound event webhook subscriptions and signing secrets' },
  { moduleCode: 'G', moduleTitle: 'Postback & API', tableName: 'webhook_delivery_logs', primaryKey: 'id (UUID)', rlsPolicySummary: 'Read: active admins | Write: super_admin, admin', description: 'Webhook delivery status codes and retry telemetry' },
  { moduleCode: 'G', moduleTitle: 'Postback & API', tableName: 'ip_whitelist', primaryKey: 'id (TEXT)', rlsPolicySummary: 'Read: active admins | Write: super_admin, admin', description: 'Authorized CIDR blocks for S2S postbacks and admin access' },

  // Module H: System & Operations
  { moduleCode: 'H', moduleTitle: 'System & Operations', tableName: 'system_settings', primaryKey: 'id (UUID)', rlsPolicySummary: 'Read: active admins | Write: super_admin, admin', description: 'Workspace settings, INR FX conversion table, and fraud switches' },
  { moduleCode: 'H', moduleTitle: 'System & Operations', tableName: 'system_notifications', primaryKey: 'id (UUID)', rlsPolicySummary: 'Read: active admins | Write: super_admin, admin', description: 'Operational cap alerts and security notifications' },
  { moduleCode: 'H', moduleTitle: 'System & Operations', tableName: 'system_audit_logs', primaryKey: 'id (UUID)', rlsPolicySummary: 'Read: super_admin, admin | Trigger-populated', description: 'PostgreSQL trigger-generated row-level mutation logs' },
];

export const CROSX_CLIENT_TOKEN_STORAGE_KEY = 'crosx_signed_session_token';
export const AUTH_ACTIVITY_LOGS_STORAGE_KEY = 'crosx-auth-activity-logs-prod-v1';

export interface AuthLoginAttemptRecord {
  id: string;
  email: string;
  actorName: string;
  status: 'success' | 'failed';
  authMethod: 'password_vault' | 'fido2_passkey' | 'totp_mfa';
  deviceIdentifier: string;
  deviceType: 'Desktop' | 'Mobile' | 'Hardware Key';
  ipAddress: string;
  location: string;
  failureReason?: string | null;
  timestamp: string;
}

/**
 * Pure function: Derive a structured enterprise device identifier from a User-Agent string and auth method.
 */
export function deriveDeviceIdentifier(
  userAgent: string = '',
  authMethod: AuthLoginAttemptRecord['authMethod'] = 'password_vault'
): {
  deviceIdentifier: string;
  deviceType: AuthLoginAttemptRecord['deviceType'];
} {
  const ua = userAgent.toLowerCase();

  let osLabel = 'macOS 15.2';
  let deviceType: AuthLoginAttemptRecord['deviceType'] = 'Desktop';

  if (ua.includes('iphone') || ua.includes('ipad') || ua.includes('ios')) {
    osLabel = 'iOS 18.1';
    deviceType = 'Mobile';
  } else if (ua.includes('android')) {
    osLabel = 'Android 15';
    deviceType = 'Mobile';
  } else if (ua.includes('windows')) {
    osLabel = 'Windows 11 Pro';
    deviceType = 'Desktop';
  } else if (ua.includes('linux')) {
    osLabel = 'Linux x86_64';
    deviceType = 'Desktop';
  }

  let browserLabel = 'Chrome 131';
  if (ua.includes('edg/')) {
    browserLabel = 'Edge 131';
  } else if (ua.includes('firefox/')) {
    browserLabel = 'Firefox 132';
  } else if (ua.includes('safari/') && !ua.includes('chrome/')) {
    browserLabel = 'Safari 18';
  }

  if (authMethod === 'fido2_passkey') {
    return {
      deviceIdentifier: `${osLabel} · ${browserLabel} · FIDO2-KEY-9286`,
      deviceType: 'Hardware Key',
    };
  }

  const hashSeed = (osLabel.length * 137 + browserLabel.length * 293 + 8100) % 9000 + 1000;
  return {
    deviceIdentifier: `${osLabel} · ${browserLabel} · DEV-CX-${hashSeed}`,
    deviceType,
  };
}

/**
 * Pure function: Return the most recent authentication login attempts (defaults to last 5),
 * sorted chronologically descending and optionally filtered by status.
 */
export function getRecentAuthActivityLogs(
  attempts: AuthLoginAttemptRecord[],
  filterStatus: 'all' | 'success' | 'failed' = 'all',
  limit: number = 5
): AuthLoginAttemptRecord[] {
  const filtered =
    filterStatus === 'all'
      ? attempts
      : attempts.filter((item) => item.status === filterStatus);

  return [...filtered]
    .sort((a, b) => {
      const tA = Date.parse(a.timestamp);
      const tB = Date.parse(b.timestamp);
      if (Number.isFinite(tA) && Number.isFinite(tB) && tA !== tB) {
        return tB - tA;
      }
      return 0;
    })
    .slice(0, Math.max(1, limit));
}

export const INITIAL_AUTH_LOGIN_ATTEMPTS: AuthLoginAttemptRecord[] = [];

/**
 * Pure function: Merges and deduplicates authentication login attempt records
 * from multiple sources (Supabase, Upstash Redis, local cache), collapsing
 * duplicate client/server records for the same email + status within 15s and
 * preferring the primary (server-authoritative) record with real IP/location.
 */
export function mergeAuthActivityLogs(
  primary: AuthLoginAttemptRecord[],
  secondary: AuthLoginAttemptRecord[] = [],
  limit: number = 50
): AuthLoginAttemptRecord[] {
  const byId = new Map<string, AuthLoginAttemptRecord>();
  const addValid = (list: AuthLoginAttemptRecord[]) => {
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      if (
        item &&
        typeof item.id === 'string' &&
        item.id.trim() &&
        typeof item.email === 'string' &&
        item.email.trim() &&
        (item.status === 'success' || item.status === 'failed') &&
        typeof item.timestamp === 'string' &&
        !byId.has(item.id)
      ) {
        byId.set(item.id, item);
      }
    }
  };
  addValid(primary);
  addValid(secondary);

  // O(N) bucket index keyed by `${email}::${status}` to collapse duplicate client/server events within 15s
  const deduped: { record: AuthLoginAttemptRecord; ms: number }[] = [];
  const bucketIndices = new Map<string, number[]>();
  const isPlaceholderIp = (ip: string | undefined) =>
    !ip || ip === 'CrosX Edge' || ip === '0.0.0.0';

  for (const candidate of byId.values()) {
    const candidateMs = Date.parse(candidate.timestamp);
    const bucketKey = `${candidate.email.trim().toLowerCase()}::${candidate.status}`;
    const indices = bucketIndices.get(bucketKey);

    let matchedIdx = -1;
    if (indices && Number.isFinite(candidateMs)) {
      for (let i = 0; i < indices.length; i++) {
        const idx = indices[i];
        const existingMs = deduped[idx].ms;
        if (Number.isFinite(existingMs) && Math.abs(existingMs - candidateMs) <= 15_000) {
          matchedIdx = idx;
          break;
        }
      }
    }

    if (matchedIdx === -1) {
      const newIdx = deduped.length;
      deduped.push({ record: candidate, ms: candidateMs });
      if (indices) indices.push(newIdx);
      else bucketIndices.set(bucketKey, [newIdx]);
    } else if (
      isPlaceholderIp(deduped[matchedIdx].record.ipAddress) &&
      !isPlaceholderIp(candidate.ipAddress)
    ) {
      deduped[matchedIdx] = { record: candidate, ms: candidateMs };
    }
  }

  deduped.sort((a, b) => {
    if (Number.isFinite(a.ms) && Number.isFinite(b.ms) && a.ms !== b.ms) {
      return b.ms - a.ms;
    }
    return 0;
  });

  const cap = Math.max(1, limit);
  const out: AuthLoginAttemptRecord[] = [];
  for (let i = 0; i < deduped.length && i < cap; i++) {
    out.push(deduped[i].record);
  }
  return out;
}

export function readStoredAuthLoginAttempts(): AuthLoginAttemptRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(AUTH_ACTIVITY_LOGS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return mergeAuthActivityLogs(parsed as AuthLoginAttemptRecord[], [], 50);
  } catch {
    return [];
  }
}

function getSecureRandomHexBytes(byteLen: number): string {
  const bytes = new Uint8Array(byteLen);
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.getRandomValues === 'function'
  ) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    const seed = Date.now() ^ Math.floor(performance.now() * 1000);
    for (let i = 0; i < byteLen; i++) {
      bytes[i] = ((seed >> ((i % 4) * 8)) + i * 73) & 0xff;
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

export function appendStoredAuthLoginAttempt(
  input: Omit<AuthLoginAttemptRecord, 'id' | 'timestamp'> & {
    id?: string;
    timestamp?: string;
  }
): AuthLoginAttemptRecord {
  const newRecord: AuthLoginAttemptRecord = {
    ...input,
    id: input.id || `AUTH-${getSecureRandomHexBytes(3)}`,
    timestamp: input.timestamp || new Date().toISOString(),
  };

  if (typeof window !== 'undefined') {
    try {
      const existing = readStoredAuthLoginAttempts();
      const updated = mergeAuthActivityLogs([newRecord], existing, 50);
      window.localStorage.setItem(
        AUTH_ACTIVITY_LOGS_STORAGE_KEY,
        JSON.stringify(updated)
      );
      window.dispatchEvent(
        new CustomEvent('crosx-auth-activity-updated', { detail: updated })
      );
    } catch {
      // Ignore storage access errors
    }
  }

  return newRecord;
}

let inMemoryClientSessionToken: string | null = null;

export function saveClientSessionToken(token: string | null): void {
  inMemoryClientSessionToken = token && token.trim() ? token.trim() : null;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(CROSX_CLIENT_TOKEN_STORAGE_KEY);
    if (inMemoryClientSessionToken) {
      window.sessionStorage.setItem(
        CROSX_CLIENT_TOKEN_STORAGE_KEY,
        inMemoryClientSessionToken
      );
    } else {
      window.sessionStorage.removeItem(CROSX_CLIENT_TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage restriction errors
  }
}

export function getClientSessionHeaders(
  extraHeaders?: Record<string, string>
): Record<string, string> {
  let token = inMemoryClientSessionToken;
  if (!token && typeof window !== 'undefined') {
    try {
      token = window.sessionStorage.getItem(CROSX_CLIENT_TOKEN_STORAGE_KEY);
      if (token) {
        inMemoryClientSessionToken = token;
      }
    } catch {
      // Ignore storage access errors
    }
  }
  return {
    ...(token ? { 'x-crosx-session-token': token } : {}),
    ...(extraHeaders || {}),
  };
}

export type BiometricCredentialType =
  | 'Touch ID Secure Enclave'
  | 'YubiKey 5C NFC'
  | 'FIDO2 Passkey'
  | 'Windows Hello TPM 2.0'
  | 'Titan Security Key';

export type BiometricAuthenticatorAttachment = 'platform' | 'cross-platform';

export interface BiometricAuditEventRecord {
  id: string;
  email: string;
  actorName: string;
  credentialType: BiometricCredentialType;
  authenticatorAttachment: BiometricAuthenticatorAttachment;
  credentialId: string;
  aaguid: string;
  status: 'verified' | 'failed';
  userVerification:
    | 'uv_required (Biometric Match)'
    | 'pin_verified (Hardware FIDO2 PIN)'
    | 'uv_failed (Assertion Rejected)';
  signCount: number;
  deviceIdentifier: string;
  ipAddress: string;
  location: string;
  rpId: string;
  failureReason?: string | null;
  timestamp: string;
}

export const INITIAL_BIOMETRIC_AUDIT_LOGS: BiometricAuditEventRecord[] = [];

function isMatchingAdminPrincipal(recordEmail: string, targetAdminEmail: string): boolean {
  const normRecord = (recordEmail || '').trim().toLowerCase();
  const normTarget = (targetAdminEmail || '').trim().toLowerCase();
  if (!normTarget) return true;
  if (normRecord === normTarget) return true;
  const primaryAdminGroup = new Set([
    'admin@as.crosx.in',
    'admin@crosx.in',
    'admin@crosx.io',
  ]);
  if (primaryAdminGroup.has(normTarget) && primaryAdminGroup.has(normRecord)) {
    return true;
  }
  return false;
}

/**
 * Pure function: Merge server/seed BiometricAuditEventRecord history with live passkey/hardware-key
 * AuthLoginAttemptRecord entries for the current admin user, filtered by attachment/status and sorted newest-first.
 */
export function getBiometricAuditLogsForAdmin(
  biometricRecords: BiometricAuditEventRecord[],
  authAttempts: AuthLoginAttemptRecord[],
  adminEmail: string,
  filterMode: 'all' | 'platform' | 'cross-platform' | 'failed' = 'all'
): BiometricAuditEventRecord[] {
  const matchingBase = biometricRecords.filter((item) =>
    isMatchingAdminPrincipal(item.email, adminEmail)
  );

  const seenTimestamps = new Set(matchingBase.map((r) => r.timestamp));
  const seenIds = new Set(matchingBase.map((r) => r.id));

  const convertedFromAttempts: BiometricAuditEventRecord[] = authAttempts
    .filter(
      (att) =>
        (att.authMethod === 'fido2_passkey' || att.deviceType === 'Hardware Key') &&
        isMatchingAdminPrincipal(att.email, adminEmail) &&
        !seenTimestamps.has(att.timestamp) &&
        !seenIds.has(att.id)
    )
    .map((att, idx) => {
      const isCrossPlatform =
        att.deviceIdentifier.toLowerCase().includes('yubikey') ||
        att.deviceIdentifier.toLowerCase().includes('titan') ||
        att.deviceIdentifier.toLowerCase().includes('usb');
      return {
        id: att.id.startsWith('BIO-') ? att.id : `BIO-${att.id.replace('AUTH-', '')}`,
        email: att.email,
        actorName: att.actorName,
        credentialType: isCrossPlatform ? 'YubiKey 5C NFC' : 'FIDO2 Passkey',
        authenticatorAttachment: isCrossPlatform ? 'cross-platform' : 'platform',
        credentialId: isCrossPlatform ? 'cred_yk5c_7712_b81e' : 'cred_fido2_9286_a4f9',
        aaguid: isCrossPlatform
          ? '2fc0579f-8113-47ea-b116-bb5a8db9202a'
          : 'fbfc3007-154e-4ecc-8c0b-6e020557d7bd',
        status: att.status === 'success' ? 'verified' : 'failed',
        userVerification:
          att.status === 'success'
            ? isCrossPlatform
              ? 'pin_verified (Hardware FIDO2 PIN)'
              : 'uv_required (Biometric Match)'
            : 'uv_failed (Assertion Rejected)',
        signCount: 43 + idx,
        deviceIdentifier: att.deviceIdentifier,
        ipAddress: att.ipAddress,
        location: att.location,
        rpId: 'crosmo.crosx.in',
        failureReason: att.failureReason || null,
        timestamp: att.timestamp,
      };
    });

  const combined = [...convertedFromAttempts, ...matchingBase].sort((a, b) => {
    const tA = Date.parse(a.timestamp);
    const tB = Date.parse(b.timestamp);
    if (Number.isFinite(tA) && Number.isFinite(tB) && tA !== tB) {
      return tB - tA;
    }
    return 0;
  });

  if (filterMode === 'platform') {
    return combined.filter((item) => item.authenticatorAttachment === 'platform');
  }
  if (filterMode === 'cross-platform') {
    return combined.filter((item) => item.authenticatorAttachment === 'cross-platform');
  }
  if (filterMode === 'failed') {
    return combined.filter((item) => item.status === 'failed');
  }
  return combined;
}

/**
 * Pure function: Summarize passkey and hardware security key audit metrics for the current admin user.
 */
export function summarizeBiometricAuditLogs(records: BiometricAuditEventRecord[]): {
  totalEvents: number;
  verifiedCount: number;
  failedCount: number;
  platformPasskeyCount: number;
  hardwareKeyCount: number;
  latestVerifiedAt: string | null;
  cloneAnomalyDetected: boolean;
} {
  let verifiedCount = 0;
  let failedCount = 0;
  let platformPasskeyCount = 0;
  let hardwareKeyCount = 0;
  let latestVerifiedAt: string | null = null;

  for (const r of records) {
    if (r.status === 'verified') {
      verifiedCount += 1;
      if (
        !latestVerifiedAt ||
        Date.parse(r.timestamp) > Date.parse(latestVerifiedAt)
      ) {
        latestVerifiedAt = r.timestamp;
      }
    } else {
      failedCount += 1;
    }

    if (r.authenticatorAttachment === 'platform') {
      platformPasskeyCount += 1;
    } else {
      hardwareKeyCount += 1;
    }
  }

  // Check signCount monotonicity per credentialId (chronological ascending)
  const chronological = [...records]
    .filter((r) => r.status === 'verified')
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));

  const lastSignCountByCred = new Map<string, number>();
  let cloneAnomalyDetected = false;

  for (const r of chronological) {
    const prev = lastSignCountByCred.get(r.credentialId);
    if (prev !== undefined && r.signCount < prev) {
      cloneAnomalyDetected = true;
    }
    lastSignCountByCred.set(r.credentialId, r.signCount);
  }

  return {
    totalEvents: records.length,
    verifiedCount,
    failedCount,
    platformPasskeyCount,
    hardwareKeyCount,
    latestVerifiedAt,
    cloneAnomalyDetected,
  };
}

export type SecurityKeyTransport = 'usb' | 'nfc' | 'ble' | 'internal';

export interface RegisteredHardwareSecurityKey {
  id: string;
  email: string;
  keyNickname: string;
  credentialType: BiometricCredentialType;
  authenticatorAttachment: BiometricAuthenticatorAttachment;
  credentialId: string;
  aaguid: string;
  transports: SecurityKeyTransport[];
  attestationFormat: 'fido-u2f' | 'packed' | 'apple' | 'tpm';
  publicKeyFingerprint: string;
  signCount: number;
  status: 'active' | 'revoked';
  registeredAt: string;
  lastUsedAt: string | null;
}

export const INITIAL_REGISTERED_SECURITY_KEYS: RegisteredHardwareSecurityKey[] = [];

export interface WebAuthnRegistrationSpecResult {
  valid: boolean;
  error?: string;
  challengeHex: string;
  rpId: string;
  rpName: string;
  credentialId: string;
  aaguid: string;
  transports: SecurityKeyTransport[];
  attestationFormat: RegisteredHardwareSecurityKey['attestationFormat'];
  publicKeyFingerprint: string;
  coseAlgorithms: { name: string; alg: number }[];
}

/**
 * Pure function: Validate and construct a WebAuthn FIDO2 PublicKeyCredentialCreationOptions specification
 * for registering a new hardware security key or passkey.
 */
export function buildWebAuthnCreationChallenge(input: {
  email: string;
  fullName: string;
  keyNickname: string;
  credentialType: BiometricCredentialType;
  authenticatorAttachment: BiometricAuthenticatorAttachment;
  rpId?: string;
  seedSuffix?: string;
}): WebAuthnRegistrationSpecResult {
  const cleanName = (input.keyNickname || '').trim();
  const cleanEmail = (input.email || '').trim().toLowerCase();

  if (cleanName.length < 3) {
    return {
      valid: false,
      error: 'Security key nickname must be at least 3 characters.',
      challengeHex: '',
      rpId: input.rpId || 'crosmo.crosx.in',
      rpName: 'CrosX Campaign Platform',
      credentialId: '',
      aaguid: '',
      transports: [],
      attestationFormat: 'packed',
      publicKeyFingerprint: '',
      coseAlgorithms: [],
    };
  }

  if (!cleanEmail || !cleanEmail.includes('@')) {
    return {
      valid: false,
      error: 'A valid administrator email is required for WebAuthn user handle binding.',
      challengeHex: '',
      rpId: input.rpId || 'crosmo.crosx.in',
      rpName: 'CrosX Campaign Platform',
      credentialId: '',
      aaguid: '',
      transports: [],
      attestationFormat: 'packed',
      publicKeyFingerprint: '',
      coseAlgorithms: [],
    };
  }

  const suffix = input.seedSuffix || getSecureRandomHexBytes(3).toLowerCase();

  let aaguid = '2fc0579f-8113-47ea-b116-bb5a8db9202a';
  let transports: SecurityKeyTransport[] = ['usb', 'nfc'];
  let attestationFormat: RegisteredHardwareSecurityKey['attestationFormat'] = 'packed';
  let credPrefix = 'cred_yk5c';

  if (input.credentialType === 'Titan Security Key') {
    aaguid = '42b4fb4a-2866-43b2-9bf7-6c6669c2e5d3';
    transports = ['usb', 'nfc', 'ble'];
    attestationFormat = 'fido-u2f';
    credPrefix = 'cred_titan';
  } else if (input.credentialType === 'Touch ID Secure Enclave') {
    aaguid = 'fbfc3007-154e-4ecc-8c0b-6e020557d7bd';
    transports = ['internal'];
    attestationFormat = 'apple';
    credPrefix = 'cred_enclave';
  } else if (input.credentialType === 'Windows Hello TPM 2.0') {
    aaguid = '08987058-cadc-4b81-b6e1-30de50dcbe96';
    transports = ['internal'];
    attestationFormat = 'tpm';
    credPrefix = 'cred_tpm20';
  } else if (
    input.credentialType === 'FIDO2 Passkey' &&
    input.authenticatorAttachment === 'platform'
  ) {
    aaguid = 'fbfc3007-154e-4ecc-8c0b-6e020557d7bd';
    transports = ['internal'];
    attestationFormat = 'packed';
    credPrefix = 'cred_fido2';
  }

  const hashNum = Array.from(cleanName + cleanEmail).reduce(
    (acc, ch, i) => (acc + ch.charCodeAt(0) * (i + 17)) % 65535,
    1024
  );
  const hexPair = (n: number) => (n % 256).toString(16).padStart(2, '0');
  const publicKeyFingerprint = `SHA256:${hexPair(hashNum)}:${hexPair(
    hashNum >> 2
  )}:8c:4f:${hexPair(hashNum * 3)}:d2:19:7a:e4:11:b8:${hexPair(hashNum * 7)}`;

  return {
    valid: true,
    challengeHex: `cx_webauthn_chal_${hashNum.toString(16)}_${suffix}`,
    rpId: input.rpId || 'crosmo.crosx.in',
    rpName: 'CrosX Campaign Platform',
    credentialId: `${credPrefix}_${hashNum}_${suffix}`,
    aaguid,
    transports,
    attestationFormat,
    publicKeyFingerprint,
    coseAlgorithms: [
      { name: 'ES256 (ECDSA P-256 / SHA-256)', alg: -7 },
      { name: 'RS256 (RSASSA-PKCS1-v1_5 / SHA-256)', alg: -257 },
    ],
  };
}

/**
 * Pure function: Filter registered hardware security keys for the current admin user.
 */
export function getRegisteredSecurityKeysForAdmin(
  keys: RegisteredHardwareSecurityKey[],
  adminEmail: string
): RegisteredHardwareSecurityKey[] {
  return keys
    .filter((k) => isMatchingAdminPrincipal(k.email, adminEmail))
    .sort((a, b) => Date.parse(b.registeredAt) - Date.parse(a.registeredAt));
}

// ============================================================================
// 8. Profile DP Upload Validation & Voice Audio Clip Messaging Engine
// ============================================================================

export const ALLOWED_AVATAR_MIME_TYPES = [
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/svg+xml',
] as const;

export const MAX_AVATAR_UPLOAD_BYTES = 5 * 1024 * 1024; // 5 MB

export interface ProfileAvatarValidationResult {
  valid: boolean;
  error?: string;
  normalizedDataUrl: string;
  mimeType: string;
}

/**
 * Pure function: Validate a Profile DP image data URL or preset avatar URI.
 */
export function validateProfileAvatarUpload(input: {
  dataUrl: string;
  mimeType?: string;
  byteSize?: number;
}): ProfileAvatarValidationResult {
  const raw = (input.dataUrl || '').trim();
  if (!raw.startsWith('data:image/')) {
    return {
      valid: false,
      error: 'Profile DP must be a valid image file (PNG, JPEG, WebP, GIF, or SVG).',
      normalizedDataUrl: '',
      mimeType: '',
    };
  }

  const headerEnd = raw.indexOf(',');
  if (headerEnd === -1) {
    return {
      valid: false,
      error: 'Malformed image Data URL payload.',
      normalizedDataUrl: '',
      mimeType: '',
    };
  }

  const header = raw.slice(5, headerEnd); // e.g. "image/png;base64"
  const headerParts = header.split(';').map((p) => p.trim().toLowerCase());
  const detectedMime = (input.mimeType || headerParts[0] || '').trim().toLowerCase();

  if (!headerParts.includes('base64')) {
    return {
      valid: false,
      error: 'Profile DP Data URL must be Base64-encoded.',
      normalizedDataUrl: '',
      mimeType: detectedMime,
    };
  }

  const isAllowed = (ALLOWED_AVATAR_MIME_TYPES as readonly string[]).includes(
    detectedMime
  );
  if (!isAllowed) {
    return {
      valid: false,
      error: `Unsupported image format "${detectedMime}". Please upload PNG, JPG, WebP, GIF, or SVG.`,
      normalizedDataUrl: '',
      mimeType: detectedMime,
    };
  }

  const payloadBase64 = raw.slice(headerEnd + 1).replace(/\s+/g, '');
  if (!payloadBase64 || !/^[A-Za-z0-9+/=]+$/.test(payloadBase64)) {
    return {
      valid: false,
      error: 'Corrupted or invalid Base64 image payload.',
      normalizedDataUrl: '',
      mimeType: detectedMime,
    };
  }

  if (detectedMime === 'image/svg+xml') {
    let decodedSvg = '';
    try {
      decodedSvg =
        typeof Buffer !== 'undefined'
          ? Buffer.from(payloadBase64, 'base64').toString('utf8')
          : atob(payloadBase64);
    } catch {
      return {
        valid: false,
        error: 'Unable to decode SVG image payload.',
        normalizedDataUrl: '',
        mimeType: detectedMime,
      };
    }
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
        valid: false,
        error: 'SVG upload blocked: embedded scripts, event handlers, and external references are prohibited.',
        normalizedDataUrl: '',
        mimeType: detectedMime,
      };
    }
  }

  const estimatedBytes =
    typeof input.byteSize === 'number' && input.byteSize > 0
      ? input.byteSize
      : Math.floor((payloadBase64.length * 3) / 4);

  if (estimatedBytes > MAX_AVATAR_UPLOAD_BYTES) {
    return {
      valid: false,
      error: 'Profile DP image exceeds the 5 MB maximum size limit.',
      normalizedDataUrl: '',
      mimeType: detectedMime,
    };
  }

  return {
    valid: true,
    normalizedDataUrl: raw,
    mimeType: detectedMime,
  };
}

/**
 * Pure function: Build a crisp SVG Data URL avatar for 1-click preset Profile DP selection.
 */
export function buildPresetAvatarSvgDataUrl(
  initials: string,
  palette: 'crimson' | 'obsidian' | 'emerald' | 'amber' = 'crimson'
): string {
  const cleanInitials =
    (initials || 'CX')
      .replace(/[^a-zA-Z0-9]/g, '')
      .slice(0, 2)
      .toUpperCase() || 'CX';

  const stops: Record<typeof palette, [string, string, string]> = {
    crimson: ['#7E0908', '#E03609', '#FB923C'],
    obsidian: ['#09090B', '#18181B', '#E03609'],
    emerald: ['#064E3B', '#059669', '#34D399'],
    amber: ['#78350F', '#D97706', '#FBBF24'],
  };
  const [c1, c2, accent] = stops[palette] || stops.crimson;

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160" width="160" height="160"><defs><linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%"><stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/></linearGradient></defs><rect width="160" height="160" rx="80" fill="url(#g)"/><circle cx="128" cy="34" r="18" fill="${accent}" fill-opacity="0.28"/><circle cx="32" cy="130" r="24" fill="#ffffff" fill-opacity="0.08"/><text x="50%" y="53%" dominant-baseline="middle" text-anchor="middle" fill="#ffffff" font-family="system-ui,-apple-system,sans-serif" font-size="56" font-weight="800" letter-spacing="1">${cleanInitials}</text></svg>`;

  const encoded =
    typeof Buffer !== 'undefined'
      ? Buffer.from(svg, 'utf8').toString('base64')
      : typeof btoa !== 'undefined'
        ? btoa(svg)
        : '';

  return `data:image/svg+xml;base64,${encoded}`;
}

export interface ParsedPasswordRecoveryParams {
  hasRecoveryCredentials: boolean;
  mode: 'none' | 'implicit_token' | 'token_hash' | 'pkce_code' | 'error';
  accessToken: string;
  refreshToken: string;
  tokenHash: string;
  pkceCode: string;
  type: string;
  errorCode: string | null;
  errorDescription: string | null;
}

/**
 * Pure function: Parse Supabase Auth password recovery callback parameters from
 * URL query string (?code=..., ?token_hash=...&type=recovery) and hash fragment
 * (#access_token=...&refresh_token=...&type=recovery or #error=...).
 */
export function parsePasswordRecoveryUrlParams(
  search: string,
  hash: string
): ParsedPasswordRecoveryParams {
  const cleanSearch = (search || '').replace(/^\?/, '');
  const cleanHash = (hash || '').replace(/^#/, '');
  const queryParams = new URLSearchParams(cleanSearch);
  const hashParams = new URLSearchParams(cleanHash);

  const pick = (key: string): string =>
    (hashParams.get(key) || queryParams.get(key) || '').trim();

  const errorCode = pick('error_code') || pick('error') || null;
  const rawErrorDesc = pick('error_description');
  const errorDescription = rawErrorDesc
    ? rawErrorDesc.replace(/\+/g, ' ')
    : errorCode
      ? 'This password reset link is invalid or has expired. Please request a fresh recovery link.'
      : null;

  if (errorCode || rawErrorDesc) {
    return {
      hasRecoveryCredentials: false,
      mode: 'error',
      accessToken: '',
      refreshToken: '',
      tokenHash: '',
      pkceCode: '',
      type: pick('type') || 'recovery',
      errorCode,
      errorDescription,
    };
  }

  const accessToken = pick('access_token');
  const refreshToken = pick('refresh_token');
  const tokenHash = pick('token_hash') || pick('token');
  const pkceCode = pick('code');
  const type = (pick('type') || '').toLowerCase();

  if (accessToken && (!type || type === 'recovery')) {
    return {
      hasRecoveryCredentials: true,
      mode: 'implicit_token',
      accessToken,
      refreshToken,
      tokenHash: '',
      pkceCode: '',
      type: type || 'recovery',
      errorCode: null,
      errorDescription: null,
    };
  }

  if (tokenHash && (!type || type === 'recovery')) {
    return {
      hasRecoveryCredentials: true,
      mode: 'token_hash',
      accessToken: '',
      refreshToken: '',
      tokenHash,
      pkceCode: '',
      type: type || 'recovery',
      errorCode: null,
      errorDescription: null,
    };
  }

  if (pkceCode) {
    return {
      hasRecoveryCredentials: true,
      mode: 'pkce_code',
      accessToken: '',
      refreshToken: '',
      tokenHash: '',
      pkceCode,
      type: type || 'recovery',
      errorCode: null,
      errorDescription: null,
    };
  }

  return {
    hasRecoveryCredentials: false,
    mode: 'none',
    accessToken: '',
    refreshToken: '',
    tokenHash: '',
    pkceCode: '',
    type,
    errorCode: null,
    errorDescription: null,
  };
}

export interface PasswordStrengthChecklist {
  minLength: boolean;
  hasUppercase: boolean;
  hasLowercase: boolean;
  hasDigit: boolean;
  hasSpecial: boolean;
  passedCount: number;
  valid: boolean;
  label: 'Empty' | 'Weak' | 'Fair' | 'Strong' | 'Enterprise Ready';
  passwordsMatch: boolean;
  errors: string[];
}

/**
 * Pure function: Evaluate real-time password strength checklist and confirmation match
 * aligned with validateEnterprisePasswordPolicy.
 */
export function evaluatePasswordStrengthChecklist(
  password: string,
  confirmPassword?: string
): PasswordStrengthChecklist {
  const pw = password || '';
  const policy = validateEnterprisePasswordPolicy(pw);
  const minLength = pw.length >= 10;
  const hasUppercase = /[A-Z]/.test(pw);
  const hasLowercase = /[a-z]/.test(pw);
  const hasDigit = /[0-9]/.test(pw);
  const hasSpecial = /[^A-Za-z0-9]/.test(pw);

  const passedCount = [
    minLength,
    hasUppercase,
    hasLowercase,
    hasDigit,
    hasSpecial,
  ].filter(Boolean).length;

  let label: PasswordStrengthChecklist['label'] = 'Empty';
  if (pw.length === 0) {
    label = 'Empty';
  } else if (passedCount <= 2) {
    label = 'Weak';
  } else if (passedCount === 3) {
    label = 'Fair';
  } else if (passedCount === 4) {
    label = 'Strong';
  } else {
    label = 'Enterprise Ready';
  }

  const passwordsMatch =
    typeof confirmPassword === 'string'
      ? pw.length > 0 && pw === confirmPassword
      : true;

  return {
    minLength,
    hasUppercase,
    hasLowercase,
    hasDigit,
    hasSpecial,
    passedCount,
    valid: policy.valid,
    label,
    passwordsMatch,
    errors: policy.errors,
  };
}

/**
 * Pure function: Resolve a safe, open-redirect-proof password reset redirect URL
 * pointing strictly to /reset-password on the configured production domain or validated request origin.
 */
export function resolveSafePasswordResetRedirectUrl(
  configuredDomain?: string,
  requestOrigin?: string
): string {
  const candidates = [
    (configuredDomain || '').trim(),
    (requestOrigin || '').trim(),
    'https://crosmo.crosx.in',
  ];

  for (const raw of candidates) {
    if (!raw) continue;
    try {
      const parsed = new URL(raw);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        continue;
      }
      if (!parsed.hostname) continue;
      return `${parsed.origin}/reset-password`;
    } catch {
      // Ignore malformed candidate
    }
  }

  return 'https://crosmo.crosx.in/reset-password';
}

export interface ProfileUpdateValidationResult {
  valid: boolean;
  error?: string;
  normalized: {
    fullName: string;
    roleDisplayName?: string;
    department: string;
    timezone: string;
    twoFactorEnabled?: boolean;
  };
}

/**
 * Pure function: Validate and sanitize operator profile update attributes.
 * Prevents control characters, empty full names, and ensures safe lengths without modifying RBAC roleCode.
 */
export function validateAndNormalizeProfileUpdate(
  input: {
    fullName?: string;
    roleLabel?: string;
    department?: string;
    timezone?: string;
    twoFactorEnabled?: boolean;
  },
  fallback: {
    fullName: string;
    roleDisplayName: string;
    department: string;
    timezone: string;
    twoFactorEnabled: boolean;
  }
): ProfileUpdateValidationResult {
  const cleanText = (val: string | undefined, maxLen: number) =>
    (val ?? '')
      .replace(/[\u0000-\u001F\u007F]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxLen);

  const nextFullName =
    input.fullName !== undefined
      ? cleanText(input.fullName, 120)
      : cleanText(fallback.fullName, 120);

  if (nextFullName.length < 2) {
    return {
      valid: false,
      error: 'Full Name must be at least 2 characters.',
      normalized: {
        fullName: fallback.fullName,
        roleDisplayName: fallback.roleDisplayName,
        department: fallback.department,
        timezone: fallback.timezone,
        twoFactorEnabled: fallback.twoFactorEnabled,
      },
    };
  }

  const nextDepartment =
    input.department !== undefined
      ? cleanText(input.department, 120) || 'Operations'
      : cleanText(fallback.department, 120) || 'Operations';

  const nextTimezone =
    input.timezone !== undefined
      ? cleanText(input.timezone, 100) || 'UTC+05:30 (Asia/Kolkata · IST)'
      : cleanText(fallback.timezone, 100) || 'UTC+05:30 (Asia/Kolkata · IST)';

  const nextRoleLabel =
    input.roleLabel !== undefined
      ? cleanText(input.roleLabel, 80) || fallback.roleDisplayName
      : fallback.roleDisplayName;

  const nextTwoFactor =
    typeof input.twoFactorEnabled === 'boolean'
      ? input.twoFactorEnabled
      : fallback.twoFactorEnabled;

  return {
    valid: true,
    normalized: {
      fullName: nextFullName,
      roleDisplayName: nextRoleLabel,
      department: nextDepartment,
      timezone: nextTimezone,
      twoFactorEnabled: nextTwoFactor,
    },
  };
}
