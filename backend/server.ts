import './load-env';
import http from 'node:http';
import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { loadBackendEnvFiles } from './load-env';
import {
  ZERO_SEO_ROBOTS_HEADER,
  isBlockedExploitProbePath,
  isMaliciousScannerUserAgent,
  isSameOriginMutationRequest,
  isSearchEngineOrAiCrawlerUserAgent,
} from '../lib/edge-security';
import { normalizeClientIp } from '../lib/crosx-logic';
import {
  getConfiguredAllowedOrigins,
  runInsideSeparatedBackendContext,
} from '../lib/backend-proxy';

import * as authRoute from '../app/api/auth/route';
import * as backendStateRoute from '../app/api/backend/state/route';
import * as earningPaymentsRoute from '../app/api/earning/payments/route';
import * as geminiRoute from '../app/api/gemini/route';
import * as trackerContextRoute from '../app/api/tracker/context/route';
import * as trackingEngineRoute from '../app/api/tracking/engine/route';
import * as v1CampaignsRoute from '../app/api/v1/campaigns/route';
import * as v1ConversionsIngestRoute from '../app/api/v1/conversions/ingest/route';
import * as v1SubmissionsValidateRoute from '../app/api/v1/submissions/validate/route';
import * as webhooksDispatchRoute from '../app/api/webhooks/dispatch/route';

loadBackendEnvFiles();

// Always mark runtime as separated backend so API route handlers never attempt self-proxying.
process.env.CROSX_SEPARATED_BACKEND = '1';

const MAX_REQUEST_BODY_BYTES = 2 * 1024 * 1024; // 2 MiB hard cap
const STRICT_ORIGIN_API_PREFIXES = [
  '/api/auth',
  '/api/backend/state',
  '/api/earning/payments',
  '/api/gemini',
  '/api/webhooks/dispatch',
];

type RouteHandlerModule = {
  GET?: (req: NextRequest) => Promise<Response> | Response;
  POST?: (req: NextRequest) => Promise<Response> | Response;
  PUT?: (req: NextRequest) => Promise<Response> | Response;
  PATCH?: (req: NextRequest) => Promise<Response> | Response;
  DELETE?: (req: NextRequest) => Promise<Response> | Response;
  OPTIONS?: (req: NextRequest) => Promise<Response> | Response;
};

const ROUTE_TABLE: Record<string, RouteHandlerModule> = {
  '/api/auth': authRoute,
  '/api/backend/state': backendStateRoute,
  '/api/earning/payments': earningPaymentsRoute,
  '/api/gemini': geminiRoute,
  '/api/tracker/context': trackerContextRoute,
  '/api/tracking/engine': trackingEngineRoute,
  '/api/v1/campaigns': v1CampaignsRoute,
  '/api/v1/conversions/ingest': v1ConversionsIngestRoute,
  '/api/v1/submissions/validate': v1SubmissionsValidateRoute,
  '/api/webhooks/dispatch': webhooksDispatchRoute,
};

function isTrustedInternalProxy(req: http.IncomingMessage): boolean {
  const configuredSecret = (
    process.env.BACKEND_INTERNAL_PROXY_SECRET || ''
  ).trim();
  if (!configuredSecret) return false;

  const rawHeader = req.headers['x-crosx-proxy-secret'];
  const provided = Array.isArray(rawHeader)
    ? rawHeader[0] || ''
    : rawHeader || '';
  if (!provided) return false;

  const expectedBuf = Buffer.from(configuredSecret, 'utf8');
  const providedBuf = Buffer.from(provided.trim(), 'utf8');
  if (expectedBuf.length !== providedBuf.length || expectedBuf.length === 0) {
    return false;
  }
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

function applyPerimeterHeaders(
  headers: Headers,
  originHeader: string | null,
  allowedOrigins: string[],
  isPublicTrackingEndpoint: boolean
): void {
  headers.set('X-Robots-Tag', ZERO_SEO_ROBOTS_HEADER);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'no-referrer');
  headers.set('X-Permitted-Cross-Domain-Policies', 'none');
  if (!headers.has('Cache-Control')) {
    headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    headers.set('Pragma', 'no-cache');
  }

  if (isPublicTrackingEndpoint) {
    if (!headers.has('Access-Control-Allow-Origin')) {
      headers.set('Access-Control-Allow-Origin', '*');
    }
    return;
  }

  if (originHeader && allowedOrigins.length > 0) {
    const cleanOrigin = originHeader.trim().replace(/\/+$/, '');
    const matched = allowedOrigins.some(
      (allowed) => allowed.toLowerCase() === cleanOrigin.toLowerCase()
    );
    if (matched) {
      headers.set('Access-Control-Allow-Origin', originHeader);
      headers.set('Access-Control-Allow-Credentials', 'true');
      headers.set('Vary', 'Origin');
    }
  }
}

async function readIncomingBody(req: http.IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;

    req.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > MAX_REQUEST_BODY_BYTES) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });

    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', (err) => reject(err));
  });
}

async function sendWebResponse(
  nodeRes: http.ServerResponse,
  webRes: Response,
  originHeader: string | null,
  allowedOrigins: string[],
  isPublicTrackingEndpoint: boolean
): Promise<void> {
  const headers = new Headers(webRes.headers);
  applyPerimeterHeaders(
    headers,
    originHeader,
    allowedOrigins,
    isPublicTrackingEndpoint
  );

  const setCookies =
    typeof headers.getSetCookie === 'function' ? headers.getSetCookie() : [];

  const outHeaders: Record<string, string | string[]> = {};
  headers.forEach((value, key) => {
    if (key.toLowerCase() === 'set-cookie') return;
    outHeaders[key] = value;
  });
  if (setCookies.length > 0) {
    outHeaders['Set-Cookie'] = setCookies;
  } else {
    const single = headers.get('set-cookie');
    if (single) outHeaders['Set-Cookie'] = [single];
  }

  nodeRes.writeHead(webRes.status, outHeaders);
  if (webRes.status === 204 || !webRes.body) {
    nodeRes.end();
    return;
  }

  const bytes = Buffer.from(await webRes.arrayBuffer());
  nodeRes.end(bytes);
}

const startedAtMs = Date.now();

export function createCrosXBackendServer(): http.Server {
  return http.createServer(async (nodeReq, nodeRes) => {
    const allowedOrigins = getConfiguredAllowedOrigins();
    const method = (nodeReq.method || 'GET').toUpperCase();
    const rawHost = nodeReq.headers.host || '127.0.0.1:4000';
    const rawProto = Array.isArray(nodeReq.headers['x-forwarded-proto'])
      ? nodeReq.headers['x-forwarded-proto'][0]
      : nodeReq.headers['x-forwarded-proto'];
    const proto = rawProto && rawProto.includes('https') ? 'https' : 'http';

    let reqUrl: URL;
    try {
      reqUrl = new URL(nodeReq.url || '/', `${proto}://${rawHost}`);
    } catch {
      nodeRes.writeHead(400, { 'Content-Type': 'application/json' });
      nodeRes.end(JSON.stringify({ ok: false, error: 'Malformed request URL.' }));
      return;
    }

    const pathname = reqUrl.pathname.replace(/\/+$/, '') || '/';
    const userAgent =
      typeof nodeReq.headers['user-agent'] === 'string'
        ? nodeReq.headers['user-agent']
        : '';
    const originHeader =
      typeof nodeReq.headers.origin === 'string' ? nodeReq.headers.origin : null;

    if (isBlockedExploitProbePath(pathname)) {
      await sendWebResponse(
        nodeRes,
        new NextResponse('Not Found', { status: 404 }),
        originHeader,
        allowedOrigins,
        false
      );
      return;
    }

    if (isMaliciousScannerUserAgent(userAgent)) {
      await sendWebResponse(
        nodeRes,
        new NextResponse('Forbidden', { status: 403 }),
        originHeader,
        allowedOrigins,
        false
      );
      return;
    }

    if (pathname !== '/robots.txt' && isSearchEngineOrAiCrawlerUserAgent(userAgent)) {
      await sendWebResponse(
        nodeRes,
        new NextResponse('Indexing Disabled', { status: 403 }),
        originHeader,
        allowedOrigins,
        false
      );
      return;
    }

    if (pathname === '/robots.txt') {
      await sendWebResponse(
        nodeRes,
        new NextResponse('User-agent: *\nDisallow: /\n', {
          status: 200,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        }),
        originHeader,
        allowedOrigins,
        false
      );
      return;
    }

    if (pathname === '/health' || pathname === '/api/health') {
      const healthRes = NextResponse.json({
        ok: true,
        service: 'crosx-separated-backend',
        runtime: 'node-http',
        uptimeSec: Math.floor((Date.now() - startedAtMs) / 1000),
        mountedRoutes: Object.keys(ROUTE_TABLE),
        timestampUtc: new Date().toISOString(),
      });
      await sendWebResponse(
        nodeRes,
        method === 'HEAD'
          ? new NextResponse(null, { status: 200, headers: healthRes.headers })
          : healthRes,
        originHeader,
        allowedOrigins,
        false
      );
      return;
    }

    const routeMod = ROUTE_TABLE[pathname];
    if (!routeMod) {
      await sendWebResponse(
        nodeRes,
        NextResponse.json(
          { ok: false, error: `Endpoint not found: ${pathname}` },
          { status: 404 }
        ),
        originHeader,
        allowedOrigins,
        false
      );
      return;
    }

    const isPublicTrackingEndpoint =
      pathname === '/api/tracking/engine' || pathname === '/api/tracker/context';

    // Handle preflight CORS cleanly for explicit allowed frontend origins
    if (method === 'OPTIONS') {
      if (routeMod.OPTIONS) {
        const preflightReq = new NextRequest(reqUrl.toString(), {
          method: 'OPTIONS',
          headers: new Headers(
            Object.entries(nodeReq.headers).flatMap(([k, v]) =>
              v === undefined
                ? []
                : Array.isArray(v)
                  ? v.map((item) => [k, item] as [string, string])
                  : [[k, v] as [string, string]]
            )
          ),
        });
        const res = await routeMod.OPTIONS(preflightReq);
        await sendWebResponse(
          nodeRes,
          res,
          originHeader,
          allowedOrigins,
          isPublicTrackingEndpoint
        );
        return;
      }

      const preflightHeaders = new Headers({
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers':
          'Content-Type, Authorization, X-API-Key, X-CrosX-Session, X-CrosX-Session-Token, X-Requested-With',
        'Access-Control-Max-Age': '86400',
      });
      await sendWebResponse(
        nodeRes,
        new NextResponse(null, { status: 204, headers: preflightHeaders }),
        originHeader,
        allowedOrigins,
        isPublicTrackingEndpoint
      );
      return;
    }

    const trustedProxy = isTrustedInternalProxy(nodeReq);

    // Strip spoofable proxy headers unless authenticated via BACKEND_INTERNAL_PROXY_SECRET
    const webHeaders = new Headers();
    for (const [k, v] of Object.entries(nodeReq.headers)) {
      if (v === undefined) continue;
      const lower = k.toLowerCase();
      if (
        !trustedProxy &&
        (lower === 'x-crosx-proxy-client-ip' ||
          lower === 'x-crosx-proxy-secret' ||
          lower === 'x-crosx-proxied-hop')
      ) {
        continue;
      }
      if (Array.isArray(v)) {
        for (const item of v) webHeaders.append(k, item);
      } else {
        webHeaders.set(k, v);
      }
    }

    // Ensure direct Azure VM callers always pass a verified socket IP fallback
    const remoteSocketIp = normalizeClientIp(nodeReq.socket.remoteAddress || '');
    if (remoteSocketIp && !webHeaders.get('x-real-ip')) {
      webHeaders.set('x-real-ip', remoteSocketIp);
    }

    // Enforce strict Origin/CSRF check on internal cookie-authenticated mutations
    if (
      (method === 'POST' ||
        method === 'PUT' ||
        method === 'PATCH' ||
        method === 'DELETE') &&
      STRICT_ORIGIN_API_PREFIXES.some((prefix) => pathname.startsWith(prefix))
    ) {
      const originAllowed = isSameOriginMutationRequest({
        origin: webHeaders.get('origin'),
        referer: webHeaders.get('referer'),
        host: webHeaders.get('host'),
        forwardedHost: webHeaders.get('x-forwarded-host'),
        trustedProxy,
        allowedOrigins,
        requestedWith: webHeaders.get('x-requested-with'),
        hasBearerOrApiKey: Boolean(
          webHeaders.get('authorization') || webHeaders.get('x-api-key')
        ),
        hasSessionHeader: Boolean(
          webHeaders.get('x-crosx-session') ||
            webHeaders.get('x-crosx-session-token')
        ),
      });

      if (!originAllowed) {
        await sendWebResponse(
          nodeRes,
          NextResponse.json(
            {
              ok: false,
              error: 'Cross-origin mutation rejected by origin verification.',
            },
            { status: 403 }
          ),
          originHeader,
          allowedOrigins,
          false
        );
        return;
      }
    }

    const handler =
      method === 'HEAD' && !routeMod.GET ? undefined : method === 'HEAD' ? routeMod.GET : routeMod[method as keyof RouteHandlerModule];
    if (typeof handler !== 'function') {
      await sendWebResponse(
        nodeRes,
        NextResponse.json(
          { ok: false, error: `Method ${method} not allowed on ${pathname}.` },
          { status: 405 }
        ),
        originHeader,
        allowedOrigins,
        isPublicTrackingEndpoint
      );
      return;
    }

    let bodyBytes: Buffer | undefined;
    if (method !== 'GET' && method !== 'HEAD') {
      try {
        bodyBytes = await readIncomingBody(nodeReq);
      } catch (err) {
        const isTooLarge =
          err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE';
        await sendWebResponse(
          nodeRes,
          NextResponse.json(
            {
              ok: false,
              error: isTooLarge
                ? 'Request payload exceeds 2 MB limit.'
                : 'Failed to read request body.',
            },
            { status: isTooLarge ? 413 : 400 }
          ),
          originHeader,
          allowedOrigins,
          isPublicTrackingEndpoint
        );
        return;
      }
    }

    try {
      const nextReq = new NextRequest(reqUrl.toString(), {
        method,
        headers: webHeaders,
        body:
          bodyBytes && bodyBytes.length > 0
            ? new Uint8Array(bodyBytes)
            : undefined,
      });

      const webRes = await runInsideSeparatedBackendContext(() =>
        handler(nextReq)
      );
      await sendWebResponse(
        nodeRes,
        method === 'HEAD'
          ? new NextResponse(null, { status: webRes.status, headers: webRes.headers })
          : webRes,
        originHeader,
        allowedOrigins,
        isPublicTrackingEndpoint
      );
    } catch {
      await sendWebResponse(
        nodeRes,
        NextResponse.json(
          { ok: false, error: 'Internal backend service error.' },
          { status: 500 }
        ),
        originHeader,
        allowedOrigins,
        isPublicTrackingEndpoint
      );
    }
  });
}

// Start listener when invoked directly as entrypoint (never auto-bind during unit test imports)
const isDirectCliEntry =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv.some((arg) => arg.endsWith('server.ts') || arg.endsWith('server.js'));

if (isDirectCliEntry) {
  const port = Number(process.env.BACKEND_PORT || process.env.PORT || 4000);
  const host = (process.env.BACKEND_HOST || process.env.HOST || '0.0.0.0').trim();
  const server = createCrosXBackendServer();

  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  server.listen(port, host, () => {
    console.log(
      `[CrosX Separated Backend] Listening on http://${host}:${port} (10 existing API routes mounted cleanly)`
    );
  });

  const shutdown = () => {
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5_000).unref();
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
