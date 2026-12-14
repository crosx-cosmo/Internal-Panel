'use client';

import React, { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import {
  motion,
  AnimatePresence,
  useReducedMotion,
  type Variants,
} from 'motion/react';
import {
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  IndianRupee,
  Copy,
  Sparkles,
  Users,
  Sliders,
  ArrowRight,
  ShieldCheck,
  RefreshCw,
  Zap,
} from 'lucide-react';
import { useCrosXStore } from '@/lib/store-context';
import {
  formatINR,
  roundPaise,
  validateAndNormalizeUpiId,
  resolveCampaignByShortCode,
  encodeCustomReferralShortCode,
  buildCampaignUrlSlug,
  getCampaignUnitPayoutInINR,
  getCampaignEffectiveReferralPayoutInINR,
  resolveCampaignEventDisplayName,
  formatMaskedPersonName,
  type CampaignRecord,
} from '@/lib/crosx-logic';
import type {
  CustomReferralShortLinkConfig,
  HydratedPublicCatalog,
} from '@/lib/public-catalog-types';
import { ThemedSelect } from '@/components/ui/themed-select';
import { Button, MotionActionButton } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { CampaignLogoCircle } from '@/components/shared/campaign-logo-circle';
import { CampaignProcessGuide } from '@/components/shared/campaign-process-guide';
import { toast } from 'sonner';

const LOCAL_REFERRAL_SHORT_LINKS_KEY = 'crosx_short_referral_links_v1';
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

export interface PartnerReferralGeneratorViewProps {
  shortCode: string;
  initialCatalog?: HydratedPublicCatalog;
}

export function PartnerReferralGeneratorView({
  shortCode: rawShortCode,
  initialCatalog,
}: PartnerReferralGeneratorViewProps) {
  const shortCode = (rawShortCode || '').trim().toLowerCase();
  const prefersReducedMotion = useReducedMotion();

  const { campaigns: storeCampaigns, settings } = useCrosXStore();
  const [serverCampaigns, setServerCampaigns] = useState<CampaignRecord[]>(
    () => initialCatalog?.campaigns ?? []
  );
  const [serverExchangeRates, setServerExchangeRates] = useState(
    () => initialCatalog?.exchangeRates ?? null
  );

  // Silent background refresh to keep catalog fresh without ever showing a loading screen
  useEffect(() => {
    let active = true;
    const qs = new URLSearchParams({
      event_type: 'universal_referral_tracker_open',
      short_code: shortCode,
    });
    fetch(`/api/tracker/context?${qs.toString()}`)
      .then((r) => r.json())
      .then((data) => {
        if (!active || !data?.ok) return;
        if (
          Array.isArray(data.publicCatalog?.campaigns) &&
          data.publicCatalog.campaigns.length > 0
        ) {
          setServerCampaigns(data.publicCatalog.campaigns);
          if (data.publicCatalog.exchangeRates) {
            setServerExchangeRates(data.publicCatalog.exchangeRates);
          }
          if (typeof window !== 'undefined') {
            try {
              const prevRaw = window.sessionStorage.getItem(
                'crosx_public_catalog_cache_v1'
              );
              const prev = prevRaw ? JSON.parse(prevRaw) : {};
              window.sessionStorage.setItem(
                'crosx_public_catalog_cache_v1',
                JSON.stringify({
                  ...prev,
                  campaigns: data.publicCatalog.campaigns,
                  templates:
                    data.publicCatalog.templates || prev.templates || [],
                  customReferralLinks:
                    data.publicCatalog.customReferralLinks ||
                    prev.customReferralLinks ||
                    {},
                  ts: Date.now(),
                })
              );
            } catch {
              // Ignore storage quota errors
            }
          }
        }
      })
      .catch(() => {
        // Fallback to SSR/store campaigns
      });
    return () => {
      active = false;
    };
  }, [shortCode]);

  const effectiveExchangeRates = serverExchangeRates || settings.exchangeRates;

  const effectiveCampaigns = useMemo(() => {
    const merged = new Map<string, CampaignRecord>();
    for (const c of storeCampaigns) merged.set(c.id, c);
    for (const c of serverCampaigns) merged.set(c.id, c);
    return Array.from(merged.values());
  }, [storeCampaigns, serverCampaigns]);

  const promotableCampaigns = useMemo(() => {
    const activeList = effectiveCampaigns.filter((c) => c.status === 'active');
    return activeList.length > 0 ? activeList : effectiveCampaigns;
  }, [effectiveCampaigns]);

  const preselectedCampaign = useMemo(() => {
    const resolved = resolveCampaignByShortCode(shortCode, effectiveCampaigns);
    if (resolved) return resolved.campaign;
    return promotableCampaigns[0] || null;
  }, [shortCode, effectiveCampaigns, promotableCampaigns]);

  const [selectedCampaignId, setSelectedCampaignId] = useState<string>(
    () => preselectedCampaign?.id || ''
  );

  useEffect(() => {
    if (preselectedCampaign && !selectedCampaignId) {
      setSelectedCampaignId(preselectedCampaign.id);
    }
  }, [preselectedCampaign, selectedCampaignId]);

  const selectedCampaign = useMemo(
    () =>
      effectiveCampaigns.find((c) => c.id === selectedCampaignId) ||
      preselectedCampaign ||
      null,
    [effectiveCampaigns, selectedCampaignId, preselectedCampaign]
  );

  // Default User Payout + Default Referral Payout = Total Customizable Pool
  const payoutPoolInfo = useMemo(() => {
    if (!selectedCampaign) {
      return {
        defaultUserInr: 400,
        defaultRefInr: 200,
        totalPoolInr: 600,
      };
    }
    const defaultUserInr = roundPaise(
      getCampaignUnitPayoutInINR(selectedCampaign, effectiveExchangeRates)
    );
    const refObj = getCampaignEffectiveReferralPayoutInINR(
      selectedCampaign,
      effectiveExchangeRates
    );
    const defaultRefInr = roundPaise(
      refObj.amountInr > 0
        ? refObj.amountInr
        : Math.max(50, Math.round(defaultUserInr * 0.25))
    );
    const totalPoolInr = roundPaise(defaultUserInr + defaultRefInr);
    return {
      defaultUserInr,
      defaultRefInr,
      totalPoolInr,
    };
  }, [selectedCampaign, effectiveExchangeRates]);

  const [referrerName, setReferrerName] = useState<string>('');
  const [referrerUpi, setReferrerUpi] = useState<string>('');
  const [userPayoutSplitInr, setUserPayoutSplitInr] = useState<number>(
    payoutPoolInfo.defaultUserInr
  );
  const [referrerPayoutSplitInr, setReferrerPayoutSplitInr] = useState<number>(
    payoutPoolInfo.defaultRefInr
  );
  const [formError, setFormError] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [generatedLinkConfig, setGeneratedLinkConfig] =
    useState<CustomReferralShortLinkConfig | null>(null);

  // Sync default split whenever campaign changes
  useEffect(() => {
    setUserPayoutSplitInr(payoutPoolInfo.defaultUserInr);
    setReferrerPayoutSplitInr(payoutPoolInfo.defaultRefInr);
    setGeneratedLinkConfig(null);
  }, [
    selectedCampaign?.id,
    payoutPoolInfo.defaultUserInr,
    payoutPoolInfo.defaultRefInr,
  ]);

  const handleUserSplitChange = (rawVal: number) => {
    const clampedUser = Math.max(
      0,
      Math.min(payoutPoolInfo.totalPoolInr, roundPaise(rawVal || 0))
    );
    setUserPayoutSplitInr(clampedUser);
    setReferrerPayoutSplitInr(
      roundPaise(payoutPoolInfo.totalPoolInr - clampedUser)
    );
  };

  const handleReferrerSplitChange = (rawVal: number) => {
    const clampedRef = Math.max(
      0,
      Math.min(payoutPoolInfo.totalPoolInr, roundPaise(rawVal || 0))
    );
    setReferrerPayoutSplitInr(clampedRef);
    setUserPayoutSplitInr(
      roundPaise(payoutPoolInfo.totalPoolInr - clampedRef)
    );
  };

  const handleQuickApplyUpiHandle = (handleSuffix: string) => {
    const clean = referrerUpi.trim();
    const baseName = clean.includes('@') ? clean.split('@')[0] : clean;
    if (!baseName) {
      setReferrerUpi(`partner${handleSuffix}`);
      return;
    }
    setReferrerUpi(`${baseName}${handleSuffix}`);
    setFormError(null);
  };

  const handleGenerateShortReferralLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCampaign) return;
    setFormError(null);

    const upiCheck = validateAndNormalizeUpiId(referrerUpi);
    if (!upiCheck.valid) {
      setFormError(
        upiCheck.error ||
          'Please enter a valid Referrer UPI ID (e.g., partner@okaxis) where you want to receive referral commissions.'
      );
      return;
    }

    if (
      roundPaise(userPayoutSplitInr + referrerPayoutSplitInr) >
      roundPaise(payoutPoolInfo.totalPoolInr + 0.01)
    ) {
      setFormError(
        `Combined User + Referrer payout cannot exceed total pool of ${formatINR(
          payoutPoolInfo.totalPoolInr
        )}.`
      );
      return;
    }

    setIsGenerating(true);

    const localShortCode = encodeCustomReferralShortCode({
      campaignId: selectedCampaign.id,
      referrerUpi: upiCheck.normalizedUpi,
      userPayoutInr: userPayoutSplitInr,
      referrerPayoutInr: referrerPayoutSplitInr,
    });

    const cleanReferrerName =
      referrerName.trim() || upiCheck.normalizedUpi.split('@')[0];

    const fallbackConfig: CustomReferralShortLinkConfig = {
      shortCode: localShortCode,
      referralId: localShortCode,
      campaignId: selectedCampaign.id,
      offerId: selectedCampaign.offerId,
      referrerName: cleanReferrerName,
      maskedReferrerName: formatMaskedPersonName(cleanReferrerName),
      referrerUpi: upiCheck.normalizedUpi,
      maskedReferrerUpi: upiCheck.maskedUpi,
      userPayoutInr: userPayoutSplitInr,
      referrerPayoutInr: referrerPayoutSplitInr,
      createdAt: new Date().toISOString(),
    };

    try {
      const res = await fetch('/api/tracker/context', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'create_referral_short_link',
          campaignId: selectedCampaign.id,
          offerId: selectedCampaign.offerId,
          upiId: upiCheck.normalizedUpi,
          referrerName: cleanReferrerName,
          userPayoutInr: userPayoutSplitInr,
          referrerPayoutInr: referrerPayoutSplitInr,
        }),
      });
      const data = await res.json();
      const resolvedConfig: CustomReferralShortLinkConfig =
        data?.ok && data.referralConfig ? data.referralConfig : fallbackConfig;

      if (typeof window !== 'undefined') {
        try {
          const existingRaw = window.localStorage.getItem(
            LOCAL_REFERRAL_SHORT_LINKS_KEY
          );
          const existingMap = existingRaw
            ? (JSON.parse(existingRaw) as Record<
                string,
                CustomReferralShortLinkConfig
              >)
            : {};
          existingMap[resolvedConfig.shortCode] = resolvedConfig;
          window.localStorage.setItem(
            LOCAL_REFERRAL_SHORT_LINKS_KEY,
            JSON.stringify(existingMap)
          );
        } catch {
          // Ignore storage error
        }
      }

      const activeSlug = buildCampaignUrlSlug(
        selectedCampaign,
        promotableCampaigns
      );

      setGeneratedLinkConfig(resolvedConfig);
      toast.success(
        `Generated Referral Link /${activeSlug}/Campaign?ref=${resolvedConfig.shortCode}`
      );
    } catch {
      if (typeof window !== 'undefined') {
        try {
          const existingRaw = window.localStorage.getItem(
            LOCAL_REFERRAL_SHORT_LINKS_KEY
          );
          const existingMap = existingRaw
            ? (JSON.parse(existingRaw) as Record<
                string,
                CustomReferralShortLinkConfig
              >)
            : {};
          existingMap[fallbackConfig.shortCode] = fallbackConfig;
          window.localStorage.setItem(
            LOCAL_REFERRAL_SHORT_LINKS_KEY,
            JSON.stringify(existingMap)
          );
        } catch {
          // Ignore
        }
      }
      const fallbackSlug = buildCampaignUrlSlug(
        selectedCampaign,
        promotableCampaigns
      );
      setGeneratedLinkConfig(fallbackConfig);
      toast.success(
        `Generated Referral Link /${fallbackSlug}/Campaign?ref=${fallbackConfig.shortCode}`
      );
    } finally {
      setIsGenerating(false);
    }
  };

  const currentOrigin =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : 'https://crosmo.crosx.in';

  const generatedCampaignSlug = useMemo(() => {
    if (!generatedLinkConfig) return '';
    const camp =
      promotableCampaigns.find((c) => c.id === generatedLinkConfig.campaignId) ||
      selectedCampaign;
    return camp
      ? buildCampaignUrlSlug(camp, promotableCampaigns)
      : 'Offer';
  }, [generatedLinkConfig, promotableCampaigns, selectedCampaign]);

  const generatedPrimaryPath = generatedLinkConfig
    ? `/${generatedCampaignSlug}/Campaign?ref=${generatedLinkConfig.shortCode}`
    : '';
  const generatedPrimaryShortUrl = generatedLinkConfig
    ? `${currentOrigin}${generatedPrimaryPath}`
    : '';
  const generatedAlternateGoUrl = generatedLinkConfig
    ? `${currentOrigin}/l/${generatedLinkConfig.shortCode}`
    : '';

  const campaignDropdownOptions = useMemo(
    () =>
      promotableCampaigns.map((c) => {
        const uPay = getCampaignUnitPayoutInINR(c, effectiveExchangeRates);
        const rPay = getCampaignEffectiveReferralPayoutInINR(
          c,
          effectiveExchangeRates
        ).amountInr;
        const pool = roundPaise(
          uPay + (rPay > 0 ? rPay : Math.max(50, Math.round(uPay * 0.25)))
        );
        return {
          value: c.id,
          label: `${c.name} — Total Pool ${formatINR(pool)}`,
        };
      }),
    [promotableCampaigns, effectiveExchangeRates]
  );

  const userSharePercent = useMemo(() => {
    if (payoutPoolInfo.totalPoolInr <= 0) return 50;
    return Math.round(
      (userPayoutSplitInr / payoutPoolInfo.totalPoolInr) * 100
    );
  }, [userPayoutSplitInr, payoutPoolInfo.totalPoolInr]);

  const friendlyPayableEvent = useMemo(
    () =>
      resolveCampaignEventDisplayName(
        selectedCampaign,
        selectedCampaign?.payableEventId
      ),
    [selectedCampaign]
  );

  return (
    <div className="izanagi-aurora-canvas min-h-screen text-[#111111] flex flex-col justify-between overflow-x-hidden selection:bg-[#FF3B00] selection:text-white">
      {/* Architectural Perspective Grid Overlay */}
      <div
        aria-hidden="true"
        className="izanagi-grid-overlay pointer-events-none fixed inset-0 z-0"
      />

      {/* 3-Zone Top Bar Contract */}
      <header className="relative z-20 mx-auto w-full max-w-[1220px] px-3.5 sm:px-8 pt-4 sm:pt-5 pb-3 flex items-center justify-between gap-2.5 sm:gap-6 lg:gap-8">
        <Link
          href="/track/referral"
          className="inline-flex items-center gap-2 sm:gap-2.5 font-display text-base sm:text-lg font-extrabold tracking-tight text-[#111111] whitespace-nowrap shrink-0"
        >
          <span className="flex h-9 w-9 items-center justify-center shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/assets/crosx-logo-transparent.png"
              alt="PartnerX"
              className="h-9 w-9 object-contain"
            />
          </span>
          <span>PartnerX</span>
        </Link>

        <nav
          aria-label="Partner studio navigation"
          className="hidden md:flex items-center gap-7 text-xs font-medium text-neutral-600"
        >
          <span className="whitespace-nowrap shrink-0">
            Custom Payout Split
          </span>
          <span className="whitespace-nowrap shrink-0">
            Campaign Name Links
          </span>
          <Link
            href="/track/referral"
            className="hover:text-[#111111] transition-colors whitespace-nowrap shrink-0"
          >
            ReferralX
          </Link>
          <Link
            href="/track/campaign"
            className="hover:text-[#111111] transition-colors whitespace-nowrap shrink-0"
          >
            TrackerX
          </Link>
        </nav>

        <div className="flex items-center shrink-0">
          <Link
            href={
              selectedCampaign
                ? `/track/referral?campaign_id=${encodeURIComponent(selectedCampaign.id)}`
                : '/track/referral'
            }
            className="inline-flex items-center gap-1.5 sm:gap-2 rounded-xl border border-neutral-200/90 bg-white/90 hover:bg-white px-3 sm:px-4 py-1.5 sm:py-2 text-[11px] sm:text-xs font-semibold text-[#111111] shadow-2xs transition-all hover:-translate-y-0.5 whitespace-nowrap shrink-0"
          >
            <span>ReferralX</span>
            <ArrowRight className="h-3.5 w-3.5 text-[#FF3B00]" />
          </Link>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 mx-auto w-full max-w-[1140px] px-4 sm:px-6 pt-6 pb-16">
        <motion.div
          initial={prefersReducedMotion ? false : 'hidden'}
          animate="visible"
          variants={containerStaggerVariants}
          className="space-y-8"
        >
          {/* Centered Display Hero Statement */}
          <motion.div
            variants={itemFadeUpVariants}
            className="mx-auto max-w-2xl text-center space-y-4"
          >
            {selectedCampaign && (
              <div className="flex justify-center">
                <CampaignLogoCircle
                  logoDataUrl={selectedCampaign.logoAsset?.dataUrl}
                  brand={selectedCampaign.brand}
                  name={selectedCampaign.name}
                  size="xl"
                />
              </div>
            )}

            <div className="inline-flex max-w-full flex-wrap items-center justify-center gap-1.5 sm:gap-2 rounded-full border border-black/[0.07] bg-white/85 backdrop-blur-md px-3.5 sm:px-4 py-1.5 text-[11px] font-semibold tracking-wide text-neutral-700 shadow-2xs text-center">
              <span>PARTNERX · CUSTOM REFERRAL LINK GENERATOR</span>
              <ArrowRight className="h-3 w-3 shrink-0 text-[#FF3B00]" />
            </div>

            <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-[#111111] leading-[1.1] text-balance">
              Customize your payout split &amp; launch your referral link!
            </h1>

            <p className="mx-auto max-w-xl text-xs sm:text-sm text-neutral-600 leading-relaxed">
              Select a campaign to promote, balance how much cashback your
              audience gets versus your commission from the{' '}
              <strong className="font-mono font-bold text-[#FF3B00]">
                {formatINR(payoutPoolInfo.totalPoolInr)}
              </strong>{' '}
              total reward pool, and share your clean campaign URL.
            </p>
          </motion.div>

          {/* Floating Frosted-Glass Bento Window */}
          <motion.div
            variants={itemFadeUpVariants}
            className="izanagi-floating-frame rounded-[26px] sm:rounded-[36px] p-2 sm:p-4"
          >
            <div className="rounded-[20px] sm:rounded-[28px] bg-white/95 border border-black/[0.05] shadow-xl overflow-hidden grid grid-cols-1 lg:grid-cols-12">
              {/* Left 5 Columns: Live Payout Pool Split Visualizer */}
              <div className="lg:col-span-5 min-w-0 bg-gradient-to-b from-[#FAF7F5] via-[#FFF9F5] to-[#FDF4F8] border-b lg:border-b-0 lg:border-r border-neutral-200/75 p-4 sm:p-7 lg:p-8 flex flex-col justify-between gap-6">
                <div className="space-y-6">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-neutral-500">
                    <span className="font-semibold text-[#111111]">
                      Total Reward Pool
                    </span>
                    <span className="font-mono font-bold text-[#FF3B00]">
                      {formatINR(payoutPoolInfo.totalPoolInr)} / Conversion
                    </span>
                  </div>

                  {/* Dual Split Breakdown Cards */}
                  <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                    <motion.div
                      whileHover={{ y: -2 }}
                      transition={{ duration: 0.16 }}
                      className="min-w-0 rounded-2xl border border-emerald-500/25 bg-white p-3.5 sm:p-4 shadow-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-neutral-500">
                        <span>User Cashback</span>
                        <span className="font-mono text-[10px] font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded-md shrink-0">
                          {userSharePercent}%
                        </span>
                      </div>
                      <div className="font-display text-xl sm:text-2xl font-extrabold text-emerald-600 tabular-nums">
                        {formatINR(userPayoutSplitInr)}
                      </div>
                      <span className="text-[10px] text-neutral-400 block">
                        Shown on Offer Form
                      </span>
                    </motion.div>

                    <motion.div
                      whileHover={{ y: -2 }}
                      transition={{ duration: 0.16 }}
                      className="min-w-0 rounded-2xl border border-[#FF3B00]/25 bg-white p-3.5 sm:p-4 shadow-xs space-y-1"
                    >
                      <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-neutral-500">
                        <span>Commission</span>
                        <span className="font-mono text-[10px] font-bold text-[#FF3B00] bg-[#FFF1EB] px-1.5 py-0.5 rounded-md shrink-0">
                          {100 - userSharePercent}%
                        </span>
                      </div>
                      <div className="font-display text-xl sm:text-2xl font-extrabold text-[#FF3B00] tabular-nums">
                        {formatINR(referrerPayoutSplitInr)}
                      </div>
                      <span className="text-[10px] text-neutral-400 block">
                        Credited to Your UPI
                      </span>
                    </motion.div>
                  </div>

                  {/* Animated Visual Split Bar */}
                  <div className="space-y-2">
                    <div className="h-3 w-full rounded-full bg-neutral-200/80 overflow-hidden flex p-0.5 gap-0.5">
                      <motion.div
                        layout
                        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                        style={{ width: `${userSharePercent}%` }}
                        className="h-full rounded-l-full bg-emerald-500"
                      />
                      <motion.div
                        layout
                        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                        style={{ width: `${100 - userSharePercent}%` }}
                        className="h-full rounded-r-full bg-[#FF3B00]"
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-neutral-500">
                      <span>Audience Offer Incentive</span>
                      <span>Partner Margin</span>
                    </div>
                  </div>

                  {/* Quick Preset Split Ratios */}
                  <div className="space-y-2">
                    <span className="text-xs font-bold text-[#111111]">
                      Quick Split Presets
                    </span>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {[
                        { label: '70% User / 30% You', ratio: 0.7 },
                        { label: '50% / 50% Equal', ratio: 0.5 },
                        { label: '35% User / 65% You', ratio: 0.35 },
                      ].map((preset) => (
                        <motion.button
                          key={preset.label}
                          type="button"
                          whileHover={{ y: -1.5, scale: 1.02 }}
                          whileTap={{ scale: 0.97 }}
                          transition={{ duration: 0.14 }}
                          onClick={() =>
                            handleUserSplitChange(
                              Math.round(
                                payoutPoolInfo.totalPoolInr * preset.ratio
                              )
                            )
                          }
                          className="rounded-xl border border-neutral-200/90 bg-white hover:border-[#FF3B00] px-2.5 py-2 text-[11px] font-semibold text-neutral-700 hover:text-[#FF3B00] transition-colors cursor-pointer"
                        >
                          {preset.label}
                        </motion.button>
                      ))}
                    </div>
                  </div>

                  {selectedCampaign && (
                    <div className="rounded-2xl border border-neutral-200/80 bg-white/85 p-4 space-y-3 text-xs">
                      <div className="flex items-center gap-3 pb-2.5 border-b border-neutral-100">
                        <CampaignLogoCircle
                          logoDataUrl={selectedCampaign.logoAsset?.dataUrl}
                          brand={selectedCampaign.brand}
                          name={selectedCampaign.name}
                          size="sm"
                        />
                        <div className="min-w-0">
                          <div className="font-semibold text-[#111111] truncate">
                            {selectedCampaign.name}
                          </div>
                          <div className="text-[11px] text-neutral-500 truncate">
                            {selectedCampaign.category}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-neutral-500">
                          Qualifying Event
                        </span>
                        <strong className="font-semibold text-[#111111]">
                          {friendlyPayableEvent}
                        </strong>
                      </div>
                    </div>
                  )}

                  {selectedCampaign && (
                    <CampaignProcessGuide
                      campaign={selectedCampaign}
                      userPayoutInr={userPayoutSplitInr}
                      heading="Step-by-Step Process & Rules"
                      compact
                    />
                  )}
                </div>

                <div className="pt-4 border-t border-neutral-200/70 flex items-center justify-between text-[11px] text-neutral-500">
                  <span className="inline-flex items-center gap-1.5">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                    Verified Partner Event Tracking
                  </span>
                  <span className="font-medium text-neutral-500">
                    Instant UPI Settlement
                  </span>
                </div>
              </div>

              {/* Right 7 Columns: Generator Configuration Form */}
              <div className="lg:col-span-7 min-w-0 p-4 sm:p-7 lg:p-8 bg-white flex flex-col justify-start">
                <form
                  onSubmit={handleGenerateShortReferralLink}
                  className="space-y-5"
                >
                  {/* Step 1: Select Campaign Dropdown */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label
                        htmlFor="referral-campaign-select"
                        className="text-xs font-bold text-[#111111] flex items-center gap-1.5"
                      >
                        <Sparkles className="h-3.5 w-3.5 text-[#FF3B00]" />
                        <span>01. Select Campaign to Promote</span>
                      </Label>
                    </div>

                    <ThemedSelect
                      id="referral-campaign-select"
                      value={selectedCampaign?.id || ''}
                      onValueChange={(val) => setSelectedCampaignId(val)}
                      options={campaignDropdownOptions}
                    />
                  </div>

                  {/* Step 2: Customize Payout Split Inputs */}
                  <div className="rounded-2xl border border-neutral-200/90 bg-[#FAF9F6] p-4 sm:p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-[#111111] flex items-center gap-1.5">
                        <Sliders className="h-3.5 w-3.5 text-[#FF3B00]" />
                        <span>02. Fine-Tune Payout Split (₹)</span>
                      </span>
                      <span className="font-mono text-[11px] font-semibold text-emerald-700">
                        Pool: {formatINR(payoutPoolInfo.totalPoolInr)}
                      </span>
                    </div>

                    <input
                      type="range"
                      aria-label="Customize User Payout vs Referrer Payout Split"
                      min={0}
                      max={payoutPoolInfo.totalPoolInr}
                      step={5}
                      value={userPayoutSplitInr}
                      onChange={(e) =>
                        handleUserSplitChange(Number(e.target.value))
                      }
                      className="w-full accent-[#FF3B00] cursor-pointer"
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="rounded-xl border border-neutral-200 bg-white p-3 space-y-1.5">
                        <Label
                          htmlFor="split-user-payout"
                          className="text-[11px] font-semibold text-emerald-700 flex items-center justify-between gap-2 whitespace-nowrap"
                        >
                          <span>User Cashback (₹)</span>
                          <span className="text-[10px] text-emerald-600/80">
                            User Reward
                          </span>
                        </Label>
                        <div className="relative">
                          <IndianRupee className="h-3.5 w-3.5 text-emerald-600 absolute left-3 top-1/2 -translate-y-1/2" />
                          <Input
                            id="split-user-payout"
                            type="number"
                            min={0}
                            max={payoutPoolInfo.totalPoolInr}
                            step="1"
                            value={userPayoutSplitInr}
                            onChange={(e) =>
                              handleUserSplitChange(Number(e.target.value))
                            }
                            className="h-10 pl-8 rounded-lg bg-[#FAF9F6] border-neutral-200 font-mono text-sm font-bold text-emerald-700 tabular-nums"
                          />
                        </div>
                      </div>

                      <div className="rounded-xl border border-neutral-200 bg-white p-3 space-y-1.5">
                        <Label
                          htmlFor="split-referrer-payout"
                          className="text-[11px] font-semibold text-[#FF3B00] flex items-center justify-between gap-2 whitespace-nowrap"
                        >
                          <span>Your Commission (₹)</span>
                          <span className="text-[10px] text-[#FF3B00]/80">
                            Partner Share
                          </span>
                        </Label>
                        <div className="relative">
                          <IndianRupee className="h-3.5 w-3.5 text-[#FF3B00] absolute left-3 top-1/2 -translate-y-1/2" />
                          <Input
                            id="split-referrer-payout"
                            type="number"
                            min={0}
                            max={payoutPoolInfo.totalPoolInr}
                            step="1"
                            value={referrerPayoutSplitInr}
                            onChange={(e) =>
                              handleReferrerSplitChange(Number(e.target.value))
                            }
                            className="h-10 pl-8 rounded-lg bg-[#FAF9F6] border-neutral-200 font-mono text-sm font-bold text-[#FF3B00] tabular-nums"
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Step 3: Referrer UPI ID & Name */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div className="space-y-1.5">
                      <Label
                        htmlFor="referrer-upi-input"
                        className="text-xs font-bold text-[#111111] flex items-center gap-1"
                      >
                        <Zap className="h-3.5 w-3.5 text-[#FF3B00]" />
                        <span>03. Your Referrer UPI ID *</span>
                      </Label>
                      <Input
                        id="referrer-upi-input"
                        data-testid="referrer-upi-input"
                        type="text"
                        required
                        value={referrerUpi}
                        onChange={(e) => {
                          setReferrerUpi(e.target.value);
                          if (formError) setFormError(null);
                        }}
                        placeholder="e.g. influencer@okaxis"
                        className="h-11 rounded-xl bg-[#FAF9F6] focus:bg-white border-neutral-200 font-mono text-xs text-[#111111]"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label
                        htmlFor="referrer-name-input"
                        className="text-xs font-bold text-[#111111]"
                      >
                        Your Display Name / Channel
                      </Label>
                      <Input
                        id="referrer-name-input"
                        type="text"
                        value={referrerName}
                        onChange={(e) => setReferrerName(e.target.value)}
                        placeholder="e.g. Rahul Tech Official"
                        className="h-11 rounded-xl bg-[#FAF9F6] focus:bg-white border-neutral-200 text-xs text-[#111111]"
                      />
                    </div>
                  </div>

                  {/* Fast Tap UPI Handles */}
                  <div className="flex flex-wrap items-center gap-1.5">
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
                        onClick={() => handleQuickApplyUpiHandle(handle)}
                        className="rounded-lg border border-neutral-200/90 bg-white hover:border-[#FF3B00]/50 hover:text-[#FF3B00] px-2.5 py-1 font-mono text-[11px] font-medium text-neutral-600 transition-colors cursor-pointer"
                      >
                        {handle}
                      </motion.button>
                    ))}
                  </div>

                  {formError && (
                    <div
                      role="alert"
                      className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700"
                    >
                      <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
                      <span>{formError}</span>
                    </div>
                  )}

                  {/* Signature Izanagi Glowing Vermilion-Orange CTA Button */}
                  <motion.button
                    type="submit"
                    data-testid="generate-referral-shortlink-btn"
                    disabled={isGenerating || !selectedCampaign}
                    whileHover={{ scale: 1.012, y: -1.5 }}
                    whileTap={{ scale: 0.985 }}
                    transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                    className="izanagi-primary-btn w-full h-13 rounded-2xl px-6 text-white font-display font-bold text-sm flex items-center justify-between gap-3 cursor-pointer disabled:opacity-60"
                  >
                    <span>
                      {isGenerating
                        ? 'Generating Custom Referral Link...'
                        : 'Generate Custom Referral Link'}
                    </span>
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-white/20 backdrop-blur-xs">
                      {isGenerating ? (
                        <RefreshCw className="h-4 w-4 animate-spin" />
                      ) : (
                        <ArrowRight className="h-4 w-4" />
                      )}
                    </span>
                  </motion.button>
                </form>

                {/* Generated Custom Referral Submission Link Output */}
                <AnimatePresence>
                  {generatedLinkConfig && (
                    <motion.div
                      initial={{ opacity: 0, y: 10 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 6 }}
                      transition={{ duration: 0.25 }}
                      data-testid="generated-referral-shortlink-card"
                      className="mt-6 rounded-2xl border border-emerald-500/35 bg-emerald-50/75 p-5 space-y-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0" />
                          <div>
                            <h2 className="font-display text-sm font-bold text-[#111111]">
                              Your Custom Referral Link is Live!
                            </h2>
                            <p className="text-[11px] text-neutral-600">
                              Share this link with your audience. Users receive{' '}
                              <strong className="text-emerald-700">
                                {formatINR(generatedLinkConfig.userPayoutInr)}
                              </strong>{' '}
                              cashback &amp; you earn{' '}
                              <strong className="text-[#FF3B00]">
                                {formatINR(
                                  generatedLinkConfig.referrerPayoutInr
                                )}
                              </strong>{' '}
                              credited directly to your verified UPI.
                            </p>
                          </div>
                        </div>
                      </div>

                      <div className="space-y-2.5">
                        <div className="rounded-xl border border-neutral-200 bg-white p-3 flex flex-wrap items-center justify-between gap-2">
                          <div className="space-y-0.5 min-w-0">
                            <span className="block text-[10px] font-semibold uppercase tracking-wider text-emerald-700">
                              Primary Branded Referral Link (/{generatedCampaignSlug}/Campaign)
                            </span>
                            <div
                              data-testid="generated-short-url-text"
                              className="font-mono text-xs sm:text-sm font-bold text-[#111111] truncate"
                            >
                              {generatedPrimaryShortUrl}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              onClick={() => {
                                navigator.clipboard?.writeText(
                                  generatedPrimaryShortUrl
                                );
                                toast.success(
                                  'Copied referral campaign link!'
                                );
                              }}
                              className="h-8 px-3 text-xs bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg"
                            >
                              <Copy className="h-3.5 w-3.5" />
                              <span>Copy Link</span>
                            </Button>
                            <Link
                              href={generatedPrimaryPath}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-neutral-200 bg-neutral-50 px-3 text-xs font-semibold text-[#111111] hover:bg-neutral-100"
                            >
                              <span>Open Form</span>
                              <ExternalLink className="h-3 w-3" />
                            </Link>
                          </div>
                        </div>

                        <div className="rounded-xl border border-neutral-200/80 bg-white/80 p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <div className="font-mono text-[11px] text-neutral-600 truncate">
                            Short Alias:{' '}
                            <strong className="text-[#111111]">
                              {generatedAlternateGoUrl}
                            </strong>
                          </div>
                          <MotionActionButton
                            type="button"
                            motionPreset="subtle"
                            onClick={() => {
                              navigator.clipboard?.writeText(
                                generatedAlternateGoUrl
                              );
                              toast.success('Copied short alias!');
                            }}
                            className="font-mono text-[11px] font-semibold text-[#FF3B00] hover:underline cursor-pointer"
                          >
                            Copy Short Alias
                          </MotionActionButton>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </div>
          </motion.div>
        </motion.div>
      </main>

      {/* Quiet Footer */}
      <footer className="relative z-10 mx-auto w-full max-w-[1140px] px-4 sm:px-8 py-5 border-t border-black/[0.05] flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-neutral-500">
        <div>
          PartnerX · Instant UPI Rewards &amp; Verified Event Tracking
        </div>
        <div className="flex items-center gap-4">
          <Link
            href="/track/referral"
            className="hover:text-[#111111] transition-colors inline-flex items-center gap-1"
          >
            <Users className="h-3.5 w-3.5 text-[#FF3B00]" />
            <span>Open ReferralX</span>
          </Link>
        </div>
      </footer>
    </div>
  );
}
