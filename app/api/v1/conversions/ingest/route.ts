import { NextRequest, NextResponse } from 'next/server';
import {
  processTrackingPostbackIngestion,
  resolveTrackingRequestMetadata,
  verifyProvisionedApiKey,
} from '@/lib/backend-tracking-engine';
import { readSessionFromRequest } from '@/lib/session-server';
import type { TrackingMethod } from '@/lib/crosx-logic';

export async function POST(req: NextRequest) {
  const authHeader =
    req.headers.get('authorization') || req.headers.get('x-api-key');
  const session = readSessionFromRequest(req);

  if (!session) {
    const verify = verifyProvisionedApiKey(authHeader, 'conversions:write');
    if (!verify.valid) {
      return NextResponse.json(
        {
          status: 'rejected',
          code: 401,
          error: verify.error || 'Unauthorized API key.',
        },
        { status: 401 }
      );
    }
  }

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const meta = resolveTrackingRequestMetadata(req);

    const protocol = ((body.method || body.protocol) as TrackingMethod) || 'S2S';
    const mode =
      body.mode === 'simulation' ? 'simulation' : 'production';

    const result = processTrackingPostbackIngestion({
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
      payout: body.payout !== undefined ? Number(body.payout) : undefined,
      status:
        (body.status as 'approved' | 'pending' | 'rejected' | undefined) || 'approved',
      txnId:
        body.txn_id || body.txnId || body.tx_id
          ? String(body.txn_id || body.txnId || body.tx_id)
          : undefined,
      upiId: body.upi_id || body.upiId ? String(body.upi_id || body.upiId) : undefined,
      subId: body.sub_id || body.subId ? String(body.sub_id || body.subId) : undefined,
      offerCode:
        body.offer_code || body.offerCode
          ? String(body.offer_code || body.offerCode)
          : undefined,
      ip: meta.ip,
      enforceIpWhitelist: Boolean(body.enforce_ip_whitelist),
    });

    return NextResponse.json(
      {
        conversion_id:
          result.conversion?.conversionId ||
          result.evaluation.normalizedEvent.txId,
        status: result.ok ? 'approved' : 'rejected',
        mode,
        idempotency_key: result.idempotencyKey,
        settled_payout_inr: result.evaluation.normalizedEvent.contractualPayoutInr,
        payout_issued_inr: result.evaluation.payoutIssuedInr,
        postback_dispatched: result.ok,
        matched_submission_id: result.matchedSubmissionId,
        unlocked_referral_id: result.unlockedReferralId,
        latency_ms: result.latencyMs,
        message: result.message,
      },
      { status: result.statusCode }
    );
  } catch (err) {
    return NextResponse.json(
      {
        status: 'rejected',
        error: err instanceof Error ? err.message : 'Invalid JSON body.',
      },
      { status: 400 }
    );
  }
}
