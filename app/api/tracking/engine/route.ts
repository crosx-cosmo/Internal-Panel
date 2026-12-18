import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  loadBackendStoreFromSupabase,
  resolveTrackingRequestMetadata,
  processTrackingClickIngestion,
  processTrackingSubmissionIntake,
  processTrackingPostbackIngestion,
  processReferralRegistration,
  evaluateServerSideTrackerStatus,
  verifyPostbackIpWhitelist,
  verifyProvisionedApiKey,
} from '@/lib/backend-tracking-engine';
import { verifyRequestSession } from '@/lib/session-server';
import { isSafeExternalRedirectUrl } from '@/lib/edge-security';
import {
  buildRateLimitResponseHeaders,
  enforceUpstashDistributedRateLimit,
  inspectPayloadForMaliciousPatterns,
} from '@/lib/security-shield';
import { UpstashConfigurationError } from '@/lib/upstash-redis';
import { maybeProxyToSeparatedBackend } from '@/lib/backend-proxy';
import {
  parseOptionalPayoutParam,
  normalizePostbackStatusAlias,
  type TrackingMethod,
} from '@/lib/crosx-logic';

export const runtime = 'nodejs';
export const maxDuration = 30;

const TRANSPARENT_1X1_GIF = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64'
);

const PUBLIC_POSTBACK_CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, X-CrosX-Signature',
  'Access-Control-Max-Age': '86400',
};

export async function OPTIONS(req: NextRequest) {
  const proxied = await maybeProxyToSeparatedBackend(req);
  if (proxied) return proxied;

  return new NextResponse(null, {
    status: 204,
    headers: PUBLIC_POSTBACK_CORS_HEADERS,
  });
}

const TrackingPostBodySchema = z
  .object({
    action: z.string().trim().max(64).optional(),
    mode: z.enum(['simulation', 'production', 'campaign', 'referral']).optional(),
    method: z.string().trim().max(32).optional(),
    protocol: z.string().trim().max(32).optional(),
    campaignId: z.string().trim().max(128).optional(),
    campaign_id: z.string().trim().max(128).optional(),
    offerId: z.string().trim().max(128).optional(),
    offer_id: z.string().trim().max(128).optional(),
    camp_id: z.string().trim().max(128).optional(),
    campId: z.string().trim().max(128).optional(),
    clickId: z.string().trim().max(128).optional(),
    click_id: z.string().trim().max(128).optional(),
    clickid: z.string().trim().max(128).optional(),
    aff_click_id: z.string().trim().max(128).optional(),
    c: z.string().trim().max(128).optional(),
    upiId: z.string().trim().max(128).optional(),
    upi_id: z.string().trim().max(128).optional(),
    subId: z.string().trim().max(128).optional(),
    sub_id: z.string().trim().max(128).optional(),
    subid: z.string().trim().max(128).optional(),
    aff_sub: z.string().trim().max(128).optional(),
    p1: z.string().trim().max(128).optional(),
    x: z.string().trim().max(128).optional(),
    sub1: z.string().trim().max(128).optional(),
    source: z.string().trim().max(128).optional(),
    event: z.string().trim().max(128).optional(),
    event_type: z.string().trim().max(128).optional(),
    event_name: z.string().trim().max(128).optional(),
    event_token: z.string().trim().max(128).optional(),
    event_id: z.string().trim().max(128).optional(),
    goal: z.string().trim().max(128).optional(),
    goal_name: z.string().trim().max(128).optional(),
    goal_id: z.string().trim().max(128).optional(),
    payout: z.union([z.number(), z.string()]).optional(),
    status: z.union([z.string().trim().max(48), z.number()]).optional(),
    txId: z.string().trim().max(128).optional(),
    txnId: z.string().trim().max(128).optional(),
    txn_id: z.string().trim().max(128).optional(),
    tx_id: z.string().trim().max(128).optional(),
    transaction_id: z.string().trim().max(128).optional(),
    txid: z.string().trim().max(128).optional(),
    txnid: z.string().trim().max(128).optional(),
    offerCode: z.string().trim().max(128).optional(),
    offer_code: z.string().trim().max(128).optional(),
    callbackUrl: z.string().trim().max(512).optional(),
    callback_url: z.string().trim().max(512).optional(),
    sourceIp: z.string().trim().max(64).optional(),
    clientIp: z.string().trim().max(64).optional(),
    client_ip: z.string().trim().max(64).optional(),
    click_ip: z.string().trim().max(64).optional(),
    ip: z.string().trim().max(64).optional(),
    ipAddress: z.string().trim().max(64).optional(),
    timestamp: z.union([z.string(), z.number()]).optional(),
    ts: z.union([z.string(), z.number()]).optional(),
    conversion_time: z.union([z.string(), z.number()]).optional(),
    conv_time: z.union([z.string(), z.number()]).optional(),
    event_time: z.union([z.string(), z.number()]).optional(),
    time: z.union([z.string(), z.number()]).optional(),
    datetime: z.union([z.string(), z.number()]).optional(),
    country: z.string().trim().max(16).optional(),
    enforceIpWhitelist: z.boolean().optional(),
    signature: z.string().trim().max(256).optional(),
    sig: z.string().trim().max(256).optional(),
    secret: z.string().trim().max(256).optional(),
    token: z.string().trim().max(256).optional(),
    deviceId: z.string().trim().max(128).optional(),
    device_id: z.string().trim().max(128).optional(),
    gaid: z.string().trim().max(128).optional(),
    templateId: z.string().trim().max(128).optional(),
    userName: z.string().trim().max(160).optional(),
    leadEmail: z.string().trim().max(254).optional(),
    mobileNumber: z.string().trim().max(32).optional(),
    mobile_number: z.string().trim().max(32).optional(),
    userData: z
      .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
      .optional(),
    referrerUpi: z.string().trim().max(128).optional(),
    referrer_upi: z.string().trim().max(128).optional(),
    referredUpi: z.string().trim().max(128).optional(),
    referred_upi: z.string().trim().max(128).optional(),
    referredUser: z.string().trim().max(160).optional(),
    referredEmail: z.string().trim().max(254).optional(),
    referrerUser: z.string().trim().max(160).optional(),
    referrerEmail: z.string().trim().max(254).optional(),
    referrerName: z.string().trim().max(160).optional(),
  })
  .passthrough();

function normalizeProtocol(raw: string | null | undefined): TrackingMethod {
  const val = (raw || 'S2S').trim().toLowerCase();
  if (val === 'get' || val === 'get_url') return 'GET';
  if (val === 'pixel' || val === 'browser pixel' || val === 'browser_pixel') {
    return 'Browser Pixel';
  }
  if (val === 'crm' || val === 'crm_webhook') return 'CRM';
  if (val === 'offer code' || val === 'offer_code' || val === 'offercode') {
    return 'Offer Code';
  }
  return 'S2S';
}

export async function GET(req: NextRequest) {
  const proxied = await maybeProxyToSeparatedBackend(req);
  if (proxied) return proxied;

  try {
    const sp = req.nextUrl.searchParams;
    const action = (sp.get('action') || 'postback').trim().toLowerCase();
    const meta = resolveTrackingRequestMetadata(req);

    const bucket =
      action === 'click'
        ? 'tracking_click'
        : action === 'telemetry' || action === 'status'
          ? 'tracker_eval'
          : 'postback_ingest';
    const rl = await enforceUpstashDistributedRateLimit(meta.ip, bucket);
    const rlHeaders = buildRateLimitResponseHeaders(rl);
    const isAuthenticatedAction = action === 'telemetry' || action === 'status';
    const responseHeaders = isAuthenticatedAction
      ? rlHeaders
      : { ...PUBLIC_POSTBACK_CORS_HEADERS, ...rlHeaders };

    if (!rl.allowed) {
      return NextResponse.json(
        {
          ok: false,
          error: rl.reason,
          securityShield: 'RATE_LIMIT_OR_DDOS_QUARANTINE',
        },
        { status: 429, headers: responseHeaders }
      );
    }

    const queryEntries = Object.fromEntries(sp.entries());
    const wafCheck = inspectPayloadForMaliciousPatterns(queryEntries, 'query');
    if (!wafCheck.safe) {
      return NextResponse.json(
        {
          ok: false,
          error: wafCheck.reason,
          threatCategory: wafCheck.threatCategory,
          securityShield: 'WAF_BLOCKED',
        },
        { status: 403, headers: responseHeaders }
      );
    }

    if (action === 'click') {
      const campaignId =
        sp.get('campaign_id') || sp.get('campaignId') || 'CMP-8492';
      const offerId = sp.get('offer_id') || sp.get('offerId') || undefined;
      const upiId = sp.get('upi_id') || sp.get('upiId') || undefined;
      const subId = sp.get('sub_id') || sp.get('subId') || undefined;
      const source = sp.get('source') || undefined;

      const clickResult = await processTrackingClickIngestion({
        campaignId,
        offerId,
        upiId,
        subId,
        source,
        ip: meta.ip,
        userAgent: meta.userAgent,
        country: meta.country,
      });

      if (
        sp.get('redirect') === '1' &&
        clickResult.redirectUrl &&
        isSafeExternalRedirectUrl(clickResult.redirectUrl, true)
      ) {
        return NextResponse.redirect(clickResult.redirectUrl, 302);
      }

      return NextResponse.json(
        {
          ok: clickResult.ok,
          engine: 'CrosX Multi-Protocol Tracking Engine v2.4',
          action: 'click_attribution',
          click: clickResult.click,
          redirectUrl: clickResult.redirectUrl,
          clientContext: meta,
        },
        { status: clickResult.statusCode, headers: responseHeaders }
      );
    }

    if (action === 'pixel') {
      const clickId =
        sp.get('click_id') ||
        sp.get('clickId') ||
        sp.get('c') ||
        `cx_clk_pxl_${Date.now()}`;
      const campaignId =
        sp.get('campaign_id') || sp.get('campaignId') || undefined;
      const offerId = sp.get('offer_id') || sp.get('offerId') || undefined;
      const event =
        sp.get('event') ||
        sp.get('event_type') ||
        sp.get('event_name') ||
        sp.get('event_token') ||
        sp.get('event_id') ||
        sp.get('goal') ||
        sp.get('goal_name') ||
        sp.get('goal_id') ||
        undefined;
      const payout = parseOptionalPayoutParam(sp.get('payout'));
      const txnId =
        sp.get('txn_id') || sp.get('tx_id') || `tx_pxl_${Date.now()}`;
      const upiId = sp.get('upi_id') || sp.get('upiId') || undefined;
      const subId =
        sp.get('sub_id') ||
        sp.get('subId') ||
        sp.get('x') ||
        sp.get('sub1') ||
        undefined;

      await processTrackingPostbackIngestion({
        protocol: 'Browser Pixel',
        mode: 'production',
        clickId,
        offerId,
        campaignId,
        event,
        payout,
        status: 'approved',
        txnId,
        upiId,
        subId,
        source: sp.get('source') || undefined,
        deviceId: sp.get('device_id') || sp.get('deviceId') || undefined,
        gaid: sp.get('gaid') || undefined,
        ip: meta.ip,
        clientIp: sp.get('ip') || sp.get('client_ip') || undefined,
        timestamp:
          sp.get('timestamp') ||
          sp.get('ts') ||
          sp.get('conversion_time') ||
          sp.get('conv_time') ||
          sp.get('event_time') ||
          sp.get('time') ||
          sp.get('datetime') ||
          undefined,
        enforceIpWhitelist: false,
        providedSignature:
          sp.get('sig') ||
          sp.get('signature') ||
          req.headers.get('x-crosx-signature'),
      });

      return new NextResponse(TRANSPARENT_1X1_GIF, {
        status: 200,
        headers: {
          ...responseHeaders,
          'Content-Type': 'image/gif',
          'Cache-Control':
            'no-store, no-cache, must-revalidate, proxy-revalidate',
          'X-CrosX-Tracking-Protocol': 'Browser Pixel',
          'X-CrosX-Click-Id': clickId,
        },
      });
    }

    if (action === 'telemetry' || action === 'status') {
      const session = await verifyRequestSession(req);
      if (!session) {
        const apiKeyHeader =
          req.headers.get('authorization') || req.headers.get('x-api-key');
        const keyCheck = apiKeyHeader
          ? await verifyProvisionedApiKey(apiKeyHeader)
          : { valid: false };
        if (!keyCheck.valid) {
          return NextResponse.json(
            {
              ok: false,
              error:
                'Unauthorized: Administrator session or valid API key required to view engine telemetry.',
            },
            { status: 401, headers: rlHeaders }
          );
        }
      }
      const store = await loadBackendStoreFromSupabase();
      const ipCheck = verifyPostbackIpWhitelist(meta.ip, store.ipWhitelist);
      const nonPostbackProtocols = new Set([
        'CLICK',
        'SUBMISSION',
        'REFERRAL',
        'TRACKER_EVAL',
      ]);
      const postbackDeliveryLogs = store.trackingTelemetryLogs
        .filter((log) => !nonPostbackProtocols.has(log.protocol))
        .slice(0, 50);
      const http200Count = postbackDeliveryLogs.filter(
        (l) => l.statusCode === 200
      ).length;
      const errorCount = postbackDeliveryLogs.filter(
        (l) => l.statusCode !== 200
      ).length;
      const autoTimestampedCount = postbackDeliveryLogs.filter(
        (l) =>
          Boolean(l.timestampAutoFilled) ||
          (l.message || '').includes('[Auto-Timestamped]')
      ).length;
      const advertiserTimestampCount = Math.max(
        0,
        http200Count -
          postbackDeliveryLogs.filter(
            (l) =>
              l.statusCode === 200 &&
              (Boolean(l.timestampAutoFilled) ||
                (l.message || '').includes('[Auto-Timestamped]'))
          ).length
      );
      const avgLatencyMs =
        postbackDeliveryLogs.length > 0
          ? Math.round(
              postbackDeliveryLogs.reduce((acc, l) => acc + (l.latencyMs || 0), 0) /
                postbackDeliveryLogs.length
            )
          : 0;

      return NextResponse.json(
        {
          ok: true,
          engine: 'CrosX Multi-Protocol Tracking Engine v2.4',
          engineBootTimestamp: store.engineBootTimestamp,
          totalProcessedEvents: store.totalProcessedEvents,
          supportedProtocols: [
            'S2S',
            'GET',
            'Browser Pixel',
            'CRM',
            'Offer Code',
          ],
          postbackConfig: store.postbackConfig,
          activeWhitelistRules: store.ipWhitelist.filter(
            (r) => r.status === 'active'
          ).length,
          callerIpContext: {
            maskedIp: meta.maskedIp,
            ipSource: meta.ipSource,
            whitelisted: ipCheck.allowed,
            matchedCidr: ipCheck.matchedCidr,
          },
          recentTelemetryLogs: store.trackingTelemetryLogs.slice(0, 20),
          postbackDeliveryLogs,
          postbackMonitorStats: {
            total: postbackDeliveryLogs.length,
            http200Count,
            errorCount,
            autoTimestampedCount,
            advertiserTimestampCount,
            avgLatencyMs,
          },
          serverTimeUtc: new Date().toISOString(),
        },
        { headers: rlHeaders }
      );
    }

    const protocol = normalizeProtocol(
      sp.get('protocol') || sp.get('method') || 'GET'
    );
    const enforceIpParam = sp.get('enforce_ip');
    let enforceIpWhitelist: boolean | undefined =
      enforceIpParam === '1' ? true : undefined;
    if (enforceIpParam === '0') {
      const adminSession = await verifyRequestSession(req);
      if (adminSession) {
        enforceIpWhitelist = false;
      }
    }
    const postbackResult = await processTrackingPostbackIngestion({
      protocol,
      mode: (sp.get('mode') as 'simulation' | 'production') || 'production',
      clickId:
        sp.get('click_id') ||
        sp.get('clickId') ||
        sp.get('clickid') ||
        sp.get('aff_click_id') ||
        sp.get('c') ||
        undefined,
      offerId:
        sp.get('offer_id') ||
        sp.get('offerId') ||
        sp.get('camp_id') ||
        sp.get('campId') ||
        undefined,
      campaignId: sp.get('campaign_id') || sp.get('campaignId') || undefined,
      event:
        sp.get('event') ||
        sp.get('event_type') ||
        sp.get('event_name') ||
        sp.get('event_token') ||
        sp.get('event_id') ||
        sp.get('goal') ||
        sp.get('goal_name') ||
        sp.get('goal_id') ||
        undefined,
      payout: parseOptionalPayoutParam(sp.get('payout')),
      status: normalizePostbackStatusAlias(sp.get('status') || 'approved'),
      txnId:
        sp.get('txn_id') ||
        sp.get('tx_id') ||
        sp.get('txnId') ||
        sp.get('txnid') ||
        sp.get('transaction_id') ||
        sp.get('txid') ||
        undefined,
      upiId: sp.get('upi_id') || sp.get('upiId') || undefined,
      subId:
        sp.get('sub_id') ||
        sp.get('subId') ||
        sp.get('subid') ||
        sp.get('aff_sub') ||
        sp.get('p1') ||
        sp.get('x') ||
        sp.get('sub1') ||
        undefined,
      source: sp.get('source') || undefined,
      deviceId: sp.get('device_id') || sp.get('deviceId') || undefined,
      gaid: sp.get('gaid') || undefined,
      offerCode: sp.get('offer_code') || sp.get('offerCode') || undefined,
      callbackUrl: sp.get('callback_url') || sp.get('callbackUrl') || undefined,
      ip: meta.ip,
      clientIp:
        sp.get('ip') || sp.get('client_ip') || sp.get('click_ip') || undefined,
      timestamp:
        sp.get('timestamp') ||
        sp.get('ts') ||
        sp.get('conversion_time') ||
        sp.get('conv_time') ||
        sp.get('event_time') ||
        sp.get('time') ||
        sp.get('datetime') ||
        undefined,
      enforceIpWhitelist,
      providedSignature:
        sp.get('sig') ||
        sp.get('signature') ||
        sp.get('secret') ||
        sp.get('token') ||
        req.headers.get('x-crosx-signature'),
    });

    return NextResponse.json(
      {
        engine: 'CrosX Multi-Protocol Tracking Engine v2.4',
        protocol,
        ...postbackResult,
      },
      { status: postbackResult.statusCode, headers: responseHeaders }
    );
  } catch (err) {
    if (err instanceof UpstashConfigurationError) {
      return NextResponse.json(
        { ok: false, error: err.message },
        { status: err.statusCode, headers: PUBLIC_POSTBACK_CORS_HEADERS }
      );
    }
    return NextResponse.json(
      {
        ok: false,
        error: 'Failed to process GET tracking request.',
      },
      { status: 500, headers: PUBLIC_POSTBACK_CORS_HEADERS }
    );
  }
}

export async function POST(req: NextRequest) {
  const proxied = await maybeProxyToSeparatedBackend(req);
  if (proxied) return proxied;

  try {
    const contentType = (req.headers.get('content-type') || '').toLowerCase();
    let rawBody: Record<string, unknown>;
    if (contentType.includes('application/x-www-form-urlencoded')) {
      const formText = await req.text();
      rawBody = Object.fromEntries(new URLSearchParams(formText).entries());
    } else {
      rawBody = (await req.json()) as Record<string, unknown>;
    }
    const parsed = TrackingPostBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error: parsed.error.issues.map((i) => i.message).join(' '),
        },
        { status: 400 }
      );
    }

    const body = parsed.data;
    const action = (body.action || 'postback').trim().toLowerCase();
    const meta = resolveTrackingRequestMetadata(req);

    const bucket =
      action === 'click'
        ? 'tracking_click'
        : action === 'submission'
          ? 'tracking_submission'
          : action === 'referral'
            ? 'tracking_referral'
            : action === 'evaluate_tracker'
              ? 'tracker_eval'
              : 'postback_ingest';

    const rl = await enforceUpstashDistributedRateLimit(meta.ip, bucket);
    const rlHeaders = {
      ...PUBLIC_POSTBACK_CORS_HEADERS,
      ...buildRateLimitResponseHeaders(rl),
    };
    if (!rl.allowed) {
      return NextResponse.json(
        {
          ok: false,
          error: rl.reason,
          securityShield: 'RATE_LIMIT_OR_DDOS_QUARANTINE',
        },
        { status: 429, headers: rlHeaders }
      );
    }

    const wafCheck = inspectPayloadForMaliciousPatterns(rawBody, 'body');
    if (!wafCheck.safe) {
      return NextResponse.json(
        {
          ok: false,
          error: wafCheck.reason,
          threatCategory: wafCheck.threatCategory,
          securityShield: 'WAF_BLOCKED',
        },
        { status: 403, headers: rlHeaders }
      );
    }

    const wantsPrivilegedOverride =
      Boolean(body.sourceIp) ||
      (action === 'click' && Boolean(body.ip)) ||
      (action === 'submission' && Boolean(body.ipAddress)) ||
      body.enforceIpWhitelist === false;
    const adminSession = wantsPrivilegedOverride
      ? await verifyRequestSession(req)
      : null;

    if (action === 'click') {
      const clickResult = await processTrackingClickIngestion({
        campaignId: String(body.campaignId || body.campaign_id || 'CMP-8492'),
        offerId: body.offerId ? String(body.offerId) : undefined,
        clickId: body.clickId ? String(body.clickId) : undefined,
        upiId: body.upiId ? String(body.upiId) : undefined,
        subId: body.subId ? String(body.subId) : undefined,
        source: body.source ? String(body.source) : undefined,
        ip: adminSession && body.ip ? String(body.ip) : meta.ip,
        userAgent: meta.userAgent,
        country: body.country ? String(body.country) : meta.country,
      });
      return NextResponse.json(
        {
          action: 'click_attribution',
          ...clickResult,
        },
        { status: clickResult.statusCode, headers: rlHeaders }
      );
    }

    if (action === 'submission') {
      const subResult = await processTrackingSubmissionIntake({
        campaignId: String(body.campaignId || body.campaign_id || ''),
        templateId: body.templateId ? String(body.templateId) : undefined,
        userName: body.userName ? String(body.userName) : undefined,
        leadEmail: body.leadEmail ? String(body.leadEmail) : undefined,
        mobileNumber:
          body.mobileNumber || body.mobile_number
            ? String(body.mobileNumber || body.mobile_number)
            : undefined,
        upiId:
          body.upiId || body.upi_id
            ? String(body.upiId || body.upi_id)
            : undefined,
        subId: body.subId ? String(body.subId) : undefined,
        clickId: body.clickId ? String(body.clickId) : undefined,
        userData: body.userData,
        ipAddress:
          adminSession && body.ipAddress ? String(body.ipAddress) : meta.ip,
        userAgent: meta.userAgent,
      });
      return NextResponse.json(
        {
          action: 'lead_submission',
          ...subResult,
        },
        { status: subResult.statusCode, headers: rlHeaders }
      );
    }

    if (action === 'referral') {
      const refResult = await processReferralRegistration({
        campaignId: String(body.campaignId || body.campaign_id || ''),
        referrerUpi: String(body.referrerUpi || body.referrer_upi || ''),
        referredUpi: String(body.referredUpi || body.referred_upi || ''),
        referredUser: body.referredUser ? String(body.referredUser) : undefined,
        referredEmail: body.referredEmail
          ? String(body.referredEmail)
          : undefined,
        referrerUser: body.referrerUser ? String(body.referrerUser) : undefined,
        referrerEmail: body.referrerEmail
          ? String(body.referrerEmail)
          : undefined,
      });
      return NextResponse.json(
        {
          action: 'referral_registration',
          ...refResult,
        },
        { status: refResult.statusCode, headers: rlHeaders }
      );
    }

    if (action === 'evaluate_tracker') {
      const mode = body.mode === 'referral' ? 'referral' : 'campaign';
      const result = await evaluateServerSideTrackerStatus({
        mode,
        campaignId: body.campaignId ? String(body.campaignId) : undefined,
        offerId: body.offerId ? String(body.offerId) : undefined,
        upiId: String(body.upiId || ''),
        referrerName: body.referrerName ? String(body.referrerName) : undefined,
      });
      return NextResponse.json(
        {
          ok: result.ok,
          action: 'tracker_evaluation',
          mode,
          evaluation: result,
        },
        { headers: rlHeaders }
      );
    }

    const protocol = normalizeProtocol(
      body.method || body.protocol ? String(body.method || body.protocol) : 'S2S'
    );
    const postbackResult = await processTrackingPostbackIngestion({
      protocol,
      mode: body.mode === 'simulation' ? 'simulation' : 'production',
      clickId:
        body.clickId ||
        body.click_id ||
        body.clickid ||
        body.aff_click_id ||
        body.c
          ? String(
              body.clickId ||
                body.click_id ||
                body.clickid ||
                body.aff_click_id ||
                body.c
            )
          : undefined,
      offerId:
        body.offerId || body.offer_id || body.camp_id || body.campId
          ? String(body.offerId || body.offer_id || body.camp_id || body.campId)
          : undefined,
      campaignId:
        body.campaignId || body.campaign_id
          ? String(body.campaignId || body.campaign_id)
          : undefined,
      event:
        body.event ||
        body.event_type ||
        body.event_name ||
        body.event_token ||
        body.event_id ||
        body.goal ||
        body.goal_name ||
        body.goal_id
          ? String(
              body.event ||
                body.event_type ||
                body.event_name ||
                body.event_token ||
                body.event_id ||
                body.goal ||
                body.goal_name ||
                body.goal_id
            )
          : undefined,
      payout: parseOptionalPayoutParam(body.payout),
      status: normalizePostbackStatusAlias(body.status ?? 'approved'),
      txnId:
        body.txId ||
        body.txnId ||
        body.txn_id ||
        body.txnid ||
        body.tx_id ||
        body.transaction_id ||
        body.txid
          ? String(
              body.txId ||
                body.txnId ||
                body.txn_id ||
                body.txnid ||
                body.tx_id ||
                body.transaction_id ||
                body.txid
            )
          : undefined,
      upiId:
        body.upiId || body.upi_id
          ? String(body.upiId || body.upi_id)
          : undefined,
      subId:
        body.subId ||
        body.sub_id ||
        body.subid ||
        body.aff_sub ||
        body.p1 ||
        body.x ||
        body.sub1
          ? String(
              body.subId ||
                body.sub_id ||
                body.subid ||
                body.aff_sub ||
                body.p1 ||
                body.x ||
                body.sub1
            )
          : undefined,
      source: body.source ? String(body.source) : undefined,
      deviceId:
        body.deviceId || body.device_id
          ? String(body.deviceId || body.device_id)
          : undefined,
      gaid: body.gaid ? String(body.gaid) : undefined,
      offerCode:
        body.offerCode || body.offer_code
          ? String(body.offerCode || body.offer_code)
          : undefined,
      callbackUrl:
        body.callbackUrl || body.callback_url
          ? String(body.callbackUrl || body.callback_url)
          : undefined,
      ip: adminSession && body.sourceIp ? String(body.sourceIp) : meta.ip,
      clientIp:
        body.clientIp || body.client_ip || body.click_ip || body.ip
          ? String(body.clientIp || body.client_ip || body.click_ip || body.ip)
          : undefined,
      timestamp:
        body.timestamp ??
        body.ts ??
        body.conversion_time ??
        body.conv_time ??
        body.event_time ??
        body.time ??
        body.datetime,
      enforceIpWhitelist:
        body.enforceIpWhitelist === true
          ? true
          : body.enforceIpWhitelist === false && adminSession
            ? false
            : undefined,
      providedSignature:
        typeof body.signature === 'string'
          ? body.signature
          : typeof body.sig === 'string'
            ? body.sig
            : typeof body.secret === 'string'
              ? body.secret
              : typeof body.token === 'string'
                ? body.token
                : req.headers.get('x-crosx-signature'),
    });

    return NextResponse.json(
      {
        engine: 'CrosX Multi-Protocol Tracking Engine v2.4',
        protocol,
        ...postbackResult,
      },
      { status: postbackResult.statusCode, headers: rlHeaders }
    );
  } catch (err) {
    if (err instanceof UpstashConfigurationError) {
      return NextResponse.json(
        { ok: false, error: err.message },
        { status: err.statusCode, headers: PUBLIC_POSTBACK_CORS_HEADERS }
      );
    }
    return NextResponse.json(
      {
        ok: false,
        error: 'Invalid tracking engine request payload.',
      },
      { status: 400, headers: PUBLIC_POSTBACK_CORS_HEADERS }
    );
  }
}
