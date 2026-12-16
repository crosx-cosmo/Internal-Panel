export type SupportedCurrency = 'INR' | 'USD' | 'EUR' | 'GBP';

export type TrackingMethod = 'S2S' | 'GET' | 'Browser Pixel' | 'CRM' | 'Offer Code';

export interface ExchangeRateTable {
  INR: number;
  USD: number;
  EUR: number;
  GBP: number;
  [key: string]: number | undefined;
}

/**
 * Explicit reference exchange rates to Indian Rupees (INR).
 * Used for deterministic, auditable conversion of foreign-denominated contracts
 * without silently relabeling USD/EUR figures as INR.
 */
export const DEFAULT_EXCHANGE_RATES_TO_INR: ExchangeRateTable = {
  INR: 1,
  USD: 84.0,
  EUR: 91.5,
  GBP: 108.5,
};

/**
 * Decimal-safe rounding to 2 decimal places (paise precision) to prevent IEEE-754 floating-point drift.
 */
export function roundPaise(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export interface CurrencyConversionResult {
  amountInInr: number;
  sourceAmount: number;
  sourceCurrency: string;
  exchangeRateUsed: number | null;
  flaggedUnverified: boolean;
}

/**
 * Converts a monetary amount from its source currency into INR using explicit exchange rates.
 * Never relabels foreign amounts without multiplying by the verified rate.
 * Flags records whose currency is missing from the rate table.
 */
export function convertToINR(
  sourceAmount: number,
  sourceCurrency: string = 'INR',
  rates: Record<string, number | undefined> = DEFAULT_EXCHANGE_RATES_TO_INR
): CurrencyConversionResult {
  const normalizedCurrency = sourceCurrency.trim().toUpperCase();
  const rate = rates[normalizedCurrency];

  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate <= 0) {
    return {
      amountInInr: roundPaise(sourceAmount),
      sourceAmount: roundPaise(sourceAmount),
      sourceCurrency: normalizedCurrency,
      exchangeRateUsed: null,
      flaggedUnverified: true,
    };
  }

  return {
    amountInInr: roundPaise(sourceAmount * rate),
    sourceAmount: roundPaise(sourceAmount),
    sourceCurrency: normalizedCurrency,
    exchangeRateUsed: rate,
    flaggedUnverified: false,
  };
}

const INR_FORMATTER_CACHE = new Map<string, Intl.NumberFormat>();
const COMPACT_NUMBER_FORMATTER = new Intl.NumberFormat('en-IN');

function getCachedInrFormatter(minFrac: number, maxFrac: number): Intl.NumberFormat {
  const key = `${minFrac}:${maxFrac}`;
  let fmt = INR_FORMATTER_CACHE.get(key);
  if (!fmt) {
    fmt = new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      minimumFractionDigits: minFrac,
      maximumFractionDigits: maxFrac,
    });
    INR_FORMATTER_CACHE.set(key, fmt);
  }
  return fmt;
}

/**
 * Centralized INR currency formatter using cached Indian number grouping (en-IN) and ₹ symbol.
 */
export function formatINR(
  amountInInr: number,
  options?: { minimumFractionDigits?: number; maximumFractionDigits?: number }
): string {
  const safeVal = roundPaise(amountInInr);
  const hasPaise = Math.abs(safeVal % 1) > 0.001;
  const minFrac = options?.minimumFractionDigits ?? (hasPaise ? 2 : 0);
  const maxFrac = options?.maximumFractionDigits ?? 2;
  return getCachedInrFormatter(minFrac, maxFrac).format(safeVal);
}

/**
 * Formats an amount denominated in `sourceCurrency` into standardized INR (`₹`),
 * performing explicit conversion first if `sourceCurrency` is not already `INR`.
 */
export function formatCurrency(
  amount: number,
  sourceCurrency: string = 'INR',
  rates: Record<string, number | undefined> = DEFAULT_EXCHANGE_RATES_TO_INR
): string {
  const converted = convertToINR(amount, sourceCurrency, rates);
  if (converted.flaggedUnverified) {
    return `${formatINR(converted.amountInInr)} [Unverified ${converted.sourceCurrency}]`;
  }
  return formatINR(converted.amountInInr);
}

/**
 * Formats large INR values for compact chart axes (e.g., ₹1.2L, ₹45k, ₹2.4Cr).
 */
export function formatCompactINR(amountInInr: number): string {
  const abs = Math.abs(amountInInr);
  if (abs >= 10000000) {
    return `₹${roundPaise(amountInInr / 10000000)}Cr`;
  }
  if (abs >= 100000) {
    return `₹${roundPaise(amountInInr / 100000)}L`;
  }
  if (abs >= 1000) {
    return `₹${Math.round(amountInInr / 1000)}k`;
  }
  return `₹${Math.round(amountInInr)}`;
}

export function formatCompactNumber(num: number): string {
  return COMPACT_NUMBER_FORMATTER.format(num);
}

export interface ProfitMarginCalculation {
  /** ((Advertiser Payout - User Payout) / Advertiser Payout) * 100 */
  grossMarginPercent: number | null;
  /** ((Advertiser Payout - User Payout - Referral Payout) / Advertiser Payout) * 100 */
  netMarginPercent: number | null;
  grossProfitInr: number;
  netProfitInr: number;
  isZeroAdvertiser: boolean;
  isNegativeGross: boolean;
  isNegativeNet: boolean;
}

/**
 * Shared documented calculation utility for Campaign Wizard V2 Step 04.
 * Calculates both Gross Profit Margin (%) and Net Profit Margin (%) (accounting for Referral Payout).
 * Handles zero advertiser payout safely without dividing by zero, and never clamps negative margins.
 */
export function calculateProfitMargins(
  advertiserPayoutInr: number,
  userPayoutInr: number,
  referralPayoutInr: number = 0
): ProfitMarginCalculation {
  const adv = roundPaise(Number(advertiserPayoutInr) || 0);
  const usr = roundPaise(Number(userPayoutInr) || 0);
  const ref = roundPaise(Number(referralPayoutInr) || 0);

  const grossProfitInr = roundPaise(adv - usr);
  const netProfitInr = roundPaise(adv - usr - ref);

  if (adv <= 0) {
    return {
      grossMarginPercent: null,
      netMarginPercent: null,
      grossProfitInr,
      netProfitInr,
      isZeroAdvertiser: true,
      isNegativeGross: grossProfitInr < 0,
      isNegativeNet: netProfitInr < 0,
    };
  }

  const grossMarginPercent = roundPaise(((adv - usr) / adv) * 100);
  const netMarginPercent = roundPaise(((adv - usr - ref) / adv) * 100);

  return {
    grossMarginPercent,
    netMarginPercent,
    grossProfitInr,
    netProfitInr,
    isZeroAdvertiser: false,
    isNegativeGross: grossMarginPercent < 0,
    isNegativeNet: netMarginPercent < 0,
  };
}

export interface MacroTokenDefinition {
  token: string;
  syntax: string;
  label: string;
  category: 'core' | 'sub_id';
  description: string;
  serverResolved?: boolean;
}

/**
 * Organized Macro Token Library for Campaign Wizard V2 Step 02.
 * Clearly distinguishes primary Sub ID "x" from secondary "x1" through "x10".
 */
export const MACRO_TOKEN_LIBRARY: MacroTokenDefinition[] = [
  {
    token: 'c',
    syntax: '{c}',
    label: 'Click ID',
    category: 'core',
    description: 'Unique CrosX click attribution identifier generated at redirect',
  },
  {
    token: 'x',
    syntax: '{x}',
    label: 'Primary Sub ID',
    category: 'core',
    description: 'Primary publisher sub-affiliate / placement tracking ID (distinct from x1–x10)',
  },
  {
    token: 'offer_id',
    syntax: '{offer_id}',
    label: 'Offer ID',
    category: 'core',
    description: 'Unique campaign Offer ID configured in Step 01',
  },
  {
    token: 'payout',
    syntax: '{payout}',
    label: 'Payout Amount (INR)',
    category: 'core',
    description: 'Configured campaign payout value resolved from server ledger contract',
    serverResolved: true,
  },
  {
    token: 'ip',
    syntax: '{ip}',
    label: 'Request IP',
    category: 'core',
    description: 'Client IP resolved from trusted server-side request context',
    serverResolved: true,
  },
  {
    token: 'timestamp',
    syntax: '{timestamp}',
    label: 'Event Timestamp',
    category: 'core',
    description: 'UTC ISO-8601 or Unix epoch timestamp of the conversion event',
    serverResolved: true,
  },
  {
    token: 'event',
    syntax: '{event}',
    label: 'Conversion Event Name',
    category: 'core',
    description: 'Verified conversion event identifier (e.g. kyc_approved)',
  },
  ...Array.from({ length: 10 }, (_, idx) => {
    const num = idx + 1;
    return {
      token: `x${num}`,
      syntax: `{x${num}}`,
      label: `Sub ID ${num}`,
      category: 'sub_id' as const,
      description: `Auxiliary publisher parameter slot Sub ID ${num} (x${num})`,
    };
  }),
];

export function buildExampleTrackingUrl(
  method: TrackingMethod,
  offerId: string,
  baseDomain: string = 'https://crosmo.crosx.in'
): string {
  const cleanOffer = (offerId || 'OFR-9001').trim();
  const cleanBase = baseDomain.replace(/\/+$/, '');
  switch (method) {
    case 'S2S':
      return `${cleanBase}/api/tracking/engine?action=click&protocol=S2S&offer_id=${encodeURIComponent(cleanOffer)}&c={c}&x={x}&x1={x1}&event={event}`;
    case 'GET':
      return `${cleanBase}/api/tracking/engine?action=click&protocol=GET&offer_id=${encodeURIComponent(cleanOffer)}&c={c}&x={x}&timestamp={timestamp}`;
    case 'Browser Pixel':
      return `${cleanBase}/api/tracking/engine?action=pixel&offer_id=${encodeURIComponent(cleanOffer)}&c={c}&event={event}&timestamp={timestamp}`;
    case 'CRM':
      return `${cleanBase}/api/tracking/engine?action=postback&protocol=CRM&offer_id=${encodeURIComponent(cleanOffer)}&c={c}&x={x}&event={event}`;
    case 'Offer Code':
      return `${cleanBase}/api/tracking/engine?action=postback&protocol=Offer+Code&offer_id=${encodeURIComponent(cleanOffer)}&code={x}&c={c}&event={event}`;
  }
}

export interface CampaignLogoAsset {
  fileName: string;
  mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
  sizeBytes: number;
  storagePath: string;
  dataUrl: string;
  uploadedAt: string;
}

export interface CampaignConversionEvent {
  id: string;
  name: string;
  identifier: string;
  description: string;
  active: boolean;
  payoutMappingInr?: number;
  isProtectedHistorical?: boolean;
}

export interface CampaignEventAlert {
  id: string;
  eventIdentifier: string;
  triggerCondition:
    | 'repeated_tracking_failures'
    | 'low_conversion_volume'
    | 'rejected_events_spike'
    | 'cap_reached_threshold';
  thresholdValue: string;
  severity: 'info' | 'warning' | 'critical';
  channel: 'webhook_relay' | 'slack_ops' | 'email_digest';
  enabled: boolean;
}

export interface CustomPayoutOverrideRule {
  id: string;
  eventIdentifier: string;
  advertiserPayoutInr: number;
  userPayoutInr: number;
  referralPayoutInr: number;
  updatedAt: string;
}

export interface CampaignAdvancedOptions {
  /** Configuration/status flag; never forges production client IPs */
  ipSpoofingConfigEnabled: boolean;
  /** Controlled sandbox-only synthetic IP test mode */
  ipSimulationTestMode: boolean;
  syntheticTestIp: string;
  /** Referral Features configuration */
  referralFeaturesEnabled: boolean;
  referralEligibilityRule: 'all_verified_users' | 'tier1_partners_only' | 'kyc_completed_only';
  referralAttributionModel: 'first_referrer' | 'last_referrer';
  referralLinkedEventId: string;
  /** Custom Payout rules */
  customPayoutEnabled: boolean;
  customPayoutOverrides: CustomPayoutOverrideRule[];
  /** Payable Events additional verification rules */
  enforceServerSideEventSignature: boolean;
  requireIdempotencyKeyOnPayableEvent: boolean;
  /** Shelf Referral — configuration-only toggle (pending specification) */
  shelfReferralEnabled: boolean;
  /** Same UPI ID validation policy */
  sameUpiIdEnabled: boolean;
  sameUpiPolicyAction: 'manual_fraud_review' | 'restrict_payout_until_kyc' | 'audit_log_only';
}

export const DEFAULT_ADVANCED_OPTIONS: CampaignAdvancedOptions = {
  ipSpoofingConfigEnabled: false,
  ipSimulationTestMode: false,
  syntheticTestIp: '198.51.100.42',
  referralFeaturesEnabled: false,
  referralEligibilityRule: 'all_verified_users',
  referralAttributionModel: 'first_referrer',
  referralLinkedEventId: 'kyc_approved',
  customPayoutEnabled: false,
  customPayoutOverrides: [],
  enforceServerSideEventSignature: true,
  requireIdempotencyKeyOnPayableEvent: true,
  shelfReferralEnabled: false,
  sameUpiIdEnabled: true,
  sameUpiPolicyAction: 'manual_fraud_review',
};

export interface CampaignRecord {
  id: string;
  offerId: string;
  name: string;
  brand: string;
  category: string;
  description: string;
  /** Optional ordered step-by-step instructions displayed on Submission, Referral, and Tracker pages */
  processSteps?: string[];
  /** Optional custom warning/compliance notice rendered directly beneath the process steps */
  warningNotice?: string;
  status: 'active' | 'paused' | 'draft' | 'completed';
  startDate: string;
  endDate: string;
  totalCap: number;
  unlimitedCap?: boolean;
  logoAsset?: CampaignLogoAsset | null;
  trackingMethod: TrackingMethod;
  trackingUrl: string;
  clickTrackingEnabled: boolean;
  conversionTrackingEnabled: boolean;
  attributionWindowDays: number;
  attributionModel: 'last_touch' | 'first_touch' | 'linear' | 'time_decay';
  postbackOverrideUrl?: string;
  conversionEvents: CampaignConversionEvent[];
  eventAlerts: CampaignEventAlert[];
  templateId: string;
  /** Free-text payout model identifier (e.g. CPA, CPL, CPI, CPS, Revenue Share, Hybrid, Custom) */
  payoutType: string;
  /** Advertiser payout per payable event (in source `currency`) */
  advertiserPayout: number;
  /** Publisher/User payout per payable event (in source `currency`) */
  payoutAmount: number;
  /** Referral commission per payable event (in source `currency`) */
  referralPayout: number;
  /** Source contractual currency ('INR' default, or 'USD'/'EUR'/'GBP' with explicit conversion) */
  currency: SupportedCurrency;
  /** Explicit exchange rate snapshot to INR at contract creation/update */
  exchangeRateToInr: number;
  /** Mandatory payable event identifier from Step 02 */
  payableEventId: string;
  /** Optional Lead Event identifier from Step 02 counted toward Dashboard Total Leads (never inflates Revenue) */
  leadEventId?: string;
  conversionCondition: string;
  /** Legacy compatibility alias for totalCap */
  dailyCap: number;
  advancedOptions: CampaignAdvancedOptions;
  clicks: number;
  conversions: number;
  /** Source gross revenue in `currency` */
  revenue: number;
  /** Source total partner payout in `currency` */
  payoutTotal: number;
  createdAt: string;
}

function getSecureUint32(): number {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.getRandomValues === 'function'
  ) {
    const arr = new Uint32Array(1);
    globalThis.crypto.getRandomValues(arr);
    return arr[0];
  }
  return ((Date.now() ^ Math.floor(performance.now() * 1000)) >>> 0);
}

export function generateUniqueOfferId(
  existingOfferIds: string[],
  prefix: string = 'OFR'
): string {
  const normalizedSet = new Set(existingOfferIds.map((id) => id.trim().toUpperCase()));
  for (let attempt = 0; attempt < 500; attempt++) {
    const candidate = `${prefix}-${1000 + (getSecureUint32() % 9000)}`;
    if (!normalizedSet.has(candidate.toUpperCase())) {
      return candidate;
    }
  }
  return `${prefix}-${Date.now().toString().slice(-6)}`;
}

export function isOfferIdUnique(
  offerId: string,
  campaigns: Pick<CampaignRecord, 'id' | 'offerId'>[],
  excludeCampaignId?: string
): boolean {
  const target = offerId.trim().toUpperCase();
  if (!target) return false;
  return !campaigns.some(
    (c) =>
      c.id !== excludeCampaignId &&
      (c.offerId || '').trim().toUpperCase() === target
  );
}

export function getCampaignRevenueInINR(
  campaign: CampaignRecord,
  rates: Record<string, number | undefined> = DEFAULT_EXCHANGE_RATES_TO_INR
): number {
  const effectiveRates = {
    ...rates,
    [campaign.currency]: campaign.exchangeRateToInr || rates[campaign.currency] || 1,
  };
  return convertToINR(campaign.revenue, campaign.currency, effectiveRates).amountInInr;
}

export function getCampaignPayoutTotalInINR(
  campaign: CampaignRecord,
  rates: Record<string, number | undefined> = DEFAULT_EXCHANGE_RATES_TO_INR
): number {
  const effectiveRates = {
    ...rates,
    [campaign.currency]: campaign.exchangeRateToInr || rates[campaign.currency] || 1,
  };
  return convertToINR(campaign.payoutTotal, campaign.currency, effectiveRates).amountInInr;
}

export function getCampaignUnitPayoutInINR(
  campaign: CampaignRecord,
  rates: Record<string, number | undefined> = DEFAULT_EXCHANGE_RATES_TO_INR
): number {
  const effectiveRates = {
    ...rates,
    [campaign.currency]: campaign.exchangeRateToInr || rates[campaign.currency] || 1,
  };
  return convertToINR(campaign.payoutAmount, campaign.currency, effectiveRates).amountInInr;
}

export function getCampaignAdvertiserPayoutInINR(
  campaign: CampaignRecord,
  rates: Record<string, number | undefined> = DEFAULT_EXCHANGE_RATES_TO_INR
): number {
  const effectiveRates = {
    ...rates,
    [campaign.currency]: campaign.exchangeRateToInr || rates[campaign.currency] || 1,
  };
  const sourceAdv = campaign.advertiserPayout ?? campaign.payoutAmount;
  return convertToINR(sourceAdv, campaign.currency, effectiveRates).amountInInr;
}

export function getCampaignReferralPayoutInINR(
  campaign: CampaignRecord,
  rates: Record<string, number | undefined> = DEFAULT_EXCHANGE_RATES_TO_INR
): number {
  const effectiveRates = {
    ...rates,
    [campaign.currency]: campaign.exchangeRateToInr || rates[campaign.currency] || 1,
  };
  const rawReferralPayout = Number(campaign.referralPayout) || 0;
  return convertToINR(Math.max(0, rawReferralPayout), campaign.currency, effectiveRates).amountInInr;
}

export interface DashboardKPIs {
  totalCampaigns: number;
  activeCampaigns: number;
  /** Standardized total recognized advertiser revenue in INR */
  totalRevenue: number;
  /** Standardized total partner payout / settled payment in INR */
  totalPayout: number;
  /** Standardized total settled payment in INR (alias for primary KPI card) */
  totalPayment: number;
  /** Total unique stored user submissions */
  totalSubmissions: number;
  totalClicks: number;
  /** Total confirmed payable conversions */
  totalConversions: number;
  /** Total eligible lead events (based on each campaign's configured Lead Event) */
  totalLeads: number;
  conversionRate: number;
  netMargin: number;
  /** Standardized Earnings Per Click in INR */
  epc: number;
}

export function getCurrentLocalTodayIsoDate(now: Date = new Date()): string {
  const year = String(now.getFullYear()).padStart(4, '0');
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getCurrentMonthLastDayIsoDate(now: Date = new Date()): string {
  const lastDayDate = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  const year = String(lastDayDate.getFullYear()).padStart(4, '0');
  const month = String(lastDayDate.getMonth() + 1).padStart(2, '0');
  const day = String(lastDayDate.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isCampaignScheduleActive(
  campaign: Pick<CampaignRecord, 'status' | 'startDate' | 'endDate'>,
  referenceDate?: Date
): boolean {
  if (campaign.status !== 'active') return false;
  if (!referenceDate) return true;
  const refMs = referenceDate.getTime();
  if (campaign.startDate) {
    const startMs = Date.parse(`${campaign.startDate}T00:00:00Z`);
    if (Number.isFinite(startMs) && refMs < startMs) return false;
  }
  if (campaign.endDate) {
    const endMs = Date.parse(`${campaign.endDate}T23:59:59Z`);
    if (Number.isFinite(endMs) && refMs > endMs) return false;
  }
  return true;
}

export interface DeduplicatableSubmissionLike {
  id: string;
  campaignId?: string;
  clickId?: string | null;
  leadEmail?: string | null;
  userData?: Record<string, string | number | boolean>;
  status?: string;
  timestamp?: string;
}

export interface LedgerConversionLike {
  id?: string;
  conversionId?: string;
  submissionId?: string;
  campaignId: string;
  offerId?: string;
  clickId: string;
  eventType?: string;
  isPayableEvent?: boolean;
  status: string;
  trackingStatus?: string;
  revenue?: number;
  payout?: number;
  sourceCurrency?: string;
  exchangeRateToInr?: number;
  timestamp?: string;
}

/**
 * Matches two records/campaigns by either canonical Campaign ID or Offer ID (case-insensitive).
 * Ensures seamless attribution even when campaigns use unified Offer IDs (e.g. OFR-1) or legacy CMP-* IDs.
 */
export function isSameCampaignOrOffer(
  a?: { id?: string | null; campaignId?: string | null; offerId?: string | null } | null,
  b?: { id?: string | null; campaignId?: string | null; offerId?: string | null } | null
): boolean {
  if (!a || !b) return false;
  const aKeys = [a.id, a.campaignId, a.offerId]
    .map((v) => String(v || '').trim().toLowerCase())
    .filter(Boolean);
  const bKeys = [b.id, b.campaignId, b.offerId]
    .map((v) => String(v || '').trim().toLowerCase())
    .filter(Boolean);
  if (aKeys.length === 0 || bKeys.length === 0) return false;
  return aKeys.some((k) => bKeys.includes(k));
}

const EARLY_NON_PAYABLE_FUNNEL_EVENTS = new Set([
  'install',
  'app_install',
  'complete_install',
  'appinstall',
  'first_open',
  'app_open',
  'open',
  'launch',
  'click',
  'visit',
  'impression',
  'signup',
  'sign_up',
  'register',
  'registration',
  'user_register',
  'otp',
  'otp_verified',
  'phone_verified',
  'lead_submit',
  'form_submit',
  'initiated',
  'started',
  'pending_kyc',
]);

/**
 * Checks whether an incoming postback/conversion event qualifies as the campaign's PAYABLE event.
 * Non-payable intermediate funnel events (e.g. install / complete_install when payableEventId is
 * a downstream transaction/KYC goal) return false so they NEVER inflate Revenue, Payout, or EPC.
 */
export function isPayableCampaignEvent(
  eventIdentifier: string | null | undefined,
  campaign?: Pick<CampaignRecord, 'payableEventId' | 'conversionEvents'> | null
): boolean {
  if (!campaign) return true;
  const rawPayableId = (campaign.payableEventId || '').trim();
  const events = Array.isArray(campaign.conversionEvents)
    ? campaign.conversionEvents
    : [];
  if (!rawPayableId && events.length === 0) return true;

  const incomingToken = normalizeAffiliateEventToken(eventIdentifier || '');
  if (!incomingToken) return true;

  const payableTargetToken = normalizeAffiliateEventToken(rawPayableId);
  const payableTokens = new Set<string>();
  if (payableTargetToken) payableTokens.add(payableTargetToken);

  const nonPayableTokens = new Set<string>();
  for (const ev of events) {
    const evIdTok = normalizeAffiliateEventToken(ev.id || '');
    const evIdentTok = normalizeAffiliateEventToken(ev.identifier || '');
    const evNameTok = normalizeAffiliateEventToken(ev.name || '');
    const matchesPayable =
      !payableTargetToken ||
      (evIdTok && evIdTok === payableTargetToken) ||
      (evIdentTok && evIdentTok === payableTargetToken) ||
      (evNameTok && evNameTok === payableTargetToken);
    if (matchesPayable) {
      if (evIdTok) payableTokens.add(evIdTok);
      if (evIdentTok) payableTokens.add(evIdentTok);
      if (evNameTok) payableTokens.add(evNameTok);
    } else {
      if (evIdTok) nonPayableTokens.add(evIdTok);
      if (evIdentTok) nonPayableTokens.add(evIdentTok);
      if (evNameTok) nonPayableTokens.add(evNameTok);
    }
  }

  if (payableTokens.size === 0) return true;
  if (payableTokens.has(incomingToken)) return true;

  // If the incoming event matches an explicit non-payable funnel event on this campaign -> NOT payable
  if (nonPayableTokens.has(incomingToken)) return false;

  // If incoming is an early-funnel milestone (like install / complete_install / registration)
  // while the campaign's payable event is NOT that milestone -> NOT payable!
  if (EARLY_NON_PAYABLE_FUNNEL_EVENTS.has(incomingToken)) {
    return false;
  }

  // Check substring/token match against the payable event tokens (e.g. "5_times_rs_100_upi" vs "5_times_100_upi_tx")
  for (const pt of payableTokens) {
    if (pt.length >= 4 && (incomingToken.includes(pt) || pt.includes(incomingToken))) {
      return true;
    }
  }

  // Generic final conversion aliases (conversion/sale/approved/purchase) qualify ONLY when
  // the incoming event is not an early-funnel milestone.
  const genericPayableAliases = new Set([
    'conversion',
    'sale',
    'approved',
    'default',
    'purchase',
    'goal',
    'completed',
    'complete',
  ]);
  if (genericPayableAliases.has(incomingToken)) {
    return true;
  }

  return false;
}

/**
 * Checks whether an incoming conversion/milestone event qualifies as the campaign's
 * configured Lead Event for Dashboard "Total Leads" tracking.
 * Returns false if the campaign has no Lead Event configured.
 */
export function isLeadCampaignEvent(
  eventIdentifier: string | null | undefined,
  campaign?: Pick<CampaignRecord, 'leadEventId' | 'conversionEvents'> | null
): boolean {
  if (!campaign) return false;
  const rawLeadId = (campaign.leadEventId || '').trim();
  if (!rawLeadId || rawLeadId.toLowerCase() === 'none') return false;

  const incomingToken = normalizeAffiliateEventToken(eventIdentifier || '');
  if (!incomingToken) return false;

  const leadTargetToken = normalizeAffiliateEventToken(rawLeadId);
  if (!leadTargetToken) return false;

  const leadTokens = new Set<string>([leadTargetToken]);
  const events = Array.isArray(campaign.conversionEvents)
    ? campaign.conversionEvents
    : [];
  for (const ev of events) {
    const evIdTok = normalizeAffiliateEventToken(ev.id || '');
    const evIdentTok = normalizeAffiliateEventToken(ev.identifier || '');
    const evNameTok = normalizeAffiliateEventToken(ev.name || '');
    if (
      (evIdTok && evIdTok === leadTargetToken) ||
      (evIdentTok && evIdentTok === leadTargetToken) ||
      (evNameTok && evNameTok === leadTargetToken)
    ) {
      if (evIdTok) leadTokens.add(evIdTok);
      if (evIdentTok) leadTokens.add(evIdentTok);
      if (evNameTok) leadTokens.add(evNameTok);
    }
  }

  return leadTokens.has(incomingToken);
}

export interface ParsedCompositeClickId {
  raw: string;
  baseUpi: string;
  suffix: string | null;
  sequence: number | null;
  isComposite: boolean;
}

/**
 * Parses a hybrid human-readable Click ID with optional multi-submission suffix
 * (e.g. "Amal@ptsbi__2" -> { baseUpi: "amal@ptsbi", suffix: "2", sequence: 2, isComposite: true }).
 * Plain UPI IDs ("Amal@ptsbi") and opaque tokens return isComposite: false with baseUpi = raw.toLowerCase().
 */
export function parseCompositeClickId(
  rawClickId: string | null | undefined
): ParsedCompositeClickId {
  const raw = (rawClickId || '').trim();
  if (!raw || raw === '—') {
    return { raw: '', baseUpi: '', suffix: null, sequence: null, isComposite: false };
  }
  const match = raw.match(/^(.+?)__([0-9a-zA-Z_-]+)$/);
  if (match && match[1]) {
    const baseUpi = match[1].trim().toLowerCase();
    const suffix = match[2].trim();
    const sequence = /^\d+$/.test(suffix) ? Number.parseInt(suffix, 10) : null;
    return { raw, baseUpi, suffix, sequence, isComposite: true };
  }
  return { raw, baseUpi: raw.toLowerCase(), suffix: null, sequence: null, isComposite: false };
}

/**
 * Builds a deterministic, human-readable composite Click ID for multi-submission tracking
 * (e.g. buildCompositeClickId("Amal@ptsbi", 2) -> "amal@ptsbi__2").
 */
export function buildCompositeClickId(
  baseUpi: string,
  sequenceNumber: number
): string {
  const cleanBase = parseCompositeClickId(baseUpi).baseUpi || baseUpi.trim().toLowerCase();
  const seq = Math.max(1, Math.floor(Number(sequenceNumber) || 1));
  return `${cleanBase}__${seq}`;
}

/**
 * Extracts a stable, normalized user key for submission deduplication within a campaign.
 * Preserves distinct composite suffix submissions (e.g. user@upi__1 vs user@upi__2 from different IPs)
 * while still deduplicating accidental identical repeat submissions.
 */
export function buildSubmissionDeduplicationKey(
  submission: DeduplicatableSubmissionLike
): string {
  const campKey = (submission.campaignId || '').trim().toLowerCase() || '_global';
  const rawClick = (submission.clickId || '').trim().toLowerCase();
  const parsedClick = parseCompositeClickId(rawClick);
  if (parsedClick.isComposite && rawClick) {
    return `${campKey}::clk:${rawClick}`;
  }
  const rawUpi = String(submission.userData?.upi_id || '')
    .trim()
    .toLowerCase();
  const rawHash = String(submission.userData?.upi_hash || '')
    .trim()
    .toLowerCase();
  const rawEmail = (submission.leadEmail || '').trim().toLowerCase();
  const rawPhone = String(
    submission.userData?.mobile ||
      submission.userData?.phone ||
      submission.userData?.mobile_number ||
      ''
  )
    .replace(/\D/g, '')
    .trim();

  const userIdentity =
    (rawUpi && rawUpi !== '—' ? `upi:${rawUpi}` : '') ||
    (rawHash && rawHash !== '—' ? `hash:${rawHash}` : '') ||
    (rawClick && rawClick !== '—' ? `clk:${rawClick}` : '') ||
    (rawEmail && rawEmail !== '—' && rawEmail !== 'unknown@lead.local'
      ? `email:${rawEmail}`
      : '') ||
    (rawPhone.length >= 7 ? `phone:${rawPhone}` : '') ||
    `id:${submission.id}`;

  return `${campKey}::${userIdentity}`;
}

/**
 * Deduplicates repeat submissions from the same user on the same campaign.
 * If multiple submissions exist for the same (campaignId, user), keeps the
 * earliest recorded submission (or the one explicitly linked to a conversion).
 */
export function deduplicateSubmissions<T extends DeduplicatableSubmissionLike>(
  submissions: T[],
  conversions?: LedgerConversionLike[]
): T[] {
  if (!Array.isArray(submissions) || submissions.length === 0) return [];

  const linkedSubIds = new Set<string>();
  if (Array.isArray(conversions)) {
    for (const conv of conversions) {
      if (
        (conv.status || '').toLowerCase() === 'approved' &&
        conv.submissionId
      ) {
        linkedSubIds.add(conv.submissionId);
      }
    }
  }

  const chosenByKey = new Map<string, T>();
  const orderKeys: string[] = [];

  for (const sub of submissions) {
    const key = buildSubmissionDeduplicationKey(sub);
    const existing = chosenByKey.get(key);
    if (!existing) {
      chosenByKey.set(key, sub);
      orderKeys.push(key);
      continue;
    }

    // Prefer explicitly conversion-linked submission, otherwise keep earliest timestamp
    const existingLinked = linkedSubIds.has(existing.id);
    const candidateLinked = linkedSubIds.has(sub.id);
    if (candidateLinked && !existingLinked) {
      chosenByKey.set(key, sub);
      continue;
    }
    if (existingLinked && !candidateLinked) {
      continue;
    }

    const existingMs = Date.parse(existing.timestamp || '');
    const candidateMs = Date.parse(sub.timestamp || '');
    if (
      Number.isFinite(candidateMs) &&
      (!Number.isFinite(existingMs) || candidateMs < existingMs)
    ) {
      chosenByKey.set(key, sub);
    }
  }

  return orderKeys
    .map((key) => chosenByKey.get(key))
    .filter((item): item is T => Boolean(item));
}

/**
 * Strict 1:1 mapping from approved conversions to submissions.
 * Guarantees that a single conversion event can NEVER mark more than one
 * submission as verified — even if duplicate submissions exist in historical data.
 */
export function mapConversionsToSubmissionsOneToOne<
  TSub extends DeduplicatableSubmissionLike,
  TConv extends LedgerConversionLike
>(
  submissions: TSub[],
  conversions: TConv[],
  campaigns?: CampaignRecord[]
): Map<string, TConv> {
  const result = new Map<string, TConv>();
  if (!Array.isArray(submissions) || !Array.isArray(conversions)) {
    return result;
  }

  const campaignLookup = new Map<string, CampaignRecord>();
  if (Array.isArray(campaigns)) {
    for (const camp of campaigns) {
      if (camp.id) campaignLookup.set(camp.id.trim().toLowerCase(), camp);
      if (camp.offerId) campaignLookup.set(camp.offerId.trim().toLowerCase(), camp);
    }
  }

  const approvedConversions = conversions.filter((c) => {
    if ((c.status || '').toLowerCase() !== 'approved') return false;
    if (c.isPayableEvent === false) return false;
    if (c.isPayableEvent !== true && campaignLookup.size > 0 && c.eventType) {
      const matchedCamp =
        campaignLookup.get((c.campaignId || '').trim().toLowerCase()) ||
        campaignLookup.get((c.offerId || '').trim().toLowerCase());
      if (matchedCamp && !isPayableCampaignEvent(c.eventType, matchedCamp)) {
        return false;
      }
    }
    return true;
  });
  if (approvedConversions.length === 0 || submissions.length === 0) {
    return result;
  }

  const usedConvKeys = new Set<string>();
  const getConvKey = (conv: TConv, idx: number): string =>
    conv.id || conv.conversionId || `conv_idx_${idx}`;

  // Pre-parse timestamps once and sort submissions chronologically (earliest first) in O(S log S)
  const subWithTs = submissions.map((sub, idx) => ({
    sub,
    idx,
    ms: Date.parse(sub.timestamp || ''),
  }));
  subWithTs.sort((a, b) => {
    const aValid = Number.isFinite(a.ms);
    const bValid = Number.isFinite(b.ms);
    if (aValid && bValid && a.ms !== b.ms) return a.ms - b.ms;
    return a.idx - b.idx;
  });

  // O(S) hash indices: exact submissionId lookup + exact Click ID buckets + base UPI fallback buckets
  const subById = new Map<string, TSub>();
  const subsByExactClick = new Map<string, TSub[]>();
  const subsByBaseUpi = new Map<string, TSub[]>();
  const pushBucket = (map: Map<string, TSub[]>, key: string, sub: TSub) => {
    const list = map.get(key);
    if (list) list.push(sub);
    else map.set(key, [sub]);
  };

  for (const { sub } of subWithTs) {
    subById.set(sub.id, sub);
    const subClick = (sub.clickId || '').trim().toLowerCase();
    const parsedSubClick = parseCompositeClickId(subClick);
    const subUpi = parseCompositeClickId(
      String(sub.userData?.upi_id || '').trim().toLowerCase()
    ).baseUpi;
    const ck1 = (sub.campaignId || '').trim().toLowerCase();
    const rawOffer = ((sub as { offerId?: string }).offerId || '').trim().toLowerCase();
    const ck2 = rawOffer && rawOffer !== ck1 ? rawOffer : '';
    const baseKey = parsedSubClick.baseUpi || subUpi;

    const indexForCamp = (ck: string) => {
      if (!ck) return;
      if (subClick && subClick !== '—') {
        pushBucket(subsByExactClick, `${ck}::${subClick}`, sub);
      }
      if (baseKey && baseKey !== '—') {
        pushBucket(subsByBaseUpi, `${ck}::${baseKey}`, sub);
      }
      if (subUpi && subUpi !== baseKey && subUpi !== '—') {
        pushBucket(subsByBaseUpi, `${ck}::${subUpi}`, sub);
      }
    };
    indexForCamp(ck1);
    if (ck2) indexForCamp(ck2);
  }

  // Pass 1: O(C) exact explicit submissionId link
  for (let i = 0; i < approvedConversions.length; i++) {
    const conv = approvedConversions[i];
    if (!conv.submissionId) continue;
    const convKey = getConvKey(conv, i);
    if (usedConvKeys.has(convKey)) continue;
    const matchedSub = subById.get(conv.submissionId);
    if (matchedSub && !result.has(matchedSub.id)) {
      result.set(matchedSub.id, conv);
      usedConvKeys.add(convKey);
    }
  }

  const matchFromBucketMap = (
    bucketMap: Map<string, TSub[]>,
    keySelector: (convClick: string) => string
  ) => {
    const bucketCursor = new Map<string, number>();
    const tryMatchCampKey = (
      ck: string,
      lookupToken: string,
      conv: TConv,
      convKey: string
    ): boolean => {
      if (!ck) return false;
      const bucketKey = `${ck}::${lookupToken}`;
      const bucket = bucketMap.get(bucketKey);
      if (!bucket) return false;

      let cursor = bucketCursor.get(bucketKey) ?? 0;
      while (cursor < bucket.length && result.has(bucket[cursor].id)) {
        cursor++;
      }
      if (cursor < bucket.length) {
        result.set(bucket[cursor].id, conv);
        usedConvKeys.add(convKey);
        bucketCursor.set(bucketKey, cursor + 1);
        return true;
      }
      bucketCursor.set(bucketKey, cursor);
      return false;
    };

    for (let i = 0; i < approvedConversions.length; i++) {
      const conv = approvedConversions[i];
      const convKey = getConvKey(conv, i);
      if (usedConvKeys.has(convKey)) continue;
      const convClick = (conv.clickId || '').trim().toLowerCase();
      if (!convClick || convClick === '—') continue;
      const lookupToken = keySelector(convClick);
      if (!lookupToken) continue;

      const ck1 = (conv.campaignId || '').trim().toLowerCase();
      const ck2 = (conv.offerId || '').trim().toLowerCase();
      if (!tryMatchCampKey(ck1, lookupToken, conv, convKey) && ck2 && ck2 !== ck1) {
        tryMatchCampKey(ck2, lookupToken, conv, convKey);
      }
    }
  };

  // Pass 2A: Exact composite/plain Click ID match first (e.g. Amal@ptsbi__2 -> submission #2)
  matchFromBucketMap(subsByExactClick, (c) => c);
  // Pass 2B: Fallback to base UPI for legacy/unsuffixed postbacks
  matchFromBucketMap(subsByBaseUpi, (c) => parseCompositeClickId(c).baseUpi);

  return result;
}

/**
 * Fast-path predicate: returns true for every delivered non-rejected conversion event
 * (payable or non-payable milestone) eligible for Total Conversions counting.
 */
export function isDeliveredNonRejectedConversion(
  conv: Pick<LedgerConversionLike, 'status' | 'trackingStatus'>
): boolean {
  const stLower = (conv.status || '').toLowerCase();
  if (stLower === 'rejected' || stLower === 'chargeback' || stLower === 'failed') {
    return false;
  }
  return (conv.trackingStatus || '').toLowerCase() !== 'failed';
}

/**
 * Zero-allocation INR conversion helper for hot ledger aggregation loops.
 * Fast-paths INR records without spreading exchange-rate tables.
 */
export function resolveConversionAmountInr(
  amount: number | undefined,
  currency: SupportedCurrency | undefined,
  exchangeRateOverride: number | undefined,
  rates: Record<string, number | undefined> = DEFAULT_EXCHANGE_RATES_TO_INR
): number {
  const num = Number(amount) || 0;
  if (num === 0) return 0;
  const cur = (currency || 'INR') as SupportedCurrency;
  if (cur === 'INR') return roundPaise(num);
  const rate =
    exchangeRateOverride && exchangeRateOverride > 0
      ? exchangeRateOverride
      : rates[cur] ?? DEFAULT_EXCHANGE_RATES_TO_INR[cur] ?? 1;
  return roundPaise(num * rate);
}

/**
 * Reconciles every campaign's live aggregate counters (conversions, revenue, payoutTotal, clicks)
 * directly from the deduplicated submission ledger and approved conversion ledger.
 */
export function reconcileCampaignMetricsFromLedger(
  campaigns: CampaignRecord[],
  submissions: DeduplicatableSubmissionLike[],
  conversions: LedgerConversionLike[],
  rates: Record<string, number | undefined> = DEFAULT_EXCHANGE_RATES_TO_INR
): CampaignRecord[] {
  const dedupSubs = deduplicateSubmissions(submissions, conversions);
  const campaignByKey = new Map<string, CampaignRecord>();
  for (const camp of campaigns) {
    if (camp.id) campaignByKey.set(camp.id.toLowerCase(), camp);
    if (camp.offerId) campaignByKey.set(camp.offerId.toLowerCase(), camp);
  }
  const resolveCanonicalCampaignId = (rec: {
    campaignId?: string;
    offerId?: string;
  }): string | null => {
    const byCamp = rec.campaignId
      ? campaignByKey.get(rec.campaignId.toLowerCase())
      : undefined;
    if (byCamp) return byCamp.id;
    const byOffer = rec.offerId
      ? campaignByKey.get(rec.offerId.toLowerCase())
      : undefined;
    if (byOffer) return byOffer.id;
    return rec.campaignId || null;
  };

  const subsByCampaign = new Map<string, number>();
  for (const sub of dedupSubs) {
    const canonicalId = resolveCanonicalCampaignId(sub);
    if (!canonicalId) continue;
    subsByCampaign.set(canonicalId, (subsByCampaign.get(canonicalId) || 0) + 1);
  }

  const convStatsByCampaign = new Map<
    string,
    { count: number; revenueInr: number; payoutInr: number }
  >();
  for (const conv of conversions) {
    if (!isDeliveredNonRejectedConversion(conv)) continue;
    const canonicalId = resolveCanonicalCampaignId(conv);
    if (!canonicalId) continue;
    const matchedCamp = campaignByKey.get(canonicalId.toLowerCase());
    let entry = convStatsByCampaign.get(canonicalId);
    if (!entry) {
      entry = { count: 0, revenueInr: 0, payoutInr: 0 };
      convStatsByCampaign.set(canonicalId, entry);
    }

    // Every delivered non-rejected event counts as +1 Conversion (Install, Register, Account Open, Trade, etc.)
    entry.count += 1;

    // Revenue & Payout credit STRICTLY approved Payable Events only
    const eventCountsAsPayable =
      (conv.status || '').toLowerCase() === 'approved' &&
      conv.isPayableEvent !== false &&
      (conv.isPayableEvent === true ||
        !matchedCamp ||
        !conv.eventType ||
        isPayableCampaignEvent(conv.eventType, matchedCamp));

    if (eventCountsAsPayable) {
      const currency = (conv.sourceCurrency || 'INR') as SupportedCurrency;
      entry.revenueInr = roundPaise(
        entry.revenueInr +
          resolveConversionAmountInr(conv.revenue, currency, conv.exchangeRateToInr, rates)
      );
      entry.payoutInr = roundPaise(
        entry.payoutInr +
          resolveConversionAmountInr(conv.payout, currency, conv.exchangeRateToInr, rates)
      );
    }
  }

  return campaigns.map((camp) => {
    const subCount = subsByCampaign.get(camp.id) || 0;
    const convStats = convStatsByCampaign.get(camp.id);
    const campRate =
      camp.currency === 'INR'
        ? 1
        : rates[camp.currency] || camp.exchangeRateToInr || 1;
    const reconciledRevenue =
      convStats && campRate > 0 ? roundPaise(convStats.revenueInr / campRate) : 0;
    const reconciledPayout =
      convStats && campRate > 0 ? roundPaise(convStats.payoutInr / campRate) : 0;

    return {
      ...camp,
      clicks: subCount,
      conversions: convStats ? convStats.count : 0,
      revenue: reconciledRevenue,
      payoutTotal: reconciledPayout,
    };
  });
}

const MONTH_LABELS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

const DAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export interface RealSubmissionConversionPoint {
  month: string;
  submissions: number;
  conversions: number;
  total: number;
}

/**
 * Aggregates real deduplicated submissions and real delivered conversions into
 * chart buckets based solely on actual record timestamps. Single-pass timestamp
 * parsing with stack-safe max calculation (no spread into Math.max).
 */
export function buildMonthlySubmissionConversionSeries(
  submissions: DeduplicatableSubmissionLike[],
  conversions: LedgerConversionLike[],
  periodMode: 'Monthly' | 'Weekly' | 'Yearly' = 'Monthly',
  referenceDate: Date = new Date(),
  _campaigns?: CampaignRecord[]
): RealSubmissionConversionPoint[] {
  const dedupSubs = deduplicateSubmissions(submissions, conversions);
  const deliveredConvs: LedgerConversionLike[] = [];
  for (let i = 0; i < conversions.length; i++) {
    if (isDeliveredNonRejectedConversion(conversions[i])) {
      deliveredConvs.push(conversions[i]);
    }
  }

  if (periodMode === 'Weekly') {
    const buckets: { key: string; label: string; submissions: number; conversions: number }[] = [];
    const base = new Date(referenceDate);
    base.setHours(0, 0, 0, 0);
    for (let offset = 6; offset >= 0; offset--) {
      const d = new Date(base);
      d.setDate(base.getDate() - offset);
      buckets.push({
        key: `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`,
        label: `${DAY_LABELS[d.getDay()]} ${d.getDate()}`,
        submissions: 0,
        conversions: 0,
      });
    }
    const map = new Map(buckets.map((b) => [b.key, b]));
    for (const s of dedupSubs) {
      const ms = Date.parse(s.timestamp || '');
      if (!Number.isFinite(ms)) continue;
      const d = new Date(ms);
      const b = map.get(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`);
      if (b) b.submissions += 1;
    }
    for (const c of deliveredConvs) {
      const ms = Date.parse(c.timestamp || '');
      if (!Number.isFinite(ms)) continue;
      const d = new Date(ms);
      const b = map.get(`${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`);
      if (b) b.conversions += 1;
    }
    return buckets.map((b) => ({
      month: b.label,
      submissions: b.submissions,
      conversions: b.conversions,
      total: b.submissions + b.conversions,
    }));
  }

  if (periodMode === 'Yearly') {
    const map = new Map<number, { submissions: number; conversions: number }>();
    const currentYear = referenceDate.getFullYear();
    for (let y = currentYear - 3; y <= currentYear; y++) {
      map.set(y, { submissions: 0, conversions: 0 });
    }
    for (const s of dedupSubs) {
      const ms = Date.parse(s.timestamp || '');
      if (!Number.isFinite(ms)) continue;
      const yr = new Date(ms).getFullYear();
      const entry = map.get(yr);
      if (entry) entry.submissions += 1;
      else map.set(yr, { submissions: 1, conversions: 0 });
    }
    for (const c of deliveredConvs) {
      const ms = Date.parse(c.timestamp || '');
      if (!Number.isFinite(ms)) continue;
      const yr = new Date(ms).getFullYear();
      const entry = map.get(yr);
      if (entry) entry.conversions += 1;
      else map.set(yr, { submissions: 0, conversions: 1 });
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([y, e]) => ({
        month: String(y),
        submissions: e.submissions,
        conversions: e.conversions,
        total: e.submissions + e.conversions,
      }));
  }

  // Monthly (Jan–Dec of latest active year or current year) — single parse + stack-safe maxMs
  const subParsed: { year: number; month: number }[] = [];
  const convParsed: { year: number; month: number }[] = [];
  let maxMs = -Infinity;

  for (const s of dedupSubs) {
    const ms = Date.parse(s.timestamp || '');
    if (!Number.isFinite(ms)) continue;
    if (ms > maxMs) maxMs = ms;
    const d = new Date(ms);
    subParsed.push({ year: d.getFullYear(), month: d.getMonth() });
  }
  for (const c of deliveredConvs) {
    const ms = Date.parse(c.timestamp || '');
    if (!Number.isFinite(ms)) continue;
    if (ms > maxMs) maxMs = ms;
    const d = new Date(ms);
    convParsed.push({ year: d.getFullYear(), month: d.getMonth() });
  }

  const targetYear = Number.isFinite(maxMs)
    ? new Date(maxMs).getFullYear()
    : referenceDate.getFullYear();

  const monthly = MONTH_LABELS.map((month) => ({
    month,
    submissions: 0,
    conversions: 0,
    total: 0,
  }));

  for (const p of subParsed) {
    if (p.year === targetYear) monthly[p.month].submissions += 1;
  }
  for (const p of convParsed) {
    if (p.year === targetYear) monthly[p.month].conversions += 1;
  }
  for (let i = 0; i < monthly.length; i++) {
    monthly[i].total = monthly[i].submissions + monthly[i].conversions;
  }

  return monthly;
}

export interface CategoryMonthlyRevenueSeries {
  category: string;
  color: string;
  totalRevenueInr: number;
  totalConversions: number;
  points: { monthIndex: number; month: string; value: number; conversions: number }[];
}

/**
 * Aggregates real approved conversion revenue (in INR) and delivered conversion counts
 * by campaign category and month in a single stack-safe pass.
 */
export function buildMonthlyCategoryRevenueScatter(
  campaigns: CampaignRecord[],
  conversions: LedgerConversionLike[],
  rates: Record<string, number | undefined> = DEFAULT_EXCHANGE_RATES_TO_INR,
  palette: string[] = ['#7C6BFF', '#2DD4BF', '#FB923C'],
  referenceDate: Date = new Date()
): CategoryMonthlyRevenueSeries[] {
  const campById = new Map<string, CampaignRecord>();
  for (const c of campaigns) {
    campById.set(c.id, c);
  }

  // Single parse pass for delivered conversions + stack-safe maxMs
  interface ParsedConv {
    conv: LedgerConversionLike;
    category: string;
    isApproved: boolean;
    revInr: number;
    year: number | null;
    month: number;
  }

  const parsed: ParsedConv[] = [];
  let maxApprovedMs = -Infinity;
  let maxAnyMs = -Infinity;

  for (const conv of conversions) {
    if (!isDeliveredNonRejectedConversion(conv)) continue;
    const stLower = (conv.status || '').toLowerCase();
    const isApproved = stLower === 'approved';
    const camp = campById.get(conv.campaignId);
    const category = camp?.category || 'General';
    const revInr =
      isApproved && conv.isPayableEvent !== false
        ? resolveConversionAmountInr(
            conv.revenue,
            (conv.sourceCurrency || camp?.currency || 'INR') as SupportedCurrency,
            conv.exchangeRateToInr,
            rates
          )
        : 0;

    const ms = Date.parse(conv.timestamp || '');
    let year: number | null = null;
    let month = 0;
    if (Number.isFinite(ms)) {
      if (ms > maxAnyMs) maxAnyMs = ms;
      if (isApproved && ms > maxApprovedMs) maxApprovedMs = ms;
      const d = new Date(ms);
      year = d.getFullYear();
      month = d.getMonth();
    }
    parsed.push({ conv, category, isApproved, revInr, year, month });
  }

  const latestMs = Number.isFinite(maxApprovedMs) ? maxApprovedMs : maxAnyMs;
  const targetYear = Number.isFinite(latestMs)
    ? new Date(latestMs).getFullYear()
    : referenceDate.getFullYear();

  const revByCategory = new Map<string, number[]>();
  const convByCategory = new Map<string, number[]>();
  const totalsByCategory = new Map<string, number>();

  for (const item of parsed) {
    if (!revByCategory.has(item.category)) {
      revByCategory.set(item.category, Array(12).fill(0));
      convByCategory.set(item.category, Array(12).fill(0));
    }
    if (item.year === targetYear) {
      convByCategory.get(item.category)![item.month] += 1;
      if (item.isApproved) {
        const revArr = revByCategory.get(item.category)!;
        revArr[item.month] = roundPaise(revArr[item.month] + item.revInr);
      }
    }
    if (item.isApproved) {
      totalsByCategory.set(
        item.category,
        roundPaise((totalsByCategory.get(item.category) || 0) + item.revInr)
      );
    }
  }

  const ranked = Array.from(totalsByCategory.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);

  return ranked.map(([category, totalRevenueInr], idx) => {
    const monthlyRev = revByCategory.get(category) || Array(12).fill(0);
    const monthlyConv = convByCategory.get(category) || Array(12).fill(0);
    let totalConversions = 0;
    const points = MONTH_LABELS.map((month, monthIndex) => {
      const mConv = monthlyConv[monthIndex] || 0;
      totalConversions += mConv;
      return {
        monthIndex,
        month,
        value: Math.round(monthlyRev[monthIndex] || 0),
        conversions: mConv,
      };
    });
    return {
      category,
      color: palette[idx % palette.length],
      totalRevenueInr,
      totalConversions,
      points,
    };
  });
}

export function calculateDashboardKPIs(
  campaigns: CampaignRecord[],
  rates: Record<string, number | undefined> = DEFAULT_EXCHANGE_RATES_TO_INR,
  options?: {
    submissions?: DeduplicatableSubmissionLike[];
    conversions?: LedgerConversionLike[];
    referenceDate?: Date;
  }
): DashboardKPIs {
  const totalCampaigns = campaigns.length;
  let activeCampaigns = 0;
  for (const c of campaigns) {
    if (isCampaignScheduleActive(c, options?.referenceDate)) activeCampaigns += 1;
  }

  let totalRevenueInr = 0;
  let totalClicks = 0;
  let totalConversions = 0;
  let totalLeads = 0;
  let totalPayoutInr = 0;

  if (Array.isArray(options?.conversions)) {
    const campLookup = new Map<string, CampaignRecord>();
    for (const c of campaigns) {
      if (c.id) campLookup.set(c.id.toLowerCase(), c);
      if (c.offerId) campLookup.set(c.offerId.toLowerCase(), c);
    }
    for (const conv of options.conversions) {
      if (!isDeliveredNonRejectedConversion(conv)) continue;

      const matchedCamp =
        campLookup.get((conv.campaignId || '').toLowerCase()) ||
        (conv.offerId ? campLookup.get(conv.offerId.toLowerCase()) : undefined);

      // Every delivered non-rejected event counts as 1 Conversion (Install, Register, Account Open, Trade, etc.)
      totalConversions += 1;

      // Lead Event counting (works for both non-payable milestones like Install/Registration and payable events)
      if (matchedCamp && conv.eventType && isLeadCampaignEvent(conv.eventType, matchedCamp)) {
        totalLeads += 1;
      }

      // Revenue & Payout counting (strictly approved payable events only)
      if ((conv.status || '').toLowerCase() !== 'approved') continue;
      if (conv.isPayableEvent === false) continue;
      if (
        conv.isPayableEvent !== true &&
        matchedCamp &&
        conv.eventType &&
        !isPayableCampaignEvent(conv.eventType, matchedCamp)
      ) {
        continue;
      }
      const currency = (conv.sourceCurrency || 'INR') as SupportedCurrency;
      totalRevenueInr = roundPaise(
        totalRevenueInr +
          resolveConversionAmountInr(conv.revenue, currency, conv.exchangeRateToInr, rates)
      );
      totalPayoutInr = roundPaise(
        totalPayoutInr +
          resolveConversionAmountInr(conv.payout, currency, conv.exchangeRateToInr, rates)
      );
    }
  } else {
    for (const c of campaigns) {
      totalRevenueInr = roundPaise(totalRevenueInr + getCampaignRevenueInINR(c, rates));
      totalPayoutInr = roundPaise(totalPayoutInr + getCampaignPayoutTotalInINR(c, rates));
      totalClicks += c.clicks;
      totalConversions += c.conversions;
    }
  }

  const uniqueSubmissionCount = Array.isArray(options?.submissions)
    ? deduplicateSubmissions(options.submissions, options.conversions).length
    : 0;

  const denominator = Array.isArray(options?.submissions)
    ? uniqueSubmissionCount
    : totalClicks;

  const conversionRate =
    denominator > 0 ? roundPaise((totalConversions / denominator) * 100) : 0;
  const netMargin =
    totalRevenueInr > 0
      ? Number((((totalRevenueInr - totalPayoutInr) / totalRevenueInr) * 100).toFixed(1))
      : 0;
  const epc = denominator > 0 ? roundPaise(totalRevenueInr / denominator) : 0;

  return {
    totalCampaigns,
    activeCampaigns,
    totalRevenue: totalRevenueInr,
    totalPayout: totalPayoutInr,
    totalPayment: totalPayoutInr,
    totalSubmissions: uniqueSubmissionCount,
    totalClicks: Array.isArray(options?.submissions)
      ? uniqueSubmissionCount
      : totalClicks,
    totalConversions,
    totalLeads,
    conversionRate,
    netMargin,
    epc,
  };
}

export function interpolatePostbackUrl(
  baseUrl: string,
  params: Record<string, string | number>
): string {
  if (!baseUrl || !baseUrl.trim()) return '';
  let result = baseUrl.trim();
  for (const [key, value] of Object.entries(params)) {
    const token = `{${key}}`;
    result = result.split(token).join(encodeURIComponent(String(value)));
  }
  return result;
}

const IPV4_EXACT_REGEX =
  /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

export function isValidIPv4(ip: string): boolean {
  return IPV4_EXACT_REGEX.test(ip.trim());
}

/**
 * Parses any valid IPv6 address (full, compressed with "::", or IPv4-mapped like "::ffff:185.220.101.42")
 * into its canonical 128-bit unsigned BigInt value. Returns null if invalid.
 */
export function ipv6ToBigInt(rawIp: string): bigint | null {
  let trimmed = rawIp.trim().toLowerCase();
  if (!trimmed || !trimmed.includes(':')) return null;

  // Strip optional brackets [2001:db8::1] and zone index %eth0
  if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
    trimmed = trimmed.slice(1, -1);
  }
  const zoneIdx = trimmed.indexOf('%');
  if (zoneIdx !== -1) {
    trimmed = trimmed.slice(0, zoneIdx);
  }

  // Handle embedded IPv4 tail (e.g. ::ffff:192.0.2.128)
  const lastColon = trimmed.lastIndexOf(':');
  const tail = trimmed.slice(lastColon + 1);
  if (tail.includes('.')) {
    if (!isValidIPv4(tail)) return null;
    const octets = tail.split('.').map(Number);
    const high = ((octets[0] << 8) | octets[1]).toString(16);
    const low = ((octets[2] << 8) | octets[3]).toString(16);
    trimmed = `${trimmed.slice(0, lastColon + 1)}${high}:${low}`;
  }

  const doubleColonParts = trimmed.split('::');
  if (doubleColonParts.length > 2) return null;

  let groups: string[] = [];
  if (doubleColonParts.length === 2) {
    const left = doubleColonParts[0] ? doubleColonParts[0].split(':') : [];
    const right = doubleColonParts[1] ? doubleColonParts[1].split(':') : [];
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    groups = [...left, ...Array(missing).fill('0'), ...right];
  } else {
    groups = trimmed.split(':');
    if (groups.length !== 8) return null;
  }

  if (groups.length !== 8) return null;

  let result = BigInt(0);
  const shift16 = BigInt(16);
  for (const g of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    result = (result << shift16) | BigInt(parseInt(g, 16));
  }
  return result;
}

export function isValidIPv6(ip: string): boolean {
  return ipv6ToBigInt(ip) !== null;
}

/**
 * Cleans and normalizes any client IP header or query param (IPv4, IPv6, bracketed [IPv6]:port,
 * IPv4:port, comma-separated X-Forwarded-For, or IPv4-mapped IPv6 ::ffff:a.b.c.d).
 * Returns null if the value is empty, an unreplaced macro like "{ip}", or not a valid IPv4/IPv6.
 */
export function normalizeClientIp(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const firstHop = raw.split(',')[0]?.trim().replace(/^["']|["']$/g, '') || '';
  if (!firstHop || /^(\{[^{}]*\}|\[[^\[\]]*\]|unknown|null|undefined|none|—|-)$/i.test(firstHop)) {
    return null;
  }

  let candidate = firstHop;

  // Bracketed IPv6 with optional port: [2001:db8::1]:443 or [2001:db8::1]
  const bracketedMatch = candidate.match(/^\[([^\]]+)\](?::\d+)?$/);
  if (bracketedMatch) {
    candidate = bracketedMatch[1];
  } else if (/^\d{1,3}(?:\.\d{1,3}){3}:\d+$/.test(candidate)) {
    // IPv4 with port: 192.168.1.5:54321
    candidate = candidate.slice(0, candidate.lastIndexOf(':'));
  }

  // Strip IPv6 zone identifier if present
  const zoneIdx = candidate.indexOf('%');
  if (zoneIdx !== -1 && candidate.includes(':')) {
    candidate = candidate.slice(0, zoneIdx);
  }

  if (isValidIPv4(candidate)) {
    return candidate;
  }

  const v6Big = ipv6ToBigInt(candidate);
  if (v6Big !== null) {
    // Unwrap IPv4-mapped IPv6 (::ffff:a.b.c.d) to canonical dotted IPv4 for clean unified storage
    const v4MappedPrefix = BigInt('0x00000000000000000000ffff00000000');
    const v4MappedMask = BigInt('0xffffffffffffffffffffffff00000000');
    if ((v6Big & v4MappedMask) === v4MappedPrefix) {
      const v4Num = Number(v6Big & BigInt('0xffffffff'));
      return [
        (v4Num >>> 24) & 255,
        (v4Num >>> 16) & 255,
        (v4Num >>> 8) & 255,
        v4Num & 255,
      ].join('.');
    }
    return candidate.toLowerCase();
  }

  return null;
}

/**
 * Validates BOTH IPv4 (exact or /0–/32 CIDR) AND IPv6 (exact or /0–/128 CIDR).
 */
export function isValidIPv4OrCIDR(ip: string): boolean {
  const trimmed = (ip || '').trim();
  if (!trimmed) return false;

  if (trimmed.includes('/')) {
    const parts = trimmed.split('/');
    if (parts.length !== 2) return false;
    const [addr, prefixStr] = parts;
    if (!/^\d{1,3}$/.test(prefixStr)) return false;
    const prefix = Number(prefixStr);
    if (isValidIPv4(addr)) {
      return Number.isInteger(prefix) && prefix >= 0 && prefix <= 32;
    }
    if (isValidIPv6(addr)) {
      return Number.isInteger(prefix) && prefix >= 0 && prefix <= 128;
    }
    return false;
  }

  return isValidIPv4(trimmed) || isValidIPv6(trimmed);
}

/**
 * Sanitizes query/postback macro parameters so unreplaced placeholders like "{payout}", "{ip}",
 * "{timestamp}", "{sub_id}", "[click_id]" are treated as omitted instead of corrupting attribution.
 */
export function sanitizeMacroParam(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^(\{[^{}]*\}|\[[^\[\]]*\]|null|undefined|none|n\/a)$/i.test(trimmed)) {
    return '';
  }
  return trimmed;
}

/**
 * Safely parses an optional payout parameter. Returns undefined if omitted, NaN, negative, or unreplaced macro.
 */
export function parseOptionalPayoutParam(
  raw: string | number | null | undefined
): number | undefined {
  if (raw === null || raw === undefined) return undefined;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? roundPaise(raw) : undefined;
  }
  const cleaned = sanitizeMacroParam(String(raw)).replace(/^[₹$€£,\s]+/, '').replace(/,/g, '');
  if (!cleaned) return undefined;
  const num = Number(cleaned);
  return Number.isFinite(num) && num >= 0 ? roundPaise(num) : undefined;
}

/**
 * Parses Unix epoch seconds, Unix epoch milliseconds, or ISO-8601 date strings into a UTC ISO string.
 * Returns null if omitted, unreplaced macro like "{timestamp}", or invalid.
 */
export function parseFlexibleTimestamp(
  raw: string | number | null | undefined
): string | null {
  if (raw === null || raw === undefined) return null;
  let candidate: string | number = raw;
  if (typeof candidate === 'string') {
    const cleaned = sanitizeMacroParam(candidate);
    if (!cleaned) return null;
    if (/^\d{9,14}$/.test(cleaned)) {
      candidate = Number(cleaned);
    } else {
      const parsedMs = Date.parse(cleaned);
      if (!Number.isFinite(parsedMs)) return null;
      const d = new Date(parsedMs);
      const yr = d.getUTCFullYear();
      return yr >= 2000 && yr <= 2100 ? d.toISOString() : null;
    }
  }
  if (typeof candidate === 'number' && Number.isFinite(candidate)) {
    const ms = candidate < 1e11 ? candidate * 1000 : candidate;
    const d = new Date(ms);
    const yr = d.getUTCFullYear();
    return yr >= 2000 && yr <= 2100 ? d.toISOString() : null;
  }
  return null;
}

export function filterRecordsByQueryAndFacets<T extends object>(
  records: T[],
  options: {
    searchQuery?: string;
    searchKeys: (keyof T)[];
    facets?: Partial<Record<keyof T, string>>;
    dateKey?: keyof T;
    datePreset?: 'all' | 'today' | '7d' | '30d' | '90d';
    referenceDate?: Date;
  }
): T[] {
  const {
    searchQuery = '',
    searchKeys,
    facets = {},
    dateKey,
    datePreset = 'all',
    referenceDate = new Date(),
  } = options;

  const normalizedQuery = searchQuery.trim().toLowerCase();

  // Precompute active facets and date cutoff ONCE outside the filter loop (O(1) per row)
  const activeFacets: [keyof T, string][] = [];
  for (const [facetKey, facetVal] of Object.entries(facets)) {
    if (typeof facetVal === 'string' && facetVal.length > 0 && facetVal !== 'all') {
      activeFacets.push([facetKey as keyof T, facetVal.toLowerCase()]);
    }
  }

  let dateCutoffMs: number | null = null;
  if (dateKey && datePreset !== 'all') {
    const maxDays =
      datePreset === 'today'
        ? 1.5
        : datePreset === '7d'
          ? 7.5
          : datePreset === '30d'
            ? 30.5
            : 90.5;
    dateCutoffMs = referenceDate.getTime() - maxDays * 86_400_000;
  }

  if (activeFacets.length === 0 && dateCutoffMs === null && normalizedQuery.length === 0) {
    return records;
  }

  return records.filter((item) => {
    for (let i = 0; i < activeFacets.length; i++) {
      const [facetKey, expectedVal] = activeFacets[i];
      if (String(item[facetKey] ?? '').toLowerCase() !== expectedVal) {
        return false;
      }
    }

    if (dateKey && dateCutoffMs !== null) {
      const rawDate = item[dateKey];
      if (typeof rawDate === 'string') {
        const itemMs = Date.parse(rawDate);
        if (Number.isFinite(itemMs) && itemMs < dateCutoffMs) {
          return false;
        }
      }
    }

    if (normalizedQuery.length > 0) {
      let matched = false;
      for (let i = 0; i < searchKeys.length; i++) {
        const val = item[searchKeys[i]];
        if (val !== undefined && val !== null && String(val).toLowerCase().includes(normalizedQuery)) {
          matched = true;
          break;
        }
      }
      if (!matched) return false;
    }

    return true;
  });
}

export type ReferralStatus = 'pending' | 'approved' | 'rejected';

export interface ReferralRecord {
  id: string;
  campaignId: string;
  offerId: string;
  campaignName: string;
  referrerName: string;
  referrerId: string;
  referrerEmail: string;
  referrerUpi?: string;
  referredUserName: string;
  referredUserEmail: string;
  referredUpi?: string;
  referredUpiHash: string;
  sameUpiFlagged: boolean;
  linkedEventIdentifier: string;
  attributionModel: 'first_referrer' | 'last_referrer';
  conversionCompleted: boolean;
  payoutAmount: number;
  currency: SupportedCurrency;
  exchangeRateToInr: number;
  status: ReferralStatus;
  notes: string;
  createdAt: string;
}

export interface ReferralMetricsSummary {
  totalReferrals: number;
  pendingReferrals: number;
  approvedReferrals: number;
  rejectedReferrals: number;
  referralConversions: number;
  /** Total approved referral payouts in INR */
  approvedPayoutTotalInr: number;
  /** Total pending referral payouts in INR */
  pendingPayoutTotalInr: number;
  flaggedSameUpiCount: number;
}

export function getReferralPayoutInINR(
  referral: Pick<ReferralRecord, 'payoutAmount' | 'currency' | 'exchangeRateToInr'>,
  rates: Record<string, number | undefined> = DEFAULT_EXCHANGE_RATES_TO_INR
): number {
  const effectiveRates = {
    ...rates,
    [referral.currency]: referral.exchangeRateToInr || rates[referral.currency] || 1,
  };
  return convertToINR(referral.payoutAmount, referral.currency, effectiveRates).amountInInr;
}

export function calculateReferralMetrics(
  referrals: ReferralRecord[],
  rates: Record<string, number | undefined> = DEFAULT_EXCHANGE_RATES_TO_INR
): ReferralMetricsSummary {
  let pendingReferrals = 0;
  let approvedReferrals = 0;
  let rejectedReferrals = 0;
  let referralConversions = 0;
  let approvedPayoutTotalInr = 0;
  let pendingPayoutTotalInr = 0;
  let flaggedSameUpiCount = 0;

  for (const r of referrals) {
    const payoutInr = getReferralPayoutInINR(r, rates);
    if (r.status === 'pending') {
      pendingReferrals++;
      pendingPayoutTotalInr = roundPaise(pendingPayoutTotalInr + payoutInr);
    } else if (r.status === 'approved') {
      approvedReferrals++;
      approvedPayoutTotalInr = roundPaise(approvedPayoutTotalInr + payoutInr);
    } else if (r.status === 'rejected') {
      rejectedReferrals++;
    }

    if (r.conversionCompleted) {
      referralConversions++;
    }
    if (r.sameUpiFlagged) {
      flaggedSameUpiCount++;
    }
  }

  return {
    totalReferrals: referrals.length,
    pendingReferrals,
    approvedReferrals,
    rejectedReferrals,
    referralConversions,
    approvedPayoutTotalInr,
    pendingPayoutTotalInr,
    flaggedSameUpiCount,
  };
}

export type TrackerStatus = 'active' | 'paused' | 'testing';

export interface TrackerRecord {
  id: string;
  name: string;
  campaignId: string;
  offerId: string;
  campaignName: string;
  trackingMethod: TrackingMethod;
  partnerSource: string;
  primarySubIdParam: string;
  secondarySubIds: string[];
  trackingUrl: string;
  postbackCallbackUrl: string;
  status: TrackerStatus;
  clicks: number;
  conversions: number;
  referralConversions: number;
  avgLatencyMs: number;
  trackedPayoutInr: number;
  lastPingAt: string;
  createdAt: string;
}

export interface TrackerMetricsSummary {
  totalTrackers: number;
  activeTrackers: number;
  totalTrackedClicks: number;
  totalTrackedConversions: number;
  totalReferralConversions: number;
  avgLatencyMs: number;
  totalTrackedPayoutInr: number;
  conversionRatePercent: number;
}

export function calculateTrackerMetrics(trackers: TrackerRecord[]): TrackerMetricsSummary {
  const totalTrackers = trackers.length;
  const activeTrackers = trackers.filter((t) => t.status === 'active').length;
  let totalTrackedClicks = 0;
  let totalTrackedConversions = 0;
  let totalReferralConversions = 0;
  let totalLatency = 0;
  let totalTrackedPayoutInr = 0;

  for (const t of trackers) {
    totalTrackedClicks += t.clicks;
    totalTrackedConversions += t.conversions;
    totalReferralConversions += t.referralConversions;
    totalLatency += t.avgLatencyMs;
    totalTrackedPayoutInr = roundPaise(totalTrackedPayoutInr + t.trackedPayoutInr);
  }

  const avgLatencyMs = totalTrackers > 0 ? Math.round(totalLatency / totalTrackers) : 0;
  const conversionRatePercent =
    totalTrackedClicks > 0
      ? roundPaise((totalTrackedConversions / totalTrackedClicks) * 100)
      : 0;

  return {
    totalTrackers,
    activeTrackers,
    totalTrackedClicks,
    totalTrackedConversions,
    totalReferralConversions,
    avgLatencyMs,
    totalTrackedPayoutInr,
    conversionRatePercent,
  };
}

export interface TemplatePreviewField {
  id: string;
  key: string;
  label: string;
  type: 'text' | 'email' | 'phone' | 'number' | 'select' | 'checkbox';
  required: boolean;
  placeholder: string;
}

export interface TemplateSubmissionValidationResult {
  valid: boolean;
  missingFields: string[];
  invalidEmailFields: string[];
  normalizedValues: Record<string, string | number | boolean>;
}

/**
 * Generates realistic domain options for a template field of type 'select'
 * based on its placeholder or field key so Live Form Preview renders a functional dropdown.
 */
export function getSelectOptionsForTemplateField(
  field: Pick<TemplatePreviewField, 'key' | 'placeholder'>
): { label: string; value: string }[] {
  const rawPlaceholder = (field.placeholder || '').trim();
  const keyLower = (field.key || '').toLowerCase();

  if (rawPlaceholder.includes(',')) {
    return rawPlaceholder
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((item) => ({ label: item, value: item }));
  }

  if (keyLower.includes('employment') || keyLower.includes('occupation')) {
    const base = ['Full-Time Salaried', 'Self-Employed / Business', 'Freelance Consultant', 'Executive / Director'];
    if (rawPlaceholder && !base.includes(rawPlaceholder)) base.unshift(rawPlaceholder);
    return base.map((v) => ({ label: v, value: v }));
  }

  if (keyLower.includes('policy') || keyLower.includes('tier') || keyLower.includes('plan')) {
    const base = ['Comprehensive Zero-Dep', 'Standard Third-Party', 'Enterprise Fleet Cover'];
    if (rawPlaceholder && !base.includes(rawPlaceholder)) base.unshift(rawPlaceholder);
    return base.map((v) => ({ label: v, value: v }));
  }

  const defaults = [
    rawPlaceholder || 'Tier-1 Verified',
    'Standard Qualification',
    'Enterprise Priority',
  ];
  return Array.from(new Set(defaults)).map((v) => ({ label: v, value: v }));
}

/**
 * Builds initial sample values for the Live Form Preview from a template's fields.
 */
export function buildDefaultTemplatePreviewValues(
  fields: TemplatePreviewField[],
  populateSample: boolean = true
): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (const field of fields) {
    if (field.type === 'checkbox') {
      out[field.key] = populateSample ? true : false;
    } else if (field.type === 'select') {
      const opts = getSelectOptionsForTemplateField(field);
      out[field.key] = populateSample ? (opts[0]?.value ?? '') : '';
    } else {
      out[field.key] = populateSample ? (field.placeholder || '') : '';
    }
  }
  return out;
}

/**
 * Validates interactive Live Form Preview values against the selected template's field schema.
 */
export function validateTemplatePreviewSubmission(
  fields: TemplatePreviewField[],
  values: Record<string, string | boolean | undefined>
): TemplateSubmissionValidationResult {
  const missingFields: string[] = [];
  const invalidEmailFields: string[] = [];
  const normalizedValues: Record<string, string | number | boolean> = {};

  for (const f of fields) {
    const raw = values[f.key];
    if (f.type === 'checkbox') {
      const checked = Boolean(raw);
      normalizedValues[f.key] = checked;
      if (f.required && !checked) {
        missingFields.push(f.label);
      }
      continue;
    }

    const strVal = typeof raw === 'string' ? raw.trim() : '';
    if (f.required && strVal.length === 0) {
      missingFields.push(f.label);
      normalizedValues[f.key] = '';
      continue;
    }

    if (f.type === 'email' && strVal.length > 0 && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(strVal)) {
      invalidEmailFields.push(f.label);
    }

    if (f.type === 'number') {
      const num = Number(strVal);
      normalizedValues[f.key] = strVal.length > 0 && Number.isFinite(num) ? num : 0;
    } else {
      normalizedValues[f.key] = strVal;
    }
  }

  return {
    valid: missingFields.length === 0 && invalidEmailFields.length === 0,
    missingFields,
    invalidEmailFields,
    normalizedValues,
  };
}

export interface CampaignPermanentLinks {
  trackingUrl: {
    label: string;
    shortLabel: string;
    url: string;
    appRoute: string;
    description: string;
    statusLabel: string;
    configured: boolean;
    errorMessage: string | null;
    method: TrackingMethod;
    campaignId: string;
    offerId: string;
    requiredParams: string[];
  };
  userSubmissionUrl: {
    label: string;
    shortLabel: string;
    url: string;
    alternateShortUrl?: string;
    shortCode: string;
    appRoute: string;
    description: string;
    statusLabel: string;
    configured: boolean;
    errorMessage: string | null;
    templateId: string;
    templateName: string | null;
    campaignId: string;
    offerId: string;
    requiredParams: string[];
  };
  referralLink: {
    label: string;
    shortLabel: string;
    url: string;
    shortCode: string;
    appRoute: string;
    description: string;
    statusLabel: string;
    configured: boolean;
    errorMessage: string | null;
    referralEnabled: boolean;
    referralPayoutInr: number;
    referrerIdentityRequired: boolean;
    campaignId: string;
    offerId: string;
    requiredParams: string[];
  };
}

const SHORT_CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

function computeDeterministicShortSlug(seed: string, length: number = 8): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < seed.length; i++) {
    const ch = seed.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= ch + i * 31;
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  let out = '';
  let a = h1 >>> 0;
  let b = h2 >>> 0;
  for (let i = 0; i < length; i++) {
    const idx = ((a ^ (b >>> (i * 2))) + i * 17) >>> 0;
    out += SHORT_CODE_ALPHABET[idx % SHORT_CODE_ALPHABET.length];
    a = ((a >>> 5) | (b << 27)) >>> 0;
    b = Math.imul(b ^ a, 0xc2b2ae35) >>> 0;
  }
  return out;
}

/**
 * Generates a compact 8-character lowercase alphanumeric short code (e.g. "rgzx5b3p")
 * for a campaign's User Submission link (/l/<code> or /go/<code>) or Referral generator link (/r/<code>).
 */
export function encodeCampaignShortCode(
  campaign: Pick<CampaignRecord, 'id' | 'offerId'>,
  mode: 'submission' | 'referral' = 'submission'
): string {
  const cid = (campaign.id || '').trim().toLowerCase();
  const oid = (campaign.offerId || campaign.id || '').trim().toLowerCase();
  return computeDeterministicShortSlug(`crosx:${mode}:${cid}:${oid}`, 8);
}

/**
 * Generates a compact 8-character lowercase alphanumeric short code for an influencer's
 * customized payout-split referral submission link (/l/<code>), which also acts as the Referral ID (sub_id).
 */
export function encodeCustomReferralShortCode(params: {
  campaignId: string;
  referrerUpi: string;
  userPayoutInr: number;
  referrerPayoutInr: number;
}): string {
  const cid = params.campaignId.trim().toLowerCase();
  const upi = params.referrerUpi.trim().toLowerCase();
  const uPay = roundPaise(params.userPayoutInr);
  const rPay = roundPaise(params.referrerPayoutInr);
  return computeDeterministicShortSlug(
    `crosx:refsplit:${cid}:${upi}:${uPay}:${rPay}`,
    8
  );
}

/**
 * Generates a clean PascalCase alphanumeric URL slug from a campaign name
 * so campaign submission links read like `https://crosmo.crosx.in/AngelOne/Campaign`
 * or `https://crosmo.crosx.in/Upstox/Campaign`.
 * When `allCampaigns` is provided and another campaign collides on the same slug,
 * appends a compact deterministic suffix to prevent route ambiguity.
 */
export function buildCampaignUrlSlug(
  campaign: Pick<CampaignRecord, 'id' | 'offerId' | 'name'> | string,
  allCampaigns?: Pick<CampaignRecord, 'id' | 'offerId' | 'name'>[]
): string {
  const rawName =
    typeof campaign === 'string'
      ? campaign
      : campaign.name || campaign.offerId || campaign.id || 'Offer';

  const toPascalSlug = (input: string): string => {
    const words = (input || '')
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .split(/[^a-zA-Z0-9]+/)
      .filter(Boolean);
    if (words.length === 0) return 'Offer';
    const joined = words
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join('');
    return joined.slice(0, 64) || 'Offer';
  };

  const baseSlug = toPascalSlug(rawName);
  if (typeof campaign === 'string' || !Array.isArray(allCampaigns) || allCampaigns.length <= 1) {
    return baseSlug;
  }

  const lowerBase = baseSlug.toLowerCase();
  const colliding = allCampaigns.filter(
    (c) => toPascalSlug(c.name || c.offerId || c.id || 'Offer').toLowerCase() === lowerBase
  );
  if (colliding.length <= 1) return baseSlug;

  const index = colliding.findIndex((c) => c.id === campaign.id);
  if (index <= 0) return baseSlug;
  return `${baseSlug}${index + 1}`;
}

/**
 * Resolves a campaign from a campaign-name URL slug (e.g. `AngelOne`, `angelone`, `upstox`)
 * used in `/{CampaignName}/Campaign`. Case-insensitive and separator-tolerant, with
 * deterministic fallback to offerId, campaign ID, or legacy shortCode.
 */
export function resolveCampaignBySlug(
  slug: string,
  campaigns: CampaignRecord[]
): CampaignRecord | null {
  const raw = decodeURIComponent((slug || '').trim());
  if (!raw || !Array.isArray(campaigns) || campaigns.length === 0) {
    return null;
  }

  const normalizeKey = (val: string) =>
    val
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9]/g, '')
      .toLowerCase();

  const targetLower = raw.toLowerCase();
  const targetNorm = normalizeKey(raw);
  if (!targetNorm) return null;

  // Prefer active campaigns first when multiple campaigns exist
  const prioritized = [...campaigns].sort((a, b) => {
    const aActive = a.status === 'active' ? 0 : 1;
    const bActive = b.status === 'active' ? 0 : 1;
    return aActive - bActive;
  });

  // 1. Exact disambiguated slug match (including collision suffix like Upstox2)
  for (const camp of prioritized) {
    const uniqueSlug = buildCampaignUrlSlug(camp, campaigns).toLowerCase();
    if (uniqueSlug === targetLower || normalizeKey(uniqueSlug) === targetNorm) {
      return camp;
    }
  }

  // 2. Base campaign name slug match (e.g. "Angel One" <-> "AngelOne" / "angelone" / "angel-one")
  for (const camp of prioritized) {
    if (normalizeKey(camp.name) === targetNorm) {
      return camp;
    }
  }

  // 3. Brand match (e.g. "/Upstox/Campaign" matching brand "Upstox")
  for (const camp of prioritized) {
    if (camp.brand && normalizeKey(camp.brand) === targetNorm) {
      return camp;
    }
  }

  // 4. Prefix match on campaign name (e.g. "/Upstox/Campaign" matching "Upstox Demat")
  for (const camp of prioritized) {
    const campNorm = normalizeKey(camp.name);
    if (campNorm.startsWith(targetNorm) && targetNorm.length >= 3) {
      return camp;
    }
  }

  // 5. Fallback to shortCode, id, or offerId
  const byShort = resolveCampaignByShortCode(raw, prioritized);
  if (byShort) return byShort.campaign;

  return null;
}

/**
 * Checks whether a pathname is a public user/tracker route that should not trigger
 * authenticated admin panel API calls.
 */
export function isPublicCrosXRoutePath(pathname: string): boolean {
  const path = (pathname || '').trim();
  if (!path) return false;
  if (
    path === '/' ||
    path === '/login' ||
    path === '/reset-password' ||
    path.startsWith('/track/') ||
    path.startsWith('/l/') ||
    path.startsWith('/r/') ||
    path.startsWith('/go/')
  ) {
    return true;
  }
  return /^\/[^/]+\/campaign\/?$/i.test(path);
}

/**
 * Resolves a campaign from a short code (/l/[code], /go/[code], or /r/[code]).
 */
export function resolveCampaignByShortCode(
  shortCode: string,
  campaigns: CampaignRecord[]
): {
  campaign: CampaignRecord;
  mode: 'submission' | 'referral';
} | null {
  const clean = (shortCode || '').trim().toLowerCase();
  if (!clean || !Array.isArray(campaigns) || campaigns.length === 0) {
    return null;
  }

  for (const camp of campaigns) {
    if (encodeCampaignShortCode(camp, 'submission') === clean) {
      return { campaign: camp, mode: 'submission' };
    }
    if (encodeCampaignShortCode(camp, 'referral') === clean) {
      return { campaign: camp, mode: 'referral' };
    }
  }

  for (const camp of campaigns) {
    if (
      camp.id.trim().toLowerCase() === clean ||
      (camp.offerId || '').trim().toLowerCase() === clean
    ) {
      return { campaign: camp, mode: 'submission' };
    }
  }

  return null;
}

const SINGLE_PASS_REDIRECT_MACRO_REGEX =
  /\{(c|click_id|upi|upi_id|x|sub_id|ref_id|referrer_id|offer_id|campaign_id|event|timestamp)\}/gi;

/**
 * Pure helper: Normalizes a campaign's step-by-step process instructions and custom warning notice
 * for consistent display across Campaign Creation, Submission (/l/[code]), Referral (/r/[code]),
 * and Universal Campaign Tracker (/track/campaign) surfaces.
 */
/**
 * Formats a user cashback payout amount cleanly (e.g. ₹100 or ₹150 or ₹15.50)
 * and replaces any case-insensitive {PAYOUT} placeholder inside campaign step text.
 * Avoids duplicate currency symbols when admin writes "₹{PAYOUT}" or "Rs.{PAYOUT}".
 */
export function interpolateCampaignStepPayout(
  text: string,
  userPayoutInr?: number | null
): string {
  if (!text || !/\{payout\}/i.test(text)) return text;
  if (
    typeof userPayoutInr !== 'number' ||
    !Number.isFinite(userPayoutInr) ||
    userPayoutInr < 0
  ) {
    return text;
  }
  const rounded = roundPaise(userPayoutInr);
  const formattedNumber = Number.isInteger(rounded)
    ? String(rounded)
    : rounded.toFixed(2);
  const formattedWithSymbol = `₹${formattedNumber}`;

  // If the admin already typed ₹{PAYOUT} or Rs {PAYOUT} or INR {PAYOUT}, keep their prefix without doubling ₹
  return text.replace(
    /(₹\s*|Rs\.?\s*|INR\s*)?\{payout\}/gi,
    (_match, prefix?: string) =>
      prefix ? `${prefix}${formattedNumber}` : formattedWithSymbol
  );
}

export function resolveCampaignProcessAndWarning(
  campaign?: Pick<
    CampaignRecord,
    'name' | 'brand' | 'processSteps' | 'warningNotice' | 'payableEventId' | 'conversionEvents'
  > & {
    payoutAmount?: number;
    currency?: SupportedCurrency;
    exchangeRateToInr?: number;
  } | null,
  options?: {
    userPayoutInr?: number | null;
  }
): {
  steps: string[];
  warningNotice: string;
  hasCustomSteps: boolean;
  hasCustomWarning: boolean;
} {
  const cleanLine = (raw: string, maxLen: number) =>
    (raw || '')
      .replace(/[\u0000-\u001F\u007F]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, maxLen);

  let resolvedPayoutInr: number | null =
    typeof options?.userPayoutInr === 'number' &&
    Number.isFinite(options.userPayoutInr) &&
    options.userPayoutInr >= 0
      ? options.userPayoutInr
      : null;

  if (resolvedPayoutInr === null && campaign && typeof campaign.payoutAmount === 'number') {
    const rate =
      campaign.currency && campaign.currency !== 'INR'
        ? campaign.exchangeRateToInr || DEFAULT_EXCHANGE_RATES_TO_INR[campaign.currency] || 1
        : 1;
    resolvedPayoutInr = roundPaise(campaign.payoutAmount * rate);
  }

  const customSteps = Array.isArray(campaign?.processSteps)
    ? campaign.processSteps
        .map((s) =>
          interpolateCampaignStepPayout(cleanLine(String(s || ''), 280), resolvedPayoutInr)
        )
        .filter((s) => s.length > 0)
        .slice(0, 12)
    : [];

  const customWarning = interpolateCampaignStepPayout(
    cleanLine(campaign?.warningNotice || '', 600),
    resolvedPayoutInr
  );
  const brandLabel = cleanLine(campaign?.brand || campaign?.name || 'the offer partner', 80);
  const eventLabel = campaign
    ? resolveCampaignEventDisplayName(campaign as CampaignRecord, campaign.payableEventId)
    : 'offer event';

  const fallbackSteps = [
    'Enter your valid UPI ID (VPA) and required details accurately in the offer form.',
    `Complete the ${eventLabel} step on ${brandLabel} in the same session without switching devices or clearing cookies.`,
    'Once the event is verified, your INR cashback is settled directly to your registered UPI ID.',
  ];

  return {
    steps: customSteps.length > 0 ? customSteps : fallbackSteps,
    warningNotice: customWarning,
    hasCustomSteps: customSteps.length > 0,
    hasCustomWarning: customWarning.length > 0,
  };
}

/**
 * Pure O(1) indexed lookup table for high-throughput tracking & postback resolution.
 * Replaces repeated O(N) linear array scans with constant-time Hash Map access.
 */
export interface TrackingLookupIndex<
  TCampaign extends { id: string; offerId: string },
  TClick extends { clickId: string; campaignId: string },
  TSubmission extends { clickId?: string; campaignId: string },
> {
  campaignById: Map<string, TCampaign>;
  campaignByOfferId: Map<string, TCampaign>;
  campaignByShortCode: Map<string, TCampaign>;
  clickByClickId: Map<string, TClick>;
  submissionByClickId: Map<string, TSubmission>;
  resolveCampaign: (key?: string | null) => TCampaign | null;
}

export function buildTrackingLookupIndex<
  TCampaign extends { id: string; offerId: string },
  TClick extends { clickId: string; campaignId: string },
  TSubmission extends { clickId?: string; campaignId: string },
>(
  campaigns: TCampaign[],
  clicks: TClick[] = [],
  submissions: TSubmission[] = []
): TrackingLookupIndex<TCampaign, TClick, TSubmission> {
  const campaignById = new Map<string, TCampaign>();
  const campaignByOfferId = new Map<string, TCampaign>();
  const campaignByShortCode = new Map<string, TCampaign>();

  for (let i = 0; i < campaigns.length; i++) {
    const c = campaigns[i];
    if (!c) continue;
    if (c.id) {
      campaignById.set(c.id.toLowerCase(), c);
      campaignByShortCode.set(encodeCampaignShortCode(c).toLowerCase(), c);
    }
    if (c.offerId) {
      campaignByOfferId.set(c.offerId.toLowerCase(), c);
    }
  }

  const clickByClickId = new Map<string, TClick>();
  for (let i = 0; i < clicks.length; i++) {
    const clk = clicks[i];
    if (clk?.clickId) {
      const k = clk.clickId.trim().toLowerCase();
      if (!clickByClickId.has(k)) clickByClickId.set(k, clk);
    }
  }

  const submissionByClickId = new Map<string, TSubmission>();
  for (let i = 0; i < submissions.length; i++) {
    const sub = submissions[i];
    if (sub?.clickId) {
      const k = sub.clickId.trim().toLowerCase();
      if (!submissionByClickId.has(k)) submissionByClickId.set(k, sub);
    }
  }

  return {
    campaignById,
    campaignByOfferId,
    campaignByShortCode,
    clickByClickId,
    submissionByClickId,
    resolveCampaign(key?: string | null): TCampaign | null {
      const clean = (key || '').trim().toLowerCase();
      if (!clean) return null;
      return (
        campaignById.get(clean) ||
        campaignByOfferId.get(clean) ||
        campaignByShortCode.get(clean) ||
        null
      );
    },
  };
}

/**
 * Builds the final Advertiser Destination Redirect URL upon User Campaign Form Submission.
 * High-speed single-pass macro engine:
 * - Sends ONLY Click ID (c / click_id = User's normalized UPI ID) and Sub ID (x / sub_id = Referral ID or 'direct').
 * - NEVER injects internal campaign_id, offer_id, event, or extra parameters; preserves all client URL params untouched.
 */
export function buildAdvertiserRedirectUrl(
  campaign: Pick<
    CampaignRecord,
    'id' | 'offerId' | 'trackingUrl' | 'trackingMethod'
  >,
  userUpiId: string,
  referralId?: string | null
): string {
  const offerId = (campaign.offerId || campaign.id || '').trim();
  const method = campaign.trackingMethod || 'S2S';
  const rawBase =
    campaign.trackingUrl && campaign.trackingUrl.trim().length > 0
      ? campaign.trackingUrl.trim()
      : buildExampleTrackingUrl(method, offerId);

  const cleanUpi = userUpiId.trim().toLowerCase();
  const cleanRefId =
    referralId && referralId.trim().length > 0 && referralId.trim() !== '—'
      ? referralId.trim()
      : 'direct';

  const encodedUpi = encodeURIComponent(cleanUpi);
  const encodedRef = encodeURIComponent(cleanRefId);

  let hadClickMacro = false;
  let hadSubMacro = false;

  const resolved = rawBase.replace(
    SINGLE_PASS_REDIRECT_MACRO_REGEX,
    (_match, rawToken: string) => {
      switch (rawToken.toLowerCase()) {
        case 'c':
        case 'click_id':
        case 'upi':
        case 'upi_id':
          hadClickMacro = true;
          return encodedUpi;
        case 'x':
        case 'sub_id':
        case 'ref_id':
        case 'referrer_id':
          hadSubMacro = true;
          return encodedRef;
        default:
          // Never overwrite client-side tokens or inject CrosX internal IDs
          return _match;
      }
    }
  );

  if (hadClickMacro && hadSubMacro) {
    return resolved;
  }

  try {
    const parsed = new URL(resolved);
    if (!hadClickMacro) {
      if (parsed.searchParams.has('c')) {
        parsed.searchParams.set('c', cleanUpi);
      } else {
        parsed.searchParams.set('click_id', cleanUpi);
      }
    }
    if (!hadSubMacro) {
      if (parsed.searchParams.has('sub_id')) {
        parsed.searchParams.set('sub_id', cleanRefId);
      } else if (parsed.searchParams.has('x')) {
        parsed.searchParams.set('x', cleanRefId);
      } else {
        parsed.searchParams.set('sub1', cleanRefId);
      }
    }
    return parsed.toString();
  } catch {
    const sep = resolved.includes('?') ? '&' : '?';
    const extra: string[] = [];
    if (!hadClickMacro) {
      extra.push(`click_id=${encodedUpi}`);
    }
    if (!hadSubMacro) {
      extra.push(`sub1=${encodedRef}`);
    }
    return extra.length > 0 ? `${resolved}${sep}${extra.join('&')}` : resolved;
  }
}

/**
 * Encodes an advertiser destination URL into an obfuscated, anti-extension,
 * anti-redirect-analyzer stealth deep-link payload so the raw URL never appears
 * in the DOM, HTML attributes, or HTTP 301/302 Location headers.
 */
function deriveStealthStreamByte(
  keyBytes: Uint8Array,
  nonceBytes: Uint8Array,
  index: number
): number {
  let h = (0x811c9dc5 ^ index) >>> 0;
  for (let k = 0; k < keyBytes.length; k++) {
    h ^= keyBytes[k];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  for (let n = 0; n < nonceBytes.length; n++) {
    h ^= nonceBytes[n] ^ ((index * 31 + n) & 0xff);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  h ^= h >>> 15;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  return (h >>> ((index % 4) * 8)) & 0xff;
}

function computeStealthTagHex(
  keyBytes: Uint8Array,
  nonceBytes: Uint8Array,
  cipherBytes: Uint8Array
): string {
  let h1 = 0x811c9dc5 >>> 0;
  let h2 = 0x9e3779b9 >>> 0;
  for (const b of keyBytes) {
    h1 = Math.imul(h1 ^ b, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (b + 0x5a), 0x85ebca6b) >>> 0;
  }
  for (const b of nonceBytes) {
    h1 = Math.imul(h1 ^ b, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (b + 0x3c), 0x85ebca6b) >>> 0;
  }
  for (let i = 0; i < cipherBytes.length; i++) {
    const b = cipherBytes[i];
    h1 = Math.imul(h1 ^ (b + i), 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ ((b << 1) ^ i), 0x85ebca6b) >>> 0;
  }
  return (
    h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0')
  );
}

export function encodeStealthDeepLinkPayload(
  destinationUrl: string,
  shortCode: string
): string {
  const key = `crosx_stealth_dl_${(shortCode || 'hop').trim().toLowerCase()}_v3`;
  const encoder = new TextEncoder();
  const keyBytes = encoder.encode(key);
  const plainBytes = encoder.encode(destinationUrl.trim());
  const nonceVal = getSecureUint32();
  const nonceBytes = new Uint8Array([
    (nonceVal >>> 24) & 0xff,
    (nonceVal >>> 16) & 0xff,
    (nonceVal >>> 8) & 0xff,
    nonceVal & 0xff,
  ]);
  const cipherBytes = new Uint8Array(plainBytes.length);
  for (let i = 0; i < plainBytes.length; i++) {
    cipherBytes[i] =
      plainBytes[i] ^ deriveStealthStreamByte(keyBytes, nonceBytes, i);
  }
  const nonceHex = Array.from(nonceBytes, (b) =>
    b.toString(16).padStart(2, '0')
  ).join('');
  const cipherHex = Array.from(cipherBytes, (b) =>
    b.toString(16).padStart(2, '0')
  ).join('');
  const macHex = computeStealthTagHex(keyBytes, nonceBytes, cipherBytes);
  return `cxdl2_${nonceHex}_${cipherHex}_${macHex}`;
}

/**
 * Decodes a stealth deep-link token back into the destination URL inside memory
 * only at the exact millisecond of deep-link execution.
 */
export function decodeStealthDeepLinkPayload(
  stealthToken: string,
  shortCode: string
): string | null {
  if (!stealthToken) return null;

  if (stealthToken.startsWith('cxdl2_')) {
    const parts = stealthToken.split('_');
    if (parts.length !== 4) return null;
    const [, nonceHex, cipherHex, macHex] = parts;
    if (
      nonceHex.length !== 8 ||
      !cipherHex ||
      cipherHex.length % 2 !== 0 ||
      macHex.length !== 16 ||
      !/^[0-9a-f]+$/i.test(nonceHex + cipherHex + macHex)
    ) {
      return null;
    }
    const key = `crosx_stealth_dl_${(shortCode || 'hop').trim().toLowerCase()}_v3`;
    const encoder = new TextEncoder();
    const keyBytes = encoder.encode(key);
    const nonceBytes = new Uint8Array(4);
    for (let i = 0; i < 4; i++) {
      nonceBytes[i] = parseInt(nonceHex.slice(i * 2, i * 2 + 2), 16);
    }
    const cipherBytes = new Uint8Array(cipherHex.length / 2);
    for (let i = 0; i < cipherBytes.length; i++) {
      cipherBytes[i] = parseInt(cipherHex.slice(i * 2, i * 2 + 2), 16);
    }
    const expectedMac = computeStealthTagHex(keyBytes, nonceBytes, cipherBytes);
    let diff = 0;
    const lowMac = macHex.toLowerCase();
    for (let i = 0; i < 16; i++) {
      diff |= lowMac.charCodeAt(i) ^ expectedMac.charCodeAt(i);
    }
    if (diff !== 0) return null;

    const plainBytes = new Uint8Array(cipherBytes.length);
    for (let i = 0; i < cipherBytes.length; i++) {
      plainBytes[i] =
        cipherBytes[i] ^ deriveStealthStreamByte(keyBytes, nonceBytes, i);
    }
    try {
      return new TextDecoder().decode(plainBytes);
    } catch {
      return null;
    }
  }

  if (!stealthToken.startsWith('cxdl1_')) return null;
  const hex = stealthToken.slice(6);
  if (!hex || hex.length % 2 !== 0) return null;
  const key = `crosx_stealth_dl_${(shortCode || 'hop').trim().toLowerCase()}_v2`;
  let out = '';
  for (let i = 0; i < hex.length; i += 2) {
    const byteIdx = i / 2;
    const byteVal = parseInt(hex.slice(i, i + 2), 16);
    if (Number.isNaN(byteVal)) return null;
    const chCode =
      byteVal ^ key.charCodeAt(byteIdx % key.length) ^ ((byteIdx * 13) & 0xff);
    out += String.fromCharCode(chCode);
  }
  return out;
}

/**
 * Converts an HTTPS advertiser destination URL into an Android Chrome Intent Deep-Link
 * (`intent://host/path#Intent;scheme=https;S.browser_fallback_url=...;end`) when on Android,
 * or preserves custom app deep-link schemes (`intent://`, `upi://`, `market://`, `tg://`).
 */
export function buildAndroidIntentDeepLinkUrl(destinationUrl: string): string {
  const trimmed = destinationUrl.trim();
  if (/^(intent|upi|market|tg|whatsapp|phonepe|paytmmp|gpay):\/\//i.test(trimmed)) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    const scheme = parsed.protocol.replace(':', '') || 'https';
    const hostAndPath = `${parsed.host}${parsed.pathname}${parsed.search}${parsed.hash}`;
    const fallbackEncoded = encodeURIComponent(trimmed);
    return `intent://${hostAndPath}#Intent;scheme=${scheme};action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;S.browser_fallback_url=${fallbackEncoded};end`;
  } catch {
    return trimmed;
  }
}

/**
 * Resolves the effective referral payout in INR for a campaign, respecting
 * campaign-specific custom payout override rules when enabled.
 */
export function getCampaignEffectiveReferralPayoutInINR(
  campaign: CampaignRecord,
  rates: Record<string, number | undefined> = DEFAULT_EXCHANGE_RATES_TO_INR,
  eventIdentifier?: string
): {
  amountInr: number;
  isCustomOverride: boolean;
  eventIdentifier: string;
} {
  const targetEvent =
    eventIdentifier ||
    campaign.advancedOptions?.referralLinkedEventId ||
    campaign.payableEventId ||
    campaign.conversionEvents[0]?.identifier ||
    'conversion';

  if (
    campaign.advancedOptions?.customPayoutEnabled &&
    Array.isArray(campaign.advancedOptions.customPayoutOverrides) &&
    campaign.advancedOptions.customPayoutOverrides.length > 0
  ) {
    const matchedOverride =
      campaign.advancedOptions.customPayoutOverrides.find(
        (rule) =>
          rule.eventIdentifier.toLowerCase() === targetEvent.toLowerCase()
      ) || campaign.advancedOptions.customPayoutOverrides[0];

    if (matchedOverride && matchedOverride.referralPayoutInr > 0) {
      return {
        amountInr: roundPaise(matchedOverride.referralPayoutInr),
        isCustomOverride: true,
        eventIdentifier: matchedOverride.eventIdentifier,
      };
    }
  }

  return {
    amountInr: getCampaignReferralPayoutInINR(campaign, rates),
    isCustomOverride: false,
    eventIdentifier: targetEvent,
  };
}

/**
 * Generates the three primary campaign links (Main Advertiser URL, User Submission Short URL, Referral Short URL)
 * for All Campaigns and Campaign Details views.
 */
export function buildCampaignPermanentLinks(
  campaign: CampaignRecord,
  options?: {
    templateName?: string | null;
    templateExists?: boolean;
    referrerId?: string;
    rates?: Record<string, number | undefined>;
    origin?: string;
    allCampaigns?: Pick<CampaignRecord, 'id' | 'offerId' | 'name'>[];
  }
): CampaignPermanentLinks {
  const offerId = (campaign.offerId || campaign.id).trim();
  const method = campaign.trackingMethod || 'S2S';
  const rates = options?.rates ?? DEFAULT_EXCHANGE_RATES_TO_INR;
  const baseOrigin = (options?.origin || 'https://crosmo.crosx.in').replace(
    /\/+$/,
    ''
  );

  // 1. Main Advertiser URL (Primary campaign tracking / redirect destination URL)
  const rawTrackingUrl =
    campaign.trackingUrl && campaign.trackingUrl.trim().length > 0
      ? campaign.trackingUrl.trim()
      : buildExampleTrackingUrl(method, offerId);

  const trackingConfigured =
    campaign.status !== 'draft' &&
    Boolean(campaign.clickTrackingEnabled) &&
    rawTrackingUrl.startsWith('http');

  const trackingErrorMessage = !trackingConfigured
    ? campaign.status === 'draft'
      ? 'Campaign is currently in Draft status. Publish or activate the campaign in Wizard Step 06 to enable live advertiser click redirects.'
      : !campaign.clickTrackingEnabled
        ? 'Click tracking is disabled for this campaign. Enable Click Tracking in Wizard Step 02.'
        : 'Valid HTTPS advertiser tracking URL is not configured.'
    : null;

  const trackingRequiredParams =
    method === 'Offer Code'
      ? ['click_id={user_upi}', 'sub1={referral_id}', 'code={x}']
      : method === 'Browser Pixel'
        ? ['click_id={user_upi}', 'sub1={referral_id}', 'timestamp={timestamp}']
        : ['click_id={user_upi} ({c})', 'sub1={referral_id} ({x})'];

  // 2. User Submission URL (Campaign-name branded URL: /{CampaignName}/Campaign -> Opens Lead & UPI Intake Form)
  const templateExists =
    options?.templateExists ?? Boolean(campaign.templateId && campaign.templateId.trim().length > 0);
  const templateName = options?.templateName ?? null;
  const subShortCode = encodeCampaignShortCode(campaign, 'submission');
  const campaignSlug = buildCampaignUrlSlug(campaign, options?.allCampaigns);
  const campaignTrackerAppRoute = `/${campaignSlug}/Campaign`;
  const submissionUrl = templateExists
    ? `${baseOrigin}/${campaignSlug}/Campaign`
    : 'Unavailable — No valid Template ID bound to this campaign';

  const submissionErrorMessage = !templateExists
    ? `Campaign ${campaign.id} (${offerId}) does not have a valid bound Template ID. Bind an active lead intake template in Wizard Step 03.`
    : null;

  // 3. Referral Short URL (Opens Campaign Selector + Custom Payout Split Referral Link Generator)
  const effectiveRef = getCampaignEffectiveReferralPayoutInINR(campaign, rates);
  const refPayoutInr = effectiveRef.amountInr;
  const rawReferralPayout = Number(campaign.referralPayout) || 0;
  const overrideHasReferral = (campaign.advancedOptions?.customPayoutOverrides || []).some(
    (o) => Number(o.referralPayoutInr) > 0
  );
  const referralEnabled =
    Boolean(campaign.advancedOptions?.referralFeaturesEnabled) ||
    refPayoutInr > 0 ||
    rawReferralPayout > 0 ||
    overrideHasReferral;
  const refEvent = effectiveRef.eventIdentifier;
  const refShortCode = encodeCampaignShortCode(campaign, 'referral');
  const referralTrackerAppRoute = `/r/${refShortCode}`;
  const referralUrl = `${baseOrigin}/r/${refShortCode}`;

  const referralErrorMessage = !referralEnabled
    ? `Referral tracking and payouts are not configured for ${campaign.id} (${offerId}). Set a Referral Payout (> ₹0) or enable Referral Features in Wizard Step 04/05.`
    : null;

  return {
    trackingUrl: {
      label: '1. Main Advertiser URL',
      shortLabel: 'Main Advertiser URL',
      url: rawTrackingUrl,
      appRoute: rawTrackingUrl,
      description: `Destination Advertiser URL for ${campaign.id} (${offerId}). On form submit, user is automatically redirected here with Click ID ({c}) = User UPI ID and Sub ID ({x}) = Referral ID.`,
      statusLabel: trackingConfigured
        ? `Configured · ${method} Redirect Active`
        : campaign.status === 'draft'
          ? 'Not Configured · Draft Campaign'
          : 'Click Tracking Paused',
      configured: trackingConfigured,
      errorMessage: trackingErrorMessage,
      method,
      campaignId: campaign.id,
      offerId,
      requiredParams: trackingRequiredParams,
    },
    userSubmissionUrl: {
      label: '2. User Submission URL',
      shortLabel: 'User Submission URL',
      url: submissionUrl,
      alternateShortUrl: templateExists ? `${baseOrigin}/l/${subShortCode}` : undefined,
      shortCode: subShortCode,
      appRoute: campaignTrackerAppRoute,
      description: templateExists
        ? `Branded Campaign Submission Link (/${campaignSlug}/Campaign) bound to Template ${campaign.templateId}${templateName ? ` (${templateName})` : ''}. Collects User UPI ID & details, passes Click ID = User UPI ID, and redirects immediately to the Advertiser Destination URL.`
        : 'User Submission Link requires a valid Template ID bound to this campaign.',
      statusLabel: templateExists
        ? `Campaign Link · /${campaignSlug}/Campaign`
        : 'Not Configured · Missing Template',
      configured: templateExists,
      errorMessage: submissionErrorMessage,
      templateId: campaign.templateId,
      templateName,
      campaignId: campaign.id,
      offerId,
      requiredParams: ['click_id = User UPI ID', 'sub_id = direct / Referral ID'],
    },
    referralLink: {
      label: '3. Referral URL',
      shortLabel: 'Referral URL',
      url: referralUrl,
      shortCode: refShortCode,
      appRoute: referralTrackerAppRoute,
      description: referralEnabled
        ? `Referral Generator Link (/r/${refShortCode} · Default Referral Pool ${formatINR(refPayoutInr)}${effectiveRef.isCustomOverride ? ' [Custom Override]' : ''} on ${refEvent}). Influencers select campaign, customize User + Referrer payout split, and generate a branded /${campaignSlug}/Campaign?ref=<code> submission link.`
        : 'Referral attribution is not enabled for this campaign.',
      statusLabel: referralEnabled
        ? `Referral Portal · /r/${refShortCode}`
        : 'Not Configured · Referral Disabled',
      configured: referralEnabled,
      errorMessage: referralErrorMessage,
      referralEnabled,
      referralPayoutInr: refPayoutInr,
      referrerIdentityRequired: true,
      campaignId: campaign.id,
      offerId,
      requiredParams: ['click_id = User UPI ID', 'sub_id = Referral ID'],
    },
  };
}

/**
 * Masks an email address for table display while preserving domain visibility.
 */
export function maskEmailAddress(email: string, mask: boolean = true): string {
  if (!email || !email.includes('@')) return email || '—';
  if (!mask) return email;
  const [local, domain] = email.split('@');
  if (local.length <= 2) return `${local[0] ?? '*'}***@${domain}`;
  return `${local.slice(0, 3)}***@${domain}`;
}

/**
 * Masks the last octet of an IPv4 address or trailing hextets of an IPv6 address when privacy masking is enabled.
 */
export function maskIpAddress(ip: string | undefined | null, mask: boolean = false): string {
  if (!ip || ip.trim().length === 0 || ip === '—') return '—';
  const clean = ip.trim();
  if (!mask) return clean;
  const parts = clean.split('.');
  if (parts.length === 4 && !clean.includes(':')) {
    return `${parts[0]}.${parts[1]}.${parts[2]}.xxx`;
  }
  if (clean.includes(':')) {
    const v6Parts = clean.split(':').filter((p) => p.length > 0);
    if (v6Parts.length >= 2) {
      return `${v6Parts.slice(0, Math.min(3, v6Parts.length)).join(':')}:xxxx`;
    }
    return '::xxxx';
  }
  return clean;
}

export type ConversionTrackingStatus =
  | 'Delivered'
  | 'Dispatched'
  | 'Queued'
  | 'Failed'
  | 'Retrying'
  | 'Not Configured';

export interface PostbackMethodAdapterConfig {
  method: TrackingMethod;
  enabled: boolean;
  endpointPath: string;
  httpVerb: 'GET' | 'POST';
  authScheme: 'HMAC-SHA256' | 'Bearer Token' | 'Signed Query' | 'Origin CORS + Consent' | 'Promo Code Verification';
  description: string;
}

export interface UnifiedPostbackRequest {
  method: TrackingMethod;
  mode: 'simulation' | 'production';
  clickId: string;
  offerId?: string;
  campaignId?: string;
  subId?: string;
  event: string;
  status?: 'approved' | 'verified' | 'rejected' | 'pending';
  payout?: number;
  currency?: SupportedCurrency;
  txId?: string;
  ip?: string;
  timestamp?: string | number;
  clickTimestamp?: string;
  offerCode?: string;
  authTokenVerified?: boolean;
}

export interface UnifiedPostbackNormalizedEvent {
  canonicalEndpoint: string;
  adapterMethod: TrackingMethod;
  mode: 'simulation' | 'production';
  idempotencyKey: string;
  campaignId: string;
  offerId: string;
  clickId: string;
  subId: string;
  event: string;
  conversionStatus: 'approved' | 'pending' | 'chargeback';
  contractualPayoutInr: number;
  advertiserPayoutInr: number;
  payoutDefaultedFromCampaign: boolean;
  clientSuppliedPayoutIgnored: boolean;
  resolvedClickIp: string;
  ipDefaulted: boolean;
  timestampUtc: string;
  clickTimestampUtc: string;
  timestampDefaulted: boolean;
  txId: string;
}

export interface UnifiedPostbackEvaluationResult {
  ok: boolean;
  statusCode: number;
  mode: 'simulation' | 'production';
  trackingStatus: ConversionTrackingStatus;
  idempotencyKey: string;
  duplicateBlocked: boolean;
  capExceededBlocked: boolean;
  isPayableEvent: boolean;
  payoutIssuedInr: number;
  resolvedClickIp: string;
  validationErrors: string[];
  normalizedEvent: UnifiedPostbackNormalizedEvent;
}

/**
 * Shared Unified Postback & Multi-Method Event Processing Pipeline.
 * Normalizes S2S, GET, Browser Pixel, CRM, and Offer Code events into one canonical contract,
 * resolves campaign automatically from Click ID when Offer ID is omitted, applies smart fallbacks
 * for omitted Payout, Timestamp (click + conversion), and IPv4/IPv6 IP, enforces idempotency and
 * campaign caps, and never issues payouts in simulation mode.
 */
export function evaluateUnifiedPostbackEvent(
  req: UnifiedPostbackRequest,
  context: {
    canonicalEndpointUrl: string;
    globalEnabled: boolean;
    enabledMethods?: Record<TrackingMethod, boolean>;
    campaigns: CampaignRecord[];
    existingClicks: {
      clickId: string;
      campaignId: string;
      ipAddress: string;
      subId?: string;
      timestamp?: string;
    }[];
    existingConversions: {
      conversionId: string;
      clickId: string;
      eventType: string;
      campaignId: string;
      status?: string;
    }[];
    rates?: Record<string, number | undefined>;
  }
): UnifiedPostbackEvaluationResult {
  const validationErrors: string[] = [];
  const rates = context.rates ?? DEFAULT_EXCHANGE_RATES_TO_INR;
  const cleanOfferId = sanitizeMacroParam(req.offerId);
  const cleanCampaignId = sanitizeMacroParam(req.campaignId);
  const cleanClickId = sanitizeMacroParam(req.clickId);
  const cleanSubId = sanitizeMacroParam(req.subId);
  const cleanEvent = sanitizeMacroParam(req.event);
  const cleanTxId =
    sanitizeMacroParam(req.txId) || `tx_${cleanClickId || 'anon'}_${cleanEvent || 'evt'}`;

  // 1. Check Global Postback & Method Adapter enablement
  if (!context.globalEnabled) {
    validationErrors.push('Global Postback master switch is currently disabled.');
  }
  if (context.enabledMethods && context.enabledMethods[req.method] === false) {
    validationErrors.push(`Tracking method adapter "${req.method}" is disabled in Global Postback configuration.`);
  }

  // 2. Resolve Click ID first (exact composite Click ID first, then base UPI fallback for legacy postbacks)
  const parsedIncomingClick = parseCompositeClickId(cleanClickId);
  const matchedClick = cleanClickId
    ? context.existingClicks.find(
        (clk) => clk.clickId.toLowerCase() === cleanClickId.toLowerCase()
      ) ||
      context.existingClicks.find(
        (clk) =>
          parsedIncomingClick.baseUpi.length > 0 &&
          parseCompositeClickId(clk.clickId).baseUpi === parsedIncomingClick.baseUpi
      )
    : undefined;

  // 3. Resolve Campaign by internal Offer ID / Campaign ID, or fall back to matched Click
  // (so if an advertiser sends their own external offer_id like "36325", Click ID still resolves our internal campaign cleanly)
  let campaign: CampaignRecord | undefined;
  if (cleanOfferId || cleanCampaignId) {
    campaign = context.campaigns.find(
      (c) =>
        (cleanOfferId && c.offerId.toLowerCase() === cleanOfferId.toLowerCase()) ||
        (cleanCampaignId && c.id.toLowerCase() === cleanCampaignId.toLowerCase()) ||
        (cleanOfferId && c.id.toLowerCase() === cleanOfferId.toLowerCase())
    );
  }
  if (!campaign && matchedClick) {
    campaign = context.campaigns.find(
      (c) => c.id.toLowerCase() === matchedClick.campaignId.toLowerCase()
    );
  }

  if (!campaign) {
    validationErrors.push(`Unknown or unauthorized Offer ID "${cleanOfferId || cleanCampaignId || 'EMPTY'}".`);
  }

  if (req.method !== 'Offer Code' && !cleanClickId) {
    validationErrors.push(`Click ID ("click_id" / "c") is required for ${req.method} attribution.`);
  }

  if (req.method === 'Offer Code' && !cleanOfferId && !campaign) {
    validationErrors.push('Offer Code adapter requires a valid Offer ID or promo code.');
  }

  // Prefer verified Click IP (IPv4 or IPv6), then sanitized request IP (IPv4 or IPv6), never fail on missing/IPv6 IP
  const clickNormalizedIp = normalizeClientIp(matchedClick?.ipAddress);
  const reqNormalizedIp = normalizeClientIp(req.ip);
  const resolvedClickIp = clickNormalizedIp || reqNormalizedIp || '—';
  const ipDefaulted = !reqNormalizedIp;
  const resolvedSubId = cleanSubId || sanitizeMacroParam(matchedClick?.subId) || 'direct_s2s';

  // 4. Validate Conversion Event: accept any safe non-empty event (Install, Registration, or custom/random
  // advertiser milestone). Payout/revenue/approval remain strictly gated by isPayableCampaignEvent below.
  if (!cleanEvent) {
    validationErrors.push('Conversion event identifier ("event") is required.');
  }

  // 5. Idempotency check (prevent duplicate conversion & payout processing scoped to the same campaign)
  const targetCampIdLower = (campaign?.id || cleanCampaignId || '').toLowerCase();
  const idempotencyKey = `${campaign?.id || cleanOfferId}:${cleanClickId || 'noclick'}:${cleanEvent.toLowerCase()}:${cleanTxId}`;
  const duplicateConversion = context.existingConversions.some((conv) => {
    const convStatus = (conv.status || '').toLowerCase();
    const isRejectedRow = convStatus === 'chargeback' || convStatus === 'rejected';
    if (conv.conversionId.toLowerCase() === cleanTxId.toLowerCase()) {
      return true;
    }
    if (isRejectedRow) {
      return false;
    }
    const sameCampaign =
      !targetCampIdLower ||
      !conv.campaignId ||
      conv.campaignId.toLowerCase() === targetCampIdLower;
    return (
      sameCampaign &&
      cleanClickId.length > 0 &&
      conv.clickId.toLowerCase() === cleanClickId.toLowerCase() &&
      normalizeAffiliateEventToken(conv.eventType) ===
        normalizeAffiliateEventToken(cleanEvent)
    );
  });

  if (duplicateConversion) {
    validationErrors.push(
      `Idempotency guard blocked duplicate conversion for Click ID "${cleanClickId}" and event "${cleanEvent}" (tx_id: ${cleanTxId}).`
    );
  }

  // 6. Enforce Campaign Caps
  const capExceeded = Boolean(
    campaign &&
      !campaign.unlimitedCap &&
      (campaign.totalCap ?? campaign.dailyCap) > 0 &&
      campaign.conversions >= (campaign.totalCap ?? campaign.dailyCap)
  );
  if (capExceeded && campaign) {
    validationErrors.push(
      `Campaign ${campaign.id} (${campaign.offerId}) has reached its conversion cap (${campaign.totalCap ?? campaign.dailyCap}).`
    );
  }

  // 7. Payable Event Qualification + STRICT Campaign-Configured Payout & Revenue
  // Client-supplied `&payout=` macro values are NEVER trusted for Revenue or User Payout when
  // a campaign contract exists, preventing mismatched advertiser macros from distorting Dashboard Revenue.
  const eventIsPayable = isPayableCampaignEvent(cleanEvent, campaign);
  const validClientPayout = parseOptionalPayoutParam(req.payout);
  const baseContractualPayoutInr = campaign
    ? getCampaignUnitPayoutInINR(campaign, rates)
    : 0;

  const campaignAdvertiserPayoutInr = campaign
    ? getCampaignAdvertiserPayoutInINR(campaign, rates)
    : 0;

  const payoutDefaultedFromCampaign = campaign !== undefined;

  // Non-payable funnel events (e.g. install / registration when payableEventId is a downstream KYC/trade goal)
  // are tracked for visibility & Lead Event counting with ₹0 payout and ₹0 revenue.
  const contractualPayoutInr = eventIsPayable ? baseContractualPayoutInr : 0;
  const advertiserPayoutInr = eventIsPayable ? campaignAdvertiserPayoutInr : 0;

  const clientSuppliedPayoutIgnored =
    campaign !== undefined && validClientPayout !== undefined;

  // 8. Automatic Timestamp Resolution (Conversion Timestamp + Click Timestamp Fallback)
  const parsedConversionTs = parseFlexibleTimestamp(req.timestamp);
  const nowIso = new Date().toISOString();
  const timestampUtc = parsedConversionTs || nowIso;
  const timestampDefaulted = !parsedConversionTs;
  const clickTimestampUtc =
    parseFlexibleTimestamp(req.clickTimestamp || matchedClick?.timestamp) || timestampUtc;

  const conversionStatus: 'approved' | 'pending' | 'chargeback' =
    req.status === 'rejected'
      ? 'chargeback'
      : req.status === 'pending' || !eventIsPayable
      ? 'pending'
      : 'approved';

  const ok = validationErrors.length === 0;
  const statusCode = !ok
    ? duplicateConversion
      ? 409
      : !campaign
      ? 404
      : capExceeded
      ? 422
      : 400
    : 200;

  const trackingStatus: ConversionTrackingStatus = !context.globalEnabled
    ? 'Not Configured'
    : !ok
    ? 'Failed'
    : req.mode === 'simulation'
    ? 'Dispatched'
    : 'Delivered';

  // Simulation mode & non-payable milestones NEVER issue real payouts
  const payoutIssuedInr =
    ok &&
    req.mode === 'production' &&
    eventIsPayable &&
    conversionStatus === 'approved'
      ? contractualPayoutInr
      : 0;

  return {
    ok,
    statusCode,
    mode: req.mode,
    trackingStatus,
    idempotencyKey,
    duplicateBlocked: duplicateConversion,
    capExceededBlocked: capExceeded,
    isPayableEvent: eventIsPayable,
    payoutIssuedInr,
    resolvedClickIp,
    validationErrors,
    normalizedEvent: {
      canonicalEndpoint: context.canonicalEndpointUrl,
      adapterMethod: req.method,
      mode: req.mode,
      idempotencyKey,
      campaignId: campaign?.id || cleanCampaignId || 'UNRESOLVED',
      offerId: campaign?.offerId || cleanOfferId || 'UNRESOLVED',
      clickId: cleanClickId || '—',
      subId: resolvedSubId,
      event: cleanEvent || 'unknown',
      conversionStatus,
      contractualPayoutInr,
      advertiserPayoutInr,
      payoutDefaultedFromCampaign,
      clientSuppliedPayoutIgnored,
      resolvedClickIp,
      ipDefaulted,
      timestampUtc,
      clickTimestampUtc,
      timestampDefaulted,
      txId: cleanTxId,
    },
  };
}

/**
 * 15-day confirmation window for a user submission to receive a verified client conversion event.
 */
export const SUBMISSION_CONFIRMATION_WINDOW_DAYS = 15;

export type SubmissionLifecycleState =
  | 'unconfirmed'
  | 'confirmed_conversion'
  | 'expired'
  | 'late_confirmation_review';

export interface SubmissionLifecycleEvaluation {
  lifecycleState: SubmissionLifecycleState;
  label: string;
  submittedAt: string;
  expiresAt: string;
  daysElapsed: number;
  daysRemaining: number;
  isConfirmedConversion: boolean;
  isExpired: boolean;
  isLateConfirmation: boolean;
  matchedConversionId: string | null;
}

/**
 * Deterministic timestamp-based evaluation of the 15-day submission-to-conversion lifecycle.
 * - A submission starts as 'unconfirmed' and never counts as a conversion until a valid client conversion event arrives.
 * - If a valid conversion confirmation arrives within 15 days of submission, it transitions to 'confirmed_conversion'
 *   and is never overwritten by subsequent expiration checks.
 * - If 15 days pass without a valid conversion confirmation, it transitions deterministically to 'expired'.
 * - If a conversion confirmation arrives after the 15-day window, it is flagged as 'late_confirmation_review'
 *   for explicit operator audit rather than silently auto-settling or discarding.
 */
export function evaluateSubmissionLifecycle(
  submission: {
    id: string;
    clickId: string;
    campaignId: string;
    timestamp: string;
    confirmedConversionId?: string | null;
    confirmedAt?: string | null;
  },
  confirmedConversions: {
    conversionId: string;
    clickId: string;
    campaignId: string;
    status: string;
    timestamp: string;
  }[] = [],
  referenceDate: Date | string = new Date()
): SubmissionLifecycleEvaluation {
  const refDateObj =
    typeof referenceDate === 'string' ? new Date(referenceDate) : referenceDate;
  const refMs = refDateObj.getTime();
  const submittedMs = Date.parse(submission.timestamp);
  const safeSubmittedMs = Number.isFinite(submittedMs)
    ? submittedMs
    : refMs;
  const windowMs = SUBMISSION_CONFIRMATION_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  const expiresAtMs = safeSubmittedMs + windowMs;
  const expiresAt = new Date(expiresAtMs).toISOString();
  const daysElapsed = Math.max(
    0,
    roundPaise((refMs - safeSubmittedMs) / (24 * 60 * 60 * 1000))
  );
  const daysRemaining = Math.max(
    0,
    roundPaise((expiresAtMs - refMs) / (24 * 60 * 60 * 1000))
  );

  const cleanClickId = (submission.clickId || '').trim();
  const hasValidClickId = cleanClickId.length > 0 && cleanClickId !== '—';

  const matchedConv = confirmedConversions.find((conv) => {
    if ((conv.status || '').toLowerCase() !== 'approved') return false;
    if (
      submission.confirmedConversionId &&
      conv.conversionId === submission.confirmedConversionId
    ) {
      return true;
    }
    if (
      hasValidClickId &&
      conv.clickId.toLowerCase() === cleanClickId.toLowerCase() &&
      (!submission.campaignId || !conv.campaignId || conv.campaignId === submission.campaignId)
    ) {
      return true;
    }
    return false;
  });

  if (matchedConv) {
    const convMs = Date.parse(submission.confirmedAt || matchedConv.timestamp);
    const isLate = Number.isFinite(convMs) && convMs > expiresAtMs;
    if (isLate) {
      return {
        lifecycleState: 'late_confirmation_review',
        label: 'Late Confirmation (>15d Audit)',
        submittedAt: submission.timestamp,
        expiresAt,
        daysElapsed,
        daysRemaining: 0,
        isConfirmedConversion: false,
        isExpired: true,
        isLateConfirmation: true,
        matchedConversionId: matchedConv.conversionId,
      };
    }

    return {
      lifecycleState: 'confirmed_conversion',
      label: 'Confirmed Conversion',
      submittedAt: submission.timestamp,
      expiresAt,
      daysElapsed,
      daysRemaining,
      isConfirmedConversion: true,
      isExpired: false,
      isLateConfirmation: false,
      matchedConversionId: matchedConv.conversionId,
    };
  }

  if (refMs > expiresAtMs) {
    return {
      lifecycleState: 'expired',
      label: 'Expired (15d Unconfirmed)',
      submittedAt: submission.timestamp,
      expiresAt,
      daysElapsed,
      daysRemaining: 0,
      isConfirmedConversion: false,
      isExpired: true,
      isLateConfirmation: false,
      matchedConversionId: null,
    };
  }

  return {
    lifecycleState: 'unconfirmed',
    label: `Awaiting Confirmation (${Math.ceil(daysRemaining)}d left)`,
    submittedAt: submission.timestamp,
    expiresAt,
    daysElapsed,
    daysRemaining,
    isConfirmedConversion: false,
    isExpired: false,
    isLateConfirmation: false,
    matchedConversionId: null,
  };
}

/**
 * Filters conversion records for the primary Conversion Attribution Ledger so that
 * only valid, confirmed conversions (and legitimate subsequent reversals of confirmed conversions)
 * are displayed. Excludes unconfirmed 'pending' or 'Failed' tracking attempts.
 */
export function filterConfirmedConversionLedger<
  T extends { status: string; trackingStatus?: string; isPayableEvent?: boolean }
>(conversions: T[]): T[] {
  return conversions.filter((conv) => {
    if (conv.isPayableEvent === false) return false;
    const statusLower = (conv.status || '').toLowerCase();
    const trackingLower = (conv.trackingStatus || '').toLowerCase();
    if (statusLower === 'pending' || statusLower === 'failed') return false;
    if (trackingLower === 'failed') return false;
    return (
      statusLower === 'approved' ||
      statusLower === 'rejected' ||
      statusLower === 'chargeback'
    );
  });
}

/**
 * Returns all delivered conversion rows for admin visibility in Reports -> Conversion:
 * - Confirmed payable conversions (approved / rejected / chargeback), PLUS
 * - Delivered non-payable funnel milestones (e.g. Install / App_installed tracked at ₹0
 *   while awaiting the campaign's configured payable goal).
 * Excludes failed tracking attempts and unconfirmed pending attempts that are not tracked milestones.
 */
export function filterDeliveredConversionLedger<
  T extends { status: string; trackingStatus?: string; isPayableEvent?: boolean }
>(conversions: T[]): T[] {
  return conversions.filter((conv) => {
    const statusLower = (conv.status || '').toLowerCase();
    const trackingLower = (conv.trackingStatus || '').toLowerCase();
    if (statusLower === 'failed' || trackingLower === 'failed') return false;
    if (conv.isPayableEvent === false) {
      return (
        trackingLower === 'delivered' ||
        trackingLower === 'dispatched' ||
        statusLower === 'pending' ||
        statusLower === 'rejected' ||
        statusLower === 'chargeback'
      );
    }
    if (
      statusLower === 'pending' &&
      (trackingLower === 'delivered' || trackingLower === 'dispatched')
    ) {
      return true;
    }
    return (
      statusLower === 'approved' ||
      statusLower === 'rejected' ||
      statusLower === 'chargeback'
    );
  });
}

/**
 * Derives the Submission display status strictly from recorded conversions:
 * - 'verified' (Green dot) ONLY when an approved conversion maps 1:1 to this submission.
 * - 'pending' (Yellow dot) when no conversion exists yet or when its conversion was rejected/chargebacked.
 */
export function resolveSubmissionConversionStatus(
  submission: {
    id?: string;
    campaignId: string;
    clickId?: string | null;
    userData?: Record<string, string | number | boolean>;
  },
  conversions: {
    id?: string;
    conversionId?: string;
    submissionId?: string;
    campaignId: string;
    clickId: string;
    status: string;
  }[],
  oneToOneConversionMap?: Map<string, unknown>
): 'verified' | 'pending' {
  if (oneToOneConversionMap && submission.id) {
    return oneToOneConversionMap.has(submission.id) ? 'verified' : 'pending';
  }
  const subClick = (submission.clickId || '').trim().toLowerCase();
  const subUpi = String(submission.userData?.upi_id || '')
    .trim()
    .toLowerCase();
  const hasApprovedConversion = conversions.some((conv) => {
    if (conv.campaignId !== submission.campaignId) return false;
    if ((conv.status || '').toLowerCase() !== 'approved') return false;
    if (conv.submissionId && submission.id) {
      return conv.submissionId === submission.id;
    }
    const convClick = (conv.clickId || '').trim().toLowerCase();
    if (!convClick || convClick === '—') return false;
    return (
      (Boolean(subClick) && subClick !== '—' && convClick === subClick) ||
      (Boolean(subUpi) && convClick === subUpi)
    );
  });
  return hasApprovedConversion ? 'verified' : 'pending';
}

/**
 * Formats a referred user's UPI ID in the compact privacy mask format `ex****@ptsbi`
 * (first 2 handle characters + `****` + `@provider`).
 */
export function formatMaskedReferralUpi(rawUpi: string): string {
  const cleaned = (rawUpi || '').trim().toLowerCase();
  const atIndex = cleaned.indexOf('@');
  if (atIndex <= 0) {
    const prefix = cleaned.slice(0, 2) || 'up';
    return `${prefix}****@upi`;
  }
  const handle = cleaned.slice(0, atIndex);
  const provider = cleaned.slice(atIndex + 1) || 'upi';
  const visiblePrefix = handle.slice(0, Math.min(2, handle.length));
  return `${visiblePrefix}****@${provider}`;
}

// ============================================================================
// EARNING MODULE — PAYMENTS (USER & REFERRAL PAYOUTS) & REVENUE / BILLING LEDGER
// ============================================================================

export type PaymentRecipientType = 'User' | 'Referral';

export type PaymentMethodType = 'UPI' | 'IMPS' | 'NEFT' | 'Bank Wire';

export type PaymentStatus =
  | 'Pending'
  | 'Processing'
  | 'Paid'
  | 'Failed'
  | 'Reversed';

/**
 * Distinguishes verified production bank/gateway settlements ('live_reconciled')
 * from sandbox/mock test executions ('sandbox_mock') so mock operations never
 * masquerade as real bank transfers.
 */
export type PaymentExecutionEnvironment = 'live_reconciled' | 'sandbox_mock';

export interface PaymentAuditLogEntry {
  id: string;
  timestamp: string;
  actor: string;
  action: string;
  statusFrom: PaymentStatus | null;
  statusTo: PaymentStatus;
  gatewayReference: string;
  mode: PaymentExecutionEnvironment;
  notes: string;
}

export interface PaymentRecord {
  id: string;
  recipientName: string;
  recipientIdentifier: string;
  recipientType: PaymentRecipientType;
  campaignId: string;
  offerId: string;
  campaignName: string;
  advertiserName: string;
  relatedConversionId: string;
  paymentMethod: PaymentMethodType;
  sourceAmount: number;
  sourceCurrency: SupportedCurrency;
  exchangeRateToInr: number;
  amountInr: number;
  status: PaymentStatus;
  executionMode: PaymentExecutionEnvironment;
  gatewayReference: string;
  idempotencyKey: string;
  failureReason?: string | null;
  createdDate: string;
  paidDate: string | null;
  auditTrail: PaymentAuditLogEntry[];
}

export type BillingTransactionStatus =
  | 'Received'
  | 'Pending Gateway'
  | 'Unpaid Invoice'
  | 'Failed'
  | 'Refunded';

export interface BillingTransactionRecord {
  id: string;
  invoiceNumber: string;
  advertiserName: string;
  campaignId: string;
  offerId: string;
  campaignName: string;
  sourceAmount: number;
  sourceCurrency: SupportedCurrency;
  exchangeRateToInr: number;
  amountInr: number;
  status: BillingTransactionStatus;
  paymentMethod: string;
  gatewayReference: string;
  idempotencyKey: string;
  billingPeriod: string;
  transactionDate: string;
  notes?: string;
}

export type FinancialLedgerTransactionType =
  | 'Advertiser Billing'
  | 'User Payout'
  | 'Referral Payout'
  | 'Refund / Reversal';

export interface FinancialLedgerEntry {
  transactionId: string;
  sourceRecordId: string;
  transactionType: FinancialLedgerTransactionType;
  campaignId: string;
  offerId: string;
  campaignName: string;
  advertiserName: string;
  relatedConversionId: string | null;
  counterparty: string;
  direction: 'Credit' | 'Debit';
  amountInr: number;
  sourceCurrency: SupportedCurrency;
  exchangeRateToInr: number;
  status: string;
  executionMode?: PaymentExecutionEnvironment;
  gatewayReference: string;
  transactionDate: string;
}

export function buildPaymentIdempotencyKey(
  campaignId: string,
  relatedConversionId: string,
  recipientType: PaymentRecipientType
): string {
  const cleanCamp = (campaignId || '').trim().toUpperCase();
  const cleanConv = (relatedConversionId || '').trim().toLowerCase();
  return `idem_pay_${cleanCamp}_${cleanConv}_${recipientType.toLowerCase()}`;
}

export interface PayoutEligibilityValidationResult {
  eligible: boolean;
  duplicateBlocked: boolean;
  existingPaymentId: string | null;
  idempotencyKey: string;
  reason: string;
}

/**
 * Validates that a conversion or referral event is eligible for payout and
 * enforces idempotency so duplicate payout requests cannot create duplicate payments.
 */
export function validatePayoutEligibility(
  input: {
    campaignId: string;
    relatedConversionId: string;
    recipientType: PaymentRecipientType;
    amountInr: number;
  },
  existingPayments: Pick<
    PaymentRecord,
    'id' | 'campaignId' | 'relatedConversionId' | 'recipientType' | 'status' | 'idempotencyKey'
  >[],
  conversions: {
    id?: string;
    conversionId: string;
    campaignId: string;
    status: string;
  }[] = [],
  referrals: {
    id: string;
    campaignId: string;
    status: string;
    conversionCompleted: boolean;
  }[] = []
): PayoutEligibilityValidationResult {
  const idempotencyKey = buildPaymentIdempotencyKey(
    input.campaignId,
    input.relatedConversionId,
    input.recipientType
  );

  if (!input.campaignId.trim() || !input.relatedConversionId.trim()) {
    return {
      eligible: false,
      duplicateBlocked: false,
      existingPaymentId: null,
      idempotencyKey,
      reason: 'Campaign ID and Related Conversion / Referral ID are required.',
    };
  }

  if (!Number.isFinite(input.amountInr) || input.amountInr <= 0) {
    return {
      eligible: false,
      duplicateBlocked: false,
      existingPaymentId: null,
      idempotencyKey,
      reason: 'Payout amount (INR) must be greater than zero.',
    };
  }

  // Check idempotency across existing non-reversed payments
  const duplicate = existingPayments.find((p) => {
    if (p.status === 'Reversed') return false;
    if (p.idempotencyKey === idempotencyKey) return true;
    return (
      p.campaignId.toUpperCase() === input.campaignId.trim().toUpperCase() &&
      p.relatedConversionId.toLowerCase() ===
        input.relatedConversionId.trim().toLowerCase() &&
      p.recipientType === input.recipientType
    );
  });

  if (duplicate) {
    return {
      eligible: false,
      duplicateBlocked: true,
      existingPaymentId: duplicate.id,
      idempotencyKey,
      reason: `Duplicate payout blocked by idempotency key (${idempotencyKey}): existing payment ${duplicate.id} is already in '${duplicate.status}' state.`,
    };
  }

  // Validate underlying conversion or referral eligibility when records are provided
  if (input.recipientType === 'User' && conversions.length > 0) {
    const targetConv = conversions.find(
      (c) =>
        c.conversionId.toLowerCase() ===
          input.relatedConversionId.trim().toLowerCase() ||
        (c.id &&
          c.id.toLowerCase() === input.relatedConversionId.trim().toLowerCase())
    );
    if (!targetConv) {
      return {
        eligible: false,
        duplicateBlocked: false,
        existingPaymentId: null,
        idempotencyKey,
        reason: `Conversion '${input.relatedConversionId}' was not found in the confirmed Conversion Attribution Ledger.`,
      };
    }
    if ((targetConv.status || '').toLowerCase() !== 'approved') {
      return {
        eligible: false,
        duplicateBlocked: false,
        existingPaymentId: null,
        idempotencyKey,
        reason: `Conversion '${input.relatedConversionId}' has status '${targetConv.status}' and is not eligible for payout.`,
      };
    }
  }

  if (input.recipientType === 'Referral' && referrals.length > 0) {
    const targetRef = referrals.find(
      (r) => r.id.toLowerCase() === input.relatedConversionId.trim().toLowerCase()
    );
    const targetConv = conversions.find(
      (c) =>
        c.conversionId.toLowerCase() ===
          input.relatedConversionId.trim().toLowerCase() ||
        (c.id &&
          c.id.toLowerCase() === input.relatedConversionId.trim().toLowerCase())
    );
    if (targetRef) {
      if (targetRef.status !== 'approved' || !targetRef.conversionCompleted) {
        return {
          eligible: false,
          duplicateBlocked: false,
          existingPaymentId: null,
          idempotencyKey,
          reason: `Referral '${targetRef.id}' is '${targetRef.status}' (conversionCompleted=${String(targetRef.conversionCompleted)}) and is not eligible for settlement.`,
        };
      }
    } else if (!targetConv || (targetConv.status || '').toLowerCase() !== 'approved') {
      return {
        eligible: false,
        duplicateBlocked: false,
        existingPaymentId: null,
        idempotencyKey,
        reason: `Referral or Conversion '${input.relatedConversionId}' is not verified/approved for referral payout.`,
      };
    }
  }

  return {
    eligible: true,
    duplicateBlocked: false,
    existingPaymentId: null,
    idempotencyKey,
    reason: 'Eligible for payout initiation.',
  };
}

export interface PaymentSummaryMetrics {
  totalPaymentsCount: number;
  totalVolumeInr: number;
  /** Verified production paid amount (excludes sandbox_mock test runs) */
  paidAmountInr: number;
  verifiedPaidCount: number;
  /** Sandbox / mock test paid amount (visibly separated from real bank settlements) */
  sandboxPaidAmountInr: number;
  sandboxPaidCount: number;
  /** Pending + Processing amounts awaiting gateway settlement */
  pendingAmountInr: number;
  pendingCount: number;
  processingAmountInr: number;
  processingCount: number;
  /** Failed payout amount */
  failedAmountInr: number;
  failedCount: number;
  /** Reversed payout amount */
  reversedAmountInr: number;
  reversedCount: number;
  /** Breakdown by Recipient Type (verified Paid) */
  userPaidInr: number;
  referralPaidInr: number;
  userPendingInr: number;
  referralPendingInr: number;
}

export function calculatePaymentSummaryMetrics(
  payments: PaymentRecord[]
): PaymentSummaryMetrics {
  let totalVolumeInr = 0;
  let paidAmountInr = 0;
  let verifiedPaidCount = 0;
  let sandboxPaidAmountInr = 0;
  let sandboxPaidCount = 0;
  let pendingAmountInr = 0;
  let pendingCount = 0;
  let processingAmountInr = 0;
  let processingCount = 0;
  let failedAmountInr = 0;
  let failedCount = 0;
  let reversedAmountInr = 0;
  let reversedCount = 0;
  let userPaidInr = 0;
  let referralPaidInr = 0;
  let userPendingInr = 0;
  let referralPendingInr = 0;

  for (const p of payments) {
    const amt = Number.isFinite(p.amountInr) ? p.amountInr : 0;
    totalVolumeInr += amt;

    if (p.status === 'Paid') {
      if (p.executionMode === 'sandbox_mock') {
        sandboxPaidAmountInr += amt;
        sandboxPaidCount += 1;
      } else {
        paidAmountInr += amt;
        verifiedPaidCount += 1;
        if (p.recipientType === 'User') {
          userPaidInr += amt;
        } else {
          referralPaidInr += amt;
        }
      }
    } else if (p.status === 'Pending') {
      pendingAmountInr += amt;
      pendingCount += 1;
      if (p.recipientType === 'User') {
        userPendingInr += amt;
      } else {
        referralPendingInr += amt;
      }
    } else if (p.status === 'Processing') {
      pendingAmountInr += amt;
      processingAmountInr += amt;
      pendingCount += 1;
      processingCount += 1;
      if (p.recipientType === 'User') {
        userPendingInr += amt;
      } else {
        referralPendingInr += amt;
      }
    } else if (p.status === 'Failed') {
      failedAmountInr += amt;
      failedCount += 1;
    } else if (p.status === 'Reversed') {
      reversedAmountInr += amt;
      reversedCount += 1;
    }
  }

  return {
    totalPaymentsCount: payments.length,
    totalVolumeInr: roundPaise(totalVolumeInr),
    paidAmountInr: roundPaise(paidAmountInr),
    verifiedPaidCount,
    sandboxPaidAmountInr: roundPaise(sandboxPaidAmountInr),
    sandboxPaidCount,
    pendingAmountInr: roundPaise(pendingAmountInr),
    pendingCount,
    processingAmountInr: roundPaise(processingAmountInr),
    processingCount,
    failedAmountInr: roundPaise(failedAmountInr),
    failedCount,
    reversedAmountInr: roundPaise(reversedAmountInr),
    reversedCount,
    userPaidInr: roundPaise(userPaidInr),
    referralPaidInr: roundPaise(referralPaidInr),
    userPendingInr: roundPaise(userPendingInr),
    referralPendingInr: roundPaise(referralPendingInr),
  };
}

export interface CampaignFinancialPerformanceRow {
  campaignId: string;
  offerId: string;
  campaignName: string;
  advertiserName: string;
  billingsReceivedInr: number;
  unpaidInvoicesInr: number;
  userPayoutsPaidInr: number;
  referralPayoutsPaidInr: number;
  pendingPayoutsInr: number;
  totalPaymentsMadeInr: number;
  outstandingBalanceInr: number;
  recognizedRevenueInr: number;
  netMarginInr: number;
  netMarginPercent: number;
}

export interface RevenueSummaryMetrics {
  /** Sum of verified 'Received' advertiser billing transactions in INR */
  totalBillingsReceivedInr: number;
  receivedBillingCount: number;
  /** Excluded unpaid invoices and pending gateway collections (tracked for receivables visibility) */
  unpaidInvoicesInr: number;
  pendingGatewayBillingsInr: number;
  failedBillingsInr: number;
  refundedBillingsInr: number;
  /** Sum of verified 'Paid' outgoing payouts ('live_reconciled') in INR */
  totalPaymentsMadeInr: number;
  userPayoutsMadeInr: number;
  referralPayoutsMadeInr: number;
  pendingOutgoingPayoutsInr: number;
  reversedPayoutsInr: number;
  /**
   * Core relationship:
   * Outstanding Balance (Net Cash / Funds Position) = Total Billings Received − Total Payments Made
   */
  outstandingBalanceInr: number;
  /**
   * Accrual Accounting Net Revenue / Margin (INR):
   * Recognized Advertiser Billing/Revenue (net of refunds) − Accrued User & Referral Payouts (net of reversals)
   */
  recognizedGrossBillingsInr: number;
  totalAccruedPayoutObligationsInr: number;
  netRevenueMarginInr: number;
  netMarginPercent: number;
  campaignBreakdown: CampaignFinancialPerformanceRow[];
}

export function calculateRevenueSummaryMetrics(
  billings: BillingTransactionRecord[],
  payments: PaymentRecord[],
  campaigns: CampaignRecord[] = []
): RevenueSummaryMetrics {
  let totalBillingsReceivedInr = 0;
  let receivedBillingCount = 0;
  let unpaidInvoicesInr = 0;
  let pendingGatewayBillingsInr = 0;
  let failedBillingsInr = 0;
  let refundedBillingsInr = 0;

  for (const b of billings) {
    const amt = Number.isFinite(b.amountInr) ? b.amountInr : 0;
    if (b.status === 'Received') {
      totalBillingsReceivedInr += amt;
      receivedBillingCount += 1;
    } else if (b.status === 'Unpaid Invoice') {
      unpaidInvoicesInr += amt;
    } else if (b.status === 'Pending Gateway') {
      pendingGatewayBillingsInr += amt;
    } else if (b.status === 'Failed') {
      failedBillingsInr += amt;
    } else if (b.status === 'Refunded') {
      refundedBillingsInr += amt;
    }
  }

  const paymentSummary = calculatePaymentSummaryMetrics(payments);
  const totalPaymentsMadeInr = paymentSummary.paidAmountInr;
  const userPayoutsMadeInr = paymentSummary.userPaidInr;
  const referralPayoutsMadeInr = paymentSummary.referralPaidInr;
  const pendingOutgoingPayoutsInr = paymentSummary.pendingAmountInr;
  const reversedPayoutsInr = paymentSummary.reversedAmountInr;

  // Core requirement: Outstanding Revenue / Balance = Total Billings Received − Total Payments Made
  const outstandingBalanceInr = roundPaise(
    totalBillingsReceivedInr - totalPaymentsMadeInr
  );

  // Accrual Net Revenue / Margin:
  // Recognized billings (Received + Unpaid Invoices - Refunded) minus total non-failed/non-reversed payout obligations
  const recognizedGrossBillingsInr = roundPaise(
    Math.max(0, totalBillingsReceivedInr + unpaidInvoicesInr - refundedBillingsInr)
  );
  const totalAccruedPayoutObligationsInr = roundPaise(
    totalPaymentsMadeInr + pendingOutgoingPayoutsInr
  );
  const netRevenueMarginInr = roundPaise(
    recognizedGrossBillingsInr - totalAccruedPayoutObligationsInr
  );
  const netMarginPercent =
    recognizedGrossBillingsInr > 0
      ? Number(
          ((netRevenueMarginInr / recognizedGrossBillingsInr) * 100).toFixed(2)
        )
      : 0;

  // Single-pass O(C + B + P) per-campaign financial aggregation
  const campById = new Map<string, CampaignRecord>();
  for (const c of campaigns) {
    campById.set(c.id, c);
  }

  interface CampaignFinanceBucket {
    campaignId: string;
    offerId?: string;
    campaignName?: string;
    advertiserName?: string;
    billingsReceived: number;
    unpaidInvoices: number;
    refunded: number;
    userPaid: number;
    refPaid: number;
    pendingPayouts: number;
  }

  const buckets = new Map<string, CampaignFinanceBucket>();
  const getBucket = (
    cid: string,
    offerId?: string,
    campaignName?: string,
    advertiserName?: string
  ): CampaignFinanceBucket => {
    let bucket = buckets.get(cid);
    if (!bucket) {
      bucket = {
        campaignId: cid,
        offerId,
        campaignName,
        advertiserName,
        billingsReceived: 0,
        unpaidInvoices: 0,
        refunded: 0,
        userPaid: 0,
        refPaid: 0,
        pendingPayouts: 0,
      };
      buckets.set(cid, bucket);
    } else {
      if (!bucket.offerId && offerId) bucket.offerId = offerId;
      if (!bucket.campaignName && campaignName) bucket.campaignName = campaignName;
      if (!bucket.advertiserName && advertiserName) bucket.advertiserName = advertiserName;
    }
    return bucket;
  };

  for (const b of billings) {
    const amt = Number.isFinite(b.amountInr) ? b.amountInr : 0;
    const bucket = getBucket(b.campaignId, b.offerId, b.campaignName, b.advertiserName);
    if (b.status === 'Received') bucket.billingsReceived += amt;
    else if (b.status === 'Unpaid Invoice') bucket.unpaidInvoices += amt;
    else if (b.status === 'Refunded') bucket.refunded += amt;
  }

  for (const p of payments) {
    const amt = Number.isFinite(p.amountInr) ? p.amountInr : 0;
    const bucket = getBucket(p.campaignId, p.offerId, p.campaignName, p.advertiserName);
    if (p.status === 'Paid' && p.executionMode === 'live_reconciled') {
      if (p.recipientType === 'User') bucket.userPaid += amt;
      else if (p.recipientType === 'Referral') bucket.refPaid += amt;
    } else if (p.status === 'Pending' || p.status === 'Processing') {
      bucket.pendingPayouts += amt;
    }
  }

  const campaignBreakdown: CampaignFinancialPerformanceRow[] = Array.from(
    buckets.values()
  )
    .map((bucket) => {
      const camp = campById.get(bucket.campaignId);
      const cBillingsReceived = roundPaise(bucket.billingsReceived);
      const cUnpaidInvoices = roundPaise(bucket.unpaidInvoices);
      const cRefunded = roundPaise(bucket.refunded);
      const cUserPaid = roundPaise(bucket.userPaid);
      const cRefPaid = roundPaise(bucket.refPaid);
      const cPendingPayouts = roundPaise(bucket.pendingPayouts);

      const cTotalPaid = roundPaise(cUserPaid + cRefPaid);
      const cOutstanding = roundPaise(cBillingsReceived - cTotalPaid);
      const cRecognized = roundPaise(
        Math.max(0, cBillingsReceived + cUnpaidInvoices - cRefunded)
      );
      const cAccruedPayouts = roundPaise(cTotalPaid + cPendingPayouts);
      const cNetMargin = roundPaise(cRecognized - cAccruedPayouts);
      const cNetMarginPct =
        cRecognized > 0
          ? Number(((cNetMargin / cRecognized) * 100).toFixed(2))
          : 0;

      return {
        campaignId: bucket.campaignId,
        offerId: camp?.offerId || bucket.offerId || bucket.campaignId,
        campaignName: camp?.name || bucket.campaignName || bucket.campaignId,
        advertiserName:
          camp?.brand || bucket.advertiserName || 'Enterprise Advertiser',
        billingsReceivedInr: cBillingsReceived,
        unpaidInvoicesInr: cUnpaidInvoices,
        userPayoutsPaidInr: cUserPaid,
        referralPayoutsPaidInr: cRefPaid,
        pendingPayoutsInr: cPendingPayouts,
        totalPaymentsMadeInr: cTotalPaid,
        outstandingBalanceInr: cOutstanding,
        recognizedRevenueInr: cRecognized,
        netMarginInr: cNetMargin,
        netMarginPercent: cNetMarginPct,
      };
    })
    .sort((a, b) => b.billingsReceivedInr - a.billingsReceivedInr);

  return {
    totalBillingsReceivedInr: roundPaise(totalBillingsReceivedInr),
    receivedBillingCount,
    unpaidInvoicesInr: roundPaise(unpaidInvoicesInr),
    pendingGatewayBillingsInr: roundPaise(pendingGatewayBillingsInr),
    failedBillingsInr: roundPaise(failedBillingsInr),
    refundedBillingsInr: roundPaise(refundedBillingsInr),
    totalPaymentsMadeInr,
    userPayoutsMadeInr,
    referralPayoutsMadeInr,
    pendingOutgoingPayoutsInr,
    reversedPayoutsInr,
    outstandingBalanceInr,
    recognizedGrossBillingsInr,
    totalAccruedPayoutObligationsInr,
    netRevenueMarginInr,
    netMarginPercent,
    campaignBreakdown,
  };
}

/**
 * Builds the unified Financial Transaction Ledger combining Advertiser Billings,
 * User Payouts, Referral Payouts, and Refunds/Reversals with exact Credit/Debit classification.
 */
export function buildReconciledFinancialLedger(
  billings: BillingTransactionRecord[],
  payments: PaymentRecord[]
): FinancialLedgerEntry[] {
  const entries: FinancialLedgerEntry[] = [];

  for (const b of billings) {
    const isRefund = b.status === 'Refunded';
    entries.push({
      transactionId: `TXN-${b.id}`,
      sourceRecordId: b.id,
      transactionType: isRefund ? 'Refund / Reversal' : 'Advertiser Billing',
      campaignId: b.campaignId,
      offerId: b.offerId,
      campaignName: b.campaignName,
      advertiserName: b.advertiserName,
      relatedConversionId: null,
      counterparty: `${b.advertiserName} (${b.invoiceNumber})`,
      direction: isRefund ? 'Debit' : 'Credit',
      amountInr: b.amountInr,
      sourceCurrency: b.sourceCurrency,
      exchangeRateToInr: b.exchangeRateToInr,
      status: b.status,
      gatewayReference: b.gatewayReference,
      transactionDate: b.transactionDate,
    });
  }

  for (const p of payments) {
    const isReversed = p.status === 'Reversed';
    entries.push({
      transactionId: `TXN-${p.id}`,
      sourceRecordId: p.id,
      transactionType: isReversed
        ? 'Refund / Reversal'
        : p.recipientType === 'User'
          ? 'User Payout'
          : 'Referral Payout',
      campaignId: p.campaignId,
      offerId: p.offerId,
      campaignName: p.campaignName,
      advertiserName: p.advertiserName,
      relatedConversionId: p.relatedConversionId,
      counterparty: `${p.recipientName} (${p.recipientIdentifier})`,
      direction: isReversed ? 'Credit' : 'Debit',
      amountInr: p.amountInr,
      sourceCurrency: p.sourceCurrency,
      exchangeRateToInr: p.exchangeRateToInr,
      status:
        p.executionMode === 'sandbox_mock' && p.status === 'Paid'
          ? 'Paid (Sandbox Mock)'
          : p.status,
      executionMode: p.executionMode,
      gatewayReference: p.gatewayReference,
      transactionDate: p.paidDate || p.createdDate,
    });
  }

  return entries.sort((a, b) =>
    b.transactionDate.localeCompare(a.transactionDate)
  );
}

// ============================================================================
// UNIVERSAL CAMPAIGN TRACKER & UNIVERSAL REFERRAL TRACKER LOGIC
// ============================================================================

export interface UpiValidationResult {
  valid: boolean;
  normalizedUpi: string;
  maskedUpi: string;
  upiHash: string;
  error: string | null;
  ownershipDisclaimer: string;
}

/**
 * Masks a UPI ID (VPA) so the complete value is never exposed in user-facing interfaces.
 * Example: "aarav.mehta@okicici" -> "aa***a@okicici", "ab@ybl" -> "a***@ybl"
 */
export function maskUpiId(rawOrNormalizedUpi: string): string {
  const clean = (rawOrNormalizedUpi || '').trim().toLowerCase();
  if (!clean || !clean.includes('@')) return '—';
  const [handle, provider] = clean.split('@');
  if (!handle || !provider) return '—';
  if (handle.length <= 2) {
    return `${handle[0] ?? '*'}***@${provider}`;
  }
  if (handle.length <= 4) {
    return `${handle.slice(0, 2)}***@${provider}`;
  }
  return `${handle.slice(0, 2)}***${handle.slice(-1)}@${provider}`;
}

/**
 * Masks a person or channel display name so only leading initials are visible
 * on public referral submission pages (e.g. "Rahul Sharma" -> "Ra*** Sh****").
 * Strips any "@..." VPA/email suffix before masking so a UPI/email is never leaked.
 */
export function formatMaskedPersonName(
  rawName: string | null | undefined
): string {
  const trimmed = (rawName || '').trim();
  if (!trimmed) return 'Verified Partner';
  const withoutAtSuffix = trimmed.includes('@')
    ? trimmed.split('@')[0].trim()
    : trimmed;
  const words = withoutAtSuffix
    .replace(/[._-]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) return 'Verified Partner';

  return words
    .slice(0, 3)
    .map((word) => {
      if (word.length <= 1) return `${word}*`;
      if (word.length === 2) return `${word[0]}*`;
      if (word.length <= 4) return `${word.slice(0, 2)}${'*'.repeat(word.length - 2)}`;
      return `${word.slice(0, 2)}${'*'.repeat(Math.min(5, word.length - 2))}`;
    })
    .join(' ');
}

/**
 * Generates a deterministic opaque hash for a normalized UPI ID so records can be
 * associated and compared (e.g., Same-UPI detection) without storing raw UPI IDs in URLs or logs.
 */
export function hashUpiId(normalizedUpi: string): string {
  const clean = (normalizedUpi || '').trim().toLowerCase();
  if (!clean) return '';
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < clean.length; i++) {
    const ch = clean.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0').slice(0, 4);
  return `upi_sha256_${hex1}${hex2}`;
}

/**
 * Validates and normalizes an entered NPCI UPI Virtual Payment Address (VPA).
 * Never treats an entered UPI ID as proof of account ownership.
 */
export function validateAndNormalizeUpiId(rawUpi: string): UpiValidationResult {
  const disclaimer =
    'Entered UPI ID is used strictly for campaign tracking attribution and payout routing. Entering a UPI ID does not verify bank account ownership.';
  const trimmed = (rawUpi || '').trim().toLowerCase();

  if (!trimmed) {
    return {
      valid: false,
      normalizedUpi: '',
      maskedUpi: '—',
      upiHash: '',
      error: 'Please enter your UPI ID (e.g., name@okicici or mobile@ybl).',
      ownershipDisclaimer: disclaimer,
    };
  }

  if (/\s/.test(trimmed)) {
    return {
      valid: false,
      normalizedUpi: trimmed,
      maskedUpi: '—',
      upiHash: '',
      error: 'UPI ID must not contain spaces.',
      ownershipDisclaimer: disclaimer,
    };
  }

  const parts = trimmed.split('@');
  if (parts.length !== 2) {
    return {
      valid: false,
      normalizedUpi: trimmed,
      maskedUpi: '—',
      upiHash: '',
      error: 'UPI ID must contain exactly one "@" separating your VPA handle and bank handle (e.g., user@okaxis).',
      ownershipDisclaimer: disclaimer,
    };
  }

  const [handle, bank] = parts;
  const handleValid = /^[a-z0-9._-]{2,64}$/.test(handle) && !/^[._-]|[._-]$/.test(handle);
  const bankValid = /^[a-z]{2,32}$/.test(bank);

  if (!handleValid || !bankValid) {
    return {
      valid: false,
      normalizedUpi: trimmed,
      maskedUpi: '—',
      upiHash: '',
      error: 'Invalid UPI ID format. Use 2–64 alphanumeric characters before "@" and a valid PSP/bank handle after "@" (e.g., name@okicici).',
      ownershipDisclaimer: disclaimer,
    };
  }

  return {
    valid: true,
    normalizedUpi: trimmed,
    maskedUpi: maskUpiId(trimmed),
    upiHash: hashUpiId(trimmed),
    error: null,
    ownershipDisclaimer: disclaimer,
  };
}

export type TrackerTimelineMilestoneStatus =
  | 'completed'
  | 'current'
  | 'upcoming'
  | 'failed'
  | 'sandbox_mock';

export interface CampaignTrackerTimelineStep {
  id: string;
  eventName: string;
  eventIdentifier: string;
  status: TrackerTimelineMilestoneStatus;
  statusLabel: string;
  timestamp: string | null;
  progressionInfo: string;
  eligiblePayoutInr: number | null;
  nextExpectedMilestone: string | null;
}

export interface NextMilestoneGuidance {
  currentMilestone: string;
  nextExpectedEvent: string;
  instructions: string;
  currentStatus: string;
  lastUpdated: string;
}

export interface TrackerSubmittedDetails {
  fullName: string;
  email: string;
  maskedUpi: string;
  ipAddress: string;
  submittedAt: string;
  fields: Record<string, string | number | boolean>;
}

export interface TrackerConversionDetails {
  conversionId: string;
  eventName: string;
  status: 'approved' | 'rejected' | 'chargeback';
  timestamp: string;
  clientOfferId?: string;
  txnId?: string;
  signature?: string;
  source?: string;
  deviceId?: string;
  gaid?: string;
}

export interface UniversalCampaignTrackerEvaluation {
  ok: boolean;
  error: string | null;
  campaign: {
    id: string;
    offerId: string;
    name: string;
    brand: string;
    category: string;
    description: string;
    status: CampaignRecord['status'];
    trackingMethod: TrackingMethod;
    templateId: string;
    payableEventId: string;
    conversionCondition: string;
    eligible: boolean;
  } | null;
  trackingReference: string;
  maskedUpi: string;
  upiHash: string;
  clickId: string;
  subId: string;
  currentEventStatus: string;
  latestEventTimestamp: string;
  applicablePayoutInr: number;
  payoutStatusLabel: string;
  overallProgressPercent: number;
  timeline: CampaignTrackerTimelineStep[];
  nextMilestoneGuidance: NextMilestoneGuidance | null;
  hasPersistedSubmission: boolean;
  submissionId: string | null;
  conversionId: string | null;
  paymentId: string | null;
  submittedDetails?: TrackerSubmittedDetails | null;
  conversionDetails?: TrackerConversionDetails | null;
}

/**
 * Resolves a human-friendly Event Name (e.g. "Trade Complete") for any campaign event identifier
 * (e.g. "trade_complete") so user-facing pages and status trackers never show raw snake_case keys.
 */
export function resolveCampaignEventDisplayName(
  campaign:
    | Pick<CampaignRecord, 'conversionEvents' | 'payableEventId'>
    | null
    | undefined,
  rawIdentifierOrName?: string | null
): string {
  const candidate = (
    rawIdentifierOrName ||
    campaign?.payableEventId ||
    ''
  ).trim();

  if (campaign && Array.isArray(campaign.conversionEvents)) {
    if (candidate) {
      const exactMatch = campaign.conversionEvents.find(
        (evt) =>
          evt.identifier.toLowerCase() === candidate.toLowerCase() ||
          evt.name.toLowerCase() === candidate.toLowerCase()
      );
      if (exactMatch && exactMatch.name.trim()) {
        return exactMatch.name.trim();
      }
    } else if (campaign.conversionEvents[0]?.name?.trim()) {
      return campaign.conversionEvents[0].name.trim();
    }
  }

  if (!candidate) {
    return 'Offer Completion';
  }

  // If the string already contains spaces (human-readable label), return as-is
  if (candidate.includes(' ')) {
    return candidate;
  }

  // Humanize snake_case or kebab-case identifier (e.g. "App_installed" -> "App Installed", "random_video_kyc_step_99" -> "Random Video Kyc Step 99")
  if (candidate.includes('_') || candidate.includes('-')) {
    return candidate
      .split(/[_-]+/)
      .filter(Boolean)
      .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
      .join(' ');
  }

  // Preserve PascalCase/camelCase/TitleCase single-word labels (e.g. "Registration", "KYC") or capitalize lowercase single words
  if (/[A-Z]/.test(candidate)) {
    return candidate;
  }

  return candidate.charAt(0).toUpperCase() + candidate.slice(1);
}

interface TrackerMilestoneCandidate {
  id?: string;
  conversionId: string;
  submissionId?: string;
  clickId: string;
  campaignId: string;
  offerId?: string;
  eventType?: string;
  isPayableEvent?: boolean;
  trackingStatus?: string;
  status: string;
  timestamp: string;
}

/**
 * Collects all delivered non-payable milestones (e.g. App_installed / Install / Registration)
 * belonging to a user's submission so users & referrers can see live intermediate progress
 * without unlocking payable conversion confirmation or INR payout eligibility.
 */
function collectMatchedNonPayableMilestones<T extends TrackerMilestoneCandidate>(
  conversions: readonly T[],
  campaign: CampaignRecord,
  submissionId: string | null,
  candidateClicks: ReadonlySet<string>
): T[] {
  const matched: T[] = [];
  for (const c of conversions) {
    if (!isSameCampaignOrOffer(c, campaign)) continue;
    const st = (c.status || '').trim().toLowerCase();
    const trkSt = (c.trackingStatus || '').trim().toLowerCase();
    if (
      st === 'failed' ||
      st === 'rejected' ||
      st === 'chargeback' ||
      trkSt === 'failed'
    ) {
      continue;
    }
    const isNonPayable =
      c.isPayableEvent === false ||
      (c.isPayableEvent !== true &&
        Boolean(c.eventType) &&
        !isPayableCampaignEvent(c.eventType || '', campaign));
    if (!isNonPayable) continue;

    const convClick = (c.clickId || '').trim().toLowerCase();
    const matchesSub = Boolean(submissionId && c.submissionId === submissionId);
    const matchesClick =
      Boolean(convClick) && convClick !== '—' && candidateClicks.has(convClick);
    if (!matchesSub && !matchesClick) continue;

    matched.push(c);
  }

  if (matched.length <= 1) return matched;

  // Sort chronologically and keep earliest milestone per normalized event token
  matched.sort((a, b) => {
    const ta = Date.parse(a.timestamp) || 0;
    const tb = Date.parse(b.timestamp) || 0;
    return ta - tb;
  });

  const seenTokens = new Set<string>();
  const deduped: T[] = [];
  for (const item of matched) {
    const token =
      (item.eventType || 'milestone')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '') || 'milestone';
    if (seenTokens.has(token)) continue;
    seenTokens.add(token);
    deduped.push(item);
  }
  return deduped;
}

/**
 * Evaluates a user's campaign tracking state strictly from real persisted submissions,
 * conversions, and payment records. Zero pending-submission or click-only tracking:
 * nothing is tracked or counted until the user has actually submitted the form.
 */
export function evaluateUniversalCampaignTracker(
  input: {
    campaignIdOrOfferId: string;
    rawUpiId: string;
    clickId?: string;
    subId?: string;
    sessionInitiatedAt?: string;
  },
  context: {
    campaigns: CampaignRecord[];
    submissions: {
      id: string;
      campaignId: string;
      clickId: string;
      subId: string;
      leadEmail: string;
      ipAddress?: string;
      userData?: Record<string, string | number | boolean>;
      status: 'verified' | 'pending' | 'rejected';
      timestamp: string;
    }[];
    conversions: {
      id: string;
      conversionId: string;
      submissionId?: string;
      clickId: string;
      campaignId: string;
      offerId?: string;
      clientOfferId?: string;
      txnId?: string;
      signature?: string;
      source?: string;
      deviceId?: string;
      gaid?: string;
      eventType: string;
      isPayableEvent?: boolean;
      trackingStatus?: string;
      payout: number;
      sourceCurrency: SupportedCurrency;
      exchangeRateToInr: number;
      status: 'approved' | 'pending' | 'rejected' | 'chargeback' | 'failed';
      timestamp: string;
    }[];
    payments: PaymentRecord[];
    rates?: Record<string, number | undefined>;
  }
): UniversalCampaignTrackerEvaluation {
  const rates = context.rates ?? DEFAULT_EXCHANGE_RATES_TO_INR;
  const targetKey = (input.campaignIdOrOfferId || '').trim().toLowerCase();
  const campaign = context.campaigns.find(
    (c) =>
      c.id.toLowerCase() === targetKey ||
      (c.offerId || '').toLowerCase() === targetKey
  );

  if (!campaign) {
    return {
      ok: false,
      error: `Campaign or Offer "${input.campaignIdOrOfferId || 'None'}" could not be found or is not eligible for tracking.`,
      campaign: null,
      trackingReference: '—',
      maskedUpi: '—',
      upiHash: '',
      clickId: '—',
      subId: '—',
      currentEventStatus: 'Unresolved Campaign',
      latestEventTimestamp: '—',
      applicablePayoutInr: 0,
      payoutStatusLabel: 'Not Eligible',
      overallProgressPercent: 0,
      timeline: [],
      nextMilestoneGuidance: null,
      hasPersistedSubmission: false,
      submissionId: null,
      conversionId: null,
      paymentId: null,
      submittedDetails: null,
      conversionDetails: null,
    };
  }

  const friendlyPayableEventName = resolveCampaignEventDisplayName(
    campaign,
    campaign.payableEventId
  );

  const upiVal = validateAndNormalizeUpiId(input.rawUpiId);
  if (!upiVal.valid) {
    return {
      ok: false,
      error: upiVal.error,
      campaign: {
        id: campaign.id,
        offerId: campaign.offerId,
        name: campaign.name,
        brand: campaign.brand,
        category: campaign.category,
        description: campaign.description,
        status: campaign.status,
        trackingMethod: campaign.trackingMethod,
        templateId: campaign.templateId,
        payableEventId: friendlyPayableEventName,
        conversionCondition: campaign.conversionCondition,
        eligible: campaign.status === 'active',
      },
      trackingReference: '—',
      maskedUpi: '—',
      upiHash: '',
      clickId: '—',
      subId: '—',
      currentEventStatus: 'Awaiting Valid UPI ID',
      latestEventTimestamp: '—',
      applicablePayoutInr: getCampaignUnitPayoutInINR(campaign, rates),
      payoutStatusLabel: 'Configured Campaign Payout',
      overallProgressPercent: 0,
      timeline: [],
      nextMilestoneGuidance: null,
      hasPersistedSubmission: false,
      submissionId: null,
      conversionId: null,
      paymentId: null,
      submittedDetails: null,
      conversionDetails: null,
    };
  }

  const { upiHash, maskedUpi, normalizedUpi } = upiVal;
  const shortRef = upiHash.replace('upi_sha256_', '').slice(0, 8).toUpperCase();
  const trackingReference = `TRK-USR-${campaign.offerId}-${shortRef}`;

  // Deduplicate first, then resolve persisted submission(s) for this user's base UPI (supports composite UserUPI__1 / __2 entries)
  const dedupSubs = deduplicateSubmissions(context.submissions, context.conversions);
  const matchingUserSubs = dedupSubs.filter((s) => {
    if (!isSameCampaignOrOffer(s, campaign)) return false;
    const storedHash = String(s.userData?.upi_hash || '');
    const storedUpi = parseCompositeClickId(
      String(s.userData?.upi_id || '').trim().toLowerCase()
    ).baseUpi;
    const storedClick = (s.clickId || '').trim().toLowerCase();
    const storedClickBase = parseCompositeClickId(storedClick).baseUpi;
    return (
      storedHash === upiHash ||
      storedClick === normalizedUpi ||
      storedClickBase === normalizedUpi ||
      storedUpi === normalizedUpi
    );
  });

  // Strict 1:1 approved payable conversion mapping across all campaign submissions
  const oneToOneMap = mapConversionsToSubmissionsOneToOne(
    dedupSubs,
    context.conversions,
    context.campaigns
  );

  // When a user submitted multiple times from different IPs (UserUPI__1, UserUPI__2),
  // surface the latest submission (preferring a converted submission if any entry is converted)
  const sortedUserSubs = [...matchingUserSubs].sort((a, b) => {
    const aConv = oneToOneMap.has(a.id) ? 1 : 0;
    const bConv = oneToOneMap.has(b.id) ? 1 : 0;
    if (aConv !== bConv) return bConv - aConv;
    return (Date.parse(b.timestamp || '') || 0) - (Date.parse(a.timestamp || '') || 0);
  });
  const userSubmission = sortedUserSubs[0];

  const contractualUserPayoutInr = getCampaignUnitPayoutInINR(campaign, rates);

  // Zero pending-submission tracking: if the user has not submitted yet, return clean empty state
  if (!userSubmission) {
    return {
      ok: true,
      error: null,
      campaign: {
        id: campaign.id,
        offerId: campaign.offerId,
        name: campaign.name,
        brand: campaign.brand,
        category: campaign.category,
        description: campaign.description,
        status: campaign.status,
        trackingMethod: campaign.trackingMethod,
        templateId: campaign.templateId,
        payableEventId: friendlyPayableEventName,
        conversionCondition: campaign.conversionCondition,
        eligible: campaign.status === 'active',
      },
      trackingReference,
      maskedUpi,
      upiHash,
      clickId: '—',
      subId: '—',
      currentEventStatus: 'No Submission Found',
      latestEventTimestamp: '—',
      applicablePayoutInr: contractualUserPayoutInr,
      payoutStatusLabel: 'Not Submitted',
      overallProgressPercent: 0,
      timeline: [],
      nextMilestoneGuidance: null,
      hasPersistedSubmission: false,
      submissionId: null,
      conversionId: null,
      paymentId: null,
      submittedDetails: null,
      conversionDetails: null,
    };
  }

  const resolvedClickId =
    userSubmission.clickId && userSubmission.clickId !== '—'
      ? userSubmission.clickId
      : normalizedUpi;
  const resolvedSubId = userSubmission.subId || 'direct';

  const approvedConversion = oneToOneMap.get(userSubmission.id);
  const rejectedConversion = !approvedConversion
    ? context.conversions.find((c) => {
        if (!isSameCampaignOrOffer(c, campaign)) return false;
        const st = (c.status || '').toLowerCase();
        if (st !== 'rejected' && st !== 'chargeback') return false;
        if (c.submissionId && c.submissionId === userSubmission.id) return true;
        const convClick = (c.clickId || '').trim().toLowerCase();
        return (
          convClick === userSubmission.clickId.trim().toLowerCase() ||
          parseCompositeClickId(convClick).baseUpi === normalizedUpi
        );
      })
    : undefined;

  const activeConversion = approvedConversion || rejectedConversion || null;

  // Match payment strictly through the user's approved conversion or normalizedUpi
  const userPayment = context.payments.find((p) => {
    if (!isSameCampaignOrOffer(p, campaign) || p.recipientType !== 'User') return false;
    if (
      approvedConversion &&
      p.relatedConversionId.toLowerCase() ===
        approvedConversion.conversionId.toLowerCase()
    ) {
      return true;
    }
    return p.recipientIdentifier.toLowerCase().includes(normalizedUpi);
  });

  const cleanSubmittedFields: Record<string, string | number | boolean> = {};
  if (userSubmission.userData) {
    for (const [k, v] of Object.entries(userSubmission.userData)) {
      if (k === 'upi_hash' || k === 'upi_id') continue;
      if (v !== undefined && v !== null && String(v).trim() !== '') {
        cleanSubmittedFields[k] = v;
      }
    }
  }

  const submittedDetails: TrackerSubmittedDetails = {
    fullName: String(
      userSubmission.userData?.full_name ||
        userSubmission.userData?.name ||
        'Submitted User'
    ).trim(),
    email:
      userSubmission.leadEmail &&
      userSubmission.leadEmail !== 'unknown@lead.local'
        ? userSubmission.leadEmail
        : '—',
    maskedUpi,
    ipAddress: userSubmission.ipAddress || '—',
    submittedAt: userSubmission.timestamp,
    fields: cleanSubmittedFields,
  };

  const conversionDetails: TrackerConversionDetails | null = activeConversion
    ? {
        conversionId: activeConversion.conversionId,
        eventName: resolveCampaignEventDisplayName(
          campaign,
          activeConversion.eventType || friendlyPayableEventName
        ),
        status: activeConversion.status as 'approved' | 'rejected' | 'chargeback',
        timestamp: activeConversion.timestamp,
        clientOfferId: activeConversion.clientOfferId,
        txnId: activeConversion.txnId,
        signature: activeConversion.signature,
        source: activeConversion.source,
        deviceId: activeConversion.deviceId,
        gaid: activeConversion.gaid,
      }
    : null;

  const isConvConfirmed = Boolean(approvedConversion);
  const isConvRejected = Boolean(rejectedConversion);

  // Payment status evaluation
  let paymentStepStatus: TrackerTimelineMilestoneStatus = 'upcoming';
  let paymentStepLabel = 'Not Yet Settled';
  let paymentInfo =
    'Payout will be processed once conversion is confirmed.';

  if (isConvRejected) {
    paymentStepStatus = 'failed';
    paymentStepLabel = 'Payout Declined (Rejected)';
    paymentInfo =
      'Payout is ineligible because the advertiser rejected this conversion.';
  } else if (userPayment) {
    if (
      userPayment.status === 'Paid' &&
      userPayment.executionMode === 'live_reconciled'
    ) {
      paymentStepStatus = 'completed';
      paymentStepLabel = `Paid (${userPayment.gatewayReference})`;
      paymentInfo = `Settled ${formatINR(userPayment.amountInr)} via ${userPayment.paymentMethod} (Ref: ${userPayment.gatewayReference}).`;
    } else if (
      userPayment.status === 'Paid' &&
      userPayment.executionMode === 'sandbox_mock'
    ) {
      paymentStepStatus = 'sandbox_mock';
      paymentStepLabel = `Sandbox Mock (${userPayment.gatewayReference})`;
      paymentInfo = `Sandbox test executed (${userPayment.gatewayReference}). No live bank transfer occurred.`;
    } else if (
      userPayment.status === 'Pending' ||
      userPayment.status === 'Processing'
    ) {
      paymentStepStatus = 'current';
      paymentStepLabel = `${userPayment.status} (${userPayment.id})`;
      paymentInfo = `Payout ${userPayment.id} (${formatINR(userPayment.amountInr)}) is ${userPayment.status.toLowerCase()} in the settlement queue.`;
    } else if (
      userPayment.status === 'Failed' ||
      userPayment.status === 'Reversed'
    ) {
      paymentStepStatus = 'failed';
      paymentStepLabel = `${userPayment.status} (${userPayment.gatewayReference})`;
      paymentInfo =
        userPayment.failureReason ||
        `Gateway settlement ${userPayment.status.toLowerCase()} (${userPayment.gatewayReference}).`;
    }
  } else if (isConvConfirmed) {
    paymentStepStatus = 'current';
    paymentStepLabel = 'Eligible — Awaiting Settlement';
    paymentInfo = `Conversion ${approvedConversion!.conversionId} is eligible for ${formatINR(contractualUserPayoutInr)} settlement.`;
  }

  // Collect delivered non-payable milestones (e.g., App_installed / Install) for this submission
  const userCandidateClicks = new Set<string>(
    [userSubmission.clickId.trim().toLowerCase(), normalizedUpi].filter(Boolean)
  );
  const trackedMilestones = collectMatchedNonPayableMilestones(
    context.conversions,
    campaign,
    userSubmission.id,
    userCandidateClicks
  );
  const latestTrackedMilestone =
    trackedMilestones.length > 0
      ? trackedMilestones[trackedMilestones.length - 1]
      : null;
  const latestMilestoneDisplayName = latestTrackedMilestone
    ? resolveCampaignEventDisplayName(
        campaign,
        latestTrackedMilestone.eventType || 'Install'
      )
    : null;

  const milestoneTimelineSteps: CampaignTrackerTimelineStep[] =
    trackedMilestones.map((m) => {
      const mToken =
        (m.eventType || 'milestone')
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '') || 'milestone';
      const mDisplayName = resolveCampaignEventDisplayName(
        campaign,
        m.eventType || 'Install'
      );
      return {
        id: `step_milestone_${mToken}`,
        eventName: `Milestone Tracked · ${mDisplayName}`,
        eventIdentifier: mToken,
        status: 'completed',
        statusLabel: `Tracked (${m.conversionId})`,
        timestamp: m.timestamp,
        progressionInfo: `Advertiser tracked "${mDisplayName}" (${m.conversionId}). Non-payable milestone (₹0) — payout unlocks once "${friendlyPayableEventName}" is confirmed.`,
        eligiblePayoutInr: null,
        nextExpectedMilestone: friendlyPayableEventName,
      };
    });

  // Post-submission stages: Submission Event -> [Tracked Milestones (e.g. Install)] -> Conversion Event -> Payment Status
  const timeline: CampaignTrackerTimelineStep[] = [
    {
      id: 'step_submission_received',
      eventName: 'Submission Event',
      eventIdentifier: 'submission_received',
      status: 'completed',
      statusLabel: `Submitted (${userSubmission.id})`,
      timestamp: userSubmission.timestamp,
      progressionInfo: `Submission ${userSubmission.id} recorded from IP ${userSubmission.ipAddress || '—'}.`,
      eligiblePayoutInr: null,
      nextExpectedMilestone:
        milestoneTimelineSteps.length > 0
          ? milestoneTimelineSteps[0].eventName
          : friendlyPayableEventName,
    },
    ...milestoneTimelineSteps,
    {
      id: 'step_conversion_event',
      eventName: `Conversion Event · ${friendlyPayableEventName}`,
      eventIdentifier: campaign.payableEventId || 'conversion_event',
      status: isConvConfirmed
        ? 'completed'
        : isConvRejected
          ? 'failed'
          : 'current',
      statusLabel: isConvConfirmed
        ? `Conversion Tracked (${approvedConversion!.conversionId})`
        : isConvRejected
          ? `Rejected (${rejectedConversion!.conversionId})`
          : 'Awaiting Conversion Event',
      timestamp:
        approvedConversion?.timestamp ?? rejectedConversion?.timestamp ?? null,
      progressionInfo: isConvConfirmed
        ? `Advertiser confirmed "${friendlyPayableEventName}" (${approvedConversion!.conversionId}).`
        : isConvRejected
          ? `Advertiser rejected this conversion (${rejectedConversion!.conversionId}).`
          : `Awaiting advertiser confirmation for "${friendlyPayableEventName}".`,
      eligiblePayoutInr: contractualUserPayoutInr,
      nextExpectedMilestone: 'Payment Status',
    },
    {
      id: 'step_payment_completed',
      eventName: 'Payment Status',
      eventIdentifier: 'payment_completed',
      status: paymentStepStatus,
      statusLabel: paymentStepLabel,
      timestamp: userPayment?.paidDate || userPayment?.createdDate || null,
      progressionInfo: paymentInfo,
      eligiblePayoutInr: userPayment?.amountInr ?? contractualUserPayoutInr,
      nextExpectedMilestone: null,
    },
  ];

  const completedCount = timeline.filter((t) => t.status === 'completed').length;
  const overallProgressPercent = Math.round(
    (completedCount / timeline.length) * 100
  );

  const completedStepsWithTime = timeline.filter(
    (t) =>
      t.timestamp !== null &&
      (t.status === 'completed' ||
        t.status === 'current' ||
        t.status === 'failed' ||
        t.status === 'sandbox_mock')
  );
  const latestStep =
    completedStepsWithTime[completedStepsWithTime.length - 1] || timeline[0];

  const currentEventStatus =
    paymentStepStatus === 'completed'
      ? 'Payment Completed'
      : isConvRejected
        ? 'Conversion Rejected'
        : paymentStepStatus === 'sandbox_mock'
          ? 'Sandbox Mock Tested (Pending Live Settlement)'
          : paymentStepStatus === 'failed'
            ? 'Payment Settlement Failed (Retryable)'
            : isConvConfirmed
              ? `Conversion Tracked · Payment ${userPayment?.status || 'Eligible'}`
              : latestMilestoneDisplayName
                ? `${latestMilestoneDisplayName} Tracked · Awaiting ${friendlyPayableEventName}`
                : `Submitted · Awaiting ${friendlyPayableEventName}`;

  const nextMilestoneGuidance: NextMilestoneGuidance | null =
    paymentStepStatus === 'completed'
      ? null
      : {
          currentMilestone: isConvConfirmed
            ? 'Payment Status'
            : `Conversion Event · ${friendlyPayableEventName}`,
          nextExpectedEvent: isConvConfirmed
            ? 'Payment Completed'
            : friendlyPayableEventName,
          instructions: isConvRejected
            ? 'This conversion was declined by the advertiser and is not eligible for payout.'
            : !isConvConfirmed
              ? `Complete the campaign goal: "${campaign.conversionCondition || friendlyPayableEventName}". Status updates automatically once the advertiser confirms the conversion.`
              : `Conversion ${approvedConversion?.conversionId} is confirmed. Payout of ${formatINR(contractualUserPayoutInr)} is queued for settlement.`,
          currentStatus: currentEventStatus,
          lastUpdated: latestStep?.timestamp || userSubmission.timestamp,
        };

  return {
    ok: true,
    error: null,
    campaign: {
      id: campaign.id,
      offerId: campaign.offerId,
      name: campaign.name,
      brand: campaign.brand,
      category: campaign.category,
      description: campaign.description,
      status: campaign.status,
      trackingMethod: campaign.trackingMethod,
      templateId: campaign.templateId,
      payableEventId: friendlyPayableEventName,
      conversionCondition: campaign.conversionCondition,
      eligible: campaign.status === 'active',
    },
    trackingReference,
    maskedUpi,
    upiHash,
    clickId: resolvedClickId,
    subId: resolvedSubId,
    currentEventStatus,
    latestEventTimestamp: latestStep?.timestamp || userSubmission.timestamp,
    applicablePayoutInr: userPayment?.amountInr ?? contractualUserPayoutInr,
    payoutStatusLabel:
      paymentStepStatus === 'completed'
        ? `Paid (${userPayment?.gatewayReference})`
        : isConvRejected
          ? 'Declined (Rejected)'
          : paymentStepStatus === 'sandbox_mock'
            ? 'Sandbox Mock (No Live Transfer)'
            : isConvConfirmed
              ? `Eligible (${userPayment?.status || 'Pending Settlement'})`
              : 'Pending Conversion',
    overallProgressPercent,
    timeline,
    nextMilestoneGuidance,
    hasPersistedSubmission: true,
    submissionId: userSubmission.id,
    conversionId: approvedConversion?.conversionId ?? null,
    paymentId: userPayment?.id ?? null,
    submittedDetails,
    conversionDetails,
  };
}

export interface ReferralTrackerTimelineStep {
  id: string;
  stageCategory:
    | 'Referral Attribution'
    | 'Qualification'
    | 'Payout Eligibility'
    | 'Payment Completion';
  eventName: string;
  status: TrackerTimelineMilestoneStatus;
  statusLabel: string;
  timestamp: string | null;
  detail: string;
}

export interface AuthorizedReferralTrackerRecordView {
  referralId: string;
  campaignId: string;
  offerId: string;
  campaignName: string;
  referringUserName: string;
  referringUserMaskedUpi: string;
  referrerId: string;
  referredUserName: string;
  referredUserMaskedUpi: string;
  submissionId?: string | null;
  submittedIpAddress?: string;
  submittedAt?: string | null;
  submittedDetails?: TrackerSubmittedDetails | null;
  conversionDetails?: TrackerConversionDetails | null;
  currentReferralStatus:
    | 'Attributed (Pending Qualification)'
    | 'Attributed (Pending Conversion)'
    | 'Qualified & Approved'
    | 'Rejected'
    | 'Rejected (Policy Violation)';
  qualificationStatus: 'Qualified' | 'Pending Milestone' | 'Disqualified';
  payoutEligibilityStatus: 'Eligible for Payout' | 'Not Yet Eligible' | 'Ineligible';
  paymentStatus: 'Paid' | 'Processing' | 'Pending' | 'Failed' | 'Reversed' | 'Sandbox Mock (Unsettled)' | 'Not Queued';
  paymentTransactionReference: string;
  configuredReferralPayoutInr: number;
  isCustomPayoutOverride: boolean;
  applicablePayableEvent: string;
  latestEventName: string;
  latestEventTimestamp: string;
  sameUpiFlagged: boolean;
  notes: string;
  timeline: ReferralTrackerTimelineStep[];
}

export interface UniversalReferralTrackerEvaluation {
  ok: boolean;
  error: string | null;
  sameUpiCollisionBlocked: boolean;
  duplicateReferralBlocked: boolean;
  campaign: {
    id: string;
    offerId: string;
    name: string;
    brand: string;
    status: CampaignRecord['status'];
    referralEnabled: boolean;
    configuredReferralPayoutInr: number;
    isCustomOverride: boolean;
    applicablePayableEvent: string;
    attributionModel: 'first_referrer' | 'last_referrer';
    sameUpiPolicyEnabled: boolean;
  } | null;
  referrerMaskedUpi: string;
  referrerUpiHash: string;
  authorizedRecords: AuthorizedReferralTrackerRecordView[];
}

/**
 * Evaluates Universal Referral Tracker state with strict record-level access control,
 * Same-UPI collision detection, custom campaign referral payout resolution, and
 * zero pending-submission tracking (only real submitted referrals are displayed).
 */
export function evaluateUniversalReferralTracker(
  input: {
    campaignIdOrOfferId: string;
    referrerName: string;
    referrerUpiId: string;
    referredUserName?: string;
    referredUserUpiId?: string;
  },
  context: {
    campaigns: CampaignRecord[];
    referrals: ReferralRecord[];
    submissions: {
      id: string;
      campaignId: string;
      offerId?: string;
      clickId?: string;
      subId?: string;
      leadEmail?: string;
      ipAddress?: string;
      referralId?: string | null;
      userData?: Record<string, string | number | boolean>;
      status: string;
      timestamp: string;
    }[];
    conversions?: {
      id?: string;
      conversionId: string;
      submissionId?: string;
      clickId: string;
      campaignId: string;
      offerId?: string;
      clientOfferId?: string;
      txnId?: string;
      signature?: string;
      source?: string;
      deviceId?: string;
      gaid?: string;
      eventType?: string;
      isPayableEvent?: boolean;
      trackingStatus?: string;
      status: string;
      timestamp: string;
    }[];
    payments: PaymentRecord[];
    rates?: Record<string, number | undefined>;
  }
): UniversalReferralTrackerEvaluation {
  const rates = context.rates ?? DEFAULT_EXCHANGE_RATES_TO_INR;
  const targetKey = (input.campaignIdOrOfferId || '').trim().toLowerCase();
  const campaign = context.campaigns.find(
    (c) =>
      c.id.toLowerCase() === targetKey ||
      (c.offerId || '').toLowerCase() === targetKey
  );

  if (!campaign) {
    return {
      ok: false,
      error: `Referral Campaign "${input.campaignIdOrOfferId || 'None'}" could not be resolved.`,
      sameUpiCollisionBlocked: false,
      duplicateReferralBlocked: false,
      campaign: null,
      referrerMaskedUpi: '—',
      referrerUpiHash: '',
      authorizedRecords: [],
    };
  }

  const effectiveRefPayout = getCampaignEffectiveReferralPayoutInINR(
    campaign,
    rates
  );
  const referralEnabled =
    Boolean(campaign.advancedOptions?.referralFeaturesEnabled) ||
    effectiveRefPayout.amountInr > 0;
  const friendlyCampaignPayableEvent = resolveCampaignEventDisplayName(
    campaign,
    effectiveRefPayout.eventIdentifier
  );

  const campaignSummary = {
    id: campaign.id,
    offerId: campaign.offerId,
    name: campaign.name,
    brand: campaign.brand,
    status: campaign.status,
    referralEnabled,
    configuredReferralPayoutInr: effectiveRefPayout.amountInr,
    isCustomOverride: effectiveRefPayout.isCustomOverride,
    applicablePayableEvent: friendlyCampaignPayableEvent,
    attributionModel:
      campaign.advancedOptions?.referralAttributionModel || 'first_referrer',
    sameUpiPolicyEnabled: Boolean(
      campaign.advancedOptions?.sameUpiIdEnabled ?? true
    ),
  };

  if (!input.referrerName || input.referrerName.trim().length < 2) {
    return {
      ok: false,
      error: 'Please enter the referring user’s full name (at least 2 characters).',
      sameUpiCollisionBlocked: false,
      duplicateReferralBlocked: false,
      campaign: campaignSummary,
      referrerMaskedUpi: '—',
      referrerUpiHash: '',
      authorizedRecords: [],
    };
  }

  const referrerUpiVal = validateAndNormalizeUpiId(input.referrerUpiId);
  if (!referrerUpiVal.valid) {
    return {
      ok: false,
      error: `Referring User UPI Error: ${referrerUpiVal.error}`,
      sameUpiCollisionBlocked: false,
      duplicateReferralBlocked: false,
      campaign: campaignSummary,
      referrerMaskedUpi: '—',
      referrerUpiHash: '',
      authorizedRecords: [],
    };
  }

  // If referred user UPI is provided programmatically, validate & check Same-UPI policy
  let referredUpiVal: UpiValidationResult | null = null;
  if (input.referredUserUpiId && input.referredUserUpiId.trim().length > 0) {
    referredUpiVal = validateAndNormalizeUpiId(input.referredUserUpiId);
    if (!referredUpiVal.valid) {
      return {
        ok: false,
        error: `Referred Person UPI Error: ${referredUpiVal.error}`,
        sameUpiCollisionBlocked: false,
        duplicateReferralBlocked: false,
        campaign: campaignSummary,
        referrerMaskedUpi: referrerUpiVal.maskedUpi,
        referrerUpiHash: referrerUpiVal.upiHash,
        authorizedRecords: [],
      };
    }

    if (
      referrerUpiVal.normalizedUpi === referredUpiVal.normalizedUpi ||
      referrerUpiVal.upiHash === referredUpiVal.upiHash
    ) {
      return {
        ok: false,
        error:
          'Same-UPI Policy Violation: Referring user and referred person cannot share the same UPI ID. Self-referral attribution is blocked.',
        sameUpiCollisionBlocked: true,
        duplicateReferralBlocked: false,
        campaign: campaignSummary,
        referrerMaskedUpi: referrerUpiVal.maskedUpi,
        referrerUpiHash: referrerUpiVal.upiHash,
        authorizedRecords: [],
      };
    }
  }

  const cleanReferrerName = input.referrerName.trim().toLowerCase();
  const normalizedRefUpi = referrerUpiVal.normalizedUpi;
  const refUpiHandle = normalizedRefUpi.split('@')[0] || '';
  const refHashPrefix = referrerUpiVal.upiHash
    .replace('upi_sha256_', '')
    .slice(0, 6)
    .toLowerCase();

  const matchingReferrals = context.referrals.filter((r) => {
    if (!isSameCampaignOrOffer(r, campaign)) return false;
    const matchesDirectReferrerUpi =
      (r.referrerUpi || '').trim().toLowerCase() === normalizedRefUpi;
    const matchesHashInId = (r.referrerId || '')
      .toLowerCase()
      .includes(refHashPrefix);
    const matchesExactReferrerName =
      cleanReferrerName.length >= 2 &&
      (r.referrerName || '').trim().toLowerCase() === cleanReferrerName;
    const matchesUpiInNotes = (r.notes || '')
      .toLowerCase()
      .includes(normalizedRefUpi);
    const matchesUpiInEmail =
      (r.referrerEmail || '').toLowerCase() === normalizedRefUpi ||
      (refUpiHandle.length >= 3 &&
        (r.referrerEmail || '')
          .toLowerCase()
          .startsWith(`${refUpiHandle}@`));
    return (
      matchesDirectReferrerUpi ||
      matchesHashInId ||
      matchesExactReferrerName ||
      matchesUpiInNotes ||
      matchesUpiInEmail
    );
  });

  const dedupSubs = deduplicateSubmissions(
    context.submissions,
    context.conversions
  );
  const oneToOneConvMap = mapConversionsToSubmissionsOneToOne(
    dedupSubs,
    context.conversions || [],
    context.campaigns
  );

  // Pre-index campaign-scoped submissions, conversions, and referral payments once (O(S+C+P))
  const campaignSubs = dedupSubs.filter((s) =>
    isSameCampaignOrOffer(s, campaign)
  );
  const campaignConversions = (context.conversions || []).filter((c) =>
    isSameCampaignOrOffer(c, campaign)
  );
  const referralPaymentByRefId = new Map<string, PaymentRecord>();
  for (const p of context.payments) {
    if (p.recipientType === 'Referral' && p.relatedConversionId) {
      const key = p.relatedConversionId.toLowerCase();
      if (!referralPaymentByRefId.has(key)) {
        referralPaymentByRefId.set(key, p);
      }
    }
  }

  const authorizedRecords: AuthorizedReferralTrackerRecordView[] = [];

  for (const ref of matchingReferrals) {
    const recordPayoutInr =
      ref.payoutAmount > 0
        ? getReferralPayoutInINR(ref, rates)
        : effectiveRefPayout.amountInr;

    const friendlyRecordEventName = resolveCampaignEventDisplayName(
      campaign,
      ref.linkedEventIdentifier || effectiveRefPayout.eventIdentifier
    );

    const notesClickMatch = (ref.notes || '').match(
      /Click ID \(UPI\):\s*([^\s·|,;]+@[^\s·|,;]+)/i
    );
    const notesRawUpi = parseCompositeClickId(notesClickMatch?.[1] || '').baseUpi;

    const linkedSub = campaignSubs.find((s) => {
      if (s.referralId && s.referralId === ref.id) return true;
      const subClickBase = parseCompositeClickId(s.clickId).baseUpi;
      if (
        (s.referralId && s.referralId === ref.referrerId) ||
        (s.subId && s.subId.trim().toLowerCase() === normalizedRefUpi)
      ) {
        const subHash = String(s.userData?.upi_hash || '');
        if (subHash && subHash === ref.referredUpiHash) return true;
        if (notesRawUpi && subClickBase === notesRawUpi) return true;
      }
      const subHash = String(s.userData?.upi_hash || '');
      if (subHash && ref.referredUpiHash && subHash === ref.referredUpiHash) {
        return true;
      }
      return false;
    });

    // Zero pending-submission tracking: skip any unsubmitted referral record unless a confirmed conversion exists
    if (!linkedSub && !ref.conversionCompleted) {
      continue;
    }

    const resolvedReferredRawUpi =
      parseCompositeClickId(String(linkedSub?.userData?.upi_id || '')).baseUpi ||
      (linkedSub?.clickId && linkedSub.clickId.includes('@')
        ? parseCompositeClickId(linkedSub.clickId).baseUpi
        : '') ||
      notesRawUpi;

    const referredUserMaskedUpi = resolvedReferredRawUpi
      ? formatMaskedReferralUpi(resolvedReferredRawUpi)
      : formatMaskedReferralUpi(
          `${(ref.referredUserName || 'us').replace(/[^a-zA-Z0-9]/g, '').slice(0, 2) || 'us'}xxxx@upi`
        );

    // 1:1 approved payable conversion matching
    const approvedConv =
      (linkedSub ? oneToOneConvMap.get(linkedSub.id) : undefined) ||
      (!linkedSub
        ? campaignConversions.find((c) => {
            if ((c.status || '').toLowerCase() !== 'approved') return false;
            if (c.isPayableEvent === false) return false;
            if (
              c.isPayableEvent !== true &&
              c.eventType &&
              !isPayableCampaignEvent(c.eventType, campaign)
            ) {
              return false;
            }
            const convBase = parseCompositeClickId(c.clickId).baseUpi;
            return Boolean(resolvedReferredRawUpi && convBase === resolvedReferredRawUpi);
          })
        : undefined);

    const rejectedConv = !approvedConv
      ? campaignConversions.find((c) => {
          const st = (c.status || '').toLowerCase();
          if (st !== 'rejected' && st !== 'chargeback') return false;
          if (linkedSub && c.submissionId === linkedSub.id) return true;
          const convClick = (c.clickId || '').trim().toLowerCase();
          const convBase = parseCompositeClickId(convClick).baseUpi;
          if (!convClick || convClick === '—') return false;
          return (
            (Boolean(linkedSub?.clickId) &&
              convClick === linkedSub!.clickId!.trim().toLowerCase()) ||
            Boolean(resolvedReferredRawUpi && convBase === resolvedReferredRawUpi)
          );
        })
      : undefined;

    const activeConv = approvedConv || rejectedConv || null;

    // Collect non-payable milestones (e.g. App_installed / Install) tracked for this referred user
    const refCandidateClicks = new Set<string>(
      [
        linkedSub?.clickId?.trim().toLowerCase() || '',
        resolvedReferredRawUpi.toLowerCase(),
      ].filter(Boolean)
    );
    const refTrackedMilestones = collectMatchedNonPayableMilestones(
      campaignConversions,
      campaign,
      linkedSub?.id ?? null,
      refCandidateClicks
    );
    const latestRefMilestone =
      refTrackedMilestones.length > 0
        ? refTrackedMilestones[refTrackedMilestones.length - 1]
        : null;
    const latestRefMilestoneName = latestRefMilestone
      ? resolveCampaignEventDisplayName(
          campaign,
          latestRefMilestone.eventType || 'Install'
        )
      : null;

    const refPayment = referralPaymentByRefId.get(ref.id.toLowerCase());

    const isRejected =
      ref.status === 'rejected' ||
      ref.sameUpiFlagged ||
      Boolean(rejectedConv);
    const isQualified =
      !isRejected &&
      (Boolean(approvedConv) ||
        (ref.conversionCompleted && ref.status === 'approved'));
    const isPayoutEligible = isQualified;

    let paymentStatus: AuthorizedReferralTrackerRecordView['paymentStatus'] =
      'Not Queued';
    let paymentRef = '—';
    let isPaymentCompleted = false;

    if (refPayment) {
      paymentRef = refPayment.gatewayReference || '—';
      if (
        refPayment.status === 'Paid' &&
        refPayment.executionMode === 'live_reconciled'
      ) {
        paymentStatus = 'Paid';
        isPaymentCompleted = true;
      } else if (
        refPayment.status === 'Paid' &&
        refPayment.executionMode === 'sandbox_mock'
      ) {
        paymentStatus = 'Sandbox Mock (Unsettled)';
      } else {
        paymentStatus = refPayment.status;
      }
    }

    const cleanSubFields: Record<string, string | number | boolean> = {};
    if (linkedSub?.userData) {
      for (const [k, v] of Object.entries(linkedSub.userData)) {
        if (k === 'upi_hash' || k === 'upi_id') continue;
        if (v !== undefined && v !== null && String(v).trim() !== '') {
          cleanSubFields[k] = v;
        }
      }
    }

    const submittedDetails: TrackerSubmittedDetails = {
      fullName:
        String(
          linkedSub?.userData?.full_name ||
            linkedSub?.userData?.name ||
            ref.referredUserName ||
            'Referred User'
        ).trim(),
      email:
        linkedSub?.leadEmail && linkedSub.leadEmail !== 'unknown@lead.local'
          ? linkedSub.leadEmail
          : '—',
      maskedUpi: referredUserMaskedUpi,
      ipAddress: linkedSub?.ipAddress || '—',
      submittedAt: linkedSub?.timestamp || ref.createdAt,
      fields: cleanSubFields,
    };

    const conversionDetails: TrackerConversionDetails | null = activeConv
      ? {
          conversionId: activeConv.conversionId,
          eventName: resolveCampaignEventDisplayName(
            campaign,
            activeConv.eventType || friendlyRecordEventName
          ),
          status: activeConv.status as 'approved' | 'rejected' | 'chargeback',
          timestamp: activeConv.timestamp,
          clientOfferId: activeConv.clientOfferId,
          txnId: activeConv.txnId,
          signature: activeConv.signature,
          source: activeConv.source,
          deviceId: activeConv.deviceId,
          gaid: activeConv.gaid,
        }
      : null;

    const refMilestoneSteps: ReferralTrackerTimelineStep[] =
      refTrackedMilestones.map((m) => {
        const mToken =
          (m.eventType || 'milestone')
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '') || 'milestone';
        const mDisplayName = resolveCampaignEventDisplayName(
          campaign,
          m.eventType || 'Install'
        );
        return {
          id: `${ref.id}_milestone_${mToken}`,
          stageCategory: 'Qualification',
          eventName: `Milestone Tracked · ${mDisplayName}`,
          status: 'completed',
          statusLabel: `Tracked (${m.conversionId})`,
          timestamp: m.timestamp,
          detail: `Referred user (${referredUserMaskedUpi}) completed milestone "${mDisplayName}" (₹0 non-payable). Referral payout unlocks once "${friendlyRecordEventName}" is confirmed.`,
        };
      });

    // Post-submission timeline: Submission Event -> [Tracked Milestones (e.g. Install)] -> Conversion Event -> Payment Status
    const timeline: ReferralTrackerTimelineStep[] = [
      {
        id: `${ref.id}_submission`,
        stageCategory: 'Qualification',
        eventName: 'Submission Event',
        status: isRejected ? 'failed' : 'completed',
        statusLabel: linkedSub
          ? `Submitted (${linkedSub.id})`
          : 'Submitted',
        timestamp: linkedSub?.timestamp || ref.createdAt,
        detail: `Referred user (${referredUserMaskedUpi}) submitted via your referral link (IP: ${linkedSub?.ipAddress || '—'}).`,
      },
      ...refMilestoneSteps,
      {
        id: `${ref.id}_conversion`,
        stageCategory: 'Qualification',
        eventName: `Conversion Event · ${friendlyRecordEventName}`,
        status: isRejected
          ? 'failed'
          : isQualified
            ? 'completed'
            : 'current',
        statusLabel: isRejected
          ? 'Rejected by Advertiser'
          : isQualified
            ? `Conversion Tracked${approvedConv ? ` (${approvedConv.conversionId})` : ''}`
            : 'Awaiting Conversion Event',
        timestamp: isQualified
          ? approvedConv?.timestamp || ref.createdAt
          : rejectedConv?.timestamp || null,
        detail: isRejected
          ? 'Conversion was declined by the advertiser.'
          : isQualified
            ? `Referred user (${referredUserMaskedUpi}) completed "${friendlyRecordEventName}".`
            : `Awaiting referred user to complete "${friendlyRecordEventName}".`,
      },
      {
        id: `${ref.id}_paid`,
        stageCategory: 'Payment Completion',
        eventName: 'Payment Status',
        status: isPaymentCompleted
          ? 'completed'
          : isRejected
            ? 'failed'
            : paymentStatus === 'Sandbox Mock (Unsettled)'
              ? 'sandbox_mock'
              : paymentStatus === 'Processing' ||
                  paymentStatus === 'Pending' ||
                  isPayoutEligible
                ? 'current'
                : paymentStatus === 'Failed' || paymentStatus === 'Reversed'
                  ? 'failed'
                  : 'upcoming',
        statusLabel: isPaymentCompleted
          ? `Paid (${paymentRef})`
          : isRejected
            ? 'Declined'
            : paymentStatus === 'Not Queued'
              ? isPayoutEligible
                ? `Eligible (${formatINR(recordPayoutInr)})`
                : 'Pending Conversion'
              : `${paymentStatus} (${paymentRef})`,
        timestamp: refPayment?.paidDate || refPayment?.createdDate || null,
        detail: isPaymentCompleted
          ? `Referral payout of ${formatINR(recordPayoutInr)} settled via ${refPayment?.paymentMethod} (Ref: ${paymentRef}).`
          : isRejected
            ? 'Payout blocked because the conversion was rejected.'
            : isPayoutEligible
              ? `Referral reward of ${formatINR(recordPayoutInr)} is eligible for settlement.`
              : 'Unlocks automatically once the referred user’s conversion is confirmed.',
      },
    ];

    const completedTimeline = timeline.filter(
      (s) =>
        s.status === 'completed' ||
        s.status === 'current' ||
        s.status === 'failed' ||
        s.status === 'sandbox_mock'
    );
    const latestStep =
      completedTimeline[completedTimeline.length - 1] || timeline[0];
    const resolvedLatestEventName =
      !isQualified && !isRejected && latestRefMilestoneName
        ? `${latestRefMilestoneName} Tracked · Awaiting ${friendlyRecordEventName}`
        : latestStep.eventName;
    const resolvedLatestEventTimestamp =
      !isQualified && !isRejected && latestRefMilestone?.timestamp
        ? latestRefMilestone.timestamp
        : latestStep.timestamp || ref.createdAt;

    authorizedRecords.push({
      referralId: ref.id,
      campaignId: ref.campaignId,
      offerId: ref.offerId,
      campaignName: ref.campaignName,
      referringUserName: ref.referrerName,
      referringUserMaskedUpi: formatMaskedReferralUpi(
        referrerUpiVal.normalizedUpi
      ),
      referrerId: ref.referrerId,
      referredUserName: ref.referredUserName,
      referredUserMaskedUpi,
      submissionId: linkedSub?.id ?? null,
      submittedIpAddress: linkedSub?.ipAddress || '—',
      submittedAt: linkedSub?.timestamp || ref.createdAt,
      submittedDetails,
      conversionDetails,
      currentReferralStatus: isRejected
        ? 'Rejected'
        : isQualified
          ? 'Qualified & Approved'
          : 'Attributed (Pending Conversion)',
      qualificationStatus: isRejected
        ? 'Disqualified'
        : isQualified
          ? 'Qualified'
          : 'Pending Milestone',
      payoutEligibilityStatus: isRejected
        ? 'Ineligible'
        : isPayoutEligible
          ? 'Eligible for Payout'
          : 'Not Yet Eligible',
      paymentStatus,
      paymentTransactionReference: paymentRef,
      configuredReferralPayoutInr: recordPayoutInr,
      isCustomPayoutOverride:
        effectiveRefPayout.isCustomOverride ||
        recordPayoutInr !== getCampaignReferralPayoutInINR(campaign, rates),
      applicablePayableEvent: friendlyRecordEventName,
      latestEventName: resolvedLatestEventName,
      latestEventTimestamp: resolvedLatestEventTimestamp,
      sameUpiFlagged: ref.sameUpiFlagged,
      notes: ref.notes,
      timeline,
    });
  }

  return {
    ok: true,
    error: null,
    sameUpiCollisionBlocked: false,
    duplicateReferralBlocked: false,
    campaign: campaignSummary,
    referrerMaskedUpi: formatMaskedReferralUpi(referrerUpiVal.normalizedUpi),
    referrerUpiHash: referrerUpiVal.upiHash,
    authorizedRecords,
  };
}

// ============================================================================
// SHAREABLE UNIVERSAL TRACKER LINKS & OPEN-EVENT ANALYTICS
// ============================================================================

export type UniversalTrackerOpenEventType =
  | 'universal_campaign_tracker_open'
  | 'universal_referral_tracker_open';

export const UNIVERSAL_TRACKER_DEDUP_WINDOW_MINUTES = 30;

export interface UniversalShareableTrackerLinks {
  origin: string;
  campaignTrackerRoute: string;
  campaignTrackerUrl: string;
  referralTrackerRoute: string;
  referralTrackerUrl: string;
}

/**
 * Generates permanent, publicly accessible shareable URLs for the
 * Universal Campaign Tracker (/track/campaign) and Universal Referral Tracker (/track/referral)
 * using the configured production origin or current browser/request origin.
 * Never embeds raw UPI IDs, personal information, or secret credentials.
 */
export function buildUniversalShareableTrackerLinks(
  runtimeOrigin?: string
): UniversalShareableTrackerLinks {
  const configuredDomain = (
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXT_PUBLIC_CROSX_DOMAIN ||
    'https://crosmo.crosx.in'
  ).trim();

  const rawOrigin =
    (runtimeOrigin && runtimeOrigin.trim()) ||
    configuredDomain ||
    'https://crosmo.crosx.in';

  const cleanOrigin = rawOrigin.replace(/\/+$/, '');
  const campaignTrackerRoute = '/track/campaign';
  const referralTrackerRoute = '/track/referral';

  return {
    origin: cleanOrigin,
    campaignTrackerRoute,
    campaignTrackerUrl: `${cleanOrigin}${campaignTrackerRoute}`,
    referralTrackerRoute,
    referralTrackerUrl: `${cleanOrigin}${referralTrackerRoute}`,
  };
}

export interface UniversalTrackerOpenEvent {
  id: string;
  eventType: UniversalTrackerOpenEventType;
  visitorFingerprint: string;
  campaignId: string | null;
  offerId: string | null;
  device: 'Desktop' | 'Mobile' | 'Tablet';
  os: string;
  isBotFiltered: boolean;
  isDuplicateWithinWindow: boolean;
  timestamp: string;
}

export interface UniversalTrackerKpiSummary {
  /** Primary KPI 1: Deduplicated non-bot visits recorded for Universal Campaign Tracker */
  universalCampaignTrackerClicks: number;
  /** Total non-bot opens recorded for Universal Campaign Tracker */
  universalCampaignTrackerTotalVisits: number;
  /** Automated/bot opens filtered out for Universal Campaign Tracker */
  universalCampaignTrackerBotFiltered: number;
  /** Primary KPI 2: Deduplicated non-bot visits recorded for Universal Referral Tracker */
  referralTrackerClicks: number;
  /** Total non-bot opens recorded for Universal Referral Tracker */
  referralTrackerTotalVisits: number;
  /** Automated/bot opens filtered out for Universal Referral Tracker */
  referralTrackerBotFiltered: number;
  /** Primary KPI 3: Currently active, valid provisioned tracking configurations */
  activeTrackers: number;
  /** Total provisioned tracker configurations */
  totalTrackers: number;
}

const BOT_OR_PREVIEW_USER_AGENT_REGEX =
  /(googlebot|bingbot|slurp|duckduckbot|baiduspider|yandexbot|facebookexternalhit|twitterbot|linkedinbot|whatsapp|telegrambot|discordbot|curl\/|wget\/|python-requests|python-urllib|scrapy|postmanruntime|lighthouse|gtmetrix|pingdom|uptimerobot|wheregoes|redirectdetective|redirectchecker|redirect-path|linkgrabber|http-client|axios\/|got\/|node-fetch|undici|headlesschrome|phantomjs|puppeteer|playwright)/i;

/**
 * Identifies automated crawlers, social-media link previewers (WhatsApp/Telegram/Twitter bots),
 * and CLI scrapers so link previews in chat apps do not inflate human tracker click counts.
 */
export function isAutomatedOrBotUserAgent(userAgent: string): boolean {
  const ua = (userAgent || '').trim();
  if (!ua) return false;
  return BOT_OR_PREVIEW_USER_AGENT_REGEX.test(ua);
}

/**
 * Generates an opaque, privacy-preserving visitor fingerprint hash from IP and User-Agent
 * so duplicate visits can be deduplicated without storing raw PII in analytics events.
 */
export function buildTrackerVisitorFingerprint(
  ipAddress: string,
  userAgent: string
): string {
  const normalized = `${(ipAddress || '0.0.0.0').trim().toLowerCase()}|${(
    userAgent || 'unknown'
  )
    .trim()
    .toLowerCase()}`;
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const hex1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const hex2 = (h2 >>> 0).toString(16).padStart(8, '0').slice(0, 4);
  return `vfp_${hex1}${hex2}`;
}

/**
 * Evaluates and constructs a Universal Tracker open event with bot filtering
 * and session-window deduplication (default 30 minutes per visitor fingerprint and tracker type).
 */
export function evaluateUniversalTrackerOpenEvent(input: {
  id?: string;
  eventType: UniversalTrackerOpenEventType;
  ipAddress: string;
  userAgent: string;
  visitorFingerprintOverride?: string;
  campaignId?: string | null;
  offerId?: string | null;
  device?: 'Desktop' | 'Mobile' | 'Tablet';
  os?: string;
  timestamp?: string;
  existingEvents: UniversalTrackerOpenEvent[];
  dedupWindowMinutes?: number;
}): {
  event: UniversalTrackerOpenEvent;
  countedAsUniqueClick: boolean;
} {
  const nowIso = input.timestamp || new Date().toISOString();
  const nowMs = new Date(nowIso).getTime();
  const windowMs =
    (input.dedupWindowMinutes ?? UNIVERSAL_TRACKER_DEDUP_WINDOW_MINUTES) *
    60 *
    1000;

  const isBotFiltered = isAutomatedOrBotUserAgent(input.userAgent);
  const visitorFingerprint =
    input.visitorFingerprintOverride?.trim() ||
    buildTrackerVisitorFingerprint(input.ipAddress, input.userAgent);

  const isDuplicateWithinWindow =
    !isBotFiltered &&
    input.existingEvents.some((existing) => {
      if (existing.isBotFiltered) return false;
      if (existing.eventType !== input.eventType) return false;
      if (existing.visitorFingerprint !== visitorFingerprint) return false;
      const existingMs = new Date(existing.timestamp).getTime();
      if (Number.isNaN(existingMs) || Number.isNaN(nowMs)) return false;
      return Math.abs(nowMs - existingMs) <= windowMs;
    });

  const event: UniversalTrackerOpenEvent = {
    id:
      input.id ||
      `UTO-${100000 + (getSecureUint32() % 900000)}`,
    eventType: input.eventType,
    visitorFingerprint,
    campaignId: input.campaignId ?? null,
    offerId: input.offerId ?? null,
    device: input.device || 'Desktop',
    os: input.os || 'Linux / Unix',
    isBotFiltered,
    isDuplicateWithinWindow,
    timestamp: nowIso,
  };

  return {
    event,
    countedAsUniqueClick: !isBotFiltered && !isDuplicateWithinWindow,
  };
}

/**
 * Calculates the 3 primary KPIs for the Attribution Tracker page:
 * 1. Universal Campaign Tracker Clicks (deduplicated non-bot universal_campaign_tracker_open events)
 * 2. Referral Tracker Clicks (deduplicated non-bot universal_referral_tracker_open events)
 * 3. Active Trackers (active, valid provisioned tracker configurations)
 * Never substitutes campaign clicks, conversions, or payouts for universal tracker clicks.
 */
export function calculateUniversalTrackerKpis(
  trackers: TrackerRecord[],
  openEvents: UniversalTrackerOpenEvent[],
  campaigns?: Pick<CampaignRecord, 'id' | 'status'>[]
): UniversalTrackerKpiSummary {
  let universalCampaignTrackerClicks = 0;
  let universalCampaignTrackerTotalVisits = 0;
  let universalCampaignTrackerBotFiltered = 0;

  let referralTrackerClicks = 0;
  let referralTrackerTotalVisits = 0;
  let referralTrackerBotFiltered = 0;

  for (const evt of openEvents) {
    if (evt.eventType === 'universal_campaign_tracker_open') {
      if (evt.isBotFiltered) {
        universalCampaignTrackerBotFiltered += 1;
      } else {
        universalCampaignTrackerTotalVisits += 1;
        if (!evt.isDuplicateWithinWindow) {
          universalCampaignTrackerClicks += 1;
        }
      }
    } else if (evt.eventType === 'universal_referral_tracker_open') {
      if (evt.isBotFiltered) {
        referralTrackerBotFiltered += 1;
      } else {
        referralTrackerTotalVisits += 1;
        if (!evt.isDuplicateWithinWindow) {
          referralTrackerClicks += 1;
        }
      }
    }
  }

  const activeCampaignIds = campaigns
    ? new Set(
        campaigns
          .filter((c) => (c.status || '').toLowerCase() === 'active')
          .map((c) => c.id)
      )
    : null;

  const activeTrackers = trackers.filter((t) => {
    if (t.status !== 'active') return false;
    if (!t.trackingUrl || !t.trackingUrl.trim()) return false;
    if (activeCampaignIds && !activeCampaignIds.has(t.campaignId)) {
      return false;
    }
    return true;
  }).length;

  return {
    universalCampaignTrackerClicks,
    universalCampaignTrackerTotalVisits,
    universalCampaignTrackerBotFiltered,
    referralTrackerClicks,
    referralTrackerTotalVisits,
    referralTrackerBotFiltered,
    activeTrackers,
    totalTrackers: trackers.length,
  };
}

// ============================================================================
// TEMPLATE UI DESIGN THEME REGISTRY (4 ORDERED PRODUCTION THEMES)
// 1st: Aurora Glass (Existing signature frosted sunset bento UI)
// 2nd: Editorial Studio (Cool silver-gray studio frame + coral-orange spotlight)
// 3rd: Cobalt FinTech (Asymmetric electric cobalt visual panel + crisp white form)
// 4th: Obsidian Neon (Deep obsidian canvas + emerald-to-solar-orange aurora beam)
// ============================================================================

export type TemplateUiThemeId =
  | 'aurora_glass'
  | 'editorial_studio'
  | 'cobalt_fintech'
  | 'obsidian_neon'
  | 'midnight_beam'
  | 'violet_prism';

export type TemplateTypeValue =
  | 'Aurora Glass'
  | 'Editorial Studio'
  | 'Cobalt FinTech'
  | 'Obsidian Neon'
  | 'Midnight Beam'
  | 'Violet Prism';

export interface TemplateUiThemeMeta {
  id: TemplateUiThemeId;
  order: 1 | 2 | 3 | 4 | 5 | 6;
  value: TemplateTypeValue;
  label: string;
  badge: string;
  description: string;
  swatches: [string, string, string];
  isDark: boolean;
}

export const TEMPLATE_UI_THEMES: readonly TemplateUiThemeMeta[] = [
  {
    id: 'aurora_glass',
    order: 1,
    value: 'Aurora Glass',
    label: 'Aurora Glass',
    badge: '01 · Default Signature',
    description:
      'Luminous warm sunset aurora backdrop with frosted bento window and vermilion CTA.',
    swatches: ['#FFF3EB', '#FF3B00', '#FCE7F3'],
    isDark: false,
  },
  {
    id: 'editorial_studio',
    order: 2,
    value: 'Editorial Studio',
    label: 'Editorial Studio',
    badge: '02 · Silver & Coral',
    description:
      'Cool studio silver frame, bold editorial display type, coral-orange reward stage, and obsidian pill CTA.',
    swatches: ['#D7D8DA', '#FF4D1A', '#111111'],
    isDark: false,
  },
  {
    id: 'cobalt_fintech',
    order: 3,
    value: 'Cobalt FinTech',
    label: 'Cobalt FinTech',
    badge: '03 · Split Cobalt',
    description:
      'Asymmetric electric cobalt reward showcase paired with a crisp pure-white intake panel and metric strip.',
    swatches: ['#1B5CFF', '#FFFFFF', '#22C55E'],
    isDark: false,
  },
  {
    id: 'obsidian_neon',
    order: 4,
    value: 'Obsidian Neon',
    label: 'Obsidian Neon',
    badge: '04 · Dark Kinetic',
    description:
      'Deep obsidian dark canvas illuminated by an organic emerald-to-solar-orange aurora beam and dark glass cards.',
    swatches: ['#060709', '#22C55E', '#FF4D00'],
    isDark: true,
  },
  {
    id: 'midnight_beam',
    order: 5,
    value: 'Midnight Beam',
    label: 'Midnight Beam',
    badge: '05 · Starlight Spotlight',
    description:
      'Deep midnight starfield canvas with an electric cobalt upward light beam framing a crisp white centered card and tile reward display.',
    swatches: ['#050612', '#2563EB', '#FFFFFF'],
    isDark: true,
  },
  {
    id: 'violet_prism',
    order: 6,
    value: 'Violet Prism',
    label: 'Violet Prism',
    badge: '06 · Royal Indigo Glass',
    description:
      'Royal indigo-violet backdrop with luminous periwinkle display highlights, sculpted translucent glass prism artwork, and crisp intake surface.',
    swatches: ['#2D245B', '#43349A', '#B7ABFF'],
    isDark: true,
  },
] as const;

export function resolveTemplateUiTheme(
  templateType?: string | null
): TemplateUiThemeMeta {
  const normalized = (templateType || '').trim().toLowerCase();
  if (
    normalized === 'editorial studio' ||
    normalized === 'editorial_studio' ||
    normalized === 'editorial'
  ) {
    return TEMPLATE_UI_THEMES[1];
  }
  if (
    normalized === 'cobalt fintech' ||
    normalized === 'cobalt_fintech' ||
    normalized === 'cobalt'
  ) {
    return TEMPLATE_UI_THEMES[2];
  }
  if (
    normalized === 'obsidian neon' ||
    normalized === 'obsidian_neon' ||
    normalized === 'obsidian'
  ) {
    return TEMPLATE_UI_THEMES[3];
  }
  if (
    normalized === 'midnight beam' ||
    normalized === 'midnight_beam' ||
    normalized === 'midnight'
  ) {
    return TEMPLATE_UI_THEMES[4];
  }
  if (
    normalized === 'violet prism' ||
    normalized === 'violet_prism' ||
    normalized === 'violet'
  ) {
    return TEMPLATE_UI_THEMES[5];
  }
  // Default / 1st design ('Aurora Glass' and all legacy types like 'Lead Capture', 'Postback Schema', 'Offer Wall')
  return TEMPLATE_UI_THEMES[0];
}

export function normalizeTemplateTypeValue(
  templateType?: string | null
): TemplateTypeValue {
  return resolveTemplateUiTheme(templateType).value;
}

// ============================================================================
// Postback Event & Status Normalization Helpers (Affiliate Network Resilient)
// ============================================================================

export const STANDARD_AFFILIATE_EVENT_TOKENS = new Set([
  'approved',
  'verified',
  'confirmed',
  'rejected',
  'conversion',
  'goal',
  'complete',
  'completed',
  'lead',
  'lead_qualified',
  'qualified_lead',
  'install',
  'app_install',
  'register',
  'registration',
  'signup',
  'sign_up',
  'kyc',
  'kyc_approved',
  'kyc_verified',
  'kyc_complete',
  'account_open',
  'account_opened',
  'demat_open',
  'demat_opened',
  'trade',
  'first_trade',
  'deposit',
  'first_deposit',
  'ftd',
  'trial_activated',
  'sale',
  'purchase',
  'order',
  'order_completed',
  'disbursed',
  'loan_disbursed',
  'card_approved',
  'card_issued',
]);

export function normalizeAffiliateEventToken(raw: string | null | undefined): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[+\s-]+/g, '_')
    .replace(/[^a-z0-9_]/g, '')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');
}

export function isAuthorizedCampaignEventMatch(
  rawEvent: string | null | undefined,
  campaignEvents: { identifier: string; name: string }[] = []
): boolean {
  const cleanRaw = String(rawEvent || '').trim().toLowerCase();
  const normalized = normalizeAffiliateEventToken(rawEvent);
  if (!cleanRaw || !normalized) return false;
  if (STANDARD_AFFILIATE_EVENT_TOKENS.has(normalized)) return true;

  return campaignEvents.some((ev) => {
    const idLower = String(ev.identifier || '').trim().toLowerCase();
    const idNorm = normalizeAffiliateEventToken(ev.identifier);
    const nameNorm = normalizeAffiliateEventToken(ev.name);
    return (
      idLower === cleanRaw ||
      idNorm === normalized ||
      nameNorm === normalized ||
      (idNorm.length >= 3 && (idNorm.includes(normalized) || normalized.includes(idNorm))) ||
      (nameNorm.length >= 3 && (nameNorm.includes(normalized) || normalized.includes(nameNorm)))
    );
  });
}

export function normalizePostbackStatusAlias(
  raw: string | number | null | undefined
): 'approved' | 'pending' | 'rejected' {
  const token = String(raw ?? '')
    .trim()
    .toLowerCase();
  if (!token) return 'approved';
  if (
    token === 'rejected' ||
    token === 'reject' ||
    token === 'declined' ||
    token === 'decline' ||
    token === 'cancelled' ||
    token === 'canceled' ||
    token === 'chargeback' ||
    token === 'reversed' ||
    token === 'invalid' ||
    token === 'fraud' ||
    token === 'failed' ||
    token === '0'
  ) {
    return 'rejected';
  }
  if (
    token === 'pending' ||
    token === 'hold' ||
    token === 'on_hold' ||
    token === 'processing' ||
    token === 'under_review' ||
    token === '2'
  ) {
    return 'pending';
  }
  return 'approved';
}

// ============================================================================
// CRM Management: Offline Client Excel / CSV Report Parser & Auto-Matcher
// ============================================================================

export type CrmMatchStatus =
  | 'ready_to_convert'
  | 'ready_to_reject'
  | 'already_converted'
  | 'unmatched';

export type CrmMatchMethod =
  | 'upi_or_click_id'
  | 'submission_id'
  | 'mobile'
  | 'email'
  | 'full_name'
  | 'none';

export interface CrmRawInputRow {
  rowNumber: number;
  upiOrClickId: string;
  submissionId: string;
  subId: string;
  mobile: string;
  email: string;
  fullName: string;
  campaignHint: string;
  event: string;
  payout: number | null;
  status: 'approved' | 'pending' | 'rejected';
  txnId: string;
  timestamp: string;
  rawRecord: Record<string, string>;
}

export interface CrmMatchedPreviewRow {
  rowKey: string;
  rowNumber: number;
  matchStatus: CrmMatchStatus;
  matchMethod: CrmMatchMethod;
  reason: string;
  input: CrmRawInputRow;
  submissionId: string | null;
  campaignId: string | null;
  campaignName: string;
  offerId: string;
  userUpiId: string;
  userFullName: string;
  userMobile: string;
  userEmail: string;
  userIpAddress: string;
  submittedAt: string | null;
  referralRecordId: string | null;
  referralCode: string | null;
  referrerName: string | null;
  referrerUpi: string | null;
  userPayoutInr: number;
  advertiserRevenueInr: number;
  referrerPayoutInr: number;
  resolvedEvent: string;
  resolvedTxnId: string;
  resolvedStatus: 'approved' | 'pending' | 'rejected';
  existingConversionId: string | null;
}

export interface CrmBatchMatchSummary {
  totalRows: number;
  readyToConvertCount: number;
  readyToRejectCount: number;
  alreadyConvertedCount: number;
  unmatchedCount: number;
  referralLinkedCount: number;
  totalEstimatedPayoutInr: number;
  totalEstimatedRevenueInr: number;
  rows: CrmMatchedPreviewRow[];
}

export interface CrmCommitItemPayload {
  submissionId: string;
  campaignId: string;
  clickId: string;
  userUpiId: string;
  subId?: string;
  referralRecordId?: string | null;
  event: string;
  status: 'approved' | 'pending' | 'rejected';
  payoutInr?: number;
  revenueInr?: number;
  txnId?: string;
  timestamp?: string;
}

function normalizeCrmHeaderKey(header: unknown): string {
  return String(header ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

export function normalizeIndianMobileDigits(raw: string | null | undefined): string {
  const digits = String(raw || '').replace(/\D+/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  return digits.length >= 10 ? digits.slice(-10) : digits;
}

/**
 * Pure RFC-4180 CSV & Excel/Google-Sheets TSV parser.
 */
export function parseCrmDelimitedText(text: string): {
  headers: string[];
  rows: string[][];
} {
  const cleaned = String(text || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim();

  if (!cleaned) {
    return { headers: [], rows: [] };
  }

  const firstLine = cleaned.split('\n')[0] || '';
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const commaCount = (firstLine.match(/,/g) || []).length;
  const semicolonCount = (firstLine.match(/;/g) || []).length;
  const delimiter =
    tabCount >= commaCount && tabCount > 0
      ? '\t'
      : semicolonCount > commaCount && semicolonCount > 0
        ? ';'
        : ',';

  const matrix: string[][] = [];
  let currentRow: string[] = [];
  let currentCell = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentCell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentCell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentCell.trim());
      currentCell = '';
    } else if (ch === '\n') {
      currentRow.push(currentCell.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        matrix.push(currentRow);
      }
      currentRow = [];
      currentCell = '';
    } else {
      currentCell += ch;
    }
  }
  currentRow.push(currentCell.trim());
  if (currentRow.some((cell) => cell.length > 0)) {
    matrix.push(currentRow);
  }

  if (matrix.length === 0) {
    return { headers: [], rows: [] };
  }

  const [headers, ...rows] = matrix;
  return { headers, rows };
}

function pickCellByAliases(
  normalizedRow: Record<string, string>,
  aliases: string[]
): string {
  for (const alias of aliases) {
    const val = normalizedRow[alias];
    if (val && val.trim()) return val.trim();
  }
  for (const [k, v] of Object.entries(normalizedRow)) {
    if (!v || !v.trim()) continue;
    for (const alias of aliases) {
      if (k.includes(alias) || alias.includes(k)) {
        return v.trim();
      }
    }
  }
  return '';
}

export function normalizeCrmUploadedRows(
  rawHeaders: unknown[],
  rawRows: unknown[][]
): CrmRawInputRow[] {
  const headers = rawHeaders.map((h, idx) => {
    const clean = String(h ?? '').trim();
    return clean || `col_${idx + 1}`;
  });
  const normHeaderKeys = headers.map((h) => normalizeCrmHeaderKey(h));

  const output: CrmRawInputRow[] = [];

  for (let i = 0; i < rawRows.length; i++) {
    const row = rawRows[i];
    if (!Array.isArray(row)) continue;

    const rawRecord: Record<string, string> = {};
    const normalizedRecord: Record<string, string> = {};
    let hasAnyValue = false;

    for (let c = 0; c < headers.length; c++) {
      const cellVal = row[c];
      let strVal = '';
      if (cellVal instanceof Date && Number.isFinite(cellVal.getTime())) {
        strVal = cellVal.toISOString();
      } else if (cellVal !== null && cellVal !== undefined) {
        strVal = String(cellVal).trim();
      }
      if (strVal) hasAnyValue = true;
      rawRecord[headers[c]] = strVal;
      if (normHeaderKeys[c]) {
        normalizedRecord[normHeaderKeys[c]] = strVal;
      }
    }

    if (!hasAnyValue) continue;

    let upiOrClickId = pickCellByAliases(normalizedRecord, [
      'upi_id',
      'upi',
      'user_upi',
      'user_upi_id',
      'click_id',
      'clickid',
      'aff_click_id',
      'customer_upi',
      'vpa',
    ]);
    const submissionId = pickCellByAliases(normalizedRecord, [
      'submission_id',
      'sub_record_id',
      'lead_id',
    ]);
    const subId = pickCellByAliases(normalizedRecord, [
      'sub_id',
      'subid',
      'referral_code',
      'ref_code',
      'referral_id',
      'aff_sub',
      'p1',
    ]);
    const mobile = pickCellByAliases(normalizedRecord, [
      'mobile',
      'mobile_number',
      'phone',
      'phone_number',
      'contact',
      'contact_number',
      'whatsapp',
    ]);
    const email = pickCellByAliases(normalizedRecord, [
      'email',
      'email_id',
      'email_address',
      'lead_email',
      'user_email',
    ]);
    const fullName = pickCellByAliases(normalizedRecord, [
      'full_name',
      'name',
      'user_name',
      'customer_name',
      'lead_name',
      'applicant_name',
    ]);
    const campaignHint = pickCellByAliases(normalizedRecord, [
      'campaign_id',
      'campaign',
      'campaign_name',
      'offer_id',
      'offer',
      'offer_name',
      'brand',
    ]);
    const event = pickCellByAliases(normalizedRecord, [
      'event',
      'event_type',
      'goal',
      'goal_name',
      'conversion_event',
      'milestone',
    ]);
    const rawPayout = pickCellByAliases(normalizedRecord, [
      'payout',
      'payout_inr',
      'amount',
      'revenue',
      'commission',
      'advertiser_payout',
    ]);
    const rawStatus = pickCellByAliases(normalizedRecord, [
      'status',
      'conversion_status',
      'lead_status',
      'result',
      'state',
    ]);
    const txnId = pickCellByAliases(normalizedRecord, [
      'txn_id',
      'tx_id',
      'transaction_id',
      'conversion_id',
      'order_id',
      'reference_id',
      'utr',
    ]);
    const timestamp = pickCellByAliases(normalizedRecord, [
      'timestamp',
      'conversion_date',
      'converted_at',
      'date',
      'created_at',
    ]);

    if (!upiOrClickId) {
      for (const val of Object.values(rawRecord)) {
        if (
          val &&
          /^[a-z0-9._-]{2,}@[a-z0-9]{2,}$/i.test(val) &&
          !val.includes('.com') &&
          !val.includes('.in')
        ) {
          upiOrClickId = val;
          break;
        }
      }
    }

    const parsedPayout = parseOptionalPayoutParam(rawPayout);

    output.push({
      rowNumber: i + 2,
      upiOrClickId,
      submissionId,
      subId,
      mobile,
      email,
      fullName,
      campaignHint,
      event,
      payout: parsedPayout !== undefined ? parsedPayout : null,
      status: normalizePostbackStatusAlias(rawStatus || 'approved'),
      txnId,
      timestamp,
      rawRecord,
    });
  }

  return output;
}

export function matchCrmRowsAgainstReports(
  rows: CrmRawInputRow[],
  context: {
    campaigns: CampaignRecord[];
    submissions: {
      id: string;
      campaignId: string;
      campaignName: string;
      offerId?: string;
      clickId: string;
      subId?: string;
      leadEmail: string;
      ipAddress: string;
      status: string;
      referralId?: string | null;
      timestamp: string;
      userData: Record<string, string | number | boolean>;
    }[];
    conversions: {
      id: string;
      conversionId: string;
      clickId: string;
      campaignId: string;
      submissionId?: string;
      status: string;
      eventType?: string;
    }[];
    referrals: ReferralRecord[];
    rates?: ExchangeRateTable;
    defaultCampaignId?: string | null;
    defaultEvent?: string | null;
  }
): CrmBatchMatchSummary {
  const rates = context.rates || DEFAULT_EXCHANGE_RATES_TO_INR;
  const campaignById = new Map<string, CampaignRecord>();
  const campaignByExactKey = new Map<string, CampaignRecord>();
  for (const camp of context.campaigns) {
    const idLower = camp.id.toLowerCase();
    campaignById.set(idLower, camp);
    campaignByExactKey.set(idLower, camp);
    if (camp.offerId) campaignByExactKey.set(camp.offerId.toLowerCase(), camp);
    if (camp.name) campaignByExactKey.set(camp.name.toLowerCase(), camp);
    if (camp.brand) campaignByExactKey.set(camp.brand.toLowerCase(), camp);
  }

  const campaignHintCache = new Map<string, CampaignRecord | undefined>();
  const resolveCampaignFromHint = (hint: string): CampaignRecord | undefined => {
    const clean = (hint || '').trim().toLowerCase();
    if (!clean) return undefined;
    const exact = campaignByExactKey.get(clean);
    if (exact) return exact;
    if (campaignHintCache.has(clean)) return campaignHintCache.get(clean);
    const partial = context.campaigns.find((c) => c.name.toLowerCase().includes(clean));
    campaignHintCache.set(clean, partial);
    return partial;
  };

  const existingApprovedBySubmissionId = new Map<string, string>();
  const existingApprovedByCampAndClick = new Map<string, string>();
  for (const conv of context.conversions) {
    const st = (conv.status || '').toLowerCase();
    if (st === 'chargeback' || st === 'rejected') continue;
    if (conv.submissionId) {
      existingApprovedBySubmissionId.set(conv.submissionId, conv.conversionId || conv.id);
    }
    const ck = `${(conv.campaignId || '').toLowerCase()}::${(conv.clickId || '').toLowerCase()}`;
    if (conv.clickId && conv.clickId !== '—' && !existingApprovedByCampAndClick.has(ck)) {
      existingApprovedByCampAndClick.set(ck, conv.conversionId || conv.id);
    }
  }

  // Pre-index referrals in O(F) for O(1) referral resolution per row
  const referralByCampUpiHash = new Map<string, ReferralRecord>();
  const referralByCampCode = new Map<string, ReferralRecord>();
  for (const r of context.referrals) {
    const campLower = r.campaignId.toLowerCase();
    if (r.referredUpiHash) {
      const k = `${campLower}::${r.referredUpiHash}`;
      if (!referralByCampUpiHash.has(k)) referralByCampUpiHash.set(k, r);
    }
    if (r.referrerId) {
      const k1 = `${campLower}::${r.referrerId.toLowerCase()}`;
      if (!referralByCampCode.has(k1)) referralByCampCode.set(k1, r);
    }
    const k2 = `${campLower}::${r.id.toLowerCase()}`;
    if (!referralByCampCode.has(k2)) referralByCampCode.set(k2, r);
  }

  // Pre-extract submission fields ONCE and pre-sort newest-first ONCE in O(S log S)
  type RawSub = (typeof context.submissions)[number];
  interface IndexedSub {
    sub: RawSub;
    campLower: string;
    tsMs: number;
    upi: string;
    upiLower: string;
    clickLower: string;
    name: string;
    nameLower: string;
    mob: string;
    mob10: string;
    email: string;
    emailLower: string;
  }

  const indexedSubs: IndexedSub[] = context.submissions.map((sub) => {
    const ud = sub.userData || {};
    const clickClean = sub.clickId && sub.clickId !== '—' ? sub.clickId.trim() : '';
    const upi = String(ud.upi_id || ud.upi || clickClean || '').trim();
    const name = String(ud.full_name || ud.name || ud.user_name || '').trim();
    const mob = String(
      ud.mobile || ud.mobile_number || ud.phone || ud.phone_number || ''
    ).trim();
    const email = String(ud.email || sub.leadEmail || '').trim();
    return {
      sub,
      campLower: sub.campaignId.toLowerCase(),
      tsMs: Date.parse(sub.timestamp) || 0,
      upi,
      upiLower: upi.toLowerCase(),
      clickLower: clickClean.toLowerCase(),
      name,
      nameLower: name.toLowerCase(),
      mob,
      mob10: normalizeIndianMobileDigits(mob),
      email,
      emailLower: email.toLowerCase(),
    };
  });
  indexedSubs.sort((a, b) => b.tsMs - a.tsMs);

  // Build O(1) inverted hash maps across pre-sorted submissions
  const subById = new Map<string, IndexedSub>();
  const subsByUpi = new Map<string, IndexedSub[]>();
  const subsByMobile = new Map<string, IndexedSub[]>();
  const subsByEmail = new Map<string, IndexedSub[]>();
  const subsByName = new Map<string, IndexedSub[]>();

  const pushIndex = (map: Map<string, IndexedSub[]>, key: string, item: IndexedSub) => {
    if (!key) return;
    const arr = map.get(key);
    if (arr) arr.push(item);
    else map.set(key, [item]);
  };

  for (const item of indexedSubs) {
    subById.set(item.sub.id.toLowerCase(), item);
    if (item.clickLower) {
      pushIndex(subsByUpi, item.clickLower, item);
      const baseClick = parseCompositeClickId(item.clickLower).baseUpi;
      if (baseClick && baseClick !== item.clickLower) {
        pushIndex(subsByUpi, baseClick, item);
      }
    }
    if (item.upiLower && item.upiLower !== item.clickLower) {
      pushIndex(subsByUpi, item.upiLower, item);
    }
    if (item.mob10.length >= 10) pushIndex(subsByMobile, item.mob10, item);
    if (item.emailLower && item.emailLower.includes('@')) {
      pushIndex(subsByEmail, item.emailLower, item);
    }
    if (item.nameLower.length >= 3) pushIndex(subsByName, item.nameLower, item);
  }

  const batchClaimedSubmissionIds = new Set<string>();
  const defaultCamp = context.defaultCampaignId
    ? campaignById.get(context.defaultCampaignId.toLowerCase())
    : undefined;

  // Picks the newest unclaimed candidate matching optional campaign filter in O(bucket.length) ~= O(1)
  const pickBestFromBucket = (
    bucket: IndexedSub[] | undefined,
    campFilterLower: string | null
  ): IndexedSub | undefined => {
    if (!bucket || bucket.length === 0) return undefined;
    let firstClaimedMatch: IndexedSub | undefined;
    for (let i = 0; i < bucket.length; i++) {
      const cand = bucket[i];
      if (campFilterLower && cand.campLower !== campFilterLower) continue;
      const claimed =
        existingApprovedBySubmissionId.has(cand.sub.id) ||
        batchClaimedSubmissionIds.has(cand.sub.id);
      if (!claimed) return cand;
      if (!firstClaimedMatch) firstClaimedMatch = cand;
    }
    return firstClaimedMatch;
  };

  const matchedRows: CrmMatchedPreviewRow[] = [];

  for (const row of rows) {
    const hintedCamp = resolveCampaignFromHint(row.campaignHint) || defaultCamp;
    const campFilterLower = hintedCamp ? hintedCamp.id.toLowerCase() : null;

    let matchedIndexed: IndexedSub | undefined;
    let matchMethod: CrmMatchMethod = 'none';

    const rowUpiLower = row.upiOrClickId.trim().toLowerCase();
    const rowSubIdLower = row.submissionId.trim().toLowerCase();
    const rowMobile10 = normalizeIndianMobileDigits(row.mobile);
    const rowEmailLower = row.email.trim().toLowerCase();
    const rowNameLower = row.fullName.trim().toLowerCase();

    if (rowSubIdLower) {
      const exactSub = subById.get(rowSubIdLower);
      if (exactSub && (!campFilterLower || exactSub.campLower === campFilterLower)) {
        matchedIndexed = exactSub;
        matchMethod = 'submission_id';
      }
    }

    if (!matchedIndexed && rowUpiLower) {
      matchedIndexed =
        pickBestFromBucket(subsByUpi.get(rowUpiLower), campFilterLower) ||
        pickBestFromBucket(
          subsByUpi.get(parseCompositeClickId(rowUpiLower).baseUpi),
          campFilterLower
        );
      if (matchedIndexed) matchMethod = 'upi_or_click_id';
    }

    if (!matchedIndexed && rowMobile10.length >= 10) {
      matchedIndexed = pickBestFromBucket(subsByMobile.get(rowMobile10), campFilterLower);
      if (matchedIndexed) matchMethod = 'mobile';
    }

    if (!matchedIndexed && rowEmailLower && rowEmailLower.includes('@')) {
      matchedIndexed = pickBestFromBucket(subsByEmail.get(rowEmailLower), campFilterLower);
      if (matchedIndexed) matchMethod = 'email';
    }

    if (!matchedIndexed && rowNameLower.length >= 3) {
      const bucket = subsByName.get(rowNameLower);
      if (bucket) {
        const scoped = campFilterLower
          ? bucket.filter((b) => b.campLower === campFilterLower)
          : bucket;
        if (scoped.length === 1) {
          matchedIndexed = scoped[0];
          matchMethod = 'full_name';
        }
      }
    }

    if (!matchedIndexed) {
      matchedRows.push({
        rowKey: `crm-row-${row.rowNumber}`,
        rowNumber: row.rowNumber,
        matchStatus: 'unmatched',
        matchMethod: 'none',
        reason: hintedCamp
          ? `No matching submission found in Reports for ${hintedCamp.name}.`
          : 'No matching submission found in Reports (check UPI ID, Mobile, Email, or Campaign).',
        input: row,
        submissionId: null,
        campaignId: hintedCamp?.id || null,
        campaignName: hintedCamp?.name || row.campaignHint || 'Unmatched',
        offerId: hintedCamp?.offerId || '',
        userUpiId: row.upiOrClickId || '—',
        userFullName: row.fullName || '—',
        userMobile: row.mobile || '—',
        userEmail: row.email || '—',
        userIpAddress: '—',
        submittedAt: null,
        referralRecordId: null,
        referralCode: row.subId || null,
        referrerName: null,
        referrerUpi: null,
        userPayoutInr: 0,
        advertiserRevenueInr: row.payout ?? 0,
        referrerPayoutInr: 0,
        resolvedEvent: row.event || context.defaultEvent || 'kyc_approved',
        resolvedTxnId: row.txnId || `crm_row_${row.rowNumber}`,
        resolvedStatus: row.status,
        existingConversionId: null,
      });
      continue;
    }

    const matchedSub = matchedIndexed.sub;
    const camp = campaignById.get(matchedIndexed.campLower) || hintedCamp;
    const resolvedUpi = matchedIndexed.upi || row.upiOrClickId || matchedSub.clickId || '—';

    const subRefCode = (
      matchedSub.referralId ||
      (matchedSub.subId &&
      matchedSub.subId !== 'direct' &&
      matchedSub.subId !== 'direct_s2s'
        ? matchedSub.subId
        : '') ||
      row.subId ||
      ''
    ).trim();

    const baseResolvedUpi = parseCompositeClickId(resolvedUpi).baseUpi || resolvedUpi;
    const upiCheck = validateAndNormalizeUpiId(baseResolvedUpi);
    const matchedReferral =
      (upiCheck.valid
        ? referralByCampUpiHash.get(`${matchedIndexed.campLower}::${upiCheck.upiHash}`)
        : undefined) ||
      (subRefCode
        ? referralByCampCode.get(`${matchedIndexed.campLower}::${subRefCode.toLowerCase()}`)
        : undefined);

    const referrerUpiFromSub = String(
      matchedSub.userData?.referrer_upi ||
        matchedSub.userData?.referrerUpi ||
        (matchedSub.subId && matchedSub.subId.includes('@') ? matchedSub.subId : '') ||
        matchedReferral?.referrerUpi ||
        matchedReferral?.referrerId ||
        ''
    ).trim();
    const referrerNameFromSub = String(
      matchedSub.userData?.referrer_name ||
        matchedSub.userData?.referrerName ||
        matchedReferral?.referrerName ||
        ''
    ).trim();

    const baseUserPayoutInr = camp ? getCampaignUnitPayoutInINR(camp, rates) : 0;
    const baseAdvRevInr = camp
      ? getCampaignAdvertiserPayoutInINR(camp, rates)
      : baseUserPayoutInr;
    // Always honor Campaign Creation's configured Advertiser Payout when campaign is matched
    const resolvedAdvRevInr = camp
      ? baseAdvRevInr
      : row.payout !== null && row.payout > 0
        ? roundPaise(row.payout)
        : baseAdvRevInr;
    const baseRefPayoutInr = matchedReferral
      ? roundPaise(
          (matchedReferral.payoutAmount || 0) * (matchedReferral.exchangeRateToInr || 1)
        )
      : camp && (subRefCode || referrerUpiFromSub)
        ? roundPaise((camp.referralPayout || 0) * (camp.exchangeRateToInr || 1))
        : 0;

    const resolvedEvent =
      row.event ||
      context.defaultEvent ||
      camp?.payableEventId ||
      camp?.conversionEvents?.[0]?.identifier ||
      'kyc_approved';

    const resolvedTxnId =
      row.txnId ||
      `crm_${matchedSub.id.toLowerCase()}_${normalizeAffiliateEventToken(resolvedEvent) || 'conv'}`;

    const campClickKey = `${matchedIndexed.campLower}::${(matchedSub.clickId || resolvedUpi).toLowerCase()}`;
    const existingConvId =
      existingApprovedBySubmissionId.get(matchedSub.id) ||
      existingApprovedByCampAndClick.get(campClickKey) ||
      null;

    const duplicateInBatch = batchClaimedSubmissionIds.has(matchedSub.id);

    let matchStatus: CrmMatchStatus;
    let reason: string;

    if (duplicateInBatch) {
      matchStatus = 'already_converted';
      reason = `Duplicate row inside uploaded file for submission ${matchedSub.id} (1:1 deduplication enforced).`;
    } else if (existingConvId && row.status !== 'rejected') {
      matchStatus = 'already_converted';
      reason = `Already converted (${existingConvId}) — skipped to prevent duplicate payout.`;
    } else if (row.status === 'rejected') {
      matchStatus = 'ready_to_reject';
      reason = existingConvId
        ? `Will mark existing conversion ${existingConvId} as rejected/chargeback.`
        : `Will log rejected/chargeback CRM report entry for ${matchedSub.id}.`;
      batchClaimedSubmissionIds.add(matchedSub.id);
    } else {
      matchStatus = 'ready_to_convert';
      reason =
        matchedReferral || subRefCode
          ? `Matched submission ${matchedSub.id} + Referral (${referrerNameFromSub || subRefCode}). Ready to trigger user & referral conversion.`
          : `Matched submission ${matchedSub.id} in Reports. Ready to trigger conversion.`;
      batchClaimedSubmissionIds.add(matchedSub.id);
    }

    matchedRows.push({
      rowKey: `crm-row-${row.rowNumber}-${matchedSub.id}`,
      rowNumber: row.rowNumber,
      matchStatus,
      matchMethod,
      reason,
      input: row,
      submissionId: matchedSub.id,
      campaignId: matchedSub.campaignId,
      campaignName: camp?.name || matchedSub.campaignName,
      offerId: camp?.offerId || matchedSub.offerId || '',
      userUpiId: resolvedUpi,
      userFullName: matchedIndexed.name || row.fullName || '—',
      userMobile: matchedIndexed.mob || row.mobile || '—',
      userEmail: matchedIndexed.email || row.email || '—',
      userIpAddress: matchedSub.ipAddress || '—',
      submittedAt: matchedSub.timestamp,
      referralRecordId: matchedReferral?.id || null,
      referralCode: subRefCode || matchedReferral?.referrerId || null,
      referrerName: referrerNameFromSub || null,
      referrerUpi: referrerUpiFromSub || null,
      userPayoutInr: row.status === 'rejected' ? 0 : baseUserPayoutInr,
      advertiserRevenueInr: row.status === 'rejected' ? 0 : resolvedAdvRevInr,
      referrerPayoutInr: row.status === 'rejected' ? 0 : baseRefPayoutInr,
      resolvedEvent,
      resolvedTxnId,
      resolvedStatus: row.status,
      existingConversionId: existingConvId,
    });
  }

  let readyToConvertCount = 0;
  let readyToRejectCount = 0;
  let alreadyConvertedCount = 0;
  let unmatchedCount = 0;
  let referralLinkedCount = 0;
  let totalEstimatedPayoutInr = 0;
  let totalEstimatedRevenueInr = 0;

  for (const r of matchedRows) {
    if (r.matchStatus === 'ready_to_convert') {
      readyToConvertCount++;
      totalEstimatedPayoutInr = roundPaise(
        totalEstimatedPayoutInr + r.userPayoutInr + r.referrerPayoutInr
      );
      totalEstimatedRevenueInr = roundPaise(
        totalEstimatedRevenueInr + r.advertiserRevenueInr
      );
      if (r.referralRecordId || r.referralCode || r.referrerUpi) {
        referralLinkedCount++;
      }
    } else if (r.matchStatus === 'ready_to_reject') {
      readyToRejectCount++;
    } else if (r.matchStatus === 'already_converted') {
      alreadyConvertedCount++;
    } else {
      unmatchedCount++;
    }
  }

  return {
    totalRows: matchedRows.length,
    readyToConvertCount,
    readyToRejectCount,
    alreadyConvertedCount,
    unmatchedCount,
    referralLinkedCount,
    totalEstimatedPayoutInr,
    totalEstimatedRevenueInr,
    rows: matchedRows,
  };
}




