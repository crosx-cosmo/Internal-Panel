'use client';

import React, { createContext, useContext, useState, useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
import { toast } from 'sonner';
import {
  INITIAL_CAMPAIGNS,
  INITIAL_SUBMISSIONS,
  INITIAL_CLICKS,
  INITIAL_CONVERSIONS,
  INITIAL_POSTBACK_CONFIG,
  INITIAL_IP_WHITELIST,
  INITIAL_TEMPLATES,
  INITIAL_API_KEYS,
  INITIAL_ACTIVITY_LOGS,
  INITIAL_REFERRALS,
  INITIAL_TRACKERS,
  INITIAL_PAYMENTS,
  INITIAL_BILLINGS,
  INITIAL_TRACKER_OPEN_EVENTS,
  type SubmissionRecord,
  type ClickRecord,
  type ConversionRecord,
  type GlobalPostbackConfig,
  type IpWhitelistRecord,
  type TemplateRecord,
  type ApiKeyRecord,
  type ActivityLogItem,
  type DatabaseClearCategory,
} from './mock-data';
import type {
  OutboundWebhookDeliveryLog,
  OutboundWebhookEndpoint,
  OutboundWebhookEventType,
} from './webhook-types';
import {
  DEFAULT_EXCHANGE_RATES_TO_INR,
  DEFAULT_ADVANCED_OPTIONS,
  generateUniqueOfferId,
  roundPaise,
  evaluateUnifiedPostbackEvent,
  validatePayoutEligibility,
  convertToINR,
  deduplicateSubmissions,
  buildSubmissionDeduplicationKey,
  reconcileCampaignMetricsFromLedger,
  isPublicCrosXRoutePath,
  isSameCampaignOrOffer,
  type CampaignRecord,
  type SupportedCurrency,
  type ExchangeRateTable,
  type ReferralRecord,
  type TrackerRecord,
  type UnifiedPostbackRequest,
  type UnifiedPostbackEvaluationResult,
  type PaymentRecord,
  type PaymentRecipientType,
  type PaymentMethodType,
  type PaymentStatus,
  type PaymentExecutionEnvironment,
  type BillingTransactionRecord,
  type BillingTransactionStatus,
  type PayoutEligibilityValidationResult,
  evaluateUniversalTrackerOpenEvent,
  type UniversalTrackerOpenEvent,
  type UniversalTrackerOpenEventType,
  type CrmCommitItemPayload,
} from './crosx-logic';

let clientIdCounter = 0;

function generateClientEntityId(prefix: string, lowercase = false): string {
  clientIdCounter += 1;
  const ts = Date.now().toString(36);
  const rand =
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 8)
      : clientIdCounter.toString(36).padStart(4, '0');
  const token = `${ts}${rand}`;
  return lowercase
    ? `${prefix}${token.toLowerCase()}`
    : `${prefix}-${token.toUpperCase()}`;
}
import {
  AUTH_ACTIVITY_LOGS_STORAGE_KEY,
  INITIAL_AUTH_LOGIN_ATTEMPTS,
  appendStoredAuthLoginAttempt,
  getClientSessionHeaders,
  mergeAuthActivityLogs,
  readStoredAuthLoginAttempts,
  type AuthLoginAttemptRecord,
} from './auth-rbac';

export type NavSectionId =
  | 'dashboard'
  | 'campaign-create'
  | 'campaign-all'
  | 'reports-submission'
  | 'reports-click'
  | 'reports-conversion'
  | 'reports-crm'
  | 'management-referral'
  | 'management-tracker'
  | 'earning-payments'
  | 'earning-revenue'
  | 'postback-global'
  | 'postback-webhooks'
  | 'postback-ip'
  | 'template-create'
  | 'template-all'
  | 'profile'
  | 'api'
  | 'settings';

export interface UserProfile {
  fullName: string;
  email: string;
  role: string;
  department: string;
  timezone: string;
  twoFactorEnabled: boolean;
  sessionTimeoutMinutes: number;
  avatarUrl?: string | null;
}

export interface SystemSettings {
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

const ACTIVE_SECTION_STORAGE_KEY = 'crosx-active-section-v1';
const PROFILE_STORAGE_KEY = 'crosx-profile-prod-v1';
const PROFILE_AVATAR_STORAGE_KEY = 'crosx-profile-avatar-v1';

// Operational ledgers are strictly server-authoritative (Supabase) — never cache them in localStorage
// so fresh devices and refreshes never display stale or resurrected records.
const STALE_OPERATIONAL_STORAGE_KEYS = [
  'crosx-campaigns-prod-v1',
  'crosx-referrals-prod-v1',
  'crosx-trackers-prod-v1',
  'crosx-templates-prod-v1',
  'crosx-submissions-prod-v1',
  'crosx-clicks-prod-v1',
  'crosx-conversions-prod-v1',
  'crosx-postback-prod-v1',
  'crosx-payments-prod-v1',
  'crosx-billings-prod-v1',
  'crosx-tracker-open-events-prod-v1',
  'crosx-campaigns-v4-store',
  'crosx-referrals-v4-store',
  'crosx-trackers-v3-store',
  'crosx-templates-v3-store',
  'crosx-submissions-v4-store',
  'crosx-clicks-v3-store',
  'crosx-conversions-v4-store',
  'crosx-postback-v3-store',
  'crosx-payments-v1-store',
  'crosx-billings-v1-store',
  'crosx-tracker-open-events-v1-store',
  'crosx-voice-messages-v1',
  'crosx-voice-messages-prod-v1',
  'crosx-auth-activity-logs-v1-store',
];

function resolvePrimaryCampaignId(
  rawOfferId: string,
  existingCampaigns: CampaignRecord[]
): string {
  const cleaned = rawOfferId
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^A-Za-z0-9_-]/g, '');
  const base =
    cleaned || generateUniqueOfferId(existingCampaigns.map((c) => c.offerId));
  const taken = new Set(existingCampaigns.map((c) => c.id.toUpperCase()));
  if (!taken.has(base.toUpperCase())) {
    return base;
  }
  let suffix = 2;
  while (taken.has(`${base}-${suffix}`.toUpperCase())) {
    suffix += 1;
  }
  return `${base}-${suffix}`;
}

const VALID_NAV_SECTIONS: Set<NavSectionId> = new Set([
  'dashboard',
  'campaign-create',
  'campaign-all',
  'reports-submission',
  'reports-click',
  'reports-conversion',
  'reports-crm',
  'management-referral',
  'management-tracker',
  'earning-payments',
  'earning-revenue',
  'postback-global',
  'postback-webhooks',
  'postback-ip',
  'template-create',
  'template-all',
  'profile',
  'api',
  'settings',
]);

export type BackendSyncStatus = 'loading' | 'ready' | 'error';

interface CrosXStoreContextValue {
  backendSyncStatus: BackendSyncStatus;
  backendSyncError: string | null;
  retryBackendSync: () => Promise<void>;
  refreshBackendState: () => Promise<boolean>;
  activeSection: NavSectionId;
  setActiveSection: (section: NavSectionId) => void;
  editingWizardCampaignId: string | null;
  setEditingWizardCampaignId: (id: string | null) => void;
  campaigns: CampaignRecord[];
  addCampaign: (
    campaign: Omit<
      CampaignRecord,
      'id' | 'clicks' | 'conversions' | 'revenue' | 'payoutTotal' | 'createdAt' | 'exchangeRateToInr'
    > & { exchangeRateToInr?: number }
  ) => CampaignRecord;
  updateCampaign: (id: string, patch: Partial<CampaignRecord>) => void;
  deleteCampaign: (id: string) => void;
  referrals: ReferralRecord[];
  trackers: TrackerRecord[];
  addTracker: (
    item: Omit<
      TrackerRecord,
      | 'id'
      | 'clicks'
      | 'conversions'
      | 'referralConversions'
      | 'avgLatencyMs'
      | 'trackedPayoutInr'
      | 'lastPingAt'
      | 'createdAt'
    >
  ) => TrackerRecord;
  trackerOpenEvents: UniversalTrackerOpenEvent[];
  recordUniversalTrackerOpen: (input: {
    eventType: UniversalTrackerOpenEventType;
    ipAddress?: string;
    userAgent?: string;
    visitorFingerprintOverride?: string;
    campaignId?: string | null;
    offerId?: string | null;
    device?: 'Desktop' | 'Mobile' | 'Tablet';
    os?: string;
  }) => { event: UniversalTrackerOpenEvent; countedAsUniqueClick: boolean };
  submissions: SubmissionRecord[];
  addSubmission: (input: {
    campaignId: string;
    clickId?: string;
    subId?: string;
    source?: string;
    leadEmail: string;
    userData: Record<string, string | number | boolean>;
    referralId?: string | null;
    os?: string;
    device?: 'Mobile' | 'Desktop' | 'Tablet';
    ipAddress?: string;
    skipBackendSync?: boolean;
  }) => SubmissionRecord;
  deleteSubmission: (ids: string[]) => Promise<boolean>;
  clicks: ClickRecord[];
  recordTrackedClick: (input: {
    campaignId: string;
    subId?: string;
    source?: string;
    os?: string;
    device?: 'Mobile' | 'Desktop' | 'Tablet';
    ipAddress?: string;
    skipBackendSync?: boolean;
  }) => ClickRecord;
  conversions: ConversionRecord[];
  updateConversionStatus: (ids: string[], status: ConversionRecord['status']) => void;
  deleteConversion: (ids: string[]) => void;
  clearDatabaseRecords: (categories: DatabaseClearCategory[]) => Promise<{
    ok: boolean;
    message: string;
    clearedCounts?: Record<string, number>;
  }>;
  importCrmConversions: (input: {
    fileName: string;
    items: CrmCommitItemPayload[];
  }) => Promise<{
    ok: boolean;
    message: string;
    createdCount: number;
    rejectedCount: number;
    referralsQualifiedCount: number;
    skippedCount: number;
  }>;
  dispatchUnifiedPostback: (req: UnifiedPostbackRequest) => UnifiedPostbackEvaluationResult;
  postbackConfig: GlobalPostbackConfig;
  updatePostbackConfig: (config: GlobalPostbackConfig) => void;
  outboundWebhooks: OutboundWebhookEndpoint[];
  webhookDeliveries: OutboundWebhookDeliveryLog[];
  refreshOutboundWebhooks: () => Promise<void>;
  addOutboundWebhook: (input: {
    name: string;
    url: string;
    method: 'POST' | 'GET';
    events: OutboundWebhookEventType[];
    campaignIds?: string[];
    timeoutMs?: number;
    maxRetries?: number;
  }) => Promise<{ ok: boolean; message: string; webhook?: OutboundWebhookEndpoint }>;
  updateOutboundWebhook: (
    id: string,
    patch: Partial<OutboundWebhookEndpoint>
  ) => Promise<{ ok: boolean; message: string }>;
  toggleOutboundWebhook: (id: string) => Promise<{ ok: boolean; message: string }>;
  deleteOutboundWebhook: (id: string) => Promise<{ ok: boolean; message: string }>;
  rotateWebhookSecret: (
    id: string
  ) => Promise<{ ok: boolean; message: string; signingSecret?: string }>;
  testOutboundWebhook: (
    id: string
  ) => Promise<{ ok: boolean; message: string; delivery?: OutboundWebhookDeliveryLog }>;
  retryWebhookDelivery: (
    deliveryId: string
  ) => Promise<{ ok: boolean; message: string; delivery?: OutboundWebhookDeliveryLog }>;
  ipWhitelist: IpWhitelistRecord[];
  addIpWhitelist: (item: Omit<IpWhitelistRecord, 'id' | 'addedDate'>) => IpWhitelistRecord;
  toggleIpStatus: (id: string) => void;
  deleteIpWhitelist: (id: string) => void;
  templates: TemplateRecord[];
  addTemplate: (tpl: Omit<TemplateRecord, 'id' | 'usageCount' | 'updatedAt'>) => TemplateRecord;
  updateTemplate: (id: string, patch: Partial<TemplateRecord>) => void;
  deleteTemplate: (id: string) => void;
  apiKeys: ApiKeyRecord[];
  createApiKey: (
    name: string,
    environment: 'live' | 'sandbox',
    scopes: string[]
  ) => Promise<{ record: ApiKeyRecord; rawSecret: string } | null>;
  revokeApiKey: (id: string) => void;
  activityLogs: ActivityLogItem[];
  logActivity: (action: string, target: string, category: ActivityLogItem['category']) => void;
  authActivityLogs: AuthLoginAttemptRecord[];
  recordAuthLoginAttempt: (
    attempt: Omit<AuthLoginAttemptRecord, 'id' | 'timestamp'> & {
      id?: string;
      timestamp?: string;
    }
  ) => AuthLoginAttemptRecord;
  profile: UserProfile;
  updateProfile: (patch: Partial<UserProfile>) => void;
  settings: SystemSettings;
  updateSettings: (patch: Partial<SystemSettings>) => void;
  payments: PaymentRecord[];
  createEligiblePayment: (input: {
    recipientName: string;
    recipientIdentifier: string;
    recipientType: PaymentRecipientType;
    campaignId: string;
    relatedConversionId: string;
    paymentMethod: PaymentMethodType;
    sourceAmount: number;
    sourceCurrency: SupportedCurrency;
    exchangeRateToInr?: number;
  }) => {
    ok: boolean;
    record?: PaymentRecord;
    validation: PayoutEligibilityValidationResult;
  };
  executePaymentAction: (input: {
    paymentId: string;
    action: 'initiate_payout' | 'retry_payout' | 'reconcile_payment' | 'reverse_payment';
    executionMode?: PaymentExecutionEnvironment;
    gatewayReference?: string;
    notes?: string;
  }) => Promise<{
    ok: boolean;
    status?: PaymentStatus;
    executionMode?: PaymentExecutionEnvironment;
    gatewayReference?: string;
    message: string;
  }>;
  billings: BillingTransactionRecord[];
  addBillingTransaction: (input: {
    invoiceNumber: string;
    advertiserName: string;
    campaignId: string;
    sourceAmount: number;
    sourceCurrency: SupportedCurrency;
    exchangeRateToInr?: number;
    status: BillingTransactionStatus;
    paymentMethod: string;
    gatewayReference: string;
    billingPeriod: string;
    notes?: string;
  }) => { ok: boolean; record?: BillingTransactionRecord; error?: string };
  updateBillingStatus: (
    id: string,
    status: BillingTransactionStatus,
    gatewayReference?: string
  ) => void;
}

const CrosXStoreContext = createContext<CrosXStoreContextValue | null>(null);

export function CrosXProviders({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 60 * 1000,
            refetchOnWindowFocus: false,
          },
        },
      })
  );

  const pathname = usePathname();
  const lastLoadedProtectedPathRef = useRef<string | null>(null);
  const [activeSection, setActiveSectionState] = useState<NavSectionId>('dashboard');
  const [editingWizardCampaignId, setEditingWizardCampaignId] = useState<string | null>(null);
  const [campaigns, setCampaigns] = useState<CampaignRecord[]>(INITIAL_CAMPAIGNS);
  const [referrals, setReferrals] = useState<ReferralRecord[]>(INITIAL_REFERRALS);
  const [trackers, setTrackers] = useState<TrackerRecord[]>(INITIAL_TRACKERS);
  const [templates, setTemplates] = useState<TemplateRecord[]>(INITIAL_TEMPLATES);
  const [submissions, setSubmissions] = useState<SubmissionRecord[]>(INITIAL_SUBMISSIONS);
  const [clicks, setClicks] = useState<ClickRecord[]>(INITIAL_CLICKS);
  const [conversions, setConversions] = useState<ConversionRecord[]>(INITIAL_CONVERSIONS);
  const [postbackConfig, setPostbackConfig] = useState<GlobalPostbackConfig>(INITIAL_POSTBACK_CONFIG);
  const [outboundWebhooks, setOutboundWebhooks] = useState<OutboundWebhookEndpoint[]>([]);
  const [webhookDeliveries, setWebhookDeliveries] = useState<OutboundWebhookDeliveryLog[]>([]);
  const [ipWhitelist, setIpWhitelist] = useState<IpWhitelistRecord[]>(INITIAL_IP_WHITELIST);
  const [apiKeys, setApiKeys] = useState<ApiKeyRecord[]>(INITIAL_API_KEYS);
  const [activityLogs, setActivityLogs] = useState<ActivityLogItem[]>(INITIAL_ACTIVITY_LOGS);
  const [authActivityLogs, setAuthActivityLogs] = useState<AuthLoginAttemptRecord[]>(
    INITIAL_AUTH_LOGIN_ATTEMPTS
  );
  const [payments, setPayments] = useState<PaymentRecord[]>(INITIAL_PAYMENTS);
  const [billings, setBillings] = useState<BillingTransactionRecord[]>(INITIAL_BILLINGS);
  const [trackerOpenEvents, setTrackerOpenEvents] = useState<UniversalTrackerOpenEvent[]>(
    INITIAL_TRACKER_OPEN_EVENTS
  );
  const [profile, setProfile] = useState<UserProfile>({
    fullName: 'Administrator',
    email: 'admin@as.crosx.in',
    role: 'Super Administrator',
    department: 'Global Attribution & Network Ops',
    timezone: 'UTC+05:30 (Asia/Kolkata · IST)',
    twoFactorEnabled: false,
    sessionTimeoutMinutes: 60,
    avatarUrl: null,
  });
  const [backendSyncStatus, setBackendSyncStatus] =
    useState<BackendSyncStatus>('loading');
  const [backendSyncError, setBackendSyncError] = useState<string | null>(null);
  const [settings, setSettings] = useState<SystemSettings>({
    workspaceName: 'CrosX Global Network Operations',
    defaultCurrency: 'INR',
    exchangeRates: { ...DEFAULT_EXCHANGE_RATES_TO_INR },
    defaultAttributionWindow: 30,
    strictFraudFiltering: true,
    autoRetryFailedPostbacks: true,
    slackWebhookAlerts: true,
    dailyDigestEmail: true,
    capThresholdAlertPercent: 85,
    compactTableDensity: false,
  });

  const setActiveSection = (section: NavSectionId) => {
    setActiveSectionState(section);
    try {
      window.localStorage.removeItem(ACTIVE_SECTION_STORAGE_KEY);
      const url = new URL(window.location.href);
      if (section === 'dashboard') {
        url.searchParams.delete('section');
      } else {
        url.searchParams.set('section', section);
      }
      window.history.replaceState({}, '', url.toString());
    } catch {
      // ignore URL / storage errors
    }
  };

  const sanitizePostbackConfig = (
    pb: GlobalPostbackConfig
  ): GlobalPostbackConfig => {
    const base = (
      pb.canonicalIngestUrl ||
      INITIAL_POSTBACK_CONFIG.canonicalIngestUrl
    )
      .replace(/admin\.as\.crosx\.in/gi, 'crosmo.crosx.in')
      .replace(/\?.*$/, '');
    const existingByKey = new Map(
      Array.isArray(pb.parameters)
        ? pb.parameters.map((p) => [p.key.toLowerCase(), p])
        : []
    );
    const mergedParams = INITIAL_POSTBACK_CONFIG.parameters.map((def) => {
      const prev = existingByKey.get(def.key.toLowerCase());
      const migratedMacro =
        prev?.macro &&
        !(def.key === 'click_id' && prev.macro === '{c}') &&
        !(def.key === 'sub_id' && prev.macro === '{x}')
          ? prev.macro
          : def.macro;
      return prev
        ? {
            ...def,
            macro: migratedMacro,
            enabled:
              typeof prev.enabled === 'boolean' ? prev.enabled : def.enabled,
          }
        : { ...def };
    });
    const enabledQuery = mergedParams
      .filter((p) => p.enabled)
      .map((p) => `${p.key}=${p.macro}`)
      .join('&');
    return {
      ...pb,
      canonicalIngestUrl: base,
      url: enabledQuery ? `${base}?${enabledQuery}` : base,
      parameters: mergedParams,
    };
  };

  const applyAuthoritativeSnapshot = (snap: Record<string, any>) => {
    const serverConversions: ConversionRecord[] = Array.isArray(snap.conversions)
      ? snap.conversions
      : [];
    const serverSubmissions: SubmissionRecord[] = Array.isArray(snap.submissions)
      ? deduplicateSubmissions(snap.submissions, serverConversions)
      : [];
    const effectiveRates =
      snap.settings?.exchangeRates ?? DEFAULT_EXCHANGE_RATES_TO_INR;

    setConversions(serverConversions);
    setSubmissions(serverSubmissions);

    if (Array.isArray(snap.campaigns)) {
      const reconciled = reconcileCampaignMetricsFromLedger(
        snap.campaigns,
        serverSubmissions,
        serverConversions,
        effectiveRates
      );
      setCampaigns(reconciled);
    }
    if (Array.isArray(snap.referrals)) setReferrals(snap.referrals);
    if (Array.isArray(snap.trackers)) setTrackers(snap.trackers);
    if (Array.isArray(snap.trackerOpenEvents))
      setTrackerOpenEvents(snap.trackerOpenEvents);
    if (Array.isArray(snap.clicks)) setClicks(snap.clicks);
    if (snap.postbackConfig && typeof snap.postbackConfig === 'object') {
      setPostbackConfig(
        sanitizePostbackConfig(snap.postbackConfig as GlobalPostbackConfig)
      );
    }
    if (Array.isArray(snap.outboundWebhooks)) {
      setOutboundWebhooks(snap.outboundWebhooks);
    }
    if (Array.isArray(snap.webhookDeliveries)) {
      setWebhookDeliveries(snap.webhookDeliveries);
    }
    if (Array.isArray(snap.ipWhitelist)) setIpWhitelist(snap.ipWhitelist);
    if (Array.isArray(snap.templates)) setTemplates(snap.templates);
    if (Array.isArray(snap.apiKeys)) setApiKeys(snap.apiKeys);
    if (Array.isArray(snap.payments)) setPayments(snap.payments);
    if (Array.isArray(snap.billings)) setBillings(snap.billings);
    if (Array.isArray(snap.activityLogs)) setActivityLogs(snap.activityLogs);
    if (snap.settings && typeof snap.settings === 'object') {
      setSettings((prev) => ({ ...prev, ...snap.settings }));
    }
  };

  const reconcileAuthLogsFromServer = (
    authData: Record<string, unknown> | null | undefined,
    persistLocal = false
  ) => {
    if (!authData || !authData.authenticated) return;
    const serverLogs: AuthLoginAttemptRecord[] = Array.isArray(
      authData.authActivityLogs
    )
      ? (authData.authActivityLogs as AuthLoginAttemptRecord[])
      : [];
    const clearedAtMs =
      typeof authData.authLogsClearedAt === 'string'
        ? Date.parse(authData.authLogsClearedAt)
        : NaN;
    const localLogs = readStoredAuthLoginAttempts().filter((item) => {
      if (!Number.isFinite(clearedAtMs)) return true;
      const ts = Date.parse(item.timestamp);
      return Number.isFinite(ts) && ts > clearedAtMs;
    });
    const merged = mergeAuthActivityLogs(serverLogs, localLogs, 50);
    setAuthActivityLogs(merged);
    if (persistLocal) {
      try {
        if (merged.length > 0) {
          window.localStorage.setItem(
            AUTH_ACTIVITY_LOGS_STORAGE_KEY,
            JSON.stringify(merged)
          );
        } else if (Number.isFinite(clearedAtMs)) {
          window.localStorage.removeItem(AUTH_ACTIVITY_LOGS_STORAGE_KEY);
        }
      } catch {
        // ignore storage errors
      }
    }
  };

  useEffect(() => {
    try {
      // Always open Dashboard first on fresh visit; clear any legacy persisted tab
      window.localStorage.removeItem(ACTIVE_SECTION_STORAGE_KEY);
      const urlParams = new URLSearchParams(window.location.search);
      const urlSection = urlParams.get('section') as NavSectionId | null;
      if (urlSection && VALID_NAV_SECTIONS.has(urlSection)) {
        setActiveSectionState(urlSection);
      } else {
        setActiveSectionState('dashboard');
      }

      // Purge any legacy or stale operational ledger caches from localStorage
      // so new devices & refreshes always show authoritative live DB records.
      for (const oldKey of STALE_OPERATIONAL_STORAGE_KEYS) {
        window.localStorage.removeItem(oldKey);
      }

      const savedProfileRaw = window.localStorage.getItem(PROFILE_STORAGE_KEY);
      if (savedProfileRaw) {
        const parsedProf = JSON.parse(savedProfileRaw);
        if (parsedProf && typeof parsedProf === 'object') {
          setProfile((prev) => ({
            ...prev,
            ...(typeof parsedProf.fullName === 'string' && parsedProf.fullName
              ? { fullName: parsedProf.fullName }
              : {}),
            ...(typeof parsedProf.email === 'string' && parsedProf.email
              ? { email: parsedProf.email }
              : {}),
            ...(typeof parsedProf.role === 'string' && parsedProf.role
              ? { role: parsedProf.role }
              : {}),
            ...(typeof parsedProf.department === 'string' && parsedProf.department
              ? { department: parsedProf.department }
              : {}),
            ...(typeof parsedProf.timezone === 'string' && parsedProf.timezone
              ? { timezone: parsedProf.timezone }
              : {}),
            ...(typeof parsedProf.twoFactorEnabled === 'boolean'
              ? { twoFactorEnabled: parsedProf.twoFactorEnabled }
              : {}),
          }));
        }
      }
      const savedAvatar = window.localStorage.getItem(
        PROFILE_AVATAR_STORAGE_KEY
      );
      if (savedAvatar && savedAvatar.startsWith('data:image/')) {
        setProfile((prev) => ({ ...prev, avatarUrl: savedAvatar }));
      }
      const storedAuthLogs = readStoredAuthLoginAttempts();
      if (storedAuthLogs.length > 0) {
        setAuthActivityLogs((prev) =>
          mergeAuthActivityLogs(prev, storedAuthLogs, 50)
        );
      }
    } catch {
      // ignore storage errors
    }

    const onCustomAuthUpdate = (e: Event) => {
      const customEvt = e as CustomEvent<AuthLoginAttemptRecord[]>;
      if (Array.isArray(customEvt.detail)) {
        setAuthActivityLogs((prev) =>
          mergeAuthActivityLogs(customEvt.detail, prev, 50)
        );
      }
    };

    window.addEventListener('crosx-auth-activity-updated', onCustomAuthUpdate);

    let cancelled = false;
    const currentPath =
      pathname ||
      (typeof window !== 'undefined' ? window.location.pathname || '' : '');
    const isPublicRoute = isPublicCrosXRoutePath(currentPath);

    if (isPublicRoute) {
      lastLoadedProtectedPathRef.current = null;
      setBackendSyncStatus('ready');
      setBackendSyncError(null);
    } else if (lastLoadedProtectedPathRef.current !== currentPath) {
      lastLoadedProtectedPathRef.current = currentPath;
      const loadAuthoritativeSnapshot = async () => {
        const retryDelays = [500, 1500, 3000];
        setBackendSyncStatus('loading');
        setBackendSyncError(null);

        for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
          if (cancelled) return;
          try {
            const res = await fetch(`/api/backend/state?t=${Date.now()}`, {
              cache: 'no-store',
              headers: getClientSessionHeaders({ 'Cache-Control': 'no-cache' }),
            });
            if (res.status === 401 || res.status === 403) {
              // Unauthenticated session will be redirected to /login by AppShell
              lastLoadedProtectedPathRef.current = null;
              if (!cancelled) {
                setBackendSyncStatus('ready');
                setBackendSyncError(null);
              }
              return;
            }
            if (!res.ok) {
              throw new Error(`HTTP ${res.status}`);
            }
            const data = await res.json();
            if (!data?.ok || !data?.snapshot) {
              throw new Error(data?.error || 'Invalid state response');
            }
            if (cancelled) return;

            applyAuthoritativeSnapshot(data.snapshot);
            setBackendSyncStatus('ready');
            setBackendSyncError(null);
            return;
          } catch {
            if (attempt < retryDelays.length) {
              await new Promise((r) => setTimeout(r, retryDelays[attempt]));
            } else if (!cancelled) {
              lastLoadedProtectedPathRef.current = null;
              setBackendSyncStatus('error');
              setBackendSyncError(
                'Unable to load live panel records right now. Please check your connection and retry.'
              );
            }
          }
        }
      };

      void loadAuthoritativeSnapshot();

      fetch(`/api/auth?t=${Date.now()}`, {
        cache: 'no-store',
        headers: getClientSessionHeaders({ 'Cache-Control': 'no-cache' }),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((authData) => {
          if (!cancelled) reconcileAuthLogsFromServer(authData, true);
        })
        .catch(() => {
          // Ignore offline auth fetch
        });
    }

    return () => {
      cancelled = true;
      window.removeEventListener(
        'crosx-auth-activity-updated',
        onCustomAuthUpdate
      );
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  const syncBackendAction = (
    action: string,
    payload: Record<string, unknown>
  ) => {
    if (typeof window === 'undefined') return;
    const currentPath = window.location.pathname || '';
    if (isPublicCrosXRoutePath(currentPath)) {
      return;
    }
    fetch('/api/backend/state', {
      method: 'POST',
      cache: 'no-store',
      headers: getClientSessionHeaders({
        'Content-Type': 'application/json',
        'X-Requested-With': 'crosx-internal-client',
      }),
      body: JSON.stringify({ action, payload }),
    })
      .then(async (res) => {
        const json = await res.json().catch(() => null);
        if (res.ok && json?.ok) {
          if (json.snapshot && typeof json.snapshot === 'object') {
            applyAuthoritativeSnapshot(json.snapshot);
          }
          return;
        }
        if (res.status !== 401 && res.status !== 403) {
          toast.error(
            json?.error ||
              json?.message ||
              `Failed to save "${action.replace(/_/g, ' ')}" to database.`
          );
          void refreshBackendState();
        }
      })
      .catch(() => {
        toast.error('Network error while saving changes. Retrying live sync...');
        void refreshBackendState();
      });
  };

  const logActivity = (
    action: string,
    target: string,
    category: ActivityLogItem['category']
  ) => {
    const newItem: ActivityLogItem = {
      id: `ACT-${Date.now()}`,
      actor: `${profile.fullName} (${profile.role})`,
      action,
      target,
      category,
      timestamp: 'Just now',
    };
    setActivityLogs((prev) => [newItem, ...prev]);
  };

  const recordAuthLoginAttempt: CrosXStoreContextValue['recordAuthLoginAttempt'] = (
    attempt
  ) => {
    const record = appendStoredAuthLoginAttempt(attempt);
    setAuthActivityLogs((prev) => {
      if (prev.some((item) => item.id === record.id)) return prev;
      return [record, ...prev].slice(0, 30);
    });
    logActivity(
      record.status === 'success'
        ? `Authenticated ${record.authMethod.replace('_', ' ')} session`
        : `Blocked failed login attempt (${record.failureReason || 'Invalid credentials'})`,
      `${record.email} · ${record.deviceIdentifier}`,
      'security'
    );
    return record;
  };

  const addCampaign: CrosXStoreContextValue['addCampaign'] = (input) => {
    const resolvedOfferId =
      input.offerId?.trim() ||
      generateUniqueOfferId(campaigns.map((c) => c.offerId));
    const newId = resolvePrimaryCampaignId(resolvedOfferId, campaigns);
    const rate =
      input.exchangeRateToInr ??
      settings.exchangeRates[input.currency] ??
      DEFAULT_EXCHANGE_RATES_TO_INR[input.currency] ??
      1;
    const newCampaign: CampaignRecord = {
      ...input,
      id: newId,
      offerId: resolvedOfferId,
      totalCap: input.totalCap ?? input.dailyCap ?? 1000,
      dailyCap: input.dailyCap ?? input.totalCap ?? 1000,
      advertiserPayout: input.advertiserPayout ?? input.payoutAmount,
      referralPayout: input.referralPayout ?? 0,
      trackingMethod: input.trackingMethod ?? 'S2S',
      conversionEvents: input.conversionEvents ?? [],
      eventAlerts: input.eventAlerts ?? [],
      payableEventId: input.payableEventId ?? '',
      advancedOptions: input.advancedOptions ?? { ...DEFAULT_ADVANCED_OPTIONS },
      exchangeRateToInr: rate,
      clicks: 0,
      conversions: 0,
      revenue: 0,
      payoutTotal: 0,
      createdAt: new Date().toISOString().slice(0, 10),
    };
    setCampaigns((prev) => [newCampaign, ...prev]);
    syncBackendAction('add_campaign', newCampaign as unknown as Record<string, unknown>);
    logActivity(
      'Created new campaign',
      `${newCampaign.offerId} · ${newCampaign.name}`,
      'campaign'
    );
    return newCampaign;
  };

  const updateCampaign: CrosXStoreContextValue['updateCampaign'] = (id, patch) => {
    setCampaigns((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
    syncBackendAction('update_campaign', { id, patch });
    logActivity('Updated campaign configuration', `Campaign ${id}`, 'campaign');
  };

  const deleteCampaign: CrosXStoreContextValue['deleteCampaign'] = (id) => {
    const existing = campaigns.find((c) => c.id === id);
    setCampaigns((prev) => prev.filter((c) => c.id !== id));
    syncBackendAction('delete_campaign', { id });
    if (existing) {
      logActivity(
        'Deleted campaign',
        `${existing.offerId || existing.id} · ${existing.name}`,
        'campaign'
      );
    }
  };

  const addTracker: CrosXStoreContextValue['addTracker'] = (item) => {
    const newId = generateClientEntityId('TRK');
    const record: TrackerRecord = {
      ...item,
      id: newId,
      clicks: 0,
      conversions: 0,
      referralConversions: 0,
      avgLatencyMs: 15,
      trackedPayoutInr: 0,
      lastPingAt: 'Just provisioned',
      createdAt: new Date().toISOString().slice(0, 10),
    };
    setTrackers((prev) => [record, ...prev]);
    syncBackendAction('add_tracker', record as unknown as Record<string, unknown>);
    logActivity(
      'Provisioned attribution tracker',
      `${newId} · ${record.name} (${record.offerId})`,
      'postback'
    );
    return record;
  };

  const recordTrackedClick: CrosXStoreContextValue['recordTrackedClick'] = (input) => {
    const camp = campaigns.find((c) => c.id === input.campaignId);
    const clickToken = generateClientEntityId('cx_clk_', true);
    const latency = 14;
    const newClk: ClickRecord = {
      id: generateClientEntityId('CLK'),
      clickId: clickToken,
      campaignId: camp?.id || input.campaignId,
      offerId: camp?.offerId || input.campaignId,
      campaignName: camp?.name || input.campaignId,
      source: input.source?.trim() || 'direct_traffic',
      subId: input.subId?.trim() || 'direct_trk',
      ipAddress: input.ipAddress?.trim() || '0.0.0.0',
      country: 'IN',
      device: input.device || 'Desktop',
      os: input.os || 'macOS 15',
      redirectLatencyMs: latency,
      latencyMs: latency,
      unique: true,
      status: 'unique',
      timestamp: new Date().toISOString(),
    };
    setClicks((prev) => [newClk, ...prev]);
    if (camp) {
      setCampaigns((prev) =>
        prev.map((c) => (c.id === camp.id ? { ...c, clicks: c.clicks + 1 } : c))
      );
    }
    syncBackendAction('record_click', {
      campaignId: newClk.campaignId,
      clickId: newClk.clickId,
      subId: newClk.subId,
      source: newClk.source,
      ipAddress: newClk.ipAddress,
      device: newClk.device,
      os: newClk.os,
    });
    logActivity(
      'Recorded tracked click redirect',
      `${newClk.clickId} · ${newClk.campaignId} (Sub ID: ${newClk.subId})`,
      'postback'
    );
    return newClk;
  };

  const refreshBackendState: CrosXStoreContextValue['refreshBackendState'] = async () => {
    try {
      const [res, authRes] = await Promise.all([
        fetch(`/api/backend/state?t=${Date.now()}`, {
          cache: 'no-store',
          headers: getClientSessionHeaders({ 'Cache-Control': 'no-cache' }),
        }),
        fetch(`/api/auth?t=${Date.now()}`, {
          cache: 'no-store',
          headers: getClientSessionHeaders({ 'Cache-Control': 'no-cache' }),
        }).catch(() => null),
      ]);
      if (!res.ok) return false;
      const data = await res.json();
      if (!data?.ok || !data?.snapshot) return false;
      applyAuthoritativeSnapshot(data.snapshot);
      if (authRes && authRes.ok) {
        const authData = await authRes.json().catch(() => null);
        reconcileAuthLogsFromServer(authData, true);
      }
      setBackendSyncStatus('ready');
      setBackendSyncError(null);
      return true;
    } catch {
      return false;
    }
  };

  const retryBackendSync: CrosXStoreContextValue['retryBackendSync'] = async () => {
    setBackendSyncStatus('loading');
    setBackendSyncError(null);
    const retryDelays = [500, 1500];
    for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
      try {
        const res = await fetch(`/api/backend/state?t=${Date.now()}`, {
          cache: 'no-store',
          headers: getClientSessionHeaders({ 'Cache-Control': 'no-cache' }),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!data?.ok || !data?.snapshot) {
          throw new Error(data?.error || 'Invalid state response');
        }
        applyAuthoritativeSnapshot(data.snapshot);
        setBackendSyncStatus('ready');
        setBackendSyncError(null);
        return;
      } catch {
        if (attempt < retryDelays.length) {
          await new Promise((r) => setTimeout(r, retryDelays[attempt]));
        } else {
          setBackendSyncStatus('error');
          setBackendSyncError(
            'Unable to load live panel records right now. Please check your connection and retry.'
          );
        }
      }
    }
  };

  const addSubmission: CrosXStoreContextValue['addSubmission'] = (input) => {
    const camp = campaigns.find((c) => c.id === input.campaignId);
    const tpl = templates.find((t) => t.id === camp?.templateId);
    const matchedClick = input.clickId
      ? clicks.find((c) => c.clickId === input.clickId)
      : undefined;
    const cleanRefId = input.referralId?.trim() || null;
    const matchedRef = cleanRefId
      ? referrals.find((r) => r.id === cleanRefId || r.referrerId === cleanRefId)
      : undefined;

    const summaryPairs = Object.entries(input.userData)
      .slice(0, 3)
      .map(([k, v]) => `${k}=${String(v)}`);

    const candidateSub: SubmissionRecord = {
      id: generateClientEntityId('SUB'),
      campaignId: camp?.id || input.campaignId,
      offerId: camp?.offerId || input.campaignId,
      campaignName: camp?.name || input.campaignId,
      clickId: input.clickId?.trim() || matchedClick?.clickId || '—',
      source: input.source?.trim() || matchedClick?.source || 'direct_submission',
      subId: input.subId?.trim() || matchedClick?.subId || 'direct_intake',
      leadEmail: input.leadEmail.trim(),
      userData: input.userData,
      referralId: cleanRefId,
      referrerName: matchedRef?.referrerName || (cleanRefId ? `Partner (${cleanRefId})` : null),
      referralStatus: matchedRef?.status || (cleanRefId ? 'pending' : 'none'),
      templateId: camp?.templateId || 'TPL-DEFAULT',
      templateName: tpl?.name || camp?.templateId || 'Standard Intake Schema',
      country: 'IN',
      device: input.device || matchedClick?.device || 'Desktop',
      os: input.os || matchedClick?.os || 'macOS 15',
      ipAddress: input.ipAddress?.trim() || matchedClick?.ipAddress || '0.0.0.0',
      payloadSummary: summaryPairs.join(' · ') || 'schema_valid=true',
      status: 'pending',
      timestamp: new Date().toISOString(),
    };

    // Permanent per-user per-campaign deduplication
    const candidateKey = buildSubmissionDeduplicationKey(candidateSub);
    const existingDuplicate = submissions.find(
      (s) => buildSubmissionDeduplicationKey(s) === candidateKey
    );
    if (existingDuplicate) {
      return existingDuplicate;
    }

    const newSub = candidateSub;
    setSubmissions((prev) => {
      const nextSubs = deduplicateSubmissions([newSub, ...prev], conversions);
      setCampaigns((prevCamps) =>
        reconcileCampaignMetricsFromLedger(
          prevCamps,
          nextSubs,
          conversions,
          settings.exchangeRates
        )
      );
      return nextSubs;
    });
    if (!input.skipBackendSync) {
      syncBackendAction('submit_lead', {
        campaignId: newSub.campaignId,
        templateId: newSub.templateId,
        clickId: newSub.clickId,
        subId: newSub.subId,
        source: newSub.source,
        leadEmail: newSub.leadEmail,
        referralId: newSub.referralId,
        userData: newSub.userData,
        ipAddress: newSub.ipAddress,
        device: newSub.device,
        os: newSub.os,
      });
    }
    logActivity(
      'Recorded user submission',
      `${newSub.id} · ${newSub.campaignId}`,
      'campaign'
    );
    return newSub;
  };

  const deleteSubmission: CrosXStoreContextValue['deleteSubmission'] = async (
    ids
  ) => {
    if (!Array.isArray(ids) || ids.length === 0) return false;
    const idSet = new Set(ids);
    const nextSubs = submissions.filter((s) => !idSet.has(s.id));
    const unlinkedConvs = conversions.map((c) =>
      c.submissionId && idSet.has(c.submissionId)
        ? { ...c, submissionId: undefined }
        : c
    );
    const nextCamps = reconcileCampaignMetricsFromLedger(
      campaigns,
      nextSubs,
      unlinkedConvs,
      settings.exchangeRates
    );

    setSubmissions(nextSubs);
    setConversions(unlinkedConvs);
    setCampaigns(nextCamps);

    try {
      const res = await fetch('/api/backend/state', {
        method: 'POST',
        cache: 'no-store',
        headers: getClientSessionHeaders({
          'Content-Type': 'application/json',
          'X-Requested-With': 'crosx-internal-client',
        }),
        body: JSON.stringify({ action: 'delete_submission', payload: { ids } }),
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.ok) {
        if (json.snapshot && typeof json.snapshot === 'object') {
          applyAuthoritativeSnapshot(json.snapshot);
        }
        return true;
      }
      void refreshBackendState();
      return false;
    } catch {
      void refreshBackendState();
      return false;
    }
  };

  const updateConversionStatus: CrosXStoreContextValue['updateConversionStatus'] = (
    ids,
    status
  ) => {
    const idSet = new Set(ids);
    const nextConversions = conversions.map((c) =>
      idSet.has(c.id) ? { ...c, status } : c
    );
    const nextCamps = reconcileCampaignMetricsFromLedger(
      campaigns,
      submissions,
      nextConversions,
      settings.exchangeRates
    );
    setConversions(nextConversions);
    setCampaigns(nextCamps);
    syncBackendAction('update_conversion_status', { ids, status });
    logActivity(
      `Conversion status set to ${status}`,
      ids.join(', '),
      'postback'
    );
  };

  const deleteConversion: CrosXStoreContextValue['deleteConversion'] = (ids) => {
    if (!Array.isArray(ids) || ids.length === 0) return;
    const idSet = new Set(ids);
    const nextConversions = conversions.filter((c) => !idSet.has(c.id));
    const nextCamps = reconcileCampaignMetricsFromLedger(
      campaigns,
      submissions,
      nextConversions,
      settings.exchangeRates
    );
    setConversions(nextConversions);
    setCampaigns(nextCamps);
    syncBackendAction('delete_conversion', { ids });
    logActivity(
      `Deleted ${ids.length} conversion record${ids.length > 1 ? 's' : ''}`,
      ids.join(', '),
      'postback'
    );
  };

  const clearDatabaseRecords: CrosXStoreContextValue['clearDatabaseRecords'] = async (
    categories
  ) => {
    if (!Array.isArray(categories) || categories.length === 0) {
      return {
        ok: false,
        message: 'Select at least one database category to clear.',
      };
    }

    try {
      const res = await fetch('/api/backend/state', {
        method: 'POST',
        headers: getClientSessionHeaders({
          'Content-Type': 'application/json',
          'X-Requested-With': 'crosx-internal-client',
        }),
        body: JSON.stringify({
          action: 'clear_database_records',
          payload: { categories },
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        return {
          ok: false,
          message:
            json?.error ||
            json?.message ||
            'Failed to clear selected database records.',
        };
      }

      if (json.snapshot && typeof json.snapshot === 'object') {
        applyAuthoritativeSnapshot(json.snapshot);
      }

      if (categories.includes('authentication')) {
        setAuthActivityLogs([]);
        try {
          window.localStorage.removeItem(AUTH_ACTIVITY_LOGS_STORAGE_KEY);
        } catch {
          // ignore
        }
      }

      return {
        ok: true,
        message: json.message || 'Selected database records cleared permanently.',
        clearedCounts: (json.data?.clearedCounts ?? {}) as Record<string, number>,
      };
    } catch {
      return {
        ok: false,
        message: 'Network error while clearing database records.',
      };
    }
  };

  const importCrmConversions: CrosXStoreContextValue['importCrmConversions'] = async (
    input
  ) => {
    if (!Array.isArray(input.items) || input.items.length === 0) {
      return {
        ok: false,
        message: 'No matched rows selected for CRM conversion import.',
        createdCount: 0,
        rejectedCount: 0,
        referralsQualifiedCount: 0,
        skippedCount: 0,
      };
    }

    try {
      const res = await fetch('/api/backend/state', {
        method: 'POST',
        headers: getClientSessionHeaders({
          'Content-Type': 'application/json',
          'X-Requested-With': 'crosx-internal-client',
        }),
        body: JSON.stringify({
          action: 'import_crm_conversions',
          payload: {
            fileName: input.fileName,
            items: input.items,
          },
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        return {
          ok: false,
          message:
            json?.error ||
            json?.message ||
            'Failed to commit CRM offline conversion sheet.',
          createdCount: 0,
          rejectedCount: 0,
          referralsQualifiedCount: 0,
          skippedCount: 0,
        };
      }

      const snap = json.snapshot;
      if (snap && typeof snap === 'object') {
        const serverConversions: ConversionRecord[] = Array.isArray(
          snap.conversions
        )
          ? snap.conversions
          : conversions;
        const serverSubmissions: SubmissionRecord[] = Array.isArray(
          snap.submissions
        )
          ? deduplicateSubmissions(snap.submissions, serverConversions)
          : submissions;
        const effectiveRates =
          snap.settings?.exchangeRates ?? settings.exchangeRates;

        setConversions(serverConversions);
        setSubmissions(serverSubmissions);
        if (Array.isArray(snap.campaigns)) {
          setCampaigns(
            reconcileCampaignMetricsFromLedger(
              snap.campaigns,
              serverSubmissions,
              serverConversions,
              effectiveRates
            )
          );
        }
        if (Array.isArray(snap.referrals)) setReferrals(snap.referrals);
        if (Array.isArray(snap.trackers)) setTrackers(snap.trackers);
        if (Array.isArray(snap.activityLogs)) {
          setActivityLogs((prev) => {
            const seen = new Set<string>();
            const merged: ActivityLogItem[] = [];
            for (const item of [...(snap.activityLogs as ActivityLogItem[]), ...prev]) {
              if (!item?.id || seen.has(item.id)) continue;
              seen.add(item.id);
              merged.push(item);
            }
            return merged.slice(0, 60);
          });
        }
      }

      const summary = json.data || {};
      return {
        ok: true,
        message: json.message || 'CRM conversions imported successfully.',
        createdCount: Number(summary.createdCount || 0),
        rejectedCount: Number(summary.rejectedCount || 0),
        referralsQualifiedCount: Number(summary.referralsQualifiedCount || 0),
        skippedCount: Number(summary.skippedCount || 0),
      };
    } catch {
      return {
        ok: false,
        message: 'Network error while committing CRM offline conversions.',
        createdCount: 0,
        rejectedCount: 0,
        referralsQualifiedCount: 0,
        skippedCount: 0,
      };
    }
  };

  const dispatchUnifiedPostback: CrosXStoreContextValue['dispatchUnifiedPostback'] = (
    req
  ) => {
    const universalEnabledMethods: Record<UnifiedPostbackRequest['method'], boolean> = {
      S2S: true,
      GET: true,
      'Browser Pixel': true,
      CRM: true,
      'Offer Code': true,
    };

    const evaluation = evaluateUnifiedPostbackEvent(req, {
      canonicalEndpointUrl: postbackConfig.canonicalIngestUrl,
      globalEnabled: postbackConfig.enabled,
      enabledMethods: universalEnabledMethods,
      campaigns,
      existingClicks: clicks,
      existingConversions: conversions,
      rates: settings.exchangeRates,
    });

    syncBackendAction(
      'ingest_postback',
      req as unknown as Record<string, unknown>
    );

    if (evaluation.ok && req.mode === 'production') {
      const camp = campaigns.find((c) =>
        isSameCampaignOrOffer(c, {
          campaignId: evaluation.normalizedEvent.campaignId,
          offerId: evaluation.normalizedEvent.offerId,
        })
      );
      const matchedClick = clicks.find(
        (clk) => clk.clickId === evaluation.normalizedEvent.clickId
      );
      const isPayable = evaluation.isPayableEvent !== false;
      const resolvedStatus = isPayable
        ? evaluation.normalizedEvent.conversionStatus
        : 'pending';
      const newConv: ConversionRecord = {
        id: generateClientEntityId('CNV'),
        conversionId: evaluation.normalizedEvent.txId,
        clickId: evaluation.normalizedEvent.clickId,
        campaignId: camp?.id || evaluation.normalizedEvent.campaignId,
        offerId: camp?.offerId || evaluation.normalizedEvent.offerId,
        campaignName: camp?.name || evaluation.normalizedEvent.campaignId,
        source: matchedClick?.source || 'direct_s2s',
        subId: evaluation.normalizedEvent.subId,
        eventType: evaluation.normalizedEvent.event,
        isPayableEvent: isPayable,
        payout: isPayable ? evaluation.normalizedEvent.contractualPayoutInr : 0,
        revenue: !isPayable
          ? 0
          : evaluation.normalizedEvent.advertiserPayoutInr > 0
            ? evaluation.normalizedEvent.advertiserPayoutInr
            : camp
              ? roundPaise(
                  (camp.advertiserPayout || camp.payoutAmount) *
                    (camp.exchangeRateToInr || 1)
                )
              : evaluation.normalizedEvent.contractualPayoutInr,
        sourceCurrency: 'INR',
        exchangeRateToInr: 1,
        ipAddress: evaluation.resolvedClickIp,
        trackingMethod: req.method,
        trackingStatus: evaluation.trackingStatus,
        postbackFired: true,
        status: resolvedStatus,
        timestamp: evaluation.normalizedEvent.timestampUtc,
      };

      // Only payable approved events bind & verify a submission 1:1
      if (isPayable && resolvedStatus === 'approved') {
        let boundSubId: string | undefined;
        const alreadyClaimedSubIds = new Set(
          conversions
            .filter(
              (c) =>
                (c.status || '').toLowerCase() === 'approved' &&
                c.isPayableEvent !== false &&
                Boolean(c.submissionId)
            )
            .map((c) => c.submissionId as string)
        );
        setSubmissions((prev) =>
          prev.map((sub) => {
            if (boundSubId || alreadyClaimedSubIds.has(sub.id)) return sub;
            if (
              sub.clickId !== '—' &&
              sub.clickId.toLowerCase() === newConv.clickId.toLowerCase() &&
              isSameCampaignOrOffer(sub, newConv)
            ) {
              const subMs = Date.parse(sub.timestamp);
              const convMs = Date.parse(newConv.timestamp);
              const within15Days =
                !Number.isFinite(subMs) ||
                !Number.isFinite(convMs) ||
                convMs - subMs <= 15 * 24 * 60 * 60 * 1000;
              if (within15Days) {
                boundSubId = sub.id;
                return { ...sub, status: 'verified' };
              }
            }
            return sub;
          })
        );
        if (boundSubId) {
          newConv.submissionId = boundSubId;
        }
      }

      setConversions((prev) => {
        const nextConversions = [newConv, ...prev];
        setCampaigns((prevCamps) =>
          reconcileCampaignMetricsFromLedger(
            prevCamps,
            submissions,
            nextConversions,
            settings.exchangeRates
          )
        );
        return nextConversions;
      });

      logActivity(
        isPayable
          ? `Ingested confirmed production ${req.method} conversion`
          : `Logged non-payable ${req.method} funnel milestone (${newConv.eventType})`,
        `${newConv.conversionId} · ${newConv.offerId || newConv.campaignId}`,
        'postback'
      );
    } else {
      logActivity(
        `Executed ${req.mode} ${req.method} postback check`,
        `${evaluation.normalizedEvent.offerId} · HTTP ${evaluation.statusCode}`,
        'postback'
      );
    }

    return evaluation;
  };

  const updatePostbackConfig: CrosXStoreContextValue['updatePostbackConfig'] = (
    config
  ) => {
    const updated = {
      ...config,
      lastVerifiedAt: new Date().toISOString(),
    };
    setPostbackConfig(updated);
    syncBackendAction('update_postback_config', { config: updated });
    logActivity('Updated unified global postback configuration', config.url, 'postback');
  };

  const refreshOutboundWebhooks: CrosXStoreContextValue['refreshOutboundWebhooks'] =
    async () => {
      try {
        const res = await fetch('/api/webhooks/dispatch', {
          cache: 'no-store',
          headers: getClientSessionHeaders(),
        });
        if (!res.ok) return;
        const json = await res.json();
        if (json?.ok) {
          if (Array.isArray(json.webhooks)) setOutboundWebhooks(json.webhooks);
          if (Array.isArray(json.deliveries)) setWebhookDeliveries(json.deliveries);
        }
      } catch {
        // Non-fatal refresh error
      }
    };

  const callWebhookStateMutation = async (
    action: string,
    payload: Record<string, unknown>
  ): Promise<{ ok: boolean; message: string; data?: unknown }> => {
    try {
      const res = await fetch('/api/backend/state', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          ...getClientSessionHeaders(),
        },
        body: JSON.stringify({ action, payload }),
      });
      const json = await res.json().catch(() => null);
      return {
        ok: Boolean(json?.ok && res.ok),
        message: json?.message || json?.error || `HTTP ${res.status}`,
        data: json?.data,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Network error',
      };
    }
  };

  const addOutboundWebhook: CrosXStoreContextValue['addOutboundWebhook'] = async (
    input
  ) => {
    const res = await callWebhookStateMutation('add_outbound_webhook', {
      webhook: input,
    });
    if (res.ok && res.data) {
      const created = res.data as OutboundWebhookEndpoint;
      await refreshOutboundWebhooks();
      logActivity('Created outbound webhook', created.name, 'postback');
      return { ok: true, message: res.message, webhook: created };
    }
    return { ok: false, message: res.message };
  };

  const updateOutboundWebhook: CrosXStoreContextValue['updateOutboundWebhook'] = async (
    id,
    patch
  ) => {
    const res = await callWebhookStateMutation('update_outbound_webhook', {
      id,
      patch,
    });
    if (res.ok) {
      await refreshOutboundWebhooks();
    }
    return { ok: res.ok, message: res.message };
  };

  const toggleOutboundWebhook: CrosXStoreContextValue['toggleOutboundWebhook'] = async (
    id
  ) => {
    const res = await callWebhookStateMutation('toggle_outbound_webhook', { id });
    if (res.ok) {
      await refreshOutboundWebhooks();
    }
    return { ok: res.ok, message: res.message };
  };

  const deleteOutboundWebhook: CrosXStoreContextValue['deleteOutboundWebhook'] = async (
    id
  ) => {
    const res = await callWebhookStateMutation('delete_outbound_webhook', { id });
    if (res.ok) {
      setOutboundWebhooks((prev) => prev.filter((w) => w.id !== id));
    }
    return { ok: res.ok, message: res.message };
  };

  const rotateWebhookSecret: CrosXStoreContextValue['rotateWebhookSecret'] = async (
    id
  ) => {
    const res = await callWebhookStateMutation('rotate_webhook_secret', { id });
    if (res.ok) {
      await refreshOutboundWebhooks();
      const secret = (res.data as { signingSecret?: string } | undefined)
        ?.signingSecret;
      return { ok: true, message: res.message, signingSecret: secret };
    }
    return { ok: false, message: res.message };
  };

  const testOutboundWebhook: CrosXStoreContextValue['testOutboundWebhook'] = async (
    id
  ) => {
    try {
      const res = await fetch('/api/webhooks/dispatch', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          ...getClientSessionHeaders(),
        },
        body: JSON.stringify({ action: 'test', webhookId: id }),
      });
      const json = await res.json().catch(() => null);
      await refreshOutboundWebhooks();
      return {
        ok: Boolean(json?.ok && res.ok),
        message: json?.message || json?.error || `HTTP ${res.status}`,
        delivery: json?.data as OutboundWebhookDeliveryLog | undefined,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Test dispatch failed',
      };
    }
  };

  const retryWebhookDelivery: CrosXStoreContextValue['retryWebhookDelivery'] = async (
    deliveryId
  ) => {
    try {
      const res = await fetch('/api/webhooks/dispatch', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          ...getClientSessionHeaders(),
        },
        body: JSON.stringify({ action: 'retry', deliveryId }),
      });
      const json = await res.json().catch(() => null);
      await refreshOutboundWebhooks();
      return {
        ok: Boolean(json?.ok && res.ok),
        message: json?.message || json?.error || `HTTP ${res.status}`,
        delivery: json?.data as OutboundWebhookDeliveryLog | undefined,
      };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Retry failed',
      };
    }
  };

  const addIpWhitelist: CrosXStoreContextValue['addIpWhitelist'] = (item) => {
    const newIp: IpWhitelistRecord = {
      ...item,
      id: generateClientEntityId('IP'),
      addedDate: new Date().toISOString().slice(0, 10),
    };
    setIpWhitelist((prev) => [newIp, ...prev]);
    syncBackendAction('add_ip_whitelist', newIp as unknown as Record<string, unknown>);
    logActivity('Whitelisted IP / CIDR range', newIp.ipAddress, 'security');
    return newIp;
  };

  const toggleIpStatus: CrosXStoreContextValue['toggleIpStatus'] = (id) => {
    setIpWhitelist((prev) =>
      prev.map((ip) =>
        ip.id === id
          ? { ...ip, status: ip.status === 'active' ? 'disabled' : 'active' }
          : ip
      )
    );
    syncBackendAction('toggle_ip_status', { id });
  };

  const deleteIpWhitelist: CrosXStoreContextValue['deleteIpWhitelist'] = (id) => {
    setIpWhitelist((prev) => prev.filter((ip) => ip.id !== id));
    syncBackendAction('delete_ip_whitelist', { id });
  };

  const addTemplate: CrosXStoreContextValue['addTemplate'] = (tpl) => {
    const newTpl: TemplateRecord = {
      ...tpl,
      id: generateClientEntityId('TPL'),
      usageCount: 0,
      updatedAt: new Date().toISOString().slice(0, 10),
    };
    setTemplates((prev) => [newTpl, ...prev]);
    syncBackendAction('add_template', newTpl as unknown as Record<string, unknown>);
    logActivity('Created intake/postback template', `${newTpl.id} · ${newTpl.name}`, 'template');
    return newTpl;
  };

  const updateTemplate: CrosXStoreContextValue['updateTemplate'] = (id, patch) => {
    setTemplates((prev) =>
      prev.map((t) =>
        t.id === id
          ? { ...t, ...patch, updatedAt: new Date().toISOString().slice(0, 10) }
          : t
      )
    );
    syncBackendAction('update_template', { id, patch });
  };

  const deleteTemplate: CrosXStoreContextValue['deleteTemplate'] = (id) => {
    setTemplates((prev) => prev.filter((t) => t.id !== id));
    syncBackendAction('delete_template', { id });
  };

  const createApiKey: CrosXStoreContextValue['createApiKey'] = async (
    name,
    environment,
    scopes
  ) => {
    try {
      const res = await fetch('/api/backend/state', {
        method: 'POST',
        headers: getClientSessionHeaders({
          'Content-Type': 'application/json',
        }),
        body: JSON.stringify({
          action: 'create_api_key',
          payload: { name, environment, scopes },
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok || !json.data?.record || !json.data?.rawSecret) {
        return null;
      }
      const record = json.data.record as ApiKeyRecord;
      const rawSecret = String(json.data.rawSecret);
      setApiKeys((prev) => [record, ...prev.filter((k) => k.id !== record.id)]);
      logActivity('Provisioned API key', `${record.name} (${record.prefix})`, 'api');
      return { record, rawSecret };
    } catch {
      return null;
    }
  };

  const revokeApiKey: CrosXStoreContextValue['revokeApiKey'] = (id) => {
    setApiKeys((prev) =>
      prev.map((k) => (k.id === id ? { ...k, status: 'revoked' } : k))
    );
    syncBackendAction('revoke_api_key', { id });
    logActivity('Revoked API key', `Key ID ${id}`, 'api');
  };

  const updateProfile: CrosXStoreContextValue['updateProfile'] = (patch) => {
    setProfile((prev) => {
      const next = { ...prev, ...patch };
      try {
        const { avatarUrl: _skipAvatar, ...persistableProfile } = next;
        void _skipAvatar;
        window.localStorage.setItem(
          PROFILE_STORAGE_KEY,
          JSON.stringify(persistableProfile)
        );
      } catch {
        // ignore storage errors
      }
      if ('avatarUrl' in patch) {
        try {
          if (patch.avatarUrl) {
            window.localStorage.setItem(
              PROFILE_AVATAR_STORAGE_KEY,
              patch.avatarUrl
            );
          } else {
            window.localStorage.removeItem(PROFILE_AVATAR_STORAGE_KEY);
          }
        } catch {
          // ignore storage errors
        }
      }
      return next;
    });
    logActivity('Updated operator profile settings', profile.email, 'security');
  };

  const updateSettings: CrosXStoreContextValue['updateSettings'] = (patch) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    syncBackendAction('update_settings', { patch });
  };

  const createEligiblePayment: CrosXStoreContextValue['createEligiblePayment'] = (
    input
  ) => {
    const rate =
      input.exchangeRateToInr ??
      settings.exchangeRates[input.sourceCurrency] ??
      DEFAULT_EXCHANGE_RATES_TO_INR[input.sourceCurrency] ??
      1;
    const converted = convertToINR(input.sourceAmount, input.sourceCurrency, {
      ...settings.exchangeRates,
      [input.sourceCurrency]: rate,
    });

    const validation = validatePayoutEligibility(
      {
        campaignId: input.campaignId,
        relatedConversionId: input.relatedConversionId,
        recipientType: input.recipientType,
        amountInr: converted.amountInInr,
      },
      payments,
      conversions,
      referrals
    );

    if (!validation.eligible) {
      return { ok: false, validation };
    }

    const camp = campaigns.find((c) => c.id === input.campaignId);
    const nowIso = new Date().toISOString();
    const newId = generateClientEntityId('PAY');

    const newPayment: PaymentRecord = {
      id: newId,
      recipientName: input.recipientName.trim(),
      recipientIdentifier: input.recipientIdentifier.trim(),
      recipientType: input.recipientType,
      campaignId: camp?.id || input.campaignId,
      offerId: camp?.offerId || input.campaignId,
      campaignName: camp?.name || input.campaignId,
      advertiserName: camp?.brand || 'Enterprise Advertiser',
      relatedConversionId: input.relatedConversionId.trim(),
      paymentMethod: input.paymentMethod,
      sourceAmount: input.sourceAmount,
      sourceCurrency: input.sourceCurrency,
      exchangeRateToInr: rate,
      amountInr: converted.amountInInr,
      status: 'Pending',
      executionMode: 'live_reconciled',
      gatewayReference: 'AWAITING-DISPATCH',
      idempotencyKey: validation.idempotencyKey,
      createdDate: nowIso,
      paidDate: null,
      auditTrail: [
        {
          id: `AUD-${Date.now()}`,
          timestamp: nowIso,
          actor: `${profile.fullName} (${profile.role})`,
          action: `Created eligible ${input.recipientType} payout record (${validation.idempotencyKey})`,
          statusFrom: null,
          statusTo: 'Pending',
          gatewayReference: 'AWAITING-DISPATCH',
          mode: 'live_reconciled',
          notes: `Verified conversion/referral ${input.relatedConversionId} (${input.sourceCurrency} ${input.sourceAmount} @ ₹${rate}).`,
        },
      ],
    };

    setPayments((prev) => [newPayment, ...prev]);
    syncBackendAction('create_payment', { record: newPayment });
    logActivity(
      `Created eligible ${input.recipientType} payout`,
      `${newId} · ${newPayment.recipientName} (₹${newPayment.amountInr.toLocaleString('en-IN')})`,
      'earning'
    );
    return { ok: true, record: newPayment, validation };
  };

  const executePaymentAction: CrosXStoreContextValue['executePaymentAction'] =
    async (input) => {
      const target = payments.find((p) => p.id === input.paymentId);
      if (!target) {
        return {
          ok: false,
          message: `Payment record ${input.paymentId} not found.`,
        };
      }

      const nowIso = new Date().toISOString();
      const actorLabel = `${profile.fullName} (${profile.role})`;

      if (input.action === 'reverse_payment') {
        if (target.status !== 'Paid') {
          return {
            ok: false,
            message: 'Only Paid payments can be reversed in the financial ledger.',
          };
        }
        const revRef =
          input.gatewayReference?.trim() ||
          `REV-${target.gatewayReference || target.id}`;
        setPayments((prev) =>
          prev.map((p) => {
            if (p.id !== target.id) return p;
            return {
              ...p,
              status: 'Reversed',
              gatewayReference: revRef,
              failureReason:
                input.notes?.trim() || 'Authorized operator ledger reversal',
              auditTrail: [
                ...p.auditTrail,
                {
                  id: `AUD-${Date.now()}`,
                  timestamp: nowIso,
                  actor: actorLabel,
                  action: 'Reversed payout and credited operational escrow ledger',
                  statusFrom: p.status,
                  statusTo: 'Reversed',
                  gatewayReference: revRef,
                  mode: p.executionMode,
                  notes:
                    input.notes?.trim() ||
                    'Authorized operator ledger reversal.',
                },
              ],
            };
          })
        );
        syncBackendAction('update_payment', {
          paymentId: target.id,
          status: 'Reversed',
          executionMode: target.executionMode,
          gatewayReference: revRef,
        });
        logActivity(
          `Reversed ${target.recipientType} payout`,
          `${target.id} · ${revRef}`,
          'earning'
        );
        return {
          ok: true,
          status: 'Reversed',
          executionMode: target.executionMode,
          gatewayReference: revRef,
          message: `Payment ${target.id} reversed (${revRef}).`,
        };
      }

      // Call server-side payment provider endpoint for initiate_payout, retry_payout, and reconcile_payment
      try {
        const res = await fetch('/api/earning/payments', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: input.action,
            paymentId: target.id,
            campaignId: target.campaignId,
            relatedConversionId: target.relatedConversionId,
            recipientType: target.recipientType,
            amountInr: target.amountInr,
            idempotencyKey: target.idempotencyKey,
            executionMode: input.executionMode,
            gatewayReference: input.gatewayReference,
            retryAttempt: target.auditTrail.length + 1,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          return {
            ok: false,
            message: data.error || 'Payment gateway request failed.',
          };
        }

        const nextStatus = data.status as PaymentStatus;
        const nextMode = data.executionMode as PaymentExecutionEnvironment;
        const nextRef = String(data.gatewayReference || target.gatewayReference);

        setPayments((prev) =>
          prev.map((p) => {
            if (p.id !== target.id) return p;
            return {
              ...p,
              status: nextStatus,
              executionMode: nextMode,
              gatewayReference: nextRef,
              failureReason: nextStatus === 'Paid' ? null : p.failureReason,
              paidDate: nextStatus === 'Paid' ? nowIso : p.paidDate,
              auditTrail: [
                ...p.auditTrail,
                {
                  id: `AUD-${Date.now()}`,
                  timestamp: nowIso,
                  actor: actorLabel,
                  action: data.message || `Executed ${input.action}`,
                  statusFrom: p.status,
                  statusTo: nextStatus,
                  gatewayReference: nextRef,
                  mode: nextMode,
                  notes:
                    input.notes?.trim() ||
                    (nextMode === 'sandbox_mock'
                      ? 'Executed via Test Mode Verification (no live bank transfer).'
                      : 'Verified settlement audit recorded.'),
                },
              ],
            };
          })
        );

        logActivity(
          `${input.action.replace('_', ' ')} → ${nextStatus} (${nextMode === 'sandbox_mock' ? 'Test Verification' : 'Verified'})`,
          `${target.id} · ${nextRef}`,
          'earning'
        );

        return {
          ok: true,
          status: nextStatus,
          executionMode: nextMode,
          gatewayReference: nextRef,
          message: data.message,
        };
      } catch (err) {
        return {
          ok: false,
          message:
            err instanceof Error
              ? err.message
              : 'Network error communicating with payment provider.',
        };
      }
    };

  const addBillingTransaction: CrosXStoreContextValue['addBillingTransaction'] = (
    input
  ) => {
    const cleanInv = input.invoiceNumber.trim();
    if (!cleanInv || !(input.sourceAmount > 0)) {
      return {
        ok: false,
        error: 'Invoice number and a positive billing amount are required.',
      };
    }

    const idemKey = `idem_bil_${input.campaignId.trim().toUpperCase()}_${cleanInv.toUpperCase()}`;
    const existing = billings.find(
      (b) =>
        b.idempotencyKey.toUpperCase() === idemKey.toUpperCase() ||
        b.invoiceNumber.toUpperCase() === cleanInv.toUpperCase()
    );
    if (existing) {
      return {
        ok: false,
        error: `Duplicate billing blocked: Invoice ${cleanInv} already exists (${existing.id}).`,
      };
    }

    const rate =
      input.exchangeRateToInr ??
      settings.exchangeRates[input.sourceCurrency] ??
      DEFAULT_EXCHANGE_RATES_TO_INR[input.sourceCurrency] ??
      1;
    const converted = convertToINR(input.sourceAmount, input.sourceCurrency, {
      ...settings.exchangeRates,
      [input.sourceCurrency]: rate,
    });

    const camp = campaigns.find((c) => c.id === input.campaignId);
    const newId = generateClientEntityId('BIL');
    const record: BillingTransactionRecord = {
      id: newId,
      invoiceNumber: cleanInv,
      advertiserName:
        input.advertiserName.trim() || camp?.brand || 'Enterprise Advertiser',
      campaignId: camp?.id || input.campaignId,
      offerId: camp?.offerId || input.campaignId,
      campaignName: camp?.name || input.campaignId,
      sourceAmount: input.sourceAmount,
      sourceCurrency: input.sourceCurrency,
      exchangeRateToInr: rate,
      amountInr: converted.amountInInr,
      status: input.status,
      paymentMethod: input.paymentMethod.trim() || 'RTGS Corporate Settlement',
      gatewayReference:
        input.gatewayReference.trim() || `REF-${cleanInv.toUpperCase()}`,
      idempotencyKey: idemKey,
      billingPeriod: input.billingPeriod.trim() || '2026-10',
      transactionDate: new Date().toISOString(),
      notes: input.notes?.trim(),
    };

    setBillings((prev) => [record, ...prev]);
    syncBackendAction('add_billing', { record });
    logActivity(
      `Recorded advertiser billing (${record.status})`,
      `${record.id} · ${record.invoiceNumber} (₹${record.amountInr.toLocaleString('en-IN')})`,
      'earning'
    );
    return { ok: true, record };
  };

  const updateBillingStatus: CrosXStoreContextValue['updateBillingStatus'] = (
    id,
    status,
    gatewayReference
  ) => {
    setBillings((prev) =>
      prev.map((b) => {
        if (b.id !== id) return b;
        return {
          ...b,
          status,
          gatewayReference: gatewayReference?.trim() || b.gatewayReference,
        };
      })
    );
    syncBackendAction('update_billing_status', { id, status, gatewayReference });
    logActivity(
      `Updated billing transaction ${id} status to ${status}`,
      `${id}${gatewayReference ? ` · ${gatewayReference}` : ''}`,
      'earning'
    );
  };

  const recordUniversalTrackerOpen: CrosXStoreContextValue['recordUniversalTrackerOpen'] = (
    input
  ) => {
    const latestList = trackerOpenEvents;

    const ua =
      input.userAgent ??
      (typeof navigator !== 'undefined' ? navigator.userAgent : 'Browser');
    const ip = input.ipAddress || '0.0.0.0';

    const evaluated = evaluateUniversalTrackerOpenEvent({
      eventType: input.eventType,
      ipAddress: ip,
      userAgent: ua,
      visitorFingerprintOverride: input.visitorFingerprintOverride,
      campaignId: input.campaignId ?? null,
      offerId: input.offerId ?? null,
      device: input.device || 'Desktop',
      os: input.os || 'Linux / Unix',
      existingEvents: latestList,
    });

    const nextEvents = [evaluated.event, ...latestList];
    setTrackerOpenEvents(nextEvents);
    syncBackendAction('record_tracker_open', {
      event: evaluated.event,
    });

    return evaluated;
  };

  return (
    <QueryClientProvider client={queryClient}>
      <MotionConfig reducedMotion="user">
        <CrosXStoreContext.Provider
          value={{
          backendSyncStatus,
          backendSyncError,
          retryBackendSync,
          refreshBackendState,
          activeSection,
          setActiveSection,
          editingWizardCampaignId,
          setEditingWizardCampaignId,
          campaigns,
          addCampaign,
          updateCampaign,
          deleteCampaign,
          referrals,
          trackers,
          addTracker,
          trackerOpenEvents,
          recordUniversalTrackerOpen,
          submissions,
          addSubmission,
          deleteSubmission,
          clicks,
          recordTrackedClick,
          conversions,
          updateConversionStatus,
          deleteConversion,
          clearDatabaseRecords,
          importCrmConversions,
          dispatchUnifiedPostback,
          postbackConfig,
          updatePostbackConfig,
          outboundWebhooks,
          webhookDeliveries,
          refreshOutboundWebhooks,
          addOutboundWebhook,
          updateOutboundWebhook,
          toggleOutboundWebhook,
          deleteOutboundWebhook,
          rotateWebhookSecret,
          testOutboundWebhook,
          retryWebhookDelivery,
          ipWhitelist,
          addIpWhitelist,
          toggleIpStatus,
          deleteIpWhitelist,
          templates,
          addTemplate,
          updateTemplate,
          deleteTemplate,
          apiKeys,
          createApiKey,
          revokeApiKey,
          activityLogs,
          logActivity,
          authActivityLogs,
          recordAuthLoginAttempt,
          profile,
          updateProfile,
          settings,
          updateSettings,
          payments,
          createEligiblePayment,
          executePaymentAction,
          billings,
          addBillingTransaction,
          updateBillingStatus,
        }}
      >
        {children}
      </CrosXStoreContext.Provider>
      </MotionConfig>
    </QueryClientProvider>
  );
}

export function useCrosXStore() {
  const ctx = useContext(CrosXStoreContext);
  if (!ctx) {
    throw new Error('useCrosXStore must be used within CrosXProviders');
  }
  return ctx;
}
