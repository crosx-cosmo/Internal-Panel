import { NextRequest, NextResponse } from 'next/server';
import {
  getBackendStore,
  getCampaignUnitPayoutSummary,
  verifyProvisionedApiKey,
} from '@/lib/backend-tracking-engine';
import { readSessionFromRequest } from '@/lib/session-server';

export async function GET(req: NextRequest) {
  const authHeader =
    req.headers.get('authorization') || req.headers.get('x-api-key');
  const session = readSessionFromRequest(req);

  if (!session) {
    const verify = verifyProvisionedApiKey(authHeader, 'campaigns:read');
    if (!verify.valid) {
      return NextResponse.json(
        {
          status: 'error',
          code: 401,
          error: verify.error || 'Unauthorized API key.',
        },
        { status: 401 }
      );
    }
  }

  const sp = req.nextUrl.searchParams;
  const statusFilter = sp.get('status')?.trim().toLowerCase();
  if (statusFilter && !['active', 'paused', 'draft', 'completed'].includes(statusFilter)) {
    return NextResponse.json(
      {
        status: 'error',
        code: 400,
        error: 'Invalid status filter parameter.',
      },
      { status: 400 }
    );
  }
  const limit = Math.min(100, Math.max(1, Number(sp.get('limit') || 20)));

  const store = getBackendStore();
  const filtered = store.campaigns
    .filter((c) => (!statusFilter ? true : c.status.toLowerCase() === statusFilter))
    .slice(0, limit)
    .map((c) => {
      const payouts = getCampaignUnitPayoutSummary(c);
      return {
        id: c.id,
        offer_id: c.offerId,
        name: c.name,
        brand: c.brand,
        status: c.status,
        tracking_method: c.trackingMethod,
        payout_type: c.payoutType,
        payout_amount: payouts.unitPayoutInr,
        advertiser_payout_inr: payouts.advertiserPayoutInr,
        referral_reward_inr: payouts.referralPayoutInr,
        currency: 'INR',
        daily_cap: c.dailyCap,
        total_main_payable_cap: c.totalCap,
      };
    });

  return NextResponse.json(
    {
      object: 'list',
      status: 'ok',
      count: filtered.length,
      data: filtered,
    },
    {
      headers: {
        'Cache-Control': 'private, max-age=15, stale-while-revalidate=30',
        'X-CrosX-Security-Shield': 'VERIFIED',
      },
    }
  );
}
