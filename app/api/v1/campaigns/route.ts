import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  getCampaignUnitPayoutSummary,
  loadBackendStoreFromSupabase,
  resolveTrackingRequestMetadata,
  verifyProvisionedApiKey,
} from '@/lib/backend-tracking-engine';
import { readSessionFromRequest } from '@/lib/session-server';
import {
  UpstashConfigurationError,
  checkUpstashRateLimit,
} from '@/lib/upstash-redis';
import { maybeProxyToSeparatedBackend } from '@/lib/backend-proxy';

export const runtime = 'nodejs';
export const maxDuration = 30;

const CampaignsQuerySchema = z.object({
  status: z.enum(['active', 'paused', 'draft', 'completed']).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export async function GET(req: NextRequest) {
  const proxied = await maybeProxyToSeparatedBackend(req);
  if (proxied) return proxied;

  try {
    const meta = resolveTrackingRequestMetadata(req);
    const rl = await checkUpstashRateLimit('api_v1', meta.ip);
    if (!rl.allowed) {
      return NextResponse.json(
        {
          status: 'error',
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
        'campaigns:read'
      );
      if (!verify.valid) {
        return NextResponse.json(
          {
            status: 'error',
            code: 401,
            error: verify.error || 'Unauthorized API key.',
          },
          { status: 401, headers: rl.headers }
        );
      }
    }

    const sp = req.nextUrl.searchParams;
    const rawQuery = {
      status: sp.get('status')?.trim().toLowerCase() || undefined,
      limit: sp.get('limit') || '20',
    };
    const parsedQuery = CampaignsQuerySchema.safeParse(rawQuery);
    if (!parsedQuery.success) {
      return NextResponse.json(
        {
          status: 'error',
          code: 400,
          error: 'Invalid status or limit query parameter.',
        },
        { status: 400, headers: rl.headers }
      );
    }

    const { status: statusFilter, limit } = parsedQuery.data;
    const store = await loadBackendStoreFromSupabase();
    const filtered = store.campaigns
      .filter((c) =>
        !statusFilter ? true : c.status.toLowerCase() === statusFilter
      )
      .slice(0, limit)
      .map((c) => {
        const payouts = getCampaignUnitPayoutSummary(
          c,
          store.settings.exchangeRates
        );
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
          ...rl.headers,
          'Cache-Control': 'private, max-age=15, stale-while-revalidate=30',
        },
      }
    );
  } catch (err) {
    if (err instanceof UpstashConfigurationError) {
      return NextResponse.json(
        { status: 'error', code: err.statusCode, error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      {
        status: 'error',
        code: 500,
        error: 'Failed to list campaigns.',
      },
      { status: 500 }
    );
  }
}
