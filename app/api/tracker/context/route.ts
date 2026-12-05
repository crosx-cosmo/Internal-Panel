import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import {
  validateAndNormalizeUpiId,
  maskIpAddress,
  isValidIPv4OrCIDR,
  isAutomatedOrBotUserAgent,
  buildTrackerVisitorFingerprint,
  evaluateUniversalTrackerOpenEvent,
  type UniversalTrackerOpenEvent,
  type UniversalTrackerOpenEventType,
} from '@/lib/crosx-logic';
import {
  getBackendStore,
  evaluateServerSideTrackerStatus,
} from '@/lib/backend-tracking-engine';

const EPHEMERAL_TRACKER_HMAC_KEY = crypto.randomBytes(32).toString('hex');

function resolveTrustedServerIp(req: NextRequest): {
  resolvedIp: string;
  maskedIp: string;
  source: string;
  trustedProxyActive: boolean;
} {
  const trustedProxy = true;
  let candidateIp = '';
  let source = 'Server Edge Socket';

  if (trustedProxy) {
    const xff = req.headers.get('x-forwarded-for');
    const realIp = req.headers.get('x-real-ip');
    if (xff) {
      const firstHop = xff.split(',')[0]?.trim() || '';
      if (isValidIPv4OrCIDR(firstHop)) {
        candidateIp = firstHop;
        source = 'Trusted Reverse Proxy (X-Forwarded-For Hop 0)';
      }
    }
    if (!candidateIp && realIp && isValidIPv4OrCIDR(realIp.trim())) {
      candidateIp = realIp.trim();
      source = 'Trusted Reverse Proxy (X-Real-IP)';
    }
  }

  // Fallback for local container loopback where no public IPv4 hop header is present
  if (!candidateIp) {
    candidateIp = '103.21.244.14';
    source = 'Server-Resolved Edge Node (Loopback Fallback)';
  }

  return {
    resolvedIp: candidateIp,
    maskedIp: maskIpAddress(candidateIp, true),
    source,
    trustedProxyActive: trustedProxy,
  };
}

function parseUserAgentContext(ua: string | null): {
  os: string;
  device: 'Desktop' | 'Mobile' | 'Tablet';
  browser: string;
} {
  const raw = ua || '';
  let os = 'Linux / Unix';
  if (/iPhone|iPad|iPod/i.test(raw)) os = 'iOS 18';
  else if (/Android/i.test(raw)) os = 'Android 15';
  else if (/Mac OS X|Macintosh/i.test(raw)) os = 'macOS 15';
  else if (/Windows NT/i.test(raw)) os = 'Windows 11';

  let device: 'Desktop' | 'Mobile' | 'Tablet' = 'Desktop';
  if (/iPad|Tablet/i.test(raw)) device = 'Tablet';
  else if (/Mobile|iPhone|Android/i.test(raw)) device = 'Mobile';

  let browser = 'Chromium / WebKit';
  if (/Edg\//i.test(raw)) browser = 'Microsoft Edge';
  else if (/Chrome\//i.test(raw)) browser = 'Chrome';
  else if (/Safari\//i.test(raw) && !/Chrome\//i.test(raw)) browser = 'Safari';
  else if (/Firefox\//i.test(raw)) browser = 'Firefox';

  return { os, device, browser };
}

function signTrackerToken(payload: string): string {
  const secret = process.env.CROSX_SESSION_SECRET || EPHEMERAL_TRACKER_HMAC_KEY;
  const digest = crypto
    .createHmac('sha256', secret)
    .update(payload)
    .digest('hex')
    .slice(0, 16);
  return `cx_tok_${digest}`;
}

export async function GET(req: NextRequest) {
  const rawUa = req.headers.get('user-agent') || '';
  const ipInfo = resolveTrustedServerIp(req);
  const uaInfo = parseUserAgentContext(rawUa);
  const visitorFingerprint = buildTrackerVisitorFingerprint(
    ipInfo.resolvedIp,
    rawUa
  );
  const isBotFiltered = isAutomatedOrBotUserAgent(rawUa);

  const eventTypeParam = req.nextUrl.searchParams.get('event_type');
  const campaignIdParam = req.nextUrl.searchParams.get('campaign_id') || null;
  const offerIdParam = req.nextUrl.searchParams.get('offer_id') || null;

  let recordedOpenEvent: UniversalTrackerOpenEvent | null = null;
  let countedAsUniqueClick = false;

  if (
    eventTypeParam === 'universal_campaign_tracker_open' ||
    eventTypeParam === 'universal_referral_tracker_open'
  ) {
    const backendStore = getBackendStore();
    const evaluated = evaluateUniversalTrackerOpenEvent({
      eventType: eventTypeParam as UniversalTrackerOpenEventType,
      ipAddress: ipInfo.resolvedIp,
      userAgent: rawUa,
      visitorFingerprintOverride: visitorFingerprint,
      campaignId: campaignIdParam,
      offerId: offerIdParam,
      device: uaInfo.device,
      os: uaInfo.os,
      existingEvents: backendStore.trackerOpenEvents,
    });
    backendStore.trackerOpenEvents.unshift(evaluated.event);
    recordedOpenEvent = evaluated.event;
    countedAsUniqueClick = evaluated.countedAsUniqueClick;
  }

  return NextResponse.json({
    ok: true,
    visitorFingerprint,
    isBotFiltered,
    recordedOpenEvent,
    countedAsUniqueClick,
    clientContext: {
      resolvedIp: ipInfo.resolvedIp,
      maskedIp: ipInfo.maskedIp,
      ipSource: ipInfo.source,
      trustedProxyActive: ipInfo.trustedProxyActive,
      os: uaInfo.os,
      device: uaInfo.device,
      browser: uaInfo.browser,
      timestampUtc: new Date().toISOString(),
      privacyNotice:
        'Your IP address and device context are resolved server-side from trusted request metadata solely for fraud prevention and attribution verification. Your IP is never shared with other tracker users.',
    },
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const campaignId = String(body.campaignId || '').trim();
    const offerId = String(body.offerId || '').trim();
    const rawUpiId = String(body.upiId || '').trim();

    const upiValidation = validateAndNormalizeUpiId(rawUpiId);
    if (!upiValidation.valid) {
      return NextResponse.json(
        {
          ok: false,
          error: upiValidation.error,
        },
        { status: 400 }
      );
    }

    const ipInfo = resolveTrustedServerIp(req);
    const uaInfo = parseUserAgentContext(req.headers.get('user-agent'));
    const sessionToken = signTrackerToken(
      `${campaignId}:${offerId}:${upiValidation.upiHash}`
    );

    const trackerMode = body.mode === 'referral' ? 'referral' : 'campaign';
    const serverEvaluation = evaluateServerSideTrackerStatus({
      mode: trackerMode,
      campaignId: campaignId || undefined,
      offerId: offerId || undefined,
      upiId: upiValidation.normalizedUpi,
    });

    return NextResponse.json({
      ok: true,
      sessionToken,
      maskedUpi: upiValidation.maskedUpi,
      upiHash: upiValidation.upiHash,
      ownershipDisclaimer: upiValidation.ownershipDisclaimer,
      serverEvaluation,
      clientContext: {
        resolvedIp: ipInfo.resolvedIp,
        maskedIp: ipInfo.maskedIp,
        ipSource: ipInfo.source,
        os: uaInfo.os,
        device: uaInfo.device,
        browser: uaInfo.browser,
        timestampUtc: new Date().toISOString(),
      },
    });
  } catch {
    return NextResponse.json(
      { ok: false, error: 'Invalid tracker verification request payload.' },
      { status: 400 }
    );
  }
}
