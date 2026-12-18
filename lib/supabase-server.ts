import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  TURNSTILE_TEMPORARILY_DISABLED,
  resolveSupabaseAnonKey,
  resolveSupabaseUrl,
  resolveTurnstileSiteKey,
  type SupabaseRuntimeTelemetry,
} from './supabase';

export function resolveSupabaseServiceRoleKey(): string {
  if (typeof window !== 'undefined') {
    throw new Error(
      'SECURITY VIOLATION: SUPABASE_SERVICE_ROLE_KEY must never be accessed in browser code.'
    );
  }
  const envService = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (envService.length > 20 && !envService.includes('your-supabase-service')) {
    return envService;
  }
  return '';
}

export function resolveTurnstileSecretKey(): string {
  if (typeof window !== 'undefined') {
    throw new Error(
      'SECURITY VIOLATION: TURNSTILE_SECRET_KEY must never be accessed in browser code.'
    );
  }
  if (TURNSTILE_TEMPORARILY_DISABLED) {
    return '';
  }
  const envSecretKey = (process.env.TURNSTILE_SECRET_KEY || '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim();
  if (envSecretKey.length >= 10 && !envSecretKey.includes('your-turnstile')) {
    return envSecretKey;
  }
  return '';
}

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
    turnstileSiteKeyConfigured: turnstileSite.length >= 10,
    turnstileSecretKeyConfigured: turnstileSecret.length >= 10,
    defaultProductionDomain: (
      process.env.NEXT_PUBLIC_CROSX_DOMAIN || 'https://crosmo.crosx.in'
    ).replace(/\/+$/, ''),
  };
}

let cachedServerKey = '';
let cachedServerClient: SupabaseClient | null = null;
let cachedAuthKey = '';
let cachedAuthClient: SupabaseClient | null = null;

/**
 * Server-only Supabase client using SUPABASE_SERVICE_ROLE_KEY (or NEXT_PUBLIC_SUPABASE_ANON_KEY fallback).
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

  const cacheId = `${url}\0${activeKey}`;
  if (!cachedServerClient || cachedServerKey !== cacheId) {
    cachedServerClient = createClient(url, activeKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });
    cachedServerKey = cacheId;
  }
  return cachedServerClient;
}

/**
 * Server-side Supabase Auth client for signInWithPassword, resetPasswordForEmail, and signOut.
 */
export function getSupabaseAuthClient(): SupabaseClient | null {
  if (typeof window !== 'undefined') {
    throw new Error(
      'SECURITY VIOLATION: getSupabaseAuthClient() must only be called on the server.'
    );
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

  const cacheId = `${url}\0${authKey}`;
  if (!cachedAuthClient || cachedAuthKey !== cacheId) {
    cachedAuthClient = createClient(url, authKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    });
    cachedAuthKey = cacheId;
  }
  return cachedAuthClient;
}
