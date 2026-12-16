import crypto from 'node:crypto';
import fs from 'node:fs';
import type { NextRequest } from 'next/server';
import { getSupabaseServerClient } from './supabase-server';
import { clearAuthTelemetryInRedis } from './session-server';
import {
  REDIS_CACHE_KEYS,
  getRedisCache,
  invalidateSupabaseReadCaches,
  setRedisCache,
} from './upstash-redis';
import {
  inspectPayloadForMaliciousPatterns,
  sanitizeUntrustedString,
  signClickAttributionToken,
  validateConversionIntegrityAgainstFakeEvents,
} from './security-shield';
import type {
  CustomReferralShortLinkConfig,
  HydratedPublicCatalog,
} from './public-catalog-types';
import {
  type DispatchWebhookOptions,
  type OutboundWebhookDeliveryLog,
  type OutboundWebhookEndpoint,
  type OutboundWebhookEventType,
  dispatchRealtimeWebhooks,
  dispatchSingleWebhook,
  generateWebhookSigningSecret,
  sanitizeCustomWebhookHeaders,
  validateWebhookTargetUrl,
} from './webhook-dispatcher';
import {
  type SubmissionRecord,
  type ClickRecord,
  type ConversionRecord,
  type GlobalPostbackConfig,
  type IpWhitelistRecord,
  type TemplateRecord,
  type ApiKeyRecord,
  type ActivityLogItem,
  type DatabaseClearCategory,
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
  DEFAULT_ADVANCED_OPTIONS,
  roundPaise,
  validateAndNormalizeUpiId,
  hashUpiId,
  maskIpAddress,
  isValidIPv4,
  isValidIPv6,
  ipv6ToBigInt,
  normalizeClientIp,
  isValidIPv4OrCIDR,
  sanitizeMacroParam,
  parseOptionalPayoutParam,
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
  isSameCampaignOrOffer,
  getCampaignEffectiveReferralPayoutInINR,
  buildAdvertiserRedirectUrl,
  parseCompositeClickId,
  buildCompositeClickId,
  deduplicateSubmissions,
  reconcileCampaignMetricsFromLedger,
  normalizePostbackStatusAlias,
  formatMaskedPersonName,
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
  type CrmCommitItemPayload,
} from './crosx-logic';

export class BackendDatabaseFetchError extends Error {
  statusCode = 503;
  constructor(message = 'Unable to load live panel data. Please retry.') {
    super(message);
    this.name = 'BackendDatabaseFetchError';
  }
}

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
  timestampAutoFilled?: boolean;
  isPayableEvent?: boolean;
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
  outboundWebhooks: OutboundWebhookEndpoint[];
  webhookDeliveries: OutboundWebhookDeliveryLog[];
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

export class ApiKeyConfigurationError extends Error {
  public readonly statusCode = 503;

  constructor(message: string) {
    super(message);
    this.name = 'ApiKeyConfigurationError';
  }
}

export function hashApiKeySecret(rawSecret: string): string {
  const pepper = (process.env.API_KEY_PEPPER || '').trim();
  if (!pepper) {
    throw new ApiKeyConfigurationError(
      'Server configuration error: API_KEY_PEPPER environment variable must be set to hash or verify API keys.'
    );
  }
  return crypto
    .createHmac('sha256', pepper)
    .update(rawSecret.trim())
    .digest('hex');
}

/**
 * Creates a clean, empty request-scoped operational store structure.
 * Never attached to globalThis or module-level variables.
 */
export function createEmptyBackendStore(): BackendOperationalStore {
  return {
    campaigns: structuredClone(INITIAL_CAMPAIGNS),
    referrals: structuredClone(INITIAL_REFERRALS),
    trackers: structuredClone(INITIAL_TRACKERS),
    trackerOpenEvents: structuredClone(INITIAL_TRACKER_OPEN_EVENTS),
    submissions: structuredClone(INITIAL_SUBMISSIONS),
    clicks: structuredClone(INITIAL_CLICKS),
    conversions: structuredClone(INITIAL_CONVERSIONS),
    postbackConfig: structuredClone(INITIAL_POSTBACK_CONFIG),
    outboundWebhooks: [],
    webhookDeliveries: [],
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

const DISK_OPERATIONAL_VAULT_PATH = '/tmp/crosx-operational-vault-v1.json';

function mergeById<T extends { id: string }>(primary: T[], secondary: T[]): T[] {
  const seen = new Map<string, T>();
  for (const item of primary) {
    if (item && item.id) {
      seen.set(item.id, item);
    }
  }
  for (const item of secondary) {
    if (item && item.id && !seen.has(item.id)) {
      seen.set(item.id, item);
    }
  }
  return Array.from(seen.values());
}

function readDiskOperationalVault(): BackendOperationalStore | null {
  try {
    if (!fs.existsSync(DISK_OPERATIONAL_VAULT_PATH)) return null;
    const raw = fs.readFileSync(DISK_OPERATIONAL_VAULT_PATH, 'utf8');
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<BackendOperationalStore>;
    const base = createEmptyBackendStore();
    return {
      campaigns: Array.isArray(parsed.campaigns) ? parsed.campaigns : base.campaigns,
      referrals: Array.isArray(parsed.referrals) ? parsed.referrals : base.referrals,
      trackers: Array.isArray(parsed.trackers) ? parsed.trackers : base.trackers,
      trackerOpenEvents: Array.isArray(parsed.trackerOpenEvents)
        ? parsed.trackerOpenEvents
        : base.trackerOpenEvents,
      submissions: Array.isArray(parsed.submissions) ? parsed.submissions : base.submissions,
      clicks: Array.isArray(parsed.clicks) ? parsed.clicks : base.clicks,
      conversions: Array.isArray(parsed.conversions) ? parsed.conversions : base.conversions,
      postbackConfig:
        parsed.postbackConfig && typeof parsed.postbackConfig === 'object'
          ? { ...base.postbackConfig, ...parsed.postbackConfig }
          : base.postbackConfig,
      outboundWebhooks: Array.isArray(parsed.outboundWebhooks)
        ? parsed.outboundWebhooks
        : base.outboundWebhooks,
      webhookDeliveries: Array.isArray(parsed.webhookDeliveries)
        ? parsed.webhookDeliveries
        : base.webhookDeliveries,
      ipWhitelist: Array.isArray(parsed.ipWhitelist) ? parsed.ipWhitelist : base.ipWhitelist,
      templates: Array.isArray(parsed.templates) ? parsed.templates : base.templates,
      apiKeys: Array.isArray(parsed.apiKeys) ? parsed.apiKeys : base.apiKeys,
      apiKeySecrets: Array.isArray(parsed.apiKeySecrets)
        ? parsed.apiKeySecrets
        : base.apiKeySecrets,
      payments: Array.isArray(parsed.payments) ? parsed.payments : base.payments,
      billings: Array.isArray(parsed.billings) ? parsed.billings : base.billings,
      activityLogs: Array.isArray(parsed.activityLogs) ? parsed.activityLogs : base.activityLogs,
      trackingTelemetryLogs: Array.isArray(parsed.trackingTelemetryLogs)
        ? parsed.trackingTelemetryLogs
        : base.trackingTelemetryLogs,
      settings:
        parsed.settings && typeof parsed.settings === 'object'
          ? { ...base.settings, ...parsed.settings }
          : base.settings,
      engineBootTimestamp:
        typeof parsed.engineBootTimestamp === 'string'
          ? parsed.engineBootTimestamp
          : base.engineBootTimestamp,
      totalProcessedEvents:
        typeof parsed.totalProcessedEvents === 'number'
          ? parsed.totalProcessedEvents
          : base.totalProcessedEvents,
    };
  } catch {
    return null;
  }
}

const L1_STORE_TTL_MS = 12_000;
const L1_PUBLIC_CATALOG_TTL_MS = 30_000;
const L2_REDIS_PUBLIC_CATALOG_TTL_SECONDS = 60;
let l1CachedStore: { data: BackendOperationalStore; expiresAt: number } | null = null;
let inflightStoreLoad: Promise<BackendOperationalStore> | null = null;

export interface PublicCatalogSnapshot {
  campaigns: CampaignRecord[];
  templates: TemplateRecord[];
  exchangeRates: BackendOperationalStore['settings']['exchangeRates'];
  referralTrackers: Array<{
    id: string;
    campaignId: string;
    offerId: string;
    partnerSource?: string;
    postbackCallbackUrl?: string;
    createdAt?: string;
  }>;
}

const globalCatalogCacheHolder = globalThis as typeof globalThis & {
  __crosxL1PublicCatalog?: {
    data: PublicCatalogSnapshot;
    expiresAt: number;
  } | null;
  __crosxInflightPublicCatalog?: Promise<PublicCatalogSnapshot> | null;
};

export function invalidateBackendMemoryCache(): void {
  l1CachedStore = null;
  globalCatalogCacheHolder.__crosxL1PublicCatalog = null;
}

/**
 * Resilient Supabase upsert helper:
 * 1. Checks Supabase `{ error }` explicitly (Supabase JS never throws on SQL errors!).
 * 2. If a column is missing on an older DB schema or a secondary unique constraint conflicts,
 *    automatically retries with fallback columns / update so conversions & submissions are NEVER silently dropped.
 */
async function upsertRowResilient(
  supabase: NonNullable<ReturnType<typeof getSupabaseServerClient>>,
  table: string,
  row: Record<string, unknown>,
  options?: {
    onConflict?: string;
    secondaryUniqueKey?: string;
  }
): Promise<{ ok: boolean; errorMessage?: string }> {
  const conflictCol = options?.onConflict || 'id';
  try {
    let workingRow: Record<string, unknown> = { ...row };
    let lastErrorMessage = '';

    for (let attempt = 0; attempt < 4; attempt++) {
      const { error } = await supabase
        .from(table)
        .upsert(workingRow, { onConflict: conflictCol });
      if (!error) return { ok: true };

      const errMsg = String(error.message || '');
      lastErrorMessage = errMsg;

      // Fallback 1: If a column does not exist on an older live schema, drop that column and retry
      const missingColMatch =
        errMsg.match(/Could not find the '([^']+)' column/i) ||
        errMsg.match(/column "([^"]+)" of relation/i);
      if (missingColMatch?.[1] && missingColMatch[1] in workingRow) {
        delete workingRow[missingColMatch[1]];
        continue;
      }

      // Fallback 2: If a secondary unique constraint (e.g. conversion_id) collided, upsert on that column
      if (
        options?.secondaryUniqueKey &&
        workingRow[options.secondaryUniqueKey] !== undefined &&
        /duplicate key|unique constraint/i.test(errMsg)
      ) {
        const retryRes = await supabase
          .from(table)
          .upsert(workingRow, { onConflict: options.secondaryUniqueKey });
        if (!retryRes.error) return { ok: true };
        lastErrorMessage = String(retryRes.error.message || lastErrorMessage);
      }

      break;
    }

    // Fallback 3: Retry once in case of transient PostgREST hiccup
    const secondTry = await supabase
      .from(table)
      .upsert(workingRow, { onConflict: conflictCol });
    if (!secondTry.error) return { ok: true };

    return { ok: false, errorMessage: secondTry.error.message || lastErrorMessage };
  } catch (err) {
    return {
      ok: false,
      errorMessage: err instanceof Error ? err.message : 'Supabase write failed',
    };
  }
}

/**
 * Bulk-batched resilient Supabase upsert:
 * 1. Sends chunks of up to 50 rows in a SINGLE HTTP round-trip (`supabase.from(table).upsert(chunk)`).
 * 2. If a chunk fails (e.g. legacy schema column mismatch or secondary unique key collision),
 *    automatically falls back to bounded-concurrency parallel `upsertRowResilient` calls.
 * Eliminates O(N) sequential N+1 DB round-trips on CRM imports, status updates, and deletions.
 */
async function upsertRowsBatchResilient(
  supabase: NonNullable<ReturnType<typeof getSupabaseServerClient>>,
  table: string,
  rows: Record<string, unknown>[],
  options?: {
    onConflict?: string;
    secondaryUniqueKey?: string;
    chunkSize?: number;
    concurrency?: number;
  }
): Promise<void> {
  if (!Array.isArray(rows) || rows.length === 0) return;
  if (rows.length === 1) {
    await upsertRowResilient(supabase, table, rows[0], options);
    return;
  }

  const conflictCol = options?.onConflict || 'id';
  const chunkSize = options?.chunkSize ?? 50;
  const concurrency = options?.concurrency ?? 10;

  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    try {
      const { error } = await supabase
        .from(table)
        .upsert(chunk, { onConflict: conflictCol });
      if (!error) continue;
    } catch {
      // Fall through to per-row resilient fallback
    }

    for (let j = 0; j < chunk.length; j += concurrency) {
      await Promise.allSettled(
        chunk
          .slice(j, j + concurrency)
          .map((row) => upsertRowResilient(supabase, table, row, options))
      );
    }
  }
}

function writeDiskOperationalVault(store: BackendOperationalStore): void {
  const hasSupabase = Boolean(getSupabaseServerClient());
  // Only refresh slim public catalog in-memory cache (for fast public offer/tracker pages).
  // NEVER write mutable admin operational state into stale Redis or L1 caches when Supabase is active!
  const freshCatalog: PublicCatalogSnapshot = {
    campaigns: store.campaigns,
    templates: store.templates,
    exchangeRates: store.settings.exchangeRates,
    referralTrackers: store.trackers
      .filter((t) => t.postbackCallbackUrl?.startsWith('crosx-refsplit://'))
      .map((t) => ({
        id: t.id,
        campaignId: t.campaignId,
        offerId: t.offerId,
        partnerSource: t.partnerSource,
        postbackCallbackUrl: t.postbackCallbackUrl,
        createdAt: t.createdAt,
      })),
  };
  globalCatalogCacheHolder.__crosxL1PublicCatalog = {
    data: freshCatalog,
    expiresAt: Date.now() + L1_PUBLIC_CATALOG_TTL_MS,
  };

  if (!hasSupabase) {
    // Offline / local preview without Supabase: keep L1 + local disk vault active
    l1CachedStore = {
      data: structuredClone(store),
      expiresAt: Date.now() + L1_STORE_TTL_MS,
    };
    try {
      fs.writeFileSync(
        DISK_OPERATIONAL_VAULT_PATH,
        JSON.stringify(store),
        'utf8'
      );
    } catch {
      // Ignore disk write errors on read-only file systems
    }
  } else {
    // Supabase is authoritative: clear L1 admin store so next read always gets fresh PostgreSQL truth
    l1CachedStore = null;
  }
}

// ============================================================================
// SUPABASE POSTGRESQL ROW <-> RECORD MAPPERS
// ============================================================================

function parseRecordJson<T>(row: Record<string, unknown>): T | null {
  if (row.record_json && typeof row.record_json === 'object') {
    return row.record_json as T;
  }
  return null;
}

function mapCampaignToRow(c: CampaignRecord): Record<string, unknown> {
  return {
    id: c.id,
    offer_id: c.offerId,
    name: c.name,
    brand: c.brand,
    category: c.category || 'CPA / Fintech',
    status: c.status,
    currency: c.currency || 'INR',
    exchange_rate_to_inr: c.exchangeRateToInr || 1,
    advertiser_payout_original: c.advertiserPayout || 0,
    publisher_payout_original: c.payoutAmount || 0,
    referral_payout_inr: c.referralPayout || 0,
    daily_cap: c.dailyCap || 500,
    total_cap: c.totalCap || 10000,
    start_date: c.startDate || null,
    end_date: c.endDate || null,
    preview_url: c.logoAsset || null,
    tracking_url: c.trackingUrl || 'https://crosmo.crosx.in/api/tracking/engine',
    attribution_method: c.trackingMethod || 'S2S',
    payable_event_id: c.payableEventId || 'kyc_approved',
    events: c.conversionEvents || [],
    event_alerts: c.eventAlerts || [],
    advanced_options: c.advancedOptions || DEFAULT_ADVANCED_OPTIONS,
    record_json: c,
    updated_at: new Date().toISOString(),
  };
}

function mapRowToCampaign(row: Record<string, unknown>): CampaignRecord {
  const fromJson = parseRecordJson<CampaignRecord>(row);
  if (fromJson && fromJson.id) return fromJson;
  return {
    id: String(row.id || ''),
    offerId: String(row.offer_id || row.id || ''),
    name: String(row.name || 'Untitled Campaign'),
    brand: String(row.brand || 'Enterprise Brand'),
    category: String(row.category || 'CPA / Fintech'),
    description: String(row.description || ''),
    status: (row.status as CampaignRecord['status']) || 'active',
    startDate: String(row.start_date || '2026-01-01'),
    endDate: String(row.end_date || '2026-12-31'),
    totalCap: Number(row.total_cap ?? 10000),
    unlimitedCap: false,
    logoAsset:
      row.preview_url &&
      typeof row.preview_url === 'object' &&
      typeof (row.preview_url as { dataUrl?: unknown }).dataUrl === 'string'
        ? (row.preview_url as CampaignRecord['logoAsset'])
        : null,
    trackingMethod: (row.attribution_method as TrackingMethod) || 'S2S',
    trackingUrl: String(
      row.tracking_url || 'https://crosmo.crosx.in/api/tracking/engine'
    ),
    clickTrackingEnabled: true,
    conversionTrackingEnabled: true,
    attributionWindowDays: 30,
    attributionModel: 'last_touch',
    conversionEvents: Array.isArray(row.events)
      ? (row.events as CampaignRecord['conversionEvents'])
      : [],
    eventAlerts: Array.isArray(row.event_alerts)
      ? (row.event_alerts as CampaignRecord['eventAlerts'])
      : [],
    templateId: 'TPL-401',
    payoutType: 'CPA',
    advertiserPayout: Number(row.advertiser_payout_original ?? 0),
    payoutAmount: Number(row.publisher_payout_original ?? 0),
    referralPayout: Number(row.referral_payout_inr ?? 0),
    currency: (row.currency as SupportedCurrency) || 'INR',
    exchangeRateToInr: Number(row.exchange_rate_to_inr ?? 1),
    payableEventId: String(row.payable_event_id || 'kyc_approved'),
    leadEventId:
      typeof row.lead_event_id === 'string' && row.lead_event_id.trim()
        ? row.lead_event_id.trim()
        : undefined,
    conversionCondition: 'Verified Payable Event',
    dailyCap: Number(row.daily_cap ?? 500),
    advancedOptions:
      row.advanced_options && typeof row.advanced_options === 'object'
        ? { ...DEFAULT_ADVANCED_OPTIONS, ...(row.advanced_options as object) }
        : { ...DEFAULT_ADVANCED_OPTIONS },
    clicks: 0,
    conversions: 0,
    revenue: 0,
    payoutTotal: 0,
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

function mapClickToRow(clk: ClickRecord): Record<string, unknown> {
  return {
    id: clk.id,
    click_id: clk.clickId,
    campaign_id: clk.campaignId,
    offer_id: clk.offerId,
    campaign_name: clk.campaignName,
    source: clk.source,
    sub_id: clk.subId,
    ip_address: clk.ipAddress,
    country: clk.country,
    device: clk.device,
    os: clk.os,
    status: clk.status || (clk.unique ? 'unique' : 'filtered'),
    latency_ms: clk.latencyMs ?? clk.redirectLatencyMs ?? 12,
    record_json: clk,
    created_at: clk.timestamp,
  };
}

function mapRowToClick(row: Record<string, unknown>): ClickRecord {
  const fromJson = parseRecordJson<ClickRecord>(row);
  if (fromJson && fromJson.id) return fromJson;
  const status = row.status === 'filtered' ? 'filtered' : 'unique';
  const latency = Number(row.latency_ms ?? 12);
  return {
    id: String(row.id || ''),
    clickId: String(row.click_id || ''),
    campaignId: String(row.campaign_id || ''),
    offerId: String(row.offer_id || ''),
    campaignName: String(row.campaign_name || ''),
    source: String(row.source || 'direct_traffic'),
    subId: String(row.sub_id || 'direct_s2s'),
    ipAddress: String(row.ip_address || '0.0.0.0'),
    country: String(row.country || 'IN'),
    device: (row.device as ClickRecord['device']) || 'Desktop',
    os: String(row.os || 'Linux / Unix'),
    redirectLatencyMs: latency,
    latencyMs: latency,
    unique: status === 'unique',
    status,
    timestamp: String(row.created_at || new Date().toISOString()),
  };
}

function mapSubmissionToRow(sub: SubmissionRecord): Record<string, unknown> {
  const upiVal =
    sub.userData && typeof sub.userData.upi_id === 'string'
      ? sub.userData.upi_id
      : null;
  return {
    id: sub.id,
    campaign_id: sub.campaignId,
    offer_id: sub.offerId,
    click_id: sub.clickId,
    sub_id: sub.subId,
    user_identifier: sub.leadEmail || 'applicant@crosx.in',
    upi_id: upiVal,
    user_data: sub.userData || {},
    referral_id: sub.referralId || null,
    template_id: sub.templateId || null,
    ip_address: sub.ipAddress || '0.0.0.0',
    device_os: `${sub.device} · ${sub.os}`,
    status: sub.status,
    record_json: sub,
    submitted_at: sub.timestamp,
  };
}

function mapRowToSubmission(row: Record<string, unknown>): SubmissionRecord {
  const fromJson = parseRecordJson<SubmissionRecord>(row);
  if (fromJson && fromJson.id) return fromJson;
  const userData =
    row.user_data && typeof row.user_data === 'object'
      ? (row.user_data as Record<string, string | number | boolean>)
      : {};
  return {
    id: String(row.id || ''),
    campaignId: String(row.campaign_id || ''),
    offerId: String(row.offer_id || ''),
    campaignName: String(row.campaign_id || ''),
    clickId: String(row.click_id || ''),
    source: 'direct_submission',
    subId: String(row.sub_id || ''),
    leadEmail: String(row.user_identifier || 'applicant@crosx.in'),
    userData,
    referralId: typeof row.referral_id === 'string' ? row.referral_id : null,
    referralStatus: row.referral_id ? 'pending' : 'none',
    templateId: String(row.template_id || 'TPL-DEFAULT'),
    templateName: 'Standard Intake Schema',
    os: 'Android 15',
    country: 'IN',
    device: 'Mobile',
    ipAddress: String(row.ip_address || '0.0.0.0'),
    status: (row.status as SubmissionRecord['status']) || 'pending',
    payloadSummary: 'schema_valid=true',
    timestamp: String(row.submitted_at || new Date().toISOString()),
  };
}

function mapConversionToRow(
  conv: ConversionRecord,
  matchedSubmissionId: string | null = null
): Record<string, unknown> {
  return {
    id: conv.id,
    conversion_id: conv.conversionId,
    submission_id: matchedSubmissionId,
    campaign_id: conv.campaignId,
    offer_id: conv.offerId,
    click_id: conv.clickId,
    sub_id: conv.subId || null,
    event_name: conv.eventType,
    tracking_method: conv.trackingMethod || 'S2S',
    status: conv.status,
    revenue_inr: conv.revenue,
    payout_inr: conv.payout,
    ip_address: conv.ipAddress,
    transaction_id: conv.conversionId,
    is_simulation: false,
    record_json: conv,
    converted_at: conv.timestamp,
  };
}

function mapRowToConversion(row: Record<string, unknown>): ConversionRecord {
  const fromJson = parseRecordJson<ConversionRecord>(row);
  if (fromJson && fromJson.id) return fromJson;
  const statusVal =
    (row.status as ConversionRecord['status']) || 'approved';
  const payoutVal = Number(row.payout_inr ?? 0);
  const revenueVal = Number(row.revenue_inr ?? 0);
  const inferredNonPayable =
    String(statusVal).toLowerCase() === 'pending' &&
    payoutVal === 0 &&
    revenueVal === 0;
  return {
    id: String(row.id || ''),
    conversionId: String(row.conversion_id || row.transaction_id || ''),
    submissionId: row.submission_id ? String(row.submission_id) : undefined,
    clickId: String(row.click_id || ''),
    campaignId: String(row.campaign_id || ''),
    offerId: String(row.offer_id || ''),
    campaignName: String(row.campaign_id || ''),
    source: 'direct_s2s',
    subId: String(row.sub_id || ''),
    eventType: String(row.event_name || 'kyc_approved'),
    isPayableEvent: !inferredNonPayable,
    payout: payoutVal,
    revenue: revenueVal,
    sourceCurrency: 'INR',
    exchangeRateToInr: 1,
    status: statusVal,
    postbackFired: true,
    trackingMethod: (row.tracking_method as TrackingMethod) || 'S2S',
    trackingStatus: 'Delivered',
    ipAddress: String(row.ip_address || '0.0.0.0'),
    timestamp: String(row.converted_at || new Date().toISOString()),
  };
}

function mapReferralToRow(
  ref: ReferralRecord,
  referrerUpi?: string,
  referredUpi?: string
): Record<string, unknown> {
  const resolvedReferrerUpi =
    (referrerUpi || ref.referrerUpi || '').trim() || 'partner@upi';
  const resolvedReferredUpi =
    (referredUpi || ref.referredUpi || '').trim() || 'applicant@upi';
  return {
    id: ref.id,
    campaign_id: ref.campaignId,
    offer_id: ref.offerId,
    referrer_code: ref.referrerId,
    referrer_name: ref.referrerName,
    referrer_upi: resolvedReferrerUpi,
    referred_user: ref.referredUserName,
    referred_upi: resolvedReferredUpi,
    referred_upi_hash: ref.referredUpiHash,
    same_upi_allowed: !ref.sameUpiFlagged,
    same_upi_flagged: ref.sameUpiFlagged,
    conversion_completed: ref.conversionCompleted,
    qualification_status: ref.status,
    reward_inr: ref.payoutAmount,
    payout_status: ref.status === 'approved' ? 'approved' : 'pending',
    record_json: ref,
    created_at: ref.createdAt,
  };
}

function mapRowToReferral(row: Record<string, unknown>): ReferralRecord {
  const fromJson = parseRecordJson<ReferralRecord>(row);
  if (fromJson && fromJson.id) return fromJson;
  return {
    id: String(row.id || ''),
    campaignId: String(row.campaign_id || ''),
    offerId: String(row.offer_id || ''),
    campaignName: String(row.campaign_id || ''),
    referrerName: String(row.referrer_name || 'Partner Referrer'),
    referrerId: String(row.referrer_code || 'PRT-001'),
    referrerEmail: 'partner@crosx.in',
    referredUserName: String(row.referred_user || 'Referred User'),
    referredUserEmail: 'referred@crosx.in',
    referredUpiHash: String(row.referred_upi_hash || ''),
    sameUpiFlagged: Boolean(row.same_upi_flagged),
    linkedEventIdentifier: 'kyc_approved',
    attributionModel: 'first_referrer',
    conversionCompleted: Boolean(row.conversion_completed),
    payoutAmount: Number(row.reward_inr ?? 0),
    currency: 'INR',
    exchangeRateToInr: 1,
    status: (row.qualification_status as ReferralStatus) || 'pending',
    notes: 'Synced from Supabase PostgreSQL',
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

function mapTrackerToRow(trk: TrackerRecord): Record<string, unknown> {
  return {
    id: trk.id,
    name: trk.name,
    campaign_id: trk.campaignId,
    offer_id: trk.offerId,
    tracker_type: trk.trackingMethod,
    partner_source: trk.partnerSource,
    endpoint_url: trk.trackingUrl,
    postback_callback_url: trk.postbackCallbackUrl,
    status: trk.status,
    total_clicks: trk.clicks,
    unique_clicks: trk.clicks,
    conversions: trk.conversions,
    referral_conversions: trk.referralConversions ?? 0,
    payout_inr: trk.trackedPayoutInr,
    record_json: trk,
  };
}

function mapRowToTracker(row: Record<string, unknown>): TrackerRecord {
  const fromJson = parseRecordJson<TrackerRecord>(row);
  if (fromJson && fromJson.id) return fromJson;
  return {
    id: String(row.id || ''),
    name: String(row.name || 'Attribution Tracker'),
    campaignId: String(row.campaign_id || ''),
    offerId: String(row.offer_id || ''),
    campaignName: String(row.campaign_id || ''),
    trackingMethod: (row.tracker_type as TrackingMethod) || 'S2S',
    partnerSource: String(row.partner_source || 'Affiliate Partner'),
    primarySubIdParam: 'x',
    secondarySubIds: ['x1', 'x2'],
    trackingUrl: String(row.endpoint_url || ''),
    postbackCallbackUrl: String(row.postback_callback_url || ''),
    status: (row.status as TrackerStatus) || 'active',
    clicks: Number(row.total_clicks ?? 0),
    conversions: Number(row.conversions ?? 0),
    referralConversions: Number(row.referral_conversions ?? 0),
    trackedPayoutInr: Number(row.payout_inr ?? 0),
    avgLatencyMs: 14,
    lastPingAt: 'Recently',
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

function mapPaymentToRow(pay: PaymentRecord): Record<string, unknown> {
  return {
    id: pay.id,
    recipient_name: pay.recipientName,
    recipient_upi: pay.recipientIdentifier,
    recipient_type: pay.recipientType,
    campaign_id: pay.campaignId || null,
    conversion_id: pay.relatedConversionId || null,
    payment_method: pay.paymentMethod,
    amount_inr: pay.amountInr,
    status: pay.status,
    execution_mode: pay.executionMode || 'live_reconciled',
    gateway_reference: pay.gatewayReference || null,
    idempotency_key: pay.idempotencyKey || null,
    record_json: pay,
    paid_at: pay.paidDate || null,
  };
}

function mapRowToPayment(row: Record<string, unknown>): PaymentRecord {
  const fromJson = parseRecordJson<PaymentRecord>(row);
  if (fromJson && fromJson.id) return fromJson;
  return {
    id: String(row.id || ''),
    recipientName: String(row.recipient_name || ''),
    recipientIdentifier: String(row.recipient_upi || ''),
    recipientType: (row.recipient_type as PaymentRecord['recipientType']) || 'User',
    campaignId: String(row.campaign_id || ''),
    offerId: String(row.campaign_id || ''),
    campaignName: String(row.campaign_id || ''),
    advertiserName: 'Enterprise Partner',
    relatedConversionId: String(row.conversion_id || ''),
    paymentMethod: (row.payment_method as PaymentRecord['paymentMethod']) || 'UPI Instant',
    amountInr: Number(row.amount_inr ?? 0),
    sourceCurrency: 'INR',
    sourceAmount: Number(row.amount_inr ?? 0),
    exchangeRateToInr: 1,
    status: (row.status as PaymentRecord['status']) || 'Pending',
    executionMode:
      (row.execution_mode as PaymentRecord['executionMode']) || 'live_reconciled',
    gatewayReference: String(row.gateway_reference || ''),
    idempotencyKey: String(row.idempotency_key || ''),
    createdDate: String(row.created_at || new Date().toISOString()),
    paidDate: typeof row.paid_at === 'string' ? row.paid_at : null,
    auditTrail: [],
  };
}

function mapBillingToRow(bill: BillingTransactionRecord): Record<string, unknown> {
  return {
    id: bill.id,
    invoice_number: bill.invoiceNumber,
    advertiser_name: bill.advertiserName,
    campaign_id: bill.campaignId || null,
    billing_period: bill.billingPeriod || 'Current Cycle',
    billed_amount_inr: bill.amountInr,
    received_amount_inr: bill.amountInr,
    status: bill.status,
    payment_method: bill.paymentMethod,
    gateway_reference: bill.gatewayReference,
    record_json: bill,
  };
}

function mapRowToBilling(row: Record<string, unknown>): BillingTransactionRecord {
  const fromJson = parseRecordJson<BillingTransactionRecord>(row);
  if (fromJson && fromJson.id) return fromJson;
  const amount = Number(row.received_amount_inr ?? row.billed_amount_inr ?? 0);
  return {
    id: String(row.id || ''),
    invoiceNumber: String(row.invoice_number || ''),
    advertiserName: String(row.advertiser_name || ''),
    campaignId: String(row.campaign_id || ''),
    offerId: String(row.campaign_id || ''),
    campaignName: String(row.campaign_id || ''),
    sourceAmount: amount,
    sourceCurrency: 'INR',
    exchangeRateToInr: 1,
    amountInr: amount,
    status: (row.status as BillingTransactionStatus) || 'Received',
    paymentMethod: String(row.payment_method || 'NEFT / RTGS Wire'),
    gatewayReference: String(row.gateway_reference || ''),
    idempotencyKey: String(row.id || ''),
    billingPeriod: String(row.billing_period || 'Current Cycle'),
    transactionDate: String(row.issued_date || new Date().toISOString()),
  };
}

/**
 * Authoritative Supabase PostgreSQL loader:
 * - When Supabase is configured, PostgreSQL is the SINGLE SOURCE OF TRUTH (no stale L1/L2 admin
 *   snapshot cache, and NEVER merges stale `/tmp` disk vault rows that could resurrect deleted data
 *   or serve outdated state to newly logged-in devices).
 * - Uses in-flight request coalescing (`inflightStoreLoad`) so concurrent requests share one DB round-trip.
 * - Falls back to local disk vault ONLY when Supabase is not configured (offline/test environments).
 */
export async function loadBackendStoreFromSupabase(
  forceRefresh = false
): Promise<BackendOperationalStore> {
  const supabase = getSupabaseServerClient();

  if (!supabase) {
    if (!forceRefresh && l1CachedStore && Date.now() < l1CachedStore.expiresAt) {
      return structuredClone(l1CachedStore.data);
    }
    const offlineStore = readDiskOperationalVault() || createEmptyBackendStore();
    l1CachedStore = {
      data: structuredClone(offlineStore),
      expiresAt: Date.now() + L1_STORE_TTL_MS,
    };
    return offlineStore;
  }

  if (!forceRefresh && inflightStoreLoad) {
    const shared = await inflightStoreLoad;
    return structuredClone(shared);
  }

  const runLoad = async (): Promise<BackendOperationalStore> => {
    // Always start clean when Supabase is connected so deleted records NEVER resurrect from /tmp
    const store = createEmptyBackendStore();

    try {
      const [
        campaignsRes,
        clicksRes,
        submissionsRes,
        conversionsRes,
        referralsRes,
        trackersRes,
        trackerOpenRes,
        paymentsRes,
        billingsRes,
        templatesRes,
        ipWhitelistRes,
        apiKeysRes,
        telemetryRes,
        settingsRes,
        postbackCfgRes,
        activityRes,
      ] = await Promise.all([
        supabase.from('campaigns').select('*').order('created_at', { ascending: false }).limit(200),
        supabase.from('clicks').select('*').order('created_at', { ascending: false }).limit(300),
        supabase.from('submissions').select('*').order('submitted_at', { ascending: false }).limit(300),
        supabase.from('conversions').select('*').order('converted_at', { ascending: false }).limit(300),
        supabase.from('referrals').select('*').order('created_at', { ascending: false }).limit(300),
        supabase.from('trackers').select('*').order('created_at', { ascending: false }).limit(200),
        supabase.from('tracker_open_events').select('*').order('opened_at', { ascending: false }).limit(200),
        supabase.from('payments').select('*').order('created_at', { ascending: false }).limit(300),
        supabase.from('advertiser_billings').select('*').order('issued_date', { ascending: false }).limit(200),
        supabase.from('templates').select('*').order('created_at', { ascending: false }).limit(100),
        supabase.from('ip_whitelist').select('*').order('created_at', { ascending: false }).limit(200),
        supabase.from('api_keys').select('*').order('created_at', { ascending: false }).limit(100),
        supabase.from('tracking_telemetry_logs').select('*').order('created_at', { ascending: false }).limit(60),
        supabase.from('system_settings').select('*').eq('id', 'global').maybeSingle(),
        supabase.from('postback_configs').select('*').eq('id', 'global').maybeSingle(),
        supabase.from('activity_logs').select('*').order('created_at', { ascending: false }).limit(100),
      ]);

      const coreErrors = [
        campaignsRes.error,
        submissionsRes.error,
        conversionsRes.error,
      ].filter(Boolean);
      if (coreErrors.length === 3) {
        throw new BackendDatabaseFetchError(
          'Unable to reach operational data store. Please retry in a moment.'
        );
      }

      if (!campaignsRes.error && Array.isArray(campaignsRes.data)) {
        store.campaigns = campaignsRes.data.map((r) =>
          mapRowToCampaign(r as Record<string, unknown>)
        );
      }
      if (!clicksRes.error && Array.isArray(clicksRes.data)) {
        store.clicks = clicksRes.data.map((r) =>
          mapRowToClick(r as Record<string, unknown>)
        );
      }
      if (!submissionsRes.error && Array.isArray(submissionsRes.data)) {
        store.submissions = submissionsRes.data.map((r) =>
          mapRowToSubmission(r as Record<string, unknown>)
        );
      }
      if (!conversionsRes.error && Array.isArray(conversionsRes.data)) {
        store.conversions = conversionsRes.data.map((r) =>
          mapRowToConversion(r as Record<string, unknown>)
        );
      }
      if (!referralsRes.error && Array.isArray(referralsRes.data)) {
        store.referrals = referralsRes.data.map((r) =>
          mapRowToReferral(r as Record<string, unknown>)
        );
      }
      if (!trackersRes.error && Array.isArray(trackersRes.data)) {
        store.trackers = trackersRes.data.map((r) =>
          mapRowToTracker(r as Record<string, unknown>)
        );
      }
      if (!trackerOpenRes.error && Array.isArray(trackerOpenRes.data)) {
        store.trackerOpenEvents = trackerOpenRes.data.map((r) => {
          const row = r as Record<string, unknown>;
          const fromJson = parseRecordJson<UniversalTrackerOpenEvent>(row);
          if (fromJson && fromJson.id) return fromJson;
          return {
            id: String(row.id || ''),
            eventType:
              (row.event_type as UniversalTrackerOpenEventType) ||
              'universal_campaign_tracker_open',
            visitorFingerprint: String(row.visitor_fingerprint || ''),
            campaignId: typeof row.campaign_id === 'string' ? row.campaign_id : null,
            offerId: typeof row.offer_id === 'string' ? row.offer_id : null,
            device: (row.device as UniversalTrackerOpenEvent['device']) || 'Mobile',
            os: String(row.os || 'Android 15'),
            isBotFiltered: Boolean(row.is_bot_filtered),
            isDuplicateWithinWindow: Boolean(row.is_duplicate_within_window),
            timestamp: String(row.opened_at || new Date().toISOString()),
          };
        });
      }
      if (!paymentsRes.error && Array.isArray(paymentsRes.data)) {
        store.payments = paymentsRes.data.map((r) =>
          mapRowToPayment(r as Record<string, unknown>)
        );
      }
      if (!billingsRes.error && Array.isArray(billingsRes.data)) {
        store.billings = billingsRes.data.map((r) =>
          mapRowToBilling(r as Record<string, unknown>)
        );
      }
      if (!templatesRes.error && Array.isArray(templatesRes.data)) {
        store.templates = templatesRes.data.map((r) => {
          const row = r as Record<string, unknown>;
          const fromJson = parseRecordJson<TemplateRecord>(row);
          if (fromJson && fromJson.id) return fromJson;
          const rawCategory = String(row.category || '').trim();
          const hydratedType = (
            rawCategory === 'Editorial Studio' ||
            rawCategory === 'Cobalt FinTech' ||
            rawCategory === 'Obsidian Neon' ||
            rawCategory === 'Midnight Beam' ||
            rawCategory === 'Violet Prism' ||
            rawCategory === 'Aurora Glass'
              ? rawCategory
              : 'Aurora Glass'
          ) as TemplateRecord['type'];
          return {
            id: String(row.id || ''),
            name: String(row.name || 'Template'),
            type: hydratedType,
            status: (row.status as TemplateRecord['status']) || 'active',
            usageCount: 0,
            fields: Array.isArray(row.fields)
              ? (row.fields as TemplateRecord['fields'])
              : [],
            updatedAt: String(row.updated_at || new Date().toISOString()),
          };
        });
      }
      if (!ipWhitelistRes.error && Array.isArray(ipWhitelistRes.data)) {
        store.ipWhitelist = ipWhitelistRes.data.map((r) => {
          const row = r as Record<string, unknown>;
          const fromJson = parseRecordJson<IpWhitelistRecord>(row);
          if (fromJson && fromJson.id) return fromJson;
          return {
            id: String(row.id || ''),
            ipAddress: String(row.ip_or_cidr || ''),
            description: String(row.label || ''),
            environment: 'Production' as const,
            status: (row.status as IpWhitelistRecord['status']) || 'active',
            addedDate: String(row.created_at || new Date().toISOString()),
          };
        });
      }
      if (!apiKeysRes.error && Array.isArray(apiKeysRes.data)) {
        store.apiKeys = [];
        store.apiKeySecrets = [];
        for (const r of apiKeysRes.data) {
          const row = r as Record<string, unknown>;
          const fromJson = parseRecordJson<ApiKeyRecord>(row);
          const scopes = Array.isArray(row.scopes)
            ? (row.scopes as string[])
            : ['campaigns:read'];
          const keyRec: ApiKeyRecord =
            fromJson && fromJson.id
              ? fromJson
              : {
                  id: String(row.id || ''),
                  name: String(row.name || 'API Key'),
                  prefix: String(row.prefix || 'cx_live'),
                  maskedKey: String(row.masked_key || 'cx_live_****'),
                  scopes,
                  environment:
                    (row.environment as ApiKeyRecord['environment']) || 'live',
                  status: (row.status as ApiKeyRecord['status']) || 'active',
                  lastUsed:
                    typeof row.last_used_at === 'string'
                      ? row.last_used_at
                      : 'Never',
                  createdAt: String(row.created_at || new Date().toISOString()),
                };
          store.apiKeys.push(keyRec);
          if (typeof row.key_hash === 'string' && row.key_hash) {
            store.apiKeySecrets.push({
              keyId: keyRec.id,
              keyHash: row.key_hash,
              scopes: keyRec.scopes,
            });
          }
        }
      }
      if (!telemetryRes.error && Array.isArray(telemetryRes.data)) {
        store.trackingTelemetryLogs = telemetryRes.data.map((r) => {
          const row = r as Record<string, unknown>;
          const msg = String(row.message || '');
          const autoTs =
            typeof row.timestamp_auto_filled === 'boolean'
              ? row.timestamp_auto_filled
              : msg.includes('[Auto-Timestamped]');
          const isPayable =
            typeof row.is_payable_event === 'boolean'
              ? row.is_payable_event
              : !msg.toLowerCase().includes('non-payable milestone');
          return {
            id: String(row.id || ''),
            timestamp: String(row.created_at || new Date().toISOString()),
            protocol:
              (row.protocol as TrackingEngineTelemetryLog['protocol']) || 'S2S',
            endpoint: String(row.endpoint || '/api/tracking/engine'),
            campaignId: String(row.campaign_id || ''),
            clickId: String(row.click_id || '—'),
            txnId: String(row.txn_id || '—'),
            event: String(row.event_name || ''),
            statusCode: Number(row.status_code ?? 200),
            outcome:
              (row.outcome as TrackingEngineTelemetryLog['outcome']) || 'accepted',
            clientIpMasked: String(row.client_ip_masked || '0.0.0.0'),
            latencyMs: Number(row.latency_ms ?? 12),
            message: msg,
            timestampAutoFilled: autoTs,
            isPayableEvent: isPayable,
          };
        });
        store.totalProcessedEvents = store.trackingTelemetryLogs.length;
      }
      if (settingsRes.data && typeof settingsRes.data === 'object') {
        const sRow = settingsRes.data as Record<string, unknown>;
        const fromJson = parseRecordJson<BackendSystemSettings>(sRow);
        if (fromJson) {
          store.settings = { ...store.settings, ...fromJson };
        } else if (
          sRow.exchange_rates &&
          typeof sRow.exchange_rates === 'object'
        ) {
          store.settings.exchangeRates = {
            ...store.settings.exchangeRates,
            ...(sRow.exchange_rates as ExchangeRateTable),
          };
        }
      }
      if (postbackCfgRes.data && typeof postbackCfgRes.data === 'object') {
        const pRow = postbackCfgRes.data as Record<string, unknown>;
        const fromJson = parseRecordJson<GlobalPostbackConfig>(pRow);
        if (fromJson) {
          const migrateHost = (val?: string) =>
            typeof val === 'string'
              ? val.replace(/admin\.as\.crosx\.in/gi, 'crosmo.crosx.in')
              : val;
          const stripLegacySigFromUrl = (val?: string) =>
            typeof val === 'string'
              ? val
                  .replace(/([?&])sig=[^&]*&?/gi, (_m, sep: string) =>
                    sep === '?' ? '?' : '&'
                  )
                  .replace(/([?&])click_id=\{c\}/gi, '$1click_id={click_id}')
                  .replace(/([?&])sub_id=\{x\}/gi, '$1sub_id={sub1}')
                  .replace(/[?&]$/, '')
                  .replace(/\?&/, '?')
              : val;
          store.postbackConfig = {
            ...store.postbackConfig,
            ...fromJson,
            canonicalIngestUrl:
              migrateHost(fromJson.canonicalIngestUrl) ||
              store.postbackConfig.canonicalIngestUrl,
            url:
              stripLegacySigFromUrl(migrateHost(fromJson.url)) ||
              store.postbackConfig.url,
            parameters: Array.isArray(fromJson.parameters)
              ? fromJson.parameters
                  .filter((p) => (p.key || '').toLowerCase() !== 'sig')
                  .map((p) => {
                    const k = (p.key || '').toLowerCase();
                    if (k === 'click_id' && p.macro === '{c}') {
                      return { ...p, macro: '{click_id}' };
                    }
                    if (k === 'sub_id' && p.macro === '{x}') {
                      return { ...p, macro: '{sub1}' };
                    }
                    return p;
                  })
              : store.postbackConfig.parameters,
            methodAdapters: Array.isArray(fromJson.methodAdapters)
              ? fromJson.methodAdapters.map((p) => ({
                  ...p,
                  endpointPath: migrateHost(p.endpointPath) || p.endpointPath,
                  description: migrateHost(p.description) || p.description,
                }))
              : store.postbackConfig.methodAdapters,
          };
          const rawJsonRecord = fromJson as unknown as Record<string, unknown>;
          if (Array.isArray(rawJsonRecord.outboundWebhooks)) {
            store.outboundWebhooks =
              rawJsonRecord.outboundWebhooks as OutboundWebhookEndpoint[];
          }
          if (Array.isArray(rawJsonRecord.webhookDeliveries)) {
            store.webhookDeliveries =
              rawJsonRecord.webhookDeliveries as OutboundWebhookDeliveryLog[];
          }
        }
      }
      if (!activityRes.error && Array.isArray(activityRes.data)) {
        store.activityLogs = activityRes.data.map((r) => {
          const row = r as Record<string, unknown>;
          return {
            id: String(row.id || ''),
            actor: String(row.actor || 'System'),
            action: String(row.action || ''),
            target: String(row.target || ''),
            category:
              (row.category as ActivityLogItem['category']) || 'campaign',
            timestamp: String(row.created_at || new Date().toISOString()),
          };
        });
      }

      // Always deduplicate submissions and reconcile campaign totals directly from the live payable conversion ledger
      store.submissions = deduplicateSubmissions(
        store.submissions,
        store.conversions
      );
      store.campaigns = reconcileCampaignMetricsFromLedger(
        store.campaigns,
        store.submissions,
        store.conversions,
        store.settings.exchangeRates
      );
    } catch (err) {
      if (err instanceof BackendDatabaseFetchError) {
        throw err;
      }
      throw new BackendDatabaseFetchError(
        'Unable to load live operational records right now. Please retry.'
      );
    }

    return store;
  };

  inflightStoreLoad = runLoad();
  try {
    const loaded = await inflightStoreLoad;
    return structuredClone(loaded);
  } finally {
    inflightStoreLoad = null;
  }
}

export async function persistActivityLogToSupabase(
  actor: string,
  action: string,
  target: string,
  category: ActivityLogItem['category'],
  contextStore?: BackendOperationalStore
): Promise<void> {
  const item: ActivityLogItem = {
    id: `ACT-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    actor,
    action,
    target,
    category,
    timestamp: new Date().toISOString(),
  };
  if (contextStore) {
    contextStore.activityLogs.unshift(item);
  }
  const supabase = getSupabaseServerClient();
  if (supabase) {
    try {
      await supabase.from('activity_logs').insert({
        id: item.id,
        actor: item.actor,
        action: item.action,
        target: item.target,
        category: item.category,
        created_at: item.timestamp,
      });
    } catch {
      // Non-fatal
    }
  }
}

async function persistTrackingTelemetryToSupabase(
  entry: Omit<TrackingEngineTelemetryLog, 'id' | 'timestamp'>,
  contextStore?: BackendOperationalStore,
  options?: { persistToDiskVault?: boolean }
): Promise<void> {
  const logItem: TrackingEngineTelemetryLog = {
    id: `TRK-LOG-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    timestamp: new Date().toISOString(),
    ...entry,
  };
  if (contextStore) {
    contextStore.totalProcessedEvents += 1;
    contextStore.trackingTelemetryLogs.unshift(logItem);
    if (contextStore.trackingTelemetryLogs.length > 60) {
      contextStore.trackingTelemetryLogs.length = 60;
    }
    if (options?.persistToDiskVault) {
      writeDiskOperationalVault(contextStore);
    }
  }
  const supabase = getSupabaseServerClient();
  if (supabase) {
    try {
      await supabase.from('tracking_telemetry_logs').insert({
        id: logItem.id,
        protocol: logItem.protocol,
        endpoint: logItem.endpoint,
        campaign_id: logItem.campaignId,
        click_id: logItem.clickId,
        txn_id: logItem.txnId,
        event_name: logItem.event,
        status_code: logItem.statusCode,
        outcome: logItem.outcome,
        client_ip_masked: logItem.clientIpMasked,
        latency_ms: logItem.latencyMs,
        message: logItem.message,
        created_at: logItem.timestamp,
      });
    } catch {
      // Non-fatal
    }
  }
}

async function persistReportSnapshotToSupabase(
  reportType: 'click' | 'submission' | 'conversion' | 'referral' | 'payment',
  campaignId: string,
  referenceId: string,
  payload: Record<string, unknown>
): Promise<void> {
  const supabase = getSupabaseServerClient();
  if (!supabase) return;
  try {
    await supabase.from('reports_snapshots').insert({
      id: `RPT-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
      report_type: reportType,
      campaign_id: campaignId,
      reference_id: referenceId,
      report_payload: payload,
      created_at: new Date().toISOString(),
    });
  } catch {
    // Non-fatal
  }
}

async function safeInvalidateRedisCaches(): Promise<void> {
  invalidateBackendMemoryCache();
  try {
    await invalidateSupabaseReadCaches();
  } catch {
    // Ignore cache invalidation error when running unit tests without Redis env
  }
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
  const normalizedIp = normalizeClientIp(ip) || ip.trim().toLowerCase();
  const cleanRule = cidrOrIp.trim().toLowerCase();
  if (!normalizedIp || !cleanRule) return false;

  if (!cleanRule.includes('/')) {
    const normalizedRule = normalizeClientIp(cleanRule) || cleanRule;
    if (normalizedIp === normalizedRule) return true;
    const ipV6 = ipv6ToBigInt(normalizedIp);
    const ruleV6 = ipv6ToBigInt(normalizedRule);
    if (ipV6 !== null && ruleV6 !== null) {
      return ipV6 === ruleV6;
    }
    return false;
  }

  const [networkStr, prefixStr] = cleanRule.split('/');
  if (!/^\d{1,3}$/.test(prefixStr)) return false;
  const prefix = Number(prefixStr);

  // IPv4 CIDR (/0 - /32)
  if (isValidIPv4(networkStr)) {
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) return false;
    const ipNum = ipv4ToUint32(normalizedIp);
    const netNum = ipv4ToUint32(networkStr);
    if (ipNum === null || netNum === null) return false;
    if (prefix === 0) return true;
    const mask = (0xffffffff << (32 - prefix)) >>> 0;
    return (ipNum & mask) >>> 0 === (netNum & mask) >>> 0;
  }

  // IPv6 CIDR (/0 - /128)
  if (isValidIPv6(networkStr)) {
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > 128) return false;
    let ipV6 = ipv6ToBigInt(normalizedIp);
    // Allow matching IPv4-mapped IPv6 CIDR like ::ffff:185.220.101.0/120 against unwrapped IPv4
    if (ipV6 === null && isValidIPv4(normalizedIp)) {
      ipV6 = ipv6ToBigInt(`::ffff:${normalizedIp}`);
    }
    const netV6 = ipv6ToBigInt(networkStr);
    if (ipV6 === null || netV6 === null) return false;
    if (prefix === 0) return true;
    const shift = BigInt(128 - prefix);
    return (ipV6 >> shift) === (netV6 >> shift);
  }

  return false;
}

export function verifyPostbackIpWhitelist(
  clientIp: string,
  whitelist: IpWhitelistRecord[] = []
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

  const bareHost = host.replace(/^\[|\]$/g, '');
  const ipNum = ipv4ToUint32(bareHost);
  if (ipNum !== null) {
    const blockedRanges = [
      '0.0.0.0/8',
      '10.0.0.0/8',
      '100.64.0.0/10',
      '127.0.0.0/8',
      '169.254.0.0/16',
      '172.16.0.0/12',
      '192.0.0.0/24',
      '192.168.0.0/16',
      '198.18.0.0/15',
      '224.0.0.0/4',
      '240.0.0.0/4',
    ];
    for (const cidr of blockedRanges) {
      if (isIpMatchingCidrOrExact(bareHost, cidr)) {
        return {
          valid: false,
          normalizedUrl: null,
          error: `Outbound callback to private/reserved range (${cidr}) is blocked.`,
        };
      }
    }
  } else if (isValidIPv6(bareHost)) {
    const blockedV6Ranges = [
      '::/128',
      '::1/128',
      'fc00::/7',
      'fe80::/10',
      '::ffff:0.0.0.0/104',
      '::ffff:10.0.0.0/104',
      '::ffff:100.64.0.0/106',
      '::ffff:127.0.0.0/104',
      '::ffff:169.254.0.0/112',
      '::ffff:172.16.0.0/108',
      '::ffff:192.0.0.0/120',
      '::ffff:192.168.0.0/112',
      '::ffff:198.18.0.0/111',
      '::ffff:224.0.0.0/100',
    ];
    for (const cidr of blockedV6Ranges) {
      if (isIpMatchingCidrOrExact(bareHost, cidr)) {
        return {
          valid: false,
          normalizedUrl: null,
          error: `Outbound callback to private/reserved IPv6 range (${cidr}) is blocked.`,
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

async function persistOutboundWebhookStateToSupabase(
  store: BackendOperationalStore,
  contextStore?: BackendOperationalStore
): Promise<void> {
  if (!contextStore) {
    writeDiskOperationalVault(store);
  }
  const supabase = getSupabaseServerClient();
  if (!supabase) return;
  try {
    await supabase.from('postback_configs').upsert({
      id: 'global',
      enabled: store.postbackConfig.enabled,
      canonical_ingest_url: store.postbackConfig.canonicalIngestUrl,
      callback_url: store.postbackConfig.url,
      method_adapters: store.postbackConfig.methodAdapters,
      record_json: {
        ...store.postbackConfig,
        outboundWebhooks: (store.outboundWebhooks ?? []).slice(0, 50),
        webhookDeliveries: (store.webhookDeliveries ?? []).slice(0, 120),
      },
      updated_at: new Date().toISOString(),
    });
  } catch {
    // Non-fatal persistence fallback
  }
}

export async function triggerOutboundWebhooksForStore(
  store: BackendOperationalStore,
  eventType: OutboundWebhookEventType,
  data: Record<string, unknown>,
  options?: DispatchWebhookOptions & {
    campaignId?: string;
    contextStore?: BackendOperationalStore;
    forceEvenIfGlobalPaused?: boolean;
  }
): Promise<OutboundWebhookDeliveryLog[]> {
  if (!Array.isArray(store.outboundWebhooks)) store.outboundWebhooks = [];
  if (!Array.isArray(store.webhookDeliveries)) store.webhookDeliveries = [];
  if (
    !options?.forceEvenIfGlobalPaused &&
    store.postbackConfig?.enabled === false
  ) {
    return [];
  }
  if (store.outboundWebhooks.length === 0) {
    return [];
  }
  const logs = await dispatchRealtimeWebhooks(
    store.outboundWebhooks,
    eventType,
    data,
    options
  );
  if (logs.length > 0) {
    store.webhookDeliveries = [...logs, ...store.webhookDeliveries].slice(0, 120);
    await persistOutboundWebhookStateToSupabase(store, options?.contextStore);
  }
  return logs;
}

export async function verifyProvisionedApiKey(
  rawHeaderOrKey: string | null,
  requiredScope?: string,
  contextStore?: BackendOperationalStore
): Promise<{
  valid: boolean;
  keyRecord: ApiKeyRecord | null;
  error: string | null;
}> {
  if (!rawHeaderOrKey) {
    return { valid: false, keyRecord: null, error: 'Missing API key header.' };
  }
  const token = rawHeaderOrKey.replace(/^Bearer\s+/i, '').trim();
  if (!token) {
    return { valid: false, keyRecord: null, error: 'Empty API key token.' };
  }

  const store = contextStore || (await loadBackendStoreFromSupabase());
  const candidateHash = hashApiKeySecret(token);
  const candidateBuf = Buffer.from(candidateHash, 'utf8');

  const secretEntry = store.apiKeySecrets.find((s) => {
    if (!s.keyHash) return false;
    const storedBuf = Buffer.from(s.keyHash, 'utf8');
    if (storedBuf.length !== candidateBuf.length || storedBuf.length === 0) {
      return false;
    }
    return crypto.timingSafeEqual(storedBuf, candidateBuf);
  });

  if (!secretEntry) {
    return { valid: false, keyRecord: null, error: 'Invalid or unrecognized API key.' };
  }

  const keyRecord = store.apiKeys.find((k) => k.id === secretEntry.keyId) || null;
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
  const cfIp = req.headers.get('cf-connecting-ip');
  const xff = req.headers.get('x-forwarded-for');
  const realIp = req.headers.get('x-real-ip');
  let ip = '';
  let ipSource = 'Server Edge Socket';

  const normalizedCf = normalizeClientIp(cfIp);
  if (normalizedCf) {
    ip = normalizedCf;
    ipSource = 'Cloudflare Edge (CF-Connecting-IP · IPv4/IPv6)';
  }
  if (!ip && xff) {
    const normalizedXff = normalizeClientIp(xff);
    if (normalizedXff) {
      ip = normalizedXff;
      ipSource = 'Trusted Reverse Proxy (X-Forwarded-For Hop 0 · IPv4/IPv6)';
    }
  }
  if (!ip && realIp) {
    const normalizedReal = normalizeClientIp(realIp);
    if (normalizedReal) {
      ip = normalizedReal;
      ipSource = 'Trusted Reverse Proxy (X-Real-IP · IPv4/IPv6)';
    }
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

export async function processTrackingClickIngestion(
  input: {
    campaignId: string;
    offerId?: string;
    clickId?: string;
    upiId?: string;
    subId?: string;
    source?: string;
    ip: string;
    userAgent: string;
    country?: string;
  },
  contextStore?: BackendOperationalStore
): Promise<{
  ok: boolean;
  statusCode: number;
  click: ClickRecord | null;
  campaign: CampaignRecord | null;
  redirectUrl: string | null;
  error?: string;
}> {
  const startMs = Date.now();
  const store = contextStore || (await loadBackendStoreFromSupabase());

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
    await persistTrackingTelemetryToSupabase(
      {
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
      },
      contextStore
    );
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
        c.offerId.toLowerCase() ===
          (input.offerId || input.campaignId || '').trim().toLowerCase()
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

  const redirectUrl = buildAdvertiserRedirectUrl(
    campaign,
    (input.upiId || clickId).trim(),
    clickRecord.subId || 'direct'
  );

  await persistTrackingTelemetryToSupabase(
    {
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
    },
    contextStore
  );

  const supabase = getSupabaseServerClient();
  if (supabase) {
    try {
      await Promise.all([
        supabase.from('clicks').upsert(mapClickToRow(clickRecord)),
        supabase.from('campaigns').upsert(mapCampaignToRow(campaign)),
      ]);
      await persistReportSnapshotToSupabase(
        'click',
        campaign.id,
        clickRecord.id,
        clickRecord as unknown as Record<string, unknown>
      );
    } catch {
      // Non-fatal
    }
  }

  if (!contextStore) {
    writeDiskOperationalVault(store);
  }
  await safeInvalidateRedisCaches();

  return {
    ok: !isBot,
    statusCode: isBot ? 403 : 200,
    click: clickRecord,
    campaign,
    redirectUrl,
    error: isBot ? 'Automated or bot traffic filtered by fraud shield.' : undefined,
  };
}

export async function processTrackingSubmissionIntake(
  input: {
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
  },
  contextStore?: BackendOperationalStore
): Promise<{
  ok: boolean;
  statusCode: number;
  submission: SubmissionRecord | null;
  clickId: string | null;
  subId?: string | null;
  redirectUrl?: string | null;
  normalizedUpi: string | null;
  errors: string[];
}> {
  const startMs = Date.now();
  const store = contextStore || (await loadBackendStoreFromSupabase());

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
    await persistTrackingTelemetryToSupabase(
      {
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
      },
      contextStore
    );
    return {
      ok: false,
      statusCode: 403,
      submission: null,
      clickId: null,
      subId: null,
      redirectUrl: null,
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
    const rawBaseUpi =
      parseCompositeClickId(input.upiId.trim()).baseUpi || input.upiId.trim();
    const upiCheck = validateAndNormalizeUpiId(rawBaseUpi);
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
      const tplValidation = validateTemplatePreviewSubmission(
        tpl.fields,
        stringifiedValues
      );
      if (!tplValidation.valid) {
        if (tplValidation.missingFields.length > 0) {
          errors.push(
            `Missing required fields: ${tplValidation.missingFields.join(', ')}`
          );
        }
        if (tplValidation.invalidEmailFields.length > 0) {
          errors.push(
            `Invalid email fields: ${tplValidation.invalidEmailFields.join(', ')}`
          );
        }
      }
    }
  }

  if (errors.length > 0 || !campaign) {
    await persistTrackingTelemetryToSupabase(
      {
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
      },
      contextStore
    );
    return {
      ok: false,
      statusCode: 400,
      submission: null,
      clickId: null,
      subId: null,
      redirectUrl: null,
      normalizedUpi: null,
      errors,
    };
  }

  // Server-side authoritative Referrer UPI lookup so outbound `sub1` ({x}) carries
  // the Referrer's human-readable UPI ID (enabling manual CSV mapping from advertiser panel
  // if CrosX is ever offline) without exposing raw Referrer PII in public page HTML.
  let resolvedReferrerUpi = String(
    input.userData?.referrer_upi || input.userData?.referrerUpi || ''
  )
    .trim()
    .toLowerCase();
  const lookupRefCode = (input.referralId || input.subId || '').trim().toLowerCase();
  if (!resolvedReferrerUpi && lookupRefCode && lookupRefCode !== 'direct' && lookupRefCode !== 'direct_s2s') {
    for (const trk of store.trackers) {
      if (!trk.postbackCallbackUrl?.startsWith('crosx-refsplit://')) continue;
      try {
        const rawJson = decodeURIComponent(
          trk.postbackCallbackUrl.replace('crosx-refsplit://', '')
        );
        const parsed = JSON.parse(rawJson) as {
          shortCode?: string;
          referralId?: string;
          referrerUpi?: string;
        };
        if (
          parsed.shortCode?.toLowerCase() === lookupRefCode ||
          parsed.referralId?.toLowerCase() === lookupRefCode
        ) {
          if (parsed.referrerUpi && parsed.referrerUpi.includes('@')) {
            resolvedReferrerUpi = parsed.referrerUpi.trim().toLowerCase();
            break;
          }
        }
      } catch {
        // ignore malformed metadata
      }
    }
  }
  if (resolvedReferrerUpi && !validateAndNormalizeUpiId(resolvedReferrerUpi).valid) {
    resolvedReferrerUpi = '';
  }

  const effectiveSubId =
    resolvedReferrerUpi ||
    (input.subId && input.subId.trim() && input.subId.trim() !== '—'
      ? input.subId.trim()
      : 'direct');

  // Hybrid Suffix Multi-Submission Guard:
  // - Same UPI + SAME IP on the same campaign -> deduplicate accidental double-click/refresh.
  // - Same UPI + NEW/DIFFERENT IP on the same campaign -> allow new entry with incremental suffix
  //   (UserUPI__1, UserUPI__2, UserUPI__3...) so multi-account/CPR users track & convert cleanly
  //   while remaining 100% human-readable on the advertiser's panel.
  const incomingNormalizedIp = normalizeClientIp(input.ipAddress);
  const explicitClickInput = (input.clickId || '').trim();
  const explicitClickLower = explicitClickInput.toLowerCase();
  const normalizedLeadEmail = (input.leadEmail || '').trim().toLowerCase();
  const normalizedPhone = (input.mobileNumber || '').replace(/\D/g, '').trim();

  // Single-pass O(S) scan across campaign submissions: collects same-UPI entries,
  // checks same-IP duplicates, and builds the exact Click ID collision Set in one loop.
  const sameUpiSubs: SubmissionRecord[] = [];
  const existingClickSet = new Set<string>();
  let existingDuplicate: SubmissionRecord | undefined;

  for (let i = 0; i < store.submissions.length; i++) {
    const existing = store.submissions[i];
    if (existing.campaignId !== campaign.id) continue;

    const existingClick = (existing.clickId || '').trim().toLowerCase();
    if (existingClick) existingClickSet.add(existingClick);

    const existingUpi = parseCompositeClickId(
      String(existing.userData?.upi_id || '').trim().toLowerCase()
    ).baseUpi;
    const existingClickBase = parseCompositeClickId(existing.clickId).baseUpi;

    if (
      normalizedUpi &&
      (existingUpi === normalizedUpi || existingClickBase === normalizedUpi)
    ) {
      sameUpiSubs.push(existing);
    }

    if (existingDuplicate) continue;

    const existingIp = normalizeClientIp(existing.ipAddress);
    const sameIp = Boolean(
      incomingNormalizedIp &&
        incomingNormalizedIp !== '0.0.0.0' &&
        existingIp &&
        existingIp !== '0.0.0.0' &&
        existingIp === incomingNormalizedIp
    );
    const ipUnknown =
      !incomingNormalizedIp ||
      incomingNormalizedIp === '0.0.0.0' ||
      !existingIp ||
      existingIp === '0.0.0.0';

    if (normalizedUpi && existingUpi === normalizedUpi) {
      // Deduplicate ONLY when the same IP repeats the submission (or when IP is completely unknown)
      if (sameIp || ipUnknown) existingDuplicate = existing;
      continue;
    }

    if (
      !normalizedUpi &&
      explicitClickLower &&
      explicitClickLower !== '—' &&
      existingClick === explicitClickLower
    ) {
      existingDuplicate = existing;
      continue;
    }

    if (
      !normalizedUpi &&
      normalizedLeadEmail &&
      normalizedLeadEmail !== 'unknown@lead.local' &&
      normalizedLeadEmail !== 'applicant@crosx.in' &&
      (existing.leadEmail || '').trim().toLowerCase() === normalizedLeadEmail &&
      (sameIp || ipUnknown)
    ) {
      existingDuplicate = existing;
      continue;
    }

    if (!normalizedUpi && normalizedPhone.length >= 7 && (sameIp || ipUnknown)) {
      const existingPhone = String(
        existing.userData?.phone_mobile ||
          existing.userData?.mobile ||
          existing.userData?.phone ||
          ''
      )
        .replace(/\D/g, '')
        .trim();
      if (existingPhone.length >= 7 && existingPhone === normalizedPhone) {
        existingDuplicate = existing;
      }
    }
  }

  if (existingDuplicate) {
    const dupRedirectUrl = buildAdvertiserRedirectUrl(
      campaign,
      existingDuplicate.clickId,
      existingDuplicate.subId || effectiveSubId
    );
    return {
      ok: true,
      statusCode: 200,
      submission: existingDuplicate,
      clickId: existingDuplicate.clickId,
      subId: existingDuplicate.subId || effectiveSubId,
      redirectUrl: dupRedirectUrl,
      normalizedUpi,
      errors: [],
    };
  }

  // Allocate deterministic hybrid composite Click ID (UserUPI__1, UserUPI__2, ...) when UPI is provided
  let resolvedClickId = explicitClickInput;
  if (normalizedUpi) {
    const explicitParsed = parseCompositeClickId(explicitClickInput);
    if (
      explicitParsed.isComposite &&
      explicitParsed.baseUpi === normalizedUpi &&
      !existingClickSet.has(explicitClickLower)
    ) {
      resolvedClickId = explicitClickInput.toLowerCase();
    } else {
      let maxSeq = 0;
      for (const sub of sameUpiSubs) {
        const parsed = parseCompositeClickId(sub.clickId);
        if (parsed.sequence && parsed.sequence > maxSeq) {
          maxSeq = parsed.sequence;
        } else {
          maxSeq = Math.max(maxSeq, 1);
        }
      }
      let nextSeq = sameUpiSubs.length === 0 ? 1 : Math.max(maxSeq, sameUpiSubs.length) + 1;
      resolvedClickId = buildCompositeClickId(normalizedUpi, nextSeq);
      while (existingClickSet.has(resolvedClickId.toLowerCase())) {
        nextSeq += 1;
        resolvedClickId = buildCompositeClickId(normalizedUpi, nextSeq);
      }
    }
  }

  // Ensure an attributed ClickRecord exists for this exact resolvedClickId
  const existingClickRecord = resolvedClickId
    ? store.clicks.find(
        (clk) =>
          clk.campaignId === campaign.id &&
          clk.clickId.toLowerCase() === resolvedClickId.toLowerCase()
      )
    : undefined;

  if (!existingClickRecord) {
    const clickResult = await processTrackingClickIngestion(
      {
        campaignId: campaign.id,
        clickId: resolvedClickId || undefined,
        upiId: resolvedClickId || normalizedUpi || undefined,
        subId: effectiveSubId,
        ip: input.ipAddress,
        userAgent: input.userAgent,
      },
      store
    );
    resolvedClickId =
      resolvedClickId || clickResult.click?.clickId || `cx_clk_${Date.now()}`;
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
  if (normalizedUpi) {
    mergedUserData.upi_id = normalizedUpi;
    mergedUserData.upi_hash = hashUpiId(normalizedUpi);
    mergedUserData.composite_click_id = resolvedClickId;
  }
  if (resolvedReferrerUpi) {
    mergedUserData.referrer_upi = resolvedReferrerUpi;
  }

  const summaryPairs = Object.entries(mergedUserData)
    .slice(0, 3)
    .map(([k, v]) => `${k}=${String(v)}`);

  const leadEmail =
    (input.leadEmail || '').trim() ||
    (typeof mergedUserData.work_email === 'string'
      ? mergedUserData.work_email
      : '') ||
    (normalizedUpi
      ? `${normalizedUpi.split('@')[0]}@upi-verified.in`
      : 'applicant@crosx.in');

  const tpl = store.templates.find(
    (t) => t.id === (input.templateId || campaign.templateId)
  );
  const matchedClick = store.clicks.find(
    (clk) => clk.clickId.toLowerCase() === resolvedClickId.toLowerCase()
  );

  const newSub: SubmissionRecord = {
    id: `SUB-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    campaignId: campaign.id,
    offerId: campaign.offerId,
    campaignName: campaign.name,
    clickId: resolvedClickId,
    source: matchedClick?.source || 'direct_submission',
    subId: effectiveSubId,
    leadEmail,
    userData: mergedUserData,
    referralId: input.referralId || null,
    referralStatus: input.referralId || resolvedReferrerUpi ? 'pending' : 'none',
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

  await persistActivityLogToSupabase(
    'Tracking Engine',
    'Ingested Lead Submission',
    `${newSub.id} · ${campaign.offerId || campaign.id}`,
    'campaign',
    contextStore
  );

  await persistTrackingTelemetryToSupabase(
    {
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
    },
    contextStore
  );

  const supabase = getSupabaseServerClient();
  if (supabase) {
    await upsertRowResilient(supabase, 'submissions', mapSubmissionToRow(newSub), {
      onConflict: 'id',
    });
    await persistReportSnapshotToSupabase(
      'submission',
      campaign.id,
      newSub.id,
      newSub as unknown as Record<string, unknown>
    );
  }

  if (!contextStore) {
    writeDiskOperationalVault(store);
  }
  if ((store.outboundWebhooks?.length ?? 0) > 0) {
    await triggerOutboundWebhooksForStore(
      store,
      'submission.created',
      {
        submissionId: newSub.id,
        campaignId: campaign.id,
        offerId: campaign.offerId,
        campaignName: campaign.name,
        clickId: resolvedClickId,
        subId: newSub.subId,
        referralId: newSub.referralId,
        status: newSub.status,
        timestamp: newSub.timestamp,
      },
      { campaignId: campaign.id, contextStore }
    );
  }
  await safeInvalidateRedisCaches();

  const redirectUrl = buildAdvertiserRedirectUrl(
    campaign,
    resolvedClickId,
    effectiveSubId
  );

  return {
    ok: true,
    statusCode: 201,
    submission: newSub,
    clickId: resolvedClickId,
    subId: effectiveSubId,
    redirectUrl,
    normalizedUpi,
    errors: [],
  };
}

export async function processReferralRegistration(
  input: {
    campaignId: string;
    referrerUpi: string;
    referredUpi: string;
    referredUser?: string;
    referredEmail?: string;
    referrerUser?: string;
    referrerEmail?: string;
    referralCode?: string;
    userPayoutInr?: number;
    referrerPayoutInr?: number;
  },
  contextStore?: BackendOperationalStore
): Promise<{
  ok: boolean;
  statusCode: number;
  referral: ReferralRecord | null;
  error?: string;
}> {
  const store = contextStore || (await loadBackendStoreFromSupabase());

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

  // Server-side authoritative referrer resolution by referralCode (so public pages never receive raw referrer PII)
  let resolvedReferrerUpi = (input.referrerUpi || '').trim();
  let resolvedReferrerUser = (input.referrerUser || '').trim();
  const normalizedRefCode = (input.referralCode || '').trim().toLowerCase();
  if (normalizedRefCode && (!resolvedReferrerUpi || !resolvedReferrerUser || resolvedReferrerUser.includes('*'))) {
    for (const trk of store.trackers) {
      if (!trk.postbackCallbackUrl?.startsWith('crosx-refsplit://')) continue;
      try {
        const rawJson = decodeURIComponent(
          trk.postbackCallbackUrl.replace('crosx-refsplit://', '')
        );
        const parsed = JSON.parse(rawJson) as {
          shortCode?: string;
          referralId?: string;
          referrerUpi?: string;
          referrerName?: string;
        };
        const codeMatch =
          parsed.shortCode?.toLowerCase() === normalizedRefCode ||
          parsed.referralId?.toLowerCase() === normalizedRefCode;
        if (codeMatch) {
          if (!resolvedReferrerUpi && parsed.referrerUpi) {
            resolvedReferrerUpi = parsed.referrerUpi;
          }
          if ((!resolvedReferrerUser || resolvedReferrerUser.includes('*')) && parsed.referrerName) {
            resolvedReferrerUser = parsed.referrerName;
          }
          break;
        }
      } catch {
        // ignore malformed metadata
      }
    }
  }
  input.referrerUser = resolvedReferrerUser || input.referrerUser;

  const referrerCheck = validateAndNormalizeUpiId(resolvedReferrerUpi);
  if (!referrerCheck.valid) {
    return {
      ok: false,
      statusCode: 400,
      referral: null,
      error: `Invalid Referrer UPI: ${referrerCheck.error}`,
    };
  }

  const baseReferredUpi =
    parseCompositeClickId(input.referredUpi).baseUpi || input.referredUpi;
  const referredCheck = validateAndNormalizeUpiId(baseReferredUpi);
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

  const effectiveReferrerPayout =
    typeof input.referrerPayoutInr === 'number' && input.referrerPayoutInr >= 0
      ? roundPaise(input.referrerPayoutInr)
      : refPayout.amountInr || 420;
  const customSplitNote =
    typeof input.userPayoutInr === 'number'
      ? ` [Split: User ₹${roundPaise(input.userPayoutInr)} + Referrer ₹${effectiveReferrerPayout}]`
      : '';

  const newReferral: ReferralRecord = {
    id: `REF-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
    campaignId: campaign.id,
    offerId: campaign.offerId,
    campaignName: campaign.name,
    referrerName: (input.referrerUser || 'Partner Referrer').trim(),
    referrerId:
      (input.referralCode || '').trim() ||
      `PRT-${Date.now().toString(36).toUpperCase().slice(-4)}${crypto.randomBytes(1).toString('hex').toUpperCase()}`,
    referrerEmail:
      (input.referrerEmail || '').trim() ||
      `${referrerCheck.normalizedUpi.split('@')[0]}@partner.crosx.in`,
    referrerUpi: referrerCheck.normalizedUpi,
    referredUserName: (input.referredUser || 'Referred Applicant').trim(),
    referredUserEmail:
      (input.referredEmail || '').trim() ||
      `${referredCheck.normalizedUpi.split('@')[0]}@applicant.crosx.in`,
    referredUpi: referredCheck.normalizedUpi,
    referredUpiHash: referredCheck.upiHash,
    sameUpiFlagged: referrerCheck.normalizedUpi === referredCheck.normalizedUpi,
    linkedEventIdentifier: defaultEvent,
    attributionModel: 'first_referrer',
    conversionCompleted: false,
    payoutAmount: effectiveReferrerPayout,
    currency: 'INR',
    exchangeRateToInr: 1,
    status: 'pending',
    notes: `Registered referral attribution (${referrerCheck.maskedUpi} -> ${referredCheck.maskedUpi})${customSplitNote}.`,
    createdAt: new Date().toISOString(),
  };

  store.referrals.unshift(newReferral);
  await persistActivityLogToSupabase(
    'Referral Engine',
    'Registered Referral Attribution',
    `${newReferral.id} · ${campaign.id}`,
    'campaign',
    contextStore
  );

  const supabase = getSupabaseServerClient();
  if (supabase) {
    await upsertRowResilient(
      supabase,
      'referrals',
      mapReferralToRow(
        newReferral,
        referrerCheck.normalizedUpi,
        referredCheck.normalizedUpi
      ),
      { onConflict: 'id' }
    );
    await persistReportSnapshotToSupabase(
      'referral',
      campaign.id,
      newReferral.id,
      newReferral as unknown as Record<string, unknown>
    );
  }

  if (!contextStore) {
    writeDiskOperationalVault(store);
  }
  await safeInvalidateRedisCaches();

  return {
    ok: true,
    statusCode: 201,
    referral: newReferral,
  };
}

export async function processTrackingPostbackIngestion(
  input: {
    protocol?: TrackingMethod;
    method?: TrackingMethod;
    mode?: 'simulation' | 'production';
    clickId?: string;
    offerId?: string;
    campaignId?: string;
    event?: string;
    payout?: number | string;
    status?: 'approved' | 'verified' | 'pending' | 'rejected';
    txnId?: string;
    txId?: string;
    upiId?: string;
    subId?: string;
    source?: string;
    deviceId?: string;
    gaid?: string;
    offerCode?: string;
    callbackUrl?: string;
    ip: string;
    clientIp?: string;
    timestamp?: string | number;
    enforceIpWhitelist?: boolean;
    providedSignature?: string | null;
    requireSignature?: boolean;
    webhookDispatchOptions?: DispatchWebhookOptions;
  },
  contextStore?: BackendOperationalStore
): Promise<{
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
  webhookDeliveries?: OutboundWebhookDeliveryLog[];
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
}> {
  const startMs = Date.now();
  const store = contextStore || (await loadBackendStoreFromSupabase());
  const protocol: TrackingMethod = input.method || input.protocol || 'S2S';
  const mode = input.mode || 'production';

  // Sanitize any unreplaced macro tokens like "{click_id}", "{payout}", "{ip}", "{timestamp}", "{sub_id}"
  const cleanClickId = sanitizeMacroParam(input.clickId);
  const cleanUpiId = sanitizeMacroParam(input.upiId);
  const cleanOfferId = sanitizeMacroParam(input.offerId);
  const cleanCampaignId = sanitizeMacroParam(input.campaignId);
  const cleanSubId = sanitizeMacroParam(input.subId);
  const cleanEventInput = sanitizeMacroParam(input.event);
  const cleanTxIdInput = sanitizeMacroParam(input.txId || input.txnId);
  const cleanOfferCode = sanitizeMacroParam(input.offerCode);
  const cleanSourceInput = sanitizeMacroParam(input.source);
  const cleanDeviceId = sanitizeMacroParam(input.deviceId);
  const cleanGaid = sanitizeMacroParam(input.gaid);
  const cleanSignature = sanitizeMacroParam(input.providedSignature || undefined);
  const cleanPayout = parseOptionalPayoutParam(input.payout);

  // Resolve campaign & submission with multi-campaign accuracy:
  // 1. Explicit internal campaignId match
  // 2. Internal offerId match OR advertiser destination URL containing external client offer_id
  // 3. Unconverted submission matching clickId (+ subId if present)
  // 4. Most recent matching submission / click
  const clickLookupKey = (cleanClickId || cleanUpiId).toLowerCase();
  const clickLookupBaseUpi = parseCompositeClickId(clickLookupKey).baseUpi;
  const cleanSubIdLower = cleanSubId.toLowerCase();

  const claimedSubmissionIdsPre = new Set<string>();
  const convertedCampClickKeysPre = new Set<string>();
  for (const c of store.conversions) {
    if ((c.status || '').toLowerCase() !== 'approved') continue;
    if (c.submissionId) claimedSubmissionIdsPre.add(c.submissionId);
    convertedCampClickKeysPre.add(
      `${(c.campaignId || '').toLowerCase()}::${(c.clickId || '').toLowerCase()}`
    );
  }

  const campaignByIdLower = new Map<string, CampaignRecord>();
  const campaignByOfferIdLower = new Map<string, CampaignRecord>();
  for (const camp of store.campaigns) {
    const campIdLow = camp.id.toLowerCase();
    if (!campaignByIdLower.has(campIdLow)) campaignByIdLower.set(campIdLow, camp);
    const offerIdLow = camp.offerId.toLowerCase();
    if (offerIdLow && !campaignByOfferIdLower.has(offerIdLow)) {
      campaignByOfferIdLower.set(offerIdLow, camp);
    }
  }

  const explicitCampMatch = cleanCampaignId
    ? campaignByIdLower.get(cleanCampaignId.toLowerCase())
    : undefined;

  const internalOfferCampMatch = cleanOfferId
    ? campaignByOfferIdLower.get(cleanOfferId.toLowerCase())
    : undefined;

  let externalOfferUrlCampMatch: CampaignRecord | undefined;
  if (!internalOfferCampMatch && cleanOfferId) {
    const escapedOffer = cleanOfferId.replace(
      /[.*+?^${}()|[\]\\]/g,
      '\\$&'
    );
    const boundaryPattern = new RegExp(
      `(?:[?&](?:offer_id|camp_id|o|oid|campaign_id|cid|offer)=|/)${escapedOffer}(?:[&/#?]|$)`,
      'i'
    );
    externalOfferUrlCampMatch = store.campaigns.find(
      (c) => Boolean(c.trackingUrl) && boundaryPattern.test(String(c.trackingUrl))
    );
  }

  const preferredCampIdLower = (
    explicitCampMatch?.id ||
    internalOfferCampMatch?.id ||
    externalOfferUrlCampMatch?.id ||
    ''
  ).toLowerCase();

  let matchedSubmissionRecord: SubmissionRecord | undefined;
  let bestSubmissionScore = -1;
  let bestSubmissionTs = -Infinity;
  const checkSubIdMatch =
    Boolean(cleanSubIdLower) &&
    cleanSubIdLower !== 'direct' &&
    cleanSubIdLower !== 'direct_s2s';

  if (clickLookupKey) {
    for (const sub of store.submissions) {
      const subClickLower = (sub.clickId || '').trim().toLowerCase();
      const exactClickMatch =
        subClickLower.length > 0 &&
        subClickLower !== '—' &&
        subClickLower === clickLookupKey;
      const subClickBase = exactClickMatch
        ? clickLookupBaseUpi
        : parseCompositeClickId(subClickLower).baseUpi;
      const subUpiBase = sub.userData?.upi_id
        ? parseCompositeClickId(String(sub.userData.upi_id).trim().toLowerCase())
            .baseUpi
        : '';
      const baseUpiMatch =
        clickLookupBaseUpi.length > 0 &&
        (subClickBase === clickLookupBaseUpi ||
          subUpiBase === clickLookupBaseUpi);

      if (!exactClickMatch && !baseUpiMatch) continue;

      let score = exactClickMatch ? 200 : 0;
      const subCampLow = sub.campaignId.toLowerCase();
      if (preferredCampIdLower && subCampLow === preferredCampIdLower) {
        score += 100;
      }
      const isAlreadyConverted =
        claimedSubmissionIdsPre.has(sub.id) ||
        convertedCampClickKeysPre.has(
          `${subCampLow}::${subClickLower || clickLookupKey}`
        );
      if (!isAlreadyConverted) {
        score += 50;
      }
      if (
        checkSubIdMatch &&
        ((sub.subId && sub.subId.toLowerCase() === cleanSubIdLower) ||
          (sub.referralId && sub.referralId.toLowerCase() === cleanSubIdLower) ||
          (sub.userData?.referrer_upi &&
            String(sub.userData.referrer_upi).trim().toLowerCase() ===
              cleanSubIdLower))
      ) {
        score += 30;
      }

      const subTs = Date.parse(sub.timestamp) || 0;
      if (
        !matchedSubmissionRecord ||
        score > bestSubmissionScore ||
        (score === bestSubmissionScore && subTs > bestSubmissionTs)
      ) {
        matchedSubmissionRecord = sub;
        bestSubmissionScore = score;
        bestSubmissionTs = subTs;
      }
    }
  }

  let matchedClickRecord: ClickRecord | undefined;
  if (clickLookupKey) {
    let fallbackExactClick: ClickRecord | undefined;
    let fallbackBaseClick: ClickRecord | undefined;
    for (const clk of store.clicks) {
      const clkIdLow = clk.clickId.toLowerCase();
      const matchesCamp =
        !preferredCampIdLower ||
        clk.campaignId.toLowerCase() === preferredCampIdLower;
      if (clkIdLow === clickLookupKey) {
        if (matchesCamp) {
          matchedClickRecord = clk;
          break;
        }
        if (!fallbackExactClick) fallbackExactClick = clk;
      } else if (
        !fallbackBaseClick &&
        clickLookupBaseUpi.length > 0 &&
        matchesCamp &&
        parseCompositeClickId(clkIdLow).baseUpi === clickLookupBaseUpi
      ) {
        fallbackBaseClick = clk;
      }
    }
    if (!matchedClickRecord) {
      matchedClickRecord = fallbackExactClick || fallbackBaseClick;
    }
  }

  const subMatchedCamp = matchedSubmissionRecord
    ? campaignByIdLower.get(matchedSubmissionRecord.campaignId.toLowerCase())
    : undefined;
  const clickMatchedCamp = matchedClickRecord
    ? campaignByIdLower.get(matchedClickRecord.campaignId.toLowerCase())
    : undefined;

  const matchedCamp =
    explicitCampMatch ||
    internalOfferCampMatch ||
    externalOfferUrlCampMatch ||
    subMatchedCamp ||
    clickMatchedCamp ||
    store.campaigns[0];

  // Keep internal CrosX campaignId distinct from client-provided offer_id
  const resolvedOfferId = matchedCamp?.offerId || cleanOfferId || '';
  const resolvedCampaignId = matchedCamp?.id || cleanCampaignId || '';
  const resolvedEvent =
    cleanEventInput ||
    matchedCamp?.payableEventId ||
    matchedCamp?.conversionEvents?.[0]?.identifier ||
    'kyc_approved';
  const resolvedTxId =
    cleanTxIdInput ||
    `tx_${cleanClickId || 's2s'}_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
  const normalizedStatus = normalizePostbackStatusAlias(input.status || 'approved');

  // Dual-stack IPv4 & IPv6 resolution:
  // - serverRequestIp is always checked for IP Whitelist ACL
  // - clientPassedIp (from &ip={ip}) is accepted if valid IPv4 or IPv6; otherwise automatically falls back to click/submission/server IP
  const serverRequestIp = normalizeClientIp(input.ip) || '185.220.101.42';
  const clientPassedIp = normalizeClientIp(input.clientIp);
  const fallbackEventIp =
    clientPassedIp ||
    normalizeClientIp(matchedClickRecord?.ipAddress) ||
    normalizeClientIp(matchedSubmissionRecord?.ipAddress) ||
    serverRequestIp;

  const hasActiveWhitelistRules = store.ipWhitelist.some(
    (r) => r.status === 'active'
  );
  const shouldEnforceIp =
    input.enforceIpWhitelist === true ||
    (input.enforceIpWhitelist !== false &&
      mode === 'production' &&
      Boolean(store.postbackConfig.ipWhitelistEnforced) &&
      hasActiveWhitelistRules);
  const ipVerification = verifyPostbackIpWhitelist(
    serverRequestIp,
    store.ipWhitelist
  );

  const ipCheckObj = {
    enforced: shouldEnforceIp,
    allowed: ipVerification.allowed,
    matchedCidr: ipVerification.matchedCidr,
    reason: ipVerification.reason,
  };

  // Universal all-protocol support: accept S2S, GET, Browser Pixel, CRM, Offer Code by default
  const universalEnabledMethods: Record<TrackingMethod, boolean> = {
    S2S: true,
    GET: true,
    'Browser Pixel': true,
    CRM: true,
    'Offer Code': true,
  };

  const evaluation = evaluateUnifiedPostbackEvent(
    {
      method: protocol,
      mode,
      clickId: cleanClickId,
      offerId: resolvedOfferId,
      campaignId: resolvedCampaignId,
      subId: cleanSubId || matchedClickRecord?.subId || matchedSubmissionRecord?.subId,
      event: resolvedEvent,
      status: normalizedStatus,
      payout: cleanPayout,
      currency: 'INR',
      txId: resolvedTxId,
      ip: fallbackEventIp,
      timestamp: input.timestamp,
      clickTimestamp: matchedClickRecord?.timestamp || matchedSubmissionRecord?.timestamp,
      offerCode: cleanOfferCode || undefined,
    },
    {
      canonicalEndpointUrl: store.postbackConfig.canonicalIngestUrl,
      globalEnabled: store.postbackConfig.enabled,
      enabledMethods: universalEnabledMethods,
      campaigns: store.campaigns,
      existingClicks: store.clicks,
      existingConversions: store.conversions,
      rates: store.settings.exchangeRates,
    }
  );

  const integrityCheck = validateConversionIntegrityAgainstFakeEvents({
    mode,
    protocol,
    clickId: cleanClickId || undefined,
    campaignId: resolvedCampaignId,
    offerId: resolvedOfferId,
    event: resolvedEvent,
    txId: resolvedTxId,
    status: normalizedStatus,
    subId: cleanSubId || undefined,
    upiId: cleanUpiId || undefined,
    offerCode: cleanOfferCode || undefined,
    providedSignature: cleanSignature || undefined,
    requireSignature: input.requireSignature,
    strictFraudFiltering: false,
    targetCampaign: matchedCamp || null,
    existingClicks: store.clicks,
  });

  if (!integrityCheck.valid) {
    const latencyMs = Math.max(1, Date.now() - startMs);
    const blockedReason =
      integrityCheck.reason ||
      'Fake conversion or malicious event blocked by security shield.';
    await persistTrackingTelemetryToSupabase(
      {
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
        timestampAutoFilled: evaluation.normalizedEvent.timestampDefaulted,
      },
      store,
      { persistToDiskVault: !contextStore }
    );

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

    await persistTrackingTelemetryToSupabase(
      {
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
        timestampAutoFilled: evaluation.normalizedEvent.timestampDefaulted,
      },
      store,
      { persistToDiskVault: !contextStore }
    );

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

      await persistTrackingTelemetryToSupabase(
        {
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
          timestampAutoFilled: evaluation.normalizedEvent.timestampDefaulted,
        },
        store,
        { persistToDiskVault: !contextStore }
      );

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
    await persistTrackingTelemetryToSupabase(
      {
        protocol,
        endpoint: '/api/tracking/engine',
        campaignId: resolvedCampaignId,
        clickId: input.clickId || '—',
        txnId: resolvedTxId,
        event: resolvedEvent,
        statusCode: evaluation.statusCode,
        outcome: evaluation.duplicateBlocked
          ? 'duplicate_blocked'
          : 'validation_failed',
        clientIpMasked: maskIpAddress(input.ip, true),
        latencyMs,
        message: msg,
        timestampAutoFilled: evaluation.normalizedEvent.timestampDefaulted,
      },
      store,
      { persistToDiskVault: !contextStore }
    );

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
  let matchedSubmission: SubmissionRecord | null = null;
  let matchedSubmissionId: string | null = null;
  let unlockedReferral: ReferralRecord | null = null;
  let unlockedReferralId: string | null = null;
  const updatedTrackers: TrackerRecord[] = [];

  if (mode === 'production') {
    const norm = evaluation.normalizedEvent;
    const isPayable = evaluation.isPayableEvent;
    const matchedClick = store.clicks.find(
      (clk) => clk.clickId.toLowerCase() === norm.clickId.toLowerCase()
    );

    // STRICT Campaign-Configured Revenue: always pull from Campaign Creation's advertiserPayout (INR),
    // never from client-supplied `&payout=` macro params.
    const resolvedAdvRevenueInr = isPayable
      ? matchedCamp
        ? getCampaignAdvertiserPayoutInINR(matchedCamp, store.settings.exchangeRates)
        : norm.advertiserPayoutInr
      : 0;

    const convRecord: ConversionRecord = {
      id: `CNV-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
      conversionId: norm.txId,
      clickId: norm.clickId,
      campaignId: matchedCamp?.id || norm.campaignId,
      offerId: matchedCamp?.offerId || norm.offerId,
      clientOfferId: cleanOfferId || undefined,
      campaignName: matchedCamp?.name || norm.campaignId,
      source: cleanSourceInput || matchedClick?.source || 'direct_s2s',
      subId: norm.subId,
      txnId: cleanTxIdInput || norm.txId,
      signature: cleanSignature || undefined,
      deviceId: cleanDeviceId || undefined,
      gaid: cleanGaid || undefined,
      eventType: norm.event,
      isPayableEvent: isPayable,
      payout: isPayable ? norm.contractualPayoutInr : 0,
      revenue: resolvedAdvRevenueInr,
      sourceCurrency: 'INR',
      exchangeRateToInr: 1,
      status: isPayable ? norm.conversionStatus : 'pending',
      postbackFired: true,
      trackingMethod: protocol,
      trackingStatus: evaluation.trackingStatus,
      ipAddress:
        evaluation.resolvedClickIp !== '—'
          ? evaluation.resolvedClickIp
          : fallbackEventIp,
      timestamp: norm.timestampUtc,
    };

    createdConversion = convRecord;
    store.conversions.unshift(convRecord);

    if (isPayable && norm.conversionStatus === 'approved') {
      // Collect submission IDs already claimed 1:1 by prior approved payable conversions
      const alreadyClaimedSubmissionIds = new Set(
        store.conversions
          .filter(
            (c) =>
              c.id !== convRecord.id &&
              (c.status || '').toLowerCase() === 'approved' &&
              c.isPayableEvent !== false &&
              Boolean(c.submissionId)
          )
          .map((c) => c.submissionId as string)
      );

      let targetUpiHash: string | null = null;
      const rawCandidateUpi =
        (input.upiId && input.upiId.trim()) ||
        (input.clickId && input.clickId.includes('@') ? input.clickId.trim() : '');
      const candidateBaseUpi =
        parseCompositeClickId(rawCandidateUpi).baseUpi || rawCandidateUpi;
      if (candidateBaseUpi) {
        const upiCheck = validateAndNormalizeUpiId(candidateBaseUpi);
        if (upiCheck.valid) {
          targetUpiHash = upiCheck.upiHash;
        }
      }

      const convClickLower = (convRecord.clickId || '').trim().toLowerCase();
      const convClickBase = parseCompositeClickId(convClickLower).baseUpi;

      // Bind this conversion 1:1 to AT MOST ONE unclaimed submission:
      // Pass A: Exact Click ID match first (e.g. Amal@ptsbi__2 -> Submission #2)
      let boundSub: SubmissionRecord | undefined = store.submissions.find((sub) => {
        if (alreadyClaimedSubmissionIds.has(sub.id)) return false;
        if (!isSameCampaignOrOffer(sub, convRecord)) return false;
        return (
          sub.clickId !== '—' &&
          sub.clickId.trim().toLowerCase() === convClickLower
        );
      });

      // Pass B: Base UPI fallback only when no exact Click ID submission matched
      const fallbackBases = new Set(
        [convClickBase, candidateBaseUpi]
          .map((v) => (v || '').trim().toLowerCase())
          .filter((v) => v.length > 0 && v !== '—')
      );
      if (!boundSub && fallbackBases.size > 0) {
        boundSub = store.submissions.find((sub) => {
          if (alreadyClaimedSubmissionIds.has(sub.id)) return false;
          if (!isSameCampaignOrOffer(sub, convRecord)) return false;
          const subUpiBase = parseCompositeClickId(
            String(sub.userData?.upi_id || '').trim().toLowerCase()
          ).baseUpi;
          const subClickBase = parseCompositeClickId(sub.clickId).baseUpi;
          return fallbackBases.has(subUpiBase) || fallbackBases.has(subClickBase);
        });
      }

      if (boundSub) {
        boundSub.status = 'verified';
        convRecord.submissionId = boundSub.id;
        matchedSubmission = boundSub;
        matchedSubmissionId = boundSub.id;
      }

      const normSubId = (convRecord.subId || '').trim().toLowerCase();
      const matchedSubRefCode = (
        matchedSubmission?.referralId ||
        matchedSubmission?.subId ||
        ''
      )
        .trim()
        .toLowerCase();
      for (const ref of store.referrals) {
        const sameCampaign = isSameCampaignOrOffer(ref, convRecord);
        const hashMatches = Boolean(
          targetUpiHash &&
            ref.referredUpiHash &&
            ref.referredUpiHash === targetUpiHash
        );
        const subIdMatches =
          normSubId.length > 0 &&
          normSubId !== 'direct' &&
          normSubId !== 'direct_s2s' &&
          (ref.referrerId.toLowerCase() === normSubId ||
            ref.id.toLowerCase() === normSubId ||
            (ref.referrerUpi && ref.referrerUpi.trim().toLowerCase() === normSubId)) &&
          (!targetUpiHash ||
            !ref.referredUpiHash ||
            ref.referredUpiHash === targetUpiHash);
        const submissionRefMatches =
          matchedSubRefCode.length > 0 &&
          matchedSubRefCode !== 'direct' &&
          matchedSubRefCode !== 'direct_s2s' &&
          (ref.referrerId.toLowerCase() === matchedSubRefCode ||
            ref.id.toLowerCase() === matchedSubRefCode ||
            (ref.referrerUpi &&
              ref.referrerUpi.trim().toLowerCase() === matchedSubRefCode)) &&
          (!targetUpiHash ||
            !ref.referredUpiHash ||
            ref.referredUpiHash === targetUpiHash);
        if (sameCampaign && (hashMatches || subIdMatches || submissionRefMatches)) {
          ref.conversionCompleted = true;
          if (ref.status === 'pending') {
            ref.status = 'approved';
          }
          unlockedReferral = ref;
          unlockedReferralId = ref.id;
          break;
        }
      }

      for (const trk of store.trackers) {
        if (isSameCampaignOrOffer(trk, convRecord)) {
          trk.conversions += 1;
          trk.trackedPayoutInr = roundPaise(
            trk.trackedPayoutInr + convRecord.payout
          );
          trk.lastPingAt = 'Just now (verified 200 OK)';
          updatedTrackers.push(trk);
        }
      }
    }

    // Reconcile campaign totals for EVERY delivered event (all non-rejected events count as conversions; revenue/payout stay payable-only)
    store.campaigns = reconcileCampaignMetricsFromLedger(
      store.campaigns,
      store.submissions,
      store.conversions,
      store.settings.exchangeRates
    );
    if (matchedCamp) {
      const refreshed = store.campaigns.find((c) => c.id === matchedCamp.id);
      if (refreshed) {
        matchedCamp.conversions = refreshed.conversions;
        matchedCamp.revenue = refreshed.revenue;
        matchedCamp.payoutTotal = refreshed.payoutTotal;
        matchedCamp.clicks = refreshed.clicks;
      }
    }
  }

  const successMsg =
    mode === 'simulation'
      ? `Simulation [${protocol}] verified HTTP 200 OK (no payout issued).`
      : !evaluation.isPayableEvent
        ? `Production [${protocol}] non-payable milestone "${evaluation.normalizedEvent.event}" tracked (₹0 payout/revenue — awaiting payable event).`
        : `Production [${protocol}] conversion ${evaluation.normalizedEvent.txId} verified and credited.`;

  const timestampAutoFilled = Boolean(
    evaluation.normalizedEvent.timestampDefaulted
  );
  const telemetryMessage = timestampAutoFilled
    ? `${successMsg} [Auto-Timestamped]`
    : successMsg;

  await persistTrackingTelemetryToSupabase(
    {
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
      message: telemetryMessage,
      timestampAutoFilled,
      isPayableEvent: evaluation.isPayableEvent,
    },
    store,
    { persistToDiskVault: !contextStore }
  );

  if (mode === 'production' && matchedCamp && Array.isArray(matchedCamp.eventAlerts)) {
    const enabledAlerts = matchedCamp.eventAlerts.filter((a) => a.enabled);
    for (const alertCfg of enabledAlerts) {
      let triggeredReason: string | null = null;

      if (
        alertCfg.triggerCondition === 'cap_reached_threshold' &&
        matchedCamp.totalCap > 0
      ) {
        const capPercent = Math.round(
          (matchedCamp.conversions / matchedCamp.totalCap) * 100
        );
        const parsedThreshold = Number.parseInt(
          String(alertCfg.thresholdValue || '').replace(/[^0-9]/g, ''),
          10
        );
        const threshold = Number.isFinite(parsedThreshold) && parsedThreshold > 0
          ? parsedThreshold
          : 90;
        if (capPercent >= threshold) {
          triggeredReason = `Cap threshold alert (${capPercent}% >= ${threshold}%): ${matchedCamp.conversions}/${matchedCamp.totalCap} conversions on ${matchedCamp.name} (${matchedCamp.offerId}).`;
        }
      } else if (
        alertCfg.triggerCondition === 'rejected_events_spike' &&
        evaluation.normalizedEvent.conversionStatus === 'chargeback'
      ) {
        triggeredReason = `Rejected/Chargeback event spike alert triggered on ${matchedCamp.name} (${matchedCamp.offerId}) for event "${evaluation.normalizedEvent.event}" (Tx: ${evaluation.normalizedEvent.txId}).`;
      } else if (
        alertCfg.triggerCondition === 'low_conversion_volume' &&
        matchedCamp.clicks >= 50 &&
        matchedCamp.conversions / Math.max(1, matchedCamp.clicks) < 0.01
      ) {
        triggeredReason = `Low conversion volume alert (<1% CR after ${matchedCamp.clicks} clicks) on ${matchedCamp.name} (${matchedCamp.offerId}).`;
      }

      if (triggeredReason) {
        await persistActivityLogToSupabase(
          `Event Alert [${alertCfg.channel.toUpperCase()}]`,
          triggeredReason,
          `${matchedCamp.id} (${matchedCamp.offerId})`,
          'postback',
          store
        );
        await triggerOutboundWebhooksForStore(
          store,
          'campaign.alert_triggered',
          {
            alertId: alertCfg.id,
            campaignId: matchedCamp.id,
            offerId: matchedCamp.offerId,
            campaignName: matchedCamp.name,
            triggerCondition: alertCfg.triggerCondition,
            severity: alertCfg.severity,
            channel: alertCfg.channel,
            reason: triggeredReason,
            conversions: matchedCamp.conversions,
            totalCap: matchedCamp.totalCap,
            timestamp: new Date().toISOString(),
          },
          {
            ...(input.webhookDispatchOptions || {}),
            campaignId: matchedCamp.id,
            contextStore,
          }
        );
      }
    }
  }

  let dispatchedWebhookDeliveries: OutboundWebhookDeliveryLog[] = [];
  if (mode === 'production' && createdConversion) {
    const convEventType: OutboundWebhookEventType =
      createdConversion.status === 'chargeback'
        ? 'conversion.rejected'
        : createdConversion.status === 'pending'
          ? 'conversion.pending'
          : 'conversion.approved';
    const convWebhookData: Record<string, unknown> = {
      id: createdConversion.id,
      conversionId: createdConversion.conversionId,
      txnId: createdConversion.txnId || createdConversion.conversionId,
      clickId: createdConversion.clickId,
      subId: createdConversion.subId,
      campaignId: createdConversion.campaignId,
      offerId: createdConversion.offerId,
      clientOfferId: createdConversion.clientOfferId || null,
      campaignName: createdConversion.campaignName,
      event: createdConversion.eventType,
      eventType: createdConversion.eventType,
      payout: createdConversion.payout,
      revenue: createdConversion.revenue,
      currency: createdConversion.sourceCurrency,
      status: createdConversion.status,
      trackingMethod: createdConversion.trackingMethod,
      source: createdConversion.source,
      deviceId: createdConversion.deviceId || null,
      gaid: createdConversion.gaid || null,
      submissionId: matchedSubmissionId,
      unlockedReferralId,
      timestamp: createdConversion.timestamp,
    };

    dispatchedWebhookDeliveries = await triggerOutboundWebhooksForStore(
      store,
      convEventType,
      convWebhookData,
      {
        ...(input.webhookDispatchOptions || {}),
        campaignId: createdConversion.campaignId,
        contextStore,
      }
    );

    // If caller supplied a validated one-shot callbackUrl on the postback request, dispatch it live too
    if (input.callbackUrl && input.callbackUrl.trim()) {
      const adhocEndpoint: OutboundWebhookEndpoint = {
        id: 'WHK-CALLBACK-ONESHOT',
        name: 'Ad-hoc Postback Callback',
        url: input.callbackUrl.trim(),
        method: 'POST',
        events: [convEventType],
        campaignIds: [],
        enabled: true,
        signingSecret: generateWebhookSigningSecret(),
        timeoutMs: 4000,
        maxRetries: 1,
        createdAt: createdConversion.timestamp,
        updatedAt: createdConversion.timestamp,
        successCount: 0,
        failureCount: 0,
      };
      const callbackLog = await dispatchSingleWebhook(
        adhocEndpoint,
        convEventType,
        convWebhookData,
        input.webhookDispatchOptions
      );
      dispatchedWebhookDeliveries = [callbackLog, ...dispatchedWebhookDeliveries];
      store.webhookDeliveries = [callbackLog, ...store.webhookDeliveries].slice(0, 120);
      await persistOutboundWebhookStateToSupabase(store, contextStore);
    }

    const supabase = getSupabaseServerClient();
    if (supabase) {
      await upsertRowResilient(
        supabase,
        'conversions',
        mapConversionToRow(createdConversion, matchedSubmissionId),
        { onConflict: 'id', secondaryUniqueKey: 'conversion_id' }
      );
      if (matchedCamp) {
        await upsertRowResilient(supabase, 'campaigns', mapCampaignToRow(matchedCamp), {
          onConflict: 'id',
        });
      }
      if (matchedSubmission) {
        await upsertRowResilient(
          supabase,
          'submissions',
          mapSubmissionToRow(matchedSubmission),
          { onConflict: 'id' }
        );
      }
      if (unlockedReferral) {
        await upsertRowResilient(
          supabase,
          'referrals',
          mapReferralToRow(unlockedReferral),
          { onConflict: 'id' }
        );
      }
      if (updatedTrackers.length > 0) {
        await upsertRowsBatchResilient(
          supabase,
          'trackers',
          updatedTrackers.map((trk) => mapTrackerToRow(trk)),
          { onConflict: 'id' }
        );
      }
      await persistReportSnapshotToSupabase(
        'conversion',
        createdConversion.campaignId,
        createdConversion.id,
        createdConversion as unknown as Record<string, unknown>
      );
    }
    if (!contextStore) {
      writeDiskOperationalVault(store);
    }
    await safeInvalidateRedisCaches();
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
    webhookDeliveries: dispatchedWebhookDeliveries,
    ipCheck: ipCheckObj,
    ipAclCheck: ipCheckObj,
  };
}

export async function evaluateServerSideTrackerStatus(
  input: {
    mode: 'campaign' | 'referral';
    campaignId?: string;
    offerId?: string;
    upiId: string;
    referrerName?: string;
  },
  contextStore?: BackendOperationalStore
) {
  const store = contextStore || (await loadBackendStoreFromSupabase());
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
        conversions: store.conversions,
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

export async function recordServerTrackerOpenEvent(
  input: {
    eventType: UniversalTrackerOpenEventType;
    ipAddress: string;
    userAgent: string;
    visitorFingerprintOverride?: string;
    campaignId?: string | null;
    offerId?: string | null;
    device: 'Desktop' | 'Mobile' | 'Tablet';
    os: string;
  },
  contextStore?: BackendOperationalStore
) {
  const store = contextStore || (await loadBackendStoreFromSupabase());
  const evaluated = evaluateUniversalTrackerOpenEvent({
    ...input,
    existingEvents: store.trackerOpenEvents,
  });
  store.trackerOpenEvents.unshift(evaluated.event);

  let updatedCamp: CampaignRecord | null = null;
  if (evaluated.countedAsUniqueClick && evaluated.event.campaignId) {
    const camp = store.campaigns.find(
      (c) =>
        c.id === evaluated.event.campaignId ||
        c.offerId === evaluated.event.offerId
    );
    if (camp) {
      camp.clicks += 1;
      updatedCamp = camp;
    }
  }

  const supabase = getSupabaseServerClient();
  if (supabase) {
    try {
      await supabase.from('tracker_open_events').upsert({
        id: evaluated.event.id,
        event_type: evaluated.event.eventType,
        visitor_fingerprint: evaluated.event.visitorFingerprint,
        campaign_id: evaluated.event.campaignId,
        offer_id: evaluated.event.offerId,
        device: evaluated.event.device,
        os: evaluated.event.os,
        is_bot_filtered: evaluated.event.isBotFiltered,
        is_duplicate_within_window: evaluated.event.isDuplicateWithinWindow,
        record_json: evaluated.event,
        opened_at: evaluated.event.timestamp,
      });
      if (updatedCamp) {
        await supabase.from('campaigns').upsert(mapCampaignToRow(updatedCamp));
      }
    } catch {
      // Non-fatal
    }
  }

  if (!contextStore) {
    writeDiskOperationalVault(store);
  }
  return evaluated;
}

/**
 * Ultra-fast slim public catalog resolver (L1 globalThis memory -> In-flight coalescing -> L2 Upstash Redis -> Slim 4-table Supabase query).
 * Avoids loading heavy clicks/submissions/conversions/logs tables so all 4 public pages & dropdowns render in milliseconds.
 */
export async function getPublicCatalogSnapshot(
  contextStore?: BackendOperationalStore
): Promise<PublicCatalogSnapshot> {
  const now = Date.now();
  const cachedL1 = globalCatalogCacheHolder.__crosxL1PublicCatalog;
  if (!contextStore && cachedL1 && now < cachedL1.expiresAt) {
    return cachedL1.data;
  }

  if (contextStore) {
    return {
      campaigns: contextStore.campaigns,
      templates: contextStore.templates,
      exchangeRates: contextStore.settings.exchangeRates,
      referralTrackers: contextStore.trackers
        .filter((t) => t.postbackCallbackUrl?.startsWith('crosx-refsplit://'))
        .map((t) => ({
          id: t.id,
          campaignId: t.campaignId,
          offerId: t.offerId,
          partnerSource: t.partnerSource,
          postbackCallbackUrl: t.postbackCallbackUrl,
          createdAt: t.createdAt,
        })),
    };
  }

  if (globalCatalogCacheHolder.__crosxInflightPublicCatalog) {
    return globalCatalogCacheHolder.__crosxInflightPublicCatalog;
  }

  const runCatalogLoad = async (): Promise<PublicCatalogSnapshot> => {
    try {
      const cached = await getRedisCache<PublicCatalogSnapshot>(
        REDIS_CACHE_KEYS.PUBLIC_CATALOG
      );
      if (cached && Array.isArray(cached.campaigns)) {
        globalCatalogCacheHolder.__crosxL1PublicCatalog = {
          data: cached,
          expiresAt: Date.now() + L1_PUBLIC_CATALOG_TTL_MS,
        };
        return cached;
      }
    } catch {
      // Fall through cleanly when Redis is unpopulated or unavailable
    }

    // Fast path: if full L1 operational store is already warm in memory, derive catalog in 0ms
    if (l1CachedStore && Date.now() < l1CachedStore.expiresAt) {
      const store = l1CachedStore.data;
      const derived: PublicCatalogSnapshot = {
        campaigns: store.campaigns,
        templates: store.templates,
        exchangeRates: store.settings.exchangeRates,
        referralTrackers: store.trackers
          .filter((t) => t.postbackCallbackUrl?.startsWith('crosx-refsplit://'))
          .map((t) => ({
            id: t.id,
            campaignId: t.campaignId,
            offerId: t.offerId,
            partnerSource: t.partnerSource,
            postbackCallbackUrl: t.postbackCallbackUrl,
            createdAt: t.createdAt,
          })),
      };
      globalCatalogCacheHolder.__crosxL1PublicCatalog = {
        data: derived,
        expiresAt: Date.now() + L1_PUBLIC_CATALOG_TTL_MS,
      };
      setRedisCache(
        REDIS_CACHE_KEYS.PUBLIC_CATALOG,
        derived,
        L2_REDIS_PUBLIC_CATALOG_TTL_SECONDS
      ).catch(() => {});
      return derived;
    }

    const diskVault = readDiskOperationalVault();
    let campaigns: CampaignRecord[] = diskVault?.campaigns || [...INITIAL_CAMPAIGNS];
    let templates: TemplateRecord[] = diskVault?.templates || [...INITIAL_TEMPLATES];
    let exchangeRates: ExchangeRateTable =
      diskVault?.settings?.exchangeRates || { ...DEFAULT_EXCHANGE_RATES_TO_INR };
    let referralTrackers: PublicCatalogSnapshot['referralTrackers'] = (
      diskVault?.trackers || []
    )
      .filter((t) => t.postbackCallbackUrl?.startsWith('crosx-refsplit://'))
      .map((t) => ({
        id: t.id,
        campaignId: t.campaignId,
        offerId: t.offerId,
        partnerSource: t.partnerSource,
        postbackCallbackUrl: t.postbackCallbackUrl,
        createdAt: t.createdAt,
      }));

    const supabase = getSupabaseServerClient();
    if (supabase) {
      try {
        const [campaignsRes, templatesRes, trackersRes, settingsRes] =
          await Promise.all([
            supabase
              .from('campaigns')
              .select('*')
              .order('created_at', { ascending: false })
              .limit(200),
            supabase
              .from('templates')
              .select('*')
              .order('created_at', { ascending: false })
              .limit(100),
            supabase
              .from('trackers')
              .select(
                'id, campaign_id, offer_id, partner_source, postback_callback_url, created_at, record_json'
              )
              .like('postback_callback_url', 'crosx-refsplit://%')
              .order('created_at', { ascending: false })
              .limit(300),
            supabase
              .from('system_settings')
              .select('*')
              .eq('id', 'global')
              .maybeSingle(),
          ]);

        if (Array.isArray(campaignsRes.data) && campaignsRes.data.length > 0) {
          campaigns = mergeById(
            campaignsRes.data.map((r) =>
              mapRowToCampaign(r as Record<string, unknown>)
            ),
            campaigns
          );
        }

        if (Array.isArray(templatesRes.data) && templatesRes.data.length > 0) {
          templates = mergeById(
            templatesRes.data.map((r) => {
              const row = r as Record<string, unknown>;
              const fromJson = parseRecordJson<TemplateRecord>(row);
              if (fromJson && fromJson.id) return fromJson;
              const rawCategory = String(row.category || '').trim();
              const hydratedType = (
                rawCategory === 'Editorial Studio' ||
                rawCategory === 'Cobalt FinTech' ||
                rawCategory === 'Obsidian Neon' ||
                rawCategory === 'Midnight Beam' ||
                rawCategory === 'Violet Prism' ||
                rawCategory === 'Aurora Glass'
                  ? rawCategory
                  : 'Aurora Glass'
              ) as TemplateRecord['type'];
              return {
                id: String(row.id || ''),
                name: String(row.name || 'Template'),
                type: hydratedType,
                status: (row.status as TemplateRecord['status']) || 'active',
                usageCount: 0,
                fields: Array.isArray(row.fields)
                  ? (row.fields as TemplateRecord['fields'])
                  : [],
                updatedAt: String(row.updated_at || new Date().toISOString()),
              };
            }),
            templates
          );
        }

        if (Array.isArray(trackersRes.data) && trackersRes.data.length > 0) {
          const mappedRefTrackers = trackersRes.data.map((r) => {
            const trk = mapRowToTracker(r as Record<string, unknown>);
            return {
              id: trk.id,
              campaignId: trk.campaignId,
              offerId: trk.offerId,
              partnerSource: trk.partnerSource,
              postbackCallbackUrl: trk.postbackCallbackUrl,
              createdAt: trk.createdAt,
            };
          });
          referralTrackers = mergeById(mappedRefTrackers, referralTrackers);
        }

        if (settingsRes.data && typeof settingsRes.data === 'object') {
          const sRow = settingsRes.data as Record<string, unknown>;
          const fromJson = parseRecordJson<BackendSystemSettings>(sRow);
          if (fromJson?.exchangeRates) {
            exchangeRates = { ...exchangeRates, ...fromJson.exchangeRates };
          } else if (
            sRow.exchange_rates &&
            typeof sRow.exchange_rates === 'object'
          ) {
            exchangeRates = {
              ...exchangeRates,
              ...(sRow.exchange_rates as ExchangeRateTable),
            };
          }
        }
      } catch {
        // Fallback to diskVault / initial data cleanly without hanging SSR
      }
    }

    const catalog: PublicCatalogSnapshot = {
      campaigns,
      templates,
      exchangeRates,
      referralTrackers,
    };

    globalCatalogCacheHolder.__crosxL1PublicCatalog = {
      data: catalog,
      expiresAt: Date.now() + L1_PUBLIC_CATALOG_TTL_MS,
    };
    setRedisCache(
      REDIS_CACHE_KEYS.PUBLIC_CATALOG,
      catalog,
      L2_REDIS_PUBLIC_CATALOG_TTL_SECONDS
    ).catch(() => {
      // Non-fatal
    });

    return catalog;
  };

  const pending = runCatalogLoad().finally(() => {
    globalCatalogCacheHolder.__crosxInflightPublicCatalog = null;
  });
  globalCatalogCacheHolder.__crosxInflightPublicCatalog = pending;
  return pending;
}

/**
 * Server-Component helper that hydrates the 4 public pages directly in SSR HTML
 * so there is ZERO loading screen and dropdowns/offers appear at 0ms on first paint.
 */
export async function getHydratedPublicCatalogForSSR(
  shortCode?: string
): Promise<HydratedPublicCatalog> {
  const catalog = await getPublicCatalogSnapshot();
  const customReferralLinks: Record<string, CustomReferralShortLinkConfig> = {};

  for (const trk of catalog.referralTrackers) {
    if (!trk.postbackCallbackUrl?.startsWith('crosx-refsplit://')) continue;
    try {
      const rawJson = decodeURIComponent(
        trk.postbackCallbackUrl.replace('crosx-refsplit://', '')
      );
      const parsed = JSON.parse(rawJson) as CustomReferralShortLinkConfig;
      if (parsed && parsed.shortCode && parsed.campaignId) {
        const normalizedCode = parsed.shortCode.toLowerCase();
        const maskedName = formatMaskedPersonName(parsed.referrerName);
        customReferralLinks[normalizedCode] = {
          ...parsed,
          referrerName: maskedName,
          maskedReferrerName: maskedName,
          referrerUpi: '',
          maskedReferrerUpi: '',
        };
      }
    } catch {
      // Ignore malformed metadata
    }
  }

  const normalizedShort = (shortCode || '').trim().toLowerCase();
  const matchedCustomReferral = normalizedShort
    ? customReferralLinks[normalizedShort] || null
    : null;

  return {
    campaigns: catalog.campaigns,
    templates: catalog.templates,
    exchangeRates: catalog.exchangeRates,
    customReferralLinks,
    matchedCustomReferral,
  };
}

export async function getBackendStateSnapshot(
  contextStore?: BackendOperationalStore
) {
  // Always read authoritative fresh state from PostgreSQL (never serve stale Redis admin snapshots)
  const store = contextStore || (await loadBackendStoreFromSupabase(true));
  return buildSnapshotFromStore(store);
}

export function buildSnapshotFromStore(store: BackendOperationalStore) {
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
    outboundWebhooks: Array.isArray(store.outboundWebhooks) ? store.outboundWebhooks : [],
    webhookDeliveries: Array.isArray(store.webhookDeliveries) ? store.webhookDeliveries : [],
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

export async function applyBackendStoreAction(
  action: string,
  payload: Record<string, unknown>,
  actorOrStore: string | BackendOperationalStore = 'Administrator (Super Admin)',
  contextStoreArg?: BackendOperationalStore
): Promise<{
  ok: boolean;
  statusCode: number;
  message: string;
  data?: unknown;
  store?: BackendOperationalStore;
}> {
  const actor =
    typeof actorOrStore === 'string'
      ? actorOrStore
      : 'Administrator (Super Admin)';
  const contextStore =
    typeof actorOrStore === 'object' && actorOrStore !== null
      ? actorOrStore
      : contextStoreArg;
  const store = contextStore || (await loadBackendStoreFromSupabase(true));
  if (!Array.isArray(store.outboundWebhooks)) store.outboundWebhooks = [];
  if (!Array.isArray(store.webhookDeliveries)) store.webhookDeliveries = [];
  const supabase = getSupabaseServerClient();

  const result = await executeBackendStoreActionSwitch(
    action,
    payload,
    actor,
    store,
    contextStore,
    supabase
  );
  if (result.ok && !contextStore) {
    writeDiskOperationalVault(store);
  }
  return {
    ...result,
    store,
  };
}

async function executeBackendStoreActionSwitch(
  action: string,
  payload: Record<string, unknown>,
  actor: string,
  store: BackendOperationalStore,
  contextStore: BackendOperationalStore | undefined,
  supabase: ReturnType<typeof getSupabaseServerClient>
): Promise<{
  ok: boolean;
  statusCode: number;
  message: string;
  data?: unknown;
}> {
  switch (action) {
    case 'add_campaign': {
      const rawCampaign = (payload.campaign || payload) as CampaignRecord;
      if (!rawCampaign || !rawCampaign.id) {
        return { ok: false, statusCode: 400, message: 'Invalid campaign payload.' };
      }
      const normalizedRefPayout = Math.max(0, Number(rawCampaign.referralPayout) || 0);
      const hasOverrideRef = (
        rawCampaign.advancedOptions?.customPayoutOverrides || []
      ).some((o) => Number(o.referralPayoutInr) > 0);
      const shouldEnableReferral =
        Boolean(rawCampaign.advancedOptions?.referralFeaturesEnabled) ||
        normalizedRefPayout > 0 ||
        hasOverrideRef;
      const c: CampaignRecord = {
        ...rawCampaign,
        referralPayout: normalizedRefPayout,
        advancedOptions: {
          ...DEFAULT_ADVANCED_OPTIONS,
          ...(rawCampaign.advancedOptions || {}),
          referralFeaturesEnabled: shouldEnableReferral,
        },
      };
      store.campaigns = [
        c,
        ...store.campaigns.filter((item) => item.id !== c.id),
      ];
      if (supabase) {
        const res = await upsertRowResilient(
          supabase,
          'campaigns',
          mapCampaignToRow(c),
          { onConflict: 'id' }
        );
        if (!res.ok) {
          return {
            ok: false,
            statusCode: 500,
            message: `Failed to save campaign to database: ${res.errorMessage || 'Unknown error'}`,
          };
        }
      }
      await persistActivityLogToSupabase(
        actor,
        'Created Campaign',
        `${c.id} (${c.name})`,
        'campaign',
        store
      );
      await triggerOutboundWebhooksForStore(
        store,
        'campaign.created',
        {
          campaignId: c.id,
          offerId: c.offerId,
          name: c.name,
          status: c.status,
          payoutAmount: c.payoutAmount,
          advertiserPayout: c.advertiserPayout,
          currency: c.currency,
          actor,
          timestamp: new Date().toISOString(),
        },
        { campaignId: c.id, contextStore }
      );
      await safeInvalidateRedisCaches();
      return { ok: true, statusCode: 201, message: 'Campaign created.', data: c };
    }

    case 'update_campaign': {
      const id = String(payload.id || '');
      const patch = (payload.patch || payload) as Partial<CampaignRecord>;
      const target = store.campaigns.find((c) => c.id === id);
      if (!target) {
        if (patch && patch.name && id) {
          const normalizedRefPayout = Math.max(0, Number(patch.referralPayout) || 0);
          const hasOverrideRef = (
            patch.advancedOptions?.customPayoutOverrides || []
          ).some((o) => Number(o.referralPayoutInr) > 0);
          const upserted = {
            ...patch,
            id,
            referralPayout: normalizedRefPayout,
            advancedOptions: {
              ...DEFAULT_ADVANCED_OPTIONS,
              ...(patch.advancedOptions || {}),
              referralFeaturesEnabled:
                Boolean(patch.advancedOptions?.referralFeaturesEnabled) ||
                normalizedRefPayout > 0 ||
                hasOverrideRef,
            },
          } as CampaignRecord;
          store.campaigns.unshift(upserted);
          if (supabase) {
            await upsertRowResilient(
              supabase,
              'campaigns',
              mapCampaignToRow(upserted),
              { onConflict: 'id' }
            );
          }
          await safeInvalidateRedisCaches();
          return { ok: true, statusCode: 200, message: 'Campaign upserted.', data: upserted };
        }
        return { ok: false, statusCode: 404, message: 'Campaign not found.' };
      }
      const nextReferralPayout =
        patch.referralPayout !== undefined
          ? Math.max(0, Number(patch.referralPayout) || 0)
          : Math.max(0, Number(target.referralPayout) || 0);
      const mergedAdvanced = {
        ...DEFAULT_ADVANCED_OPTIONS,
        ...(target.advancedOptions || {}),
        ...(patch.advancedOptions || {}),
      };
      const hasOverrideRef = (mergedAdvanced.customPayoutOverrides || []).some(
        (o) => Number(o.referralPayoutInr) > 0
      );
      if (nextReferralPayout > 0 || hasOverrideRef) {
        mergedAdvanced.referralFeaturesEnabled = true;
      }
      Object.assign(target, patch, {
        referralPayout: nextReferralPayout,
        advancedOptions: mergedAdvanced,
      });
      if (supabase) {
        await upsertRowResilient(
          supabase,
          'campaigns',
          mapCampaignToRow(target),
          { onConflict: 'id' }
        );
      }
      await persistActivityLogToSupabase(
        actor,
        'Updated Campaign',
        `${target.id} (${target.name})`,
        'campaign',
        contextStore
      );
      await triggerOutboundWebhooksForStore(
        store,
        'campaign.updated',
        {
          campaignId: target.id,
          offerId: target.offerId,
          name: target.name,
          status: target.status,
          payoutAmount: target.payoutAmount,
          advertiserPayout: target.advertiserPayout,
          totalCap: target.totalCap,
          actor,
          timestamp: new Date().toISOString(),
        },
        { campaignId: target.id, contextStore }
      );
      await safeInvalidateRedisCaches();
      return { ok: true, statusCode: 200, message: 'Campaign updated.', data: target };
    }

    case 'update_campaign_status': {
      const ids = Array.isArray(payload.ids)
        ? (payload.ids as string[])
        : [String(payload.id || '')];
      const idSet = new Set(ids);
      const status = payload.status as CampaignRecord['status'];
      const updatedRows: Record<string, unknown>[] = [];
      const updatedCampaigns: CampaignRecord[] = [];
      store.campaigns.forEach((c) => {
        if (idSet.has(c.id)) {
          c.status = status;
          updatedRows.push(mapCampaignToRow(c));
          updatedCampaigns.push(c);
        }
      });
      if (supabase && updatedRows.length > 0) {
        await upsertRowsBatchResilient(supabase, 'campaigns', updatedRows, {
          onConflict: 'id',
        });
      }
      await persistActivityLogToSupabase(
        actor,
        `Set Campaign Status to ${status}`,
        ids.join(', '),
        'campaign',
        contextStore
      );
      if (updatedCampaigns.length > 0) {
        await Promise.allSettled(
          updatedCampaigns.map((camp) =>
            triggerOutboundWebhooksForStore(
              store,
              'campaign.status_changed',
              {
                campaignId: camp.id,
                offerId: camp.offerId,
                name: camp.name,
                status: camp.status,
                actor,
                timestamp: new Date().toISOString(),
              },
              { campaignId: camp.id, contextStore }
            )
          )
        );
      }
      await safeInvalidateRedisCaches();
      return { ok: true, statusCode: 200, message: 'Campaign status updated.' };
    }

    case 'delete_campaign': {
      const id = String(payload.id || '');
      store.campaigns = store.campaigns.filter((c) => c.id !== id);
      if (supabase) {
        await supabase.from('campaigns').delete().eq('id', id);
      }
      await persistActivityLogToSupabase(
        actor,
        'Deleted Campaign',
        id,
        'campaign',
        contextStore
      );
      await safeInvalidateRedisCaches();
      return { ok: true, statusCode: 200, message: 'Campaign deleted.' };
    }

    case 'add_referral': {
      const ref = (payload.referral || payload) as ReferralRecord;
      if (!ref || !ref.id) {
        return { ok: false, statusCode: 400, message: 'Invalid referral payload.' };
      }
      store.referrals.unshift(ref);
      if (supabase) {
        await supabase.from('referrals').upsert(mapReferralToRow(ref));
      }
      await persistActivityLogToSupabase(
        actor,
        'Recorded Referral Attribution',
        `${ref.id} (${ref.referrerName} -> ${ref.referredUserName})`,
        'campaign',
        contextStore
      );
      await safeInvalidateRedisCaches();
      return { ok: true, statusCode: 201, message: 'Referral recorded.', data: ref };
    }

    case 'update_referral_status': {
      const ids = Array.isArray(payload.ids)
        ? (payload.ids as string[])
        : [String(payload.id || '')];
      const idSet = new Set(ids);
      const status = payload.status as ReferralStatus;
      const rows: Record<string, unknown>[] = [];
      store.referrals.forEach((r) => {
        if (idSet.has(r.id)) {
          r.status = status;
          if (status === 'approved') {
            r.conversionCompleted = true;
          }
          rows.push(mapReferralToRow(r));
        }
      });
      if (supabase && rows.length > 0) {
        await upsertRowsBatchResilient(supabase, 'referrals', rows, {
          onConflict: 'id',
        });
      }
      await persistActivityLogToSupabase(
        actor,
        `Set Referral Status to ${status}`,
        ids.join(', '),
        'campaign',
        contextStore
      );
      await safeInvalidateRedisCaches();
      return { ok: true, statusCode: 200, message: 'Referral updated.' };
    }

    case 'delete_referral': {
      const id = String(payload.id || '');
      store.referrals = store.referrals.filter((r) => r.id !== id);
      if (supabase) {
        await supabase.from('referrals').delete().eq('id', id);
      }
      await persistActivityLogToSupabase(
        actor,
        'Deleted Referral',
        id,
        'campaign',
        contextStore
      );
      await safeInvalidateRedisCaches();
      return { ok: true, statusCode: 200, message: 'Referral deleted.' };
    }

    case 'add_tracker': {
      const tracker = (payload.tracker || payload) as TrackerRecord;
      if (!tracker || !tracker.id) {
        return { ok: false, statusCode: 400, message: 'Invalid tracker payload.' };
      }
      store.trackers.unshift(tracker);
      if (supabase) {
        await supabase.from('trackers').upsert(mapTrackerToRow(tracker));
      }
      await persistActivityLogToSupabase(
        actor,
        'Deployed Attribution Tracker',
        `${tracker.id} (${tracker.name})`,
        'postback',
        contextStore
      );
      await safeInvalidateRedisCaches();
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
      if (supabase) {
        await supabase.from('trackers').upsert(mapTrackerToRow(trk));
      }
      await persistActivityLogToSupabase(
        actor,
        `Tracker Status -> ${status}`,
        id,
        'postback',
        contextStore
      );
      await safeInvalidateRedisCaches();
      return { ok: true, statusCode: 200, message: 'Tracker updated.', data: trk };
    }

    case 'delete_tracker': {
      const id = String(payload.id || '');
      store.trackers = store.trackers.filter((t) => t.id !== id);
      if (supabase) {
        await supabase.from('trackers').delete().eq('id', id);
      }
      await persistActivityLogToSupabase(
        actor,
        'Removed Attribution Tracker',
        id,
        'postback',
        contextStore
      );
      await safeInvalidateRedisCaches();
      return { ok: true, statusCode: 200, message: 'Tracker deleted.' };
    }

    case 'update_submission_status': {
      const ids = Array.isArray(payload.ids)
        ? (payload.ids as string[])
        : [String(payload.id || '')];
      const idSet = new Set(ids);
      const status = payload.status as SubmissionRecord['status'];
      const rows: Record<string, unknown>[] = [];
      store.submissions.forEach((s) => {
        if (idSet.has(s.id)) {
          s.status = status;
          rows.push(mapSubmissionToRow(s));
        }
      });
      if (supabase && rows.length > 0) {
        await upsertRowsBatchResilient(supabase, 'submissions', rows, {
          onConflict: 'id',
        });
      }
      await persistActivityLogToSupabase(
        actor,
        `Set Submission Status to ${status}`,
        ids.join(', '),
        'campaign',
        contextStore
      );
      await safeInvalidateRedisCaches();
      return { ok: true, statusCode: 200, message: 'Submission updated.' };
    }

    case 'update_conversion_status': {
      const ids = Array.isArray(payload.ids)
        ? (payload.ids as string[])
        : [String(payload.id || '')];
      const idSet = new Set(ids);
      const status = payload.status as ConversionRecord['status'];
      const rows: Record<string, unknown>[] = [];
      const touchedConversions: ConversionRecord[] = [];
      const affectedCampaignIds = new Set<string>();
      const affectedSubIds = new Set<string>();
      store.conversions.forEach((c) => {
        if (idSet.has(c.id)) {
          c.status = status;
          touchedConversions.push(c);
          affectedCampaignIds.add(c.campaignId);
          if (c.submissionId) affectedSubIds.add(c.submissionId);
          rows.push(mapConversionToRow(c, c.submissionId || null));
        }
      });

      const updatedSubs: SubmissionRecord[] = [];
      if (status === 'chargeback' || status === 'pending') {
        const activeApprovedSubIds = new Set<string>();
        for (const c of store.conversions) {
          if (
            (c.status || '').toLowerCase() === 'approved' &&
            c.isPayableEvent !== false &&
            c.submissionId
          ) {
            activeApprovedSubIds.add(c.submissionId);
          }
        }
        for (const sub of store.submissions) {
          if (
            affectedSubIds.has(sub.id) &&
            sub.status === 'verified' &&
            !activeApprovedSubIds.has(sub.id)
          ) {
            sub.status = 'pending';
            updatedSubs.push(sub);
          }
        }
      }

      store.campaigns = reconcileCampaignMetricsFromLedger(
        store.campaigns,
        store.submissions,
        store.conversions,
        store.settings.exchangeRates
      );
      if (supabase && rows.length > 0) {
        const updatedCamps = store.campaigns
          .filter((camp) => affectedCampaignIds.has(camp.id))
          .map((camp) => mapCampaignToRow(camp));
        await Promise.all([
          upsertRowsBatchResilient(supabase, 'conversions', rows, {
            onConflict: 'id',
            secondaryUniqueKey: 'conversion_id',
          }),
          upsertRowsBatchResilient(
            supabase,
            'submissions',
            updatedSubs.map((sub) => mapSubmissionToRow(sub)),
            { onConflict: 'id' }
          ),
          upsertRowsBatchResilient(supabase, 'campaigns', updatedCamps, {
            onConflict: 'id',
          }),
        ]);
      }
      await persistActivityLogToSupabase(
        actor,
        `Conversion Status -> ${status}`,
        ids.join(', '),
        'postback',
        contextStore
      );
      if ((store.outboundWebhooks?.length ?? 0) > 0 && touchedConversions.length > 0) {
        const statusEventType: OutboundWebhookEventType =
          status === 'chargeback'
            ? 'conversion.rejected'
            : status === 'pending'
              ? 'conversion.pending'
              : 'conversion.approved';
        await Promise.allSettled(
          touchedConversions.slice(0, 20).map((conv) =>
            triggerOutboundWebhooksForStore(
              store,
              statusEventType,
              {
                id: conv.id,
                conversionId: conv.conversionId,
                txnId: conv.txnId || conv.conversionId,
                clickId: conv.clickId,
                subId: conv.subId,
                campaignId: conv.campaignId,
                offerId: conv.offerId,
                campaignName: conv.campaignName,
                event: conv.eventType,
                payout: conv.payout,
                revenue: conv.revenue,
                status: conv.status,
                actor,
                timestamp: new Date().toISOString(),
              },
              { campaignId: conv.campaignId, contextStore }
            )
          )
        );
      }
      await safeInvalidateRedisCaches();
      return { ok: true, statusCode: 200, message: 'Conversion updated.' };
    }

    case 'delete_submission': {
      const ids = Array.isArray(payload.ids)
        ? (payload.ids as string[]).filter(Boolean)
        : payload.id
          ? [String(payload.id)]
          : [];
      if (ids.length === 0) {
        return { ok: false, statusCode: 400, message: 'No submission IDs specified.' };
      }
      const idSet = new Set(ids);
      const affectedCampaignIds = new Set<string>();
      for (const s of store.submissions) {
        if (idSet.has(s.id) && s.campaignId) {
          affectedCampaignIds.add(s.campaignId);
        }
      }
      const unlinkedConversions: ConversionRecord[] = [];
      store.submissions = store.submissions.filter((s) => !idSet.has(s.id));
      for (const conv of store.conversions) {
        if (conv.submissionId && idSet.has(conv.submissionId)) {
          conv.submissionId = undefined;
          unlinkedConversions.push(conv);
        }
      }
      store.campaigns = reconcileCampaignMetricsFromLedger(
        store.campaigns,
        store.submissions,
        store.conversions,
        store.settings.exchangeRates
      );
      if (supabase) {
        // Clear foreign key reference on conversions before deleting submissions so FK constraints never block deletion
        await supabase
          .from('conversions')
          .update({ submission_id: null })
          .in('submission_id', ids);
        if (unlinkedConversions.length > 0) {
          await upsertRowsBatchResilient(
            supabase,
            'conversions',
            unlinkedConversions.map((conv) => mapConversionToRow(conv, null)),
            { onConflict: 'id', secondaryUniqueKey: 'conversion_id' }
          );
        }
        const { error: deleteErr } = await supabase
          .from('submissions')
          .delete()
          .in('id', ids);
        if (deleteErr) {
          return {
            ok: false,
            statusCode: 500,
            message: `Failed to delete submission(s) from database: ${deleteErr.message}`,
          };
        }
        const updatedCamps = store.campaigns
          .filter((camp) => affectedCampaignIds.has(camp.id))
          .map((camp) => mapCampaignToRow(camp));
        await upsertRowsBatchResilient(supabase, 'campaigns', updatedCamps, {
          onConflict: 'id',
        });
      }
      await persistActivityLogToSupabase(
        actor,
        `Deleted ${ids.length} Submission Record(s)`,
        ids.join(', '),
        'campaign',
        contextStore
      );
      await safeInvalidateRedisCaches();
      return {
        ok: true,
        statusCode: 200,
        message: `${ids.length} submission record(s) permanently deleted.`,
      };
    }

    case 'delete_conversion': {
      const ids = Array.isArray(payload.ids)
        ? (payload.ids as string[]).filter(Boolean)
        : payload.id
          ? [String(payload.id)]
          : [];
      if (ids.length === 0) {
        return { ok: false, statusCode: 400, message: 'No conversion IDs specified.' };
      }
      const idSet = new Set(ids);
      const affectedCampaignIds = new Set<string>();
      const affectedSubIds = new Set<string>();
      store.conversions.forEach((c) => {
        if (idSet.has(c.id)) {
          affectedCampaignIds.add(c.campaignId);
          if (c.submissionId) affectedSubIds.add(c.submissionId);
        }
      });
      store.conversions = store.conversions.filter((c) => !idSet.has(c.id));

      const activeApprovedSubIds = new Set<string>();
      for (const c of store.conversions) {
        if (
          (c.status || '').toLowerCase() === 'approved' &&
          c.isPayableEvent !== false &&
          c.submissionId
        ) {
          activeApprovedSubIds.add(c.submissionId);
        }
      }
      const revertedSubs: SubmissionRecord[] = [];
      for (const sub of store.submissions) {
        if (
          affectedSubIds.has(sub.id) &&
          sub.status === 'verified' &&
          !activeApprovedSubIds.has(sub.id)
        ) {
          sub.status = 'pending';
          revertedSubs.push(sub);
        }
      }

      store.campaigns = reconcileCampaignMetricsFromLedger(
        store.campaigns,
        store.submissions,
        store.conversions,
        store.settings.exchangeRates
      );
      if (supabase) {
        const { error: deleteErr } = await supabase
          .from('conversions')
          .delete()
          .in('id', ids);
        if (deleteErr) {
          return {
            ok: false,
            statusCode: 500,
            message: `Failed to delete conversion(s) from database: ${deleteErr.message}`,
          };
        }
        const updatedCamps = store.campaigns
          .filter((camp) => affectedCampaignIds.has(camp.id))
          .map((camp) => mapCampaignToRow(camp));
        await Promise.all([
          upsertRowsBatchResilient(
            supabase,
            'submissions',
            revertedSubs.map((sub) => mapSubmissionToRow(sub)),
            { onConflict: 'id' }
          ),
          upsertRowsBatchResilient(supabase, 'campaigns', updatedCamps, {
            onConflict: 'id',
          }),
        ]);
      }
      await persistActivityLogToSupabase(
        actor,
        `Deleted ${ids.length} Conversion Record(s)`,
        ids.join(', '),
        'postback',
        contextStore
      );
      await safeInvalidateRedisCaches();
      return { ok: true, statusCode: 200, message: 'Conversion deleted.' };
    }

    case 'import_crm_conversions': {
      const rawItems = Array.isArray(payload.items)
        ? (payload.items as CrmCommitItemPayload[])
        : [];
      const fileName = sanitizeUntrustedString(
        String(payload.fileName || 'CRM Offline Sheet'),
        140
      );

      if (rawItems.length === 0) {
        return {
          ok: false,
          statusCode: 400,
          message: 'No CRM conversion items provided.',
        };
      }
      if (rawItems.length > 500) {
        return {
          ok: false,
          statusCode: 400,
          message: 'Maximum 500 rows allowed per CRM import batch.',
        };
      }

      // O(1) hash indices built once before batch commit loop (replaces O(I*(S+K+C+F+T)) scans)
      const submissionById = new Map<string, SubmissionRecord>();
      for (const s of store.submissions) submissionById.set(s.id, s);

      const campaignById = new Map<string, CampaignRecord>();
      for (const c of store.campaigns) campaignById.set(c.id, c);

      const claimedSubIds = new Set<string>();
      const activeConvBySubId = new Map<string, ConversionRecord>();
      const activeConvByCampClick = new Map<string, ConversionRecord>();
      for (const c of store.conversions) {
        const st = (c.status || '').toLowerCase();
        if (st === 'chargeback' || st === 'rejected') continue;
        if (c.submissionId) {
          claimedSubIds.add(c.submissionId);
          if (!activeConvBySubId.has(c.submissionId)) {
            activeConvBySubId.set(c.submissionId, c);
          }
        }
        if (c.clickId && c.clickId !== '—') {
          const key = `${c.campaignId}::${c.clickId.toLowerCase()}`;
          if (!activeConvByCampClick.has(key)) activeConvByCampClick.set(key, c);
        }
      }

      const referralById = new Map<string, ReferralRecord>();
      const referralByCampUpiHash = new Map<string, ReferralRecord>();
      const referralByCampCode = new Map<string, ReferralRecord[]>();
      for (const ref of store.referrals) {
        referralById.set(ref.id, ref);
        if (ref.referredUpiHash) {
          const hk = `${ref.campaignId}::${ref.referredUpiHash}`;
          if (!referralByCampUpiHash.has(hk)) referralByCampUpiHash.set(hk, ref);
        }
        const addCode = (code: string) => {
          const ck = `${ref.campaignId}::${code.toLowerCase()}`;
          const list = referralByCampCode.get(ck);
          if (list) list.push(ref);
          else referralByCampCode.set(ck, [ref]);
        };
        if (ref.referrerId) addCode(ref.referrerId);
        addCode(ref.id);
      }

      const trackersByCampaignId = new Map<string, typeof store.trackers>();
      for (const trk of store.trackers) {
        const list = trackersByCampaignId.get(trk.campaignId);
        if (list) list.push(trk);
        else trackersByCampaignId.set(trk.campaignId, [trk]);
      }

      const createdConversions: ConversionRecord[] = [];
      const updatedConversions: ConversionRecord[] = [];
      const updatedSubmissions: SubmissionRecord[] = [];
      const updatedReferrals: ReferralRecord[] = [];
      const affectedCampaignIds = new Set<string>();
      let rejectedCount = 0;
      let skippedCount = 0;

      for (const item of rawItems) {
        const sub = submissionById.get(String(item.submissionId || '').trim());
        if (!sub) {
          skippedCount++;
          continue;
        }

        const camp =
          campaignById.get(sub.campaignId) ||
          (item.campaignId ? campaignById.get(item.campaignId) : undefined);
        if (!camp) {
          skippedCount++;
          continue;
        }

        const normalizedStatus = normalizePostbackStatusAlias(
          item.status || 'approved'
        );
        const subUpi = String(
          sub.userData?.upi_id ||
            sub.userData?.upi ||
            (sub.clickId !== '—' ? sub.clickId : '') ||
            item.userUpiId ||
            item.clickId ||
            ''
        ).trim();

        if (normalizedStatus === 'rejected') {
          const existingConv =
            activeConvBySubId.get(sub.id) ||
            (subUpi
              ? activeConvByCampClick.get(`${camp.id}::${subUpi.toLowerCase()}`)
              : undefined);
          if (existingConv && (existingConv.status || '').toLowerCase() !== 'chargeback') {
            existingConv.status = 'chargeback';
            activeConvBySubId.delete(sub.id);
            claimedSubIds.delete(sub.id);
            updatedConversions.push(existingConv);
            affectedCampaignIds.add(camp.id);
            rejectedCount++;
            continue;
          }
        } else if (claimedSubIds.has(sub.id)) {
          skippedCount++;
          continue;
        }

        const convStatus: ConversionRecord['status'] =
          normalizedStatus === 'rejected'
            ? 'chargeback'
            : normalizedStatus === 'pending'
              ? 'pending'
              : 'approved';

        const userPayoutInr =
          convStatus === 'chargeback'
            ? 0
            : getCampaignUnitPayoutInINR(camp, store.settings.exchangeRates);
        const advRevenueInr =
          convStatus === 'chargeback'
            ? 0
            : typeof item.revenueInr === 'number' && item.revenueInr > 0
              ? roundPaise(item.revenueInr)
              : getCampaignAdvertiserPayoutInINR(
                  camp,
                  store.settings.exchangeRates
                );

        const resolvedEvent =
          sanitizeUntrustedString(
            String(
              item.event ||
                camp.payableEventId ||
                camp.conversionEvents?.[0]?.identifier ||
                'kyc_approved'
            ),
            64
          ) || 'kyc_approved';

        const txnId =
          sanitizeUntrustedString(String(item.txnId || ''), 96) ||
          `crm_${sub.id.toLowerCase()}_${Date.now().toString(36)}`;

        const parsedTs =
          item.timestamp && Number.isFinite(Date.parse(item.timestamp))
            ? new Date(item.timestamp).toISOString()
            : new Date().toISOString();

        const resolvedSubId =
          sanitizeUntrustedString(
            String(item.subId || sub.referralId || sub.subId || 'direct_crm'),
            64
          ) || 'direct_crm';

        const convRecord: ConversionRecord = {
          id: `CNV-${Date.now().toString(36).toUpperCase()}-${crypto
            .randomBytes(2)
            .toString('hex')
            .toUpperCase()}`,
          conversionId: txnId,
          submissionId: sub.id,
          clickId: subUpi || sub.clickId || sub.id,
          campaignId: camp.id,
          offerId: camp.offerId,
          campaignName: camp.name,
          source: 'crm_offline_excel',
          subId: resolvedSubId,
          txnId,
          eventType: resolvedEvent,
          isPayableEvent: convStatus === 'approved',
          payout: userPayoutInr,
          revenue: advRevenueInr,
          sourceCurrency: 'INR',
          exchangeRateToInr: 1,
          status: convStatus,
          postbackFired: true,
          trackingMethod: 'CRM',
          trackingStatus: 'Delivered',
          ipAddress: sub.ipAddress || '—',
          timestamp: parsedTs,
        };

        store.conversions.unshift(convRecord);
        createdConversions.push(convRecord);
        affectedCampaignIds.add(camp.id);

        if (convStatus === 'approved') {
          claimedSubIds.add(sub.id);
          activeConvBySubId.set(sub.id, convRecord);
          if (subUpi) {
            activeConvByCampClick.set(`${camp.id}::${subUpi.toLowerCase()}`, convRecord);
          }
          sub.status = 'verified';
          updatedSubmissions.push(sub);

          // O(1) auto-unlock of linked Referral record (strict 1:1 isolation)
          const upiCheck = validateAndNormalizeUpiId(subUpi);
          const subRefCode = (sub.referralId || sub.subId || '').trim().toLowerCase();
          let matchedRef: ReferralRecord | undefined;
          if (item.referralRecordId) {
            const byIdRef = referralById.get(item.referralRecordId);
            if (byIdRef && byIdRef.campaignId === camp.id) matchedRef = byIdRef;
          }
          if (!matchedRef && upiCheck.valid) {
            matchedRef = referralByCampUpiHash.get(`${camp.id}::${upiCheck.upiHash}`);
          }
          if (
            !matchedRef &&
            subRefCode &&
            subRefCode !== 'direct' &&
            subRefCode !== 'direct_s2s'
          ) {
            const candidates = referralByCampCode.get(`${camp.id}::${subRefCode}`);
            if (candidates) {
              matchedRef = candidates.find(
                (ref) =>
                  !upiCheck.valid ||
                  !ref.referredUpiHash ||
                  ref.referredUpiHash === upiCheck.upiHash
              );
            }
          }

          if (matchedRef) {
            matchedRef.conversionCompleted = true;
            if (matchedRef.status === 'pending') {
              matchedRef.status = 'approved';
            }
            updatedReferrals.push(matchedRef);
          }

          const campTrackers = trackersByCampaignId.get(camp.id);
          if (campTrackers) {
            for (const trk of campTrackers) {
              trk.conversions += 1;
              trk.trackedPayoutInr = roundPaise(
                trk.trackedPayoutInr + convRecord.payout
              );
              trk.lastPingAt = 'Just now (CRM import)';
            }
          }
        } else if (convStatus === 'chargeback') {
          rejectedCount++;
        }
      }

      store.campaigns = reconcileCampaignMetricsFromLedger(
        store.campaigns,
        store.submissions,
        store.conversions,
        store.settings.exchangeRates
      );

      if (supabase) {
        const allConvRows = [
          ...createdConversions.map((c) => mapConversionToRow(c, c.submissionId)),
          ...updatedConversions.map((c) => mapConversionToRow(c, c.submissionId)),
        ];
        const updatedSubRows = updatedSubmissions.map((sub) =>
          mapSubmissionToRow(sub)
        );
        const updatedRefRows = updatedReferrals.map((ref) =>
          mapReferralToRow(ref)
        );
        const updatedTrackerRows = store.trackers
          .filter((t) => affectedCampaignIds.has(t.campaignId))
          .map((trk) => mapTrackerToRow(trk));
        const updatedCampRows = store.campaigns
          .filter((c) => affectedCampaignIds.has(c.id))
          .map((c) => mapCampaignToRow(c));

        await Promise.all([
          upsertRowsBatchResilient(supabase, 'conversions', allConvRows, {
            onConflict: 'id',
            secondaryUniqueKey: 'conversion_id',
          }),
          upsertRowsBatchResilient(supabase, 'submissions', updatedSubRows, {
            onConflict: 'id',
          }),
          upsertRowsBatchResilient(supabase, 'referrals', updatedRefRows, {
            onConflict: 'id',
          }),
          upsertRowsBatchResilient(supabase, 'trackers', updatedTrackerRows, {
            onConflict: 'id',
          }),
          upsertRowsBatchResilient(supabase, 'campaigns', updatedCampRows, {
            onConflict: 'id',
          }),
        ]);
      }

      await persistActivityLogToSupabase(
        actor,
        `CRM Sheet Import (${fileName})`,
        `+${createdConversions.length} converted · ${updatedReferrals.length} referrals · ${rejectedCount} rejected · ${skippedCount} skipped`,
        'postback',
        contextStore
      );
      if ((store.outboundWebhooks?.length ?? 0) > 0 && createdConversions.length > 0) {
        await Promise.allSettled(
          createdConversions.slice(0, 20).map((conv) => {
            const crmEvt: OutboundWebhookEventType =
              conv.status === 'chargeback'
                ? 'conversion.rejected'
                : conv.status === 'pending'
                  ? 'conversion.pending'
                  : 'conversion.approved';
            return triggerOutboundWebhooksForStore(
              store,
              crmEvt,
              {
                id: conv.id,
                conversionId: conv.conversionId,
                txnId: conv.txnId || conv.conversionId,
                clickId: conv.clickId,
                subId: conv.subId,
                campaignId: conv.campaignId,
                offerId: conv.offerId,
                campaignName: conv.campaignName,
                event: conv.eventType,
                payout: conv.payout,
                revenue: conv.revenue,
                status: conv.status,
                source: 'crm_import',
                timestamp: conv.timestamp,
              },
              { campaignId: conv.campaignId, contextStore }
            );
          })
        );
      }
      await safeInvalidateRedisCaches();

      return {
        ok: true,
        statusCode: 200,
        message: `Imported ${createdConversions.length} conversion(s) from ${fileName}.`,
        data: {
          createdCount: createdConversions.filter((c) => c.status !== 'chargeback')
            .length,
          rejectedCount,
          referralsQualifiedCount: updatedReferrals.length,
          skippedCount,
        },
      };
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
      await persistOutboundWebhookStateToSupabase(store, contextStore);
      await persistActivityLogToSupabase(
        actor,
        'Updated Postback Engine Config',
        'Global S2S Config',
        'postback',
        contextStore
      );
      await safeInvalidateRedisCaches();
      return {
        ok: true,
        statusCode: 200,
        message: 'Postback configuration saved.',
        data: store.postbackConfig,
      };
    }

    case 'add_outbound_webhook': {
      const raw = (payload.webhook || payload) as Partial<OutboundWebhookEndpoint>;
      const name = sanitizeUntrustedString(String(raw.name || ''), 80);
      const rawUrl = String(raw.url || '').trim();
      if (!name || name.length < 2) {
        return { ok: false, statusCode: 400, message: 'Webhook name must be at least 2 characters.' };
      }
      const urlCheck = validateWebhookTargetUrl(rawUrl);
      if (!urlCheck.valid || !urlCheck.normalizedUrl) {
        return { ok: false, statusCode: 400, message: urlCheck.error || 'Invalid webhook URL.' };
      }
      const events = Array.isArray(raw.events)
        ? (raw.events.filter((e) => typeof e === 'string' && e.length > 0) as OutboundWebhookEventType[])
        : (['conversion.approved'] as OutboundWebhookEventType[]);
      if (events.length === 0) {
        return { ok: false, statusCode: 400, message: 'Select at least one webhook event to subscribe.' };
      }
      const nowIso = new Date().toISOString();
      const created: OutboundWebhookEndpoint = {
        id: `WHK-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
        name,
        url: urlCheck.normalizedUrl,
        method: raw.method === 'GET' ? 'GET' : 'POST',
        events,
        campaignIds: Array.isArray(raw.campaignIds)
          ? raw.campaignIds.map((c) => String(c).trim()).filter(Boolean)
          : [],
        enabled: raw.enabled !== false,
        signingSecret: generateWebhookSigningSecret(),
        timeoutMs: Math.min(10_000, Math.max(1_000, Number(raw.timeoutMs) || 4_000)),
        maxRetries: Math.min(3, Math.max(0, Number.isFinite(Number(raw.maxRetries)) ? Number(raw.maxRetries) : 2)),
        customHeaders: sanitizeCustomWebhookHeaders(raw.customHeaders),
        createdAt: nowIso,
        updatedAt: nowIso,
        lastTriggeredAt: null,
        lastStatus: null,
        successCount: 0,
        failureCount: 0,
      };
      store.outboundWebhooks = [created, ...store.outboundWebhooks].slice(0, 50);
      await persistOutboundWebhookStateToSupabase(store, contextStore);
      await persistActivityLogToSupabase(
        actor,
        'Created Outbound Webhook',
        `${created.name} (${created.events.length} events)`,
        'postback',
        contextStore
      );
      await safeInvalidateRedisCaches();
      return {
        ok: true,
        statusCode: 201,
        message: `Outbound webhook "${created.name}" created.`,
        data: created,
      };
    }

    case 'update_outbound_webhook': {
      const id = String(payload.id || '');
      const patch = (payload.patch || payload) as Partial<OutboundWebhookEndpoint>;
      const target = store.outboundWebhooks.find((w) => w.id === id);
      if (!target) {
        return { ok: false, statusCode: 404, message: 'Outbound webhook not found.' };
      }
      if (patch.url !== undefined) {
        const urlCheck = validateWebhookTargetUrl(String(patch.url));
        if (!urlCheck.valid || !urlCheck.normalizedUrl) {
          return { ok: false, statusCode: 400, message: urlCheck.error || 'Invalid webhook URL.' };
        }
        target.url = urlCheck.normalizedUrl;
      }
      if (patch.name !== undefined) {
        const cleanName = sanitizeUntrustedString(String(patch.name), 80);
        if (cleanName.length < 2) {
          return { ok: false, statusCode: 400, message: 'Webhook name must be at least 2 characters.' };
        }
        target.name = cleanName;
      }
      if (patch.method === 'GET' || patch.method === 'POST') {
        target.method = patch.method;
      }
      if (Array.isArray(patch.events) && patch.events.length > 0) {
        target.events = patch.events as OutboundWebhookEventType[];
      }
      if (Array.isArray(patch.campaignIds)) {
        target.campaignIds = patch.campaignIds.map((c) => String(c).trim()).filter(Boolean);
      }
      if (typeof patch.enabled === 'boolean') {
        target.enabled = patch.enabled;
      }
      if (patch.timeoutMs !== undefined) {
        target.timeoutMs = Math.min(10_000, Math.max(1_000, Number(patch.timeoutMs) || 4_000));
      }
      if (patch.maxRetries !== undefined) {
        target.maxRetries = Math.min(3, Math.max(0, Number(patch.maxRetries) || 0));
      }
      if (patch.customHeaders !== undefined) {
        target.customHeaders = sanitizeCustomWebhookHeaders(patch.customHeaders);
      }
      target.updatedAt = new Date().toISOString();
      await persistOutboundWebhookStateToSupabase(store, contextStore);
      await persistActivityLogToSupabase(
        actor,
        'Updated Outbound Webhook',
        target.name,
        'postback',
        contextStore
      );
      await safeInvalidateRedisCaches();
      return { ok: true, statusCode: 200, message: `Updated webhook "${target.name}".`, data: target };
    }

    case 'toggle_outbound_webhook': {
      const id = String(payload.id || '');
      const target = store.outboundWebhooks.find((w) => w.id === id);
      if (!target) {
        return { ok: false, statusCode: 404, message: 'Outbound webhook not found.' };
      }
      target.enabled = !target.enabled;
      target.updatedAt = new Date().toISOString();
      await persistOutboundWebhookStateToSupabase(store, contextStore);
      await persistActivityLogToSupabase(
        actor,
        `${target.enabled ? 'Enabled' : 'Paused'} Outbound Webhook`,
        target.name,
        'postback',
        contextStore
      );
      await safeInvalidateRedisCaches();
      return { ok: true, statusCode: 200, message: `Webhook ${target.enabled ? 'enabled' : 'paused'}.`, data: target };
    }

    case 'delete_outbound_webhook': {
      const id = String(payload.id || '');
      const target = store.outboundWebhooks.find((w) => w.id === id);
      if (!target) {
        return { ok: false, statusCode: 404, message: 'Outbound webhook not found.' };
      }
      store.outboundWebhooks = store.outboundWebhooks.filter((w) => w.id !== id);
      await persistOutboundWebhookStateToSupabase(store, contextStore);
      await persistActivityLogToSupabase(
        actor,
        'Deleted Outbound Webhook',
        target.name,
        'postback',
        contextStore
      );
      await safeInvalidateRedisCaches();
      return { ok: true, statusCode: 200, message: `Deleted webhook "${target.name}".` };
    }

    case 'rotate_webhook_secret': {
      const id = String(payload.id || '');
      const target = store.outboundWebhooks.find((w) => w.id === id);
      if (!target) {
        return { ok: false, statusCode: 404, message: 'Outbound webhook not found.' };
      }
      target.signingSecret = generateWebhookSigningSecret();
      target.updatedAt = new Date().toISOString();
      await persistOutboundWebhookStateToSupabase(store, contextStore);
      await persistActivityLogToSupabase(
        actor,
        'Rotated Outbound Webhook Secret',
        target.name,
        'security',
        contextStore
      );
      await safeInvalidateRedisCaches();
      return {
        ok: true,
        statusCode: 200,
        message: 'Signing secret rotated.',
        data: { id: target.id, signingSecret: target.signingSecret },
      };
    }

    case 'test_outbound_webhook': {
      const id = String(payload.id || payload.webhookId || '');
      const target = store.outboundWebhooks.find((w) => w.id === id);
      if (!target) {
        return { ok: false, statusCode: 404, message: 'Outbound webhook not found.' };
      }
      const sampleCampaign = store.campaigns[0];
      const testData: Record<string, unknown> = {
        test: true,
        campaignId: sampleCampaign?.id || 'CMP-TEST-01',
        offerId: sampleCampaign?.offerId || 'OFR-TEST-01',
        campaignName: sampleCampaign?.name || 'CrosX Sample Campaign',
        clickId: 'test.user@okaxis',
        subId: 'REF-TEST',
        event: 'webhook_test_ping',
        payout: sampleCampaign?.payoutAmount ?? 100,
        txnId: `TEST-${Date.now().toString(36).toUpperCase()}`,
        status: 'approved',
        triggeredBy: actor,
        timestamp: new Date().toISOString(),
      };
      const log = await dispatchSingleWebhook(target, 'webhook.test', testData);
      target.lastTriggeredAt = log.dispatchedAt;
      target.lastStatus = log.status;
      if (log.status === 'delivered') {
        target.successCount = (target.successCount || 0) + 1;
      } else {
        target.failureCount = (target.failureCount || 0) + 1;
      }
      store.webhookDeliveries = [log, ...store.webhookDeliveries].slice(0, 120);
      await persistOutboundWebhookStateToSupabase(store, contextStore);
      await persistActivityLogToSupabase(
        actor,
        `Tested Outbound Webhook (${log.status.toUpperCase()})`,
        `${target.name} · HTTP ${log.httpStatus ?? 'ERR'}`,
        'postback',
        contextStore
      );
      return {
        ok: log.status === 'delivered',
        statusCode: log.status === 'delivered' ? 200 : 502,
        message:
          log.status === 'delivered'
            ? `Test webhook delivered (HTTP ${log.httpStatus}) in ${log.latencyMs}ms.`
            : log.errorMessage || 'Test webhook delivery failed.',
        data: log,
      };
    }

    case 'retry_webhook_delivery': {
      const deliveryId = String(payload.deliveryId || payload.id || '');
      const prev = store.webhookDeliveries.find((d) => d.id === deliveryId);
      if (!prev) {
        return { ok: false, statusCode: 404, message: 'Delivery record not found.' };
      }
      const target = store.outboundWebhooks.find((w) => w.id === prev.webhookId);
      if (!target) {
        return { ok: false, statusCode: 404, message: 'Original webhook endpoint no longer exists.' };
      }
      const log = await dispatchSingleWebhook(
        target,
        prev.eventType,
        prev.payloadSummary || {}
      );
      target.lastTriggeredAt = log.dispatchedAt;
      target.lastStatus = log.status;
      if (log.status === 'delivered') {
        target.successCount = (target.successCount || 0) + 1;
      } else {
        target.failureCount = (target.failureCount || 0) + 1;
      }
      store.webhookDeliveries = [log, ...store.webhookDeliveries].slice(0, 120);
      await persistOutboundWebhookStateToSupabase(store, contextStore);
      await persistActivityLogToSupabase(
        actor,
        `Retried Webhook Delivery (${log.status.toUpperCase()})`,
        `${target.name} · ${prev.eventType}`,
        'postback',
        contextStore
      );
      return {
        ok: log.status === 'delivered',
        statusCode: log.status === 'delivered' ? 200 : 502,
        message:
          log.status === 'delivered'
            ? `Retry succeeded (HTTP ${log.httpStatus}) in ${log.latencyMs}ms.`
            : log.errorMessage || 'Webhook retry failed.',
        data: log,
      };
    }

    case 'add_ip_whitelist': {
      const ipRecord = (payload.record || payload) as IpWhitelistRecord;
      const ipVal = ipRecord?.ipAddress || '';
      if (!ipVal || !isValidIPv4OrCIDR(ipVal)) {
        return { ok: false, statusCode: 400, message: 'Invalid IPv4 or CIDR notation.' };
      }
      store.ipWhitelist.unshift(ipRecord);
      if (supabase) {
        await supabase.from('ip_whitelist').upsert({
          id: ipRecord.id,
          ip_or_cidr: ipRecord.ipAddress,
          label: ipRecord.description,
          environment: ipRecord.environment,
          status: ipRecord.status,
          record_json: ipRecord,
        });
      }
      await persistActivityLogToSupabase(
        actor,
        'Whitelisted S2S IP/CIDR',
        `${ipRecord.ipAddress} (${ipRecord.description})`,
        'security',
        contextStore
      );
      await safeInvalidateRedisCaches();
      return { ok: true, statusCode: 201, message: 'IP CIDR added to whitelist.', data: ipRecord };
    }

    case 'toggle_ip_status': {
      const id = String(payload.id || '');
      const rule = store.ipWhitelist.find((r) => r.id === id);
      if (!rule) {
        return { ok: false, statusCode: 404, message: 'IP rule not found.' };
      }
      rule.status = rule.status === 'active' ? 'disabled' : 'active';
      if (supabase) {
        await supabase.from('ip_whitelist').upsert({
          id: rule.id,
          ip_or_cidr: rule.ipAddress,
          label: rule.description,
          environment: rule.environment,
          status: rule.status,
          record_json: rule,
        });
      }
      await persistActivityLogToSupabase(
        actor,
        'Toggled IP Whitelist Status',
        id,
        'security',
        contextStore
      );
      await safeInvalidateRedisCaches();
      return { ok: true, statusCode: 200, message: 'IP rule status toggled.', data: rule };
    }

    case 'delete_ip_whitelist': {
      const id = String(payload.id || '');
      store.ipWhitelist = store.ipWhitelist.filter((r) => r.id !== id);
      if (supabase) {
        await supabase.from('ip_whitelist').delete().eq('id', id);
      }
      await persistActivityLogToSupabase(
        actor,
        'Removed IP Whitelist Rule',
        id,
        'security',
        contextStore
      );
      await safeInvalidateRedisCaches();
      return { ok: true, statusCode: 200, message: 'IP rule removed.' };
    }

    case 'add_template': {
      const tpl = (payload.template || payload) as TemplateRecord;
      if (!tpl || !tpl.id) {
        return { ok: false, statusCode: 400, message: 'Invalid template payload.' };
      }
      store.templates.unshift(tpl);
      if (supabase) {
        await upsertRowResilient(supabase, 'templates', {
          id: tpl.id,
          name: tpl.name,
          category: tpl.type || 'Aurora Glass',
          status: tpl.status || 'active',
          fields: tpl.fields,
          record_json: tpl,
          updated_at: new Date().toISOString(),
        });
      }
      await persistActivityLogToSupabase(
        actor,
        'Created Template',
        `${tpl.id} (${tpl.name})`,
        'template',
        contextStore
      );
      await safeInvalidateRedisCaches();
      return { ok: true, statusCode: 201, message: 'Template created.', data: tpl };
    }

    case 'update_template': {
      const id = String(payload.id || '');
      const patch = (payload.patch || {}) as Partial<TemplateRecord>;
      const tpl = store.templates.find((t) => t.id === id);
      if (!tpl) {
        return { ok: false, statusCode: 404, message: 'Template not found.' };
      }
      Object.assign(tpl, patch, {
        updatedAt: new Date().toISOString().slice(0, 10),
      });
      if (supabase) {
        await upsertRowResilient(supabase, 'templates', {
          id: tpl.id,
          name: tpl.name,
          category: tpl.type || 'Aurora Glass',
          status: tpl.status || 'active',
          fields: tpl.fields,
          record_json: tpl,
          updated_at: new Date().toISOString(),
        });
      }
      await persistActivityLogToSupabase(
        actor,
        'Updated Template',
        `${tpl.id} (${tpl.name})`,
        'template',
        contextStore
      );
      await safeInvalidateRedisCaches();
      return { ok: true, statusCode: 200, message: 'Template updated.', data: tpl };
    }

    case 'delete_template': {
      const id = String(payload.id || '');
      store.templates = store.templates.filter((t) => t.id !== id);
      if (supabase) {
        await supabase.from('templates').delete().eq('id', id);
      }
      await persistActivityLogToSupabase(
        actor,
        'Deleted Template',
        id,
        'template',
        contextStore
      );
      await safeInvalidateRedisCaches();
      return { ok: true, statusCode: 200, message: 'Template deleted.' };
    }

    case 'create_api_key':
    case 'register_api_key': {
      const inputRecord = (payload.apiKey || payload.record || payload) as Partial<ApiKeyRecord>;
      const name = String(inputRecord.name || payload.name || '').trim();
      if (!name) {
        return { ok: false, statusCode: 400, message: 'Invalid API key payload: name is required.' };
      }
      const environment: 'live' | 'sandbox' =
        (inputRecord.environment || payload.environment) === 'sandbox' ? 'sandbox' : 'live';
      const scopes: string[] = Array.isArray(inputRecord.scopes)
        ? (inputRecord.scopes as string[])
        : Array.isArray(payload.scopes)
          ? (payload.scopes as string[])
          : ['campaigns:read'];

      const entropyHex = crypto.randomBytes(32).toString('hex');
      const prefix =
        typeof inputRecord.prefix === 'string' && inputRecord.prefix.trim()
          ? inputRecord.prefix.trim()
          : `cx_${environment === 'live' ? 'live' : 'test'}_${entropyHex.slice(0, 4)}`;
      const tailHex = entropyHex.slice(-4);
      const providedSecret =
        typeof payload.rawSecret === 'string' && payload.rawSecret.trim().length >= 16
          ? payload.rawSecret.trim()
          : '';
      const rawSecret = providedSecret || `${prefix}_${entropyHex}`;
      const keyHash = hashApiKeySecret(rawSecret);

      const keyRecord: ApiKeyRecord = {
        id:
          typeof inputRecord.id === 'string' && inputRecord.id.trim()
            ? inputRecord.id.trim()
            : `KEY-${crypto.randomBytes(4).toString('hex').toUpperCase()}`,
        name,
        prefix,
        maskedKey:
          typeof inputRecord.maskedKey === 'string' && inputRecord.maskedKey.trim()
            ? inputRecord.maskedKey.trim()
            : `${prefix}••••••••••••••••••••${tailHex}`,
        environment,
        scopes,
        status: inputRecord.status === 'revoked' ? 'revoked' : 'active',
        createdAt:
          typeof inputRecord.createdAt === 'string' && inputRecord.createdAt.trim()
            ? inputRecord.createdAt.trim()
            : new Date().toISOString().slice(0, 10),
        lastUsed: inputRecord.lastUsed || 'Never',
      };

      store.apiKeys.unshift(keyRecord);
      store.apiKeySecrets.unshift({
        keyId: keyRecord.id,
        keyHash,
        scopes: keyRecord.scopes,
      });

      if (supabase) {
        await supabase.from('api_keys').upsert({
          id: keyRecord.id,
          name: keyRecord.name,
          prefix: keyRecord.prefix,
          masked_key: keyRecord.maskedKey,
          key_hash: keyHash,
          environment: keyRecord.environment,
          scopes: keyRecord.scopes,
          status: keyRecord.status,
          record_json: keyRecord,
        });
      }
      await persistActivityLogToSupabase(
        actor,
        'Generated API Key',
        `${keyRecord.id} (${keyRecord.name})`,
        'api',
        contextStore
      );
      await safeInvalidateRedisCaches();
      return {
        ok: true,
        statusCode: 201,
        message: 'API key provisioned.',
        data: { record: keyRecord, rawSecret },
      };
    }

    case 'revoke_api_key': {
      const id = String(payload.id || '');
      const key = store.apiKeys.find((k) => k.id === id);
      if (!key) {
        return { ok: false, statusCode: 404, message: 'API key not found.' };
      }
      key.status = 'revoked';
      if (supabase) {
        await supabase
          .from('api_keys')
          .update({ status: 'revoked', record_json: key })
          .eq('id', id);
      }
      await persistActivityLogToSupabase(
        actor,
        'Revoked API Key',
        id,
        'api',
        contextStore
      );
      await safeInvalidateRedisCaches();
      return { ok: true, statusCode: 200, message: 'API key revoked.', data: key };
    }

    case 'add_payment':
    case 'create_payment': {
      const payment = (payload.payment || payload.record || payload) as PaymentRecord;
      if (!payment || !payment.id) {
        return { ok: false, statusCode: 400, message: 'Invalid payment payload.' };
      }
      store.payments.unshift(payment);
      if (supabase) {
        await supabase.from('payments').upsert(mapPaymentToRow(payment));
        await persistReportSnapshotToSupabase(
          'payment',
          payment.campaignId || 'GLOBAL',
          payment.id,
          payment as unknown as Record<string, unknown>
        );
      }
      await persistActivityLogToSupabase(
        actor,
        `Queued ${payment.recipientType} Payout`,
        `${payment.id} (${payment.recipientName} · ₹${payment.amountInr})`,
        'earning',
        contextStore
      );
      await safeInvalidateRedisCaches();
      return { ok: true, statusCode: 201, message: 'Payment queued.', data: payment };
    }

    case 'update_payment': {
      const id = String(payload.id || payload.paymentId || '');
      const patch = (payload.patch || payload) as Partial<PaymentRecord>;
      const pay = store.payments.find((p) => p.id === id);
      if (!pay) {
        if (supabase) {
          await supabase
            .from('payments')
            .update({
              status: patch.status,
              execution_mode: patch.executionMode,
              gateway_reference: patch.gatewayReference,
              paid_at: patch.paidDate || null,
            })
            .eq('id', id);
          await safeInvalidateRedisCaches();
          return { ok: true, statusCode: 200, message: 'Payment updated.', data: patch };
        }
        return { ok: false, statusCode: 404, message: 'Payment record not found.' };
      }
      Object.assign(pay, patch);
      if (supabase) {
        await supabase.from('payments').upsert(mapPaymentToRow(pay));
      }
      await persistActivityLogToSupabase(
        actor,
        `Payment Status -> ${pay.status}`,
        pay.id,
        'earning',
        contextStore
      );
      await safeInvalidateRedisCaches();
      return { ok: true, statusCode: 200, message: 'Payment updated.', data: pay };
    }

    case 'add_billing': {
      const billing = (payload.billing || payload.record || payload) as BillingTransactionRecord;
      if (!billing || !billing.id) {
        return { ok: false, statusCode: 400, message: 'Invalid billing record.' };
      }
      store.billings.unshift(billing);
      if (supabase) {
        await supabase.from('advertiser_billings').upsert(mapBillingToRow(billing));
      }
      await persistActivityLogToSupabase(
        actor,
        'Recorded Advertiser Billing',
        `${billing.id} (${billing.invoiceNumber})`,
        'earning',
        contextStore
      );
      await safeInvalidateRedisCaches();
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
      if (supabase) {
        await supabase.from('advertiser_billings').upsert(mapBillingToRow(bill));
      }
      await persistActivityLogToSupabase(
        actor,
        `Billing Status -> ${status}`,
        id,
        'earning',
        contextStore
      );
      await safeInvalidateRedisCaches();
      return { ok: true, statusCode: 200, message: 'Billing updated.', data: bill };
    }

    case 'update_settings': {
      const patch = (payload.patch || payload) as Partial<BackendSystemSettings>;
      store.settings = { ...store.settings, ...patch };
      if (supabase) {
        await supabase.from('system_settings').upsert({
          id: 'global',
          default_currency: store.settings.defaultCurrency,
          exchange_rates: store.settings.exchangeRates,
          record_json: store.settings,
          updated_at: new Date().toISOString(),
        });
      }
      await persistActivityLogToSupabase(
        actor,
        'Updated System Settings',
        'Core System Config',
        'security',
        contextStore
      );
      await safeInvalidateRedisCaches();
      return { ok: true, statusCode: 200, message: 'System settings saved.', data: store.settings };
    }

    case 'record_tracker_open': {
      const ev = (payload.event || payload) as UniversalTrackerOpenEvent;
      if (ev && ev.id) {
        const exists = store.trackerOpenEvents.some((item) => item.id === ev.id);
        if (!exists) {
          store.trackerOpenEvents.unshift(ev);
          if (supabase) {
            await supabase.from('tracker_open_events').upsert({
              id: ev.id,
              event_type: ev.eventType,
              visitor_fingerprint: ev.visitorFingerprint,
              campaign_id: ev.campaignId,
              offer_id: ev.offerId,
              device: ev.device,
              os: ev.os,
              is_bot_filtered: ev.isBotFiltered,
              is_duplicate_within_window: ev.isDuplicateWithinWindow,
              record_json: ev,
              opened_at: ev.timestamp,
            });
          }
          await safeInvalidateRedisCaches();
        }
        return { ok: true, statusCode: 201, message: 'Tracker open event synced.', data: ev };
      }
      return { ok: false, statusCode: 400, message: 'Invalid tracker open event.' };
    }

    case 'clear_database_records': {
      const ALLOWED_CLEAR_CATEGORIES = new Set<DatabaseClearCategory>([
        'postback',
        'submission',
        'conversion',
        'authentication',
        'payment_revenue',
      ]);
      const rawCategories = Array.isArray(payload.categories)
        ? (payload.categories as string[])
        : [];
      const categories = Array.from(
        new Set(
          rawCategories
            .map((c) => String(c || '').trim().toLowerCase() as DatabaseClearCategory)
            .filter((c) => ALLOWED_CLEAR_CATEGORIES.has(c))
        )
      );

      if (categories.length === 0) {
        return {
          ok: false,
          statusCode: 400,
          message: 'Select at least one valid database category to clear.',
        };
      }

      const clearedCounts: Record<string, number> = {};

      if (categories.includes('postback')) {
        clearedCounts.postback =
          store.trackingTelemetryLogs.length +
          (store.webhookDeliveries?.length || 0);
        store.trackingTelemetryLogs = [];
        store.totalProcessedEvents = 0;
        store.webhookDeliveries = [];
        store.activityLogs = store.activityLogs.filter(
          (a) => a.category !== 'postback'
        );
        if (supabase) {
          await Promise.allSettled([
            supabase.from('tracking_telemetry_logs').delete().not('id', 'is', null),
            supabase.from('activity_logs').delete().eq('category', 'postback'),
          ]);
          await persistOutboundWebhookStateToSupabase(store, contextStore);
        }
      }

      if (categories.includes('submission')) {
        clearedCounts.submission =
          store.submissions.length + store.clicks.length;
        store.submissions = [];
        store.clicks = [];
        store.trackerOpenEvents = [];
        if (!categories.includes('conversion')) {
          for (const conv of store.conversions) {
            conv.submissionId = undefined;
          }
        }
        if (supabase) {
          // Null out conversions.submission_id before deleting submissions so FK constraints never block deletion
          if (!categories.includes('conversion')) {
            await supabase
              .from('conversions')
              .update({ submission_id: null })
              .not('submission_id', 'is', null);
          }
          await Promise.allSettled([
            supabase.from('submissions').delete().not('id', 'is', null),
            supabase.from('clicks').delete().not('id', 'is', null),
            supabase.from('tracker_open_events').delete().not('id', 'is', null),
            supabase
              .from('reports_snapshots')
              .delete()
              .in('report_type', ['submission', 'click']),
          ]);
        }
      }

      if (categories.includes('conversion')) {
        clearedCounts.conversion = store.conversions.length;
        store.conversions = [];
        const resetSubs: SubmissionRecord[] = [];
        for (const sub of store.submissions) {
          if (sub.status === 'verified') {
            sub.status = 'pending';
            resetSubs.push(sub);
          }
        }
        const resetRefs: ReferralRecord[] = [];
        for (const ref of store.referrals) {
          if (ref.conversionCompleted || ref.status === 'approved') {
            ref.conversionCompleted = false;
            if (ref.status === 'approved') ref.status = 'pending';
            resetRefs.push(ref);
          }
        }
        const resetTrackers: TrackerRecord[] = [];
        for (const trk of store.trackers) {
          if (trk.conversions !== 0 || trk.trackedPayoutInr !== 0) {
            trk.conversions = 0;
            trk.trackedPayoutInr = 0;
            resetTrackers.push(trk);
          }
        }
        if (supabase) {
          await Promise.allSettled([
            supabase.from('conversions').delete().not('id', 'is', null),
            supabase
              .from('reports_snapshots')
              .delete()
              .eq('report_type', 'conversion'),
          ]);
          await Promise.all([
            upsertRowsBatchResilient(
              supabase,
              'submissions',
              resetSubs.map((sub) => mapSubmissionToRow(sub)),
              { onConflict: 'id' }
            ),
            upsertRowsBatchResilient(
              supabase,
              'referrals',
              resetRefs.map((ref) => mapReferralToRow(ref)),
              { onConflict: 'id' }
            ),
            upsertRowsBatchResilient(
              supabase,
              'trackers',
              resetTrackers.map((trk) => mapTrackerToRow(trk)),
              { onConflict: 'id' }
            ),
          ]);
        }
      }

      if (categories.includes('authentication')) {
        const clearedRedisAuthCount = await clearAuthTelemetryInRedis();
        clearedCounts.authentication =
          store.activityLogs.filter((a) => a.category === 'security').length +
          clearedRedisAuthCount;
        store.activityLogs = store.activityLogs.filter(
          (a) => a.category !== 'security'
        );
        if (supabase) {
          await Promise.allSettled([
            // Clears auth telemetry/audit tables while preserving admins & admin_profiles accounts
            supabase.from('admin_login_attempts').delete().not('id', 'is', null),
            supabase.from('admin_audit_logs').delete().not('id', 'is', null),
            supabase.from('biometric_audit_logs').delete().not('id', 'is', null),
            supabase.from('activity_logs').delete().eq('category', 'security'),
          ]);
        }
      }

      if (categories.includes('payment_revenue')) {
        clearedCounts.payment_revenue =
          store.payments.length + store.billings.length;
        store.payments = [];
        store.billings = [];
        if (supabase) {
          await Promise.allSettled([
            supabase.from('payments').delete().not('id', 'is', null),
            supabase.from('advertiser_billings').delete().not('id', 'is', null),
            supabase
              .from('reports_snapshots')
              .delete()
              .eq('report_type', 'payment'),
          ]);
        }
      }

      // Reconcile campaign totals after clearing submissions or conversions
      if (
        categories.includes('submission') ||
        categories.includes('conversion')
      ) {
        store.campaigns = reconcileCampaignMetricsFromLedger(
          store.campaigns,
          store.submissions,
          store.conversions,
          store.settings.exchangeRates
        );
        if (supabase && store.campaigns.length > 0) {
          await upsertRowsBatchResilient(
            supabase,
            'campaigns',
            store.campaigns.map((camp) => mapCampaignToRow(camp)),
            { onConflict: 'id' }
          );
        }
      }

      await persistActivityLogToSupabase(
        actor,
        `Cleared Database Records (${categories.join(', ')})`,
        categories.join(', '),
        'security',
        contextStore
      );
      await safeInvalidateRedisCaches();

      return {
        ok: true,
        statusCode: 200,
        message: `Cleared database records for: ${categories.join(', ')}.`,
        data: { categories, clearedCounts },
      };
    }

    case 'reset_store': {
      const fresh = createEmptyBackendStore();
      Object.assign(store, fresh);
      if (contextStore) {
        Object.assign(contextStore, fresh);
      }
      await safeInvalidateRedisCaches();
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

export function getCampaignUnitPayoutSummary(
  campaign: CampaignRecord,
  rates: ExchangeRateTable = DEFAULT_EXCHANGE_RATES_TO_INR
) {
  return {
    unitPayoutInr: getCampaignUnitPayoutInINR(campaign, rates),
    advertiserPayoutInr: getCampaignAdvertiserPayoutInINR(campaign, rates),
    referralPayoutInr: getCampaignEffectiveReferralPayoutInINR(campaign, rates)
      .amountInr,
  };
}
