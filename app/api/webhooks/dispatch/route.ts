import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  applyBackendStoreAction,
  getBackendStateSnapshot,
  loadBackendStoreFromSupabase,
  triggerOutboundWebhooksForStore,
  verifyProvisionedApiKey,
} from '@/lib/backend-tracking-engine';
import { verifyRequestSession } from '@/lib/session-server';
import { roleHasPermission } from '@/lib/auth-rbac';
import { isSameOriginMutationRequest } from '@/lib/edge-security';
import {
  ALL_OUTBOUND_WEBHOOK_EVENTS,
  maskWebhookSecret,
  type OutboundWebhookEventType,
} from '@/lib/webhook-dispatcher';
import {
  getConfiguredAllowedOrigins,
  maybeProxyToSeparatedBackend,
  verifyTrustedInternalProxyHeader,
} from '@/lib/backend-proxy';

export const runtime = 'nodejs';
export const maxDuration = 30;

const VALID_EVENTS = new Set<string>([
  ...ALL_OUTBOUND_WEBHOOK_EVENTS.map((e) => e.id),
  'webhook.test',
]);

const DispatchPostSchema = z.object({
  action: z.enum(['test', 'retry', 'dispatch_event']),
  webhookId: z.string().trim().max(64).optional(),
  deliveryId: z.string().trim().max(64).optional(),
  eventType: z.string().trim().max(64).optional(),
  campaignId: z.string().trim().max(64).optional(),
  data: z.record(z.string(), z.unknown()).optional(),
});

async function authorizeWebhookAdmin(
  req: NextRequest
): Promise<{ ok: true; actor: string } | { ok: false; status: number; error: string }> {
  const session = await verifyRequestSession(req);
  if (session) {
    if (!roleHasPermission(session.roleCode, 'postback:manage')) {
      return {
        ok: false,
        status: 403,
        error: 'Forbidden: postback:manage permission required for outbound webhooks.',
      };
    }
    return { ok: true, actor: `${session.fullName} (${session.roleDisplayName})` };
  }

  const rawKey =
    req.headers.get('x-api-key') ||
    (req.headers.get('authorization')?.startsWith('Bearer ')
      ? req.headers.get('authorization')!.slice(7)
      : null);
  if (rawKey) {
    const keyCheck = await verifyProvisionedApiKey(rawKey, 'postbacks:trigger');
    if (keyCheck.valid) {
      return { ok: true, actor: `API Key (${keyCheck.keyRecord?.name || 'Integration'})` };
    }
  }

  return {
    ok: false,
    status: 401,
    error: 'Unauthorized: Administrator session or API key with postbacks:trigger scope required.',
  };
}

export async function GET(req: NextRequest) {
  const proxied = await maybeProxyToSeparatedBackend(req);
  if (proxied) return proxied;

  try {
    const auth = await authorizeWebhookAdmin(req);
    if (!auth.ok) {
      return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
    }

    const snapshot = await getBackendStateSnapshot();
    const webhooks = (snapshot.outboundWebhooks || []).map((w) => ({
      ...w,
      signingSecret: maskWebhookSecret(w.signingSecret),
    }));
    const deliveries = snapshot.webhookDeliveries || [];
    const deliveredCount = deliveries.filter((d) => d.status === 'delivered').length;
    const failedCount = deliveries.filter((d) => d.status !== 'delivered').length;
    const avgLatencyMs =
      deliveries.length > 0
        ? Math.round(
            deliveries.reduce((acc, d) => acc + (d.latencyMs || 0), 0) /
              deliveries.length
          )
        : 0;

    return NextResponse.json({
      ok: true,
      summary: {
        activeWebhooks: webhooks.filter((w) => w.enabled).length,
        totalWebhooks: webhooks.length,
        totalDeliveries: deliveries.length,
        deliveredCount,
        failedCount,
        successRatePct:
          deliveries.length > 0
            ? Math.round((deliveredCount / deliveries.length) * 100)
            : 100,
        avgLatencyMs,
      },
      webhooks,
      deliveries,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to load outbound webhooks.',
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const proxied = await maybeProxyToSeparatedBackend(req);
  if (proxied) return proxied;

  try {
    const originAllowed = isSameOriginMutationRequest({
      origin: req.headers.get('origin'),
      referer: req.headers.get('referer'),
      host: req.headers.get('host'),
      forwardedHost: req.headers.get('x-forwarded-host'),
      trustedProxy: verifyTrustedInternalProxyHeader(req.headers),
      allowedOrigins: getConfiguredAllowedOrigins(),
      requestedWith: req.headers.get('x-requested-with'),
      hasBearerOrApiKey: Boolean(
        req.headers.get('authorization') || req.headers.get('x-api-key')
      ),
      hasSessionHeader: Boolean(
        req.headers.get('x-crosx-session') ||
          req.headers.get('x-crosx-session-token')
      ),
    });
    if (!originAllowed) {
      return NextResponse.json(
        { ok: false, error: 'Cross-origin webhook mutation blocked.' },
        { status: 403 }
      );
    }

    const auth = await authorizeWebhookAdmin(req);
    if (!auth.ok) {
      return NextResponse.json({ ok: false, error: auth.error }, { status: auth.status });
    }

    const rawBody = await req.json().catch(() => null);
    const parsed = DispatchPostSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error: parsed.error.issues[0]?.message || 'Invalid webhook dispatch payload.',
        },
        { status: 400 }
      );
    }

    const { action, webhookId, deliveryId, eventType, campaignId, data } = parsed.data;

    if (action === 'test') {
      if (!webhookId) {
        return NextResponse.json(
          { ok: false, error: 'webhookId is required for test dispatch.' },
          { status: 400 }
        );
      }
      const res = await applyBackendStoreAction(
        'test_outbound_webhook',
        { id: webhookId },
        auth.actor
      );
      return NextResponse.json(res, { status: res.statusCode });
    }

    if (action === 'retry') {
      if (!deliveryId) {
        return NextResponse.json(
          { ok: false, error: 'deliveryId is required to retry delivery.' },
          { status: 400 }
        );
      }
      const res = await applyBackendStoreAction(
        'retry_webhook_delivery',
        { deliveryId },
        auth.actor
      );
      return NextResponse.json(res, { status: res.statusCode });
    }

    // action === 'dispatch_event'
    if (!eventType || !VALID_EVENTS.has(eventType)) {
      return NextResponse.json(
        { ok: false, error: 'Unsupported or missing outbound webhook eventType.' },
        { status: 400 }
      );
    }

    const store = await loadBackendStoreFromSupabase();
    const deliveries = await triggerOutboundWebhooksForStore(
      store,
      eventType as OutboundWebhookEventType,
      {
        ...(data || {}),
        triggeredBy: auth.actor,
        timestamp: new Date().toISOString(),
      },
      { campaignId, forceEvenIfGlobalPaused: true }
    );

    return NextResponse.json({
      ok: true,
      dispatchedCount: deliveries.length,
      deliveredCount: deliveries.filter((d) => d.status === 'delivered').length,
      failedCount: deliveries.filter((d) => d.status !== 'delivered').length,
      deliveries,
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : 'Outbound webhook dispatch error.',
      },
      { status: 500 }
    );
  }
}
