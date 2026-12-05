import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export function resolveSupabaseUrl(): string {
  const envUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim();
  if (
    envUrl.startsWith('https://') &&
    !envUrl.includes('your-project-ref') &&
    envUrl.length > 15
  ) {
    return envUrl;
  }
  return '';
}

export function resolveSupabaseAnonKey(): string {
  const envAnon = (process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '').trim();
  if (envAnon.length > 20 && !envAnon.includes('your-supabase-anon')) {
    return envAnon;
  }
  return '';
}

export function resolveSupabaseServiceRoleKey(): string {
  if (typeof window !== 'undefined') {
    return '';
  }
  const envService = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (envService.length > 20 && !envService.includes('your-supabase-service')) {
    return envService;
  }
  return '';
}

export function resolveTurnstileSiteKey(): string {
  const envSiteKey = (
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ||
    process.env.TURNSTILE_SITE_KEY ||
    ''
  ).trim();
  if (envSiteKey.length >= 10 && !envSiteKey.includes('your-turnstile')) {
    return envSiteKey;
  }
  return '';
}

export function resolveTurnstileSecretKey(): string {
  if (typeof window !== 'undefined') {
    return '';
  }
  const envSecretKey = (process.env.TURNSTILE_SECRET_KEY || '').trim();
  if (envSecretKey.length >= 10 && !envSecretKey.includes('your-turnstile')) {
    return envSecretKey;
  }
  return '';
}

export interface SupabaseRuntimeTelemetry {
  configured: boolean;
  mode: 'live_supabase_postgres' | 'provisioned_operational_vault';
  projectUrlMasked: string | null;
  hasAnonKey: boolean;
  hasServiceRoleKey: boolean;
  rlsEnforced: boolean;
  sqlSetupFilePath: string;
  turnstileSiteKeyConfigured: boolean;
  turnstileSecretKeyConfigured: boolean;
  defaultProductionDomain: string;
}

/**
 * Inspects environment variables safely without throwing or exposing secrets.
 */
export function getSupabaseRuntimeTelemetry(): SupabaseRuntimeTelemetry {
  const rawUrl = resolveSupabaseUrl();
  const rawAnon = resolveSupabaseAnonKey();
  const rawService = resolveSupabaseServiceRoleKey();
  const turnstileSite = resolveTurnstileSiteKey();
  const turnstileSecret = resolveTurnstileSecretKey();

  const hasValidUrl =
    rawUrl.startsWith('https://') &&
    !rawUrl.includes('your-project-ref') &&
    rawUrl.length > 15;
  const hasAnonKey =
    rawAnon.length > 20 && !rawAnon.includes('your-supabase-anon');
  const hasServiceRoleKey =
    rawService.length > 20 && !rawService.includes('your-supabase-service');

  const configured = hasValidUrl && (hasAnonKey || hasServiceRoleKey);

  let projectUrlMasked: string | null = null;
  if (hasValidUrl) {
    try {
      const parsed = new URL(rawUrl);
      projectUrlMasked = `${parsed.protocol}//${parsed.hostname}`;
    } catch {
      projectUrlMasked = 'https://***.supabase.co';
    }
  }

  return {
    configured,
    mode: configured ? 'live_supabase_postgres' : 'provisioned_operational_vault',
    projectUrlMasked,
    hasAnonKey,
    hasServiceRoleKey,
    rlsEnforced: true,
    sqlSetupFilePath: '/crosx_supabase_setup.sql',
    turnstileSiteKeyConfigured: turnstileSite.length >= 10,
    turnstileSecretKeyConfigured: turnstileSecret.length >= 10,
    defaultProductionDomain: (
      process.env.NEXT_PUBLIC_CROSX_DOMAIN || 'https://admin.as.crosx.in'
    ).replace(/\/+$/, ''),
  };
}

let browserClientInstance: SupabaseClient | null = null;

/**
 * Returns a browser-safe Supabase client using NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.
 */
export function getSupabaseBrowserClient(): SupabaseClient | null {
  const url = resolveSupabaseUrl();
  const anonKey = resolveSupabaseAnonKey();

  if (
    !url.startsWith('https://') ||
    url.includes('your-project-ref') ||
    anonKey.length <= 20
  ) {
    return null;
  }

  if (!browserClientInstance) {
    browserClientInstance = createClient(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }

  return browserClientInstance;
}

/**
 * Server-only Supabase client. Uses SUPABASE_SERVICE_ROLE_KEY if available on the server,
 * otherwise falls back to NEXT_PUBLIC_SUPABASE_ANON_KEY.
 * NEVER import or invoke with service_role on the client.
 */
export function getSupabaseServerClient(): SupabaseClient | null {
  if (typeof window !== 'undefined') {
    throw new Error(
      'SECURITY VIOLATION: getSupabaseServerClient() must only be called on the server.'
    );
  }

  const url = resolveSupabaseUrl();
  const serviceKey = resolveSupabaseServiceRoleKey();
  const anonKey = resolveSupabaseAnonKey();

  const activeKey =
    serviceKey.length > 20 && !serviceKey.includes('your-supabase-service')
      ? serviceKey
      : anonKey;

  if (
    !url.startsWith('https://') ||
    url.includes('your-project-ref') ||
    activeKey.length <= 20
  ) {
    return null;
  }

  return createClient(url, activeKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

/**
 * Server-side Supabase Auth client specifically configured for Supabase Authentication
 * (signInWithPassword, getUser, resetPasswordForEmail, signOut).
 */
export function getSupabaseAuthClient(): SupabaseClient | null {
  if (typeof window !== 'undefined') {
    return getSupabaseBrowserClient();
  }

  const url = resolveSupabaseUrl();
  const anonKey = resolveSupabaseAnonKey();
  const serviceKey = resolveSupabaseServiceRoleKey();

  const authKey =
    anonKey.length > 20 && !anonKey.includes('your-supabase-anon')
      ? anonKey
      : serviceKey.length > 20 && !serviceKey.includes('your-supabase-service')
        ? serviceKey
        : '';

  if (
    !url.startsWith('https://') ||
    url.includes('your-project-ref') ||
    authKey.length <= 20
  ) {
    return null;
  }

  return createClient(url, authKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
