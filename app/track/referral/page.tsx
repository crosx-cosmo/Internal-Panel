'use client';

import React, { useState, useEffect, useMemo, useRef, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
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
  IndianRupee,
  Share2,
  Users,
  RefreshCw,
  UserPlus,
  Eye,
  EyeOff,
  Award,
  Ban,
  Zap,
} from 'lucide-react';
import { useCrosXStore } from '@/lib/store-context';
import {
  formatINR,
  validateAndNormalizeUpiId,
  evaluateUniversalReferralTracker,
  getCampaignEffectiveReferralPayoutInINR,
  resolveCampaignEventDisplayName,
  type CampaignRecord,
  type TrackerTimelineMilestoneStatus,
  type AuthorizedReferralTrackerRecordView,
} from '@/lib/crosx-logic';
import { ThemedSelect } from '@/components/ui/themed-select';
import { Input, Label } from '@/components/ui/input';
import { CampaignLogoCircle } from '@/components/shared/campaign-logo-circle';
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
      duration: 0.36,
      ease: [0.16, 1, 0.3, 1],
    },
  },
};

function getTimelineStatusStyles(status: TrackerTimelineMilestoneStatus) {
  switch (status) {
    case 'completed':
      return {
        dot: 'border-emerald-500 bg-emerald-500 text-white shadow-[0_6px_14px_-4px_rgba(16,185,129,0.5)]',
        badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
        card: 'border-emerald-200/80 bg-emerald-50/45',
      };
    case 'current':
      return {
        dot: 'border-[#FF3B00] bg-[#FF3B00] text-white ring-4 ring-[#FF3B00]/15 shadow-[0_6px_14px_-4px_rgba(255,59,0,0.5)]',
        badge: 'bg-[#FFF0EB] text-[#FF3B00] border-[#FF3B00]/25',
        card: 'border-[#FF3B00]/30 bg-[#FFF7F4]',
      };
    case 'sandbox_mock':
      return {
        dot: 'border-amber-500 bg-amber-500 text-white',
        badge: 'bg-amber-50 text-amber-700 border-amber-200',
        card: 'border-amber-200 bg-amber-50/55',
      };
    case 'failed':
      return {
        dot: 'border-rose-500 bg-rose-500 text-white',
        badge: 'bg-rose-50 text-rose-700 border-rose-200',
        card: 'border-rose-200 bg-rose-50/55',
      };
    default:
      return {
        dot: 'border-neutral-300 bg-neutral-100 text-neutral-500',
        badge: 'bg-neutral-100 text-neutral-600 border-neutral-200',
        card: 'border-neutral-200/80 bg-white',
      };
  }
}

function UniversalReferralTrackerContent() {
  const searchParams = useSearchParams();
  const prefersReducedMotion = useReducedMotion();
  const {
    campaigns: storeCampaigns,
    referrals,
    submissions,
    payments,
    settings,
    addReferral,
    recordTrackedClick,
    recordUniversalTrackerOpen,
  } = useCrosXStore();
  const didRecordOpenRef = useRef(false);

  const [serverCampaigns, setServerCampaigns] = useState<CampaignRecord[]>([]);

  const campaigns = useMemo(() => {
    const merged = new Map<string, CampaignRecord>();
    for (const c of storeCampaigns) merged.set(c.id, c);
    for (const c of serverCampaigns) merged.set(c.id, c);
    return Array.from(merged.values());
  }, [storeCampaigns, serverCampaigns]);

  const urlCampaignId =
    searchParams.get('campaign_id') || searchParams.get('cid') || '';
  const urlOfferId =
    searchParams.get('offer_id') || searchParams.get('oid') || '';
  const urlRefCode =
    searchParams.get('ref_code') || searchParams.get('ref') || '';

  const eligibleReferralCampaigns = useMemo(
    () =>
      campaigns.filter((c) => {
        const refPay = getCampaignEffectiveReferralPayoutInINR(
          c,
          settings.exchangeRates
        );
        return (
          c.status === 'active' &&
          (c.advancedOptions?.referralFeaturesEnabled || refPay.amountInr > 0)
        );
      }),
    [campaigns, settings.exchangeRates]
  );

  const initialMatchedCampaign = useMemo(() => {
    if (urlCampaignId) {
      const match = campaigns.find(
        (c) => c.id.toLowerCase() === urlCampaignId.trim().toLowerCase()
      );
      if (match) return match;
    }
    if (urlOfferId) {
      const match = campaigns.find(
        (c) => (c.offerId || '').toLowerCase() === urlOfferId.trim().toLowerCase()
      );
      if (match) return match;
    }
    return null;
  }, [campaigns, urlCampaignId, urlOfferId]);

  const [selectedCampaignId, setSelectedCampaignId] = useState<string>(
    initialMatchedCampaign?.id || eligibleReferralCampaigns[0]?.id || ''
  );

  useEffect(() => {
    if (initialMatchedCampaign) {
      setSelectedCampaignId(initialMatchedCampaign.id);
    } else if (!selectedCampaignId && eligibleReferralCampaigns[0]?.id) {
      setSelectedCampaignId(eligibleReferralCampaigns[0].id);
    }
  }, [initialMatchedCampaign, selectedCampaignId, eligibleReferralCampaigns]);

  const activeCampaign = useMemo(
    () => campaigns.find((c) => c.id === selectedCampaignId) || null,
    [campaigns, selectedCampaignId]
  );

  const invalidPreselectedCampaign = useMemo(() => {
    if ((urlCampaignId || urlOfferId) && !initialMatchedCampaign && campaigns.length > 0) {
      return urlOfferId || urlCampaignId;
    }
    return null;
  }, [urlCampaignId, urlOfferId, initialMatchedCampaign, campaigns.length]);

  // Sanitize any raw UPI or PII query parameters from the URL bar
  const [urlSanitizedWarning, setUrlSanitizedWarning] = useState(false);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const forbiddenKeys = [
      'upi',
      'upi_id',
      'vpa',
      'referrer_upi',
      'referred_upi',
      'email',
      'phone',
    ];
    let mutated = false;
    for (const key of forbiddenKeys) {
      if (url.searchParams.has(key)) {
        url.searchParams.delete(key);
        mutated = true;
      }
    }
    if (mutated) {
      window.history.replaceState({}, '', url.toString());
      setUrlSanitizedWarning(true);
    }
  }, []);

  // Fetch server-side IP, device context & live public campaign catalog
  const [serverContext, setServerContext] = useState<ServerClientContext | null>(
    null
  );
  const [loadingContext, setLoadingContext] = useState<boolean>(true);

  useEffect(() => {
    let active = true;
    setLoadingContext(true);
    const qs = new URLSearchParams({
      event_type: 'universal_referral_tracker_open',
    });
    if (urlCampaignId) qs.set('campaign_id', urlCampaignId);
    if (urlOfferId) qs.set('offer_id', urlOfferId);

    fetch(`/api/tracker/context?${qs.toString()}`, { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => {
        if (!active || !data?.ok) return;
        if (Array.isArray(data.publicCatalog?.campaigns)) {
          setServerCampaigns(data.publicCatalog.campaigns);
        }
        if (data.clientContext) {
          setServerContext(data.clientContext);
          if (!didRecordOpenRef.current) {
            didRecordOpenRef.current = true;
            recordUniversalTrackerOpen({
              eventType: 'universal_referral_tracker_open',
              ipAddress: data.clientContext.resolvedIp,
              visitorFingerprintOverride: data.visitorFingerprint,
              campaignId: urlCampaignId || initialMatchedCampaign?.id || null,
              offerId: urlOfferId || initialMatchedCampaign?.offerId || null,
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
            eventType: 'universal_referral_tracker_open',
            campaignId: urlCampaignId || initialMatchedCampaign?.id || null,
            offerId: urlOfferId || initialMatchedCampaign?.offerId || null,
          });
        }
      })
      .finally(() => {
        if (active) setLoadingContext(false);
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Referrer & Referred Participant state
  const [referrerNameInput, setReferrerNameInput] = useState<string>('');
  const [referrerUpiInput, setReferrerUpiInput] = useState<string>('');
  const [referredNameInput, setReferredNameInput] = useState<string>('');
  const [referredUpiInput, setReferredUpiInput] = useState<string>('');

  const [verifiedReferrerName, setVerifiedReferrerName] = useState<string>('');
  const [verifiedReferrerUpi, setVerifiedReferrerUpi] = useState<string>('');
  const [verifiedReferredName, setVerifiedReferredName] = useState<string>('');
  const [verifiedReferredUpi, setVerifiedReferredUpi] = useState<string>('');
  const [sessionToken, setSessionToken] = useState<string | null>(null);
  const [upiError, setUpiError] = useState<string | null>(null);
  const [showUnmaskedUpi, setShowUnmaskedUpi] = useState<boolean>(false);
  const [selectedReferralId, setSelectedReferralId] = useState<string | null>(
    null
  );

  // Evaluate Universal Referral Tracker state
  const trackerEvaluation = useMemo(() => {
    if (!verifiedReferrerUpi || !verifiedReferrerName) return null;
    return evaluateUniversalReferralTracker(
      {
        campaignIdOrOfferId: selectedCampaignId,
        referrerName: verifiedReferrerName,
        referrerUpiId: verifiedReferrerUpi,
        referredUserName: verifiedReferredName || undefined,
        referredUserUpiId: verifiedReferredUpi || undefined,
      },
      {
        campaigns,
        referrals,
        submissions,
        payments,
        rates: settings.exchangeRates,
      }
    );
  }, [
    selectedCampaignId,
    verifiedReferrerName,
    verifiedReferrerUpi,
    verifiedReferredName,
    verifiedReferredUpi,
    campaigns,
    referrals,
    submissions,
    payments,
    settings.exchangeRates,
  ]);

  const focusedRecord: AuthorizedReferralTrackerRecordView | null =
    useMemo(() => {
      if (
        !trackerEvaluation ||
        trackerEvaluation.authorizedRecords.length === 0
      ) {
        return null;
      }
      if (selectedReferralId) {
        const found = trackerEvaluation.authorizedRecords.find(
          (r) => r.referralId === selectedReferralId
        );
        if (found) return found;
      }
      return trackerEvaluation.authorizedRecords[0];
    }, [trackerEvaluation, selectedReferralId]);

  const effectiveReferralReward = useMemo(
    () =>
      activeCampaign
        ? getCampaignEffectiveReferralPayoutInINR(
            activeCampaign,
            settings.exchangeRates
          )
        : { amountInr: 0, isCustomOverride: false, eventIdentifier: '—' },
    [activeCampaign, settings.exchangeRates]
  );

  const handleVerifyReferralIdentity = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setUpiError(null);

    if (!referrerNameInput.trim() || referrerNameInput.trim().length < 2) {
      setUpiError('Please enter your full name as the referring participant.');
      return;
    }

    const referrerValidation = validateAndNormalizeUpiId(referrerUpiInput);
    if (!referrerValidation.valid) {
      setUpiError(referrerValidation.error || 'Invalid Referrer UPI ID.');
      return;
    }

    let normalizedReferredUpi = '';
    if (referredUpiInput.trim()) {
      const referredValidation = validateAndNormalizeUpiId(referredUpiInput);
      if (!referredValidation.valid) {
        setUpiError(`Referred Person UPI Error: ${referredValidation.error}`);
        return;
      }
      normalizedReferredUpi = referredValidation.normalizedUpi;
    }

    try {
      const res = await fetch('/api/tracker/context', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          campaignId: activeCampaign?.id || selectedCampaignId,
          upiId: referrerValidation.normalizedUpi,
          referredUpiId: normalizedReferredUpi || undefined,
          mode: 'referral',
        }),
      });
      const data = await res.json();
      if (res.ok && data?.ok) {
        setSessionToken(data.sessionToken);
        if (data.clientContext) {
          setServerContext(data.clientContext);
        }
      }
    } catch {
      // Fallback to local evaluation
    }

    setVerifiedReferrerName(referrerNameInput.trim());
    setVerifiedReferrerUpi(referrerValidation.normalizedUpi);
    setVerifiedReferredName(referredNameInput.trim());
    setVerifiedReferredUpi(normalizedReferredUpi);
    setSelectedReferralId(null);

    if (
      normalizedReferredUpi &&
      referrerValidation.normalizedUpi === normalizedReferredUpi
    ) {
      toast.error(
        'Same-UPI Policy Violation: Referring user and referred person cannot share the same UPI ID.'
      );
      return;
    }

    if (activeCampaign) {
      recordTrackedClick({
        campaignId: activeCampaign.id,
        subId: urlRefCode || 'universal_referral_tracker',
        source: 'universal_referral_tracker',
        os: serverContext?.os || 'Unknown OS',
        device: serverContext?.device || 'Desktop',
        ipAddress: serverContext?.resolvedIp || '0.0.0.0',
      });
    }

    toast.success(
      `Referral Tracker synced for ${referrerValidation.maskedUpi} on ${activeCampaign?.name || selectedCampaignId}`
    );
  };

  const handleRegisterNewReferral = () => {
    if (!activeCampaign) return;
    setUpiError(null);

    const refName = (referrerNameInput || verifiedReferrerName).trim();
    const targetName = (referredNameInput || verifiedReferredName).trim();
    const referrerCheck = validateAndNormalizeUpiId(
      referrerUpiInput || verifiedReferrerUpi
    );
    const referredCheck = validateAndNormalizeUpiId(
      referredUpiInput || verifiedReferredUpi
    );

    if (!refName || !referrerCheck.valid) {
      setUpiError('Please enter a valid Referrer Name and UPI ID first.');
      return;
    }
    if (!targetName || !referredCheck.valid) {
      setUpiError(
        'Please enter both the Referred Person Name and their valid UPI ID to register a new referral attribution.'
      );
      return;
    }

    if (
      referrerCheck.normalizedUpi === referredCheck.normalizedUpi ||
      referrerCheck.upiHash === referredCheck.upiHash
    ) {
      setVerifiedReferrerName(refName);
      setVerifiedReferrerUpi(referrerCheck.normalizedUpi);
      setVerifiedReferredName(targetName);
      setVerifiedReferredUpi(referredCheck.normalizedUpi);
      toast.error(
        'Same-UPI Self-Referral Blocked: Referring UPI and Referred Person UPI cannot be identical.'
      );
      return;
    }

    const existingDuplicate = referrals.find(
      (r) =>
        r.campaignId === activeCampaign.id &&
        (r.referredUpiHash === referredCheck.upiHash ||
          r.referredUserName.trim().toLowerCase() === targetName.toLowerCase())
    );

    if (existingDuplicate) {
      toast.error(
        `Duplicate Referral Prevented: ${referredCheck.maskedUpi} is already attributed under ${existingDuplicate.id} for this campaign.`
      );
      return;
    }

    const shortHashTag = referrerCheck.upiHash
      .replace('upi_sha256_', '')
      .slice(0, 6)
      .toUpperCase();

    const created = addReferral({
      campaignId: activeCampaign.id,
      offerId: activeCampaign.offerId,
      campaignName: activeCampaign.name,
      referrerName: refName,
      referrerId: `PRT-${shortHashTag}`,
      referrerEmail: `${refName.toLowerCase().replace(/[^a-z0-9]/g, '.')}@referrer.crosx.in`,
      referredUserName: targetName,
      referredUserEmail: `${targetName.toLowerCase().replace(/[^a-z0-9]/g, '.')}@participant.crosx.in`,
      referredUpiHash: referredCheck.upiHash,
      sameUpiFlagged: false,
      linkedEventIdentifier: effectiveReferralReward.eventIdentifier,
      attributionModel:
        activeCampaign.advancedOptions?.referralAttributionModel ||
        'first_referrer',
      conversionCompleted: false,
      payoutAmount: effectiveReferralReward.amountInr,
      currency: 'INR',
      exchangeRateToInr: 1,
      status: 'pending',
      notes: `Attributed via Universal Referral Tracker (${urlRefCode || 'direct_referral'}). Awaiting referred user submission and "${effectiveReferralReward.eventIdentifier}" milestone completion.`,
    });

    setVerifiedReferrerName(refName);
    setVerifiedReferrerUpi(referrerCheck.normalizedUpi);
    setVerifiedReferredName('');
    setVerifiedReferredUpi('');
    setReferredNameInput('');
    setReferredUpiInput('');
    setSelectedReferralId(created.id);

    const friendlyEventName = resolveCampaignEventDisplayName(
      activeCampaign,
      effectiveReferralReward.eventIdentifier
    );

    toast.success(
      `Referral ${created.id} attributed (${referredCheck.maskedUpi}). Qualification remains locked until "${friendlyEventName}" completes.`
    );
  };

  return (
    <div className="izanagi-aurora-canvas min-h-screen text-[#111111] flex flex-col justify-between overflow-x-hidden selection:bg-[#FF3B00] selection:text-white">
      {/* Subtle Architectural Perspective Grid Overlay */}
      <div
        aria-hidden="true"
        className="izanagi-grid-overlay pointer-events-none fixed inset-0 z-0"
      />

      {/* 3-Zone Top Bar Contract (Izanagi Minimalist Header) */}
      <header className="relative z-20 mx-auto w-full max-w-[1220px] px-4 sm:px-8 pt-5 pb-3 flex items-center justify-between gap-6">
        <Link
          href="/track/referral"
          className="inline-flex items-center gap-2.5 font-display text-lg font-extrabold tracking-tight text-[#111111] whitespace-nowrap shrink-0"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#FF4D12] to-[#E02800] text-white shadow-[0_6px_16px_-3px_rgba(255,59,0,0.45)]">
            <Share2 className="h-4 w-4" />
          </span>
          <span>CrosX Referrals</span>
        </Link>

        <nav
          aria-label="Referral tracker navigation"
          className="hidden md:flex items-center gap-7 text-xs font-medium text-neutral-600"
        >
          <span className="whitespace-nowrap shrink-0 text-[#111111] font-semibold">
            Referral Tracker
          </span>
          <span className="whitespace-nowrap shrink-0">
            Same-UPI Fraud Shield
          </span>
          <span className="whitespace-nowrap shrink-0">
            INR Partner Ledger
          </span>
        </nav>

        <div className="flex items-center shrink-0">
          <Link
            href={`/track/campaign${activeCampaign ? `?offer_id=${encodeURIComponent(activeCampaign.offerId)}&campaign_id=${encodeURIComponent(activeCampaign.id)}` : ''}`}
            className="inline-flex items-center gap-2 rounded-xl border border-neutral-200/90 bg-white/90 hover:bg-white px-4 py-2 text-xs font-semibold text-[#111111] shadow-2xs transition-all hover:-translate-y-0.5 whitespace-nowrap shrink-0"
          >
            <span>Campaign Tracker</span>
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
                Security Protection: Sensitive UPI or personal query parameters
                were automatically stripped from the URL. UPI details are never
                stored in links.
              </span>
            </div>
          )}

          {invalidPreselectedCampaign && (
            <div
              role="alert"
              className="mx-auto max-w-3xl flex items-start gap-3 rounded-2xl border border-amber-300/80 bg-amber-50/90 p-4 text-xs text-amber-900"
            >
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[#FF3B00]" />
              <div>
                <span className="font-bold">
                  Unrecognized Referral Campaign ({invalidPreselectedCampaign}):
                </span>{' '}
                Please select an active referral campaign below.
              </div>
            </div>
          )}

          {/* Centered Display Hero Statement + Circle-Frame Campaign Logo */}
          <motion.div
            variants={itemFadeUpVariants}
            className="mx-auto max-w-2xl text-center space-y-4"
          >
            {activeCampaign && (
              <div className="flex justify-center">
                <CampaignLogoCircle
                  logoDataUrl={activeCampaign.logoAsset?.dataUrl}
                  brand={activeCampaign.brand}
                  name={activeCampaign.name}
                  size="xl"
                />
              </div>
            )}

            <div className="inline-flex items-center gap-2 rounded-full border border-black/[0.07] bg-white/85 backdrop-blur-md px-4 py-1.5 text-[11px] font-semibold tracking-wide text-neutral-700 shadow-2xs">
              <span>
                {activeCampaign
                  ? `${activeCampaign.brand} · OFFER ${activeCampaign.offerId || activeCampaign.id}`
                  : 'UNIVERSAL REFERRAL TRACKER · PARTNER COMMISSIONS'}
              </span>
              <ArrowRight className="h-3 w-3 text-[#FF3B00]" />
            </div>

            <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-[#111111] leading-[1.08] text-balance">
              Track your partner referrals &amp; commissions in real time.
            </h1>

            <p className="mx-auto max-w-xl text-xs sm:text-sm text-neutral-600 leading-relaxed">
              {activeCampaign ? (
                <>
                  Verify your partner UPI to track attributed referrals,
                  qualifying milestones, and{' '}
                  <strong className="font-mono font-bold text-[#FF3B00]">
                    {formatINR(effectiveReferralReward.amountInr)}
                  </strong>{' '}
                  referral payouts on{' '}
                  <strong className="font-semibold text-[#111111]">
                    {activeCampaign.name}
                  </strong>
                  .
                </>
              ) : (
                'Select an active referral campaign and enter your UPI ID to inspect attributed referrals, qualification status, and INR settlements.'
              )}
            </p>
          </motion.div>

          {/* Floating Frosted-Glass Bento Window */}
          <motion.div
            variants={itemFadeUpVariants}
            className="izanagi-floating-frame rounded-[30px] sm:rounded-[36px] p-2.5 sm:p-4"
          >
            <div className="rounded-[24px] sm:rounded-[28px] bg-white/95 border border-black/[0.05] shadow-xl overflow-hidden">
              {/* Top Interactive Identity & Campaign Selection Surface */}
              <section
                aria-labelledby="referral-entry-heading"
                className="border-b border-neutral-200/75 bg-gradient-to-b from-[#FAF7F5] via-[#FFF9F5] to-white p-5 sm:p-8"
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between border-b border-neutral-200/70 pb-5">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <CampaignLogoCircle
                      logoDataUrl={activeCampaign?.logoAsset?.dataUrl}
                      brand={activeCampaign?.brand || 'CrosX'}
                      name={activeCampaign?.name || 'CrosX Referrals'}
                      size="md"
                    />
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-[#FF3B00]">
                        Partner Referral Attribution &amp; Commission Ledger
                      </div>
                      <h2
                        id="referral-entry-heading"
                        className="font-display text-lg sm:text-xl font-bold tracking-tight text-[#111111] truncate"
                      >
                        {activeCampaign?.name ||
                          'Select an Eligible Referral Campaign'}
                      </h2>
                      <p className="text-xs text-neutral-500">
                        Reward:{' '}
                        <strong className="font-mono font-bold text-emerald-600">
                          {formatINR(effectiveReferralReward.amountInr)}
                        </strong>
                        {' · '}
                        Qualifying Event:{' '}
                        <strong className="font-semibold text-[#111111]">
                          {resolveCampaignEventDisplayName(
                            activeCampaign,
                            effectiveReferralReward.eventIdentifier
                          )}
                        </strong>
                      </p>
                    </div>
                  </div>

                  <div className="w-full lg:w-80 shrink-0">
                    <Label
                      htmlFor="universal-referral-campaign-select"
                      className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-neutral-500"
                    >
                      Eligible Referral Campaign
                    </Label>
                    <ThemedSelect
                      id="universal-referral-campaign-select"
                      ariaLabel="Eligible Referral Campaign"
                      value={selectedCampaignId}
                      onValueChange={(val) => {
                        setSelectedCampaignId(val);
                        setSelectedReferralId(null);
                      }}
                      options={eligibleReferralCampaigns.map((c) => ({
                        value: c.id,
                        label: `${c.name} (${c.offerId})`,
                      }))}
                    />
                  </div>
                </div>

                <form
                  onSubmit={handleVerifyReferralIdentity}
                  className="mt-5 space-y-4"
                >
                  <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                    {/* Referrer Details */}
                    <div className="rounded-2xl border border-neutral-200/90 bg-white p-4 sm:p-5 space-y-3 shadow-2xs">
                      <div className="flex items-center justify-between">
                        <span className="flex items-center gap-1.5 text-xs font-bold text-[#111111]">
                          <Award className="h-4 w-4 text-[#FF3B00]" />
                          01. Referring Partner (Your Details)
                        </span>
                        <span className="text-[11px] font-semibold text-[#FF3B00]">
                          Required
                        </span>
                      </div>
                      <div className="space-y-1">
                        <Label
                          htmlFor="referrer-name-input"
                          className="text-xs font-semibold text-neutral-700"
                        >
                          Referring User Full Name
                        </Label>
                        <Input
                          id="referrer-name-input"
                          type="text"
                          value={referrerNameInput}
                          onChange={(e) => setReferrerNameInput(e.target.value)}
                          placeholder="Enter your full name"
                          className="h-10 rounded-xl bg-[#FAF9F6] focus:bg-white border-neutral-200 text-xs text-[#111111]"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label
                          htmlFor="referrer-upi-input"
                          className="text-xs font-semibold text-neutral-700 flex items-center gap-1"
                        >
                          <Zap className="h-3.5 w-3.5 text-[#FF3B00]" />
                          <span>Referring User UPI ID (VPA)</span>
                        </Label>
                        <div className="relative">
                          <Input
                            id="referrer-upi-input"
                            type="text"
                            value={referrerUpiInput}
                            onChange={(e) => {
                              setReferrerUpiInput(e.target.value);
                              if (upiError) setUpiError(null);
                            }}
                            placeholder="e.g., partner@okicici"
                            className="h-10 rounded-xl bg-[#FAF9F6] focus:bg-white border-neutral-200 font-mono text-xs text-[#111111] pr-9"
                            autoComplete="off"
                          />
                          <Lock className="h-3.5 w-3.5 text-neutral-400 absolute right-3 top-1/2 -translate-y-1/2" />
                        </div>
                      </div>
                    </div>

                    {/* Referred Person Details */}
                    <div className="rounded-2xl border border-neutral-200/90 bg-white p-4 sm:p-5 space-y-3 shadow-2xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 text-xs font-bold text-[#111111]">
                          <Users className="h-4 w-4 text-emerald-600" />
                          02. Referred Person Details
                        </span>
                        <span className="text-[11px] text-neutral-400">
                          Optional to check · Required to register
                        </span>
                      </div>
                      <div className="space-y-1">
                        <Label
                          htmlFor="referred-name-input"
                          className="text-xs font-semibold text-neutral-700"
                        >
                          Referred Person Full Name
                        </Label>
                        <Input
                          id="referred-name-input"
                          type="text"
                          value={referredNameInput}
                          onChange={(e) => setReferredNameInput(e.target.value)}
                          placeholder="Enter referred user name"
                          className="h-10 rounded-xl bg-[#FAF9F6] focus:bg-white border-neutral-200 text-xs text-[#111111]"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label
                          htmlFor="referred-upi-input"
                          className="text-xs font-semibold text-neutral-700"
                        >
                          Referred Person UPI ID (VPA)
                        </Label>
                        <div className="relative">
                          <Input
                            id="referred-upi-input"
                            type="text"
                            value={referredUpiInput}
                            onChange={(e) => {
                              setReferredUpiInput(e.target.value);
                              if (upiError) setUpiError(null);
                            }}
                            placeholder="e.g., friend@okhdfcbank"
                            className="h-10 rounded-xl bg-[#FAF9F6] focus:bg-white border-neutral-200 font-mono text-xs text-[#111111] pr-9"
                            autoComplete="off"
                          />
                          <Lock className="h-3.5 w-3.5 text-neutral-400 absolute right-3 top-1/2 -translate-y-1/2" />
                        </div>
                      </div>
                    </div>
                  </div>

                  {upiError && (
                    <div
                      role="alert"
                      className="flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700"
                    >
                      <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
                      <span>{upiError}</span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <p className="text-[11px] text-neutral-500">
                      <ShieldCheck className="mr-1 inline h-3.5 w-3.5 text-emerald-600" />
                      Same-UPI self-referrals are automatically blocked for
                      attribution compliance.
                    </p>
                    <div className="flex flex-wrap items-center gap-2.5">
                      {(referredNameInput.trim() || referredUpiInput.trim()) && (
                        <button
                          type="button"
                          onClick={handleRegisterNewReferral}
                          className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-neutral-200 bg-white px-4 text-xs font-semibold text-[#111111] hover:border-[#FF3B00]/50 hover:text-[#FF3B00] transition-colors cursor-pointer"
                        >
                          <UserPlus className="h-3.5 w-3.5" />
                          <span>Register New Referral</span>
                        </button>
                      )}
                      <button
                        type="submit"
                        className="izanagi-primary-btn inline-flex h-10 items-center gap-2 rounded-xl px-5 text-white font-display font-bold text-xs cursor-pointer"
                      >
                        <span>Load Referral Status</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </form>
              </section>

              {/* Evaluation Output Workspace */}
              <div className="p-5 sm:p-8 bg-white">
                {!trackerEvaluation ? (
                  <div className="rounded-2xl border border-dashed border-neutral-200 bg-[#FAF9F6] p-8 sm:p-10 text-center space-y-3">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FFF0EB] text-[#FF3B00]">
                      <Share2 className="h-6 w-6" />
                    </div>
                    <h3 className="font-display text-base font-bold text-[#111111]">
                      Enter Referring Partner Details Above to Load Status
                    </h3>
                    <p className="mx-auto max-w-lg text-xs text-neutral-500 leading-relaxed">
                      Enter your full name and UPI ID above to inspect
                      authorized referrals, milestone qualifications, payout
                      eligibility, and verified INR settlements.
                    </p>
                  </div>
                ) : !trackerEvaluation.ok ? (
                  <section
                    role="alert"
                    className="rounded-2xl border border-rose-200 bg-rose-50 p-5 text-xs text-rose-700 space-y-2"
                  >
                    <div className="flex items-center gap-2 font-bold text-sm">
                      <Ban className="h-4 w-4 shrink-0" />
                      <span>
                        {trackerEvaluation.sameUpiCollisionBlocked
                          ? 'Same-UPI Self-Referral Blocked'
                          : 'Referral Validation Error'}
                      </span>
                    </div>
                    <p>{trackerEvaluation.error}</p>
                  </section>
                ) : (
                  <div className="space-y-6">
                    {trackerEvaluation.authorizedRecords.length > 0 ? (
                      <>
                        {/* Authorized Referrals Selector */}
                        <section className="rounded-2xl border border-neutral-200/80 bg-[#FAF9F6]/70 p-5 space-y-3.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <h3 className="font-display text-xs font-bold uppercase tracking-wider text-[#111111]">
                                Authorized Referrals for {verifiedReferrerName}{' '}
                                ({trackerEvaluation.referrerMaskedUpi}) —{' '}
                                {trackerEvaluation.authorizedRecords.length}{' '}
                                Record(s)
                              </h3>
                              <p className="text-[11px] text-neutral-500">
                                Showing only referrals attributed to your
                                verified UPI hash.
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setShowUnmaskedUpi((v) => !v)}
                              className="inline-flex items-center gap-1 text-xs font-semibold text-[#FF3B00] hover:underline cursor-pointer"
                            >
                              {showUnmaskedUpi ? (
                                <>
                                  <EyeOff className="h-3.5 w-3.5" /> Mask My UPI
                                </>
                              ) : (
                                <>
                                  <Eye className="h-3.5 w-3.5" /> Reveal My UPI
                                </>
                              )}
                            </button>
                          </div>

                          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                            {trackerEvaluation.authorizedRecords.map((rec) => {
                              const isSelected =
                                focusedRecord?.referralId === rec.referralId;
                              return (
                                <button
                                  key={rec.referralId}
                                  type="button"
                                  onClick={() =>
                                    setSelectedReferralId(rec.referralId)
                                  }
                                  className={cn(
                                    'flex items-center justify-between gap-3 rounded-xl border p-3.5 text-left transition-all cursor-pointer bg-white',
                                    isSelected
                                      ? 'border-[#FF3B00] ring-2 ring-[#FF3B00]/15 shadow-xs'
                                      : 'border-neutral-200/80 hover:border-neutral-300'
                                  )}
                                >
                                  <div className="space-y-1 min-w-0">
                                    <div className="flex items-center gap-2">
                                      <span className="font-mono text-xs font-bold text-[#111111]">
                                        {rec.referralId}
                                      </span>
                                      <span className="rounded-md bg-neutral-100 px-1.5 py-0.5 font-mono text-[10px] text-neutral-600">
                                        {rec.offerId}
                                      </span>
                                    </div>
                                    <p className="truncate text-xs font-medium text-neutral-700">
                                      Referred: {rec.referredUserName} (
                                      {rec.referredUserMaskedUpi})
                                    </p>
                                    <p className="text-[11px] text-neutral-500">
                                      Latest: {rec.latestEventName}
                                    </p>
                                  </div>

                                  <div className="text-right shrink-0 space-y-1">
                                    <span
                                      className={cn(
                                        'inline-block rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase',
                                        rec.currentReferralStatus ===
                                          'Qualified & Approved'
                                          ? 'bg-emerald-50 text-emerald-700'
                                          : rec.currentReferralStatus ===
                                              'Rejected (Policy Violation)'
                                            ? 'bg-rose-50 text-rose-700'
                                            : 'bg-amber-50 text-amber-700'
                                      )}
                                    >
                                      {rec.currentReferralStatus}
                                    </span>
                                    <p className="font-mono text-xs font-bold text-[#111111]">
                                      {formatINR(rec.configuredReferralPayoutInr)}
                                    </p>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </section>

                        {/* Focused Referral Record Overview, Timeline & Payout Breakdown */}
                        {focusedRecord && (
                          <>
                            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
                              <div className="rounded-2xl border border-neutral-200/80 bg-[#FAF9F6]/70 p-4">
                                <span className="text-[11px] font-semibold text-neutral-500">
                                  Referring Partner
                                </span>
                                <p className="mt-1 text-sm font-bold text-[#111111]">
                                  {focusedRecord.referringUserName}
                                </p>
                                <p className="font-mono text-xs text-neutral-600">
                                  {showUnmaskedUpi
                                    ? verifiedReferrerUpi
                                    : focusedRecord.referringUserMaskedUpi}
                                </p>
                              </div>

                              <div className="rounded-2xl border border-neutral-200/80 bg-[#FAF9F6]/70 p-4">
                                <span className="text-[11px] font-semibold text-neutral-500">
                                  Referred Participant
                                </span>
                                <p className="mt-1 text-sm font-bold text-[#111111]">
                                  {focusedRecord.referredUserName}
                                </p>
                                <p className="font-mono text-xs text-neutral-600">
                                  {focusedRecord.referredUserMaskedUpi}
                                </p>
                              </div>

                              <div className="rounded-2xl border border-neutral-200/80 bg-[#FAF9F6]/70 p-4">
                                <span className="text-[11px] font-semibold text-neutral-500">
                                  Current Milestone
                                </span>
                                <p className="mt-1 text-sm font-bold text-[#FF3B00]">
                                  {focusedRecord.latestEventName}
                                </p>
                                <p className="font-mono text-[11px] text-neutral-500">
                                  Updated: {focusedRecord.latestEventTimestamp}
                                </p>
                              </div>

                              <div className="rounded-2xl border border-neutral-200/80 bg-[#FAF9F6]/70 p-4">
                                <span className="text-[11px] font-semibold text-neutral-500">
                                  Referral Payout (INR)
                                </span>
                                <p className="mt-1 font-mono text-base font-extrabold text-emerald-600 tabular-nums">
                                  {formatINR(
                                    focusedRecord.configuredReferralPayoutInr
                                  )}
                                </p>
                                <p className="text-[11px] text-neutral-500">
                                  Settlement:{' '}
                                  <span className="font-semibold text-[#111111]">
                                    {focusedRecord.paymentStatus}
                                  </span>
                                </p>
                              </div>
                            </div>

                            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
                              {/* Left 7 Columns: Chronological Referral Timeline */}
                              <div className="lg:col-span-7 rounded-2xl border border-neutral-200/80 bg-white p-5 sm:p-6 space-y-5">
                                <div className="flex items-center justify-between gap-2 border-b border-neutral-100 pb-3.5">
                                  <div>
                                    <h3 className="font-display text-sm font-bold text-[#111111]">
                                      Referral Lifecycle &amp; Settlement Timeline
                                    </h3>
                                    <p className="text-xs text-neutral-500 mt-0.5">
                                      Attribution → Qualification → Eligibility
                                      → Verified INR Settlement
                                    </p>
                                  </div>
                                  <span className="rounded-lg bg-[#FFF0EB] px-2.5 py-1 font-mono text-xs font-bold text-[#FF3B00]">
                                    {focusedRecord.referralId}
                                  </span>
                                </div>

                                <div className="relative pl-6 space-y-4 before:absolute before:left-[11px] before:top-3 before:bottom-3 before:w-0.5 before:bg-neutral-200">
                                  {focusedRecord.timeline.map((step) => {
                                    const styles = getTimelineStatusStyles(
                                      step.status
                                    );
                                    return (
                                      <div
                                        key={step.id}
                                        className={cn(
                                          'relative rounded-xl border p-4 transition-all',
                                          styles.card
                                        )}
                                      >
                                        <div
                                          className={cn(
                                            'w-6 h-6 rounded-full border-2 flex items-center justify-center absolute -left-[31px] top-4 text-xs font-bold',
                                            styles.dot
                                          )}
                                        >
                                          {step.status === 'completed' ? (
                                            <CheckCircle2 className="h-3.5 w-3.5" />
                                          ) : step.status === 'current' ||
                                            step.status === 'sandbox_mock' ? (
                                            <Clock className="h-3.5 w-3.5" />
                                          ) : step.status === 'failed' ? (
                                            <AlertTriangle className="h-3.5 w-3.5" />
                                          ) : (
                                            <span className="h-1.5 w-1.5 rounded-full bg-current" />
                                          )}
                                        </div>

                                        <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                                          <div>
                                            <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-400 block">
                                              {step.stageCategory}
                                            </span>
                                            <h4 className="text-sm font-bold text-[#111111]">
                                              {step.eventName}
                                            </h4>
                                          </div>
                                          <span
                                            className={cn(
                                              'rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider border',
                                              styles.badge
                                            )}
                                          >
                                            {step.statusLabel}
                                          </span>
                                        </div>

                                        <p className="text-xs text-neutral-600 leading-relaxed">
                                          {step.detail}
                                        </p>

                                        {step.timestamp && (
                                          <div className="mt-2 font-mono text-[11px] text-neutral-500">
                                            Timestamp: {step.timestamp}
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>

                              {/* Right 5 Columns: Payout Details & Session Telemetry */}
                              <div className="lg:col-span-5 space-y-6">
                                <div className="rounded-2xl border border-neutral-200/80 bg-[#FAF9F6]/70 p-5 space-y-4">
                                  <div className="flex items-center justify-between border-b border-neutral-200/70 pb-3">
                                    <h3 className="font-display text-sm font-bold text-[#111111] flex items-center gap-1.5">
                                      <IndianRupee className="h-4 w-4 text-emerald-600" />
                                      Referral Payout Details (INR)
                                    </h3>
                                  </div>

                                  <div className="space-y-2.5 text-xs">
                                    <div className="flex items-center justify-between py-2 border-b border-neutral-200/60">
                                      <span className="text-neutral-500">
                                        Configured Reward
                                      </span>
                                      <span className="font-mono font-bold text-sm text-emerald-600">
                                        {formatINR(
                                          focusedRecord.configuredReferralPayoutInr
                                        )}
                                      </span>
                                    </div>
                                    <div className="flex items-center justify-between py-2 border-b border-neutral-200/60">
                                      <span className="text-neutral-500">
                                        Qualifying Event
                                      </span>
                                      <span className="font-mono font-semibold text-[#111111]">
                                        {focusedRecord.applicablePayableEvent}
                                      </span>
                                    </div>
                                    <div className="flex items-center justify-between py-2 border-b border-neutral-200/60">
                                      <span className="text-neutral-500">
                                        Attribution Status
                                      </span>
                                      <span className="font-semibold text-[#111111]">
                                        {focusedRecord.currentReferralStatus}
                                      </span>
                                    </div>
                                    <div className="flex items-center justify-between py-2 border-b border-neutral-200/60">
                                      <span className="text-neutral-500">
                                        Qualification
                                      </span>
                                      <span
                                        className={cn(
                                          'font-semibold',
                                          focusedRecord.qualificationStatus ===
                                            'Qualified'
                                            ? 'text-emerald-600'
                                            : focusedRecord.qualificationStatus ===
                                                'Disqualified'
                                              ? 'text-rose-600'
                                              : 'text-[#FF3B00]'
                                        )}
                                      >
                                        {focusedRecord.qualificationStatus}
                                      </span>
                                    </div>
                                    <div className="flex items-center justify-between py-2 border-b border-neutral-200/60">
                                      <span className="text-neutral-500">
                                        Payout Eligibility
                                      </span>
                                      <span className="font-semibold text-[#111111]">
                                        {focusedRecord.payoutEligibilityStatus}
                                      </span>
                                    </div>
                                    <div className="flex items-center justify-between py-2 border-b border-neutral-200/60">
                                      <span className="text-neutral-500">
                                        Settlement Status
                                      </span>
                                      <span
                                        className={cn(
                                          'font-semibold',
                                          focusedRecord.paymentStatus === 'Paid'
                                            ? 'text-emerald-600'
                                            : focusedRecord.paymentStatus ===
                                                  'Reversed' ||
                                                focusedRecord.paymentStatus ===
                                                  'Failed'
                                              ? 'text-rose-600'
                                              : 'text-[#FF3B00]'
                                        )}
                                      >
                                        {focusedRecord.paymentStatus}
                                      </span>
                                    </div>
                                    <div className="flex items-center justify-between py-2">
                                      <span className="text-neutral-500">
                                        Gateway Reference
                                      </span>
                                      <span className="font-mono text-[#111111]">
                                        {
                                          focusedRecord.paymentTransactionReference
                                        }
                                      </span>
                                    </div>
                                  </div>
                                </div>

                                {/* Session Context Card */}
                                <div className="rounded-2xl border border-neutral-200/80 bg-[#FAF9F6]/70 p-5 space-y-3">
                                  <div className="flex items-center justify-between">
                                    <span className="font-display text-xs font-bold text-[#111111] flex items-center gap-1.5">
                                      <Globe className="h-3.5 w-3.5 text-[#FF3B00]" />
                                      Session Verification Context
                                    </span>
                                    {sessionToken && (
                                      <span className="rounded-md bg-emerald-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-700">
                                        Ref: {sessionToken.slice(0, 12)}…
                                      </span>
                                    )}
                                  </div>

                                  {loadingContext ? (
                                    <div className="flex items-center gap-2 text-xs text-neutral-500 py-2">
                                      <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#FF3B00]" />
                                      Resolving session metadata…
                                    </div>
                                  ) : (
                                    <div className="grid grid-cols-2 gap-2.5 text-xs">
                                      <div className="rounded-xl border border-neutral-200/80 bg-white p-2.5">
                                        <span className="text-[10px] text-neutral-500 block">
                                          Client IP (Masked)
                                        </span>
                                        <span className="font-mono font-semibold text-[#111111]">
                                          {serverContext?.maskedIp || 'Masked'}
                                        </span>
                                      </div>
                                      <div className="rounded-xl border border-neutral-200/80 bg-white p-2.5">
                                        <span className="text-[10px] text-neutral-500 flex items-center gap-1">
                                          <Laptop className="h-3 w-3" /> Device /
                                          OS
                                        </span>
                                        <span className="font-semibold text-[#111111]">
                                          {serverContext?.device || 'Desktop'} ·{' '}
                                          {serverContext?.os || 'Detected'}
                                        </span>
                                      </div>
                                    </div>
                                  )}

                                  <p className="text-[11px] text-neutral-500 leading-relaxed">
                                    {serverContext?.privacyNotice ||
                                      'Client IP and device context are verified securely for anti-fraud and Same-UPI duplicate prevention.'}
                                  </p>
                                </div>
                              </div>
                            </div>
                          </>
                        )}
                      </>
                    ) : (
                      <section className="rounded-2xl border border-neutral-200/80 bg-[#FAF9F6] p-7 text-center space-y-2.5">
                        <Users className="mx-auto h-7 w-7 text-[#FF3B00]" />
                        <h3 className="font-display text-sm font-bold text-[#111111]">
                          No Existing Referrals Found for {verifiedReferrerName}{' '}
                          ({trackerEvaluation.referrerMaskedUpi}) on{' '}
                          {activeCampaign?.name}
                        </h3>
                        <p className="mx-auto max-w-lg text-xs text-neutral-500">
                          Enter a Referred Person&apos;s Name and UPI ID in Box
                          02 above and click &ldquo;Register New Referral&rdquo;
                          to attribute a new referral under this campaign.
                        </p>
                      </section>
                    )}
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
          CrosX Partner Referral Network · Verified INR Commission Tracking
        </div>
        <Link
          href="/track/campaign"
          className="hover:text-[#111111] transition-colors inline-flex items-center gap-1 font-medium"
        >
          <span>Open Campaign Tracker</span>
          <ArrowRight className="h-3.5 w-3.5 text-[#FF3B00]" />
        </Link>
      </footer>
    </div>
  );
}

export default function UniversalReferralTrackerPage() {
  return (
    <Suspense
      fallback={
        <div className="izanagi-aurora-canvas min-h-screen flex items-center justify-center p-6">
          <div className="flex items-center gap-2.5 text-sm text-neutral-600">
            <RefreshCw className="h-4 w-4 animate-spin text-[#FF3B00]" />
            Loading Referral Tracker…
          </div>
        </div>
      }
    >
      <UniversalReferralTrackerContent />
    </Suspense>
  );
}
