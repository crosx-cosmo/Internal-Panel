import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { NextRequest } from 'next/server';
import { getSupabaseServerClient } from './supabase';
import {
  inspectPayloadForMaliciousPatterns,
  sanitizeUntrustedString,
  signClickAttributionToken,
  validateConversionIntegrityAgainstFakeEvents,
} from './security-shield';
import {
  type SubmissionRecord,
  type ClickRecord,
  type ConversionRecord,
  type GlobalPostbackConfig,
  type IpWhitelistRecord,
  type TemplateRecord,
  type ApiKeyRecord,
  type ActivityLogItem,
  INITIAL_CAMPAIGNS,
  INITIAL_REFERRALS,
  INITIAL_TRACKERS,
  INITIAL_TRACKER_OPEN_EVENTS,
  INITIAL_SUBMISSIONS,
  INITIAL_CLICKS,
  INITIAL_CONVERSIONS,
  INITIAL_POSTBACK_CONFIG,
  INITIAL_IP_WHITELIST,
  INITIAL_TEMPLATES,
  INITIAL_API_KEYS,
  INITIAL_PAYMENTS,
  INITIAL_BILLINGS,
  INITIAL_ACTIVITY_LOGS,
} from './mock-data';
import {
  DEFAULT_EXCHANGE_RATES_TO_INR,
  roundPaise,
  validateAndNormalizeUpiId,
  maskIpAddress,
  isValidIPv4OrCIDR,
  isAutomatedOrBotUserAgent,
  evaluateUniversalTrackerOpenEvent,
  evaluateUnifiedPostbackEvent,
  calculateDashboardKPIs,
  calculatePaymentSummaryMetrics,
  calculateRevenueSummaryMetrics,
  validateTemplatePreviewSubmission,
  evaluateUniversalCampaignTracker,
  evaluateUniversalReferralTracker,
  getCampaignUnitPayoutInINR,
  getCampaignAdvertiserPayoutInINR,
  getCampaignEffectiveReferralPayoutInINR,
  type CampaignRecord,
  type ReferralRecord,
  type ReferralStatus,
  type TrackerRecord,
  type TrackerStatus,
  type TrackingMethod,
  type UniversalTrackerOpenEvent,
  type UniversalTrackerOpenEventType,
  type PaymentRecord,
  type BillingTransactionRecord,
  type BillingTransactionStatus,
  type SupportedCurrency,
  type ExchangeRateTable,
  type UnifiedPostbackEvaluationResult,
} from './crosx-logic';

export interface BackendSystemSettings {
  workspaceName: string;
  defaultCurrency: SupportedCurrency;
  exchangeRates: ExchangeRateTable;
  defaultAttributionWindow: number;
  strictFraudFiltering: boolean;
  autoRetryFailedPostbacks: boolean;
  slackWebhookAlerts: boolean;
  dailyDigestEmail: boolean;
  capThresholdAlertPercent: number;
  compactTableDensity: boolean;
}

export const INITIAL_BACKEND_SETTINGS: BackendSystemSettings = {
  workspaceName: 'CrosX Global Operations',
  defaultCurrency: 'INR',
  exchangeRates: { ...DEFAULT_EXCHANGE_RATES_TO_INR },
  defaultAttributionWindow: 30,
  strictFraudFiltering: true,
  autoRetryFailedPostbacks: true,
  slackWebhookAlerts: true,
  dailyDigestEmail: false,
  capThresholdAlertPercent: 85,
  compactTableDensity: false,
};

export interface TrackingEngineTelemetryLog {
  id: string;
  timestamp: string;
  protocol: TrackingMethod | 'CLICK' | 'SUBMISSION' | 'REFERRAL' | 'TRACKER_EVAL';
  endpoint: string;
  campaignId: string;
  clickId: string;
  txnId: string;
  event: string;
  statusCode: number;
  outcome:
    | 'accepted'
    | 'duplicate_blocked'
    | 'ip_rejected'
    | 'validation_failed'
    | 'ssrf_blocked'
    | 'waf_blocked'
    | 'fake_event_blocked';
  clientIpMasked: string;
  latencyMs: number;
  message: string;
}

export interface ProvisionedApiKeySecretRecord {
  keyId: string;
  keyHash: string;
  scopes: string[];
}

export interface BackendOperationalStore {
  campaigns: CampaignRecord[];
  referrals: ReferralRecord[];
  trackers: TrackerRecord[];
  trackerOpenEvents: UniversalTrackerOpenEvent[];
  submissions: SubmissionRecord[];
  clicks: ClickRecord[];
  conversions: ConversionRecord[];
  postbackConfig: GlobalPostbackConfig;
  ipWhitelist: IpWhitelistRecord[];
  templates: TemplateRecord[];
  apiKeys: ApiKeyRecord[];
  apiKeySecrets: ProvisionedApiKeySecretRecord[];
  payments: PaymentRecord[];
  billings: BillingTransactionRecord[];
  activityLogs: ActivityLogItem[];
  trackingTelemetryLogs: TrackingEngineTelemetryLog[];
  settings: BackendSystemSettings;
  engineBootTimestamp: string;
  totalProcessedEvents: number;
}

export function hashApiKeySecret(rawSecret: string): string {
  return crypto
    .createHash('sha256')
    .update(`crosx_api_key_salt_v1:${rawSecret.trim()}`)
    .digest('hex');
}

declare global {
  var __CROSX_BACKEND_STORE__: BackendOperationalStore | undefined;
}

const BACKEND_STORE_DISK_PATH = path.join(
  '/tmp',
  'crosx_production_backend_store_v1.json'
);

function createInitialBackendStore(): BackendOperationalStore {
  return {
    campaigns: structuredClone(INITIAL_CAMPAIGNS),
    referrals: structuredClone(INITIAL_REFERRALS),
    trackers: structuredClone(INITIAL_TRACKERS),
    trackerOpenEvents: structuredClone(INITIAL_TRACKER_OPEN_EVENTS),
    submissions: structuredClone(INITIAL_SUBMISSIONS),
    clicks: structuredClone(INITIAL_CLICKS),
    conversions: structuredClone(INITIAL_CONVERSIONS),
    postbackConfig: structuredClone(INITIAL_POSTBACK_CONFIG),
    ipWhitelist: structuredClone(INITIAL_IP_WHITELIST),
    templates: structuredClone(INITIAL_TEMPLATES),
    apiKeys: structuredClone(INITIAL_API_KEYS),
    apiKeySecrets: [],
    payments: structuredClone(INITIAL_PAYMENTS),
    billings: structuredClone(INITIAL_BILLINGS),
    activityLogs: structuredClone(INITIAL_ACTIVITY_LOGS),
    trackingTelemetryLogs: [],
    settings: structuredClone(INITIAL_BACKEND_SETTINGS),
    engineBootTimestamp: new Date().toISOString(),
    totalProcessedEvents: 0,
  };
}

function loadBackendStoreFromDisk(): BackendOperationalStore | null {
  try {
    if (!fs.existsSync(BACKEND_STORE_DISK_PATH)) return null;
    const raw = fs.readFileSync(BACKEND_STORE_DISK_PATH, 'utf8');
    if (!raw.trim()) return null;
    const parsed = JSON.parse(raw) as Partial<BackendOperationalStore>;
    if (!parsed || typeof parsed !== 'object') return null;
    const base = createInitialBackendStore();
    return {
      ...base,
      ...parsed,
      campaigns: Array.isArray(parsed.campaigns) ? parsed.campaigns : base.campaigns,
      referrals: Array.isArray(parsed.referrals) ? parsed.referrals : base.referrals,
      trackers: Array.isArray(parsed.trackers) ? parsed.trackers : base.trackers,
      trackerOpenEvents: Array.isArray(parsed.trackerOpenEvents)
        ? parsed.trackerOpenEvents
        : base.trackerOpenEvents,
      submissions: Array.isArray(parsed.submissions) ? parsed.submissions : base.submissions,
      clicks: Array.isArray(parsed.clicks) ? parsed.clicks : base.clicks,
      conversions: Array.isArray(parsed.conversions) ? parsed.conversions : base.conversions,
      postbackConfig: parsed.postbackConfig
        ? {
            ...base.postbackConfig,
            ...parsed.postbackConfig,
            canonicalIngestUrl:
              parsed.postbackConfig.canonicalIngestUrl?.startsWith('http')
                ? parsed.postbackConfig.canonicalIngestUrl
                : base.postbackConfig.canonicalIngestUrl,
            url:
              parsed.postbackConfig.url?.startsWith('http')
                ? parsed.postbackConfig.url
                : base.postbackConfig.url,
            methodAdapters: base.postbackConfig.methodAdapters,
          }
        : base.postbackConfig,
      ipWhitelist: Array.isArray(parsed.ipWhitelist) ? parsed.ipWhitelist : base.ipWhitelist,
      templates: Array.isArray(parsed.templates) ? parsed.templates : base.templates,
      apiKeys: Array.isArray(parsed.apiKeys) ? parsed.apiKeys : base.apiKeys,
      apiKeySecrets: Array.isArray(parsed.apiKeySecrets)
        ? parsed.apiKeySecrets
        : base.apiKeySecrets,
      payments: Array.isArray(parsed.payments) ? parsed.payments : base.payments,
      billings: Array.isArray(parsed.billings) ? parsed.billings : base.billings,
      activityLogs: Array.isArray(parsed.activityLogs)
        ? parsed.activityLogs
        : base.activityLogs,
      trackingTelemetryLogs: Array.isArray(parsed.trackingTelemetryLogs)
        ? parsed.trackingTelemetryLogs
        : base.trackingTelemetryLogs,
      settings: parsed.settings
        ? { ...base.settings, ...parsed.settings }
        : base.settings,
      totalProcessedEvents:
        typeof parsed.totalProcessedEvents === 'number'
          ? parsed.totalProcessedEvents
          : 0,
    };
  } catch {
    return null;
  }
}

export function persistBackendStoreToDisk(): void {
  try {
    const store = globalThis.__CROSX_BACKEND_STORE__;
    if (!store) return;
    fs.writeFileSync(BACKEND_STORE_DISK_PATH, JSON.stringify(store), 'utf8');
  } catch {
    // Non-fatal in read-only serverless environments
  }
}

function syncRecordToSupabaseAsync(
  table: string,
  operation: 'upsert' | 'delete',
  recordOrId: Record<string, unknown> | string
): void {
  try {
    const supabase = getSupabaseServerClient();
    if (!supabase) return;
    if (operation === 'delete' && typeof recordOrId === 'string') {
      void supabase
        .from(table)
        .delete()
        .eq('id', recordOrId)
        .then(() => undefined, () => undefined);
    } else if (operation === 'upsert' && typeof recordOrId === 'object') {
      void supabase
        .from(table)
        .upsert(recordOrId)
        .then(() => undefined, () => undefined);
    }
  } catch {
    // Best-effort non-blocking Supabase PostgreSQL write-through
  }
}

export function getBackendStore(): BackendOperationalStore {
  if (!globalThis.__CROSX_BACKEND_STORE__) {
    globalThis.__CROSX_BACKEND_STORE__ =
      loadBackendStoreFromDisk() || createInitialBackendStore();
  }
  return globalThis.__CROSX_BACKEND_STORE__;
}

export function ipv4ToUint32(ip: string): number | null {
  const trimmed = ip.trim();
  const parts = trimmed.split('.');
  if (parts.length !== 4) return null;
  let result = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet < 0 || octet > 255) return null;
    result = ((result << 8) | octet) >>> 0;
  }
  return result >>> 0;
}

export function isIpMatchingCidrOrExact(ip: string, cidrOrIp: string): boolean {
  const cleanIp = ip.trim();
  const cleanRule = cidrOrIp.trim();
  if (!cleanRule.includes('/')) {
    return cleanIp === cleanRule;
  }
  const [networkStr, prefixStr] = cleanRule.split('/');
  const prefix = Number(prefixStr);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false;
  const ipNum = ipv4ToUint32(cleanIp);
  const netNum = ipv4ToUint32(networkStr);
  if (ipNum === null || netNum === null) return false;
  if (prefix === 0) return true;
  const mask = (0xffffffff << (32 - prefix)) >>> 0;
  return (ipNum & mask) >>> 0 === (netNum & mask) >>> 0;
}

export function verifyPostbackIpWhitelist(
  clientIp: string,
  whitelist: IpWhitelistRecord[] = getBackendStore().ipWhitelist
): {
  allowed: boolean;
  matchedRuleId: string | null;
  matchedLabel: string | null;
  matchedCidr: string | null;
  reason: string;
} {
  const activeRules = whitelist.filter((r) => r.status === 'active');
  for (const rule of activeRules) {
    if (isIpMatchingCidrOrExact(clientIp, rule.ipAddress)) {
      return {
        allowed: true,
        matchedRuleId: rule.id,
        matchedLabel: rule.description,
        matchedCidr: rule.ipAddress,
        reason: `Authorized by CIDR rule ${rule.ipAddress} (${rule.description})`,
      };
    }
  }
  return {
    allowed: false,
    matchedRuleId: null,
    matchedLabel: null,
    matchedCidr: null,
    reason: `Origin IP ${maskIpAddress(clientIp, true)} is not in any active CIDR IP Whitelist rule.`,
  };
}

/**
 * Validates outbound webhook / callback URLs against SSRF vectors:
 * - Restricts to http: or https:
 * - Blocks localhost, 127.0.0.0/8, 169.254.0.0/16 (cloud metadata), 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16, 0.0.0.0
 */
export function validateSafeOutboundCallbackUrl(rawUrl: string): {
  valid: boolean;
  normalizedUrl: string | null;
  error: string | null;
} {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) {
    return { valid: false, normalizedUrl: null, error: 'Callback URL cannot be empty.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, normalizedUrl: null, error: 'Invalid URL syntax.' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      valid: false,
      normalizedUrl: null,
      error: 'Only HTTP/HTTPS callback protocols are permitted.',
    };
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.internal') ||
    host === '::1' ||
    host === '[::1]' ||
    host === '0.0.0.0' ||
    host === 'metadata.google.internal'
  ) {
    return {
      valid: false,
      normalizedUrl: null,
      error: 'Loopback and internal metadata hosts are blocked.',
    };
  }

  const ipNum = ipv4ToUint32(host);
  if (ipNum !== null) {
    const blockedRanges = [
      '0.0.0.0/8',
      '10.0.0.0/8',
      '100.64.0.0/10',
      '127.0.0.0/8',
      '169.254.0.0/16',
      '172.16.0.0/12',
      '192.168.0.0/16',
    ];
    for (const cidr of blockedRanges) {
      if (isIpMatchingCidrOrExact(host, cidr)) {
        return {
          valid: false,
          normalizedUrl: null,
          error: `Outbound callback to private/reserved range (${cidr}) is blocked.`,
        };
      }
    }
  }

  return {
    valid: true,
    normalizedUrl: parsed.toString(),
    error: null,
  };
}

export function verifyProvisionedApiKey(
  rawHeaderOrKey: string | null,
  requiredScope?: string
): {
  valid: boolean;
  keyRecord: ApiKeyRecord | null;
  error: string | null;
} {
  if (!rawHeaderOrKey) {
    return { valid: false, keyRecord: null, error: 'Missing API key header.' };
  }
  const token = rawHeaderOrKey.replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    return { valid: false, keyRecord: null, error: 'Empty API key token.' };
  }

  const store = getBackendStore();
  const candidateHash = hashApiKeySecret(token);
  const secretEntry = store.apiKeySecrets.find((s) => s.keyHash === candidateHash);

  let keyRecord: ApiKeyRecord | null = null;
  if (secretEntry) {
    keyRecord = store.apiKeys.find((k) => k.id === secretEntry.keyId) || null;
  } else {
    // Also support prefix-matched tokens generated from the console UI (e.g., cx_live_98a4_...)
    keyRecord =
      store.apiKeys.find(
        (k) => k.status === 'active' && token.startsWith(`${k.prefix}_`)
      ) || null;
  }

  if (!keyRecord) {
    return { valid: false, keyRecord: null, error: 'Invalid or unrecognized API key.' };
  }

  if (keyRecord.status !== 'active') {
    return { valid: false, keyRecord, error: 'API key has been revoked or disabled.' };
  }

  if (requiredScope && !keyRecord.scopes.includes(requiredScope)) {
    return {
      valid: false,
      keyRecord,
      error: `API key lacks required scope '${requiredScope}'.`,
    };
  }

  keyRecord.lastUsed = 'Just now';
  return { valid: true, keyRecord, error: null };
}

export function resolveTrackingRequestMetadata(req: NextRequest): {
  ip: string;
  maskedIp: string;
  ipSource: string;
  userAgent: string;
  os: string;
  device: 'Desktop' | 'Mobile' | 'Tablet';
  browser: string;
  country: string;
} {
  const xff = req.headers.get('x-forwarded-for');
  const realIp = req.headers.get('x-real-ip');
  let ip = '';
  let ipSource = 'Server Edge Socket';

  if (xff) {
    const firstHop = xff.split(',')[0]?.trim() || '';
    if (isValidIPv4OrCIDR(firstHop)) {
      ip = firstHop;
      ipSource = 'Trusted Reverse Proxy (X-Forwarded-For Hop 0)';
    }
  }
  if (!ip && realIp && isValidIPv4OrCIDR(realIp.trim())) {
    ip = realIp.trim();
    ipSource = 'Trusted Reverse Proxy (X-Real-IP)';
  }
  if (!ip) {
    ip = '185.220.101.42';
    ipSource = 'Server Edge Node (Default Ingress)';
  }

  const userAgent = req.headers.get('user-agent') || 'CrosX-S2S-Engine/2.4';
  let os = 'Linux / Unix';
  if (/iPhone|iPad|iPod/i.test(userAgent)) os = 'iOS 18';
  else if (/Android/i.test(userAgent)) os = 'Android 15';
  else if (/Mac OS X|Macintosh/i.test(userAgent)) os = 'macOS 15';
  else if (/Windows NT/i.test(userAgent)) os = 'Windows 11';

  let device: 'Desktop' | 'Mobile' | 'Tablet' = 'Desktop';
  if (/iPad|Tablet/i.test(userAgent)) device = 'Tablet';
  else if (/Mobile|iPhone|Android/i.test(userAgent)) device = 'Mobile';

  let browser = 'Chromium / WebKit';
  if (/Edg\//i.test(userAgent)) browser = 'Microsoft Edge';
  else if (/Chrome\//i.test(userAgent)) browser = 'Chrome';
  else if (/Safari\//i.test(userAgent) && !/Chrome\//i.test(userAgent)) browser = 'Safari';
  else if (/Firefox\//i.test(userAgent)) browser = 'Firefox';

  const country = (req.headers.get('x-vercel-ip-country') || 'IN').toUpperCase();

  return {
    ip,
    maskedIp: maskIpAddress(ip, true),
    ipSource,
    userAgent,
    os,
    device,
    browser,
    country,
  };
}

function appendActivityLog(
  actor: string,
  action: string,
  target: string,
  category: ActivityLogItem['category']
) {
  const store = getBackendStore();
  store.activityLogs.unshift({
    id: `ACT-${100 + store.activityLogs.length}`,
    actor,
    action,
    target,
    category,
    timestamp: new Date().toISOString(),
  });
  persistBackendStoreToDisk();
}

function appendTrackingTelemetry(
  entry: Omit<TrackingEngineTelemetryLog, 'id' | 'timestamp'>
) {
  const store = getBackendStore();
  store.totalProcessedEvents += 1;
  store.trackingTelemetryLogs.unshift({
    id: `TRK-LOG-${9000 + store.trackingTelemetryLogs.length + 1}`,
    timestamp: new Date().toISOString(),
    ...entry,
  });
  if (store.trackingTelemetryLogs.length > 60) {
    store.trackingTelemetryLogs.length = 60;
  }
}

export function processTrackingClickIngestion(input: {
  campaignId: string;
  offerId?: string;
  clickId?: string;
  upiId?: string;
  subId?: string;
  source?: string;
  ip: string;
  userAgent: string;
  country?: string;
}): {
  ok: boolean;
  statusCode: number;
  click: ClickRecord | null;
  campaign: CampaignRecord | null;
  redirectUrl: string | null;
  error?: string;
} {
  const startMs = Date.now();
  const store = getBackendStore();

  const wafCheck = inspectPayloadForMaliciousPatterns({
    campaignId: input.campaignId,
    offerId: input.offerId,
    clickId: input.clickId,
    upiId: input.upiId,
    subId: input.subId,
    source: input.source,
    country: input.country,
  });
  if (!wafCheck.safe) {
    appendTrackingTelemetry({
      protocol: 'CLICK',
      endpoint: '/api/tracking/engine',
      campaignId: sanitizeUntrustedString(input.campaignId, 32) || 'BLOCKED',
      clickId: '—',
      txnId: '—',
      event: 'WAF Threat Blocked',
      statusCode: 403,
      outcome: 'waf_blocked',
      clientIpMasked: maskIpAddress(input.ip || '0.0.0.0', true),
      latencyMs: Math.max(1, Date.now() - startMs),
      message: wafCheck.reason || 'Malicious click payload blocked by WAF.',
    });
    return {
      ok: false,
      statusCode: 403,
      click: null,
      campaign: null,
      redirectUrl: null,
      error: wafCheck.reason || 'Malicious click payload blocked by WAF.',
    };
  }

  const targetKey = (input.campaignId || input.offerId || '').trim().toLowerCase();
  const campaign =
    store.campaigns.find(
      (c) =>
        c.id.toLowerCase() === targetKey ||
        c.offerId.toLowerCase() === (input.offerId || input.campaignId || '').trim().toLowerCase()
    ) || store.campaigns[0];

  if (!campaign) {
    return {
      ok: false,
      statusCode: 404,
      click: null,
      campaign: null,
      redirectUrl: null,
      error: 'Campaign not found in tracking engine.',
    };
  }

  const isBot = isAutomatedOrBotUserAgent(input.userAgent);
  const rawUa = input.userAgent || '';
  let os = 'Linux / Unix';
  if (/iPhone|iPad|iPod/i.test(rawUa)) os = 'iOS 18';
  else if (/Android/i.test(rawUa)) os = 'Android 15';
  else if (/Mac OS X|Macintosh/i.test(rawUa)) os = 'macOS 15';
  else if (/Windows NT/i.test(rawUa)) os = 'Windows 11';

  let device: 'Desktop' | 'Mobile' | 'Tablet' = 'Desktop';
  if (/iPad|Tablet/i.test(rawUa)) device = 'Tablet';
  else if (/Mobile|iPhone|Android/i.test(rawUa)) device = 'Mobile';

  const clickId =
    (input.clickId || '').trim() ||
    signClickAttributionToken(campaign.id, startMs);

  const latencyMs = Math.max(1, Date.now() - startMs);
  const clickRecord: ClickRecord = {
    id: `CLK-${88300 + store.clicks.length}`,
    clickId,
    campaignId: campaign.id,
    offerId: campaign.offerId,
    campaignName: campaign.name,
    source: sanitizeUntrustedString(input.source || 'direct_traffic', 64),
    subId: sanitizeUntrustedString(input.subId || 'direct_s2s', 64),
    ipAddress: input.ip || '0.0.0.0',
    country: sanitizeUntrustedString(input.country || 'IN', 8),
    device,
    os,
    redirectLatencyMs: latencyMs,
    latencyMs,
    unique: !isBot,
    status: isBot ? 'filtered' : 'unique',
    timestamp: new Date().toISOString(),
  };

  store.clicks.unshift(clickRecord);
  if (!isBot) {
    campaign.clicks += 1;
  }

  for (const trk of store.trackers) {
    if (trk.campaignId === campaign.id && trk.status === 'active') {
      trk.clicks += 1;
      trk.avgLatencyMs = Math.max(
        1,
        Math.round((trk.avgLatencyMs + latencyMs) / 2)
      );
      trk.lastPingAt = 'Just now';
    }
  }

  const redirectBase = campaign.trackingUrl || store.postbackConfig.canonicalIngestUrl;
  const separator = redirectBase.includes('?') ? '&' : '?';
  const redirectUrl = `${redirectBase}${separator}click_id=${encodeURIComponent(
    clickId
  )}&campaign_id=${encodeURIComponent(campaign.id)}&sub_id=${encodeURIComponent(
    clickRecord.subId || 'direct_s2s'
  )}`;

  appendTrackingTelemetry({
    protocol: 'CLICK',
    endpoint: '/api/tracking/engine',
    campaignId: campaign.id,
    clickId,
    txnId: '—',
    event: 'Click Attribution',
    statusCode: isBot ? 403 : 200,
    outcome: isBot ? 'validation_failed' : 'accepted',
    clientIpMasked: maskIpAddress(input.ip, true),
    latencyMs,
    message: isBot
      ? 'Automated bot user-agent detected and marked filtered.'
      : `Issued click token ${clickId} for ${campaign.name}.`,
  });

  persistBackendStoreToDisk();
  syncRecordToSupabaseAsync('clicks', 'upsert', {
    id: clickRecord.id,
    click_id: clickRecord.clickId,
    campaign_id: clickRecord.campaignId,
    offer_id: clickRecord.offerId,
    campaign_name: clickRecord.campaignName,
    source: clickRecord.source,
    sub_id: clickRecord.subId,
    os: clickRecord.os,
    country: clickRecord.country,
    device: clickRecord.device,
    ip_address: clickRecord.ipAddress,
    redirect_latency_ms: clickRecord.redirectLatencyMs,
    is_unique: clickRecord.unique,
    created_at: clickRecord.timestamp,
  });

  return {
    ok: !isBot,
    statusCode: isBot ? 403 : 200,
    click: clickRecord,
    campaign,
    redirectUrl,
    error: isBot ? 'Automated or bot traffic filtered by fraud shield.' : undefined,
  };
}

export function processTrackingSubmissionIntake(input: {
  campaignId: string;
  templateId?: string;
  userName?: string;
  leadEmail?: string;
  mobileNumber?: string;
  upiId?: string;
  subId?: string;
  clickId?: string;
  referralId?: string | null;
  userData?: Record<string, string | number | boolean>;
  ipAddress: string;
  userAgent: string;
}): {
  ok: boolean;
  statusCode: number;
  submission: SubmissionRecord | null;
  clickId: string | null;
  normalizedUpi: string | null;
  errors: string[];
} {
  const startMs = Date.now();
  const store = getBackendStore();

  const wafCheck = inspectPayloadForMaliciousPatterns({
    campaignId: input.campaignId,
    templateId: input.templateId,
    userName: input.userName,
    leadEmail: input.leadEmail,
    mobileNumber: input.mobileNumber,
    upiId: input.upiId,
    subId: input.subId,
    clickId: input.clickId,
    referralId: input.referralId,
    userData: input.userData,
  });
  if (!wafCheck.safe) {
    appendTrackingTelemetry({
      protocol: 'SUBMISSION',
      endpoint: '/api/tracking/engine',
      campaignId: sanitizeUntrustedString(input.campaignId, 32) || 'BLOCKED',
      clickId: sanitizeUntrustedString(input.clickId, 64) || '—',
      txnId: '—',
      event: 'WAF Threat Blocked',
      statusCode: 403,
      outcome: 'waf_blocked',
      clientIpMasked: maskIpAddress(input.ipAddress || '0.0.0.0', true),
      latencyMs: Math.max(1, Date.now() - startMs),
      message: wafCheck.reason || 'Malicious submission blocked by WAF.',
    });
    return {
      ok: false,
      statusCode: 403,
      submission: null,
      clickId: null,
      normalizedUpi: null,
      errors: [wafCheck.reason || 'Malicious submission blocked by WAF.'],
    };
  }

  const targetKey = (input.campaignId || '').trim().toLowerCase();
  const campaign =
    store.campaigns.find(
      (c) =>
        c.id.toLowerCase() === targetKey ||
        c.offerId.toLowerCase() === targetKey
    ) || store.campaigns[0];

  const errors: string[] = [];
  if (!campaign) {
    errors.push(`Campaign "${input.campaignId}" not found.`);
  }

  let normalizedUpi: string | null = null;
  if (input.upiId && input.upiId.trim()) {
    const upiCheck = validateAndNormalizeUpiId(input.upiId);
    if (!upiCheck.valid) {
      errors.push(upiCheck.error || 'Invalid UPI ID format.');
    } else {
      normalizedUpi = upiCheck.normalizedUpi;
    }
  }

  if (input.templateId && input.userData) {
    const tpl = store.templates.find((t) => t.id === input.templateId);
    if (tpl) {
      const stringifiedValues: Record<string, string | boolean> = {};
      for (const [k, v] of Object.entries(input.userData)) {
        stringifiedValues[k] = typeof v === 'boolean' ? v : String(v);
      }
      const tplValidation = validateTemplatePreviewSubmission(tpl.fields, stringifiedValues);
      if (!tplValidation.valid) {
        if (tplValidation.missingFields.length > 0) {
          errors.push(`Missing required fields: ${tplValidation.missingFields.join(', ')}`);
        }
        if (tplValidation.invalidEmailFields.length > 0) {
          errors.push(`Invalid email fields: ${tplValidation.invalidEmailFields.join(', ')}`);
        }
      }
    }
  }

  if (errors.length > 0 || !campaign) {
    appendTrackingTelemetry({
      protocol: 'SUBMISSION',
      endpoint: '/api/tracking/engine',
      campaignId: input.campaignId || 'UNKNOWN',
      clickId: input.clickId || '—',
      txnId: '—',
      event: 'Lead Submission Intake',
      statusCode: 400,
      outcome: 'validation_failed',
      clientIpMasked: maskIpAddress(input.ipAddress || '0.0.0.0', true),
      latencyMs: Math.max(1, Date.now() - startMs),
      message: errors.join(' '),
    });
    return {
      ok: false,
      statusCode: 400,
      submission: null,
      clickId: null,
      normalizedUpi: null,
      errors,
    };
  }

  let resolvedClickId = (input.clickId || '').trim();
  if (!resolvedClickId || resolvedClickId === '—') {
    const clickResult = processTrackingClickIngestion({
      campaignId: campaign.id,
      upiId: normalizedUpi || undefined,
      subId: input.subId || 'SUBM-INTAKE',
      ip: input.ipAddress,
      userAgent: input.userAgent,
    });
    resolvedClickId = clickResult.click?.clickId || `cx_clk_${Date.now()}`;
  }

  const rawUa = input.userAgent || '';
  let os = 'Android 15';
  if (/iPhone|iPad|iPod/i.test(rawUa)) os = 'iOS 18';
  else if (/Mac OS X|Macintosh/i.test(rawUa)) os = 'macOS 15';
  else if (/Windows NT/i.test(rawUa)) os = 'Windows 11';

  let device: 'Desktop' | 'Mobile' | 'Tablet' = 'Mobile';
  if (/iPad|Tablet/i.test(rawUa)) device = 'Tablet';
  else if (!/Mobile|iPhone|Android/i.test(rawUa)) device = 'Desktop';

  const mergedUserData: Record<string, string | number | boolean> = {
    ...(input.userData || {}),
  };
  if (input.userName) mergedUserData.full_name = input.userName;
  if (input.mobileNumber) mergedUserData.phone_mobile = input.mobileNumber;
  if (normalizedUpi) mergedUserData.upi_id = normalizedUpi;

  const summaryPairs = Object.entries(mergedUserData)
    .slice(0, 3)
    .map(([k, v]) => `${k}=${String(v)}`);

  const leadEmail =
    (input.leadEmail || '').trim() ||
    (typeof mergedUserData.work_email === 'string' ? mergedUserData.work_email : '') ||
    (normalizedUpi ? `${normalizedUpi.split('@')[0]}@upi-verified.in` : 'applicant@crosx.in');

  const tpl = store.templates.find((t) => t.id === (input.templateId || campaign.templateId));

  const matchedClick = store.clicks.find((clk) => clk.clickId === resolvedClickId);

  const newSub: SubmissionRecord = {
    id: `SUB-${49300 + store.submissions.length}`,
    campaignId: campaign.id,
    offerId: campaign.offerId,
    campaignName: campaign.name,
    clickId: resolvedClickId,
    source: matchedClick?.source || 'direct_submission',
    subId: (input.subId || 'SUB-DIR-01').trim(),
    leadEmail,
    userData: mergedUserData,
    referralId: input.referralId || null,
    referralStatus: input.referralId ? 'pending' : 'none',
    templateId: tpl?.id || campaign.templateId || 'TPL-DEFAULT',
    templateName: tpl?.name || 'Standard Intake Schema',
    os,
    country: 'IN',
    device,
    ipAddress: input.ipAddress || '0.0.0.0',
    status: 'pending',
    payloadSummary: summaryPairs.join(' · ') || 'schema_valid=true',
    timestamp: new Date().toISOString(),
  };

  store.submissions.unshift(newSub);

  appendActivityLog(
    'Tracking Engine',
    'Ingested Lead Submission',
    `${newSub.id} · ${campaign.id}`,
    'campaign'
  );

  appendTrackingTelemetry({
    protocol: 'SUBMISSION',
    endpoint: '/api/tracking/engine',
    campaignId: campaign.id,
    clickId: resolvedClickId,
    txnId: newSub.id,
    event: 'Lead Submission Intake',
    statusCode: 201,
    outcome: 'accepted',
    clientIpMasked: maskIpAddress(input.ipAddress, true),
    latencyMs: Math.max(1, Date.now() - startMs),
    message: `Lead submission ${newSub.id} recorded and linked to click ${resolvedClickId}.`,
  });

  persistBackendStoreToDisk();
  syncRecordToSupabaseAsync('submissions', 'upsert', {
    id: newSub.id,
    campaign_id: newSub.campaignId,
    offer_id: newSub.offerId,
    campaign_name: newSub.campaignName,
    click_id: newSub.clickId,
    source: newSub.source,
    sub_id: newSub.subId,
    lead_email: newSub.leadEmail,
    user_data: newSub.userData,
    referral_id: newSub.referralId,
    referral_status: newSub.referralStatus,
    template_id: newSub.templateId,
    template_name: newSub.templateName,
    os: newSub.os,
    country: newSub.country,
    device: newSub.device,
    ip_address: newSub.ipAddress,
    status: newSub.status,
    payload_summary: newSub.payloadSummary,
    created_at: newSub.timestamp,
  });

  return {
    ok: true,
    statusCode: 201,
    submission: newSub,
    clickId: resolvedClickId,
    normalizedUpi,
    errors: [],
  };
}

export function processReferralRegistration(input: {
  campaignId: string;
  referrerUpi: string;
  referredUpi: string;
  referredUser?: string;
  referredEmail?: string;
  referrerUser?: string;
  referrerEmail?: string;
}): {
  ok: boolean;
  statusCode: number;
  referral: ReferralRecord | null;
  error?: string;
} {
  const store = getBackendStore();

  const wafCheck = inspectPayloadForMaliciousPatterns(input);
  if (!wafCheck.safe) {
    return {
      ok: false,
      statusCode: 403,
      referral: null,
      error: wafCheck.reason || 'Malicious referral payload blocked by WAF.',
    };
  }

  const targetKey = (input.campaignId || '').trim().toLowerCase();
  const campaign =
    store.campaigns.find(
      (c) =>
        c.id.toLowerCase() === targetKey ||
        c.offerId.toLowerCase() === targetKey
    ) || store.campaigns[0];

  if (!campaign) {
    return {
      ok: false,
      statusCode: 404,
      referral: null,
      error: `Campaign '${input.campaignId}' not found.`,
    };
  }

  const referrerCheck = validateAndNormalizeUpiId(input.referrerUpi);
  if (!referrerCheck.valid) {
    return {
      ok: false,
      statusCode: 400,
      referral: null,
      error: `Invalid Referrer UPI: ${referrerCheck.error}`,
    };
  }

  const referredCheck = validateAndNormalizeUpiId(input.referredUpi);
  if (!referredCheck.valid) {
    return {
      ok: false,
      statusCode: 400,
      referral: null,
      error: `Invalid Referred UPI: ${referredCheck.error}`,
    };
  }

  const enforceSameUpiBlock =
    campaign.advancedOptions?.sameUpiIdEnabled !== false;
  if (
    enforceSameUpiBlock &&
    referrerCheck.normalizedUpi === referredCheck.normalizedUpi
  ) {
    return {
      ok: false,
      statusCode: 422,
      referral: null,
      error:
        'Self-referral blocked: Referrer and Referred User cannot share the same UPI ID on this campaign.',
    };
  }

  const existingDuplicate = store.referrals.find(
    (r) =>
      r.campaignId === campaign.id &&
      r.referredUpiHash === referredCheck.upiHash
  );

  if (existingDuplicate) {
    return {
      ok: true,
      statusCode: 200,
      referral: existingDuplicate,
    };
  }

  const refPayout = getCampaignEffectiveReferralPayoutInINR(
    campaign,
    store.settings.exchangeRates
  );
  const defaultEvent =
    campaign.conversionEvents[0]?.identifier || 'kyc_approved';

  const newReferral: ReferralRecord = {
    id: `REF-${9410 + store.referrals.length}`,
    campaignId: campaign.id,
    offerId: campaign.offerId,
    campaignName: campaign.name,
    referrerName: (input.referrerUser || 'Partner Referrer').trim(),
    referrerId: `PRT-${210 + store.referrals.length}`,
    referrerEmail:
      (input.referrerEmail || '').trim() ||
      `${referrerCheck.normalizedUpi.split('@')[0]}@partner.crosx.in`,
    referredUserName: (input.referredUser || 'Referred Applicant').trim(),
    referredUserEmail:
      (input.referredEmail || '').trim() ||
      `${referredCheck.normalizedUpi.split('@')[0]}@applicant.crosx.in`,
    referredUpiHash: referredCheck.upiHash,
    sameUpiFlagged: referrerCheck.normalizedUpi === referredCheck.normalizedUpi,
    linkedEventIdentifier: defaultEvent,
    attributionModel: 'first_referrer',
    conversionCompleted: false,
    payoutAmount: refPayout.amountInr || 420,
    currency: 'INR',
    exchangeRateToInr: 1,
    status: 'pending',
    notes: `Registered referral attribution (${referrerCheck.maskedUpi} -> ${referredCheck.maskedUpi}).`,
    createdAt: new Date().toISOString(),
  };

  store.referrals.unshift(newReferral);
  appendActivityLog(
    'Referral Engine',
    'Registered Referral Attribution',
    `${newReferral.id} · ${campaign.id}`,
    'campaign'
  );
  persistBackendStoreToDisk();

  return {
    ok: true,
    statusCode: 201,
    referral: newReferral,
  };
}

export function processTrackingPostbackIngestion(input: {
  protocol?: TrackingMethod;
  method?: TrackingMethod;
  mode?: 'simulation' | 'production';
  clickId?: string;
  offerId?: string;
  campaignId?: string;
  event?: string;
  payout?: number;
  status?: 'approved' | 'verified' | 'pending' | 'rejected';
  txnId?: string;
  txId?: string;
  upiId?: string;
  subId?: string;
  offerCode?: string;
  callbackUrl?: string;
  ip: string;
  enforceIpWhitelist?: boolean;
  providedSignature?: string | null;
  requireSignature?: boolean;
}): {
  ok: boolean;
  statusCode: number;
  message: string;
  latencyMs: number;
  idempotencyKey: string;
  evaluation: UnifiedPostbackEvaluationResult;
  conversion: ConversionRecord | null;
  matchedSubmissionId: string | null;
  confirmedSubmissionId: string | null;
  unlockedReferralId: string | null;
  qualifiedReferralId: string | null;
  callbackSsrfBlockedReason: string | null;
  ipCheck: {
    enforced: boolean;
    allowed: boolean;
    matchedCidr: string | null;
    reason: string;
  };
  ipAclCheck: {
    enforced: boolean;
    allowed: boolean;
    matchedCidr: string | null;
    reason: string;
  };
} {
  const startMs = Date.now();
  const store = getBackendStore();
  const protocol: TrackingMethod = input.method || input.protocol || 'S2S';
  const mode = input.mode || 'production';

  const targetKey = (input.offerId || input.campaignId || '').trim().toLowerCase();
  const matchedCamp =
    store.campaigns.find(
      (c) =>
        c.id.toLowerCase() === targetKey ||
        c.offerId.toLowerCase() === targetKey
    ) || store.campaigns[0];

  const resolvedOfferId =
    input.offerId?.trim() || matchedCamp?.offerId || '';
  const resolvedCampaignId =
    input.campaignId?.trim() || matchedCamp?.id || '';
  const resolvedEvent =
    (input.event || '').trim() ||
    matchedCamp?.conversionEvents[0]?.identifier ||
    'kyc_approved';
  const resolvedTxId =
    (input.txId || input.txnId || '').trim() ||
    `tx_${input.clickId || 's2s'}_${Date.now()}`;

  const shouldEnforceIp = Boolean(input.enforceIpWhitelist);
  const ipVerification = verifyPostbackIpWhitelist(input.ip, store.ipWhitelist);

  const ipCheckObj = {
    enforced: shouldEnforceIp,
    allowed: ipVerification.allowed,
    matchedCidr: ipVerification.matchedCidr,
    reason: ipVerification.reason,
  };

  const enabledMap = store.postbackConfig.methodAdapters.reduce(
    (acc, item) => {
      acc[item.method] = item.enabled;
      return acc;
    },
    {} as Record<TrackingMethod, boolean>
  );

  const evaluation = evaluateUnifiedPostbackEvent(
    {
      method: protocol,
      mode,
      clickId: (input.clickId || '').trim(),
      offerId: resolvedOfferId,
      campaignId: resolvedCampaignId,
      subId: input.subId,
      event: resolvedEvent,
      status: input.status || 'approved',
      payout: input.payout,
      currency: 'INR',
      txId: resolvedTxId,
      ip: input.ip,
      offerCode: input.offerCode,
    },
    {
      canonicalEndpointUrl: store.postbackConfig.canonicalIngestUrl,
      globalEnabled: store.postbackConfig.enabled,
      enabledMethods: enabledMap,
      campaigns: store.campaigns,
      existingClicks: store.clicks,
      existingConversions: store.conversions,
      rates: store.settings.exchangeRates,
    }
  );

  // Military-Grade Anti-Fake Conversion, Anti-Fake Event & SQLi/XSS WAF Verification
  const integrityCheck = validateConversionIntegrityAgainstFakeEvents({
    mode,
    protocol,
    clickId: input.clickId,
    campaignId: resolvedCampaignId,
    offerId: resolvedOfferId,
    event: resolvedEvent,
    txId: resolvedTxId,
    status: input.status || 'approved',
    subId: input.subId,
    upiId: input.upiId,
    offerCode: input.offerCode,
    providedSignature: input.providedSignature,
    requireSignature: input.requireSignature,
    strictFraudFiltering: false,
    targetCampaign: matchedCamp || null,
    existingClicks: store.clicks,
  });

  if (!integrityCheck.valid) {
    const latencyMs = Math.max(1, Date.now() - startMs);
    const blockedReason =
      integrityCheck.reason || 'Fake conversion or malicious event blocked by security shield.';
    appendTrackingTelemetry({
      protocol,
      endpoint: '/api/tracking/engine',
      campaignId: sanitizeUntrustedString(resolvedCampaignId, 32) || 'BLOCKED',
      clickId: sanitizeUntrustedString(input.clickId, 64) || '—',
      txnId: sanitizeUntrustedString(resolvedTxId, 64) || '—',
      event: sanitizeUntrustedString(resolvedEvent, 64) || 'BLOCKED',
      statusCode: integrityCheck.statusCode,
      outcome:
        integrityCheck.threatType === 'waf_blocked'
          ? 'waf_blocked'
          : 'fake_event_blocked',
      clientIpMasked: maskIpAddress(input.ip, true),
      latencyMs,
      message: blockedReason,
    });

    const rejectedEval: UnifiedPostbackEvaluationResult = {
      ...evaluation,
      ok: false,
      statusCode: integrityCheck.statusCode,
      idempotencyKey: integrityCheck.threatType || 'security_blocked',
      trackingStatus: 'Failed',
      payoutIssuedInr: 0,
      validationErrors: [blockedReason, ...evaluation.validationErrors],
    };

    return {
      ok: false,
      statusCode: integrityCheck.statusCode,
      message: blockedReason,
      latencyMs,
      idempotencyKey: integrityCheck.threatType || 'security_blocked',
      evaluation: rejectedEval,
      conversion: null,
      matchedSubmissionId: null,
      confirmedSubmissionId: null,
      unlockedReferralId: null,
      qualifiedReferralId: null,
      callbackSsrfBlockedReason: null,
      ipCheck: ipCheckObj,
      ipAclCheck: ipCheckObj,
    };
  }

  if (shouldEnforceIp && !ipVerification.allowed) {
    const latencyMs = Math.max(1, Date.now() - startMs);
    const blockedEval: UnifiedPostbackEvaluationResult = {
      ...evaluation,
      ok: false,
      statusCode: 403,
      payoutIssuedInr: 0,
      validationErrors: [ipVerification.reason, ...evaluation.validationErrors],
    };

    appendTrackingTelemetry({
      protocol,
      endpoint: '/api/tracking/engine',
      campaignId: resolvedCampaignId,
      clickId: input.clickId || '—',
      txnId: resolvedTxId,
      event: resolvedEvent,
      statusCode: 403,
      outcome: 'ip_rejected',
      clientIpMasked: maskIpAddress(input.ip, true),
      latencyMs,
      message: ipVerification.reason,
    });

    return {
      ok: false,
      statusCode: 403,
      message: ipVerification.reason,
      latencyMs,
      idempotencyKey: 'ip_blocked',
      evaluation: blockedEval,
      conversion: null,
      matchedSubmissionId: null,
      confirmedSubmissionId: null,
      unlockedReferralId: null,
      qualifiedReferralId: null,
      callbackSsrfBlockedReason: null,
      ipCheck: ipCheckObj,
      ipAclCheck: ipCheckObj,
    };
  }

  let callbackSsrfBlockedReason: string | null = null;
  if (input.callbackUrl && input.callbackUrl.trim()) {
    const ssrfCheck = validateSafeOutboundCallbackUrl(input.callbackUrl);
    if (!ssrfCheck.valid) {
      callbackSsrfBlockedReason = ssrfCheck.error;
      const latencyMs = Math.max(1, Date.now() - startMs);
      const ssrfEval: UnifiedPostbackEvaluationResult = {
        ...evaluation,
        ok: false,
        statusCode: 400,
        payoutIssuedInr: 0,
        validationErrors: [
          `Unsafe callbackUrl blocked: ${ssrfCheck.error}`,
          ...evaluation.validationErrors,
        ],
      };

      appendTrackingTelemetry({
        protocol,
        endpoint: '/api/tracking/engine',
        campaignId: resolvedCampaignId,
        clickId: input.clickId || '—',
        txnId: resolvedTxId,
        event: resolvedEvent,
        statusCode: 400,
        outcome: 'ssrf_blocked',
        clientIpMasked: maskIpAddress(input.ip, true),
        latencyMs,
        message: `Blocked unsafe callbackUrl: ${ssrfCheck.error}`,
      });

      return {
        ok: false,
        statusCode: 400,
        message: `Unsafe callbackUrl rejected: ${ssrfCheck.error}`,
        latencyMs,
        idempotencyKey: 'ssrf_blocked',
        evaluation: ssrfEval,
        conversion: null,
        matchedSubmissionId: null,
        confirmedSubmissionId: null,
        unlockedReferralId: null,
        qualifiedReferralId: null,
        callbackSsrfBlockedReason,
        ipCheck: ipCheckObj,
        ipAclCheck: ipCheckObj,
      };
    }
  }

  const latencyMs = Math.max(1, Date.now() - startMs);

  if (!evaluation.ok) {
    const msg =
      evaluation.validationErrors[0] ||
      `Postback rejected with HTTP ${evaluation.statusCode}.`;
    appendTrackingTelemetry({
      protocol,
      endpoint: '/api/tracking/engine',
      campaignId: resolvedCampaignId,
      clickId: input.clickId || '—',
      txnId: resolvedTxId,
      event: resolvedEvent,
      statusCode: evaluation.statusCode,
      outcome: evaluation.duplicateBlocked ? 'duplicate_blocked' : 'validation_failed',
      clientIpMasked: maskIpAddress(input.ip, true),
      latencyMs,
      message: msg,
    });

    return {
      ok: false,
      statusCode: evaluation.statusCode,
      message: msg,
      latencyMs,
      idempotencyKey: evaluation.idempotencyKey,
      evaluation,
      conversion: null,
      matchedSubmissionId: null,
      confirmedSubmissionId: null,
      unlockedReferralId: null,
      qualifiedReferralId: null,
      callbackSsrfBlockedReason: null,
      ipCheck: ipCheckObj,
      ipAclCheck: ipCheckObj,
    };
  }

  let createdConversion: ConversionRecord | null = null;
  let matchedSubmissionId: string | null = null;
  let unlockedReferralId: string | null = null;

  if (mode === 'production') {
    const norm = evaluation.normalizedEvent;
    const matchedClick = store.clicks.find((clk) => clk.clickId === norm.clickId);

    const convRecord: ConversionRecord = {
      id: `CNV-${31050 + store.conversions.length}`,
      conversionId: norm.txId,
      clickId: norm.clickId,
      campaignId: matchedCamp?.id || norm.campaignId,
      offerId: matchedCamp?.offerId || norm.offerId,
      campaignName: matchedCamp?.name || norm.campaignId,
      source: matchedClick?.source || 'direct_s2s',
      subId: norm.subId,
      eventType: norm.event,
      payout: norm.contractualPayoutInr,
      revenue: matchedCamp
        ? getCampaignAdvertiserPayoutInINR(matchedCamp, store.settings.exchangeRates)
        : norm.contractualPayoutInr,
      sourceCurrency: 'INR',
      exchangeRateToInr: 1,
      status: norm.conversionStatus,
      postbackFired: true,
      trackingMethod: protocol,
      trackingStatus: evaluation.trackingStatus,
      ipAddress:
        evaluation.resolvedClickIp !== '—' ? evaluation.resolvedClickIp : input.ip,
      timestamp: norm.timestampUtc,
    };

    createdConversion = convRecord;
    store.conversions.unshift(convRecord);

    if (norm.conversionStatus === 'approved') {
      if (matchedCamp) {
        matchedCamp.conversions += 1;
        matchedCamp.payoutTotal = roundPaise(
          matchedCamp.payoutTotal + matchedCamp.payoutAmount
        );
        matchedCamp.revenue = roundPaise(
          matchedCamp.revenue +
            (matchedCamp.advertiserPayout || matchedCamp.payoutAmount)
        );
      }

      // Match and confirm pending submission within 15-day confirmation window
      let targetUpiHash: string | null = null;
      if (input.upiId && input.upiId.trim()) {
        const upiCheck = validateAndNormalizeUpiId(input.upiId);
        if (upiCheck.valid) {
          targetUpiHash = upiCheck.upiHash;
        }
      }

      for (const sub of store.submissions) {
        const sameCampaign = sub.campaignId === convRecord.campaignId;
        const clickMatches =
          sub.clickId !== '—' &&
          sub.clickId.toLowerCase() === convRecord.clickId.toLowerCase();
        const upiMatches =
          input.upiId &&
          sub.userData?.upi_id &&
          String(sub.userData.upi_id).toLowerCase() ===
            input.upiId.trim().toLowerCase();
        if (sameCampaign && (clickMatches || upiMatches)) {
          sub.status = 'verified';
          matchedSubmissionId = sub.id;
          break;
        }
      }

      // Automatically unlock referral qualification if referred user achieved payable event
      for (const ref of store.referrals) {
        const sameCampaign = ref.campaignId === convRecord.campaignId;
        const hashMatches = targetUpiHash && ref.referredUpiHash === targetUpiHash;
        const pendingInCampaign = !targetUpiHash && ref.status === 'pending';
        if (sameCampaign && (hashMatches || pendingInCampaign)) {
          ref.conversionCompleted = true;
          if (ref.status === 'pending') {
            ref.status = 'approved';
          }
          unlockedReferralId = ref.id;
          break;
        }
      }

      for (const trk of store.trackers) {
        if (trk.campaignId === convRecord.campaignId) {
          trk.conversions += 1;
          trk.trackedPayoutInr = roundPaise(
            trk.trackedPayoutInr + convRecord.payout
          );
          trk.lastPingAt = 'Just now (verified 200 OK)';
        }
      }
    }
  }

  const successMsg =
    mode === 'simulation'
      ? `Simulation [${protocol}] verified HTTP 200 OK (no payout issued).`
      : `Production [${protocol}] conversion ${evaluation.normalizedEvent.txId} verified and credited.`;

  appendTrackingTelemetry({
    protocol,
    endpoint: '/api/tracking/engine',
    campaignId: resolvedCampaignId,
    clickId: evaluation.normalizedEvent.clickId,
    txnId: evaluation.normalizedEvent.txId,
    event: evaluation.normalizedEvent.event,
    statusCode: 200,
    outcome: 'accepted',
    clientIpMasked: maskIpAddress(input.ip, true),
    latencyMs,
    message: successMsg,
  });

  if (mode === 'production') {
    persistBackendStoreToDisk();
    if (createdConversion) {
      syncRecordToSupabaseAsync('conversions', 'upsert', {
        id: createdConversion.id,
        conversion_id: createdConversion.conversionId,
        click_id: createdConversion.clickId,
        campaign_id: createdConversion.campaignId,
        offer_id: createdConversion.offerId,
        campaign_name: createdConversion.campaignName,
        source: createdConversion.source,
        event_type: createdConversion.eventType,
        payout: createdConversion.payout,
        revenue: createdConversion.revenue,
        source_currency: createdConversion.sourceCurrency,
        exchange_rate_to_inr: createdConversion.exchangeRateToInr,
        status: createdConversion.status,
        postback_fired: createdConversion.postbackFired,
        tracking_status: createdConversion.trackingStatus,
        ip_address: createdConversion.ipAddress,
        created_at: createdConversion.timestamp,
      });
    }
  }

  return {
    ok: true,
    statusCode: 200,
    message: successMsg,
    latencyMs,
    idempotencyKey: evaluation.idempotencyKey,
    evaluation,
    conversion: createdConversion,
    matchedSubmissionId,
    confirmedSubmissionId: matchedSubmissionId,
    unlockedReferralId,
    qualifiedReferralId: unlockedReferralId,
    callbackSsrfBlockedReason: null,
    ipCheck: ipCheckObj,
    ipAclCheck: ipCheckObj,
  };
}

export function evaluateServerSideTrackerStatus(input: {
  mode: 'campaign' | 'referral';
  campaignId?: string;
  offerId?: string;
  upiId: string;
  referrerName?: string;
}) {
  const store = getBackendStore();
  const campaignIdOrOfferId =
    (input.campaignId || input.offerId || '').trim() ||
    store.campaigns[0]?.id ||
    '';

  if (input.mode === 'referral') {
    return evaluateUniversalReferralTracker(
      {
        campaignIdOrOfferId,
        referrerName: input.referrerName || 'Partner Referrer',
        referrerUpiId: input.upiId,
      },
      {
        campaigns: store.campaigns,
        referrals: store.referrals,
        submissions: store.submissions,
        payments: store.payments,
        rates: store.settings.exchangeRates,
      }
    );
  }
  return evaluateUniversalCampaignTracker(
    {
      campaignIdOrOfferId,
      rawUpiId: input.upiId,
    },
    {
      campaigns: store.campaigns,
      submissions: store.submissions,
      conversions: store.conversions,
      payments: store.payments,
      rates: store.settings.exchangeRates,
    }
  );
}

export function recordServerTrackerOpenEvent(input: {
  eventType: UniversalTrackerOpenEventType;
  ipAddress: string;
  userAgent: string;
  visitorFingerprintOverride?: string;
  campaignId?: string | null;
  offerId?: string | null;
  device: 'Desktop' | 'Mobile' | 'Tablet';
  os: string;
}) {
  const store = getBackendStore();
  const evaluated = evaluateUniversalTrackerOpenEvent({
    ...input,
    existingEvents: store.trackerOpenEvents,
  });
  store.trackerOpenEvents.unshift(evaluated.event);
  if (evaluated.countedAsUniqueClick && evaluated.event.campaignId) {
    const camp = store.campaigns.find(
      (c) =>
        c.id === evaluated.event.campaignId ||
        c.offerId === evaluated.event.offerId
    );
    if (camp) {
      camp.clicks += 1;
    }
  }
  persistBackendStoreToDisk();
  return evaluated;
}

export function getBackendStateSnapshot() {
  const store = getBackendStore();
  const dashboardKpis = calculateDashboardKPIs(
    store.campaigns,
    store.settings.exchangeRates,
    {
      submissions: store.submissions,
      conversions: store.conversions,
    }
  );
  const paymentMetrics = calculatePaymentSummaryMetrics(store.payments);
  const revenueMetrics = calculateRevenueSummaryMetrics(
    store.billings,
    store.payments,
    store.campaigns
  );

  return {
    campaigns: store.campaigns,
    referrals: store.referrals,
    trackers: store.trackers,
    trackerOpenEvents: store.trackerOpenEvents,
    submissions: store.submissions,
    clicks: store.clicks,
    conversions: store.conversions,
    postbackConfig: store.postbackConfig,
    ipWhitelist: store.ipWhitelist,
    templates: store.templates,
    apiKeys: store.apiKeys,
    payments: store.payments,
    billings: store.billings,
    activityLogs: store.activityLogs,
    trackingTelemetryLogs: store.trackingTelemetryLogs,
    settings: store.settings,
    engineBootTimestamp: store.engineBootTimestamp,
    totalProcessedEvents: store.totalProcessedEvents,
    metrics: {
      dashboardKpis,
      paymentMetrics,
      revenueMetrics,
    },
  };
}

export function applyBackendStoreAction(
  action: string,
  payload: Record<string, unknown>,
  actor = 'Administrator (Super Admin)'
): {
  ok: boolean;
  statusCode: number;
  message: string;
  data?: unknown;
} {
  const store = getBackendStore();

  switch (action) {
    case 'add_campaign': {
      const c = (payload.campaign || payload) as CampaignRecord;
      if (!c || !c.id) {
        return { ok: false, statusCode: 400, message: 'Invalid campaign payload.' };
      }
      store.campaigns.unshift(c);
      appendActivityLog(actor, 'Created Campaign', `${c.id} (${c.name})`, 'campaign');
      return { ok: true, statusCode: 201, message: 'Campaign created.', data: c };
    }

    case 'update_campaign': {
      const id = String(payload.id || '');
      const patch = (payload.patch || payload) as Partial<CampaignRecord>;
      const target = store.campaigns.find((c) => c.id === id);
      if (!target) {
        return { ok: false, statusCode: 404, message: 'Campaign not found.' };
      }
      Object.assign(target, patch);
      appendActivityLog(actor, 'Updated Campaign', `${target.id} (${target.name})`, 'campaign');
      return { ok: true, statusCode: 200, message: 'Campaign updated.', data: target };
    }

    case 'update_campaign_status': {
      const ids = Array.isArray(payload.ids)
        ? (payload.ids as string[])
        : [String(payload.id || '')];
      const status = payload.status as CampaignRecord['status'];
      store.campaigns.forEach((c) => {
        if (ids.includes(c.id)) {
          c.status = status;
        }
      });
      appendActivityLog(actor, `Set Campaign Status to ${status}`, ids.join(', '), 'campaign');
      return { ok: true, statusCode: 200, message: 'Campaign status updated.' };
    }

    case 'delete_campaign': {
      const id = String(payload.id || '');
      store.campaigns = store.campaigns.filter((c) => c.id !== id);
      appendActivityLog(actor, 'Deleted Campaign', id, 'campaign');
      return { ok: true, statusCode: 200, message: 'Campaign deleted.' };
    }

    case 'add_referral': {
      const ref = (payload.referral || payload) as ReferralRecord;
      if (!ref || !ref.id) {
        return { ok: false, statusCode: 400, message: 'Invalid referral payload.' };
      }
      store.referrals.unshift(ref);
      appendActivityLog(
        actor,
        'Recorded Referral Attribution',
        `${ref.id} (${ref.referrerName} -> ${ref.referredUserName})`,
        'campaign'
      );
      return { ok: true, statusCode: 201, message: 'Referral recorded.', data: ref };
    }

    case 'update_referral_status': {
      const ids = Array.isArray(payload.ids)
        ? (payload.ids as string[])
        : [String(payload.id || '')];
      const status = payload.status as ReferralStatus;
      store.referrals.forEach((r) => {
        if (ids.includes(r.id)) {
          r.status = status;
          if (status === 'approved') {
            r.conversionCompleted = true;
          }
        }
      });
      appendActivityLog(actor, `Set Referral Status to ${status}`, ids.join(', '), 'campaign');
      return { ok: true, statusCode: 200, message: 'Referral updated.' };
    }

    case 'delete_referral': {
      const id = String(payload.id || '');
      store.referrals = store.referrals.filter((r) => r.id !== id);
      appendActivityLog(actor, 'Deleted Referral', id, 'campaign');
      return { ok: true, statusCode: 200, message: 'Referral deleted.' };
    }

    case 'add_tracker': {
      const tracker = (payload.tracker || payload) as TrackerRecord;
      if (!tracker || !tracker.id) {
        return { ok: false, statusCode: 400, message: 'Invalid tracker payload.' };
      }
      store.trackers.unshift(tracker);
      appendActivityLog(actor, 'Deployed Attribution Tracker', `${tracker.id} (${tracker.name})`, 'postback');
      return { ok: true, statusCode: 201, message: 'Tracker deployed.', data: tracker };
    }

    case 'update_tracker_status': {
      const id = String(payload.id || '');
      const status = payload.status as TrackerStatus;
      const trk = store.trackers.find((t) => t.id === id);
      if (!trk) {
        return { ok: false, statusCode: 404, message: 'Tracker not found.' };
      }
      trk.status = status;
      appendActivityLog(actor, `Tracker Status -> ${status}`, id, 'postback');
      return { ok: true, statusCode: 200, message: 'Tracker updated.', data: trk };
    }

    case 'delete_tracker': {
      const id = String(payload.id || '');
      store.trackers = store.trackers.filter((t) => t.id !== id);
      appendActivityLog(actor, 'Removed Attribution Tracker', id, 'postback');
      return { ok: true, statusCode: 200, message: 'Tracker deleted.' };
    }

    case 'update_submission_status': {
      const ids = Array.isArray(payload.ids)
        ? (payload.ids as string[])
        : [String(payload.id || '')];
      const status = payload.status as SubmissionRecord['status'];
      store.submissions.forEach((s) => {
        if (ids.includes(s.id)) {
          s.status = status;
        }
      });
      appendActivityLog(actor, `Set Submission Status to ${status}`, ids.join(', '), 'campaign');
      return { ok: true, statusCode: 200, message: 'Submission updated.' };
    }

    case 'update_conversion_status': {
      const ids = Array.isArray(payload.ids)
        ? (payload.ids as string[])
        : [String(payload.id || '')];
      const status = payload.status as ConversionRecord['status'];
      store.conversions.forEach((c) => {
        if (ids.includes(c.id)) {
          c.status = status;
        }
      });
      appendActivityLog(actor, `Conversion Status -> ${status}`, ids.join(', '), 'postback');
      return { ok: true, statusCode: 200, message: 'Conversion updated.' };
    }

    case 'update_postback_config': {
      const patch = ((payload.config || payload.patch || payload) ??
        {}) as Partial<GlobalPostbackConfig>;
      if (patch.url) {
        const check = validateSafeOutboundCallbackUrl(patch.url);
        if (!check.valid) {
          return {
            ok: false,
            statusCode: 400,
            message: `Invalid callback URL: ${check.error}`,
          };
        }
      }
      store.postbackConfig = { ...store.postbackConfig, ...patch };
      appendActivityLog(actor, 'Updated Postback Engine Config', 'Global S2S Config', 'postback');
      return {
        ok: true,
        statusCode: 200,
        message: 'Postback configuration saved.',
        data: store.postbackConfig,
      };
    }

    case 'add_ip_whitelist': {
      const ipRecord = (payload.record || payload) as IpWhitelistRecord;
      const ipVal = ipRecord?.ipAddress || '';
      if (!ipVal || !isValidIPv4OrCIDR(ipVal)) {
        return { ok: false, statusCode: 400, message: 'Invalid IPv4 or CIDR notation.' };
      }
      store.ipWhitelist.unshift(ipRecord);
      appendActivityLog(
        actor,
        'Whitelisted S2S IP/CIDR',
        `${ipRecord.ipAddress} (${ipRecord.description})`,
        'security'
      );
      return { ok: true, statusCode: 201, message: 'IP CIDR added to whitelist.', data: ipRecord };
    }

    case 'toggle_ip_status': {
      const id = String(payload.id || '');
      const rule = store.ipWhitelist.find((r) => r.id === id);
      if (!rule) {
        return { ok: false, statusCode: 404, message: 'IP rule not found.' };
      }
      rule.status = rule.status === 'active' ? 'disabled' : 'active';
      appendActivityLog(actor, 'Toggled IP Whitelist Status', id, 'security');
      return { ok: true, statusCode: 200, message: 'IP rule status toggled.', data: rule };
    }

    case 'delete_ip_whitelist': {
      const id = String(payload.id || '');
      store.ipWhitelist = store.ipWhitelist.filter((r) => r.id !== id);
      appendActivityLog(actor, 'Removed IP Whitelist Rule', id, 'security');
      return { ok: true, statusCode: 200, message: 'IP rule removed.' };
    }

    case 'add_template': {
      const tpl = (payload.template || payload) as TemplateRecord;
      if (!tpl || !tpl.id) {
        return { ok: false, statusCode: 400, message: 'Invalid template payload.' };
      }
      store.templates.unshift(tpl);
      appendActivityLog(actor, 'Created Template', `${tpl.id} (${tpl.name})`, 'template');
      return { ok: true, statusCode: 201, message: 'Template created.', data: tpl };
    }

    case 'update_template': {
      const id = String(payload.id || '');
      const patch = (payload.patch || {}) as Partial<TemplateRecord>;
      const tpl = store.templates.find((t) => t.id === id);
      if (!tpl) {
        return { ok: false, statusCode: 404, message: 'Template not found.' };
      }
      Object.assign(tpl, patch);
      appendActivityLog(actor, 'Updated Template', `${tpl.id} (${tpl.name})`, 'template');
      return { ok: true, statusCode: 200, message: 'Template updated.', data: tpl };
    }

    case 'delete_template': {
      const id = String(payload.id || '');
      store.templates = store.templates.filter((t) => t.id !== id);
      appendActivityLog(actor, 'Deleted Template', id, 'template');
      return { ok: true, statusCode: 200, message: 'Template deleted.' };
    }

    case 'create_api_key':
    case 'register_api_key': {
      const keyRecord = (payload.apiKey || payload.record || payload) as ApiKeyRecord;
      const rawSecret = String(payload.rawSecret || '');
      if (!keyRecord || !keyRecord.id) {
        return { ok: false, statusCode: 400, message: 'Invalid API key payload.' };
      }
      store.apiKeys.unshift(keyRecord);
      if (rawSecret) {
        store.apiKeySecrets.unshift({
          keyId: keyRecord.id,
          keyHash: hashApiKeySecret(rawSecret),
          scopes: keyRecord.scopes,
        });
      }
      appendActivityLog(actor, 'Generated API Key', `${keyRecord.id} (${keyRecord.name})`, 'api');
      return { ok: true, statusCode: 201, message: 'API key provisioned.', data: keyRecord };
    }

    case 'revoke_api_key': {
      const id = String(payload.id || '');
      const key = store.apiKeys.find((k) => k.id === id);
      if (!key) {
        return { ok: false, statusCode: 404, message: 'API key not found.' };
      }
      key.status = 'revoked';
      appendActivityLog(actor, 'Revoked API Key', id, 'api');
      return { ok: true, statusCode: 200, message: 'API key revoked.', data: key };
    }

    case 'add_payment':
    case 'create_payment': {
      const payment = (payload.payment || payload.record || payload) as PaymentRecord;
      if (!payment || !payment.id) {
        return { ok: false, statusCode: 400, message: 'Invalid payment payload.' };
      }
      store.payments.unshift(payment);
      appendActivityLog(
        actor,
        `Queued ${payment.recipientType} Payout`,
        `${payment.id} (${payment.recipientName} · ₹${payment.amountInr})`,
        'earning'
      );
      return { ok: true, statusCode: 201, message: 'Payment queued.', data: payment };
    }

    case 'update_payment': {
      const id = String(payload.id || payload.paymentId || '');
      const patch = (payload.patch || payload) as Partial<PaymentRecord>;
      const pay = store.payments.find((p) => p.id === id);
      if (!pay) {
        return { ok: false, statusCode: 404, message: 'Payment record not found.' };
      }
      Object.assign(pay, patch);
      appendActivityLog(actor, `Payment Status -> ${pay.status}`, pay.id, 'earning');
      return { ok: true, statusCode: 200, message: 'Payment updated.', data: pay };
    }

    case 'add_billing': {
      const billing = (payload.billing || payload.record || payload) as BillingTransactionRecord;
      if (!billing || !billing.id) {
        return { ok: false, statusCode: 400, message: 'Invalid billing record.' };
      }
      store.billings.unshift(billing);
      appendActivityLog(
        actor,
        'Recorded Advertiser Billing',
        `${billing.id} (${billing.invoiceNumber})`,
        'earning'
      );
      return { ok: true, statusCode: 201, message: 'Billing invoice recorded.', data: billing };
    }

    case 'update_billing_status': {
      const id = String(payload.id || '');
      const status = payload.status as BillingTransactionStatus;
      const gatewayReference = payload.gatewayReference
        ? String(payload.gatewayReference)
        : undefined;
      const bill = store.billings.find((b) => b.id === id);
      if (!bill) {
        return { ok: false, statusCode: 404, message: 'Billing record not found.' };
      }
      bill.status = status;
      if (gatewayReference) {
        bill.gatewayReference = gatewayReference;
      }
      appendActivityLog(actor, `Billing Status -> ${status}`, id, 'earning');
      return { ok: true, statusCode: 200, message: 'Billing updated.', data: bill };
    }

    case 'update_settings': {
      const patch = (payload.patch || payload) as Partial<BackendSystemSettings>;
      store.settings = { ...store.settings, ...patch };
      appendActivityLog(actor, 'Updated System Settings', 'Core System Config', 'security');
      persistBackendStoreToDisk();
      return { ok: true, statusCode: 200, message: 'System settings saved.', data: store.settings };
    }

    case 'record_tracker_open': {
      const ev = (payload.event || payload) as UniversalTrackerOpenEvent;
      if (ev && ev.id) {
        const exists = store.trackerOpenEvents.some((item) => item.id === ev.id);
        if (!exists) {
          store.trackerOpenEvents.unshift(ev);
          persistBackendStoreToDisk();
        }
        return { ok: true, statusCode: 201, message: 'Tracker open event synced.', data: ev };
      }
      return { ok: false, statusCode: 400, message: 'Invalid tracker open event.' };
    }

    case 'reset_store': {
      globalThis.__CROSX_BACKEND_STORE__ = createInitialBackendStore();
      persistBackendStoreToDisk();
      return {
        ok: true,
        statusCode: 200,
        message: 'Backend operational store reset to clean production state.',
      };
    }

    default:
      return {
        ok: false,
        statusCode: 400,
        message: `Unsupported backend store action '${action}'.`,
      };
  }
}

export function getCampaignUnitPayoutSummary(campaign: CampaignRecord) {
  const store = getBackendStore();
  return {
    unitPayoutInr: getCampaignUnitPayoutInINR(campaign, store.settings.exchangeRates),
    advertiserPayoutInr: getCampaignAdvertiserPayoutInINR(campaign, store.settings.exchangeRates),
    referralPayoutInr: getCampaignEffectiveReferralPayoutInINR(
      campaign,
      store.settings.exchangeRates
    ).amountInr,
  };
}
