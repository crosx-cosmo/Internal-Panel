import { NextRequest, NextResponse } from 'next/server';
import { verifyRequestSession, recordAudit } from '@/lib/session-server';
import {
  resolveProxyAwareClientIp,
  verifySessionViaSeparatedBackend,
} from '@/lib/backend-proxy';
import { buildBackendOnlyArchive } from '@/lib/backend-bundle';
import {
  buildRateLimitResponseHeaders,
  enforceUpstashDistributedRateLimit,
} from '@/lib/security-shield';
import { UpstashConfigurationError } from '@/lib/upstash-redis';

export const runtime = 'nodejs';
export const maxDuration = 30;

export async function GET(req: NextRequest) {
  try {
    const clientIp = resolveProxyAwareClientIp(req).ip || '0.0.0.0';
    const rl = await enforceUpstashDistributedRateLimit(
      clientIp,
      'admin_mutation'
    );
    const rlHeaders = buildRateLimitResponseHeaders(rl);
    if (!rl.allowed) {
      return NextResponse.json(
        { ok: false, error: rl.reason },
        { status: 429, headers: rlHeaders }
      );
    }

    const session =
      (await verifyRequestSession(req).catch(() => null)) ??
      (await verifySessionViaSeparatedBackend(req));
    if (!session) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Unauthorized: Super Admin session required to export backend bundle.',
        },
        { status: 401, headers: rlHeaders }
      );
    }

    if (session.roleCode !== 'super_admin') {
      return NextResponse.json(
        {
          ok: false,
          error: 'Forbidden: Only Super Admin can download the standalone backend package.',
        },
        { status: 403, headers: rlHeaders }
      );
    }

    const bundle = buildBackendOnlyArchive(process.cwd());

    await recordAudit(
      session.email,
      session.roleCode,
      'security',
      `Exported standalone Azure VM Node.js backend package (${bundle.fileCount} files, ${bundle.includedRoutes} routes, ${bundle.archiveSizeBytes} bytes)`,
      'system_settings',
      clientIp
    );

    const downloadDate = new Date().toISOString().slice(0, 10);
    const responseBody = new Uint8Array(bundle.zipBuffer);

    return new NextResponse(responseBody, {
      status: 200,
      headers: {
        ...rlHeaders,
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="crosx-backend-azure-${downloadDate}.zip"`,
        'Content-Length': String(bundle.archiveSizeBytes),
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-store, no-cache, must-revalidate, private',
      },
    });
  } catch (err) {
    if (err instanceof UpstashConfigurationError) {
      return NextResponse.json(
        { ok: false, error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Failed to generate standalone backend ZIP archive.',
      },
      { status: 500 }
    );
  }
}
