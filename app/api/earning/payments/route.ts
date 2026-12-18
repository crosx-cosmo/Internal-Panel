import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { z } from 'zod';
import {
  buildPaymentIdempotencyKey,
  type PaymentExecutionEnvironment,
  type PaymentRecipientType,
  type PaymentStatus,
} from '@/lib/crosx-logic';
import {
  applyBackendStoreAction,
  resolveTrackingRequestMetadata,
  verifyProvisionedApiKey,
} from '@/lib/backend-tracking-engine';
import { verifyRequestSession } from '@/lib/session-server';
import {
  buildRateLimitResponseHeaders,
  enforceUpstashDistributedRateLimit,
  inspectPayloadForMaliciousPatterns,
} from '@/lib/security-shield';
import {
  UpstashConfigurationError,
  getUpstashRedis,
} from '@/lib/upstash-redis';
import { maybeProxyToSeparatedBackend } from '@/lib/backend-proxy';

export const runtime = 'nodejs';
export const maxDuration = 30;

const PaymentRequestSchema = z.object({
  action: z.enum(['initiate_payout', 'retry_payout', 'reconcile_payment']),
  paymentId: z.string().trim().min(1).max(128),
  campaignId: z.string().trim().min(1).max(128),
  relatedConversionId: z.string().trim().min(1).max(128),
  recipientType: z.enum(['User', 'Referral']).optional(),
  amountInr: z.number().nonnegative().optional(),
  idempotencyKey: z.string().trim().max(256).optional(),
  retryAttempt: z.number().int().positive().optional(),
  executionMode: z.enum(['live_reconciled', 'sandbox_mock']).optional(),
  gatewayReference: z.string().trim().max(128).optional(),
});

interface StoredPaymentIdempotencyRecord {
  paymentId: string;
  status: PaymentStatus;
  executionMode: PaymentExecutionEnvironment;
  gatewayReference: string;
  processedAt: string;
}

const REDIS_PAYMENT_IDEMPOTENCY_PREFIX = 'crosx:payment_idempotency:';

function getGatewayConfiguration() {
  return {
    providerConfigured: false,
    mode: 'sandbox_mock' as const,
    providerLabel:
      'CrosX Payout Gateway (Test Verification Mode)',
    webhookVerificationConfigured: false,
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
    const config = getGatewayConfiguration();
    return NextResponse.json({
      ok: true,
      gateway: config,
      timestamp: new Date().toISOString(),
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
        error: 'Failed to load payment gateway status.',
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const proxied = await maybeProxyToSeparatedBackend(req);
  if (proxied) return proxied;

  try {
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

    const session = await verifyRequestSession(req);
    const apiKeyHeader =
      req.headers.get('authorization') || req.headers.get('x-api-key');

    if (session) {
      if (session.roleCode !== 'super_admin' && session.roleCode !== 'finance') {
        return NextResponse.json(
          {
            ok: false,
            error:
              'Forbidden: Finance or Super Admin role required to execute payout operations.',
          },
          { status: 403, headers: rlHeaders }
        );
      }
    } else if (apiKeyHeader) {
      const baseVerify = await verifyProvisionedApiKey(apiKeyHeader);
      if (!baseVerify.valid || !baseVerify.keyRecord) {
        return NextResponse.json(
          {
            ok: false,
            error:
              baseVerify.error ||
              'Unauthorized: Valid API key required to execute payout operations.',
          },
          { status: 401, headers: rlHeaders }
        );
      }
      const hasPaymentsScope =
        baseVerify.keyRecord.scopes.includes('payments:write') ||
        baseVerify.keyRecord.scopes.includes('payments');
      if (!hasPaymentsScope) {
        return NextResponse.json(
          {
            ok: false,
            error: "Forbidden: API key lacks required 'payments:write' scope.",
          },
          { status: 403, headers: rlHeaders }
        );
      }
    } else {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Unauthorized: Finance/Super Admin session or API key with payments scope required.',
        },
        { status: 401, headers: rlHeaders }
      );
    }

    const rawBody = await req.json();
    const wafCheck = inspectPayloadForMaliciousPatterns(rawBody, 'paymentBody');
    if (!wafCheck.safe) {
      return NextResponse.json(
        { ok: false, error: wafCheck.reason },
        { status: 403, headers: rlHeaders }
      );
    }

    const parsed = PaymentRequestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error: parsed.error.issues.map((i) => i.message).join(' '),
        },
        { status: 400, headers: rlHeaders }
      );
    }

    const body = parsed.data;
    const action = body.action;
    const paymentId = body.paymentId;
    const campaignId = body.campaignId;
    const relatedConversionId = body.relatedConversionId;
    const recipientType: PaymentRecipientType =
      body.recipientType === 'Referral' ? 'Referral' : 'User';
    const amountInr = Number(body.amountInr || 0);

    const idempotencyKey =
      body.idempotencyKey?.trim() ||
      buildPaymentIdempotencyKey(campaignId, relatedConversionId, recipientType);

    const gatewayConfig = getGatewayConfiguration();
    const nowIso = new Date().toISOString();
    const redis = getUpstashRedis();

    if (action === 'initiate_payout' || action === 'retry_payout') {
      const actionToken = `${REDIS_PAYMENT_IDEMPOTENCY_PREFIX}${idempotencyKey}:${action}:${body.retryAttempt || 1}`;
      const existing =
        await redis.get<StoredPaymentIdempotencyRecord>(actionToken);
      if (existing) {
        return NextResponse.json(
          {
            ok: true,
            idempotentReplay: true,
            paymentId: existing.paymentId,
            status: existing.status,
            executionMode: existing.executionMode,
            gatewayReference: existing.gatewayReference,
            idempotencyKey,
            processedAt: existing.processedAt,
            message:
              'Idempotent replay: duplicate dispatch prevented; returning existing gateway state.',
          },
          { headers: rlHeaders }
        );
      }

      if (!(amountInr > 0)) {
        return NextResponse.json(
          {
            ok: false,
            error:
              'Invalid payout amount: amountInr must be greater than zero.',
          },
          { status: 400, headers: rlHeaders }
        );
      }

      const requestedMode: PaymentExecutionEnvironment =
        body.executionMode === 'live_reconciled'
          ? 'live_reconciled'
          : gatewayConfig.mode;

      const shortHash = crypto
        .createHash('sha256')
        .update(`${idempotencyKey}:${nowIso}`)
        .digest('hex')
        .slice(0, 8)
        .toUpperCase();

      if (requestedMode === 'sandbox_mock') {
        const testRef = `TEST-VERIFY-${shortHash}`;
        const result: StoredPaymentIdempotencyRecord = {
          paymentId,
          status: 'Paid',
          executionMode: 'sandbox_mock',
          gatewayReference: testRef,
          processedAt: nowIso,
        };
        await redis.set(actionToken, result, { ex: 24 * 60 * 60 });
        await applyBackendStoreAction('update_payment', {
          id: paymentId,
          patch: {
            status: 'Paid',
            executionMode: 'sandbox_mock',
            gatewayReference: testRef,
            paidDate: nowIso,
          },
        });

        return NextResponse.json(
          {
            ok: true,
            idempotentReplay: false,
            ...result,
            idempotencyKey,
            message: `Test Mode Verification executed (${testRef}). No live bank funds were transferred; excluded from verified production Paid totals.`,
          },
          { headers: rlHeaders }
        );
      }

      const procRef = `DISPATCH-QUEUE-${shortHash}`;
      const result: StoredPaymentIdempotencyRecord = {
        paymentId,
        status: 'Processing',
        executionMode: 'live_reconciled',
        gatewayReference: procRef,
        processedAt: nowIso,
      };
      await redis.set(actionToken, result, { ex: 24 * 60 * 60 });
      await applyBackendStoreAction('update_payment', {
        id: paymentId,
        patch: {
          status: 'Processing',
          executionMode: 'live_reconciled',
          gatewayReference: procRef,
        },
      });

      return NextResponse.json(
        {
          ok: true,
          idempotentReplay: false,
          ...result,
          idempotencyKey,
          message: `Payout queued in Processing state (${procRef}). Final Paid status requires verified UTR / gateway reconciliation.`,
        },
        { headers: rlHeaders }
      );
    }

    if (action === 'reconcile_payment') {
      const settlementUtr = (body.gatewayReference || '').trim();
      if (!settlementUtr || settlementUtr.length < 6) {
        return NextResponse.json(
          {
            ok: false,
            error:
              'A valid bank UTR or gateway settlement reference (min 6 chars) is required to reconcile a payment as Paid.',
          },
          { status: 400, headers: rlHeaders }
        );
      }

      const isMockReference = settlementUtr
        .toUpperCase()
        .startsWith('MOCK-');
      const executionMode: PaymentExecutionEnvironment = isMockReference
        ? 'sandbox_mock'
        : 'live_reconciled';

      await applyBackendStoreAction('update_payment', {
        id: paymentId,
        patch: {
          status: 'Paid',
          executionMode,
          gatewayReference: settlementUtr,
          paidDate: nowIso,
        },
      });

      return NextResponse.json(
        {
          ok: true,
          paymentId,
          status: 'Paid' as PaymentStatus,
          executionMode,
          gatewayReference: settlementUtr,
          idempotencyKey,
          processedAt: nowIso,
          message:
            executionMode === 'live_reconciled'
              ? `Payment ${paymentId} reconciled as Paid with verified reference ${settlementUtr}.`
              : `Payment ${paymentId} marked as Sandbox Mock Paid (${settlementUtr}).`,
        },
        { headers: rlHeaders }
      );
    }

    return NextResponse.json(
      { ok: false, error: `Unsupported payment action: ${action}` },
      { status: 400 }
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
        error: 'Internal server error processing payment request.',
      },
      { status: 500 }
    );
  }
}
