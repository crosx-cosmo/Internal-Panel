import {
  DEFAULT_ADVANCED_OPTIONS,
  buildPaymentIdempotencyKey,
  type CampaignRecord,
  type SupportedCurrency,
  type ReferralRecord,
  type TrackerRecord,
  type PaymentRecord,
  type BillingTransactionRecord,
  type UniversalTrackerOpenEvent,
  type TrackingMethod,
  type ConversionTrackingStatus,
} from './crosx-logic';

export interface SubmissionRecord {
  id: string;
  campaignId: string;
  offerId: string;
  campaignName: string;
  clickId: string;
  source: string;
  subId: string;
  subIds?: {
    x1?: string;
    x2?: string;
  };
  leadEmail: string;
  userData: Record<string, string | number | boolean>;
  referralId: string | null;
  referrerName?: string | null;
  referralStatus: 'approved' | 'pending' | 'rejected' | 'none';
  templateId: string;
  templateName: string;
  os: string;
  country: string;
  device: 'Mobile' | 'Desktop' | 'Tablet';
  ipAddress: string;
  status: 'verified' | 'pending' | 'rejected';
  payloadSummary: string;
  timestamp: string;
}

export interface ClickRecord {
  id: string;
  clickId: string;
  campaignId: string;
  offerId?: string;
  campaignName: string;
  source: string;
  subId: string;
  os: string;
  country: string;
  device: 'Mobile' | 'Desktop' | 'Tablet';
  ipAddress: string;
  redirectLatencyMs?: number;
  latencyMs?: number;
  unique?: boolean;
  status?: 'unique' | 'duplicate' | 'filtered';
  timestamp: string;
}

export interface ConversionRecord {
  id: string;
  conversionId: string;
  submissionId?: string;
  clickId: string;
  campaignId: string;
  offerId: string;
  /** Client-provided Offer ID received from advertiser postback (&offer_id={offer_id}), distinct from internal campaignId */
  clientOfferId?: string;
  campaignName: string;
  source: string;
  subId?: string;
  txnId?: string;
  signature?: string;
  deviceId?: string;
  gaid?: string;
  eventType: string;
  /** True when the event matches the campaign's configured payableEventId; false for intermediate non-payable events like install */
  isPayableEvent?: boolean;
  /** Payout amount in sourceCurrency (or INR when sourceCurrency === 'INR') */
  payout: number;
  /** Revenue amount in sourceCurrency (or INR when sourceCurrency === 'INR') */
  revenue: number;
  sourceCurrency: SupportedCurrency;
  exchangeRateToInr: number;
  status: 'approved' | 'pending' | 'rejected' | 'chargeback';
  postbackFired: boolean;
  trackingMethod?: TrackingMethod;
  trackingStatus: ConversionTrackingStatus;
  ipAddress: string;
  timestamp: string;
}

export type DatabaseClearCategory =
  | 'postback'
  | 'submission'
  | 'conversion'
  | 'authentication'
  | 'payment_revenue';

export interface MethodIngestionAdapterConfig {
  method: TrackingMethod;
  enabled: boolean;
  endpointPath: string;
  httpVerb: 'GET' | 'POST';
  authScheme:
    | 'HMAC-SHA256'
    | 'Bearer Token'
    | 'Origin CORS + Consent'
    | 'Signed Query'
    | 'Promo Code Verification';
  description: string;
}

export interface GlobalPostbackConfig {
  enabled: boolean;
  endpointId: string;
  canonicalIngestUrl: string;
  url: string;
  method: 'GET' | 'POST';
  timeoutMs: number;
  retryAttempts: number;
  methodAdapters: MethodIngestionAdapterConfig[];
  parameters: {
    key: string;
    macro: string;
    enabled: boolean;
  }[];
  eventMapping: {
    onClick: boolean;
    onSubmission: boolean;
    onConversionApproved: boolean;
    onConversionRejected: boolean;
  };
  ipWhitelistEnforced?: boolean;
  lastVerifiedAt: string;
}

export interface IpWhitelistRecord {
  id: string;
  ipAddress: string;
  description: string;
  environment: 'Production' | 'Staging' | 'Partner Relay';
  status: 'active' | 'disabled';
  addedDate: string;
}

export interface TemplateField {
  id: string;
  key: string;
  label: string;
  type: 'text' | 'email' | 'phone' | 'number' | 'select' | 'checkbox';
  required: boolean;
  placeholder: string;
}

export interface TemplateRecord {
  id: string;
  name: string;
  type:
    | 'Aurora Glass'
    | 'Editorial Studio'
    | 'Cobalt FinTech'
    | 'Obsidian Neon'
    | 'Lead Capture'
    | 'Postback Schema'
    | 'Offer Wall'
    | 'Attribution Pixel';
  status: 'active' | 'draft' | 'archived';
  usageCount: number;
  updatedAt: string;
  fields: TemplateField[];
}

export interface ApiKeyRecord {
  id: string;
  name: string;
  prefix: string;
  maskedKey: string;
  environment: 'live' | 'sandbox';
  scopes: string[];
  status: 'active' | 'revoked';
  createdAt: string;
  lastUsed: string;
}

export interface ActivityLogItem {
  id: string;
  actor: string;
  action: string;
  target: string;
  category: 'campaign' | 'postback' | 'security' | 'template' | 'api' | 'earning';
  timestamp: string;
}

// Re-export helpers so existing modules that import them continue to work cleanly
export { DEFAULT_ADVANCED_OPTIONS, buildPaymentIdempotencyKey };

/**
 * Clean production initial datasets (zero hardcoded mock records).
 * All operational state is managed and persisted by the backend tracking engine and Supabase PostgreSQL.
 */
export const INITIAL_CAMPAIGNS: CampaignRecord[] = [];

export const INITIAL_SUBMISSIONS: SubmissionRecord[] = [];

export const INITIAL_CLICKS: ClickRecord[] = [];

export const INITIAL_CONVERSIONS: ConversionRecord[] = [];

export const DEFAULT_PRODUCTION_DOMAIN = 'https://crosmo.crosx.in';

export const INITIAL_POSTBACK_CONFIG: GlobalPostbackConfig = {
  enabled: true,
  endpointId: 'EP-MASTER-V2',
  canonicalIngestUrl: 'https://crosmo.crosx.in/api/tracking/engine',
  url: 'https://crosmo.crosx.in/api/tracking/engine?click_id={click_id}&sub_id={sub1}&offer_id={offer_id}&event={event}&payout={payout}&txn_id={txn_id}&source={source}&device_id={device_id}&gaid={gaid}&ip={ip}&timestamp={timestamp}',
  method: 'POST',
  timeoutMs: 3500,
  retryAttempts: 3,
  methodAdapters: [
    {
      method: 'S2S',
      enabled: true,
      endpointPath: 'https://crosmo.crosx.in/api/tracking/engine?protocol=S2S',
      httpVerb: 'POST',
      authScheme: 'HMAC-SHA256',
      description:
        'Authenticated server-to-server postback adapter on crosmo.crosx.in with idempotent tx_id protection.',
    },
    {
      method: 'GET',
      enabled: true,
      endpointPath: 'https://crosmo.crosx.in/api/tracking/engine?protocol=GET',
      httpVerb: 'GET',
      authScheme: 'Signed Query',
      description:
        'Deterministic HTTP GET query-parameter callback adapter on crosmo.crosx.in with parameter validation and click deduplication.',
    },
    {
      method: 'Browser Pixel',
      enabled: true,
      endpointPath: 'https://crosmo.crosx.in/api/tracking/engine?action=pixel',
      httpVerb: 'GET',
      authScheme: 'Origin CORS + Consent',
      description:
        'First-party browser conversion pixel adapter on crosmo.crosx.in with CORS allowlist and DPDP consent enforcement (zero client secrets).',
    },
    {
      method: 'CRM',
      enabled: true,
      endpointPath: 'https://crosmo.crosx.in/api/tracking/engine?protocol=CRM',
      httpVerb: 'POST',
      authScheme: 'Bearer Token',
      description:
        'Downstream CRM stage-transition webhook adapter on crosmo.crosx.in normalizing qualified leads into shared attribution events.',
    },
    {
      method: 'Offer Code',
      enabled: true,
      endpointPath: 'https://crosmo.crosx.in/api/tracking/engine?protocol=Offer+Code',
      httpVerb: 'POST',
      authScheme: 'Promo Code Verification',
      description:
        'Cookieless promo/offer code adapter on crosmo.crosx.in resolving Offer ID and publisher attribution rules.',
    },
  ],
  parameters: [
    { key: 'click_id', macro: '{click_id}', enabled: true },
    { key: 'sub_id', macro: '{sub1}', enabled: true },
    { key: 'offer_id', macro: '{offer_id}', enabled: true },
    { key: 'event', macro: '{event}', enabled: true },
    { key: 'payout', macro: '{payout}', enabled: true },
    { key: 'txn_id', macro: '{txn_id}', enabled: true },
    { key: 'source', macro: '{source}', enabled: true },
    { key: 'device_id', macro: '{device_id}', enabled: true },
    { key: 'gaid', macro: '{gaid}', enabled: true },
    { key: 'ip', macro: '{ip}', enabled: true },
    { key: 'timestamp', macro: '{timestamp}', enabled: true },
  ],
  eventMapping: {
    onClick: false,
    onSubmission: true,
    onConversionApproved: true,
    onConversionRejected: true,
  },
  lastVerifiedAt: new Date().toISOString(),
};

export const INITIAL_IP_WHITELIST: IpWhitelistRecord[] = [];

export const INITIAL_TEMPLATES: TemplateRecord[] = [];

export const INITIAL_API_KEYS: ApiKeyRecord[] = [];

export const INITIAL_ACTIVITY_LOGS: ActivityLogItem[] = [];

export const INITIAL_REFERRALS: ReferralRecord[] = [];

export const INITIAL_TRACKERS: TrackerRecord[] = [];

export const INITIAL_PAYMENTS: PaymentRecord[] = [];

export const INITIAL_BILLINGS: BillingTransactionRecord[] = [];

export const INITIAL_TRACKER_OPEN_EVENTS: UniversalTrackerOpenEvent[] = [];
