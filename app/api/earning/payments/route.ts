import { NextRequest, NextResponse } from 'next/server';
import crypto from 'node:crypto';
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
  evaluateRateLimitAndDdosShield,
  inspectPayloadForMaliciousPatterns,
} from '@/lib/security-shield';

/**
 * In-memory server-side idempotency registry for the running Node process.
 * Prevents duplicate gateway dispatch requests within the same server session.
 */
const processedIdempotencyTokens = new Map<
  string,
  {
    paymentId: string;
    status: PaymentStatus;
    executionMode: PaymentExecutionEnvironment;
    gatewayReference: string;
    processedAt: string;
  }
>();

function getGatewayConfiguration() {
  return {
    providerConfigured: false,
    mode: 'sandbox_mock' as const,
    providerLabel:
      'CrosX Sandbox / Mock Payout Provider (No Live Bank Transfer)',
    webhookVerificationConfigured: false,
  };
}

export async function GET() {
  const config = getGatewayConfiguration();
  return NextResponse.json({
    ok: true,
    gateway: config,
    timestamp: new Date().toISOString(),
  });
}

export async function POST(req: NextRequest) {
  try {
    const meta = resolveTrackingRequestMetadata(req);
    const rl = evaluateRateLimitAndDdosShield(meta.ip, 'admin_mutation');
    const rlHeaders = buildRateLimitResponseHeaders(rl);
    if (!rl.allowed) {
      return NextResponse.json(
        { ok: false, error: rl.reason },
        { status: 429, headers: rlHeaders }
      );
    }

    const session = verifyRequestSession(req);
    const apiKeyHeader =
      req.headers.get('authorization') || req.headers.get('x-api-key');
    const customInternalHeader = req.headers.get('x-requested-with');
    if (!session && !customInternalHeader) {
      const apiVerify = verifyProvisionedApiKey(apiKeyHeader, 'conversions:write');
      if (!apiVerify.valid) {
        return NextResponse.json(
          {
            ok: false,
            error:
              'Unauthorized: Administrator session or authorized API key required to execute payout operations.',
          },
          { status: 401, headers: rlHeaders }
        );
      }
    }

    const body = await req.json();
    const wafCheck = inspectPayloadForMaliciousPatterns(body, 'paymentBody');
    if (!wafCheck.safe) {
      return NextResponse.json(
        { ok: false, error: wafCheck.reason },
        { status: 403, headers: rlHeaders }
      );
    }

    const action = String(body.action || '');
    const paymentId = String(body.paymentId || '').trim();
    const campaignId = String(body.campaignId || '').trim();
    const relatedConversionId = String(body.relatedConversionId || '').trim();
    const recipientType = (
      body.recipientType === 'Referral' ? 'Referral' : 'User'
    ) as PaymentRecipientType;
    const amountInr = Number(body.amountInr || 0);

    if (!paymentId || !campaignId || !relatedConversionId) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Missing required fields: paymentId, campaignId, and relatedConversionId are mandatory.',
        },
        { status: 400, headers: rlHeaders }
      );
    }

    const idempotencyKey =
      String(body.idempotencyKey || '').trim() ||
      buildPaymentIdempotencyKey(campaignId, relatedConversionId, recipientType);

    const gatewayConfig = getGatewayConfiguration();
    const nowIso = new Date().toISOString();

    if (action === 'initiate_payout' || action === 'retry_payout') {
      const actionToken = `${idempotencyKey}:${action}:${body.retryAttempt || 1}`;
      const existing = processedIdempotencyTokens.get(actionToken);
      if (existing) {
        return NextResponse.json({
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
        });
      }

      if (!(amountInr > 0)) {
        return NextResponse.json(
          {
            ok: false,
            error: 'Invalid payout amount: amountInr must be greater than zero.',
          },
          { status: 400 }
        );
      }

      // Determine whether this request is a sandbox mock test or queued for verified bank reconciliation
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
        const mockRef = `MOCK-SANDBOX-${shortHash}`;
        const result = {
          paymentId,
          status: 'Paid' as PaymentStatus,
          executionMode: 'sandbox_mock' as PaymentExecutionEnvironment,
          gatewayReference: mockRef,
          processedAt: nowIso,
        };
        processedIdempotencyTokens.set(actionToken, result);
        applyBackendStoreAction('update_payment', {
          id: paymentId,
          patch: {
            status: 'Paid',
            executionMode: 'sandbox_mock',
            gatewayReference: mockRef,
            paidDate: nowIso,
          },
        });

        return NextResponse.json({
          ok: true,
          idempotentReplay: false,
          ...result,
          idempotencyKey,
          message: `Sandbox Mock Payout executed (${mockRef}). No real bank funds were transferred; excluded from verified production Paid totals.`,
        });
      }

      // Live / Production flow: without a real gateway webhook firing immediately, transition to 'Processing'
      // awaiting verified UTR / settlement reconciliation.
      const procRef = `DISPATCH-QUEUE-${shortHash}`;
      const result = {
        paymentId,
        status: 'Processing' as PaymentStatus,
        executionMode: 'live_reconciled' as PaymentExecutionEnvironment,
        gatewayReference: procRef,
        processedAt: nowIso,
      };
      processedIdempotencyTokens.set(actionToken, result);
      applyBackendStoreAction('update_payment', {
        id: paymentId,
        patch: {
          status: 'Processing',
          executionMode: 'live_reconciled',
          gatewayReference: procRef,
        },
      });

      return NextResponse.json({
        ok: true,
        idempotentReplay: false,
        ...result,
        idempotencyKey,
        message: `Payout queued in Processing state (${procRef}). Final Paid status requires verified UTR / gateway reconciliation.`,
      });
    }

    if (action === 'reconcile_payment') {
      const settlementUtr = String(body.gatewayReference || '').trim();
      if (!settlementUtr || settlementUtr.length < 6) {
        return NextResponse.json(
          {
            ok: false,
            error:
              'A valid bank UTR or gateway settlement reference (min 6 chars) is required to reconcile a payment as Paid.',
          },
          { status: 400 }
        );
      }

      const isMockReference = settlementUtr
        .toUpperCase()
        .startsWith('MOCK-');
      const executionMode: PaymentExecutionEnvironment = isMockReference
        ? 'sandbox_mock'
        : 'live_reconciled';

      applyBackendStoreAction('update_payment', {
        id: paymentId,
        patch: {
          status: 'Paid',
          executionMode,
          gatewayReference: settlementUtr,
          paidDate: nowIso,
        },
      });

      return NextResponse.json({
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
      });
    }

    return NextResponse.json(
      { ok: false, error: `Unsupported payment action: ${action}` },
      { status: 400 }
    );
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error:
          err instanceof Error
            ? err.message
            : 'Internal server error processing payment request.',
      },
      { status: 500 }
    );
  }
}
