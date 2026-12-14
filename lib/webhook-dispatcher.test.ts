import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dispatchRealtimeWebhooks,
  dispatchSingleWebhook,
  generateWebhookSigningSecret,
  interpolateOutboundWebhookUrl,
  isPrivateOrReservedIp,
  maskWebhookSecret,
  resolveAndValidateWebhookHost,
  signWebhookPayload,
  validateWebhookTargetUrl,
  verifyWebhookSignature,
  type OutboundWebhookEndpoint,
} from './webhook-dispatcher';
import {
  applyBackendStoreAction,
  createEmptyBackendStore,
  processTrackingPostbackIngestion,
} from './backend-tracking-engine';
import { DEFAULT_ADVANCED_OPTIONS } from './crosx-logic';

test('validateWebhookTargetUrl & isPrivateOrReservedIp block SSRF loopback, private IPv4/IPv6, metadata, and bad schemes', async () => {
  assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('10.20.30.40'), true);
  assert.equal(isPrivateOrReservedIp('172.16.0.1'), true);
  assert.equal(isPrivateOrReservedIp('192.168.1.10'), true);
  assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
  assert.equal(isPrivateOrReservedIp('::1'), true);
  assert.equal(isPrivateOrReservedIp('fe80::1'), true);
  assert.equal(isPrivateOrReservedIp('fc00::1'), true);
  assert.equal(isPrivateOrReservedIp('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('93.184.216.34'), false);

  assert.equal(validateWebhookTargetUrl('https://hooks.partner.example/crosx').valid, true);
  assert.equal(
    validateWebhookTargetUrl('https://hooks.partner.example/cb?click_id={click_id}&sub1={sub1}').valid,
    true
  );
  assert.equal(validateWebhookTargetUrl('http://127.0.0.1:3000/internal').valid, false);
  assert.equal(validateWebhookTargetUrl('http://169.254.169.254/latest/meta-data/').valid, false);
  assert.equal(validateWebhookTargetUrl('http://localhost/admin').valid, false);
  assert.equal(validateWebhookTargetUrl('http://[::1]/hook').valid, false);
  assert.equal(validateWebhookTargetUrl('ftp://hooks.partner.example/file').valid, false);
  assert.equal(validateWebhookTargetUrl('https://user:pass@hooks.partner.example/hook').valid, false);

  // DNS rebinding guard rejects hostnames resolving to private IPs
  const dnsRebindBlocked = await resolveAndValidateWebhookHost(
    'evil-rebind.example',
    async () => [{ address: '169.254.169.254', family: 4 }]
  );
  assert.equal(dnsRebindBlocked.safe, false);

  const dnsPublicAllowed = await resolveAndValidateWebhookHost(
    'hooks.partner.example',
    async () => [{ address: '93.184.216.34', family: 4 }]
  );
  assert.equal(dnsPublicAllowed.safe, true);
});

test('HMAC-SHA256 webhook signing, verification, secret masking, and macro URL interpolation', () => {
  const secret = generateWebhookSigningSecret();
  assert.equal(secret.startsWith('whsec_'), true);
  assert.equal(maskWebhookSecret(secret).includes('••••••••'), true);

  const ts = '1735000000';
  const body = JSON.stringify({ event: 'conversion.approved', payout: 120 });
  const sig = signWebhookPayload(secret, ts, body);
  assert.equal(sig.startsWith('sha256='), true);
  assert.equal(verifyWebhookSignature(secret, ts, body, sig), true);
  assert.equal(verifyWebhookSignature(secret, ts, body + 'tampered', sig), false);
  assert.equal(verifyWebhookSignature('wrong-secret', ts, body, sig), false);

  const resolvedUrl = interpolateOutboundWebhookUrl(
    'https://partner.tld/postback?click_id={click_id}&sub1={sub1}&offer_id={offer_id}&event={event}&payout={payout}&txn_id={txn_id}',
    {
      clickId: 'rahul@okaxis',
      subId: 'REF99',
      offerId: 'OFR-501',
      event: 'kyc_approved',
      payout: 150,
      txnId: 'TXN-88',
    }
  );
  assert.equal(
    resolvedUrl,
    'https://partner.tld/postback?click_id=rahul%40okaxis&sub1=REF99&offer_id=OFR-501&event=kyc_approved&payout=150&txn_id=TXN-88'
  );
});

test('dispatchSingleWebhook retries transient 5xx responses, signs headers, and blocks redirects', async () => {
  const secret = generateWebhookSigningSecret();
  const endpoint: OutboundWebhookEndpoint = {
    id: 'WHK-RETRY-1',
    name: 'Partner Retry Endpoint',
    url: 'https://hooks.partner.example/events',
    method: 'POST',
    events: ['conversion.approved'],
    campaignIds: [],
    enabled: true,
    signingSecret: secret,
    timeoutMs: 3000,
    maxRetries: 2,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    successCount: 0,
    failureCount: 0,
  };

  let callCount = 0;
  let capturedSig = '';
  let capturedTs = '';
  let capturedBody = '';
  const mockFetch = (async (_url: unknown, init?: RequestInit) => {
    callCount += 1;
    const hdrs = (init?.headers || {}) as Record<string, string>;
    capturedSig = hdrs['X-CrosX-Signature'] || '';
    capturedTs = hdrs['X-CrosX-Timestamp'] || '';
    capturedBody = String(init?.body || '');
    if (callCount === 1) {
      return new Response('Upstream busy', { status: 503 });
    }
    return new Response(JSON.stringify({ received: true }), { status: 200 });
  }) as unknown as typeof fetch;

  const log = await dispatchSingleWebhook(
    endpoint,
    'conversion.approved',
    { campaignId: 'CMP-1', clickId: 'user@upi', payout: 80 },
    {
      fetchImpl: mockFetch,
      dnsLookupImpl: async () => [{ address: '93.184.216.34', family: 4 }],
      retryBaseDelayMs: 0,
    }
  );

  assert.equal(log.status, 'delivered');
  assert.equal(log.httpStatus, 200);
  assert.equal(log.attempts, 2);
  assert.equal(verifyWebhookSignature(secret, capturedTs, capturedBody, capturedSig), true);

  // Redirect (302) must be rejected without following
  const redirectLog = await dispatchSingleWebhook(
    endpoint,
    'conversion.approved',
    { campaignId: 'CMP-1' },
    {
      fetchImpl: (async () => new Response('', { status: 302, headers: { location: 'http://127.0.0.1/secret' } })) as unknown as typeof fetch,
      dnsLookupImpl: async () => [{ address: '93.184.216.34', family: 4 }],
      retryBaseDelayMs: 0,
    }
  );
  assert.equal(redirectLog.status, 'failed');
  assert.equal(redirectLog.attempts, 1);
  assert.equal(redirectLog.errorMessage?.includes('Redirect'), true);
});

test('End-to-end real-time outbound webhooks fire on conversion postbacks, campaign alerts, and campaign scoping', async () => {
  const store = createEmptyBackendStore();
  store.campaigns.push({
    id: 'CMP-WH-1',
    offerId: 'OFR-WH-1',
    name: 'Webhook Demat Offer',
    brand: 'CrosX Fin',
    category: 'Finance',
    description: 'Webhook integration test campaign',
    status: 'active',
    startDate: '2026-01-01',
    endDate: '2027-01-01',
    totalCap: 1,
    unlimitedCap: false,
    dailyCap: 1,
    trackingMethod: 'S2S',
    trackingUrl: 'https://partner.example/go?click_id={c}&sub1={x}',
    clickTrackingEnabled: true,
    conversionTrackingEnabled: true,
    attributionWindowDays: 30,
    attributionModel: 'last_touch',
    conversionEvents: [
      {
        id: 'evt-kyc',
        name: 'KYC Approved',
        identifier: 'kyc_approved',
        description: 'KYC verified',
        active: true,
      },
    ],
    eventAlerts: [
      {
        id: 'ALT-CAP',
        eventIdentifier: 'kyc_approved',
        triggerCondition: 'cap_reached_threshold',
        thresholdValue: '80',
        severity: 'warning',
        channel: 'webhook_relay',
        enabled: true,
      },
    ],
    templateId: 'TPL-1',
    payoutType: 'CPA',
    advertiserPayout: 200,
    payoutAmount: 100,
    referralPayout: 25,
    currency: 'INR',
    exchangeRateToInr: 1,
    payableEventId: 'kyc_approved',
    conversionCondition: 'Complete KYC',
    advancedOptions: { ...DEFAULT_ADVANCED_OPTIONS },
    clicks: 1,
    conversions: 0,
    revenue: 0,
    payoutTotal: 0,
    createdAt: '2026-01-01',
  });

  // Create webhook subscribed to conversion.approved + campaign.alert_triggered via backend action
  const addRes = await applyBackendStoreAction(
    'add_outbound_webhook',
    {
      name: 'Live Ops Webhook',
      url: 'https://hooks.partner.example/realtime',
      method: 'POST',
      events: ['conversion.approved', 'campaign.alert_triggered'],
      campaignIds: ['CMP-WH-1'],
    },
    store
  );
  assert.equal(addRes.ok, true);
  assert.equal(store.outboundWebhooks.length, 1);

  // Also add a webhook scoped to a DIFFERENT campaign (must NOT fire for CMP-WH-1)
  await applyBackendStoreAction(
    'add_outbound_webhook',
    {
      name: 'Other Campaign Only',
      url: 'https://hooks.other.example/realtime',
      method: 'POST',
      events: ['conversion.approved'],
      campaignIds: ['CMP-OTHER-999'],
    },
    store
  );

  // SSRF URL rejected on creation
  const badRes = await applyBackendStoreAction(
    'add_outbound_webhook',
    {
      name: 'Bad Local Hook',
      url: 'http://127.0.0.1:8080/steal',
      method: 'POST',
      events: ['conversion.approved'],
    },
    store
  );
  assert.equal(badRes.ok, false);
  assert.equal(badRes.statusCode, 400);

  const receivedEvents: Array<{ url: string; event: string }> = [];
  const mockFetch = (async (url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body || '{}'));
    receivedEvents.push({ url: String(url), event: String(body.event || '') });
    return new Response('ok', { status: 200 });
  }) as unknown as typeof fetch;

  // Fire production conversion postback -> should dispatch conversion.approved AND campaign.alert_triggered (cap 1/1 = 100% >= 80%)
  const pbRes = await processTrackingPostbackIngestion(
    {
      mode: 'production',
      protocol: 'S2S',
      clickId: 'amit@okaxis',
      subId: 'REF55',
      offerId: 'OFR-WH-1',
      event: 'kyc_approved',
      txnId: 'TXN-WH-100',
      ip: '52.10.20.30',
      webhookDispatchOptions: {
        fetchImpl: mockFetch,
        dnsLookupImpl: async () => [{ address: '93.184.216.34', family: 4 }],
        retryBaseDelayMs: 0,
      },
    },
    store
  );

  assert.equal(pbRes.ok, true);
  assert.equal(
    receivedEvents.some(
      (e) => e.url === 'https://hooks.partner.example/realtime' && e.event === 'conversion.approved'
    ),
    true
  );
  assert.equal(
    receivedEvents.some(
      (e) => e.url === 'https://hooks.partner.example/realtime' && e.event === 'campaign.alert_triggered'
    ),
    true
  );
  assert.equal(
    receivedEvents.some((e) => e.url === 'https://hooks.other.example/realtime'),
    false
  );
  assert.equal(store.webhookDeliveries.length >= 2, true);
  assert.equal(store.outboundWebhooks.find((w) => w.name === 'Live Ops Webhook')?.successCount, 2);

  // Verify direct dispatchRealtimeWebhooks updates counters cleanly
  const directLogs = await dispatchRealtimeWebhooks(
    store.outboundWebhooks,
    'conversion.approved',
    { campaignId: 'CMP-WH-1', clickId: 'neha@ybl' },
    {
      fetchImpl: mockFetch,
      dnsLookupImpl: async () => [{ address: '93.184.216.34', family: 4 }],
      retryBaseDelayMs: 0,
    }
  );
  assert.equal(directLogs.length, 1);
  assert.equal(directLogs[0].status, 'delivered');
});
