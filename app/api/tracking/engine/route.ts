import { NextRequest, NextResponse } from 'next/server';
import {
  getBackendStore,
  resolveTrackingRequestMetadata,
  processTrackingClickIngestion,
  processTrackingSubmissionIntake,
  processTrackingPostbackIngestion,
  processReferralRegistration,
  evaluateServerSideTrackerStatus,
  verifyPostbackIpWhitelist,
} from '@/lib/backend-tracking-engine';
import {
  buildRateLimitResponseHeaders,
  evaluateRateLimitAndDdosShield,
  inspectPayloadForMaliciousPatterns,
} from '@/lib/security-shield';
import type { TrackingMethod } from '@/lib/crosx-logic';

const TRANSPARENT_1X1_GIF = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64'
);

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
  const sp = req.nextUrl.searchParams;
  const action = (sp.get('action') || 'postback').trim().toLowerCase();
  const meta = resolveTrackingRequestMetadata(req);

  const bucket =
    action === 'click'
      ? 'tracking_click'
      : action === 'telemetry' || action === 'status'
        ? 'tracker_eval'
        : 'postback_ingest';
  const rl = evaluateRateLimitAndDdosShield(meta.ip, bucket);
  const rlHeaders = buildRateLimitResponseHeaders(rl);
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
      { status: 403, headers: rlHeaders }
    );
  }

  if (action === 'click') {
    const campaignId = sp.get('campaign_id') || sp.get('campaignId') || 'CMP-8492';
    const offerId = sp.get('offer_id') || sp.get('offerId') || undefined;
    const upiId = sp.get('upi_id') || sp.get('upiId') || undefined;
    const subId = sp.get('sub_id') || sp.get('subId') || undefined;
    const source = sp.get('source') || undefined;

    const clickResult = processTrackingClickIngestion({
      campaignId,
      offerId,
      upiId,
      subId,
      source,
      ip: meta.ip,
      userAgent: meta.userAgent,
      country: meta.country,
    });

    if (sp.get('redirect') === '1' && clickResult.redirectUrl) {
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
      { status: clickResult.statusCode, headers: rlHeaders }
    );
  }

  if (action === 'pixel') {
    const clickId = sp.get('click_id') || sp.get('clickId') || `cx_clk_pxl_${Date.now()}`;
    const campaignId = sp.get('campaign_id') || sp.get('campaignId') || 'CMP-8492';
    const offerId = sp.get('offer_id') || sp.get('offerId') || undefined;
    const event = sp.get('event') || 'kyc_approved';
    const payout = sp.get('payout') ? Number(sp.get('payout')) : undefined;
    const txnId = sp.get('txn_id') || sp.get('tx_id') || `tx_pxl_${Date.now()}`;
    const upiId = sp.get('upi_id') || sp.get('upiId') || undefined;
    const subId = sp.get('sub_id') || sp.get('subId') || undefined;

    processTrackingPostbackIngestion({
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
      ip: meta.ip,
      enforceIpWhitelist: false,
      providedSignature:
        sp.get('sig') ||
        sp.get('signature') ||
        req.headers.get('x-crosx-signature'),
    });

    return new NextResponse(TRANSPARENT_1X1_GIF, {
      status: 200,
      headers: {
        ...rlHeaders,
        'Content-Type': 'image/gif',
        'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
        'X-CrosX-Tracking-Protocol': 'Browser Pixel',
        'X-CrosX-Click-Id': clickId,
      },
    });
  }

  if (action === 'telemetry' || action === 'status') {
    const store = getBackendStore();
    const ipCheck = verifyPostbackIpWhitelist(meta.ip, store.ipWhitelist);
    return NextResponse.json(
      {
        ok: true,
        engine: 'CrosX Multi-Protocol Tracking Engine v2.4',
        engineBootTimestamp: store.engineBootTimestamp,
        totalProcessedEvents: store.totalProcessedEvents,
        supportedProtocols: ['S2S', 'GET', 'Browser Pixel', 'CRM', 'Offer Code'],
        postbackConfig: store.postbackConfig,
        activeWhitelistRules: store.ipWhitelist.filter((r) => r.status === 'active').length,
        callerIpContext: {
          maskedIp: meta.maskedIp,
          ipSource: meta.ipSource,
          whitelisted: ipCheck.allowed,
          matchedCidr: ipCheck.matchedCidr,
        },
        recentTelemetryLogs: store.trackingTelemetryLogs.slice(0, 20),
      },
      { headers: rlHeaders }
    );
  }

  const protocol = normalizeProtocol(sp.get('protocol') || sp.get('method') || 'GET');
  const postbackResult = processTrackingPostbackIngestion({
    protocol,
    mode: (sp.get('mode') as 'simulation' | 'production') || 'production',
    clickId: sp.get('click_id') || sp.get('clickId') || sp.get('c') || undefined,
    offerId: sp.get('offer_id') || sp.get('offerId') || undefined,
    campaignId: sp.get('campaign_id') || sp.get('campaignId') || undefined,
    event: sp.get('event') || undefined,
    payout: sp.get('payout') ? Number(sp.get('payout')) : undefined,
    status: (sp.get('status') as 'approved' | 'pending' | 'rejected') || 'approved',
    txnId: sp.get('txn_id') || sp.get('tx_id') || sp.get('txnId') || undefined,
    upiId: sp.get('upi_id') || sp.get('upiId') || undefined,
    subId: sp.get('sub_id') || sp.get('subId') || sp.get('x') || undefined,
    offerCode: sp.get('offer_code') || sp.get('offerCode') || undefined,
    callbackUrl: sp.get('callback_url') || sp.get('callbackUrl') || undefined,
    ip: meta.ip,
    enforceIpWhitelist: sp.get('enforce_ip') === '1',
    providedSignature:
      sp.get('sig') ||
      sp.get('signature') ||
      req.headers.get('x-crosx-signature'),
  });

  return NextResponse.json(
    {
      engine: 'CrosX Multi-Protocol Tracking Engine v2.4',
      protocol,
      ...postbackResult,
    },
    { status: postbackResult.statusCode, headers: rlHeaders }
  );
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as Record<string, unknown>;
    const action = String(body.action || 'postback').trim().toLowerCase();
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

    const rl = evaluateRateLimitAndDdosShield(meta.ip, bucket);
    const rlHeaders = buildRateLimitResponseHeaders(rl);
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

    const wafCheck = inspectPayloadForMaliciousPatterns(body, 'body');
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

    if (action === 'click') {
      const clickResult = processTrackingClickIngestion({
        campaignId: String(body.campaignId || body.campaign_id || 'CMP-8492'),
        offerId: body.offerId ? String(body.offerId) : undefined,
        clickId: body.clickId ? String(body.clickId) : undefined,
        upiId: body.upiId ? String(body.upiId) : undefined,
        subId: body.subId ? String(body.subId) : undefined,
        source: body.source ? String(body.source) : undefined,
        ip: body.ip ? String(body.ip) : meta.ip,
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
      const subResult = processTrackingSubmissionIntake({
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
        userData: body.userData as Record<string, string | number | boolean> | undefined,
        ipAddress: body.ipAddress ? String(body.ipAddress) : meta.ip,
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
      const refResult = processReferralRegistration({
        campaignId: String(body.campaignId || body.campaign_id || ''),
        referrerUpi: String(body.referrerUpi || body.referrer_upi || ''),
        referredUpi: String(body.referredUpi || body.referred_upi || ''),
        referredUser: body.referredUser ? String(body.referredUser) : undefined,
        referredEmail: body.referredEmail ? String(body.referredEmail) : undefined,
        referrerUser: body.referrerUser ? String(body.referrerUser) : undefined,
        referrerEmail: body.referrerEmail ? String(body.referrerEmail) : undefined,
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
      const result = evaluateServerSideTrackerStatus({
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
    const postbackResult = processTrackingPostbackIngestion({
      protocol,
      mode: (body.mode as 'simulation' | 'production') || 'production',
      clickId:
        body.clickId || body.click_id
          ? String(body.clickId || body.click_id)
          : undefined,
      offerId:
        body.offerId || body.offer_id
          ? String(body.offerId || body.offer_id)
          : undefined,
      campaignId:
        body.campaignId || body.campaign_id
          ? String(body.campaignId || body.campaign_id)
          : undefined,
      event:
        body.event || body.event_type
          ? String(body.event || body.event_type)
          : undefined,
      payout: body.payout !== undefined ? Number(body.payout) : undefined,
      status:
        (body.status as 'approved' | 'pending' | 'rejected' | undefined) || 'approved',
      txnId:
        body.txId || body.txnId || body.txn_id || body.tx_id
          ? String(body.txId || body.txnId || body.txn_id || body.tx_id)
          : undefined,
      upiId: body.upiId || body.upi_id ? String(body.upiId || body.upi_id) : undefined,
      subId: body.subId || body.sub_id ? String(body.subId || body.sub_id) : undefined,
      offerCode:
        body.offerCode || body.offer_code
          ? String(body.offerCode || body.offer_code)
          : undefined,
      callbackUrl:
        body.callbackUrl || body.callback_url
          ? String(body.callbackUrl || body.callback_url)
          : undefined,
      ip: body.sourceIp ? String(body.sourceIp) : meta.ip,
      enforceIpWhitelist: Boolean(body.enforceIpWhitelist),
      providedSignature:
        typeof body.signature === 'string'
          ? body.signature
          : typeof body.sig === 'string'
            ? body.sig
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
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Invalid tracking engine request payload.',
      },
      { status: 400 }
    );
  }
}
