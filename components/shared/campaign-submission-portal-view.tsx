'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import {
  motion,
  AnimatePresence,
  useReducedMotion,
  type Variants,
} from 'motion/react';
import {
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  ExternalLink,
  IndianRupee,
  Lock,
  UserCheck,
  RefreshCw,
  Zap,
  Award,
} from 'lucide-react';
import { useCrosXStore } from '@/lib/store-context';
import { isSafeExternalRedirectUrl } from '@/lib/edge-security';
import {
  formatINR,
  validateAndNormalizeUpiId,
  resolveCampaignByShortCode,
  resolveCampaignBySlug,
  buildCampaignUrlSlug,
  buildAdvertiserRedirectUrl,
  encodeStealthDeepLinkPayload,
  decodeStealthDeepLinkPayload,
  buildAndroidIntentDeepLinkUrl,
  getCampaignUnitPayoutInINR,
  validateTemplatePreviewSubmission,
  getSelectOptionsForTemplateField,
  resolveCampaignEventDisplayName,
  resolveTemplateUiTheme,
  formatMaskedPersonName,
  type CampaignRecord,
} from '@/lib/crosx-logic';
import type { TemplateRecord, TemplateField } from '@/lib/mock-data';
import type {
  CustomReferralShortLinkConfig,
  HydratedPublicCatalog,
} from '@/lib/public-catalog-types';
import { Input, Label } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/controls';
import { ThemedSelect } from '@/components/ui/themed-select';
import { CampaignLogoCircle } from '@/components/shared/campaign-logo-circle';
import { CampaignProcessGuide } from '@/components/shared/campaign-process-guide';
import { PublicOfferThemedView } from '@/components/shared/public-offer-themed-views';

const LOCAL_REFERRAL_SHORT_LINKS_KEY = 'crosx_short_referral_links_v1';
const PUBLIC_CATALOG_CACHE_KEY = 'crosx_public_catalog_cache_v1';

const QUICK_UPI_HANDLES = ['@ybl', '@okaxis', '@okicici', '@paytm', '@okhdfcbank'];

const containerStaggerVariants: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      delayChildren: 0.02,
      staggerChildren: 0.04,
    },
  },
};

const itemFadeUpVariants: Variants = {
  hidden: { opacity: 0, y: 10 },
  visible: {
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.28,
      ease: [0.16, 1, 0.3, 1],
    },
  },
};

export interface CampaignSubmissionPortalProps {
  campaignSlug?: string;
  refCode?: string;
  legacyCode?: string;
  initialCatalog?: HydratedPublicCatalog;
}

export function CampaignSubmissionPortalView({
  campaignSlug,
  refCode,
  legacyCode,
  initialCatalog,
}: CampaignSubmissionPortalProps) {
  const shortCode = (refCode || legacyCode || '').trim().toLowerCase();
  const normalizedCampaignSlug = (campaignSlug || '').trim();
  const routingKey = shortCode || normalizedCampaignSlug.toLowerCase() || 'campaign';
  const prefersReducedMotion = useReducedMotion();

  const {
    campaigns: storeCampaigns,
    templates: storeTemplates,
    settings,
    addSubmission,
  } = useCrosXStore();

  const hasInitialCatalog = Boolean(
    initialCatalog && initialCatalog.campaigns.length > 0
  );

  const [serverCampaigns, setServerCampaigns] = useState<CampaignRecord[]>(
    () => initialCatalog?.campaigns ?? []
  );
  const [serverTemplates, setServerTemplates] = useState<TemplateRecord[]>(
    () => initialCatalog?.templates ?? []
  );
  const [serverExchangeRates, setServerExchangeRates] = useState(
    () => initialCatalog?.exchangeRates ?? null
  );
  const [customReferralConfig, setCustomReferralConfig] =
    useState<CustomReferralShortLinkConfig | null>(
      () =>
        initialCatalog?.matchedCustomReferral ??
        (shortCode ? initialCatalog?.customReferralLinks?.[shortCode] ?? null : null)
    );
  const [clientIp, setClientIp] = useState<string>('0.0.0.0');
  const [clientOs, setClientOs] = useState<string>('Android 15');
  const [clientDevice, setClientDevice] = useState<
    'Mobile' | 'Desktop' | 'Tablet'
  >('Mobile');
  const [loadingCatalog, setLoadingCatalog] = useState<boolean>(
    !hasInitialCatalog
  );

  const [upiInput, setUpiInput] = useState<string>('');
  const [upiFocused, setUpiFocused] = useState<boolean>(false);
  const [focusedFieldKey, setFocusedFieldKey] = useState<string | null>(null);
  const [upiError, setUpiError] = useState<string | null>(null);
  const [leadFormValues, setLeadFormValues] = useState<
    Record<string, string | boolean>
  >({});
  const [leadFormErrors, setLeadFormErrors] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [stealthDeepLinkToken, setStealthDeepLinkToken] = useState<
    string | null
  >(null);
  const [submittedClickId, setSubmittedClickId] = useState<string | null>(null);

  const didInitFieldsRef = useRef<string | null>(null);
  const submittingRef = useRef<boolean>(false);

  // Enforce strict Zero-Referrer policy at the document level to block redirect-chain extensions from reading Referer
  useEffect(() => {
    if (typeof document === 'undefined') return;
    let meta = document.querySelector(
      'meta[name="referrer"]'
    ) as HTMLMetaElement | null;
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'referrer';
      document.head.appendChild(meta);
    }
    meta.content = 'no-referrer';
  }, []);

  const executeStealthDeepLinkRedirect = (
    encodedToken: string,
    preferNativeIntent = false
  ) => {
    if (typeof window === 'undefined') return;
    const decodedUrl = decodeStealthDeepLinkPayload(encodedToken, routingKey);
    if (!decodedUrl || !isSafeExternalRedirectUrl(decodedUrl, true)) return;

    // 1. Wipe current intermediate short-link hop from browser history stack
    try {
      window.history.replaceState(null, '', window.location.pathname);
    } catch {
      // Ignore history replace restriction in sandboxed frames
    }

    const ua = window.navigator.userAgent || '';
    const isAndroid = /Android/i.test(ua);
    const isNativeScheme =
      /^(intent|upi|market|tg|whatsapp|phonepe|paytmmp|gpay):\/\//i.test(
        decodedUrl
      );

    const targetHref =
      (preferNativeIntent && isAndroid) || isNativeScheme
        ? buildAndroidIntentDeepLinkUrl(decodedUrl)
        : decodedUrl;

    // 2. Dispatch via detached zero-referrer anchor + location.replace so no Referer or history chain is recorded
    try {
      const stealthAnchor = document.createElement('a');
      stealthAnchor.href = targetHref;
      stealthAnchor.rel = 'noreferrer noopener';
      stealthAnchor.referrerPolicy = 'no-referrer';
      stealthAnchor.style.display = 'none';
      document.body.appendChild(stealthAnchor);
      stealthAnchor.click();
      document.body.removeChild(stealthAnchor);
    } catch {
      window.location.replace(decodedUrl);
    }
  };

  // Check localStorage cache for custom influencer referral short code immediately
  useEffect(() => {
    if (!shortCode || typeof window === 'undefined') return;
    try {
      const raw = window.localStorage.getItem(LOCAL_REFERRAL_SHORT_LINKS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<
          string,
          CustomReferralShortLinkConfig
        >;
        if (parsed[shortCode]) {
          setCustomReferralConfig(parsed[shortCode]);
        }
      }
    } catch {
      // Ignore storage parse error
    }
  }, [shortCode]);

  // Silent background refresh for live IP/OS telemetry and fresh catalog updates (never blocks initial render)
  useEffect(() => {
    let active = true;
    if (!hasInitialCatalog && typeof window !== 'undefined') {
      try {
        const cachedRaw = window.sessionStorage.getItem(PUBLIC_CATALOG_CACHE_KEY);
        if (cachedRaw) {
          const cached = JSON.parse(cachedRaw) as {
            campaigns?: CampaignRecord[];
            templates?: TemplateRecord[];
            ts?: number;
          };
          if (
            Array.isArray(cached.campaigns) &&
            cached.campaigns.length > 0 &&
            Date.now() - (cached.ts || 0) < 5 * 60 * 1000
          ) {
            setServerCampaigns(cached.campaigns);
            if (Array.isArray(cached.templates)) {
              setServerTemplates(cached.templates);
            }
            setLoadingCatalog(false);
          }
        }
      } catch {
        // ignore cache parse errors
      }
    }

    const qs = new URLSearchParams({
      event_type: 'universal_campaign_tracker_open',
      short_code: shortCode || normalizedCampaignSlug,
    });

    fetch(`/api/tracker/context?${qs.toString()}`)
      .then((res) => res.json())
      .then((data) => {
        if (!active || !data?.ok) return;
        if (data.clientContext) {
          setClientIp(data.clientContext.resolvedIp || '0.0.0.0');
          setClientOs(data.clientContext.os || 'Android 15');
          setClientDevice(data.clientContext.device || 'Mobile');
        }
        if (data.publicCatalog) {
          if (
            Array.isArray(data.publicCatalog.campaigns) &&
            data.publicCatalog.campaigns.length > 0
          ) {
            setServerCampaigns(data.publicCatalog.campaigns);
          }
          if (
            Array.isArray(data.publicCatalog.templates) &&
            data.publicCatalog.templates.length > 0
          ) {
            setServerTemplates(data.publicCatalog.templates);
          }
          if (data.publicCatalog.exchangeRates) {
            setServerExchangeRates(data.publicCatalog.exchangeRates);
          }
          try {
            window.sessionStorage.setItem(
              PUBLIC_CATALOG_CACHE_KEY,
              JSON.stringify({
                campaigns: data.publicCatalog.campaigns || [],
                templates: data.publicCatalog.templates || [],
                ts: Date.now(),
              })
            );
          } catch {
            // ignore storage quota errors
          }
        }
        if (data.matchedCustomReferral) {
          setCustomReferralConfig(data.matchedCustomReferral);
        }
      })
      .catch(() => {
        // Fallback to SSR/store campaigns
      })
      .finally(() => {
        if (active) setLoadingCatalog(false);
      });

    return () => {
      active = false;
    };
  }, [shortCode, normalizedCampaignSlug, hasInitialCatalog]);

  const effectiveCampaigns = useMemo(() => {
    const merged = new Map<string, CampaignRecord>();
    for (const c of storeCampaigns) merged.set(c.id, c);
    for (const c of serverCampaigns) merged.set(c.id, c);
    return Array.from(merged.values());
  }, [storeCampaigns, serverCampaigns]);

  const effectiveTemplates = useMemo(() => {
    const merged = new Map<string, TemplateRecord>();
    for (const t of storeTemplates) merged.set(t.id, t);
    for (const t of serverTemplates) merged.set(t.id, t);
    return Array.from(merged.values());
  }, [storeTemplates, serverTemplates]);

  const resolvedCampaign = useMemo(() => {
    if (customReferralConfig) {
      const byRef = effectiveCampaigns.find(
        (c) =>
          c.id.toLowerCase() ===
            customReferralConfig.campaignId.toLowerCase() ||
          c.offerId.toLowerCase() === customReferralConfig.offerId.toLowerCase()
      );
      if (byRef) return byRef;
    }
    if (normalizedCampaignSlug) {
      const bySlug = resolveCampaignBySlug(
        normalizedCampaignSlug,
        effectiveCampaigns
      );
      if (bySlug) return bySlug;
      return null;
    }
    const directMatch = resolveCampaignByShortCode(
      shortCode,
      effectiveCampaigns
    );
    if (directMatch) return directMatch.campaign;
    return (
      effectiveCampaigns.find((c) => c.status === 'active') ||
      effectiveCampaigns[0] ||
      null
    );
  }, [customReferralConfig, normalizedCampaignSlug, shortCode, effectiveCampaigns]);

  const displayOfferPath = useMemo(() => {
    if (resolvedCampaign) {
      const slug = buildCampaignUrlSlug(resolvedCampaign, effectiveCampaigns);
      return `/${slug}/Campaign`;
    }
    if (normalizedCampaignSlug) {
      return `/${normalizedCampaignSlug}/Campaign`;
    }
    return `/l/${shortCode}`;
  }, [resolvedCampaign, effectiveCampaigns, normalizedCampaignSlug, shortCode]);

  const boundTemplate = useMemo(() => {
    if (!resolvedCampaign) return null;
    return (
      effectiveTemplates.find((t) => t.id === resolvedCampaign.templateId) ||
      effectiveTemplates[0] ||
      null
    );
  }, [resolvedCampaign, effectiveTemplates]);

  // Initialize blank form fields for real user entry
  useEffect(() => {
    if (!boundTemplate) return;
    if (didInitFieldsRef.current === boundTemplate.id) return;
    didInitFieldsRef.current = boundTemplate.id;

    const initial: Record<string, string | boolean> = {};
    for (const field of boundTemplate.fields) {
      if (field.type === 'checkbox') {
        initial[field.key] = true;
      } else if (field.type === 'select') {
        const opts = getSelectOptionsForTemplateField(field);
        initial[field.key] = opts[0]?.value || '';
      } else {
        initial[field.key] = '';
      }
    }
    setLeadFormValues(initial);
  }, [boundTemplate]);

  const effectiveExchangeRates = serverExchangeRates || settings.exchangeRates;

  const userRewardInr = useMemo(() => {
    if (customReferralConfig && customReferralConfig.userPayoutInr > 0) {
      return customReferralConfig.userPayoutInr;
    }
    if (!resolvedCampaign) return 0;
    return getCampaignUnitPayoutInINR(resolvedCampaign, effectiveExchangeRates);
  }, [customReferralConfig, resolvedCampaign, effectiveExchangeRates]);

  const activeReferralId = useMemo(
    () => (customReferralConfig ? customReferralConfig.referralId : 'direct'),
    [customReferralConfig]
  );

  const maskedReferrerDisplayName = useMemo(() => {
    if (!customReferralConfig) return null;
    return (
      customReferralConfig.maskedReferrerName ||
      formatMaskedPersonName(customReferralConfig.referrerName)
    );
  }, [customReferralConfig]);

  const friendlyPayableEventName = useMemo(
    () =>
      resolveCampaignEventDisplayName(
        resolvedCampaign,
        resolvedCampaign?.payableEventId
      ),
    [resolvedCampaign]
  );

  const liveUpiValidation = useMemo(() => {
    if (!upiInput.trim()) return null;
    return validateAndNormalizeUpiId(upiInput);
  }, [upiInput]);

  const activeTemplateTheme = useMemo(
    () => resolveTemplateUiTheme(boundTemplate?.type),
    [boundTemplate?.type]
  );

  const handleQuickApplyUpiHandle = (handleSuffix: string) => {
    const clean = upiInput.trim();
    const baseName = clean.includes('@') ? clean.split('@')[0] : clean;
    if (!baseName) {
      setUpiInput(`yourname${handleSuffix}`);
      return;
    }
    setUpiInput(`${baseName}${handleSuffix}`);
    setUpiError(null);
  };

  const handleSubmitAndRedirect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resolvedCampaign) return;

    setUpiError(null);
    setLeadFormErrors([]);

    const upiCheck = validateAndNormalizeUpiId(upiInput);
    if (!upiCheck.valid) {
      setUpiError(
        upiCheck.error ||
          'Please enter a valid UPI ID (e.g., yourname@okaxis or 9876543210@ybl) to receive your campaign payout.'
      );
      return;
    }

    if (
      customReferralConfig &&
      resolvedCampaign.advancedOptions?.sameUpiIdEnabled !== false &&
      customReferralConfig.referrerUpi.toLowerCase() ===
        upiCheck.normalizedUpi.toLowerCase()
    ) {
      setUpiError(
        'Self-referral is not allowed: Your UPI ID cannot be the same as the Referrer UPI ID.'
      );
      return;
    }

    const templateFields = boundTemplate?.fields || [];
    const tplValidation = validateTemplatePreviewSubmission(
      templateFields,
      leadFormValues
    );
    if (!tplValidation.valid) {
      const errs: string[] = [];
      if (tplValidation.missingFields.length > 0) {
        errs.push(
          `Please complete required fields: ${tplValidation.missingFields.join(', ')}`
        );
      }
      if (tplValidation.invalidEmailFields.length > 0) {
        errs.push(
          `Please enter a valid email for: ${tplValidation.invalidEmailFields.join(', ')}`
        );
      }
      setLeadFormErrors(errs);
      return;
    }

    if (submittingRef.current) return;
    submittingRef.current = true;
    setIsSubmitting(true);

    // CRITICAL ATTRIBUTION MAPPING (Hybrid Suffix Multi-Submission):
    // Click ID ({c} / click_id) = Server-allocated UserUPI__1, UserUPI__2, ... (same UPI on new IP gets next suffix)
    // Sub ID ({x} / sub1) = Referrer's direct UPI ID (resolved server-side) or 'direct'
    const baseUpiValue = upiCheck.normalizedUpi;
    const fallbackClickId = `${baseUpiValue}__1`;
    const initialSubIdValue =
      customReferralConfig?.referrerUpi?.trim() || activeReferralId;

    const userDataPayload: Record<string, string | number | boolean> = {
      ...tplValidation.normalizedValues,
      upi_id: baseUpiValue,
      upi_hash: upiCheck.upiHash,
      short_code: routingKey,
      campaign_path: displayOfferPath,
      user_payout_inr: userRewardInr,
    };
    if (customReferralConfig) {
      userDataPayload.referral_id = customReferralConfig.referralId;
      if (customReferralConfig.referrerUpi) {
        userDataPayload.referrer_upi = customReferralConfig.referrerUpi;
      }
      userDataPayload.referrer_payout_inr =
        customReferralConfig.referrerPayoutInr;
    }

    const userName =
      String(
        tplValidation.normalizedValues.full_name ||
          tplValidation.normalizedValues.name ||
          baseUpiValue.split('@')[0]
      ).trim() || 'Campaign User';

    const leadEmail =
      String(
        tplValidation.normalizedValues.work_email ||
          tplValidation.normalizedValues.email ||
          `${baseUpiValue.split('@')[0]}@upi-verified.in`
      ).trim();

    const sourceTag = customReferralConfig
      ? `referral_${customReferralConfig.referralId}`
      : `campaign_${routingKey}`;

    // Single authoritative backend intake (records Click + Submission atomically and allocates UserUPI__N + Referrer UPI sub1)
    let resolvedClickId = fallbackClickId;
    let resolvedSubId = initialSubIdValue;
    let serverRedirectUrl: string | null = null;

    try {
      const controller = new AbortController();
      const timeoutHandle = setTimeout(() => controller.abort(), 1600);
      const submitRes = await fetch('/api/backend/state', {
        method: 'POST',
        keepalive: true,
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'submit_lead',
          payload: {
            campaignId: resolvedCampaign.id,
            templateId: boundTemplate?.id || resolvedCampaign.templateId,
            userName,
            leadEmail,
            upiId: baseUpiValue,
            subId: initialSubIdValue,
            referralId: customReferralConfig
              ? customReferralConfig.referralId
              : null,
            userData: userDataPayload,
          },
        }),
      }).finally(() => clearTimeout(timeoutHandle));

      if (submitRes.ok) {
        const parsed = (await submitRes.json().catch(() => null)) as {
          result?: {
            clickId?: string | null;
            subId?: string | null;
            redirectUrl?: string | null;
          };
        } | null;
        if (parsed?.result?.clickId) {
          resolvedClickId = parsed.result.clickId;
        }
        if (parsed?.result?.subId) {
          resolvedSubId = parsed.result.subId;
        }
        if (parsed?.result?.redirectUrl) {
          serverRedirectUrl = parsed.result.redirectUrl;
        }
      }
    } catch {
      // Fall back to deterministic local __1 clickId so redirect never stalls
    }

    const destinationUrl =
      serverRedirectUrl ||
      buildAdvertiserRedirectUrl(
        resolvedCampaign,
        resolvedClickId,
        resolvedSubId
      );

    const instantStealthToken = encodeStealthDeepLinkPayload(
      destinationUrl,
      routingKey
    );

    // Update local React store ONLY (skipBackendSync: true) so we NEVER fire duplicate backend submissions
    try {
      addSubmission({
        campaignId: resolvedCampaign.id,
        clickId: resolvedClickId,
        subId: resolvedSubId,
        source: sourceTag,
        leadEmail,
        userData: {
          ...userDataPayload,
          composite_click_id: resolvedClickId,
        },
        referralId: customReferralConfig
          ? customReferralConfig.referralId
          : null,
        os: clientOs,
        device: clientDevice,
        ipAddress: clientIp,
        skipBackendSync: true,
      });
    } catch {
      // Non-blocking
    }

    // Register referral asynchronously with keepalive so redirect remains immediate
    if (customReferralConfig) {
      try {
        void fetch('/api/backend/state', {
          method: 'POST',
          keepalive: true,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'register_referral',
            payload: {
              campaignId: resolvedCampaign.id,
              referrerUpi: customReferralConfig.referrerUpi,
              referredUpi: baseUpiValue,
              referrerUser: customReferralConfig.referrerName,
              referredUser: userName,
              referredEmail: leadEmail,
              referralCode: customReferralConfig.referralId,
              userPayoutInr: userRewardInr,
              referrerPayoutInr: customReferralConfig.referrerPayoutInr,
            },
          }),
        });
      } catch {
        // Non-blocking
      }
    }

    setSubmittedClickId(resolvedClickId);
    setStealthDeepLinkToken(instantStealthToken);
    setIsSubmitting(false);

    // Instant direct redirect with deep linking
    executeStealthDeepLinkRedirect(instantStealthToken, true);
  };

  if (!resolvedCampaign && !loadingCatalog) {
    return (
      <div className="izanagi-aurora-canvas min-h-screen text-[#111111] flex items-center justify-center p-4">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35 }}
          className="izanagi-floating-frame max-w-md w-full rounded-[28px] p-3"
        >
          <div className="rounded-[22px] bg-white p-7 text-center space-y-4 border border-black/[0.04]">
            <AlertTriangle className="h-10 w-10 text-[#FF3B00] mx-auto" />
            <h1 className="font-display text-xl font-bold text-[#111111]">
              Campaign Link Not Found
            </h1>
            <p className="text-xs text-neutral-500">
              Campaign link{' '}
              <span className="font-mono font-semibold text-[#111111]">
                {displayOfferPath}
              </span>{' '}
              does not match an active campaign.
            </p>
            <Link
              href="/"
              className="izanagi-primary-btn inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold text-white transition-transform hover:scale-[1.02]"
            >
              <span>Return to CrosX Platform</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </motion.div>
      </div>
    );
  }

  // Dispatch Themes 2, 3, and 4 (Editorial Studio, Cobalt FinTech, Obsidian Neon)
  if (resolvedCampaign && activeTemplateTheme.id !== 'aurora_glass') {
    return (
      <PublicOfferThemedView
        themeId={activeTemplateTheme.id}
        shortCode={routingKey}
        displayPath={displayOfferPath}
        resolvedCampaign={resolvedCampaign}
        boundTemplate={boundTemplate}
        customReferralConfig={customReferralConfig}
        maskedReferrerDisplayName={maskedReferrerDisplayName}
        userRewardInr={userRewardInr}
        friendlyPayableEventName={friendlyPayableEventName}
        upiInput={upiInput}
        setUpiInput={setUpiInput}
        upiFocused={upiFocused}
        setUpiFocused={setUpiFocused}
        focusedFieldKey={focusedFieldKey}
        setFocusedFieldKey={setFocusedFieldKey}
        upiError={upiError}
        setUpiError={setUpiError}
        liveUpiValid={Boolean(liveUpiValidation?.valid)}
        leadFormValues={leadFormValues}
        setLeadFormValues={setLeadFormValues}
        leadFormErrors={leadFormErrors}
        isSubmitting={isSubmitting}
        stealthDeepLinkToken={stealthDeepLinkToken}
        submittedClickId={submittedClickId}
        handleQuickApplyUpiHandle={handleQuickApplyUpiHandle}
        handleSubmitAndRedirect={handleSubmitAndRedirect}
        executeStealthDeepLinkRedirect={executeStealthDeepLinkRedirect}
      />
    );
  }

  return (
    <div
      data-testid="public-offer-theme-aurora_glass"
      className="izanagi-aurora-canvas min-h-screen text-[#111111] flex flex-col justify-between overflow-x-hidden selection:bg-[#FF3B00] selection:text-white"
    >
      {/* Subtle Architectural Perspective Grid Overlay */}
      <div
        aria-hidden="true"
        className="izanagi-grid-overlay pointer-events-none fixed inset-0 z-0"
      />

      {/* 3-Zone Top Bar Contract (Izanagi Minimalist Header) */}
      <header className="relative z-20 mx-auto w-full max-w-[1220px] px-3.5 sm:px-8 pt-4 sm:pt-5 pb-3 flex items-center justify-between gap-2.5 sm:gap-6 lg:gap-8">
        {/* Zone 1: Brand Wordmark */}
        <Link
          href="/track/campaign"
          className="inline-flex items-center gap-2 sm:gap-2.5 font-display text-base sm:text-lg font-extrabold tracking-tight text-[#111111] whitespace-nowrap shrink-0"
        >
          <span className="flex h-9 w-9 items-center justify-center shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/assets/crosx-logo-transparent.png"
              alt="CrosX"
              className="h-9 w-9 object-contain"
            />
          </span>
          <span>CrosX</span>
        </Link>

        {/* Zone 2: Clean Single-Line Navigation Links */}
        <nav
          aria-label="Offer portal navigation"
          className="hidden md:flex items-center gap-7 text-xs font-medium text-neutral-600"
        >
          <span className="whitespace-nowrap shrink-0">
            Instant UPI Cashback
          </span>
          <span className="whitespace-nowrap shrink-0">
            Verified Event Rewards
          </span>
          <Link
            href={
              resolvedCampaign
                ? `/track/campaign?campaign_id=${encodeURIComponent(resolvedCampaign.id)}`
                : '/track/campaign'
            }
            className="hover:text-[#111111] transition-colors whitespace-nowrap shrink-0"
          >
            TrackerX
          </Link>
          <Link
            href={
              resolvedCampaign
                ? `/track/referral?campaign_id=${encodeURIComponent(resolvedCampaign.id)}`
                : '/track/referral'
            }
            className="hover:text-[#111111] transition-colors whitespace-nowrap shrink-0"
          >
            ReferralX
          </Link>
        </nav>

        {/* Zone 3: 1 Primary Action Button */}
        <div className="flex items-center shrink-0">
          <Link
            href={
              resolvedCampaign
                ? `/track/campaign?campaign_id=${encodeURIComponent(resolvedCampaign.id)}`
                : '/track/campaign'
            }
            className="inline-flex items-center gap-1.5 sm:gap-2 rounded-xl border border-neutral-200/90 bg-white/90 hover:bg-white px-3 sm:px-4 py-1.5 sm:py-2 text-[11px] sm:text-xs font-semibold text-[#111111] shadow-2xs transition-all hover:-translate-y-0.5 whitespace-nowrap shrink-0"
          >
            <span>Track Payout</span>
            <ArrowRight className="h-3.5 w-3.5 text-[#FF3B00]" />
          </Link>
        </div>
      </header>

      {/* Main Content Container */}
      <main className="relative z-10 mx-auto w-full max-w-[1140px] px-4 sm:px-6 pt-6 pb-16">
        {resolvedCampaign && (
          <motion.div
            initial={prefersReducedMotion ? false : 'hidden'}
            animate="visible"
            variants={containerStaggerVariants}
            className="space-y-8"
          >
            {/* Hero Section (Inspired by Izanagi Centered Display Statement) */}
            <motion.div
              variants={itemFadeUpVariants}
              className="mx-auto max-w-2xl text-center space-y-4"
            >
              <div className="flex justify-center">
                <CampaignLogoCircle
                  logoDataUrl={resolvedCampaign.logoAsset?.dataUrl}
                  brand={resolvedCampaign.brand}
                  name={resolvedCampaign.name}
                  size="xl"
                />
              </div>

              <div className="inline-flex max-w-full flex-wrap items-center justify-center gap-1.5 sm:gap-2 rounded-full border border-black/[0.07] bg-white/85 backdrop-blur-md px-3.5 sm:px-4 py-1.5 text-[11px] font-semibold tracking-wide text-neutral-700 shadow-2xs text-center">
                <span>
                  {resolvedCampaign.category} · Instant UPI Cashback
                </span>
                <ArrowRight className="h-3 w-3 shrink-0 text-[#FF3B00]" />
              </div>

              <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-[#111111] leading-[1.1] text-balance">
                {resolvedCampaign.name}
              </h1>

              <p className="mx-auto max-w-xl text-xs sm:text-sm text-neutral-600 leading-relaxed">
                Enter your UPI ID below and complete{' '}
                <strong className="font-semibold text-[#111111]">
                  {friendlyPayableEventName}
                </strong>{' '}
                to receive{' '}
                <strong className="font-mono font-bold text-[#FF3B00]">
                  {formatINR(userRewardInr)}
                </strong>{' '}
                directly in your bank account.
              </p>
            </motion.div>

            {/* Floating Frosted-Glass Bento Window */}
            <motion.div
              variants={itemFadeUpVariants}
              className="izanagi-floating-frame rounded-[26px] sm:rounded-[36px] p-2 sm:p-4"
            >
              <div className="rounded-[20px] sm:rounded-[28px] bg-white/95 border border-black/[0.05] shadow-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12">
                {/* Left 5 Columns: Cashback Spotlight & 3-Step Journey Rail */}
                <div className="lg:col-span-5 min-w-0 bg-gradient-to-b from-[#FAF7F5] via-[#FFF9F5] to-[#FDF4F8] border-b lg:border-b-0 lg:border-r border-neutral-200/75 p-4 sm:p-7 lg:p-8 flex flex-col justify-between gap-6">
                  <div className="space-y-6">
                    {/* Offer & Short Link Header */}
                    <div className="flex items-center justify-between gap-3 text-xs text-neutral-500">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <CampaignLogoCircle
                          logoDataUrl={resolvedCampaign.logoAsset?.dataUrl}
                          brand={resolvedCampaign.name}
                          name={resolvedCampaign.name}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <span className="block font-semibold text-[#111111] truncate">
                            {resolvedCampaign.name}
                          </span>
                          <span className="font-mono text-[11px] text-neutral-500">
                            {displayOfferPath}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* UPI Cashback Reward Spotlight Card */}
                    <div className="rounded-2xl border border-[#FF3B00]/15 bg-white p-5 shadow-[0_14px_34px_-12px_rgba(255,59,0,0.14)] space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-neutral-500">
                          Your UPI Cashback Reward
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-[#059669]">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          Verified INR
                        </span>
                      </div>

                      <div className="flex items-baseline gap-1 font-display text-4xl sm:text-[42px] font-extrabold tracking-tight text-[#111111] tabular-nums">
                        <IndianRupee className="h-7 w-7 text-[#FF3B00] self-center" />
                        <span>{formatINR(userRewardInr).replace('₹', '')}</span>
                      </div>

                      <div className="pt-2 border-t border-neutral-100 flex items-center justify-between text-xs text-neutral-600">
                        <span>Payable Event</span>
                        <strong className="font-semibold text-[#111111]">
                          {friendlyPayableEventName}
                        </strong>
                      </div>
                    </div>

                    {/* Partner Referral Privacy Banner: Shows ONLY masked referrer name */}
                    {customReferralConfig && maskedReferrerDisplayName && (
                      <motion.div
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        whileHover={{ y: -1.5 }}
                        transition={{ duration: 0.18 }}
                        className="rounded-2xl border border-amber-300/70 bg-amber-50/90 p-4 space-y-1 text-xs"
                      >
                        <div className="flex items-center gap-1.5 text-amber-900 font-semibold">
                          <UserCheck className="h-4 w-4 text-[#FF3B00] shrink-0" />
                          <span>Partner Referral Active</span>
                        </div>
                        <p className="text-[11px] text-amber-800/90">
                          Referred by{' '}
                          <strong data-testid="masked-referrer-name">
                            {maskedReferrerDisplayName}
                          </strong>
                        </p>
                      </motion.div>
                    )}

                    {/* Step-by-Step Campaign Process & Custom Warning Notice */}
                    <CampaignProcessGuide
                      campaign={resolvedCampaign}
                      userPayoutInr={userRewardInr}
                      heading="How Your Cashback Works"
                    />
                  </div>

                  {/* Bottom Trust Footnote */}
                  <div className="pt-4 border-t border-neutral-200/70 flex items-center justify-between text-[11px] text-neutral-500">
                    <span className="inline-flex items-center gap-1.5">
                      <Lock className="h-3.5 w-3.5 text-emerald-600" />
                      NPCI VPA Format Protected
                    </span>
                    <span className="font-medium text-neutral-500">
                      Instant Event Verification
                    </span>
                  </div>
                </div>

                {/* Right 7 Columns: Interactive UPI & Template Form Surface */}
                <div className="lg:col-span-7 min-w-0 p-4 sm:p-7 lg:p-8 bg-white flex flex-col justify-start">
                  <AnimatePresence mode="wait">
                    {stealthDeepLinkToken ? (
                      <motion.div
                        key="redirect-confirmation"
                        initial={{ opacity: 0, scale: 0.98 }}
                        animate={{ opacity: 1, scale: 1 }}
                        exit={{ opacity: 0 }}
                        transition={{ duration: 0.25 }}
                        data-testid="advertiser-redirect-confirmation"
                        className="rounded-2xl border border-emerald-500/30 bg-emerald-50/70 p-6 space-y-5"
                      >
                        <div className="flex items-start gap-3.5">
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-600 text-white shadow-md">
                            <CheckCircle2 className="h-6 w-6" />
                          </div>
                          <div className="space-y-1">
                            <h2 className="font-display text-lg font-bold text-[#111111]">
                              Redirecting to Offer via Deep-Link...
                            </h2>
                            <p className="text-xs text-neutral-600 leading-relaxed">
                              Complete{' '}
                              <strong className="text-[#111111]">
                                {friendlyPayableEventName}
                              </strong>{' '}
                              on the destination page. Once tracked,{' '}
                              <strong className="font-mono font-bold text-emerald-700">
                                {formatINR(userRewardInr)}
                              </strong>{' '}
                              will be credited to your UPI ID.
                            </p>
                          </div>
                        </div>

                        <div className="rounded-xl border border-neutral-200 bg-white p-4 space-y-2 font-mono text-xs">
                          <div className="flex items-center justify-between text-neutral-500">
                            <span>Your Payout UPI ID:</span>
                            <strong className="text-emerald-700">
                              {submittedClickId}
                            </strong>
                          </div>
                          <div className="flex items-center justify-between text-neutral-500">
                            <span>Payable Event:</span>
                            <strong className="text-[#FF3B00]">
                              {friendlyPayableEventName}
                            </strong>
                          </div>
                          {maskedReferrerDisplayName && (
                            <div className="flex items-center justify-between text-neutral-500">
                              <span>Referred by:</span>
                              <strong className="text-[#111111]">
                                {maskedReferrerDisplayName}
                              </strong>
                            </div>
                          )}
                          <div className="pt-2 border-t border-neutral-100 flex items-center justify-between text-[11px] text-neutral-500">
                            <span>Offer Redirect:</span>
                            <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                              <Lock className="h-3 w-3" />
                              Direct Redirect Active
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                          <motion.button
                            type="button"
                            whileHover={{ scale: 1.01, y: -1 }}
                            whileTap={{ scale: 0.985 }}
                            onClick={() =>
                              executeStealthDeepLinkRedirect(
                                stealthDeepLinkToken,
                                true
                              )
                            }
                            className="izanagi-primary-btn inline-flex flex-1 items-center justify-center gap-2.5 rounded-xl px-5 py-3.5 text-xs font-bold text-white cursor-pointer"
                          >
                            <span>Open Offer Page Now</span>
                            <ExternalLink className="h-4 w-4" />
                          </motion.button>
                        </div>
                      </motion.div>
                    ) : (
                      <motion.form
                        key="submission-form"
                        onSubmit={handleSubmitAndRedirect}
                        className="space-y-6"
                      >
                        <div className="border-b border-neutral-100 pb-4 flex items-center justify-between gap-2">
                          <div>
                            <h2 className="font-display text-xl font-bold tracking-tight text-[#111111]">
                              Claim Your Cashback Offer
                            </h2>
                            <p className="text-xs text-neutral-500 mt-0.5">
                              Fill in your payout UPI ID and required details to
                              proceed instantly.
                            </p>
                          </div>
                          <Award className="h-5 w-5 text-[#FF3B00] shrink-0" />
                        </div>

                        {/* Primary UPI ID Input Box (Maps to Click ID) */}
                        <div
                          className={`rounded-2xl border p-4 sm:p-5 transition-colors duration-150 space-y-3 ${
                            upiFocused
                              ? 'border-[#FF3B00] bg-[#FFFDFB] shadow-[0_0_0_4px_rgba(255,59,0,0.11)]'
                              : 'border-neutral-200/90 bg-[#FAF9F6] hover:border-neutral-300'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <Label
                              htmlFor="user-upi-id-input"
                              className="text-xs font-bold text-[#111111] flex items-center gap-1.5"
                            >
                              <Zap className="h-3.5 w-3.5 text-[#FF3B00]" />
                              <span>Your UPI ID (For Cashback Payout) *</span>
                            </Label>

                            {liveUpiValidation?.valid ? (
                              <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-emerald-600">
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Valid VPA
                              </span>
                            ) : (
                              <span className="text-[11px] font-medium text-neutral-400">
                                Instant UPI Payout
                              </span>
                            )}
                          </div>

                          <Input
                            id="user-upi-id-input"
                            data-testid="shortlink-upi-input"
                            type="text"
                            required
                            value={upiInput}
                            onFocus={() => setUpiFocused(true)}
                            onBlur={() => setUpiFocused(false)}
                            onChange={(e) => {
                              setUpiInput(e.target.value);
                              if (upiError) setUpiError(null);
                            }}
                            placeholder="e.g. yourname@okaxis or 9876543210@ybl"
                            className="h-12 rounded-xl bg-white border-neutral-200 font-mono text-sm font-medium text-[#111111] placeholder:text-neutral-400 focus-visible:ring-[#FF3B00]"
                          />

                          {/* One-Click Fast UPI Handle Chips */}
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            <span className="text-[11px] text-neutral-400 mr-1">
                              Quick tap handle:
                            </span>
                            {QUICK_UPI_HANDLES.map((handle) => (
                              <motion.button
                                key={handle}
                                type="button"
                                whileHover={{ y: -1, scale: 1.04 }}
                                whileTap={{ scale: 0.96 }}
                                transition={{ duration: 0.14 }}
                                onClick={() =>
                                  handleQuickApplyUpiHandle(handle)
                                }
                                className="rounded-lg border border-neutral-200/90 bg-white hover:border-[#FF3B00]/50 hover:text-[#FF3B00] px-2.5 py-1 font-mono text-[11px] font-medium text-neutral-600 transition-colors cursor-pointer"
                              >
                                {handle}
                              </motion.button>
                            ))}
                          </div>

                          {upiError && (
                            <motion.div
                              initial={{ opacity: 0, y: -4 }}
                              animate={{ opacity: 1, y: 0 }}
                              role="alert"
                              className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700"
                            >
                              <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
                              <span>{upiError}</span>
                            </motion.div>
                          )}
                        </div>

                        {/* Bound Template Intake Fields */}
                        {boundTemplate && boundTemplate.fields.length > 0 && (
                          <div className="space-y-4">
                            <div className="flex items-center justify-between">
                              <span className="text-xs font-bold text-[#111111]">
                                Participant Details ({boundTemplate.name})
                              </span>
                              <span className="font-mono text-[11px] text-neutral-400">
                                {boundTemplate.fields.length} required field(s)
                              </span>
                            </div>

                            <div className="grid grid-cols-1 gap-4">
                              {boundTemplate.fields.map(
                                (field: TemplateField) => {
                                  const fieldId = `tpl-field-${field.key}`;
                                  const currentVal = leadFormValues[field.key];
                                  const isFocused =
                                    focusedFieldKey === field.key;

                                  if (field.type === 'checkbox') {
                                    return (
                                      <label
                                        key={field.id}
                                        htmlFor={fieldId}
                                        className="flex items-start gap-3 rounded-xl border border-neutral-200/90 bg-[#FAF9F6] hover:bg-white p-3.5 text-xs text-[#111111] cursor-pointer transition-colors"
                                      >
                                        <Checkbox
                                          id={fieldId}
                                          checked={Boolean(currentVal)}
                                          onCheckedChange={(checked) =>
                                            setLeadFormValues((prev) => ({
                                              ...prev,
                                              [field.key]: Boolean(checked),
                                            }))
                                          }
                                        />
                                        <span className="leading-relaxed">
                                          {field.label || field.placeholder}
                                          {field.required && (
                                            <span className="text-[#FF3B00] ml-1">
                                              *
                                            </span>
                                          )}
                                        </span>
                                      </label>
                                    );
                                  }

                                  if (field.type === 'select') {
                                    const options =
                                      getSelectOptionsForTemplateField(field);
                                    return (
                                      <div
                                        key={field.id}
                                        className="space-y-1.5"
                                      >
                                        <Label
                                          htmlFor={fieldId}
                                          className="text-xs font-semibold text-[#111111]"
                                        >
                                          {field.label}
                                          {field.required && (
                                            <span className="text-[#FF3B00] ml-1">
                                              *
                                            </span>
                                          )}
                                        </Label>
                                        <ThemedSelect
                                          id={fieldId}
                                          value={String(currentVal || '')}
                                          onValueChange={(val) =>
                                            setLeadFormValues((prev) => ({
                                              ...prev,
                                              [field.key]: val,
                                            }))
                                          }
                                          options={options}
                                        />
                                      </div>
                                    );
                                  }

                                  return (
                                    <div
                                      key={field.id}
                                      className="space-y-1.5"
                                    >
                                      <Label
                                        htmlFor={fieldId}
                                        className={`text-xs font-semibold transition-colors ${
                                          isFocused
                                            ? 'text-[#FF3B00]'
                                            : 'text-[#111111]'
                                        }`}
                                      >
                                        {field.label}
                                        {field.required && (
                                          <span className="text-[#FF3B00] ml-1">
                                            *
                                          </span>
                                        )}
                                      </Label>
                                      <Input
                                        id={fieldId}
                                        type={
                                          field.type === 'number'
                                            ? 'number'
                                            : field.type === 'email'
                                              ? 'email'
                                              : 'text'
                                        }
                                        required={field.required}
                                        value={String(currentVal ?? '')}
                                        onFocus={() =>
                                          setFocusedFieldKey(field.key)
                                        }
                                        onBlur={() =>
                                          setFocusedFieldKey((prev) =>
                                            prev === field.key ? null : prev
                                          )
                                        }
                                        onChange={(e) =>
                                          setLeadFormValues((prev) => ({
                                            ...prev,
                                            [field.key]: e.target.value,
                                          }))
                                        }
                                        placeholder={field.placeholder}
                                        className={`h-11 rounded-xl bg-[#FAF9F6] focus:bg-white text-xs text-[#111111] placeholder:text-neutral-400 transition-all ${
                                          isFocused
                                            ? 'border-[#FF3B00] shadow-[0_0_0_3.5px_rgba(255,59,0,0.11)]'
                                            : 'border-neutral-200/90'
                                        }`}
                                      />
                                    </div>
                                  );
                                }
                              )}
                            </div>
                          </div>
                        )}

                        {leadFormErrors.length > 0 && (
                          <motion.div
                            initial={{ opacity: 0, y: -4 }}
                            animate={{ opacity: 1, y: 0 }}
                            role="alert"
                            className="rounded-xl border border-rose-200 bg-rose-50 p-3.5 space-y-1 text-xs text-rose-700"
                          >
                            {leadFormErrors.map((err, idx) => (
                              <div
                                key={idx}
                                className="flex items-center gap-2"
                              >
                                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                                <span>{err}</span>
                              </div>
                            ))}
                          </motion.div>
                        )}

                        {/* Signature Izanagi Glowing Vermilion-Orange Submit Button */}
                        <motion.button
                          type="submit"
                          data-testid="submit-and-redirect-btn"
                          disabled={isSubmitting}
                          whileHover={{ scale: 1.012, y: -1.5 }}
                          whileTap={{ scale: 0.985 }}
                          transition={{
                            duration: 0.16,
                            ease: [0.16, 1, 0.3, 1],
                          }}
                          className="izanagi-primary-btn w-full h-13 rounded-2xl px-6 text-white font-display font-bold text-sm flex items-center justify-between gap-3 cursor-pointer disabled:opacity-60"
                        >
                          <span className="truncate">
                            {isSubmitting
                              ? 'Redirecting Now...'
                              : 'Submit & Proceed'}
                          </span>
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/20 backdrop-blur-xs">
                            {isSubmitting ? (
                              <RefreshCw className="h-4 w-4 animate-spin" />
                            ) : (
                              <ArrowRight className="h-4 w-4" />
                            )}
                          </span>
                        </motion.button>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500 pt-1">
                          <span className="inline-flex items-center gap-1.5">
                            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                            Instant direct deep-link redirect
                          </span>
                          <Link
                            href={`/track/campaign?campaign_id=${encodeURIComponent(resolvedCampaign.id)}`}
                            className="font-semibold text-[#FF3B00] hover:underline"
                          >
                            Already completed? Check UPI Payout Status →
                          </Link>
                        </div>
                      </motion.form>
                    )}
                  </AnimatePresence>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </main>

      {/* Quiet Footer */}
      <footer className="relative z-10 mx-auto w-full max-w-[1140px] px-4 sm:px-8 py-5 border-t border-black/[0.05] flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-neutral-500">
        <div>CrosX · India&apos;s One Of The Best Trusted Campaign Platforms</div>
        <div className="flex items-center gap-4">
          <Link
            href="/track/campaign"
            className="hover:text-[#111111] transition-colors"
          >
            TrackerX
          </Link>
          <span>·</span>
          <Link
            href="/track/referral"
            className="hover:text-[#111111] transition-colors"
          >
            ReferralX
          </Link>
        </div>
      </footer>
    </div>
  );
}

