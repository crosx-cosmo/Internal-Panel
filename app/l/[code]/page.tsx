'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useParams } from 'next/navigation';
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
  Sparkles,
  UserCheck,
  RefreshCw,
  Zap,
  Award,
} from 'lucide-react';
import { useCrosXStore } from '@/lib/store-context';
import {
  formatINR,
  validateAndNormalizeUpiId,
  resolveCampaignByShortCode,
  buildAdvertiserRedirectUrl,
  encodeStealthDeepLinkPayload,
  decodeStealthDeepLinkPayload,
  buildAndroidIntentDeepLinkUrl,
  getCampaignUnitPayoutInINR,
  validateTemplatePreviewSubmission,
  getSelectOptionsForTemplateField,
  resolveCampaignEventDisplayName,
  type CampaignRecord,
} from '@/lib/crosx-logic';
import type { TemplateRecord, TemplateField } from '@/lib/mock-data';
import type { CustomReferralShortLinkConfig } from '@/app/api/tracker/context/route';
import { Input, Label } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/controls';
import { ThemedSelect } from '@/components/ui/themed-select';
import { toast } from 'sonner';

const LOCAL_REFERRAL_SHORT_LINKS_KEY = 'crosx_short_referral_links_v1';

const QUICK_UPI_HANDLES = ['@ybl', '@okaxis', '@okicici', '@paytm', '@okhdfcbank'];

const containerStaggerVariants: Variants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      delayChildren: 0.05,
      staggerChildren: 0.06,
    },
  },
};

const itemFadeUpVariants: Variants = {
  hidden: { opacity: 0, y: 14 },
  visible: {
    opacity: 1,
    y: 0,
    transition: {
      duration: 0.38,
      ease: [0.16, 1, 0.3, 1],
    },
  },
};

export default function ShortCampaignSubmissionPage() {
  const params = useParams<{ code: string }>();
  const shortCode = (params?.code || '').trim().toLowerCase();
  const prefersReducedMotion = useReducedMotion();

  const {
    campaigns: storeCampaigns,
    templates: storeTemplates,
    settings,
    addSubmission,
    addReferral,
    recordTrackedClick,
  } = useCrosXStore();

  const [serverCampaigns, setServerCampaigns] = useState<CampaignRecord[]>([]);
  const [serverTemplates, setServerTemplates] = useState<TemplateRecord[]>([]);
  const [customReferralConfig, setCustomReferralConfig] =
    useState<CustomReferralShortLinkConfig | null>(null);
  const [clientIp, setClientIp] = useState<string>('103.21.244.14');
  const [clientOs, setClientOs] = useState<string>('Android 15');
  const [clientDevice, setClientDevice] = useState<
    'Mobile' | 'Desktop' | 'Tablet'
  >('Mobile');
  const [loadingCatalog, setLoadingCatalog] = useState<boolean>(true);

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
  const [submittedSubId, setSubmittedSubId] = useState<string | null>(null);

  const didInitFieldsRef = useRef<string | null>(null);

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
    const decodedUrl = decodeStealthDeepLinkPayload(encodedToken, shortCode);
    if (!decodedUrl) return;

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

  // Fetch server-side public catalog & custom referral short code resolution
  useEffect(() => {
    let active = true;
    setLoadingCatalog(true);
    const qs = new URLSearchParams({
      event_type: 'universal_campaign_tracker_open',
      short_code: shortCode,
    });

    fetch(`/api/tracker/context?${qs.toString()}`, { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => {
        if (!active || !data?.ok) return;
        if (data.clientContext) {
          setClientIp(data.clientContext.resolvedIp || '103.21.244.14');
          setClientOs(data.clientContext.os || 'Android 15');
          setClientDevice(data.clientContext.device || 'Mobile');
        }
        if (data.publicCatalog) {
          if (Array.isArray(data.publicCatalog.campaigns)) {
            setServerCampaigns(data.publicCatalog.campaigns);
          }
          if (Array.isArray(data.publicCatalog.templates)) {
            setServerTemplates(data.publicCatalog.templates);
          }
        }
        if (data.matchedCustomReferral) {
          setCustomReferralConfig(data.matchedCustomReferral);
        }
      })
      .catch(() => {
        // Fallback to store campaigns
      })
      .finally(() => {
        if (active) setLoadingCatalog(false);
      });

    return () => {
      active = false;
    };
  }, [shortCode]);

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
  }, [customReferralConfig, shortCode, effectiveCampaigns]);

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

  const userRewardInr = useMemo(() => {
    if (customReferralConfig && customReferralConfig.userPayoutInr > 0) {
      return customReferralConfig.userPayoutInr;
    }
    if (!resolvedCampaign) return 0;
    return getCampaignUnitPayoutInINR(resolvedCampaign, settings.exchangeRates);
  }, [customReferralConfig, resolvedCampaign, settings.exchangeRates]);

  const activeReferralId = useMemo(
    () => (customReferralConfig ? customReferralConfig.referralId : 'direct'),
    [customReferralConfig]
  );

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

    setIsSubmitting(true);

    // CRITICAL ATTRIBUTION MAPPING:
    // Click ID ({c} / click_id) = User's normalized UPI ID
    // Sub ID ({x} / sub_id) = Referral ID (or 'direct' if no referrer)
    const clickIdValue = upiCheck.normalizedUpi;
    const subIdValue = activeReferralId;

    const userDataPayload: Record<string, string | number | boolean> = {
      ...tplValidation.normalizedValues,
      upi_id: clickIdValue,
      short_code: shortCode,
      user_payout_inr: userRewardInr,
    };
    if (customReferralConfig) {
      userDataPayload.referral_id = customReferralConfig.referralId;
      userDataPayload.referrer_upi = customReferralConfig.referrerUpi;
      userDataPayload.referrer_payout_inr =
        customReferralConfig.referrerPayoutInr;
    }

    const userName =
      String(
        tplValidation.normalizedValues.full_name ||
          tplValidation.normalizedValues.name ||
          upiCheck.normalizedUpi.split('@')[0]
      ).trim() || 'Campaign User';

    const leadEmail =
      String(
        tplValidation.normalizedValues.work_email ||
          tplValidation.normalizedValues.email ||
          `${upiCheck.normalizedUpi.split('@')[0]}@upi-verified.in`
      ).trim();

    const destinationUrl = buildAdvertiserRedirectUrl(
      resolvedCampaign,
      clickIdValue,
      subIdValue
    );

    const fallbackLocalStealthToken = encodeStealthDeepLinkPayload(
      destinationUrl,
      shortCode
    );
    let issuedStealthToken = fallbackLocalStealthToken;

    try {
      recordTrackedClick({
        campaignId: resolvedCampaign.id,
        subId: subIdValue,
        source: customReferralConfig
          ? `referral_${customReferralConfig.referralId}`
          : `shortlink_${shortCode}`,
        os: clientOs,
        device: clientDevice,
        ipAddress: clientIp,
      });

      addSubmission({
        campaignId: resolvedCampaign.id,
        clickId: clickIdValue,
        subId: subIdValue,
        source: customReferralConfig
          ? `referral_${customReferralConfig.referralId}`
          : `shortlink_${shortCode}`,
        leadEmail,
        userData: userDataPayload,
        referralId: customReferralConfig
          ? customReferralConfig.referralId
          : null,
        os: clientOs,
        device: clientDevice,
        ipAddress: clientIp,
      });

      if (customReferralConfig) {
        addReferral({
          campaignId: resolvedCampaign.id,
          offerId: resolvedCampaign.offerId,
          campaignName: resolvedCampaign.name,
          referrerName: customReferralConfig.referrerName,
          referrerId: customReferralConfig.referralId,
          referrerEmail: `${customReferralConfig.referrerUpi.split('@')[0]}@partner.crosx.in`,
          referredUserName: userName,
          referredUserEmail: leadEmail,
          referredUpiHash: upiCheck.upiHash,
          sameUpiFlagged: false,
          linkedEventIdentifier:
            resolvedCampaign.conversionEvents[0]?.identifier ||
            resolvedCampaign.payableEventId ||
            'conversion_approved',
          attributionModel: 'first_referrer',
          conversionCompleted: false,
          payoutAmount: customReferralConfig.referrerPayoutInr,
          currency: 'INR',
          status: 'pending',
          notes: `Short Link /l/${shortCode} · Click ID (UPI): ${clickIdValue} · Sub ID (Ref): ${subIdValue} · Split: User ₹${userRewardInr} / Referrer ₹${customReferralConfig.referrerPayoutInr}`,
        });
      }

      const [, , stealthRes] = await Promise.allSettled([
        fetch('/api/backend/state', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'record_click',
            payload: {
              campaignId: resolvedCampaign.id,
              offerId: resolvedCampaign.offerId,
              clickId: clickIdValue,
              upiId: clickIdValue,
              subId: subIdValue,
              source: customReferralConfig
                ? `referral_${customReferralConfig.referralId}`
                : `shortlink_${shortCode}`,
            },
          }),
        }),
        fetch('/api/backend/state', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: 'submit_lead',
            payload: {
              campaignId: resolvedCampaign.id,
              templateId: boundTemplate?.id || resolvedCampaign.templateId,
              userName,
              leadEmail,
              upiId: clickIdValue,
              clickId: clickIdValue,
              subId: subIdValue,
              referralId: customReferralConfig
                ? customReferralConfig.referralId
                : null,
              userData: userDataPayload,
            },
          }),
        }),
        fetch('/api/tracker/context', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            mode: 'issue_stealth_deeplink',
            campaignId: resolvedCampaign.id,
            offerId: resolvedCampaign.offerId,
            upiId: clickIdValue,
            referralId: subIdValue,
            shortCode,
          }),
        }).then((r) => r.json()),
        ...(customReferralConfig
          ? [
              fetch('/api/backend/state', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  action: 'register_referral',
                  payload: {
                    campaignId: resolvedCampaign.id,
                    referrerUpi: customReferralConfig.referrerUpi,
                    referredUpi: clickIdValue,
                    referrerUser: customReferralConfig.referrerName,
                    referredUser: userName,
                    referredEmail: leadEmail,
                    referralCode: customReferralConfig.referralId,
                    userPayoutInr: userRewardInr,
                    referrerPayoutInr: customReferralConfig.referrerPayoutInr,
                  },
                }),
              }),
            ]
          : []),
      ]);

      if (
        stealthRes.status === 'fulfilled' &&
        stealthRes.value?.ok &&
        typeof stealthRes.value.stealthPayload === 'string'
      ) {
        issuedStealthToken = stealthRes.value.stealthPayload;
      }
    } catch {
      // Non-blocking: ensure user still redirects via local stealth deep-link payload
    }

    setSubmittedClickId(clickIdValue);
    setSubmittedSubId(subIdValue);
    setStealthDeepLinkToken(issuedStealthToken);
    setIsSubmitting(false);
    toast.success(
      'Stealth Deep-Link Tunnel Ready! Launching Advertiser Offer...'
    );

    setTimeout(() => {
      executeStealthDeepLinkRedirect(issuedStealthToken, false);
    }, 550);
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
              Short link{' '}
              <span className="font-mono font-semibold text-[#111111]">
                /l/{shortCode}
              </span>{' '}
              does not match an active campaign.
            </p>
            <Link
              href="/"
              className="izanagi-primary-btn inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-semibold text-white transition-transform hover:scale-[1.02]"
            >
              <span>Return to CrosX Panel</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="izanagi-aurora-canvas min-h-screen text-[#111111] flex flex-col justify-between overflow-x-hidden selection:bg-[#FF3B00] selection:text-white">
      {/* Subtle Architectural Perspective Grid Overlay */}
      <div
        aria-hidden="true"
        className="izanagi-grid-overlay pointer-events-none fixed inset-0 z-0"
      />

      {/* 3-Zone Top Bar Contract (Izanagi Minimalist Header) */}
      <header className="relative z-20 mx-auto w-full max-w-[1220px] px-4 sm:px-8 pt-5 pb-3 flex items-center justify-between gap-8">
        {/* Zone 1: Brand Wordmark */}
        <Link
          href="/track/campaign"
          className="inline-flex items-center gap-2.5 font-display text-lg font-extrabold tracking-tight text-[#111111] whitespace-nowrap shrink-0"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#FF4D12] to-[#E02800] text-white shadow-[0_6px_16px_-3px_rgba(255,59,0,0.45)]">
            <Sparkles className="h-4 w-4" />
          </span>
          <span>CrosX Rewards</span>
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
            Verified S2S Attribution
          </span>
          <Link
            href={
              resolvedCampaign
                ? `/track/campaign?campaign_id=${encodeURIComponent(resolvedCampaign.id)}`
                : '/track/campaign'
            }
            className="hover:text-[#111111] transition-colors whitespace-nowrap shrink-0"
          >
            Lead Status Tracker
          </Link>
          <Link
            href={
              resolvedCampaign
                ? `/track/referral?campaign_id=${encodeURIComponent(resolvedCampaign.id)}`
                : '/track/referral'
            }
            className="hover:text-[#111111] transition-colors whitespace-nowrap shrink-0"
          >
            Partner Referral Tracker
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
            className="inline-flex items-center gap-2 rounded-xl border border-neutral-200/90 bg-white/90 hover:bg-white px-4 py-2 text-xs font-semibold text-[#111111] shadow-2xs transition-all hover:-translate-y-0.5 whitespace-nowrap shrink-0"
          >
            <span>Track Payout Status</span>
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
              <div className="inline-flex items-center gap-2 rounded-full border border-black/[0.07] bg-white/85 backdrop-blur-md px-4 py-1.5 text-[11px] font-semibold tracking-wide text-neutral-700 shadow-2xs">
                <span>
                  {resolvedCampaign.brand} · {resolvedCampaign.category} · Offer{' '}
                  {resolvedCampaign.offerId || resolvedCampaign.id}
                </span>
                <ArrowRight className="h-3 w-3 text-[#FF3B00]" />
              </div>

              <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-[#111111] leading-[1.1] text-balance">
                {resolvedCampaign.name}
              </h1>

              <p className="mx-auto max-w-xl text-xs sm:text-sm text-neutral-600 leading-relaxed">
                Register your UPI ID below and complete{' '}
                <strong className="font-semibold text-[#111111]">
                  {friendlyPayableEventName}
                </strong>{' '}
                on {resolvedCampaign.brand} to receive{' '}
                <strong className="font-mono font-bold text-[#FF3B00]">
                  {formatINR(userRewardInr)}
                </strong>{' '}
                directly in your bank account.
              </p>
            </motion.div>

            {/* Floating Frosted-Glass Bento Window */}
            <motion.div
              variants={itemFadeUpVariants}
              className="izanagi-floating-frame rounded-[30px] sm:rounded-[36px] p-2.5 sm:p-4"
            >
              <div className="rounded-[24px] sm:rounded-[28px] bg-white/95 border border-black/[0.05] shadow-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12">
                {/* Left 5 Columns: Cashback Spotlight & 3-Step Journey Rail */}
                <div className="lg:col-span-5 bg-gradient-to-b from-[#FAF7F5] via-[#FFF9F5] to-[#FDF4F8] border-b lg:border-b-0 lg:border-r border-neutral-200/75 p-6 sm:p-8 flex flex-col justify-between gap-6">
                  <div className="space-y-6">
                    {/* Brand & Short Link Header */}
                    <div className="flex items-center justify-between gap-2 text-xs text-neutral-500">
                      <span className="font-semibold text-[#111111]">
                        {resolvedCampaign.brand} Official Offer
                      </span>
                      <span>·</span>
                      <span className="font-mono text-[11px] text-neutral-500">
                        /l/{shortCode}
                      </span>
                    </div>

                    {/* UPI Cashback Reward Spotlight Card */}
                    <motion.div
                      whileHover={{ y: -2, scale: 1.008 }}
                      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                      className="rounded-2xl border border-[#FF3B00]/15 bg-white p-5 shadow-[0_14px_34px_-12px_rgba(255,59,0,0.14)] space-y-3"
                    >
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
                    </motion.div>

                    {/* Influencer / Partner Referral Banner when opened via Referral Short Link */}
                    {customReferralConfig && (
                      <motion.div
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        whileHover={{ y: -1.5 }}
                        transition={{ duration: 0.18 }}
                        className="rounded-2xl border border-amber-300/70 bg-amber-50/90 p-4 space-y-1.5 text-xs"
                      >
                        <div className="flex items-center justify-between text-amber-900 font-semibold">
                          <span className="inline-flex items-center gap-1.5">
                            <UserCheck className="h-4 w-4 text-[#FF3B00]" />
                            Partner Referral Bonus Active
                          </span>
                          <span className="font-mono text-[11px]">
                            Sub ID: {customReferralConfig.referralId}
                          </span>
                        </div>
                        <p className="text-[11px] text-amber-800/90">
                          Invited by{' '}
                          <strong>{customReferralConfig.referrerName}</strong> (
                          <span className="font-mono">
                            {customReferralConfig.maskedReferrerUpi}
                          </span>
                          )
                        </p>
                      </motion.div>
                    )}

                    {/* 3-Step Cashback Progression Guide */}
                    <div className="space-y-3 pt-1">
                      <div className="text-xs font-bold text-[#111111]">
                        How Your Cashback Works
                      </div>

                      <div className="space-y-2.5 text-xs">
                        <motion.div
                          whileHover={{ x: 3 }}
                          transition={{ duration: 0.16 }}
                          className="flex items-start gap-3 rounded-xl bg-white/90 border border-neutral-200/70 p-3"
                        >
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#FF3B00] font-mono text-[11px] font-bold text-white">
                            01
                          </span>
                          <div>
                            <div className="font-semibold text-[#111111]">
                              Enter UPI ID &amp; Details
                            </div>
                            <p className="text-[11px] text-neutral-500 mt-0.5">
                              Your UPI ID is linked as your unique Click ID for
                              automatic payout tracking.
                            </p>
                          </div>
                        </motion.div>

                        <motion.div
                          whileHover={{ x: 3 }}
                          transition={{ duration: 0.16 }}
                          className="flex items-start gap-3 rounded-xl bg-white/75 border border-neutral-200/60 p-3"
                        >
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-neutral-900 font-mono text-[11px] font-bold text-white">
                            02
                          </span>
                          <div>
                            <div className="font-semibold text-[#111111]">
                              Complete {friendlyPayableEventName}
                            </div>
                            <p className="text-[11px] text-neutral-500 mt-0.5">
                              {resolvedCampaign.conversionCondition ||
                                `Finish ${friendlyPayableEventName} on ${resolvedCampaign.brand} after redirection.`}
                            </p>
                          </div>
                        </motion.div>

                        <motion.div
                          whileHover={{ x: 3 }}
                          transition={{ duration: 0.16 }}
                          className="flex items-start gap-3 rounded-xl bg-white/75 border border-neutral-200/60 p-3"
                        >
                          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-emerald-600 font-mono text-[11px] font-bold text-white">
                            03
                          </span>
                          <div>
                            <div className="font-semibold text-[#111111]">
                              Instant UPI Settlement
                            </div>
                            <p className="text-[11px] text-neutral-500 mt-0.5">
                              Track live milestone confirmation anytime on the
                              Lead Status Tracker.
                            </p>
                          </div>
                        </motion.div>
                      </div>
                    </div>
                  </div>

                  {/* Bottom Trust Footnote */}
                  <div className="pt-4 border-t border-neutral-200/70 flex items-center justify-between text-[11px] text-neutral-500">
                    <span className="inline-flex items-center gap-1.5">
                      <Lock className="h-3.5 w-3.5 text-emerald-600" />
                      NPCI VPA Format Protected
                    </span>
                    <span className="font-mono">
                      Sub ID: {activeReferralId}
                    </span>
                  </div>
                </div>

                {/* Right 7 Columns: Interactive UPI & Template Form Surface */}
                <div className="lg:col-span-7 p-6 sm:p-9 bg-white flex flex-col justify-center">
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
                              Details Registered! Launching{' '}
                              {resolvedCampaign.brand} via Stealth Deep-Link...
                            </h2>
                            <p className="text-xs text-neutral-600 leading-relaxed">
                              Complete{' '}
                              <strong className="text-[#111111]">
                                {friendlyPayableEventName}
                              </strong>{' '}
                              on the advertiser page. Once verified,{' '}
                              <strong className="font-mono font-bold text-emerald-700">
                                {formatINR(userRewardInr)}
                              </strong>{' '}
                              will be credited to your UPI ID.
                            </p>
                          </div>
                        </div>

                        <div className="rounded-xl border border-neutral-200 bg-white p-4 space-y-2 font-mono text-xs">
                          <div className="flex items-center justify-between text-neutral-500">
                            <span>Click ID (Your UPI ID):</span>
                            <strong className="text-emerald-700">
                              {submittedClickId}
                            </strong>
                          </div>
                          <div className="flex items-center justify-between text-neutral-500">
                            <span>Sub ID (Referral ID):</span>
                            <strong className="text-[#FF3B00]">
                              {submittedSubId}
                            </strong>
                          </div>
                          <div className="pt-2 border-t border-neutral-100 flex items-center justify-between text-[11px] text-neutral-500">
                            <span>Stealth Deep-Link Tunnel:</span>
                            <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">
                              <Lock className="h-3 w-3" />
                              Zero-Referrer Cloaked Hop Active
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
                                false
                              )
                            }
                            className="izanagi-primary-btn inline-flex flex-1 items-center justify-center gap-2.5 rounded-xl px-5 py-3.5 text-xs font-bold text-white cursor-pointer"
                          >
                            <span>
                              Continue to {resolvedCampaign.brand} Offer Now
                            </span>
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
                              Fill in your payout VPA and required details to
                              proceed to {resolvedCampaign.brand}.
                            </p>
                          </div>
                          <Award className="h-5 w-5 text-[#FF3B00] shrink-0" />
                        </div>

                        {/* Primary UPI ID Input Box (Maps to Click ID) */}
                        <motion.div
                          whileHover={{ y: -1 }}
                          transition={{ duration: 0.16 }}
                          className={`rounded-2xl border p-4 sm:p-5 transition-all duration-200 space-y-3 ${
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
                              <span className="font-mono text-[11px] font-medium text-neutral-400">
                                Click ID = UPI ID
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
                        </motion.div>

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
                                      <motion.label
                                        key={field.id}
                                        whileHover={{ y: -1 }}
                                        transition={{ duration: 0.14 }}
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
                                      </motion.label>
                                    );
                                  }

                                  if (field.type === 'select') {
                                    const options =
                                      getSelectOptionsForTemplateField(field);
                                    return (
                                      <motion.div
                                        key={field.id}
                                        whileHover={{ y: -1 }}
                                        transition={{ duration: 0.14 }}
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
                                      </motion.div>
                                    );
                                  }

                                  return (
                                    <motion.div
                                      key={field.id}
                                      whileHover={{ y: -1 }}
                                      transition={{ duration: 0.14 }}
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
                                    </motion.div>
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
                              ? 'Verifying & Redirecting to Advertiser Offer...'
                              : `Submit & Continue to ${resolvedCampaign.brand} Offer`}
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
                            Instant redirect to verified advertiser destination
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
        <div>CrosX Verified Cashback &amp; Attribution Network</div>
        <div className="flex items-center gap-4">
          <Link
            href="/track/campaign"
            className="hover:text-[#111111] transition-colors"
          >
            Campaign Tracker
          </Link>
          <span>·</span>
          <Link
            href="/track/referral"
            className="hover:text-[#111111] transition-colors"
          >
            Referral Tracker
          </Link>
        </div>
      </footer>
    </div>
  );
}
