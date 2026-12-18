import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  ApiKeyConfigurationError,
  BackendDatabaseFetchError,
  buildSnapshotFromStore,
  getBackendStateSnapshot,
  applyBackendStoreAction,
  processTrackingClickIngestion,
  processTrackingSubmissionIntake,
  processTrackingPostbackIngestion,
  processReferralRegistration,
  resolveTrackingRequestMetadata,
  verifyProvisionedApiKey,
} from '@/lib/backend-tracking-engine';
import {
  SessionConfigurationError,
  verifyRequestSession,
} from '@/lib/session-server';
import {
  roleHasPermission,
  type AdminPermissionKey,
  type AdminRoleCode,
} from '@/lib/auth-rbac';
import {
  buildRateLimitResponseHeaders,
  enforceUpstashDistributedRateLimit,
  inspectPayloadForMaliciousPatterns,
} from '@/lib/security-shield';
import { UpstashConfigurationError } from '@/lib/upstash-redis';
import { isSameOriginMutationRequest } from '@/lib/edge-security';
import { maskWebhookSecret } from '@/lib/webhook-dispatcher';
import type { TrackingMethod } from '@/lib/crosx-logic';
import {
  getConfiguredAllowedOrigins,
  maybeProxyToSeparatedBackend,
  verifyTrustedInternalProxyHeader,
} from '@/lib/backend-proxy';

export const runtime = 'nodejs';
export const maxDuration = 30;

const BackendStateMutationSchema = z.object({
  action: z.string().trim().min(1).max(64),
  payload: z.record(z.string(), z.unknown()).optional(),
});

const PUBLIC_TRACKING_ACTIONS = new Set([
  'record_click',
  'submit_lead',
  'register_referral',
  'ingest_postback',
]);

const SUPER_ADMIN_ONLY_ACTIONS = new Set([
  'reset_store',
  'clear_database_records',
  'create_api_key',
  'register_api_key',
  'revoke_api_key',
  'update_settings',
  'payments',
  'add_payment',
  'create_payment',
  'update_payment',
  'add_billing',
  'update_billing_status',
]);

const ACTION_ACCESS_POLICY: Record<
  string,
  { permission: AdminPermissionKey; apiKeyScope: string }
> = {
  add_campaign: { permission: 'campaigns:write', apiKeyScope: 'campaigns:write' },
  update_campaign: { permission: 'campaigns:write', apiKeyScope: 'campaigns:write' },
  update_campaign_status: { permission: 'campaigns:write', apiKeyScope: 'campaigns:write' },
  delete_campaign: { permission: 'campaigns:write', apiKeyScope: 'campaigns:write' },
  add_referral: { permission: 'referrals:write', apiKeyScope: 'referrals:write' },
  update_referral_status: { permission: 'referrals:write', apiKeyScope: 'referrals:write' },
  delete_referral: { permission: 'referrals:write', apiKeyScope: 'referrals:write' },
  add_tracker: { permission: 'tracker:write', apiKeyScope: 'tracker:write' },
  update_tracker_status: { permission: 'tracker:write', apiKeyScope: 'tracker:write' },
  delete_tracker: { permission: 'tracker:write', apiKeyScope: 'tracker:write' },
  record_tracker_open: { permission: 'tracker:write', apiKeyScope: 'tracker:write' },
  update_submission_status: { permission: 'submissions:write', apiKeyScope: 'submissions:write' },
  delete_submission: { permission: 'submissions:write', apiKeyScope: 'submissions:write' },
  update_conversion_status: { permission: 'conversions:write', apiKeyScope: 'conversions:write' },
  delete_conversion: { permission: 'conversions:write', apiKeyScope: 'conversions:write' },
  import_crm_conversions: { permission: 'conversions:write', apiKeyScope: 'conversions:write' },
  update_postback_config: { permission: 'postback:manage', apiKeyScope: 'postbacks:trigger' },
  add_outbound_webhook: { permission: 'postback:manage', apiKeyScope: 'postbacks:trigger' },
  update_outbound_webhook: { permission: 'postback:manage', apiKeyScope: 'postbacks:trigger' },
  toggle_outbound_webhook: { permission: 'postback:manage', apiKeyScope: 'postbacks:trigger' },
  delete_outbound_webhook: { permission: 'postback:manage', apiKeyScope: 'postbacks:trigger' },
  rotate_webhook_secret: { permission: 'postback:manage', apiKeyScope: 'postbacks:trigger' },
  test_outbound_webhook: { permission: 'postback:manage', apiKeyScope: 'postbacks:trigger' },
  retry_webhook_delivery: { permission: 'postback:manage', apiKeyScope: 'postbacks:trigger' },
  add_ip_whitelist: { permission: 'postback:manage', apiKeyScope: 'postbacks:trigger' },
  toggle_ip_status: { permission: 'postback:manage', apiKeyScope: 'postbacks:trigger' },
  delete_ip_whitelist: { permission: 'postback:manage', apiKeyScope: 'postbacks:trigger' },
  add_template: { permission: 'templates:manage', apiKeyScope: 'templates:write' },
  update_template: { permission: 'templates:manage', apiKeyScope: 'templates:write' },
  delete_template: { permission: 'templates:manage', apiKeyScope: 'templates:write' },
};

function verifyMutationOriginOrHeader(req: NextRequest): boolean {
  return isSameOriginMutationRequest({
    origin: req.headers.get('origin'),
    referer: req.headers.get('referer'),
    host: req.headers.get('host'),
    forwardedHost: req.headers.get('x-forwarded-host'),
    trustedProxy: verifyTrustedInternalProxyHeader(req.headers),
    allowedOrigins: getConfiguredAllowedOrigins(),
    requestedWith: req.headers.get('x-requested-with'),
    hasBearerOrApiKey: Boolean(
      req.headers.get('authorization') || req.headers.get('x-api-key')
    ),
    hasSessionHeader: Boolean(
      req.headers.get('x-crosx-session') ||
        req.headers.get('x-crosx-session-token')
    ),
  });
}

function sanitizeSnapshotForRole(
  snapshot: Awaited<ReturnType<typeof getBackendStateSnapshot>>,
  roleCode?: AdminRoleCode | null
) {
  const isSuperAdmin = roleCode === 'super_admin';
  return {
    ...snapshot,
    apiKeys: snapshot.apiKeys.map((key) => {
      const sanitized: Record<string, unknown> = {
        id: key.id,
        name: key.name,
        environment: key.environment,
        scopes: key.scopes,
        status: key.status,
        createdAt: key.createdAt,
        lastUsed: key.lastUsed,
        maskedKey: isSuperAdmin ? key.maskedKey : '••••••••••••••••',
      };
      if (isSuperAdmin) {
        sanitized.prefix = key.prefix;
      }
      return sanitized;
    }),
    outboundWebhooks: (snapshot.outboundWebhooks || []).map((wh) => ({
      ...wh,
      signingSecret: maskWebhookSecret(wh.signingSecret),
    })),
  };
}

export async function GET(req: NextRequest) {
  const proxied = await maybeProxyToSeparatedBackend(req);
  if (proxied) return proxied;

  try {
    const session = await verifyRequestSession(req);
    if (!session) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Unauthorized: Active administrator session required.',
        },
        { status: 401 }
      );
    }

    const rawSnapshot = await getBackendStateSnapshot();
    const snapshot = sanitizeSnapshotForRole(rawSnapshot, session.roleCode);
    return NextResponse.json(
      {
        ok: true,
        timestampUtc: new Date().toISOString(),
        snapshot,
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
          Pragma: 'no-cache',
          Expires: '0',
        },
      }
    );
  } catch (err) {
    if (
      err instanceof BackendDatabaseFetchError ||
      err instanceof UpstashConfigurationError ||
      err instanceof SessionConfigurationError ||
      err instanceof ApiKeyConfigurationError
    ) {
      return NextResponse.json(
        { ok: false, error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      {
        ok: false,
        error: 'Failed to load backend operational state.',
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const proxied = await maybeProxyToSeparatedBackend(req);
  if (proxied) return proxied;

  try {
    if (!verifyMutationOriginOrHeader(req)) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Cross-origin state mutation blocked by strict Origin CSRF guard.',
        },
        { status: 403 }
      );
    }

    const rawBody = await req.json();
    const parsed = BackendStateMutationSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error: parsed.error.issues.map((i) => i.message).join(' '),
        },
        { status: 400 }
      );
    }

    const { action, payload = {} } = parsed.data;
    const meta = resolveTrackingRequestMetadata(req);

    const rateLimitBucket =
      action === 'record_click'
        ? 'tracking_click'
        : action === 'submit_lead'
          ? 'tracking_submission'
          : action === 'register_referral'
            ? 'tracking_referral'
            : action === 'ingest_postback'
              ? 'postback_ingest'
              : 'admin_mutation';

    const rl = await enforceUpstashDistributedRateLimit(
      meta.ip,
      rateLimitBucket
    );
    const rlHeaders = buildRateLimitResponseHeaders(rl);
    if (!rl.allowed) {
      return NextResponse.json(
        { ok: false, error: rl.reason },
        { status: 429, headers: rlHeaders }
      );
    }

    const wafCheck = inspectPayloadForMaliciousPatterns(rawBody, 'stateMutation');
    if (!wafCheck.safe) {
      return NextResponse.json(
        {
          ok: false,
          error: wafCheck.reason,
          threatCategory: wafCheck.threatCategory,
        },
        { status: 403, headers: rlHeaders }
      );
    }

    if (PUBLIC_TRACKING_ACTIONS.has(action)) {
      const optionalSession = await verifyRequestSession(req);

      if (action === 'record_click') {
        const result = await processTrackingClickIngestion({
          campaignId: String(payload.campaignId || ''),
          offerId: payload.offerId ? String(payload.offerId) : undefined,
          clickId: payload.clickId ? String(payload.clickId) : undefined,
          upiId: payload.upiId ? String(payload.upiId) : undefined,
          subId: payload.subId ? String(payload.subId) : undefined,
          source: payload.source ? String(payload.source) : undefined,
          ip:
            optionalSession && (payload.ipAddress || payload.ip)
              ? String(payload.ipAddress || payload.ip)
              : meta.ip,
          userAgent: meta.userAgent,
          country: payload.country ? String(payload.country) : meta.country,
        });
        return NextResponse.json(
          {
            ok: result.ok,
            result,
            ...(optionalSession
              ? {
                  snapshot: sanitizeSnapshotForRole(
                    await getBackendStateSnapshot(),
                    optionalSession.roleCode
                  ),
                }
              : {}),
          },
          { status: result.statusCode, headers: rlHeaders }
        );
      }

      if (action === 'submit_lead') {
        const result = await processTrackingSubmissionIntake({
          campaignId: String(payload.campaignId || ''),
          templateId: payload.templateId ? String(payload.templateId) : undefined,
          userName: payload.userName ? String(payload.userName) : undefined,
          leadEmail: payload.leadEmail ? String(payload.leadEmail) : undefined,
          mobileNumber: payload.mobileNumber
            ? String(payload.mobileNumber)
            : undefined,
          upiId: payload.upiId ? String(payload.upiId) : undefined,
          subId: payload.subId ? String(payload.subId) : undefined,
          clickId: payload.clickId ? String(payload.clickId) : undefined,
          referralId: payload.referralId ? String(payload.referralId) : undefined,
          userData: payload.userData as
            | Record<string, string | number | boolean>
            | undefined,
          ipAddress:
            optionalSession && payload.ipAddress
              ? String(payload.ipAddress)
              : meta.ip,
          userAgent: meta.userAgent,
        });
        return NextResponse.json(
          {
            ok: result.ok,
            result,
            ...(optionalSession
              ? {
                  snapshot: sanitizeSnapshotForRole(
                    await getBackendStateSnapshot(),
                    optionalSession.roleCode
                  ),
                }
              : {}),
          },
          { status: result.statusCode, headers: rlHeaders }
        );
      }

      if (action === 'register_referral') {
        const result = await processReferralRegistration({
          campaignId: String(payload.campaignId || ''),
          referrerUpi: String(payload.referrerUpi || ''),
          referredUpi: String(payload.referredUpi || ''),
          referredUser: payload.referredUser
            ? String(payload.referredUser)
            : undefined,
          referredEmail: payload.referredEmail
            ? String(payload.referredEmail)
            : undefined,
          referrerUser: payload.referrerUser
            ? String(payload.referrerUser)
            : undefined,
          referrerEmail: payload.referrerEmail
            ? String(payload.referrerEmail)
            : undefined,
          referralCode: payload.referralCode
            ? String(payload.referralCode)
            : undefined,
          userPayoutInr:
            payload.userPayoutInr !== undefined
              ? Number(payload.userPayoutInr)
              : undefined,
          referrerPayoutInr:
            payload.referrerPayoutInr !== undefined
              ? Number(payload.referrerPayoutInr)
              : undefined,
        });
        return NextResponse.json(
          {
            ok: result.ok,
            result,
            ...(optionalSession
              ? {
                  snapshot: sanitizeSnapshotForRole(
                    await getBackendStateSnapshot(),
                    optionalSession.roleCode
                  ),
                }
              : {}),
          },
          { status: result.statusCode, headers: rlHeaders }
        );
      }

      if (action === 'ingest_postback') {
        const result = await processTrackingPostbackIngestion({
          protocol:
            ((payload.method || payload.protocol) as TrackingMethod) || 'S2S',
          mode: (payload.mode as 'simulation' | 'production') || 'production',
          clickId: payload.clickId ? String(payload.clickId) : undefined,
          offerId: payload.offerId ? String(payload.offerId) : undefined,
          campaignId: payload.campaignId ? String(payload.campaignId) : undefined,
          event: payload.event ? String(payload.event) : undefined,
          payout:
            payload.payout !== undefined ? Number(payload.payout) : undefined,
          status: payload.status as
            | 'approved'
            | 'pending'
            | 'rejected'
            | undefined,
          txId:
            payload.txId || payload.txnId
              ? String(payload.txId || payload.txnId)
              : undefined,
          upiId: payload.upiId ? String(payload.upiId) : undefined,
          subId: payload.subId ? String(payload.subId) : undefined,
          source: payload.source ? String(payload.source) : undefined,
          deviceId: payload.deviceId ? String(payload.deviceId) : undefined,
          gaid: payload.gaid ? String(payload.gaid) : undefined,
          offerCode: payload.offerCode ? String(payload.offerCode) : undefined,
          callbackUrl: payload.callbackUrl
            ? String(payload.callbackUrl)
            : undefined,
          ip:
            optionalSession && payload.sourceIp
              ? String(payload.sourceIp)
              : meta.ip,
          clientIp:
            payload.clientIp || payload.ip
              ? String(payload.clientIp || payload.ip)
              : undefined,
          timestamp:
            typeof payload.timestamp === 'string' ||
            typeof payload.timestamp === 'number'
              ? payload.timestamp
              : undefined,
          providedSignature:
            typeof payload.signature === 'string'
              ? payload.signature
              : typeof payload.sig === 'string'
                ? payload.sig
                : undefined,
          enforceIpWhitelist:
            payload.enforceIpWhitelist === true
              ? true
              : payload.enforceIpWhitelist === false && optionalSession
                ? false
                : undefined,
        });
        return NextResponse.json(
          {
            ok: result.ok,
            result,
            ...(optionalSession
              ? {
                  snapshot: sanitizeSnapshotForRole(
                    await getBackendStateSnapshot(),
                    optionalSession.roleCode
                  ),
                }
              : {}),
          },
          { status: result.statusCode, headers: rlHeaders }
        );
      }
    }

    const session = await verifyRequestSession(req);
    const apiKeyHeader =
      req.headers.get('authorization') || req.headers.get('x-api-key');

    if (SUPER_ADMIN_ONLY_ACTIONS.has(action)) {
      if (!session) {
        return NextResponse.json(
          {
            ok: false,
            error: `Unauthorized: Active Super Admin session required for action '${action}'.`,
          },
          { status: 401, headers: rlHeaders }
        );
      }
      if (session.roleCode !== 'super_admin') {
        return NextResponse.json(
          {
            ok: false,
            error: `Forbidden: Super Admin role required for action '${action}'.`,
          },
          { status: 403, headers: rlHeaders }
        );
      }
    }

    const accessPolicy = ACTION_ACCESS_POLICY[action];
    let actor = '';

    if (session) {
      if (!SUPER_ADMIN_ONLY_ACTIONS.has(action)) {
        if (!accessPolicy) {
          if (session.roleCode !== 'super_admin') {
            return NextResponse.json(
              {
                ok: false,
                error: `Forbidden: Super Admin role required for action '${action}'.`,
              },
              { status: 403, headers: rlHeaders }
            );
          }
        } else if (!roleHasPermission(session.roleCode, accessPolicy.permission)) {
          return NextResponse.json(
            {
              ok: false,
              error: `Forbidden: Role '${session.roleCode}' lacks required '${accessPolicy.permission}' permission for action '${action}'.`,
            },
            { status: 403, headers: rlHeaders }
          );
        }
      }
      actor = `${session.fullName} (${session.roleDisplayName})`;
    } else if (apiKeyHeader) {
      if (!accessPolicy) {
        return NextResponse.json(
          {
            ok: false,
            error: `Forbidden: Action '${action}' requires an authenticated Super Admin session.`,
          },
          { status: 403, headers: rlHeaders }
        );
      }
      const baseVerify = await verifyProvisionedApiKey(apiKeyHeader);
      if (!baseVerify.valid || !baseVerify.keyRecord) {
        return NextResponse.json(
          {
            ok: false,
            error: baseVerify.error || 'Unauthorized API key.',
          },
          { status: 401, headers: rlHeaders }
        );
      }
      const scopedVerify = await verifyProvisionedApiKey(
        apiKeyHeader,
        accessPolicy.apiKeyScope
      );
      if (!scopedVerify.valid || !scopedVerify.keyRecord) {
        return NextResponse.json(
          {
            ok: false,
            error:
              scopedVerify.error ||
              `Forbidden: API key lacks required scope '${accessPolicy.apiKeyScope}'.`,
          },
          { status: 403, headers: rlHeaders }
        );
      }
      actor = `API Key (${scopedVerify.keyRecord.name})`;
    } else {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Unauthorized: Active administrator session or scoped API key required.',
        },
        { status: 401, headers: rlHeaders }
      );
    }

    const mutationResult = await applyBackendStoreAction(action, payload, actor);
    const rawSnapshot = mutationResult.store
      ? buildSnapshotFromStore(mutationResult.store)
      : await getBackendStateSnapshot();
    return NextResponse.json(
      {
        ok: mutationResult.ok,
        message: mutationResult.message,
        data: mutationResult.data,
        snapshot: sanitizeSnapshotForRole(rawSnapshot, session?.roleCode),
      },
      { status: mutationResult.statusCode, headers: rlHeaders }
    );
  } catch (err) {
    if (
      err instanceof UpstashConfigurationError ||
      err instanceof SessionConfigurationError ||
      err instanceof ApiKeyConfigurationError
    ) {
      return NextResponse.json(
        { ok: false, error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      {
        ok: false,
        error: 'Failed to process backend state mutation.',
      },
      { status: 400 }
    );
  }
}
