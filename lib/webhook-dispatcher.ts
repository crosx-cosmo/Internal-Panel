import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import {
  ALL_OUTBOUND_WEBHOOK_EVENTS,
  type OutboundWebhookDeliveryLog,
  type OutboundWebhookEndpoint,
  type OutboundWebhookEventType,
  type WebhookEventEnvelope,
} from './webhook-types';

export {
  ALL_OUTBOUND_WEBHOOK_EVENTS,
  type OutboundWebhookDeliveryLog,
  type OutboundWebhookEndpoint,
  type OutboundWebhookEventType,
  type WebhookEventEnvelope,
};

const FORBIDDEN_HEADER_NAMES = new Set([
  'host',
  'content-length',
  'transfer-encoding',
  'connection',
  'upgrade',
  'proxy-authorization',
  'cookie',
  'x-crosx-signature',
  'x-crosx-timestamp',
  'x-crosx-event',
  'x-crosx-webhook-id',
  'x-crosx-delivery-id',
]);

export function generateWebhookSigningSecret(): string {
  return `whsec_${crypto.randomBytes(24).toString('hex')}`;
}

export function maskWebhookSecret(secret?: string | null): string {
  const clean = (secret || '').trim();
  if (!clean) return 'whsec_••••••••';
  if (clean.length <= 10) return 'whsec_••••••••';
  return `${clean.slice(0, 6)}••••••••${clean.slice(-4)}`;
}

function parseIpv4ToInt(ip: string): number | null {
  const parts = ip.trim().split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (!Number.isInteger(octet) || octet < 0 || octet > 255) return null;
    value = ((value << 8) | octet) >>> 0;
  }
  return value;
}

function isPrivateOrReservedIpv4(ip: string): boolean {
  const num = parseIpv4ToInt(ip);
  if (num === null) return false;
  const inRange = (base: string, prefix: number) => {
    const baseNum = parseIpv4ToInt(base);
    if (baseNum === null) return false;
    const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
    return (num & mask) === (baseNum & mask);
  };
  return (
    inRange('0.0.0.0', 8) ||
    inRange('10.0.0.0', 8) ||
    inRange('100.64.0.0', 10) ||
    inRange('127.0.0.0', 8) ||
    inRange('169.254.0.0', 16) ||
    inRange('172.16.0.0', 12) ||
    inRange('192.0.0.0', 24) ||
    inRange('192.0.2.0', 24) ||
    inRange('192.168.0.0', 16) ||
    inRange('198.18.0.0', 15) ||
    inRange('224.0.0.0', 4) ||
    inRange('240.0.0.0', 4)
  );
}

/**
 * Checks whether an IPv4 or IPv6 literal belongs to loopback, private, link-local,
 * carrier-grade NAT, metadata, or reserved address space.
 */
export function isPrivateOrReservedIp(rawIp: string): boolean {
  const cleaned = (rawIp || '').trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!cleaned) return true;

  if (parseIpv4ToInt(cleaned) !== null) {
    return isPrivateOrReservedIpv4(cleaned);
  }

  // IPv4-mapped IPv6 addresses (e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1)
  if (cleaned.startsWith('::ffff:')) {
    const mapped = cleaned.slice('::ffff:'.length);
    if (parseIpv4ToInt(mapped) !== null) {
      return isPrivateOrReservedIpv4(mapped);
    }
    const hexMatch = mapped.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
    if (hexMatch) {
      const hi = Number.parseInt(hexMatch[1], 16);
      const lo = Number.parseInt(hexMatch[2], 16);
      const v4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      return isPrivateOrReservedIpv4(v4);
    }
  }

  // IPv6 loopback, unspecified, link-local (fe80::/10), unique local (fc00::/7), multicast (ff00::/8)
  if (
    cleaned === '::' ||
    cleaned === '::1' ||
    cleaned === '0:0:0:0:0:0:0:1' ||
    cleaned === '0:0:0:0:0:0:0:0' ||
    /^fe[89ab][0-9a-f]:/i.test(cleaned) ||
    /^f[cd][0-9a-f]{2}:/i.test(cleaned) ||
    /^ff[0-9a-f]{2}:/i.test(cleaned)
  ) {
    return true;
  }

  return false;
}

/**
 * Validates an outbound webhook URL for safe HTTP/HTTPS delivery and blocks
 * loopback, private, link-local, and cloud metadata destinations.
 */
export function validateWebhookTargetUrl(rawUrl: string): {
  valid: boolean;
  normalizedUrl: string | null;
  error: string | null;
} {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, normalizedUrl: null, error: 'Webhook URL cannot be empty.' };
  }
  if (trimmed.length > 1024) {
    return { valid: false, normalizedUrl: null, error: 'Webhook URL exceeds 1024 characters.' };
  }

  // Temporarily neutralize {macro} placeholders in query strings so URL parser succeeds
  const parseable = trimmed.replace(/\{([a-zA-Z0-9_]+)\}/g, '__macro_$1__');
  let parsed: URL;
  try {
    parsed = new URL(parseable);
  } catch {
    return { valid: false, normalizedUrl: null, error: 'Invalid webhook URL syntax.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      valid: false,
      normalizedUrl: null,
      error: 'Only HTTP and HTTPS webhook URLs are allowed.',
    };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      normalizedUrl: null,
      error: 'Embedded URL credentials are not allowed in webhook URLs.',
    };
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal' ||
    host === 'metadata' ||
    host.includes('__macro_')
  ) {
    return {
      valid: false,
      normalizedUrl: null,
      error: 'Loopback, local, dynamic-host, and internal metadata hosts are blocked.',
    };
  }

  // Block raw IPv4/IPv6 literals in private or reserved space
  if (parseIpv4ToInt(host) !== null || host.includes(':')) {
    if (isPrivateOrReservedIp(host)) {
      return {
        valid: false,
        normalizedUrl: null,
        error: 'Private, loopback, link-local, or reserved IP destinations are blocked.',
      };
    }
  }

  return {
    valid: true,
    normalizedUrl: trimmed,
    error: null,
  };
}

export type DnsLookupFn = (
  hostname: string
) => Promise<Array<{ address: string; family?: number }>>;

const defaultDnsLookup: DnsLookupFn = async (hostname: string) => {
  const results = await dns.lookup(hostname, { all: true });
  return Array.isArray(results) ? results : [];
};

/**
 * Resolves a webhook hostname via DNS and verifies every returned IP address
 * is public (mitigating DNS-rebinding attacks against private/metadata ranges).
 */
export async function resolveAndValidateWebhookHost(
  hostname: string,
  dnsLookupImpl: DnsLookupFn = defaultDnsLookup
): Promise<{ safe: boolean; error: string | null }> {
  const cleanHost = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (parseIpv4ToInt(cleanHost) !== null || cleanHost.includes(':')) {
    if (isPrivateOrReservedIp(cleanHost)) {
      return { safe: false, error: 'Destination IP belongs to a private or reserved network.' };
    }
    return { safe: true, error: null };
  }

  try {
    const records = await dnsLookupImpl(cleanHost);
    if (!records || records.length === 0) {
      return { safe: false, error: `Unable to resolve hostname "${cleanHost}".` };
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        return {
          safe: false,
          error: `Hostname "${cleanHost}" resolved to a blocked private/internal IP address.`,
        };
      }
    }
    return { safe: true, error: null };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'DNS lookup failed';
    return { safe: false, error: `DNS resolution failed for "${cleanHost}": ${message}` };
  }
}

/**
 * Computes an HMAC-SHA256 webhook signature over `${timestampSec}.${rawBody}`.
 */
export function signWebhookPayload(
  secret: string,
  timestampSec: string,
  rawBody: string
): string {
  const digest = crypto
    .createHmac('sha256', secret)
    .update(`${timestampSec}.${rawBody}`)
    .digest('hex');
  return `sha256=${digest}`;
}

/**
 * Timing-safe verification of an inbound/receiver X-CrosX-Signature header.
 */
export function verifyWebhookSignature(
  secret: string,
  timestampSec: string,
  rawBody: string,
  providedSignature: string
): boolean {
  if (!secret || !timestampSec || !providedSignature) return false;
  const expected = signWebhookPayload(secret, timestampSec, rawBody);
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(providedSignature.trim(), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Replaces outbound webhook URL macros (e.g. `{click_id}`, `{sub_id}`, `{sub1}`,
 * `{offer_id}`, `{campaign_id}`, `{event}`, `{payout}`, `{txn_id}`, `{status}`, `{timestamp}`)
 * with URL-encoded event values.
 */
export function interpolateOutboundWebhookUrl(
  templateUrl: string,
  data: Record<string, unknown>
): string {
  const flatValues: Record<string, string> = {};
  const setVal = (key: string, val: unknown) => {
    if (val === undefined || val === null) return;
    if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') {
      flatValues[key.toLowerCase()] = String(val);
    }
  };

  for (const [k, v] of Object.entries(data)) {
    setVal(k, v);
  }

  // Helpful aliases so affiliate receivers can use standard postback tokens
  const clickIdVal = data.clickId ?? data.click_id;
  const subIdVal = data.subId ?? data.sub_id ?? data.sub1;
  const offerIdVal = data.offerId ?? data.offer_id;
  const campaignIdVal = data.campaignId ?? data.campaign_id;
  const eventVal = data.eventType ?? data.event;
  const txnIdVal = data.txnId ?? data.txId ?? data.conversionId ?? data.txn_id;
  const payoutVal = data.payout ?? data.revenue;
  const statusVal = data.status;
  const tsVal = data.timestamp ?? new Date().toISOString();

  setVal('click_id', clickIdVal);
  setVal('c', clickIdVal);
  setVal('sub_id', subIdVal);
  setVal('sub1', subIdVal);
  setVal('x', subIdVal);
  setVal('offer_id', offerIdVal);
  setVal('campaign_id', campaignIdVal);
  setVal('event', eventVal);
  setVal('txn_id', txnIdVal);
  setVal('tx_id', txnIdVal);
  setVal('payout', payoutVal);
  setVal('status', statusVal);
  setVal('timestamp', tsVal);

  return templateUrl.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, token: string) => {
    const found = flatValues[token.toLowerCase()];
    if (found === undefined) return '';
    return encodeURIComponent(found);
  });
}

export function sanitizeCustomWebhookHeaders(
  headers?: Record<string, string>
): Record<string, string> {
  if (!headers || typeof headers !== 'object') return {};
  const result: Record<string, string> = {};
  let count = 0;
  for (const [rawKey, rawVal] of Object.entries(headers)) {
    if (count >= 10) break;
    const key = rawKey.trim();
    const val = String(rawVal ?? '').replace(/[\r\n\u0000-\u001F]/g, '').trim();
    if (!key || !val) continue;
    if (!/^[a-zA-Z0-9-]{2,64}$/.test(key)) continue;
    if (FORBIDDEN_HEADER_NAMES.has(key.toLowerCase())) continue;
    result[key] = val.slice(0, 256);
    count += 1;
  }
  return result;
}

export function buildWebhookEventEnvelope(
  eventType: OutboundWebhookEventType,
  data: Record<string, unknown>,
  deliveryId?: string
): WebhookEventEnvelope {
  return {
    id:
      deliveryId ||
      `evt_${Date.now().toString(36)}_${crypto.randomBytes(4).toString('hex')}`,
    event: eventType,
    occurred_at: new Date().toISOString(),
    source: 'crosx.tracking.engine',
    data,
  };
}

export function matchWebhookSubscriptions(
  endpoints: OutboundWebhookEndpoint[],
  eventType: OutboundWebhookEventType,
  campaignId?: string
): OutboundWebhookEndpoint[] {
  const normCampaign = (campaignId || '').trim().toLowerCase();
  return endpoints.filter((ep) => {
    if (!ep.enabled) return false;
    if (eventType !== 'webhook.test' && !ep.events.includes(eventType)) {
      return false;
    }
    if (
      eventType !== 'webhook.test' &&
      Array.isArray(ep.campaignIds) &&
      ep.campaignIds.length > 0
    ) {
      if (!normCampaign) return false;
      return ep.campaignIds.some((cid) => cid.trim().toLowerCase() === normCampaign);
    }
    return true;
  });
}

function sanitizeResponseSnippet(raw: string): string {
  return raw
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 320);
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface DispatchWebhookOptions {
  fetchImpl?: typeof fetch;
  dnsLookupImpl?: DnsLookupFn;
  /** Base retry backoff in ms (exponentially doubled per retry; default 250ms, 0 in unit tests) */
  retryBaseDelayMs?: number;
  /** Skip live DNS lookup ONLY when using an injected mock fetch in tests */
  skipDnsLookup?: boolean;
}

/**
 * Dispatches a single real-time outbound webhook delivery with SSRF protection,
 * HMAC-SHA256 signing, bounded timeout, and exponential backoff retries on 429/5xx/network errors.
 */
export async function dispatchSingleWebhook(
  endpoint: OutboundWebhookEndpoint,
  eventType: OutboundWebhookEventType,
  data: Record<string, unknown>,
  options: DispatchWebhookOptions = {}
): Promise<OutboundWebhookDeliveryLog> {
  const startedAt = Date.now();
  const deliveryId = `DLV-${Date.now().toString(36).toUpperCase()}-${crypto
    .randomBytes(3)
    .toString('hex')
    .toUpperCase()}`;
  const dispatchedAt = new Date().toISOString();
  const resolvedUrl = interpolateOutboundWebhookUrl(endpoint.url, data);
  const campaignId =
    typeof data.campaignId === 'string'
      ? data.campaignId
      : typeof data.campaign_id === 'string'
        ? data.campaign_id
        : undefined;
  const conversionId =
    typeof data.conversionId === 'string'
      ? data.conversionId
      : typeof data.id === 'string' && eventType.startsWith('conversion.')
        ? data.id
        : undefined;

  const urlCheck = validateWebhookTargetUrl(resolvedUrl);
  if (!urlCheck.valid || !urlCheck.normalizedUrl) {
    return {
      id: deliveryId,
      webhookId: endpoint.id,
      webhookName: endpoint.name,
      eventType,
      targetUrl: resolvedUrl,
      method: endpoint.method,
      status: 'blocked',
      httpStatus: null,
      attempts: 0,
      latencyMs: Math.max(1, Date.now() - startedAt),
      campaignId,
      conversionId,
      errorMessage: urlCheck.error || 'Blocked unsafe webhook URL.',
      responseSnippet: null,
      signaturePreview: null,
      payloadSummary: data,
      dispatchedAt,
    };
  }

  if (!options.skipDnsLookup) {
    const parsedHost = new URL(urlCheck.normalizedUrl).hostname;
    const dnsCheck = await resolveAndValidateWebhookHost(
      parsedHost,
      options.dnsLookupImpl
    );
    if (!dnsCheck.safe) {
      return {
        id: deliveryId,
        webhookId: endpoint.id,
        webhookName: endpoint.name,
        eventType,
        targetUrl: urlCheck.normalizedUrl,
        method: endpoint.method,
        status: 'blocked',
        httpStatus: null,
        attempts: 0,
        latencyMs: Math.max(1, Date.now() - startedAt),
        campaignId,
        conversionId,
        errorMessage: dnsCheck.error || 'Destination host blocked by security policy.',
        responseSnippet: null,
        signaturePreview: null,
        payloadSummary: data,
        dispatchedAt,
      };
    }
  }

  const envelope = buildWebhookEventEnvelope(eventType, data, deliveryId);
  const rawBody = JSON.stringify(envelope);
  const timestampSec = String(Math.floor(Date.now() / 1000));
  const signature = signWebhookPayload(
    endpoint.signingSecret || generateWebhookSigningSecret(),
    timestampSec,
    endpoint.method === 'GET' ? urlCheck.normalizedUrl : rawBody
  );
  const signaturePreview = `${signature.slice(0, 17)}...`;

  const timeoutMs = Math.min(10_000, Math.max(1_000, endpoint.timeoutMs || 4_000));
  const maxRetries = Math.min(3, Math.max(0, Number.isFinite(endpoint.maxRetries) ? endpoint.maxRetries : 2));
  const maxAttempts = 1 + maxRetries;
  const retryBaseDelayMs =
    typeof options.retryBaseDelayMs === 'number' ? options.retryBaseDelayMs : 250;
  const fetchFn = options.fetchImpl || fetch;
  const customHeaders = sanitizeCustomWebhookHeaders(endpoint.customHeaders);

  let lastHttpStatus: number | null = null;
  let lastError: string | null = null;
  let lastSnippet: string | null = null;
  let attempts = 0;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    attempts = attempt;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const headers: Record<string, string> = {
        ...customHeaders,
        'User-Agent': 'CrosX-Webhook-Dispatcher/2.0',
        'X-CrosX-Webhook-Id': endpoint.id,
        'X-CrosX-Delivery-Id': deliveryId,
        'X-CrosX-Event': eventType,
        'X-CrosX-Timestamp': timestampSec,
        'X-CrosX-Signature': signature,
        'X-CrosX-Attempt': String(attempt),
      };
      if (endpoint.method === 'POST') {
        headers['Content-Type'] = 'application/json';
      }

      const res = await fetchFn(urlCheck.normalizedUrl, {
        method: endpoint.method,
        headers,
        body: endpoint.method === 'POST' ? rawBody : undefined,
        redirect: 'manual',
        signal: controller.signal,
      });

      clearTimeout(timer);
      lastHttpStatus = res.status;

      let text = '';
      try {
        text = await res.text();
      } catch {
        text = '';
      }
      lastSnippet = text ? sanitizeResponseSnippet(text) : `HTTP ${res.status}`;

      if (res.status >= 200 && res.status < 300) {
        return {
          id: deliveryId,
          webhookId: endpoint.id,
          webhookName: endpoint.name,
          eventType,
          targetUrl: urlCheck.normalizedUrl,
          method: endpoint.method,
          status: 'delivered',
          httpStatus: res.status,
          attempts,
          latencyMs: Math.max(1, Date.now() - startedAt),
          campaignId,
          conversionId,
          errorMessage: null,
          responseSnippet: lastSnippet,
          signaturePreview,
          payloadSummary: data,
          dispatchedAt,
        };
      }

      // Block 3xx redirects rather than following to potentially private targets
      if (res.status >= 300 && res.status < 400) {
        lastError = `Redirect (HTTP ${res.status}) rejected for outbound webhook safety.`;
        break;
      }

      lastError = `Receiver responded with HTTP ${res.status}.`;
      // Retry only on 408, 429, or 5xx transient server errors
      const retryable = res.status === 408 || res.status === 429 || res.status >= 500;
      if (!retryable || attempt >= maxAttempts) {
        break;
      }
    } catch (err) {
      clearTimeout(timer);
      const isAbort = err instanceof Error && err.name === 'AbortError';
      lastError = isAbort
        ? `Webhook request timed out after ${timeoutMs}ms.`
        : err instanceof Error
          ? err.message
          : 'Network error during webhook dispatch.';
      if (attempt >= maxAttempts) {
        break;
      }
    }

    await sleep(retryBaseDelayMs * Math.pow(2, attempt - 1));
  }

  return {
    id: deliveryId,
    webhookId: endpoint.id,
    webhookName: endpoint.name,
    eventType,
    targetUrl: urlCheck.normalizedUrl,
    method: endpoint.method,
    status: 'failed',
    httpStatus: lastHttpStatus,
    attempts,
    latencyMs: Math.max(1, Date.now() - startedAt),
    campaignId,
    conversionId,
    errorMessage: lastError || 'Webhook delivery failed.',
    responseSnippet: lastSnippet,
    signaturePreview,
    payloadSummary: data,
    dispatchedAt,
  };
}

/**
 * Concurrently dispatches a real-time event to all matching enabled outbound webhook endpoints,
 * updating endpoint delivery counters in place and returning the delivery log entries.
 */
export async function dispatchRealtimeWebhooks(
  endpoints: OutboundWebhookEndpoint[],
  eventType: OutboundWebhookEventType,
  data: Record<string, unknown>,
  options: DispatchWebhookOptions & { campaignId?: string } = {}
): Promise<OutboundWebhookDeliveryLog[]> {
  const campaignId =
    options.campaignId ||
    (typeof data.campaignId === 'string'
      ? data.campaignId
      : typeof data.campaign_id === 'string'
        ? data.campaign_id
        : undefined);

  const matched = matchWebhookSubscriptions(endpoints, eventType, campaignId);
  if (matched.length === 0) return [];

  const settled = await Promise.allSettled(
    matched.map((ep) => dispatchSingleWebhook(ep, eventType, data, options))
  );

  const logs: OutboundWebhookDeliveryLog[] = [];
  for (let i = 0; i < settled.length; i++) {
    const outcome = settled[i];
    const ep = matched[i];
    if (outcome.status === 'fulfilled') {
      const log = outcome.value;
      logs.push(log);
      ep.lastTriggeredAt = log.dispatchedAt;
      ep.lastStatus = log.status;
      if (log.status === 'delivered') {
        ep.successCount = (ep.successCount || 0) + 1;
      } else {
        ep.failureCount = (ep.failureCount || 0) + 1;
      }
    }
  }
  return logs;
}
