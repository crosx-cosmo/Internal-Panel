'use client';

import React, { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import { motion, useReducedMotion, type Variants } from 'motion/react';
import {
  ShieldCheck,
  CheckCircle2,
  Clock,
  AlertTriangle,
  ArrowRight,
  Lock,
  Globe,
  Laptop,
  FileCheck2,
  Compass,
  Copy,
  RefreshCw,
  Eye,
  EyeOff,
  IndianRupee,
  Zap,
  UserCheck,
  Activity,
} from 'lucide-react';
import { useCrosXStore } from '@/lib/store-context';
import {
  formatINR,
  validateAndNormalizeUpiId,
  evaluateUniversalCampaignTracker,
  getCampaignUnitPayoutInINR,
  resolveCampaignEventDisplayName,
  type CampaignRecord,
  type TrackerTimelineMilestoneStatus,
} from '@/lib/crosx-logic';
import type { HydratedPublicCatalog } from '@/lib/public-catalog-types';
import { ThemedSelect } from '@/components/ui/themed-select';
import { MotionActionButton } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { CampaignLogoCircle } from '@/components/shared/campaign-logo-circle';
import { CampaignProcessGuide } from '@/components/shared/campaign-process-guide';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

interface ServerClientContext {
  resolvedIp: string;
  maskedIp: string;
  ipSource: string;
  trustedProxyActive: boolean;
  os: string;
  device: 'Desktop' | 'Mobile' | 'Tablet';
  browser: string;
  timestampUtc: string;
  privacyNotice: string;
}

export interface UserCampaignTrackerViewProps {
  initialCatalog: HydratedPublicCatalog;
  initialQuery: {
    offerId: string;
    campaignId: string;
    clickId: string;
    subId: string;
  };
}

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

function getTimelineStatusStyles(status: TrackerTimelineMilestoneStatus) {
  switch (status) {
    case 'completed':
      return {
        dot: 'border-emerald-500 bg-emerald-500 text-white shadow-[0_6px_14px_-4px_rgba(16,185,129,0.5)]',
        text: 'text-emerald-700',
        card: 'border-emerald-200/80 bg-emerald-50/45',
      };
    case 'current':
      return {
        dot: 'border-[#FF3B00] bg-[#FF3B00] text-white ring-4 ring-[#FF3B00]/15 shadow-[0_6px_14px_-4px_rgba(255,59,0,0.5)]',
        text: 'text-[#FF3B00]',
        card: 'border-[#FF3B00]/30 bg-[#FFF7F4]',
      };
    case 'failed':
      return {
        dot: 'border-rose-500 bg-rose-500 text-white',
        text: 'text-rose-700',
        card: 'border-rose-200 bg-rose-50/60',
      };
    case 'sandbox_mock':
      return {
        dot: 'border-amber-500 bg-amber-500 text-white',
        text: 'text-amber-700',
        card: 'border-amber-200 bg-amber-50/60',
      };
    default:
      return {
        dot: 'border-neutral-300 bg-neutral-100 text-neutral-500',
        text: 'text-neutral-500',
        card: 'border-neutral-200/80 bg-white',
      };
  }
}

export function UserCampaignTrackerView({
  initialCatalog,
  initialQuery,
}: UserCampaignTrackerViewProps) {
  const prefersReducedMotion = useReducedMotion();
  const {
    campaigns: storeCampaigns,
    submissions,
    conversions,
    payments,
    settings,
    recordUniversalTrackerOpen,
  } = useCrosXStore();
  const didRecordOpenRef = useRef(false);

  const [serverCampaigns, setServerCampaigns] = useState<CampaignRecord[]>(
    initialCatalog.campaigns || []
  );

  const effectiveExchangeRates =
    initialCatalog.exchangeRates || settings.exchangeRates;

  const campaigns = useMemo(() => {
    const merged = new Map<string, CampaignRecord>();
    for (const c of storeCampaigns) merged.set(c.id, c);
    for (const c of serverCampaigns) merged.set(c.id, c);
    return Array.from(merged.values());
  }, [storeCampaigns, serverCampaigns]);

  const urlOfferId = initialQuery.offerId || '';
  const urlCampaignId = initialQuery.campaignId || '';
  const urlClickId = initialQuery.clickId || '';
  const urlSubId = initialQuery.subId || '';

  const eligibleCampaigns = useMemo(
    () =>
      campaigns.filter(
        (c) =>
          c.status === 'active' ||
          c.id === urlCampaignId ||
          c.offerId === urlOfferId
      ),
    [campaigns, urlCampaignId, urlOfferId]
  );

  const initialCampaign = useMemo(() => {
    const target = (urlOfferId || urlCampaignId).trim().toLowerCase();
    if (target) {
      const found = campaigns.find(
        (c) =>
          c.offerId.toLowerCase() === target || c.id.toLowerCase() === target
      );
      if (found) return found;
    }
    return eligibleCampaigns[0] || campaigns[0] || null;
  }, [campaigns, eligibleCampaigns, urlOfferId, urlCampaignId]);

  const [selectedCampaignId, setSelectedCampaignId] = useState<string>(
    initialCampaign?.id || ''
  );
  const [upiInput, setUpiInput] = useState<string>('');
  const [submittedUpi, setSubmittedUpi] = useState<string>('');
  const [upiError, setUpiError] = useState<string | null>(null);
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [isVerifyingUpi, setIsVerifyingUpi] = useState<boolean>(false);
  const [urlSanitizedWarning, setUrlSanitizedWarning] = useState<boolean>(false);

  // Server-resolved IP & Device context (background refresh only, zero loading screen)
  const [clientContext, setClientContext] = useState<ServerClientContext | null>(
    null
  );
  const [showUnmaskedOwnIp, setShowUnmaskedOwnIp] = useState<boolean>(false);

  // Strip any accidental UPI/PII keys from the URL immediately
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const forbiddenKeys = ['upi', 'upi_id', 'vpa', 'email', 'phone'];
    let modified = false;
    for (const p of forbiddenKeys) {
      if (url.searchParams.has(p)) {
        url.searchParams.delete(p);
        modified = true;
      }
    }
    if (modified) {
      window.history.replaceState({}, '', url.pathname + url.search);
      setUrlSanitizedWarning(true);
    }
  }, []);

  const [serverEvaluation, setServerEvaluation] = useState<ReturnType<
    typeof evaluateUniversalCampaignTracker
  > | null>(null);

  // Sync selected campaign if initialCampaign resolves from server catalog or URL query
  useEffect(() => {
    if (initialCampaign?.id && !selectedCampaignId) {
      setSelectedCampaignId(initialCampaign.id);
    }
  }, [initialCampaign?.id, selectedCampaignId]);

  // Silent background refresh of client IP/device context & catalog freshness
  useEffect(() => {
    let active = true;

    const qs = new URLSearchParams({
      event_type: 'universal_campaign_tracker_open',
    });
    if (urlCampaignId) qs.set('campaign_id', urlCampaignId);
    if (urlOfferId) qs.set('offer_id', urlOfferId);

    fetch(`/api/tracker/context?${qs.toString()}`)
      .then((r) => r.json())
      .then((data) => {
        if (!active || !data?.ok) return;
        if (
          Array.isArray(data.publicCatalog?.campaigns) &&
          data.publicCatalog.campaigns.length > 0
        ) {
          setServerCampaigns(data.publicCatalog.campaigns);
        }
        if (data.clientContext) {
          setClientContext(data.clientContext);
          if (!didRecordOpenRef.current) {
            didRecordOpenRef.current = true;
            recordUniversalTrackerOpen({
              eventType: 'universal_campaign_tracker_open',
              ipAddress: data.clientContext.resolvedIp,
              visitorFingerprintOverride: data.visitorFingerprint,
              campaignId: urlCampaignId || initialCampaign?.id || null,
              offerId: urlOfferId || initialCampaign?.offerId || null,
              device: data.clientContext.device,
              os: data.clientContext.os,
            });
          }
        }
      })
      .catch(() => {
        if (active && !didRecordOpenRef.current) {
          didRecordOpenRef.current = true;
          recordUniversalTrackerOpen({
            eventType: 'universal_campaign_tracker_open',
            campaignId: urlCampaignId || initialCampaign?.id || null,
            offerId: urlOfferId || initialCampaign?.offerId || null,
          });
        }
      });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const selectedCampaign = useMemo(
    () =>
      campaigns.find(
        (c) =>
          c.id === selectedCampaignId || c.offerId === selectedCampaignId
      ) || null,
    [campaigns, selectedCampaignId]
  );

  const campaignOptions = useMemo(
    () =>
      campaigns
        .filter((c) => c.status === 'active' || c.id === selectedCampaignId)
        .map((c) => ({
          label: `${c.name} (${formatINR(getCampaignUnitPayoutInINR(c, effectiveExchangeRates))})`,
          value: c.id,
        })),
    [campaigns, selectedCampaignId, effectiveExchangeRates]
  );

  const localTrackerEvaluation = useMemo(() => {
    if (!submittedUpi || !selectedCampaign) return null;
    return evaluateUniversalCampaignTracker(
      {
        campaignIdOrOfferId: selectedCampaign.id,
        rawUpiId: submittedUpi,
        clickId: urlClickId && !urlClickId.includes('{') ? urlClickId : undefined,
        subId: urlSubId && !urlSubId.includes('{') ? urlSubId : undefined,
        sessionInitiatedAt: clientContext?.timestampUtc || new Date().toISOString(),
      },
      {
        campaigns,
        submissions,
        conversions,
        payments,
        rates: effectiveExchangeRates,
      }
    );
  }, [
    submittedUpi,
    selectedCampaign,
    urlClickId,
    urlSubId,
    clientContext?.timestampUtc,
    campaigns,
    submissions,
    conversions,
    payments,
    effectiveExchangeRates,
  ]);

  // Prefer live serverEvaluation when it matches the selected campaign and has persisted data
  const trackerEvaluation = useMemo(() => {
    if (!submittedUpi || !selectedCampaign) return null;
    if (
      serverEvaluation &&
      serverEvaluation.ok &&
      serverEvaluation.campaign?.id === selectedCampaign.id &&
      (serverEvaluation.hasPersistedSubmission ||
        !localTrackerEvaluation?.hasPersistedSubmission)
    ) {
      return serverEvaluation;
    }
    return localTrackerEvaluation;
  }, [submittedUpi, selectedCampaign, serverEvaluation, localTrackerEvaluation]);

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

  const handleUpiSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCampaign) {
      setUpiError('Please select a valid campaign first.');
      return;
    }

    const validation = validateAndNormalizeUpiId(upiInput);
    if (!validation.valid) {
      setUpiError(validation.error || 'Invalid UPI ID format.');
      return;
    }

    setUpiError(null);
    setIsVerifyingUpi(true);
    try {
      const res = await fetch('/api/tracker/context', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'campaign',
          campaignId: selectedCampaign.id,
          offerId: selectedCampaign.offerId,
          upiId: validation.normalizedUpi,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setUpiError(data.error || 'Could not validate UPI ID with TrackerX.');
        return;
      }

      setSessionToken(data.sessionToken);
      setSubmittedUpi(validation.normalizedUpi);
      if (data.serverEvaluation && data.serverEvaluation.ok) {
        setServerEvaluation(data.serverEvaluation);
      } else {
        setServerEvaluation(null);
      }
      if (data.clientContext) {
        setClientContext((prev) => ({
          ...(prev || data.clientContext),
          ...data.clientContext,
        }));
      }

      toast.success(
        `TrackerX live status loaded for ${validation.maskedUpi} on ${selectedCampaign.name}`
      );
    } catch {
      setUpiError('Network error while checking status. Please retry.');
    } finally {
      setIsVerifyingUpi(false);
    }
  };

  const configuredPayoutInr = selectedCampaign
    ? getCampaignUnitPayoutInINR(selectedCampaign, effectiveExchangeRates)
    : 0;

  return (
    <div className="izanagi-aurora-canvas min-h-screen text-[#111111] flex flex-col justify-between overflow-x-hidden selection:bg-[#FF3B00] selection:text-white">
      {/* Subtle Architectural Perspective Grid Overlay */}
      <div
        aria-hidden="true"
        className="izanagi-grid-overlay pointer-events-none fixed inset-0 z-0"
      />

      {/* 3-Zone Top Bar Contract */}
      <header className="relative z-20 mx-auto w-full max-w-[1220px] px-3.5 sm:px-8 pt-4 sm:pt-5 pb-3 flex items-center justify-between gap-2.5 sm:gap-6">
        <Link
          href="/track/campaign"
          className="inline-flex items-center gap-2 sm:gap-2.5 font-display text-base sm:text-lg font-extrabold tracking-tight text-[#111111] whitespace-nowrap shrink-0"
        >
          <span className="flex h-9 w-9 items-center justify-center shrink-0">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/assets/crosx-logo-transparent.png"
              alt="TrackerX"
              className="h-9 w-9 object-contain"
            />
          </span>
          <span>TrackerX</span>
        </Link>

        <nav
          aria-label="TrackerX navigation"
          className="hidden md:flex items-center gap-7 text-xs font-medium text-neutral-600"
        >
          <span className="whitespace-nowrap shrink-0 text-[#111111] font-semibold">
            TrackerX
          </span>
          <span className="whitespace-nowrap shrink-0">
            Live Event Verification
          </span>
          <span className="whitespace-nowrap shrink-0">
            INR Settlement Ledger
          </span>
        </nav>

        <div className="flex items-center shrink-0">
          <Link
            href={`/track/referral${selectedCampaign ? `?campaign_id=${encodeURIComponent(selectedCampaign.id)}` : ''}`}
            className="inline-flex items-center gap-1.5 sm:gap-2 rounded-xl border border-neutral-200/90 bg-white/90 hover:bg-white px-3 sm:px-4 py-1.5 sm:py-2 text-[11px] sm:text-xs font-semibold text-[#111111] shadow-2xs transition-all hover:-translate-y-0.5 whitespace-nowrap shrink-0"
          >
            <span>ReferralX</span>
            <ArrowRight className="h-3.5 w-3.5 text-[#FF3B00]" />
          </Link>
        </div>
      </header>

      {/* Main Content */}
      <main className="relative z-10 mx-auto w-full max-w-[1160px] px-4 sm:px-6 pt-5 pb-16">
        <motion.div
          initial={prefersReducedMotion ? false : 'hidden'}
          animate="visible"
          variants={containerStaggerVariants}
          className="space-y-8"
        >
          {urlSanitizedWarning && (
            <div
              role="alert"
              className="mx-auto max-w-3xl flex items-center gap-2.5 rounded-2xl border border-amber-300/80 bg-amber-50/90 px-4 py-3 text-xs text-amber-900 shadow-xs"
            >
              <Lock className="h-4 w-4 shrink-0 text-[#FF3B00]" />
              <span>
                Security Protection: Sensitive UPI or personal link details were
                automatically stripped from the URL. UPI details are never
                stored in links.
              </span>
            </div>
          )}

          {/* Centered Display Hero Statement + Circle-Frame Campaign Logo */}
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
              <span>
                {selectedCampaign
                  ? `${selectedCampaign.category} · LIVE TRACKERX`
                  : 'TRACKERX · REAL-TIME EVENT & PAYOUT STATUS'}
              </span>
              <ArrowRight className="h-3 w-3 shrink-0 text-[#FF3B00]" />
            </div>

            <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-[#111111] leading-[1.08] text-balance">
              Track your campaign status &amp; UPI cashback live.
            </h1>

            <p className="mx-auto max-w-xl text-xs sm:text-sm text-neutral-600 leading-relaxed">
              {selectedCampaign ? (
                <>
                  Select your campaign and enter your UPI ID to check event
                  progress and{' '}
                  <strong className="font-mono font-bold text-[#FF3B00]">
                    {formatINR(configuredPayoutInr)}
                  </strong>{' '}
                  payout status for{' '}
                  <strong className="font-semibold text-[#111111]">
                    {selectedCampaign.name}
                  </strong>
                  .
                </>
              ) : (
                'Choose an eligible campaign and enter your UPI ID to view your real-time event milestones and INR payout status.'
              )}
            </p>
          </motion.div>

          {/* Floating Frosted-Glass Bento Window */}
          <motion.div
            variants={itemFadeUpVariants}
            className="izanagi-floating-frame rounded-[26px] sm:rounded-[36px] p-2 sm:p-4"
          >
            <div className="rounded-[20px] sm:rounded-[28px] bg-white/95 border border-black/[0.05] shadow-xl overflow-hidden">
              {/* Top Interactive Lookup Rail */}
              <section
                aria-labelledby="tracker-entry-heading"
                className="border-b border-neutral-200/75 bg-gradient-to-b from-[#FAF7F5] via-[#FFF9F5] to-white p-4 sm:p-8"
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between pb-5 border-b border-neutral-200/70">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <CampaignLogoCircle
                      logoDataUrl={selectedCampaign?.logoAsset?.dataUrl}
                      brand={selectedCampaign?.name || 'TrackerX'}
                      name={selectedCampaign?.name || 'TrackerX'}
                      size="md"
                    />
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-[#FF3B00]">
                        Live Cashback &amp; Event Status
                      </div>
                      <h2
                        id="tracker-entry-heading"
                        className="font-display text-lg sm:text-xl font-bold tracking-tight text-[#111111] truncate"
                      >
                        {selectedCampaign
                          ? selectedCampaign.name
                          : 'Select an Eligible Campaign'}
                      </h2>
                    </div>
                  </div>

                  {selectedCampaign && (
                    <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-[#FF3B00]/15 bg-white px-4 py-3 shadow-xs shrink-0">
                      <div>
                        <div className="text-[11px] text-neutral-500">
                          Qualifying Event
                        </div>
                        <div className="text-xs font-bold text-[#111111]">
                          {resolveCampaignEventDisplayName(
                            selectedCampaign,
                            selectedCampaign.payableEventId
                          )}
                        </div>
                      </div>
                      <div className="h-7 w-px bg-neutral-200" />
                      <div>
                        <div className="text-[11px] text-neutral-500">
                          User Payout (INR)
                        </div>
                        <div className="flex items-center font-mono text-sm font-extrabold text-emerald-600 tabular-nums">
                          <IndianRupee className="h-3.5 w-3.5 mr-0.5" />
                          <span>
                            {formatINR(configuredPayoutInr).replace('₹', '')}
                          </span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>

                <form
                  onSubmit={handleUpiSubmit}
                  className="mt-5 grid grid-cols-1 gap-4 md:grid-cols-12"
                >
                  <div className="space-y-1.5 md:col-span-5">
                    <Label
                      htmlFor="universal-campaign-select"
                      className="text-xs font-bold text-[#111111]"
                    >
                      01. Eligible Campaign
                    </Label>
                    <ThemedSelect
                      id="universal-campaign-select"
                      ariaLabel="Eligible Campaign"
                      value={selectedCampaignId}
                      onValueChange={(val) => {
                        setSelectedCampaignId(val);
                        setUpiError(null);
                      }}
                      options={campaignOptions}
                    />
                  </div>

                  <div className="space-y-1.5 md:col-span-5">
                    <Label
                      htmlFor="universal-upi-input"
                      className="text-xs font-bold text-[#111111] flex items-center gap-1.5"
                    >
                      <Zap className="h-3.5 w-3.5 text-[#FF3B00]" />
                      <span>02. Enter Your UPI ID (VPA)</span>
                    </Label>
                    <Input
                      id="universal-upi-input"
                      type="text"
                      autoComplete="off"
                      placeholder="e.g. yourname@okaxis or 9876543210@ybl"
                      value={upiInput}
                      onChange={(e) => {
                        setUpiInput(e.target.value);
                        if (upiError) setUpiError(null);
                      }}
                      className="h-10 rounded-xl bg-white border-neutral-200 font-mono text-xs text-[#111111] placeholder:text-neutral-400"
                    />
                  </div>

                  <div className="flex items-end md:col-span-2">
                    <MotionActionButton
                      type="submit"
                      motionPreset="default"
                      disabled={isVerifyingUpi}
                      className="izanagi-primary-btn w-full h-10 rounded-xl px-4 text-white font-display font-bold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                    >
                      {isVerifyingUpi ? (
                        <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ShieldCheck className="h-3.5 w-3.5" />
                      )}
                      <span>Track Status</span>
                    </MotionActionButton>
                  </div>
                </form>

                {/* Quick UPI handle buttons & Privacy Line */}
                <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-neutral-400 mr-1">
                      Quick tap handle:
                    </span>
                    {QUICK_UPI_HANDLES.map((handle) => (
                      <MotionActionButton
                        key={handle}
                        type="button"
                        motionPreset="subtle"
                        onClick={() => handleQuickApplyUpiHandle(handle)}
                        className="rounded-lg border border-neutral-200/90 bg-white hover:border-[#FF3B00]/50 hover:text-[#FF3B00] px-2.5 py-1 font-mono text-[11px] font-medium text-neutral-600 transition-colors cursor-pointer"
                      >
                        {handle}
                      </MotionActionButton>
                    ))}
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-neutral-500">
                    <Lock className="h-3.5 w-3.5 text-emerald-600" />
                    UPI IDs are masked &amp; hashed — never stored in links.
                  </span>
                </div>

                {upiError && (
                  <div
                    role="alert"
                    className="mt-3.5 flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700"
                  >
                    <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
                    <span>{upiError}</span>
                  </div>
                )}
              </section>

              {/* Results Workspace Inside White Bento Frame */}
              <div className="p-5 sm:p-8 bg-white space-y-6">
                {selectedCampaign && (
                  <div className="rounded-2xl border border-neutral-200/80 bg-[#FAF9F6] p-4 sm:p-5">
                    <CampaignProcessGuide
                      campaign={selectedCampaign}
                      userPayoutInr={
                        trackerEvaluation?.applicablePayoutInr ??
                        getCampaignUnitPayoutInINR(
                          selectedCampaign,
                          effectiveExchangeRates
                        )
                      }
                      heading="Campaign Step-by-Step Process"
                      compact
                    />
                  </div>
                )}

                {!trackerEvaluation ? (
                  <div className="rounded-2xl border border-dashed border-neutral-200 bg-[#FAF9F6] p-8 sm:p-10 text-center space-y-3">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FFF0EB] text-[#FF3B00]">
                      <Compass className="h-6 w-6" />
                    </div>
                    <h3 className="font-display text-base font-bold text-[#111111]">
                      Enter Your UPI ID Above to Load Your Live Timeline
                    </h3>
                    <p className="mx-auto max-w-lg text-xs text-neutral-500 leading-relaxed">
                      Choose your campaign and enter the UPI ID you registered
                      with to inspect verified events, next required steps,
                      and real-time INR payout status.
                    </p>
                  </div>
                ) : !trackerEvaluation.ok ? (
                  <section
                    role="alert"
                    className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-xs text-rose-700 space-y-1.5"
                  >
                    <div className="flex items-center gap-2 font-bold text-sm">
                      <AlertTriangle className="h-4 w-4" />
                      <span>Unable to Resolve TrackerX Session</span>
                    </div>
                    <p>{trackerEvaluation.error}</p>
                  </section>
                ) : !trackerEvaluation.hasPersistedSubmission ? (
                  <section
                    data-testid="no-submission-found"
                    className="rounded-2xl border border-dashed border-neutral-200 bg-[#FAF9F6] p-8 sm:p-10 text-center space-y-3"
                  >
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-neutral-100 text-neutral-600">
                      <FileCheck2 className="h-6 w-6" />
                    </div>
                    <h3 className="font-display text-base font-bold text-[#111111]">
                      No Submission Recorded Yet for {trackerEvaluation.maskedUpi}
                    </h3>
                    <p className="mx-auto max-w-lg text-xs text-neutral-500 leading-relaxed">
                      Tracking begins only after you fill in your details and submit
                      through the official campaign link for{' '}
                      <strong className="font-semibold text-[#111111]">
                        {trackerEvaluation.campaign?.name}
                      </strong>
                      . Once submitted, your details, submission event, conversion event,
                      and payment status will appear here automatically.
                    </p>
                  </section>
                ) : (
                  <div className="space-y-6">
                    {/* 1. Summary Header + Payment Status */}
                    <section
                      aria-labelledby="status-overview-heading"
                      data-testid="campaign-tracker-overview"
                      className="rounded-2xl border border-neutral-200/80 bg-[#FAF9F6]/70 p-5 space-y-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-neutral-200/70 pb-4">
                        <div className="flex items-center gap-3 min-w-0">
                          <CampaignLogoCircle
                            logoDataUrl={selectedCampaign?.logoAsset?.dataUrl}
                            brand={selectedCampaign?.brand}
                            name={trackerEvaluation.campaign?.name}
                            size="sm"
                          />
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-neutral-500">
                              <span>Verified Submission Record</span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono text-[#111111]">
                                {trackerEvaluation.maskedUpi}
                              </span>
                              {sessionToken && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono text-[10px]">
                                    Ref: {sessionToken.slice(0, 14)}
                                  </span>
                                </>
                              )}
                            </div>
                            <h3
                              id="status-overview-heading"
                              className="mt-0.5 font-display text-base font-bold text-[#111111] truncate"
                            >
                              {trackerEvaluation.campaign?.name}
                            </h3>
                          </div>
                        </div>

                        <MotionActionButton
                          type="button"
                          motionPreset="subtle"
                          onClick={() => {
                            const shareUrl = `${window.location.origin}/track/campaign?campaign_id=${encodeURIComponent(trackerEvaluation.campaign?.id || '')}`;
                            navigator.clipboard?.writeText(shareUrl);
                            toast.success(
                              'Copied clean TrackerX link (zero UPI/PII in link)'
                            );
                          }}
                          className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-neutral-200 bg-white px-3 text-xs font-semibold text-[#111111] hover:border-[#FF3B00]/50 hover:text-[#FF3B00] transition-colors cursor-pointer"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          <span>Copy TrackerX Link</span>
                        </MotionActionButton>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                        <div className="rounded-xl border border-neutral-200/80 bg-white p-3.5">
                          <div className="text-[11px] text-neutral-500">
                            Submission Event
                          </div>
                          <div className="mt-1 font-mono text-sm font-bold text-[#111111]">
                            {trackerEvaluation.submissionId}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-neutral-500">
                            {trackerEvaluation.submittedDetails?.submittedAt ||
                              trackerEvaluation.latestEventTimestamp}
                          </div>
                        </div>

                        <div className="rounded-xl border border-neutral-200/80 bg-white p-3.5">
                          <div className="text-[11px] text-neutral-500">
                            Conversion Event
                          </div>
                          <div className="mt-1 text-sm font-bold text-[#111111]">
                            {trackerEvaluation.conversionDetails
                              ? trackerEvaluation.conversionDetails.eventName
                              : 'Awaiting Confirmation'}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-neutral-500">
                            {trackerEvaluation.conversionDetails
                              ? `${trackerEvaluation.conversionDetails.status.toUpperCase()} · ${trackerEvaluation.conversionDetails.timestamp}`
                              : resolveCampaignEventDisplayName(
                                  selectedCampaign,
                                  trackerEvaluation.campaign?.payableEventId
                                )}
                          </div>
                        </div>

                        <div className="rounded-xl border border-neutral-200/80 bg-white p-3.5">
                          <div className="text-[11px] text-neutral-500">
                            Payment Status
                          </div>
                          <div className="mt-1 text-sm font-bold text-[#111111]">
                            {trackerEvaluation.payoutStatusLabel}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-neutral-500">
                            {trackerEvaluation.paymentId
                              ? `Payment ID: ${trackerEvaluation.paymentId}`
                              : trackerEvaluation.currentEventStatus}
                          </div>
                        </div>

                        <div className="rounded-xl border border-neutral-200/80 bg-white p-3.5">
                          <div className="text-[11px] text-neutral-500">
                            Payout Amount (INR)
                          </div>
                          <div className="mt-1 font-mono text-base font-extrabold text-emerald-600 tabular-nums">
                            {formatINR(trackerEvaluation.applicablePayoutInr)}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-neutral-500">
                            Progress: {trackerEvaluation.overallProgressPercent}%
                          </div>
                        </div>
                      </div>
                    </section>

                    {/* 2. Two-Column Split: 3-Stage Event Timeline + Submitted Details & Event Summary */}
                    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                      {/* Left 7 Columns: Submission -> Conversion -> Payment Status Timeline */}
                      <section
                        aria-labelledby="timeline-heading"
                        data-testid="campaign-event-timeline"
                        className="rounded-2xl border border-neutral-200/80 bg-white p-5 sm:p-6 lg:col-span-7"
                      >
                        <div className="border-b border-neutral-100 pb-3.5">
                          <h3
                            id="timeline-heading"
                            className="font-display text-sm font-bold text-[#111111]"
                          >
                            Submission, Conversion &amp; Payment Status
                          </h3>
                          <p className="mt-0.5 text-xs text-neutral-500">
                            Tracked directly from your submitted record and verified events.
                          </p>
                        </div>

                        <ol className="relative mt-5 space-y-4 before:absolute before:top-3 before:bottom-3 before:left-[15px] before:w-0.5 before:bg-neutral-200">
                          {trackerEvaluation.timeline.map((step, index) => {
                            const styles = getTimelineStatusStyles(step.status);
                            return (
                              <li
                                key={step.id}
                                data-testid={`timeline-step-${step.eventIdentifier}`}
                                className="relative pl-10"
                              >
                                <div
                                  className={cn(
                                    'absolute top-1 left-0 flex h-8 w-8 items-center justify-center rounded-full border-2 font-mono text-xs font-bold transition-colors',
                                    styles.dot
                                  )}
                                >
                                  {step.status === 'completed' ? (
                                    <CheckCircle2 className="h-4 w-4" />
                                  ) : step.status === 'failed' ? (
                                    <AlertTriangle className="h-4 w-4" />
                                  ) : step.status === 'current' ? (
                                    <Clock className="h-4 w-4" />
                                  ) : (
                                    <span>{index + 1}</span>
                                  )}
                                </div>

                                <div
                                  className={cn(
                                    'rounded-xl border p-3.5 transition-colors',
                                    styles.card
                                  )}
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="font-semibold text-xs text-[#111111] sm:text-sm">
                                      {step.eventName}
                                    </div>
                                    <span
                                      className={cn(
                                        'font-mono text-[11px] font-semibold',
                                        styles.text
                                      )}
                                    >
                                      {step.statusLabel}
                                    </span>
                                  </div>

                                  <p className="mt-1 text-xs text-neutral-600">
                                    {step.progressionInfo}
                                  </p>

                                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-neutral-200/60 pt-2 text-[11px] text-neutral-500">
                                    <span className="font-mono">
                                      Timestamp: {step.timestamp || 'Awaiting event'}
                                    </span>
                                    {step.eligiblePayoutInr !== null && (
                                      <span className="font-mono font-semibold text-emerald-600">
                                        Payout: {formatINR(step.eligiblePayoutInr)}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </li>
                            );
                          })}
                        </ol>
                      </section>

                      {/* Right 5 Columns: User's Submitted Details + Conversion Event + Recorded IP & Timestamp */}
                      <div className="space-y-6 lg:col-span-5">
                        {/* User's Submitted Details (with recorded IP & timestamp) */}
                        <section
                          aria-labelledby="submitted-details-heading"
                          data-testid="submitted-user-details"
                          className="rounded-2xl border border-neutral-200/80 bg-[#FAF9F6]/70 p-5 space-y-3.5"
                        >
                          <div className="flex items-center justify-between border-b border-neutral-200/70 pb-3">
                            <div className="flex items-center gap-2">
                              <UserCheck className="h-4 w-4 text-[#FF3B00]" />
                              <h3
                                id="submitted-details-heading"
                                className="font-display text-sm font-bold text-[#111111]"
                              >
                                Submitted Details
                              </h3>
                            </div>
                            <span className="font-mono text-[11px] text-neutral-500">
                              {trackerEvaluation.submissionId}
                            </span>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                            <div className="rounded-xl border border-neutral-200/80 bg-white p-3">
                              <div className="text-[11px] text-neutral-500">
                                Protected UPI ID
                              </div>
                              <div className="mt-0.5 font-mono font-semibold text-[#111111]">
                                {trackerEvaluation.submittedDetails?.maskedUpi ||
                                  trackerEvaluation.maskedUpi}
                              </div>
                            </div>
                            <div className="rounded-xl border border-neutral-200/80 bg-white p-3">
                              <div className="text-[11px] text-neutral-500">
                                Participant
                              </div>
                              <div className="mt-0.5 font-semibold text-[#111111] truncate">
                                {trackerEvaluation.submittedDetails?.fullName ||
                                  trackerEvaluation.submittedDetails?.email ||
                                  'Verified Participant'}
                              </div>
                            </div>
                            <div className="rounded-xl border border-neutral-200/80 bg-white p-3">
                              <div className="text-[11px] text-neutral-500">
                                Recorded IP Address
                              </div>
                              <div className="mt-0.5 font-mono font-semibold text-[#111111]">
                                {trackerEvaluation.submittedDetails?.ipAddress ||
                                  clientContext?.maskedIp ||
                                  'Recorded'}
                              </div>
                            </div>
                            <div className="rounded-xl border border-neutral-200/80 bg-white p-3">
                              <div className="text-[11px] text-neutral-500">
                                Submitted Timestamp
                              </div>
                              <div className="mt-0.5 font-mono text-[11px] font-semibold text-[#111111]">
                                {trackerEvaluation.submittedDetails?.submittedAt ||
                                  trackerEvaluation.latestEventTimestamp}
                              </div>
                            </div>
                          </div>

                          {trackerEvaluation.submittedDetails?.fields &&
                            Object.keys(trackerEvaluation.submittedDetails.fields)
                              .length > 0 && (
                              <div className="rounded-xl border border-neutral-200/80 bg-white p-3 space-y-1.5 text-xs">
                                <div className="text-[10px] font-bold uppercase tracking-wider text-neutral-400">
                                  Submitted Form Details
                                </div>
                                {Object.entries(
                                  trackerEvaluation.submittedDetails.fields
                                ).map(([k, v]) => (
                                  <div
                                    key={k}
                                    className="flex items-center justify-between gap-2 border-t border-neutral-100 pt-1.5 first:border-t-0 first:pt-0"
                                  >
                                    <span className="text-neutral-500 capitalize">
                                      {k.replace(/_/g, ' ')}
                                    </span>
                                    <span className="font-mono font-medium text-[#111111] truncate max-w-[60%]">
                                      {typeof v === 'boolean'
                                        ? v
                                          ? 'Yes'
                                          : 'No'
                                        : String(v)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                        </section>

                        {/* Clean Conversion Event Summary (Event, Timestamp, Transaction ID only) */}
                        {trackerEvaluation.conversionDetails && (
                          <section
                            aria-labelledby="conversion-details-heading"
                            data-testid="conversion-event-details"
                            className="rounded-2xl border border-neutral-200/80 bg-[#FAF9F6]/70 p-5 space-y-3"
                          >
                            <div className="flex items-center justify-between border-b border-neutral-200/70 pb-3">
                              <div className="flex items-center gap-2">
                                <Activity className="h-4 w-4 text-emerald-600" />
                                <h3
                                  id="conversion-details-heading"
                                  className="font-display text-sm font-bold text-[#111111]"
                                >
                                  Verified Event Details
                                </h3>
                              </div>
                              <span className="font-mono text-[11px] font-semibold text-emerald-700">
                                {trackerEvaluation.conversionDetails.conversionId}
                              </span>
                            </div>

                            <div className="space-y-1.5 rounded-xl border border-neutral-200/80 bg-white p-3 text-xs">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-neutral-500">Event</span>
                                <span className="font-semibold text-[#111111]">
                                  {trackerEvaluation.conversionDetails.eventName}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-2 border-t border-neutral-100 pt-1.5">
                                <span className="text-neutral-500">Timestamp</span>
                                <span className="font-mono text-[11px] text-[#111111]">
                                  {trackerEvaluation.conversionDetails.timestamp}
                                </span>
                              </div>
                              {trackerEvaluation.conversionDetails.txnId && (
                                <div className="flex items-center justify-between gap-2 border-t border-neutral-100 pt-1.5">
                                  <span className="text-neutral-500">
                                    Transaction ID
                                  </span>
                                  <span className="font-mono text-[11px] text-[#111111]">
                                    {trackerEvaluation.conversionDetails.txnId}
                                  </span>
                                </div>
                              )}
                            </div>
                          </section>
                        )}

                        {/* Server-Resolved IP & Device Context */}
                        <section
                          aria-labelledby="device-context-heading"
                          data-testid="server-ip-device-context"
                          className="rounded-2xl border border-neutral-200/80 bg-[#FAF9F6]/70 p-5"
                        >
                          <div className="flex items-center justify-between border-b border-neutral-200/70 pb-3">
                            <div className="flex items-center gap-2">
                              <Globe className="h-4 w-4 text-[#FF3B00]" />
                              <h3
                                id="device-context-heading"
                                className="font-display text-sm font-bold text-[#111111]"
                              >
                                Session IP &amp; Device Context
                              </h3>
                            </div>
                            <MotionActionButton
                              type="button"
                              motionPreset="subtle"
                              onClick={() => setShowUnmaskedOwnIp((v) => !v)}
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-neutral-600 hover:text-[#FF3B00] cursor-pointer"
                            >
                              {showUnmaskedOwnIp ? (
                                <>
                                  <EyeOff className="h-3 w-3" />
                                  <span>Mask IP</span>
                                </>
                              ) : (
                                <>
                                  <Eye className="h-3 w-3" />
                                  <span>Show Full IP</span>
                                </>
                              )}
                            </MotionActionButton>
                          </div>

                          <div className="mt-3 space-y-2.5 text-xs">
                            <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-neutral-200/80 bg-white p-3">
                              <div>
                                <div className="text-[11px] text-neutral-500">
                                  Session IP
                                </div>
                                <div className="mt-0.5 font-mono font-semibold text-[#111111]">
                                  {showUnmaskedOwnIp
                                    ? clientContext?.resolvedIp || 'Protected'
                                    : clientContext?.maskedIp || 'Masked'}
                                </div>
                              </div>
                              <div>
                                <div className="text-[11px] text-neutral-500">
                                  Device &amp; OS
                                </div>
                                <div className="mt-0.5 flex items-center gap-1 font-medium text-[#111111]">
                                  <Laptop className="h-3.5 w-3.5 text-neutral-400" />
                                  <span>
                                    {clientContext?.device || 'Desktop'} ·{' '}
                                    {clientContext?.os || 'Verified'}
                                  </span>
                                </div>
                              </div>
                            </div>

                            <p className="rounded-xl border border-neutral-200/70 bg-white/80 p-2.5 text-[11px] leading-relaxed text-neutral-500">
                              <Lock className="mr-1 inline h-3 w-3 text-emerald-600" />
                              IP and device details are verified securely for
                              event verification and duplicate protection.
                            </p>
                          </div>
                        </section>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        </motion.div>
      </main>

      {/* Quiet Footer */}
      <footer className="relative z-10 mx-auto w-full max-w-[1160px] px-4 sm:px-8 py-5 border-t border-black/[0.05] flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-neutral-500">
        <div>
          TrackerX · Verified INR Cashback &amp; Event Status
        </div>
        <Link
          href="/track/referral"
          className="hover:text-[#111111] transition-colors inline-flex items-center gap-1 font-medium"
        >
          <span>Open ReferralX</span>
          <ArrowRight className="h-3.5 w-3.5 text-[#FF3B00]" />
        </Link>
      </footer>
    </div>
  );
}
