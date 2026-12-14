'use client';

import React, { createContext, useContext, useState, useEffect } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MotionConfig } from 'motion/react';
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
  type CampaignRecord,
  type SupportedCurrency,
  type ExchangeRateTable,
  type ReferralRecord,
  type ReferralStatus,
  type TrackerRecord,
  type TrackerStatus,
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
import {
  AUTH_ACTIVITY_LOGS_STORAGE_KEY,
  INITIAL_AUTH_LOGIN_ATTEMPTS,
  appendStoredAuthLoginAttempt,
  getClientSessionHeaders,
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

const CAMPAIGNS_STORAGE_KEY = 'crosx-campaigns-prod-v1';
const REFERRALS_STORAGE_KEY = 'crosx-referrals-prod-v1';
const TRACKERS_STORAGE_KEY = 'crosx-trackers-prod-v1';
const TEMPLATES_STORAGE_KEY = 'crosx-templates-prod-v1';
const SUBMISSIONS_STORAGE_KEY = 'crosx-submissions-prod-v1';
const CLICKS_STORAGE_KEY = 'crosx-clicks-prod-v1';
const CONVERSIONS_STORAGE_KEY = 'crosx-conversions-prod-v1';
const POSTBACK_STORAGE_KEY = 'crosx-postback-prod-v1';
const PAYMENTS_STORAGE_KEY = 'crosx-payments-prod-v1';
const BILLINGS_STORAGE_KEY = 'crosx-billings-prod-v1';
const TRACKER_OPEN_EVENTS_STORAGE_KEY = 'crosx-tracker-open-events-prod-v1';
const ACTIVE_SECTION_STORAGE_KEY = 'crosx-active-section-v1';
const PROFILE_STORAGE_KEY = 'crosx-profile-prod-v1';
const PROFILE_AVATAR_STORAGE_KEY = 'crosx-profile-avatar-v1';

const LEGACY_MOCK_STORAGE_KEYS = [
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
  duplicateCampaign: (id: string) => CampaignRecord | null;
  deleteCampaign: (id: string) => void;
  referrals: ReferralRecord[];
  addReferral: (
    item: Omit<ReferralRecord, 'id' | 'createdAt' | 'exchangeRateToInr'> & {
      exchangeRateToInr?: number;
    }
  ) => ReferralRecord;
  updateReferralStatus: (ids: string[], status: ReferralStatus) => void;
  deleteReferral: (id: string) => void;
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
  updateTrackerStatus: (id: string, status: TrackerStatus) => void;
  recordTrackerTestEvent: (
    id: string,
    eventType: 'click' | 'conversion' | 'referral',
    payoutInr: number
  ) => void;
  deleteTracker: (id: string) => void;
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
  updateSubmissionStatus: (ids: string[], status: SubmissionRecord['status']) => void;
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
  const [hydrated, setHydrated] = useState(false);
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

      // Purge any legacy cached mock data from previous pre-production versions
      for (const oldKey of LEGACY_MOCK_STORAGE_KEYS) {
        window.localStorage.removeItem(oldKey);
      }

      const savedCampaigns = window.localStorage.getItem(CAMPAIGNS_STORAGE_KEY);
      if (savedCampaigns) {
        const parsed = JSON.parse(savedCampaigns);
        if (Array.isArray(parsed)) {
          setCampaigns(parsed);
        }
      }
      const savedReferrals = window.localStorage.getItem(REFERRALS_STORAGE_KEY);
      if (savedReferrals) {
        const parsedRef = JSON.parse(savedReferrals);
        if (Array.isArray(parsedRef) && parsedRef.length > 0) {
          setReferrals(parsedRef);
        }
      }
      const savedTrackers = window.localStorage.getItem(TRACKERS_STORAGE_KEY);
      if (savedTrackers) {
        const parsedTrk = JSON.parse(savedTrackers);
        if (Array.isArray(parsedTrk) && parsedTrk.length > 0) {
          setTrackers(parsedTrk);
        }
      }
      const savedTemplates = window.localStorage.getItem(TEMPLATES_STORAGE_KEY);
      if (savedTemplates) {
        const parsedTpl = JSON.parse(savedTemplates);
        if (Array.isArray(parsedTpl) && parsedTpl.length > 0) {
          setTemplates(parsedTpl);
        }
      }
      const savedSubmissions = window.localStorage.getItem(SUBMISSIONS_STORAGE_KEY);
      if (savedSubmissions) {
        const parsedSub = JSON.parse(savedSubmissions);
        if (Array.isArray(parsedSub) && parsedSub.length > 0) {
          setSubmissions(parsedSub);
        }
      }
      const savedClicks = window.localStorage.getItem(CLICKS_STORAGE_KEY);
      if (savedClicks) {
        const parsedClk = JSON.parse(savedClicks);
        if (Array.isArray(parsedClk) && parsedClk.length > 0) {
          setClicks(parsedClk);
        }
      }
      const savedConversions = window.localStorage.getItem(CONVERSIONS_STORAGE_KEY);
      if (savedConversions) {
        const parsedConv = JSON.parse(savedConversions);
        if (Array.isArray(parsedConv) && parsedConv.length > 0) {
          setConversions(parsedConv);
        }
      }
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
                enabled: typeof prev.enabled === 'boolean' ? prev.enabled : def.enabled,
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
      const savedPostback = window.localStorage.getItem(POSTBACK_STORAGE_KEY);
      if (savedPostback) {
        const parsedPb = JSON.parse(savedPostback);
        if (parsedPb && typeof parsedPb === 'object' && parsedPb.url) {
          setPostbackConfig(sanitizePostbackConfig(parsedPb));
        }
      }
      const savedPayments = window.localStorage.getItem(PAYMENTS_STORAGE_KEY);
      if (savedPayments) {
        const parsedPay = JSON.parse(savedPayments);
        if (Array.isArray(parsedPay) && parsedPay.length > 0) {
          setPayments(parsedPay);
        }
      }
      const savedBillings = window.localStorage.getItem(BILLINGS_STORAGE_KEY);
      if (savedBillings) {
        const parsedBil = JSON.parse(savedBillings);
        if (Array.isArray(parsedBil) && parsedBil.length > 0) {
          setBillings(parsedBil);
        }
      }
      const savedTrackerOpenEvents = window.localStorage.getItem(
        TRACKER_OPEN_EVENTS_STORAGE_KEY
      );
      if (savedTrackerOpenEvents) {
        const parsedOpen = JSON.parse(savedTrackerOpenEvents);
        if (Array.isArray(parsedOpen) && parsedOpen.length > 0) {
          setTrackerOpenEvents(parsedOpen);
        }
      }
      const savedAuthLogs = window.localStorage.getItem(
        AUTH_ACTIVITY_LOGS_STORAGE_KEY
      );
      if (savedAuthLogs) {
        const parsedAuth = JSON.parse(savedAuthLogs);
        if (Array.isArray(parsedAuth) && parsedAuth.length > 0) {
          setAuthActivityLogs(parsedAuth);
        }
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
    } catch {
      // ignore storage errors
    }
    setHydrated(true);

    const onStorageSync = (e: StorageEvent) => {
      if (e.key === TRACKER_OPEN_EVENTS_STORAGE_KEY && e.newValue) {
        try {
          const parsed = JSON.parse(e.newValue);
          if (Array.isArray(parsed)) {
            setTrackerOpenEvents(parsed);
          }
        } catch {
          // ignore
        }
      } else if (e.key === AUTH_ACTIVITY_LOGS_STORAGE_KEY && e.newValue) {
        try {
          const parsedAuth = JSON.parse(e.newValue);
          if (Array.isArray(parsedAuth)) {
            setAuthActivityLogs(parsedAuth);
          }
        } catch {
          // ignore
        }
      }
    };

    const onCustomAuthUpdate = (e: Event) => {
      const customEvt = e as CustomEvent<AuthLoginAttemptRecord[]>;
      if (Array.isArray(customEvt.detail)) {
        setAuthActivityLogs(customEvt.detail);
      }
    };

    window.addEventListener('storage', onStorageSync);
    window.addEventListener('crosx-auth-activity-updated', onCustomAuthUpdate);

    // Hydrate from server-side operational tracking store (/api/backend/state)
    const mergeListsById = <T extends { id: string }>(
      localList: T[],
      serverList: T[]
    ): T[] => {
      if (!Array.isArray(serverList) || serverList.length === 0) {
        return localList;
      }
      const map = new Map<string, T>();
      for (const item of localList) {
        if (item && typeof item.id === 'string') {
          map.set(item.id, item);
        }
      }
      for (const item of serverList) {
        if (item && typeof item.id === 'string') {
          const existing = map.get(item.id);
          map.set(item.id, existing ? { ...existing, ...item } : item);
        }
      }
      return Array.from(map.values());
    };

    let cancelled = false;
    const currentPath =
      typeof window !== 'undefined' ? window.location.pathname || '' : '';
    const isPublicRoute = isPublicCrosXRoutePath(currentPath);

    if (isPublicRoute) {
      setBackendSyncStatus('ready');
      setBackendSyncError(null);
    } else {
      const loadAuthoritativeSnapshot = async () => {
        const retryDelays = [500, 1500, 3000];
        setBackendSyncStatus('loading');
        setBackendSyncError(null);

        for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
          if (cancelled) return;
          try {
            const res = await fetch('/api/backend/state', {
              cache: 'no-store',
              headers: getClientSessionHeaders(),
            });
            if (res.status === 401 || res.status === 403) {
              // Unauthenticated session will be redirected to /login by AppShell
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

            const snap = data.snapshot;
            const serverConversions: ConversionRecord[] = Array.isArray(
              snap.conversions
            )
              ? snap.conversions
              : [];
            const serverSubmissions: SubmissionRecord[] = Array.isArray(
              snap.submissions
            )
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
              const base = (
                snap.postbackConfig.canonicalIngestUrl ||
                INITIAL_POSTBACK_CONFIG.canonicalIngestUrl
              )
                .replace(/admin\.as\.crosx\.in/gi, 'crosmo.crosx.in')
                .replace(/\?.*$/, '');
              const existingMap = new Map<
                string,
                { key: string; macro: string; enabled: boolean }
              >(
                Array.isArray(snap.postbackConfig.parameters)
                  ? snap.postbackConfig.parameters.map(
                      (p: { key: string; macro: string; enabled: boolean }) => [
                        p.key.toLowerCase(),
                        p,
                      ]
                    )
                  : []
              );
              const mergedParams = INITIAL_POSTBACK_CONFIG.parameters.map((def) => {
                const prev = existingMap.get(def.key.toLowerCase());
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
                        typeof prev.enabled === 'boolean'
                          ? prev.enabled
                          : def.enabled,
                    }
                  : { ...def };
              });
              const enabledQuery = mergedParams
                .filter((p) => p.enabled)
                .map((p) => `${p.key}=${p.macro}`)
                .join('&');
              setPostbackConfig({
                ...snap.postbackConfig,
                canonicalIngestUrl: base,
                url: enabledQuery ? `${base}?${enabledQuery}` : base,
                parameters: mergedParams,
              });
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
            if (Array.isArray(snap.activityLogs))
              setActivityLogs((prev) => mergeListsById(prev, snap.activityLogs));
            if (snap.settings && typeof snap.settings === 'object')
              setSettings((prev) => ({ ...prev, ...snap.settings }));

            setBackendSyncStatus('ready');
            setBackendSyncError(null);
            return;
          } catch {
            if (attempt < retryDelays.length) {
              await new Promise((r) => setTimeout(r, retryDelays[attempt]));
            } else if (!cancelled) {
              setBackendSyncStatus('error');
              setBackendSyncError(
                'Unable to load live panel records right now. Please check your connection and retry.'
              );
            }
          }
        }
      };

      void loadAuthoritativeSnapshot();

      fetch('/api/auth', {
        cache: 'no-store',
        headers: getClientSessionHeaders(),
      })
        .then((res) => (res.ok ? res.json() : null))
        .then((authData) => {
          if (cancelled || !authData) return;
          if (
            Array.isArray(authData.authActivityLogs) &&
            authData.authActivityLogs.length > 0
          ) {
            setAuthActivityLogs((prev) => {
              const seen = new Set(prev.map((a) => a.id));
              const merged = [
                ...authData.authActivityLogs.filter(
                  (a: AuthLoginAttemptRecord) => !seen.has(a.id)
                ),
                ...prev,
              ].slice(0, 30);
              return merged;
            });
          }
        })
        .catch(() => {
          // Ignore offline auth fetch
        });
    }

    return () => {
      cancelled = true;
      window.removeEventListener('storage', onStorageSync);
      window.removeEventListener(
        'crosx-auth-activity-updated',
        onCustomAuthUpdate
      );
    };
  }, []);

  // Debounced background localStorage persistence (prevents main-thread JSON.stringify jank on every interaction)
  useEffect(() => {
    if (!hydrated || typeof window === 'undefined') return;
    const flush = () => {
      try {
        window.localStorage.setItem(CAMPAIGNS_STORAGE_KEY, JSON.stringify(campaigns));
        window.localStorage.setItem(REFERRALS_STORAGE_KEY, JSON.stringify(referrals));
        window.localStorage.setItem(TRACKERS_STORAGE_KEY, JSON.stringify(trackers));
        window.localStorage.setItem(TEMPLATES_STORAGE_KEY, JSON.stringify(templates));
        window.localStorage.setItem(SUBMISSIONS_STORAGE_KEY, JSON.stringify(submissions));
        window.localStorage.setItem(CLICKS_STORAGE_KEY, JSON.stringify(clicks));
        window.localStorage.setItem(CONVERSIONS_STORAGE_KEY, JSON.stringify(conversions));
        window.localStorage.setItem(POSTBACK_STORAGE_KEY, JSON.stringify(postbackConfig));
        window.localStorage.setItem(PAYMENTS_STORAGE_KEY, JSON.stringify(payments));
        window.localStorage.setItem(BILLINGS_STORAGE_KEY, JSON.stringify(billings));
        window.localStorage.setItem(
          TRACKER_OPEN_EVENTS_STORAGE_KEY,
          JSON.stringify(trackerOpenEvents)
        );
        window.localStorage.setItem(
          AUTH_ACTIVITY_LOGS_STORAGE_KEY,
          JSON.stringify(authActivityLogs)
        );
      } catch {
        // ignore storage quota errors
      }
    };

    const timer = window.setTimeout(() => {
      const win = window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      };
      if (typeof win.requestIdleCallback === 'function') {
        win.requestIdleCallback(flush, { timeout: 600 });
      } else {
        flush();
      }
    }, 180);

    return () => window.clearTimeout(timer);
  }, [
    campaigns,
    referrals,
    trackers,
    templates,
    submissions,
    clicks,
    conversions,
    postbackConfig,
    payments,
    billings,
    trackerOpenEvents,
    authActivityLogs,
    hydrated,
  ]);

  const syncBackendAction = (
    action: string,
    payload: Record<string, unknown>
  ) => {
    if (typeof window === 'undefined') return;
    const pathname = window.location.pathname || '';
    if (isPublicCrosXRoutePath(pathname)) {
      return;
    }
    fetch('/api/backend/state', {
      method: 'POST',
      headers: getClientSessionHeaders({
        'Content-Type': 'application/json',
        'X-Requested-With': 'crosx-internal-client',
      }),
      body: JSON.stringify({ action, payload }),
    }).catch(() => {
      // background sync best-effort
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
    const newId = `CMP-${Math.floor(8540 + Math.random() * 400)}`;
    const rate =
      input.exchangeRateToInr ??
      settings.exchangeRates[input.currency] ??
      DEFAULT_EXCHANGE_RATES_TO_INR[input.currency] ??
      1;
    const newCampaign: CampaignRecord = {
      ...input,
      id: newId,
      offerId:
        input.offerId?.trim() ||
        generateUniqueOfferId(campaigns.map((c) => c.offerId)),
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
    setCampaigns((prev) => {
      const next = [newCampaign, ...prev];
      try {
        window.localStorage.setItem(CAMPAIGNS_STORAGE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
    syncBackendAction('add_campaign', newCampaign as unknown as Record<string, unknown>);
    logActivity(
      'Created new campaign',
      `${newId} (${newCampaign.offerId}) · ${newCampaign.name}`,
      'campaign'
    );
    return newCampaign;
  };

  const updateCampaign: CrosXStoreContextValue['updateCampaign'] = (id, patch) => {
    setCampaigns((prev) => {
      const next = prev.map((c) => (c.id === id ? { ...c, ...patch } : c));
      try {
        window.localStorage.setItem(CAMPAIGNS_STORAGE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
    syncBackendAction('update_campaign', { id, patch });
    logActivity('Updated campaign configuration', `Campaign ${id}`, 'campaign');
  };

  const duplicateCampaign: CrosXStoreContextValue['duplicateCampaign'] = (id) => {
    const existing = campaigns.find((c) => c.id === id);
    if (!existing) return null;
    const copyId = `CMP-${Math.floor(8600 + Math.random() * 399)}`;
    const nextOfferId = generateUniqueOfferId(campaigns.map((c) => c.offerId));
    const duplicated: CampaignRecord = {
      ...existing,
      id: copyId,
      offerId: nextOfferId,
      name: `${existing.name} (Copy)`,
      status: 'draft',
      clicks: 0,
      conversions: 0,
      revenue: 0,
      payoutTotal: 0,
      createdAt: new Date().toISOString().slice(0, 10),
    };
    setCampaigns((prev) => {
      const next = [duplicated, ...prev];
      try {
        window.localStorage.setItem(CAMPAIGNS_STORAGE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
    syncBackendAction('add_campaign', duplicated as unknown as Record<string, unknown>);
    logActivity(
      'Duplicated campaign',
      `${copyId} (${nextOfferId}) · ${duplicated.name}`,
      'campaign'
    );
    return duplicated;
  };

  const deleteCampaign: CrosXStoreContextValue['deleteCampaign'] = (id) => {
    const existing = campaigns.find((c) => c.id === id);
    setCampaigns((prev) => {
      const next = prev.filter((c) => c.id !== id);
      try {
        window.localStorage.setItem(CAMPAIGNS_STORAGE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
    syncBackendAction('delete_campaign', { id });
    if (existing) {
      logActivity('Deleted campaign', `${existing.id} · ${existing.name}`, 'campaign');
    }
  };

  const addReferral: CrosXStoreContextValue['addReferral'] = (item) => {
    const newId = `REF-${Math.floor(9410 + Math.random() * 580)}`;
    const rate =
      item.exchangeRateToInr ??
      settings.exchangeRates[item.currency] ??
      DEFAULT_EXCHANGE_RATES_TO_INR[item.currency] ??
      1;
    const record: ReferralRecord = {
      ...item,
      id: newId,
      exchangeRateToInr: rate,
      createdAt: new Date().toISOString(),
    };
    setReferrals((prev) => [record, ...prev]);
    syncBackendAction('add_referral', record as unknown as Record<string, unknown>);
    logActivity(
      'Recorded referral attribution',
      `${newId} · ${record.referrerName} → ${record.referredUserName}`,
      'campaign'
    );
    return record;
  };

  const updateReferralStatus: CrosXStoreContextValue['updateReferralStatus'] = (
    ids,
    status
  ) => {
    setReferrals((prev) =>
      prev.map((r) => (ids.includes(r.id) ? { ...r, status } : r))
    );
    syncBackendAction('update_referral_status', { ids, status });
    logActivity(
      `Updated referral status to ${status}`,
      `${ids.length} referral record(s)`,
      'campaign'
    );
  };

  const deleteReferral: CrosXStoreContextValue['deleteReferral'] = (id) => {
    setReferrals((prev) => prev.filter((r) => r.id !== id));
    syncBackendAction('delete_referral', { id });
    logActivity('Removed referral record', id, 'campaign');
  };

  const addTracker: CrosXStoreContextValue['addTracker'] = (item) => {
    const newId = `TRK-${Math.floor(710 + Math.random() * 280)}`;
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

  const updateTrackerStatus: CrosXStoreContextValue['updateTrackerStatus'] = (
    id,
    status
  ) => {
    setTrackers((prev) =>
      prev.map((t) => (t.id === id ? { ...t, status } : t))
    );
    syncBackendAction('update_tracker_status', { id, status });
    logActivity(`Changed tracker ${id} status to ${status}`, id, 'postback');
  };

  const recordTrackerTestEvent: CrosXStoreContextValue['recordTrackerTestEvent'] = (
    id,
    eventType,
    payoutInr
  ) => {
    setTrackers((prev) =>
      prev.map((t) => {
        if (t.id !== id) return t;
        return {
          ...t,
          clicks: t.clicks + 1,
          conversions: eventType !== 'click' ? t.conversions + 1 : t.conversions,
          referralConversions:
            eventType === 'referral' ? t.referralConversions + 1 : t.referralConversions,
          trackedPayoutInr:
            eventType !== 'click'
              ? roundPaise(t.trackedPayoutInr + payoutInr)
              : t.trackedPayoutInr,
          lastPingAt: 'Just now (verified 200 OK)',
        };
      })
    );
    logActivity(
      `Executed tracker diagnostic ping (${eventType})`,
      `Tracker ${id}`,
      'postback'
    );
  };

  const deleteTracker: CrosXStoreContextValue['deleteTracker'] = (id) => {
    setTrackers((prev) => prev.filter((t) => t.id !== id));
    syncBackendAction('delete_tracker', { id });
    logActivity('Deleted tracker endpoint', id, 'postback');
  };

  const recordTrackedClick: CrosXStoreContextValue['recordTrackedClick'] = (input) => {
    const camp = campaigns.find((c) => c.id === input.campaignId);
    const clickToken = `cx_clk_${Math.random().toString(16).substring(2, 10)}`;
    const latency = Math.floor(11 + Math.random() * 9);
    const newClk: ClickRecord = {
      id: `CLK-${Math.floor(88300 + Math.random() * 900)}`,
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

  const retryBackendSync: CrosXStoreContextValue['retryBackendSync'] = async () => {
    setBackendSyncStatus('loading');
    setBackendSyncError(null);
    const retryDelays = [500, 1500];
    for (let attempt = 0; attempt <= retryDelays.length; attempt++) {
      try {
        const res = await fetch('/api/backend/state', {
          cache: 'no-store',
          headers: getClientSessionHeaders(),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!data?.ok || !data?.snapshot) {
          throw new Error(data?.error || 'Invalid state response');
        }
        const snap = data.snapshot;
        const serverConversions: ConversionRecord[] = Array.isArray(
          snap.conversions
        )
          ? snap.conversions
          : [];
        const serverSubmissions: SubmissionRecord[] = Array.isArray(
          snap.submissions
        )
          ? deduplicateSubmissions(snap.submissions, serverConversions)
          : [];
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
        if (Array.isArray(snap.trackerOpenEvents))
          setTrackerOpenEvents(snap.trackerOpenEvents);
        if (Array.isArray(snap.clicks)) setClicks(snap.clicks);
        if (Array.isArray(snap.ipWhitelist)) setIpWhitelist(snap.ipWhitelist);
        if (Array.isArray(snap.templates)) setTemplates(snap.templates);
        if (Array.isArray(snap.apiKeys)) setApiKeys(snap.apiKeys);
        if (Array.isArray(snap.payments)) setPayments(snap.payments);
        if (Array.isArray(snap.billings)) setBillings(snap.billings);
        if (snap.settings && typeof snap.settings === 'object') {
          setSettings((prev) => ({ ...prev, ...snap.settings }));
        }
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
      id: `SUB-${Math.floor(49250 + Math.random() * 700)}`,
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

  const updateSubmissionStatus: CrosXStoreContextValue['updateSubmissionStatus'] = (
    ids,
    status
  ) => {
    setSubmissions((prev) =>
      prev.map((s) => (ids.includes(s.id) ? { ...s, status } : s))
    );
    syncBackendAction('update_submission_status', { ids, status });
  };

  const updateConversionStatus: CrosXStoreContextValue['updateConversionStatus'] = (
    ids,
    status
  ) => {
    setConversions((prev) => {
      const nextConversions = prev.map((c) =>
        ids.includes(c.id) ? { ...c, status } : c
      );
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
    syncBackendAction('update_conversion_status', { ids, status });
    logActivity(
      `Conversion status set to ${status}`,
      ids.join(', '),
      'postback'
    );
  };

  const deleteConversion: CrosXStoreContextValue['deleteConversion'] = (ids) => {
    if (!Array.isArray(ids) || ids.length === 0) return;
    setConversions((prev) => {
      const nextConversions = prev.filter((c) => !ids.includes(c.id));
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
    syncBackendAction('delete_conversion', { ids });
    logActivity(
      `Deleted ${ids.length} conversion record${ids.length > 1 ? 's' : ''}`,
      ids.join(', '),
      'postback'
    );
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

    if (
      evaluation.ok &&
      req.mode === 'production' &&
      evaluation.normalizedEvent.conversionStatus === 'approved'
    ) {
      const camp = campaigns.find(
        (c) =>
          c.id === evaluation.normalizedEvent.campaignId ||
          c.offerId === evaluation.normalizedEvent.offerId
      );
      const matchedClick = clicks.find(
        (clk) => clk.clickId === evaluation.normalizedEvent.clickId
      );
      const newConv: ConversionRecord = {
        id: `CNV-${Math.floor(31050 + Math.random() * 890)}`,
        conversionId: evaluation.normalizedEvent.txId,
        clickId: evaluation.normalizedEvent.clickId,
        campaignId: camp?.id || evaluation.normalizedEvent.campaignId,
        offerId: camp?.offerId || evaluation.normalizedEvent.offerId,
        campaignName: camp?.name || evaluation.normalizedEvent.campaignId,
        source: matchedClick?.source || 'direct_s2s',
        subId: evaluation.normalizedEvent.subId,
        eventType: evaluation.normalizedEvent.event,
        payout: evaluation.normalizedEvent.contractualPayoutInr,
        revenue:
          evaluation.normalizedEvent.advertiserPayoutInr > 0
            ? evaluation.normalizedEvent.advertiserPayoutInr
            : camp
              ? roundPaise((camp.advertiserPayout || camp.payoutAmount) * (camp.exchangeRateToInr || 1))
              : evaluation.normalizedEvent.contractualPayoutInr,
        sourceCurrency: 'INR',
        exchangeRateToInr: 1,
        ipAddress: evaluation.resolvedClickIp,
        trackingMethod: req.method,
        trackingStatus: evaluation.trackingStatus,
        postbackFired: true,
        status: 'approved',
        timestamp: evaluation.normalizedEvent.timestampUtc,
      };
      // Bind 1:1 to AT MOST ONE unclaimed matching submission
      let boundSubId: string | undefined;
      const alreadyClaimedSubIds = new Set(
        conversions
          .filter(
            (c) =>
              (c.status || '').toLowerCase() === 'approved' && Boolean(c.submissionId)
          )
          .map((c) => c.submissionId as string)
      );
      setSubmissions((prev) =>
        prev.map((sub) => {
          if (boundSubId || alreadyClaimedSubIds.has(sub.id)) return sub;
          if (
            sub.clickId !== '—' &&
            sub.clickId.toLowerCase() === newConv.clickId.toLowerCase() &&
            sub.campaignId === newConv.campaignId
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
        `Ingested confirmed production ${req.method} conversion`,
        `${newConv.conversionId} · ${newConv.campaignId} (${newConv.eventType})`,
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
      id: `IP-${Math.floor(110 + Math.random() * 890)}`,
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
      id: `TPL-${Math.floor(405 + Math.random() * 500)}`,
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
    const newId = `PAY-${Math.floor(9015 + Math.random() * 880)}`;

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
    const newId = `BIL-${Math.floor(4015 + Math.random() * 880)}`;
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
    let latestList = trackerOpenEvents;
    try {
      const rawStored = window.localStorage.getItem(TRACKER_OPEN_EVENTS_STORAGE_KEY);
      if (rawStored) {
        const parsed = JSON.parse(rawStored);
        if (Array.isArray(parsed) && parsed.length > 0) {
          latestList = parsed;
        }
      }
    } catch {
      // ignore
    }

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
    try {
      window.localStorage.setItem(
        TRACKER_OPEN_EVENTS_STORAGE_KEY,
        JSON.stringify(nextEvents)
      );
    } catch {
      // ignore
    }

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
          activeSection,
          setActiveSection,
          editingWizardCampaignId,
          setEditingWizardCampaignId,
          campaigns,
          addCampaign,
          updateCampaign,
          duplicateCampaign,
          deleteCampaign,
          referrals,
          addReferral,
          updateReferralStatus,
          deleteReferral,
          trackers,
          addTracker,
          updateTrackerStatus,
          recordTrackerTestEvent,
          deleteTracker,
          trackerOpenEvents,
          recordUniversalTrackerOpen,
          submissions,
          addSubmission,
          updateSubmissionStatus,
          clicks,
          recordTrackedClick,
          conversions,
          updateConversionStatus,
          deleteConversion,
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
