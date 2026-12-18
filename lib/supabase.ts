import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export function resolveSupabaseUrl(): string {
  const serverFallback =
    typeof window === 'undefined' ? process.env.SUPABASE_URL || '' : '';
  const envUrl = (process.env.NEXT_PUBLIC_SUPABASE_URL || serverFallback).trim();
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
  const serverFallback =
    typeof window === 'undefined' ? process.env.SUPABASE_ANON_KEY || '' : '';
  const envAnon = (
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || serverFallback
  ).trim();
  if (envAnon.length > 20 && !envAnon.includes('your-supabase-anon')) {
    return envAnon;
  }
  return '';
}

export const TURNSTILE_TEMPORARILY_DISABLED = false;

export function resolveTurnstileSiteKey(): string {
  if (TURNSTILE_TEMPORARILY_DISABLED) {
    return '';
  }
  const serverFallback =
    typeof window === 'undefined' ? process.env.TURNSTILE_SITE_KEY || '' : '';
  const envSiteKey = (
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY || serverFallback
  )
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim();
  if (envSiteKey.length >= 10 && !envSiteKey.includes('your-turnstile')) {
    return envSiteKey;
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
  turnstileSiteKeyConfigured: boolean;
  turnstileSecretKeyConfigured: boolean;
  defaultProductionDomain: string;
}

/**
 * Returns a browser-safe Supabase client using NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.
 * Stateless factory without module-level mutable state.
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

  return createClient(url, anonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true,
    },
  });
}
