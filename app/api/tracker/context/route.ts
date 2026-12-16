import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  validateAndNormalizeUpiId,
  maskIpAddress,
  normalizeClientIp,
  isAutomatedOrBotUserAgent,
  buildTrackerVisitorFingerprint,
  encodeCustomReferralShortCode,
  buildCampaignUrlSlug,
  buildAdvertiserRedirectUrl,
  encodeStealthDeepLinkPayload,
  roundPaise,
  formatMaskedPersonName,
  getCampaignUnitPayoutInINR,
  getCampaignReferralPayoutInINR,
  type UniversalTrackerOpenEvent,
  type UniversalTrackerOpenEventType,
} from '@/lib/crosx-logic';
import type { CustomReferralShortLinkConfig } from '@/lib/public-catalog-types';
export type { CustomReferralShortLinkConfig } from '@/lib/public-catalog-types';
import {
  evaluateServerSideTrackerStatus,
  recordServerTrackerOpenEvent,
  getPublicCatalogSnapshot,
  applyBackendStoreAction,
} from '@/lib/backend-tracking-engine';
import {
  buildRateLimitResponseHeaders,
  enforceUpstashDistributedRateLimit,
  inspectPayloadForMaliciousPatterns,
  sanitizeUntrustedString,
  signTrackerSessionHmac,
} from '@/lib/security-shield';
import { UpstashConfigurationError } from '@/lib/upstash-redis';

export const runtime = 'nodejs';
export const maxDuration = 30;

const MAX_CUSTOM_REFERRAL_MEMORY_ENTRIES = 500;
const customReferralShortLinkMemoryRegistry = new Map<
  string,
  CustomReferralShortLinkConfig
>();

function setBoundedReferralMemoryEntry(
  shortCode: string,
  config: CustomReferralShortLinkConfig
) {
  if (customReferralShortLinkMemoryRegistry.has(shortCode)) {
    customReferralShortLinkMemoryRegistry.delete(shortCode);
  } else if (
    customReferralShortLinkMemoryRegistry.size >=
    MAX_CUSTOM_REFERRAL_MEMORY_ENTRIES
  ) {
    const oldestKey = customReferralShortLinkMemoryRegistry.keys().next().value;
    if (oldestKey !== undefined) {
      customReferralShortLinkMemoryRegistry.delete(oldestKey);
    }
  }
  customReferralShortLinkMemoryRegistry.set(shortCode, config);
}

const TrackerContextPostSchema = z.object({
  campaignId: z.string().trim().max(128).optional(),
  offerId: z.string().trim().max(128).optional(),
  upiId: z.string().trim().min(3).max(128),
  mode: z
    .enum([
      'campaign',
      'referral',
      'create_referral_short_link',
      'issue_stealth_deeplink',
    ])
    .optional(),
  shortCode: z.string().trim().max(64).optional(),
  referralId: z.string().trim().max(128).optional(),
  referrerName: z.string().trim().max(120).optional(),
  userPayoutInr: z.number().min(0).max(1000000).optional(),
  referrerPayoutInr: z.number().min(0).max(1000000).optional(),
});

function parseCustomReferralFromTracker(trk: {
  id: string;
  campaignId: string;
  offerId: string;
  partnerSource?: string;
  postbackCallbackUrl?: string;
  createdAt?: string;
}): CustomReferralShortLinkConfig | null {
  if (!trk.postbackCallbackUrl?.startsWith('crosx-refsplit://')) {
    return null;
  }
  try {
    const rawJson = decodeURIComponent(
      trk.postbackCallbackUrl.replace('crosx-refsplit://', '')
    );
    const parsed = JSON.parse(rawJson) as CustomReferralShortLinkConfig;
    if (parsed && parsed.shortCode && parsed.campaignId) {
      const maskedName = formatMaskedPersonName(parsed.referrerName);
      return {
        ...parsed,
        referrerName: maskedName,
        maskedReferrerName: maskedName,
        referrerUpi: '',
        maskedReferrerUpi: '',
      };
    }
  } catch {
    // Ignore malformed tracker metadata
  }
  return null;
}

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
    const cfIp = normalizeClientIp(req.headers.get('cf-connecting-ip'));
    if (cfIp) {
      candidateIp = cfIp;
      source = 'Trusted Reverse Proxy (CF-Connecting-IP)';
    }
    const xff = req.headers.get('x-forwarded-for');
    if (!candidateIp && xff) {
      const firstHop = normalizeClientIp(xff.split(',')[0]);
      if (firstHop) {
        candidateIp = firstHop;
        source = 'Trusted Reverse Proxy (X-Forwarded-For Hop 0)';
      }
    }
    if (!candidateIp) {
      const realIp = normalizeClientIp(req.headers.get('x-real-ip'));
      if (realIp) {
        candidateIp = realIp;
        source = 'Trusted Reverse Proxy (X-Real-IP)';
      }
    }
  }

  if (!candidateIp) {
    candidateIp = '127.0.0.1';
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
  return signTrackerSessionHmac(payload);
}

export async function GET(req: NextRequest) {
  try {
    const rawUa = req.headers.get('user-agent') || '';
    const ipInfo = resolveTrustedServerIp(req);

    const rl = await enforceUpstashDistributedRateLimit(
      ipInfo.resolvedIp,
      'tracker_eval'
    );
    const rlHeaders = buildRateLimitResponseHeaders(rl);
    if (!rl.allowed) {
      return NextResponse.json(
        { ok: false, error: rl.reason },
        { status: 429, headers: rlHeaders }
      );
    }

    const queryWaf = inspectPayloadForMaliciousPatterns(
      Object.fromEntries(req.nextUrl.searchParams.entries()),
      'trackerQuery'
    );
    if (!queryWaf.safe) {
      return NextResponse.json(
        { ok: false, error: queryWaf.reason },
        { status: 403, headers: rlHeaders }
      );
    }

    const uaInfo = parseUserAgentContext(rawUa);
    const visitorFingerprint = buildTrackerVisitorFingerprint(
      ipInfo.resolvedIp,
      rawUa
    );
    const isBotFiltered = isAutomatedOrBotUserAgent(rawUa);

    const eventTypeParam = req.nextUrl.searchParams.get('event_type');
    const campaignIdParam = req.nextUrl.searchParams.get('campaign_id') || null;
    const offerIdParam = req.nextUrl.searchParams.get('offer_id') || null;
    const shortCodeParam = (
      req.nextUrl.searchParams.get('short_code') || ''
    )
      .trim()
      .toLowerCase();

    const catalog = await getPublicCatalogSnapshot();

    // Record open telemetry asynchronously so public pages render immediately without waiting on DB writes
    if (
      eventTypeParam === 'universal_campaign_tracker_open' ||
      eventTypeParam === 'universal_referral_tracker_open'
    ) {
      void recordServerTrackerOpenEvent({
        eventType: eventTypeParam as UniversalTrackerOpenEventType,
        ipAddress: ipInfo.resolvedIp,
        userAgent: rawUa,
        visitorFingerprintOverride: visitorFingerprint,
        campaignId: campaignIdParam,
        offerId: offerIdParam,
        device: uaInfo.device,
        os: uaInfo.os,
      }).catch(() => {
        // Non-fatal background telemetry
      });
    }

    const customReferralLinks: Record<string, CustomReferralShortLinkConfig> =
      {};
    for (const [k, v] of customReferralShortLinkMemoryRegistry.entries()) {
      const maskedName = formatMaskedPersonName(v.referrerName);
      customReferralLinks[k] = {
        ...v,
        referrerName: maskedName,
        maskedReferrerName: maskedName,
        referrerUpi: '',
        maskedReferrerUpi: '',
      };
    }
    for (const trk of catalog.referralTrackers) {
      const parsed = parseCustomReferralFromTracker(trk);
      if (parsed) {
        const maskedName = formatMaskedPersonName(parsed.referrerName);
        customReferralLinks[parsed.shortCode.toLowerCase()] = {
          ...parsed,
          referrerName: maskedName,
          maskedReferrerName: maskedName,
          referrerUpi: '',
          maskedReferrerUpi: '',
        };
      }
    }

    const matchedCustomReferral = shortCodeParam
      ? customReferralLinks[shortCodeParam] || null
      : null;

    // Strip raw advertiser trackingUrl from public catalog if request comes from a redirect analyzer or bot
    const sanitizedCampaigns = catalog.campaigns.map((camp) =>
      isBotFiltered
        ? {
            ...camp,
            trackingUrl: '',
            postbackOverrideUrl: undefined,
          }
        : camp
    );

    return NextResponse.json(
      {
        ok: true,
        visitorFingerprint,
        isBotFiltered,
        recordedOpenEvent: null as UniversalTrackerOpenEvent | null,
        countedAsUniqueClick: false,
        matchedCustomReferral,
        publicCatalog: {
          campaigns: sanitizedCampaigns,
          templates: catalog.templates,
          exchangeRates: catalog.exchangeRates,
          customReferralLinks,
        },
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
      },
      {
        headers: {
          'Referrer-Policy': 'no-referrer',
          'Cache-Control': 'private, no-store, no-cache, must-revalidate',
        },
      }
    );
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
        error: 'Failed to resolve tracker context.',
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const ipInfoForLimit = resolveTrustedServerIp(req);
    const rawBody = await req.json();
    const wafCheck = inspectPayloadForMaliciousPatterns(
      rawBody,
      'trackerContextBody'
    );
    if (!wafCheck.safe) {
      return NextResponse.json(
        { ok: false, error: wafCheck.reason },
        { status: 403 }
      );
    }

    const parsed = TrackerContextPostSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error: parsed.error.issues.map((i) => i.message).join(' '),
        },
        { status: 400 }
      );
    }

    const rateBucket =
      parsed.data.mode === 'create_referral_short_link'
        ? 'tracking_referral'
        : 'tracker_eval';
    const rl = await enforceUpstashDistributedRateLimit(
      ipInfoForLimit.resolvedIp,
      rateBucket
    );
    const rlHeaders = buildRateLimitResponseHeaders(rl);
    if (!rl.allowed) {
      return NextResponse.json(
        { ok: false, error: rl.reason },
        { status: 429, headers: rlHeaders }
      );
    }

    const body = parsed.data;
    const campaignId = (body.campaignId || '').trim();
    const offerId = (body.offerId || '').trim();
    const rawUpiId = body.upiId.trim();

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

    if (body.mode === 'issue_stealth_deeplink') {
      const rawUa = req.headers.get('user-agent') || '';
      if (isAutomatedOrBotUserAgent(rawUa)) {
        return NextResponse.json(
          {
            ok: false,
            error:
              'Automated redirect analyzer or non-interactive crawler blocked by CrosX Stealth Deep-Link Shield.',
          },
          {
            status: 403,
            headers: {
              'Referrer-Policy': 'no-referrer',
              'Cache-Control': 'no-store, no-cache, must-revalidate',
            },
          }
        );
      }

      const catalog = await getPublicCatalogSnapshot();
      const targetKey = (campaignId || offerId).toLowerCase();
      const matchedCampaign =
        catalog.campaigns.find(
          (c) =>
            c.id.toLowerCase() === targetKey ||
            c.offerId.toLowerCase() === targetKey
        ) || catalog.campaigns[0];

      if (!matchedCampaign) {
        return NextResponse.json(
          { ok: false, error: 'Campaign not found for stealth deep-link.' },
          { status: 404 }
        );
      }

      const resolvedDestination = buildAdvertiserRedirectUrl(
        matchedCampaign,
        upiValidation.normalizedUpi,
        body.referralId || 'direct'
      );
      const shortSlug = (body.shortCode || matchedCampaign.id)
        .trim()
        .toLowerCase();
      const stealthPayload = encodeStealthDeepLinkPayload(
        resolvedDestination,
        shortSlug
      );

      return NextResponse.json(
        {
          ok: true,
          stealthPayload,
          deepLinkProtocol: 'zero-referrer-stealth-v2',
        },
        {
          headers: {
            'Referrer-Policy': 'no-referrer',
            'Cache-Control': 'no-store, no-cache, must-revalidate',
            'X-Robots-Tag': 'noindex, nofollow',
          },
        }
      );
    }

    if (body.mode === 'create_referral_short_link') {
      const catalog = await getPublicCatalogSnapshot();
      const targetKey = (campaignId || offerId).toLowerCase();
      const matchedCampaign =
        catalog.campaigns.find(
          (c) =>
            c.id.toLowerCase() === targetKey ||
            c.offerId.toLowerCase() === targetKey
        ) || catalog.campaigns[0];

      if (!matchedCampaign) {
        return NextResponse.json(
          { ok: false, error: 'Selected campaign not found.' },
          { status: 404 }
        );
      }

      const configuredUserInr = getCampaignUnitPayoutInINR(
        matchedCampaign,
        catalog.exchangeRates
      );
      const configuredRefInr = getCampaignReferralPayoutInINR(
        matchedCampaign,
        catalog.exchangeRates
      );
      const maxCampaignBudgetInr = roundPaise(
        configuredUserInr + configuredRefInr
      );

      const userPayoutInr = roundPaise(Number(body.userPayoutInr ?? 0));
      const referrerPayoutInr = roundPaise(Number(body.referrerPayoutInr ?? 0));
      if (
        !Number.isFinite(userPayoutInr) ||
        !Number.isFinite(referrerPayoutInr) ||
        userPayoutInr < 0 ||
        referrerPayoutInr < 0
      ) {
        return NextResponse.json(
          { ok: false, error: 'Payout split values must be non-negative numbers.' },
          { status: 400, headers: rlHeaders }
        );
      }
      if (
        maxCampaignBudgetInr > 0 &&
        roundPaise(userPayoutInr + referrerPayoutInr) >
          roundPaise(maxCampaignBudgetInr + 0.01)
      ) {
        return NextResponse.json(
          {
            ok: false,
            error: `Combined payout split (₹${roundPaise(userPayoutInr + referrerPayoutInr)}) exceeds this campaign's configured budget of ₹${maxCampaignBudgetInr}.`,
          },
          { status: 400, headers: rlHeaders }
        );
      }
      const shortCode = encodeCustomReferralShortCode({
        campaignId: matchedCampaign.id,
        referrerUpi: upiValidation.normalizedUpi,
        userPayoutInr,
        referrerPayoutInr,
      });

      const safeReferrerName =
        sanitizeUntrustedString(body.referrerName || '', 120) ||
        'Partner Influencer';
      const refConfig: CustomReferralShortLinkConfig = {
        shortCode,
        referralId: shortCode,
        campaignId: matchedCampaign.id,
        offerId: matchedCampaign.offerId,
        referrerName: safeReferrerName,
        maskedReferrerName: formatMaskedPersonName(safeReferrerName),
        referrerUpi: upiValidation.normalizedUpi,
        maskedReferrerUpi: upiValidation.maskedUpi,
        userPayoutInr,
        referrerPayoutInr,
        createdAt: new Date().toISOString(),
      };

      setBoundedReferralMemoryEntry(shortCode, refConfig);

      const campaignSlug = buildCampaignUrlSlug(
        matchedCampaign,
        catalog.campaigns
      );
      const brandedReferralPath = `/${campaignSlug}/Campaign?ref=${shortCode}`;

      await applyBackendStoreAction(
        'add_tracker',
        {
          tracker: {
            id: `TRK-REF-${shortCode.toUpperCase()}`,
            name: `Referral Campaign Link ${brandedReferralPath} (${refConfig.referrerName})`,
            campaignId: matchedCampaign.id,
            offerId: matchedCampaign.offerId,
            campaignName: matchedCampaign.name,
            trackingMethod: matchedCampaign.trackingMethod || 'S2S',
            partnerSource: refConfig.referrerName,
            primarySubIdParam: 'sub_id',
            secondarySubIds: ['click_id'],
            trackingUrl: brandedReferralPath,
            postbackCallbackUrl: `crosx-refsplit://${encodeURIComponent(
              JSON.stringify(refConfig)
            )}`,
            status: 'active',
            clicks: 0,
            conversions: 0,
            referralConversions: 0,
            avgLatencyMs: 8,
            trackedPayoutInr: 0,
            lastPingAt: 'Just now',
            createdAt: new Date().toISOString().slice(0, 10),
          },
        },
        'Referral Link Engine'
      );

      return NextResponse.json({
        ok: true,
        shortCode,
        referralId: shortCode,
        campaignSlug,
        shortPath: brandedReferralPath,
        alternateShortPath: `/l/${shortCode}`,
        referralConfig: refConfig,
      });
    }

    const ipInfo = resolveTrustedServerIp(req);
    const uaInfo = parseUserAgentContext(req.headers.get('user-agent'));
    const sessionToken = signTrackerToken(
      `${campaignId}:${offerId}:${upiValidation.upiHash}`
    );

    const trackerMode = body.mode === 'referral' ? 'referral' : 'campaign';
    const serverEvaluation = await evaluateServerSideTrackerStatus({
      mode: trackerMode,
      campaignId: campaignId || undefined,
      offerId: offerId || undefined,
      upiId: upiValidation.normalizedUpi,
      referrerName: body.referrerName || undefined,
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
  } catch (err) {
    if (err instanceof UpstashConfigurationError) {
      return NextResponse.json(
        { ok: false, error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { ok: false, error: 'Invalid tracker verification request payload.' },
      { status: 400 }
    );
  }
}
