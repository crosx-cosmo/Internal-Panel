import crypto from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { NextRequest, NextResponse } from 'next/server';
import { normalizeClientIp } from './crosx-logic';
import type { HydratedPublicCatalog } from './public-catalog-types';
import type { VerifiedAdminSession } from './auth-rbac';

const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'content-encoding',
  'content-length',
]);

const SAFE_FORWARD_REQUEST_HEADERS = [
  'accept',
  'accept-language',
  'authorization',
  'content-type',
  'cookie',
  'origin',
  'referer',
  'user-agent',
  'x-api-key',
  'x-crosx-session',
  'x-crosx-session-token',
  'x-crosx-signature',
  'x-requested-with',
];

const separatedBackendContext = new AsyncLocalStorage<boolean>();

export function runInsideSeparatedBackendContext<T>(fn: () => T): T {
  return separatedBackendContext.run(true, fn);
}

export function isSeparatedBackendRuntime(): boolean {
  return (
    separatedBackendContext.getStore() === true ||
    process.env.CROSX_SEPARATED_BACKEND === '1'
  );
}

export function getConfiguredAllowedOrigins(): string[] {
  const raw = (
    process.env.BACKEND_ALLOWED_ORIGINS ||
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.APP_URL ||
    ''
  ).trim();
  if (!raw) return [];
  return raw
    .split(',')
    .map((entry) => entry.trim().replace(/^["']|["']$/g, '').replace(/\/+$/, ''))
    .filter(Boolean);
}

export function resolveBackendApiBaseUrl(): URL | null {
  if (isSeparatedBackendRuntime()) {
    return null;
  }
  const raw = (process.env.BACKEND_API_URL || '')
    .trim()
    .replace(/^["']|["']$/g, '')
    .trim();
  if (!raw) return null;

  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function verifyTrustedInternalProxyHeader(
  headers: Headers | { get: (name: string) => string | null }
): boolean {
  const configuredSecret = (
    process.env.BACKEND_INTERNAL_PROXY_SECRET || ''
  ).trim();
  if (!configuredSecret) return false;

  const provided = (headers.get('x-crosx-proxy-secret') || '').trim();
  if (!provided) return false;

  const expectedBuf = Buffer.from(configuredSecret, 'utf8');
  const providedBuf = Buffer.from(provided, 'utf8');
  if (expectedBuf.length !== providedBuf.length || expectedBuf.length === 0) {
    return false;
  }
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

export function resolveProxyAwareClientIp(
  req: Pick<Request, 'headers'>
): { ip: string; source: string; fromTrustedProxy: boolean } {
  const trustedProxy = verifyTrustedInternalProxyHeader(req.headers);

  if (trustedProxy) {
    const forwardedProxyIp = normalizeClientIp(
      req.headers.get('x-crosx-proxy-client-ip')
    );
    if (forwardedProxyIp) {
      return {
        ip: forwardedProxyIp,
        source: 'Trusted Frontend Proxy (Verified HMAC Channel · IPv4/IPv6)',
        fromTrustedProxy: true,
      };
    }
  }

  const cfIp = normalizeClientIp(req.headers.get('cf-connecting-ip'));
  if (cfIp) {
    return {
      ip: cfIp,
      source: 'Cloudflare Edge (CF-Connecting-IP · IPv4/IPv6)',
      fromTrustedProxy: trustedProxy,
    };
  }

  const xff = req.headers.get('x-forwarded-for');
  if (xff) {
    const firstHop = normalizeClientIp(xff.split(',')[0]);
    if (firstHop) {
      return {
        ip: firstHop,
        source: 'Trusted Reverse Proxy (X-Forwarded-For Hop 0 · IPv4/IPv6)',
        fromTrustedProxy: trustedProxy,
      };
    }
  }

  const realIp = normalizeClientIp(req.headers.get('x-real-ip'));
  if (realIp) {
    return {
      ip: realIp,
      source: 'Trusted Reverse Proxy (X-Real-IP · IPv4/IPv6)',
      fromTrustedProxy: trustedProxy,
    };
  }

  return { ip: '', source: 'Server Edge Socket', fromTrustedProxy: trustedProxy };
}

const UPSTREAM_COOLDOWN_MS = 15_000;
const upstreamCooldownUntilMs = new Map<string, number>();

function isStrictProxyModeEnabled(): boolean {
  const raw = (process.env.BACKEND_STRICT_PROXY || '').trim().toLowerCase();
  return raw === '1' || raw === 'true';
}

function isOriginInCooldown(origin: string): boolean {
  const until = upstreamCooldownUntilMs.get(origin);
  if (!until) return false;
  if (Date.now() < until) return true;
  upstreamCooldownUntilMs.delete(origin);
  return false;
}

function markOriginCooldown(origin: string): void {
  upstreamCooldownUntilMs.set(origin, Date.now() + UPSTREAM_COOLDOWN_MS);
}

/**
 * Seamlessly forwards any Next.js /api/* request to the separated Azure VM
 * Node.js backend whenever BACKEND_API_URL is configured.
 * Preserves exact route paths, cookies (Set-Cookie), redirects (302), binary buffers, and headers.
 * When the remote backend is not yet live or unreachable (and BACKEND_STRICT_PROXY is not enabled),
 * automatically fails over to the local in-process route handler (same Supabase + Upstash Redis)
 * so login, admin controls, and live campaign/postback traffic continue with zero interruption.
 */
export async function maybeProxyToSeparatedBackend(
  req: NextRequest
): Promise<NextResponse | null> {
  const targetBase = resolveBackendApiBaseUrl();
  if (!targetBase) return null;

  if (req.headers.get('x-crosx-proxied-hop') === '1') {
    return NextResponse.json(
      {
        ok: false,
        error: 'Separated backend forwarding loop detected and blocked.',
      },
      { status: 508 }
    );
  }

  const strictProxy = isStrictProxyModeEnabled();
  if (!strictProxy && isOriginInCooldown(targetBase.origin)) {
    return null;
  }

  const basePathPrefix = targetBase.pathname
    .replace(/\/+$/, '')
    .replace(/\/api$/i, '');
  const upstreamUrl = new URL(
    `${basePathPrefix}${req.nextUrl.pathname}${req.nextUrl.search}`,
    targetBase.origin
  );

  const forwardHeaders = new Headers();
  for (const headerName of SAFE_FORWARD_REQUEST_HEADERS) {
    const value = req.headers.get(headerName);
    if (value !== null && value !== '') {
      forwardHeaders.set(headerName, value);
    }
  }

  const resolvedClient = resolveProxyAwareClientIp(req);
  if (resolvedClient.ip) {
    forwardHeaders.set('x-crosx-proxy-client-ip', resolvedClient.ip);
    const existingXff = req.headers.get('x-forwarded-for');
    forwardHeaders.set(
      'x-forwarded-for',
      existingXff ? `${resolvedClient.ip}, ${existingXff}` : resolvedClient.ip
    );
  }

  const hostHeader = (
    req.headers.get('x-forwarded-host') ||
    req.headers.get('host') ||
    req.nextUrl.host ||
    ''
  ).trim();
  if (hostHeader) {
    forwardHeaders.set('x-forwarded-host', hostHeader);
  }

  const protoHeader = (
    req.headers.get('x-forwarded-proto') ||
    req.nextUrl.protocol.replace(':', '') ||
    'https'
  ).trim();
  forwardHeaders.set('x-forwarded-proto', protoHeader);
  forwardHeaders.set('x-crosx-proxied-hop', '1');

  const proxySecret = (process.env.BACKEND_INTERNAL_PROXY_SECRET || '').trim();
  if (proxySecret) {
    forwardHeaders.set('x-crosx-proxy-secret', proxySecret);
  }

  const method = req.method.toUpperCase();
  let bodyBuffer: ArrayBuffer | undefined;
  if (method !== 'GET' && method !== 'HEAD') {
    bodyBuffer = await req.arrayBuffer();
  }

  const configuredTimeout = Number(process.env.BACKEND_PROXY_TIMEOUT_MS);
  const timeoutMs =
    Number.isFinite(configuredTimeout) && configuredTimeout >= 1_000
      ? Math.min(30_000, configuredTimeout)
      : 8_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const upstreamRes = await fetch(upstreamUrl.toString(), {
      method,
      headers: forwardHeaders,
      body: bodyBuffer && bodyBuffer.byteLength > 0 ? bodyBuffer : undefined,
      redirect: 'manual',
      cache: 'no-store',
      signal: controller.signal,
    });

    // Cloudflare origin-unreachable statuses (520..530) indicate the separated VM origin is down/not deployed yet
    if (!strictProxy && upstreamRes.status >= 520 && upstreamRes.status <= 530) {
      markOriginCooldown(targetBase.origin);
      return null;
    }

    upstreamCooldownUntilMs.delete(targetBase.origin);

    const responseHeaders = new Headers();
    upstreamRes.headers.forEach((value, key) => {
      const lowerKey = key.toLowerCase();
      if (lowerKey === 'set-cookie' || HOP_BY_HOP_HEADERS.has(lowerKey)) {
        return;
      }
      responseHeaders.append(key, value);
    });

    const setCookies =
      typeof upstreamRes.headers.getSetCookie === 'function'
        ? upstreamRes.headers.getSetCookie()
        : [];
    if (setCookies.length > 0) {
      for (const cookieStr of setCookies) {
        responseHeaders.append('Set-Cookie', cookieStr);
      }
    } else {
      const singleCookie = upstreamRes.headers.get('set-cookie');
      if (singleCookie) {
        responseHeaders.append('Set-Cookie', singleCookie);
      }
    }

    if (!responseHeaders.has('cache-control')) {
      responseHeaders.set(
        'Cache-Control',
        'no-store, no-cache, must-revalidate, private'
      );
    }

    if (
      upstreamRes.status === 204 ||
      upstreamRes.status === 301 ||
      upstreamRes.status === 302 ||
      upstreamRes.status === 303 ||
      upstreamRes.status === 307 ||
      upstreamRes.status === 308
    ) {
      return new NextResponse(null, {
        status: upstreamRes.status,
        headers: responseHeaders,
      });
    }

    const payloadBytes = await upstreamRes.arrayBuffer();
    return new NextResponse(payloadBytes, {
      status: upstreamRes.status,
      headers: responseHeaders,
    });
  } catch (err) {
    if (!strictProxy) {
      markOriginCooldown(targetBase.origin);
      return null;
    }
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    const errWithCause = err as Error & { cause?: { code?: string; message?: string }; code?: string };
    const netCode =
      (typeof errWithCause?.cause?.code === 'string' && errWithCause.cause.code) ||
      (typeof errWithCause?.code === 'string' && errWithCause.code) ||
      '';
    const safeTargetOrigin = targetBase.origin;
    const codeSuffix = netCode ? ` [${netCode}]` : '';
    return NextResponse.json(
      {
        ok: false,
        code: isTimeout ? 'UPSTREAM_TIMEOUT' : 'UPSTREAM_UNREACHABLE',
        upstreamOrigin: safeTargetOrigin,
        upstreamErrorCode: netCode || undefined,
        error: isTimeout
          ? `Separated backend (${safeTargetOrigin}) timed out. Verify Azure VM NSG/firewall and health, or remove BACKEND_API_URL to run in unified mode.`
          : `Unable to reach separated backend (${safeTargetOrigin})${codeSuffix}. Ensure the Azure VM Node.js backend is running on this URL/port, or remove BACKEND_API_URL from AI Studio secrets until deployment is live.`,
      },
      { status: 502 }
    );
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchPublicCatalogFromSeparatedBackend(
  shortCode?: string
): Promise<HydratedPublicCatalog | null> {
  const targetBase = resolveBackendApiBaseUrl();
  if (!targetBase) return null;
  if (!isStrictProxyModeEnabled() && isOriginInCooldown(targetBase.origin)) {
    return null;
  }

  const basePathPrefix = targetBase.pathname
    .replace(/\/+$/, '')
    .replace(/\/api$/i, '');
  const qs = new URLSearchParams({ catalog_only: '1' });
  if (shortCode && shortCode.trim()) {
    qs.set('short_code', shortCode.trim().toLowerCase());
  }
  const url = new URL(
    `${basePathPrefix}/api/tracker/context?${qs.toString()}`,
    targetBase.origin
  );

  const headers = new Headers({ Accept: 'application/json' });
  const proxySecret = (process.env.BACKEND_INTERNAL_PROXY_SECRET || '').trim();
  if (proxySecret) {
    headers.set('x-crosx-proxy-secret', proxySecret);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4_500);
  try {
    const res = await fetch(url.toString(), {
      method: 'GET',
      headers,
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      ok?: boolean;
      publicCatalog?: {
        campaigns?: HydratedPublicCatalog['campaigns'];
        templates?: HydratedPublicCatalog['templates'];
        exchangeRates?: HydratedPublicCatalog['exchangeRates'];
        customReferralLinks?: HydratedPublicCatalog['customReferralLinks'];
      };
      matchedCustomReferral?: HydratedPublicCatalog['matchedCustomReferral'];
    };
    if (!data?.ok || !data.publicCatalog) return null;

    return {
      campaigns: Array.isArray(data.publicCatalog.campaigns)
        ? data.publicCatalog.campaigns
        : [],
      templates: Array.isArray(data.publicCatalog.templates)
        ? data.publicCatalog.templates
        : [],
      exchangeRates: data.publicCatalog.exchangeRates || {
        INR: 1,
        USD: 84,
        EUR: 91,
        GBP: 106,
      },
      customReferralLinks: data.publicCatalog.customReferralLinks || {},
      matchedCustomReferral: data.matchedCustomReferral || null,
    };
  } catch {
    if (!isStrictProxyModeEnabled()) {
      markOriginCooldown(targetBase.origin);
    }
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Verifies the caller's session against the separated Azure VM backend (/api/auth)
 * for frontend-local routes such as /api/backend/export when local HMAC verification
 * cannot validate a session issued under the separated backend's CROSX_SESSION_SECRET.
 */
export async function verifySessionViaSeparatedBackend(
  req: Pick<NextRequest, 'headers'>
): Promise<VerifiedAdminSession | null> {
  const targetBase = resolveBackendApiBaseUrl();
  if (!targetBase) return null;

  const cookieHeader = (req.headers.get('cookie') || '').trim();
  const tokenHeader = (req.headers.get('x-crosx-session-token') || '').trim();
  if (!cookieHeader && !tokenHeader) return null;

  const basePathPrefix = targetBase.pathname
    .replace(/\/+$/, '')
    .replace(/\/api$/i, '');
  const url = new URL(`${basePathPrefix}/api/auth`, targetBase.origin);

  const headers = new Headers({
    Accept: 'application/json',
    'x-crosx-proxied-hop': '1',
  });
  if (cookieHeader) headers.set('cookie', cookieHeader);
  if (tokenHeader) headers.set('x-crosx-session-token', tokenHeader);

  const proxySecret = (process.env.BACKEND_INTERNAL_PROXY_SECRET || '').trim();
  if (proxySecret) {
    headers.set('x-crosx-proxy-secret', proxySecret);
  }
  const resolvedClient = resolveProxyAwareClientIp(req);
  if (resolvedClient.ip) {
    headers.set('x-crosx-proxy-client-ip', resolvedClient.ip);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5_000);
  try {
    const res = await fetch(url.toString(), {
      method: 'GET',
      headers,
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      authenticated?: boolean;
      session?: VerifiedAdminSession | null;
    };
    if (
      data?.authenticated === true &&
      data.session &&
      typeof data.session.email === 'string' &&
      typeof data.session.roleCode === 'string'
    ) {
      return data.session;
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
