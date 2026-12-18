import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  processTrackingPostbackIngestion,
  resolveTrackingRequestMetadata,
  verifyProvisionedApiKey,
} from '@/lib/backend-tracking-engine';
import { readSessionFromRequest } from '@/lib/session-server';
import {
  UpstashConfigurationError,
  checkUpstashRateLimit,
} from '@/lib/upstash-redis';
import type { TrackingMethod } from '@/lib/crosx-logic';
import { maybeProxyToSeparatedBackend } from '@/lib/backend-proxy';

export const runtime = 'nodejs';
export const maxDuration = 30;

const ConversionIngestSchema = z
  .object({
    method: z.string().trim().max(32).optional(),
    protocol: z.string().trim().max(32).optional(),
    mode: z.enum(['simulation', 'production']).optional(),
    click_id: z.string().trim().max(128).optional(),
    clickId: z.string().trim().max(128).optional(),
    offer_id: z.string().trim().max(128).optional(),
    offerId: z.string().trim().max(128).optional(),
    campaign_id: z.string().trim().max(128).optional(),
    campaignId: z.string().trim().max(128).optional(),
    event: z.string().trim().max(128).optional(),
    event_type: z.string().trim().max(128).optional(),
    payout: z.number().optional(),
    status: z.enum(['approved', 'verified', 'pending', 'rejected']).optional(),
    txn_id: z.string().trim().max(128).optional(),
    txnId: z.string().trim().max(128).optional(),
    tx_id: z.string().trim().max(128).optional(),
    upi_id: z.string().trim().max(128).optional(),
    upiId: z.string().trim().max(128).optional(),
    sub_id: z.string().trim().max(128).optional(),
    subId: z.string().trim().max(128).optional(),
    offer_code: z.string().trim().max(128).optional(),
    offerCode: z.string().trim().max(128).optional(),
    enforce_ip_whitelist: z.boolean().optional(),
  })
  .passthrough();

export async function POST(req: NextRequest) {
  const proxied = await maybeProxyToSeparatedBackend(req);
  if (proxied) return proxied;

  try {
    const meta = resolveTrackingRequestMetadata(req);
    const rl = await checkUpstashRateLimit('api_v1', meta.ip);
    if (!rl.allowed) {
      return NextResponse.json(
        {
          status: 'rejected',
          code: 429,
          error: `API v1 rate limit exceeded (${rl.limit} req/min). Retry after ${rl.retryAfterSeconds}s.`,
        },
        { status: 429, headers: rl.headers }
      );
    }

    const authHeader =
      req.headers.get('authorization') || req.headers.get('x-api-key');
    const session = await readSessionFromRequest(req);

    if (!session) {
      const verify = await verifyProvisionedApiKey(
        authHeader,
        'conversions:write'
      );
      if (!verify.valid) {
        return NextResponse.json(
          {
            status: 'rejected',
            code: 401,
            error: verify.error || 'Unauthorized API key.',
          },
          { status: 401, headers: rl.headers }
        );
      }
    }

    const rawBody = await req.json();
    const parsed = ConversionIngestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          status: 'rejected',
          error: parsed.error.issues.map((i) => i.message).join(' '),
        },
        { status: 400, headers: rl.headers }
      );
    }

    const body = parsed.data;
    const protocol =
      ((body.method || body.protocol) as TrackingMethod) || 'S2S';
    const mode = body.mode === 'simulation' ? 'simulation' : 'production';

    const result = await processTrackingPostbackIngestion({
      protocol,
      mode,
      clickId:
        body.click_id || body.clickId
          ? String(body.click_id || body.clickId)
          : undefined,
      offerId:
        body.offer_id || body.offerId
          ? String(body.offer_id || body.offerId)
          : undefined,
      campaignId:
        body.campaign_id || body.campaignId
          ? String(body.campaign_id || body.campaignId)
          : undefined,
      event:
        body.event || body.event_type
          ? String(body.event || body.event_type)
          : undefined,
      // Client-supplied payout macro is intentionally disabled; revenue always uses Campaign Creation payout.
      payout: undefined,
      status: body.status || 'approved',
      txnId:
        body.txn_id || body.txnId || body.tx_id
          ? String(body.txn_id || body.txnId || body.tx_id)
          : undefined,
      upiId:
        body.upi_id || body.upiId
          ? String(body.upi_id || body.upiId)
          : undefined,
      subId:
        body.sub_id || body.subId
          ? String(body.sub_id || body.subId)
          : undefined,
      offerCode:
        body.offer_code || body.offerCode
          ? String(body.offer_code || body.offerCode)
          : undefined,
      ip: meta.ip,
      enforceIpWhitelist:
        typeof body.enforce_ip_whitelist === 'boolean'
          ? body.enforce_ip_whitelist
          : undefined,
    });

    return NextResponse.json(
      {
        conversion_id:
          result.conversion?.conversionId ||
          result.evaluation.normalizedEvent.txId,
        status: result.ok ? 'approved' : 'rejected',
        mode,
        idempotency_key: result.idempotencyKey,
        settled_payout_inr:
          result.evaluation.normalizedEvent.contractualPayoutInr,
        payout_issued_inr: result.evaluation.payoutIssuedInr,
        postback_dispatched: result.ok,
        matched_submission_id: result.matchedSubmissionId,
        unlocked_referral_id: result.unlockedReferralId,
        latency_ms: result.latencyMs,
        message: result.message,
      },
      { status: result.statusCode, headers: rl.headers }
    );
  } catch (err) {
    if (err instanceof UpstashConfigurationError) {
      return NextResponse.json(
        { status: 'rejected', code: err.statusCode, error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      {
        status: 'rejected',
        error: err instanceof Error ? err.message : 'Invalid JSON body.',
      },
      { status: 400 }
    );
  }
}
