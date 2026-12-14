import { NextRequest, NextResponse } from 'next/server';
import {
  ZERO_SEO_ROBOTS_HEADER,
  isBlockedExploitProbePath,
  isMaliciousScannerUserAgent,
  isSameOriginMutationRequest,
  isSearchEngineOrAiCrawlerUserAgent,
} from '@/lib/edge-security';

const STRICT_ORIGIN_API_PREFIXES = [
  '/api/auth',
  '/api/earning/payments',
  '/api/gemini',
  '/api/partners/onboard',
  '/api/webhooks/dispatch',
];

const NO_STORE_PATH_PREFIXES = ['/api/', '/admin', '/login', '/reset-password'];

function applyPerimeterHeaders(
  response: NextResponse,
  pathname: string
): NextResponse {
  response.headers.set('X-Robots-Tag', ZERO_SEO_ROBOTS_HEADER);
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Referrer-Policy', 'no-referrer');
  response.headers.set('X-Permitted-Cross-Domain-Policies', 'none');

  if (NO_STORE_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix))) {
    response.headers.set(
      'Cache-Control',
      'no-store, no-cache, must-revalidate, private'
    );
    response.headers.set('Pragma', 'no-cache');
  }

  return response;
}

export function middleware(req: NextRequest) {
  const pathname = req.nextUrl.pathname;
  const userAgent = req.headers.get('user-agent') || '';

  // 1. Drop vulnerability probes, dotfile scans, SQL/backup leaks, and path traversal immediately
  if (isBlockedExploitProbePath(pathname)) {
    return applyPerimeterHeaders(
      new NextResponse('Not Found', { status: 404 }),
      pathname
    );
  }

  // 2. Block offensive penetration & brute-force scanner User-Agents
  if (isMaliciousScannerUserAgent(userAgent)) {
    return applyPerimeterHeaders(
      new NextResponse('Forbidden', { status: 403 }),
      pathname
    );
  }

  // 3. Enforce Zero-SEO: allow crawlers to fetch /robots.txt (Disallow: /), block indexing attempts elsewhere
  if (
    pathname !== '/robots.txt' &&
    isSearchEngineOrAiCrawlerUserAgent(userAgent)
  ) {
    return applyPerimeterHeaders(
      new NextResponse('Indexing Disabled', { status: 403 }),
      pathname
    );
  }

  // 4. Enforce strict same-origin CSRF check on cookie-authenticated internal API mutations
  const method = req.method.toUpperCase();
  if (
    (method === 'POST' ||
      method === 'PUT' ||
      method === 'PATCH' ||
      method === 'DELETE') &&
    STRICT_ORIGIN_API_PREFIXES.some((prefix) => pathname.startsWith(prefix))
  ) {
    const allowedOrigin = isSameOriginMutationRequest({
      origin: req.headers.get('origin'),
      referer: req.headers.get('referer'),
      host: req.headers.get('host'),
      forwardedHost: req.headers.get('x-forwarded-host'),
      requestedWith: req.headers.get('x-requested-with'),
      hasBearerOrApiKey: Boolean(
        req.headers.get('authorization') || req.headers.get('x-api-key')
      ),
      hasSessionHeader: Boolean(
        req.headers.get('x-crosx-session') ||
          req.headers.get('x-crosx-session-token')
      ),
    });

    if (!allowedOrigin) {
      return applyPerimeterHeaders(
        NextResponse.json(
          {
            ok: false,
            error: 'Cross-origin mutation rejected by origin verification.',
          },
          { status: 403 }
        ),
        pathname
      );
    }
  }

  return applyPerimeterHeaders(NextResponse.next(), pathname);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
