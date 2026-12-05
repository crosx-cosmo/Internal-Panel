import { NextRequest, NextResponse } from 'next/server';
import { verifyRequestSession } from '@/lib/session-server';
import {
  SUPABASE_RELATIONAL_SCHEMA_CATALOG,
  roleHasPermission,
  type AdminPermissionKey,
} from '@/lib/auth-rbac';
import {
  getSupabaseRuntimeTelemetry,
  getSupabaseServerClient,
} from '@/lib/supabase';
import {
  ALLOWED_SUPABASE_SYNC_TABLES,
  inspectPayloadForMaliciousPatterns,
} from '@/lib/security-shield';

/**
 * Server-side Supabase synchronization & diagnostics endpoint.
 * Enforces server-side RBAC session verification before returning schema diagnostics or syncing records.
 */
export async function GET(req: NextRequest) {
  const session = verifyRequestSession(req);

  if (!session) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Unauthorized: Active administrator session required.',
      },
      { status: 401 }
    );
  }

  const telemetry = getSupabaseRuntimeTelemetry();
  const supabase = getSupabaseServerClient();

  let liveDatabasePingMs: number | null = null;
  let liveCampaignRowCount: number | null = null;
  let connectionHealthy = true;
  let statusNote =
    'Running on Provisioned Operational Vault (Supabase PostgreSQL schema & RLS ready in /crosx_supabase_setup.sql)';

  if (supabase && telemetry.configured) {
    const start = Date.now();
    try {
      const { count, error } = await supabase
        .from('campaigns')
        .select('*', { count: 'exact', head: true });
      liveDatabasePingMs = Date.now() - start;
      if (!error) {
        liveCampaignRowCount = count ?? 0;
        statusNote = `Connected to Live Supabase PostgreSQL (${telemetry.projectUrlMasked})`;
      } else {
        statusNote = `Supabase reachable (${liveDatabasePingMs}ms) — execute /crosx_supabase_setup.sql in SQL Editor to initialize tables (${error.message})`;
      }
    } catch (err) {
      connectionHealthy = false;
      statusNote =
        err instanceof Error
          ? `Supabase connection error: ${err.message}`
          : 'Unable to reach Supabase instance';
    }
  }

  return NextResponse.json({
    ok: true,
    telemetry,
    connectionHealthy,
    liveDatabasePingMs,
    liveCampaignRowCount,
    statusNote,
    totalRelationalTables: SUPABASE_RELATIONAL_SCHEMA_CATALOG.length,
    catalog: SUPABASE_RELATIONAL_SCHEMA_CATALOG,
  });
}

export async function POST(req: NextRequest) {
  const session = verifyRequestSession(req);

  if (!session) {
    return NextResponse.json(
      {
        ok: false,
        error: 'Unauthorized: Active administrator session required.',
      },
      { status: 401 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const requiredPermission = body.requiredPermission as
    | AdminPermissionKey
    | undefined;

  if (
    requiredPermission &&
    !roleHasPermission(session.roleCode, requiredPermission)
  ) {
    return NextResponse.json(
      {
        ok: false,
        error: `RBAC Authorization Denied: Role '${session.roleDisplayName}' lacks required permission '${requiredPermission}'.`,
      },
      { status: 403 }
    );
  }

  const wafCheck = inspectPayloadForMaliciousPatterns(body, 'supabaseSyncBody');
  if (!wafCheck.safe) {
    return NextResponse.json(
      {
        ok: false,
        error: wafCheck.reason,
        securityShield: 'WAF_BLOCKED',
      },
      { status: 403 }
    );
  }

  const supabase = getSupabaseServerClient();
  const telemetry = getSupabaseRuntimeTelemetry();

  if (supabase && telemetry.configured && body.table && body.payload) {
    const requestedTable = String(body.table).trim();
    if (!ALLOWED_SUPABASE_SYNC_TABLES.has(requestedTable)) {
      return NextResponse.json(
        {
          ok: false,
          error: `Table '${requestedTable}' is not in the authorized Supabase relational schema allowlist.`,
        },
        { status: 403 }
      );
    }
    try {
      const { data, error } = await supabase
        .from(requestedTable)
        .upsert(body.payload)
        .select();

      if (error) {
        if (
          error.message.includes('Could not find the table') ||
          error.message.includes('relation')
        ) {
          return NextResponse.json({
            ok: true,
            mode: 'live_supabase_pending_sql_schema',
            note: 'Run /crosx_supabase_setup.sql in Supabase SQL Editor to persist relational rows.',
          });
        }
        return NextResponse.json(
          {
            ok: false,
            mode: 'live_supabase_postgres',
            error: error.message,
          },
          { status: 400 }
        );
      }

      return NextResponse.json({
        ok: true,
        mode: 'live_supabase_postgres',
        data,
      });
    } catch (err) {
      return NextResponse.json(
        {
          ok: false,
          mode: 'live_supabase_postgres',
          error:
            err instanceof Error
              ? err.message
              : 'Database mutation failed.',
        },
        { status: 500 }
      );
    }
  }

  return NextResponse.json({
    ok: true,
    mode: 'provisioned_operational_vault',
    verifiedByRole: session.roleCode,
    timestamp: new Date().toISOString(),
  });
}
