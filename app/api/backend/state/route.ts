import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  getBackendStateSnapshot,
  applyBackendStoreAction,
  processTrackingClickIngestion,
  processTrackingSubmissionIntake,
  processTrackingPostbackIngestion,
  processReferralRegistration,
  resolveTrackingRequestMetadata,
  verifyProvisionedApiKey,
} from '@/lib/backend-tracking-engine';
import { readSessionFromRequest } from '@/lib/session-server';
import {
  buildRateLimitResponseHeaders,
  enforceUpstashDistributedRateLimit,
  inspectPayloadForMaliciousPatterns,
} from '@/lib/security-shield';
import { UpstashConfigurationError } from '@/lib/upstash-redis';
import type { TrackingMethod } from '@/lib/crosx-logic';

export const runtime = 'nodejs';
export const maxDuration = 30;

const BackendStateMutationSchema = z.object({
  action: z.string().trim().min(1).max(64),
  payload: z.record(z.string(), z.unknown()).optional(),
});

function verifyMutationOriginOrHeader(req: NextRequest): boolean {
  const customHeader = req.headers.get('x-requested-with');
  if (customHeader && customHeader.trim().length > 0) {
    return true;
  }
  const origin = req.headers.get('origin');
  if (!origin) return true;
  try {
    const parsedOrigin = new URL(origin);
    const forwardedHost =
      req.headers.get('x-forwarded-host') || req.headers.get('host') || '';
    if (!forwardedHost) return true;
    return parsedOrigin.host === forwardedHost.split(',')[0].trim();
  } catch {
    return false;
  }
}

export async function GET() {
  try {
    const snapshot = await getBackendStateSnapshot();
    return NextResponse.json({
      ok: true,
      timestampUtc: new Date().toISOString(),
      snapshot,
    });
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
        error:
          err instanceof Error
            ? err.message
            : 'Failed to load backend operational state.',
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    if (!verifyMutationOriginOrHeader(req)) {
      return NextResponse.json(
        {
          ok: false,
          error: 'Cross-origin state mutation blocked by origin guard.',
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
    const rl = await enforceUpstashDistributedRateLimit(
      meta.ip,
      'admin_mutation'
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

    if (action === 'record_click') {
      const result = await processTrackingClickIngestion({
        campaignId: String(payload.campaignId || ''),
        offerId: payload.offerId ? String(payload.offerId) : undefined,
        clickId: payload.clickId ? String(payload.clickId) : undefined,
        upiId: payload.upiId ? String(payload.upiId) : undefined,
        subId: payload.subId ? String(payload.subId) : undefined,
        source: payload.source ? String(payload.source) : undefined,
        ip: payload.ipAddress
          ? String(payload.ipAddress)
          : payload.ip
            ? String(payload.ip)
            : meta.ip,
        userAgent: meta.userAgent,
        country: payload.country ? String(payload.country) : meta.country,
      });
      return NextResponse.json(
        {
          ok: result.ok,
          result,
          snapshot: await getBackendStateSnapshot(),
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
        ipAddress: payload.ipAddress ? String(payload.ipAddress) : meta.ip,
        userAgent: meta.userAgent,
      });
      return NextResponse.json(
        {
          ok: result.ok,
          result,
          snapshot: await getBackendStateSnapshot(),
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
      });
      return NextResponse.json(
        {
          ok: result.ok,
          result,
          snapshot: await getBackendStateSnapshot(),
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
        offerCode: payload.offerCode ? String(payload.offerCode) : undefined,
        callbackUrl: payload.callbackUrl
          ? String(payload.callbackUrl)
          : undefined,
        ip: payload.ip ? String(payload.ip) : meta.ip,
        enforceIpWhitelist: Boolean(payload.enforceIpWhitelist),
      });
      return NextResponse.json(
        {
          ok: result.ok,
          result,
          snapshot: await getBackendStateSnapshot(),
        },
        { status: result.statusCode, headers: rlHeaders }
      );
    }

    const session = await readSessionFromRequest(req);
    const apiKeyHeader =
      req.headers.get('authorization') || req.headers.get('x-api-key');
    const apiKeyVerify = await verifyProvisionedApiKey(apiKeyHeader);

    const actor = session
      ? `${session.fullName} (${session.roleDisplayName})`
      : apiKeyVerify.valid && apiKeyVerify.keyRecord
        ? `API Key (${apiKeyVerify.keyRecord.name})`
        : 'Administrator (Console Operator)';

    const mutationResult = await applyBackendStoreAction(action, payload, actor);
    return NextResponse.json(
      {
        ok: mutationResult.ok,
        message: mutationResult.message,
        data: mutationResult.data,
        snapshot: await getBackendStateSnapshot(),
      },
      { status: mutationResult.statusCode, headers: rlHeaders }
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
        error:
          err instanceof Error
            ? err.message
            : 'Failed to process backend state mutation.',
      },
      { status: 400 }
    );
  }
}
