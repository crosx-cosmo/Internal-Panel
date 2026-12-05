'use client';

import React, { useState, useEffect, useMemo, useRef, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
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
  Sparkles,
  Eye,
  EyeOff,
  Award,
  Ban,
  Compass,
} from 'lucide-react';
import { useCrosXStore } from '@/lib/store-context';
import {
  formatINR,
  validateAndNormalizeUpiId,
  evaluateUniversalReferralTracker,
  getCampaignEffectiveReferralPayoutInINR,
  type TrackerTimelineMilestoneStatus,
  type AuthorizedReferralTrackerRecordView,
} from '@/lib/crosx-logic';
import { ThemedSelect } from '@/components/ui/themed-select';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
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

function getTimelineStatusStyles(status: TrackerTimelineMilestoneStatus) {
  switch (status) {
    case 'completed':
      return {
        dot: 'border-emerald-500 bg-emerald-500 text-white',
        badge: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
        card: 'border-emerald-500/25 bg-emerald-500/[0.03]',
      };
    case 'current':
      return {
        dot: 'border-amber-500 bg-amber-500 text-white ring-4 ring-amber-500/15',
        badge: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25',
        card: 'border-amber-500/35 bg-amber-500/[0.04]',
      };
    case 'sandbox_mock':
      return {
        dot: 'border-indigo-500 bg-indigo-500 text-white',
        badge: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/25',
        card: 'border-indigo-500/30 bg-indigo-500/[0.04]',
      };
    case 'failed':
      return {
        dot: 'border-rose-500 bg-rose-500 text-white',
        badge: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25',
        card: 'border-rose-500/30 bg-rose-500/[0.04]',
      };
    default:
      return {
        dot: 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-900 text-slate-500',
        badge: 'bg-slate-500/10 text-slate-600 dark:text-slate-400 border-slate-500/20',
        card: 'border-slate-200/80 dark:border-slate-800/80 bg-white/50 dark:bg-slate-900/30',
      };
  }
}

function UniversalReferralTrackerContent() {
  const searchParams = useSearchParams();
  const {
    campaigns,
    referrals,
    submissions,
    payments,
    settings,
    addReferral,
    recordTrackedClick,
    recordUniversalTrackerOpen,
  } = useCrosXStore();
  const didRecordOpenRef = useRef(false);

  const urlCampaignId = searchParams.get('campaign_id') || searchParams.get('cid') || '';
  const urlOfferId = searchParams.get('offer_id') || searchParams.get('oid') || '';
  const urlRefCode = searchParams.get('ref_code') || searchParams.get('ref') || '';

  // Eligible referral campaigns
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
    initialMatchedCampaign?.id || eligibleReferralCampaigns[0]?.id || 'CMP-8492'
  );

  useEffect(() => {
    if (initialMatchedCampaign) {
      setSelectedCampaignId(initialMatchedCampaign.id);
    }
  }, [initialMatchedCampaign]);

  const activeCampaign = useMemo(
    () => campaigns.find((c) => c.id === selectedCampaignId) || null,
    [campaigns, selectedCampaignId]
  );

  const invalidPreselectedCampaign = useMemo(() => {
    if ((urlCampaignId || urlOfferId) && !initialMatchedCampaign) {
      return urlOfferId || urlCampaignId;
    }
    return null;
  }, [urlCampaignId, urlOfferId, initialMatchedCampaign]);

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

  // Fetch server-side IP & device context and record universal_referral_tracker_open
  const [serverContext, setServerContext] = useState<ServerClientContext | null>(null);
  const [loadingContext, setLoadingContext] = useState<boolean>(true);

  useEffect(() => {
    let active = true;
    setLoadingContext(true);
    const qs = new URLSearchParams({
      event_type: 'universal_referral_tracker_open',
    });
    if (initialMatchedCampaign?.id) qs.set('campaign_id', initialMatchedCampaign.id);
    if (initialMatchedCampaign?.offerId) qs.set('offer_id', initialMatchedCampaign.offerId);

    fetch(`/api/tracker/context?${qs.toString()}`, { cache: 'no-store' })
      .then((res) => res.json())
      .then((data) => {
        if (active && data?.ok && data.clientContext) {
          setServerContext(data.clientContext);
          if (!didRecordOpenRef.current) {
            didRecordOpenRef.current = true;
            recordUniversalTrackerOpen({
              eventType: 'universal_referral_tracker_open',
              ipAddress: data.clientContext.resolvedIp,
              visitorFingerprintOverride: data.visitorFingerprint,
              campaignId: initialMatchedCampaign?.id ?? null,
              offerId: initialMatchedCampaign?.offerId ?? null,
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
            campaignId: initialMatchedCampaign?.id ?? null,
            offerId: initialMatchedCampaign?.offerId ?? null,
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
  const [selectedReferralId, setSelectedReferralId] = useState<string | null>(null);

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

  const focusedRecord: AuthorizedReferralTrackerRecordView | null = useMemo(() => {
    if (!trackerEvaluation || trackerEvaluation.authorizedRecords.length === 0) {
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
      // Fallback to deterministic local validation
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
        os: serverContext?.os || 'macOS 15',
        device: serverContext?.device || 'Desktop',
        ipAddress: serverContext?.resolvedIp || '103.21.244.14',
      });
    }

    toast.success(
      `Referral Tracker synced for ${referrerValidation.maskedUpi} on ${activeCampaign?.name || selectedCampaignId}`
    );
  };

  // Register a new Referral Attribution record when Referred Name + Referred UPI are provided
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

    // Prevent duplicate referral attribution for the same referred UPI + campaign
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

    toast.success(
      `Referral ${created.id} attributed (${referredCheck.maskedUpi}). Qualification and payout remain locked until the referred user completes "${effectiveReferralReward.eventIdentifier}".`
    );
  };

  const handleLoadQuickDemoReferrer = (demo: {
    referrerName: string;
    referrerUpi: string;
    referredName?: string;
    referredUpi?: string;
    campaignId: string;
    label: string;
  }) => {
    setSelectedCampaignId(demo.campaignId);
    setReferrerNameInput(demo.referrerName);
    setReferrerUpiInput(demo.referrerUpi);
    setReferredNameInput(demo.referredName || '');
    setReferredUpiInput(demo.referredUpi || '');
    setUpiError(null);
    setSelectedReferralId(null);

    const refCheck = validateAndNormalizeUpiId(demo.referrerUpi);
    const targetCheck = demo.referredUpi
      ? validateAndNormalizeUpiId(demo.referredUpi)
      : { valid: false, normalizedUpi: '' };

    if (refCheck.valid) {
      setVerifiedReferrerName(demo.referrerName);
      setVerifiedReferrerUpi(refCheck.normalizedUpi);
      setVerifiedReferredName(demo.referredName || '');
      setVerifiedReferredUpi(targetCheck.valid ? targetCheck.normalizedUpi : '');
      toast.info(`Loaded persisted referral profile: ${demo.label}`);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 dark:bg-[#070B12] dark:text-slate-100">
      {/* Top User-Facing Tracker Header (No Internal Sidebar Exposed) */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-md dark:border-slate-800/80 dark:bg-[#0B101B]/95">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-amber-600 text-white shadow-xs">
              <Share2 className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>CrosX Attribution Network</span>
                <span aria-hidden="true">·</span>
                <span>INR Verified Referral Ledger</span>
              </div>
              <h1 className="text-sm font-bold tracking-tight text-slate-900 sm:text-base dark:text-white">
                Universal Referral Tracker
              </h1>
            </div>
          </div>

          <nav
            aria-label="Referral tracker navigation"
            className="flex flex-wrap items-center gap-3 text-xs"
          >
            <Link
              href={`/track/campaign${activeCampaign ? `?offer_id=${encodeURIComponent(activeCampaign.offerId)}&campaign_id=${encodeURIComponent(activeCampaign.id)}` : ''}`}
              className="inline-flex items-center gap-1.5 font-medium text-slate-600 hover:text-blue-600 hover:underline dark:text-slate-300 dark:hover:text-blue-400"
            >
              <Compass className="h-3.5 w-3.5 text-blue-600 dark:text-blue-400" />
              <span>Switch to Universal Campaign Tracker</span>
            </Link>
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
        {urlSanitizedWarning && (
          <div
            role="alert"
            className="flex items-center gap-2.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-800 dark:text-amber-300"
          >
            <Lock className="h-4 w-4 shrink-0" />
            <span>
              Security Protection: Sensitive UPI or personal query parameters were automatically stripped from the URL. UPI details are never transmitted or stored in URLs.
            </span>
          </div>
        )}

        {invalidPreselectedCampaign && (
          <div
            role="alert"
            className="flex items-start gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-800 dark:text-amber-300"
          >
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold">
                Unrecognized Referral Campaign Identifier ({invalidPreselectedCampaign}):
              </span>{' '}
              Please select an active referral campaign below.
            </div>
          </div>
        )}

        {/* Step 1: Referral Campaign Context & Participant UPI Verification Card */}
        <section
          aria-labelledby="referral-entry-heading"
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs sm:p-6 dark:border-slate-800 dark:bg-[#0D131F]"
        >
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between border-b border-slate-200/80 pb-5 dark:border-slate-800/80">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                  {activeCampaign?.id || 'NO-CAMPAIGN'}
                </span>
                <span className="rounded bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  Offer: {activeCampaign?.offerId || '—'}
                </span>
                {effectiveReferralReward.isCustomOverride && (
                  <span className="rounded bg-blue-500/10 px-2 py-0.5 text-[11px] font-semibold text-blue-700 dark:text-blue-300">
                    Custom Event Referral Override Active
                  </span>
                )}
              </div>
              <h2
                id="referral-entry-heading"
                className="text-lg font-bold tracking-tight text-slate-900 sm:text-xl dark:text-white"
              >
                {activeCampaign?.name || 'Select an Eligible Referral Campaign'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Brand: <span className="font-semibold text-slate-700 dark:text-slate-200">{activeCampaign?.brand || '—'}</span>
                {' · '}
                Configured Referral Payout:{' '}
                <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                  {formatINR(effectiveReferralReward.amountInr)}
                </span>
                {' · '}
                Qualifying Event:{' '}
                <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">
                  {effectiveReferralReward.eventIdentifier}
                </span>
              </p>
            </div>

            <div className="w-full lg:w-80 shrink-0">
              <Label className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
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

          <form onSubmit={handleVerifyReferralIdentity} className="mt-5 space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {/* Referrer Details */}
              <div className="rounded-lg border border-slate-200/80 bg-slate-50/60 p-4 space-y-3 dark:border-slate-800/80 dark:bg-[#090D16]/60">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                    <Award className="h-3.5 w-3.5 text-amber-500" />
                    1. Referring User (Your Details)
                  </span>
                  <span className="text-[10px] font-semibold text-red-500">Required</span>
                </div>
                <div>
                  <Label htmlFor="referrer-name-input" className="text-xs">
                    Referring User Full Name
                  </Label>
                  <Input
                    id="referrer-name-input"
                    type="text"
                    value={referrerNameInput}
                    onChange={(e) => setReferrerNameInput(e.target.value)}
                    placeholder="e.g., Vikramaditya Rao"
                    className="mt-1"
                  />
                </div>
                <div>
                  <Label htmlFor="referrer-upi-input" className="text-xs">
                    Referring User UPI ID (VPA)
                  </Label>
                  <div className="relative mt-1">
                    <Input
                      id="referrer-upi-input"
                      type="text"
                      value={referrerUpiInput}
                      onChange={(e) => {
                        setReferrerUpiInput(e.target.value);
                        if (upiError) setUpiError(null);
                      }}
                      placeholder="e.g., vikram@okicici"
                      className="font-mono text-xs pr-9"
                      autoComplete="off"
                    />
                    <Lock className="h-3.5 w-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  </div>
                </div>
              </div>

              {/* Referred Person Details */}
              <div className="rounded-lg border border-slate-200/80 bg-slate-50/60 p-4 space-y-3 dark:border-slate-800/80 dark:bg-[#090D16]/60">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200">
                    <Users className="h-3.5 w-3.5 text-blue-500" />
                    2. Referred Person Details
                  </span>
                  <span className="text-[10px] text-slate-500">
                    Optional to inspect · Required to register new referral
                  </span>
                </div>
                <div>
                  <Label htmlFor="referred-name-input" className="text-xs">
                    Referred Person Full Name
                  </Label>
                  <Input
                    id="referred-name-input"
                    type="text"
                    value={referredNameInput}
                    onChange={(e) => setReferredNameInput(e.target.value)}
                    placeholder="e.g., Sanya Malhotra"
                    className="mt-1"
                  />
                </div>
                <div>
                  <Label htmlFor="referred-upi-input" className="text-xs">
                    Referred Person UPI ID (VPA)
                  </Label>
                  <div className="relative mt-1">
                    <Input
                      id="referred-upi-input"
                      type="text"
                      value={referredUpiInput}
                      onChange={(e) => {
                        setReferredUpiInput(e.target.value);
                        if (upiError) setUpiError(null);
                      }}
                      placeholder="e.g., sanya@okhdfcbank"
                      className="font-mono text-xs pr-9"
                      autoComplete="off"
                    />
                    <Lock className="h-3.5 w-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
                  </div>
                </div>
              </div>
            </div>

            {upiError && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-600 dark:text-red-400"
              >
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{upiError}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                <ShieldCheck className="mr-1 inline h-3.5 w-3.5 text-emerald-600" />
                Same-UPI self-referrals are automatically blocked. Entering a UPI ID does not verify bank account ownership.
              </p>
              <div className="flex flex-wrap items-center gap-2">
                {(referredNameInput.trim() || referredUpiInput.trim()) && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleRegisterNewReferral}
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    <span>Register New Referral Attribution</span>
                  </Button>
                )}
                <Button type="submit">
                  <span>Load Referral Status</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          </form>

          {/* Persisted Referral Ledger Status */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/70 bg-slate-50/70 px-3.5 py-2.5 text-[11px] dark:border-slate-800/80 dark:bg-[#090D16]/70">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-slate-600 dark:text-slate-400 flex items-center gap-1">
                <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                Persisted Referral Ledger:
              </span>
              {referrals.length === 0 ? (
                <span className="text-slate-500 dark:text-slate-400">
                  No referrals registered yet. Enter Referrer & Referred Person UPI details above to register live referral attribution.
                </span>
              ) : (
                referrals.slice(0, 4).map((ref) => (
                  <button
                    key={ref.id}
                    type="button"
                    onClick={() => {
                      setSelectedCampaignId(ref.campaignId);
                      setReferrerNameInput(ref.referrerName);
                    }}
                    className="rounded border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] text-slate-700 hover:border-amber-500 hover:text-amber-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                  >
                    {ref.id} · {ref.referrerName} → {ref.referredUserName} ({ref.status})
                  </button>
                ))
              )}
            </div>
          </div>
        </section>

        {/* Step 2: Evaluation Output */}
        {!trackerEvaluation ? (
          <section className="rounded-xl border border-dashed border-slate-300 bg-white/60 p-8 text-center dark:border-slate-800 dark:bg-[#0D131F]/50">
            <Share2 className="mx-auto h-8 w-8 text-amber-600 dark:text-amber-400" />
            <h3 className="mt-3 text-sm font-bold text-slate-900 dark:text-white">
              Enter Referring Participant Details Above to Load Referral Status
            </h3>
            <p className="mx-auto mt-1 max-w-lg text-xs text-slate-500 dark:text-slate-400">
              Enter your name and UPI ID (or choose one of the persisted referrer records above) to inspect referral attribution, qualification milestones, payout eligibility, and verified INR settlement status.
            </p>
          </section>
        ) : !trackerEvaluation.ok ? (
          <section
            role="alert"
            className="rounded-xl border border-red-500/40 bg-red-500/10 p-5 text-xs text-red-700 dark:text-red-300 space-y-2"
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
            {/* Multiple Attributed Referrals Selector */}
            {trackerEvaluation.authorizedRecords.length > 0 ? (
              <>
                <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-[#0D131F] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white">
                        Authorized Referrals Attributed to {verifiedReferrerName} ({trackerEvaluation.referrerMaskedUpi}) — {trackerEvaluation.authorizedRecords.length} Record(s)
                      </h3>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Record-level access control enforced: only referrals attributed to your verified UPI hash are shown.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowUnmaskedUpi((v) => !v)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-amber-600 hover:underline dark:text-amber-400"
                    >
                      {showUnmaskedUpi ? (
                        <>
                          <EyeOff className="h-3.5 w-3.5" /> Mask My UPI
                        </>
                      ) : (
                        <>
                          <Eye className="h-3.5 w-3.5" /> Reveal My Entered UPI
                        </>
                      )}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {trackerEvaluation.authorizedRecords.map((rec) => {
                      const isSelected = focusedRecord?.referralId === rec.referralId;
                      return (
                        <button
                          key={rec.referralId}
                          type="button"
                          onClick={() => setSelectedReferralId(rec.referralId)}
                          className={cn(
                            'flex items-center justify-between gap-3 rounded-lg border p-3.5 text-left transition-all cursor-pointer',
                            isSelected
                              ? 'border-amber-500 bg-amber-500/[0.06] ring-2 ring-amber-500/15'
                              : 'border-slate-200/80 hover:border-slate-300 dark:border-slate-800/80 dark:hover:border-slate-700'
                          )}
                        >
                          <div className="space-y-1 min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                                {rec.referralId}
                              </span>
                              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                {rec.offerId}
                              </span>
                            </div>
                            <p className="truncate text-xs font-medium text-slate-700 dark:text-slate-200">
                              Referred: {rec.referredUserName} ({rec.referredUserMaskedUpi})
                            </p>
                            <p className="text-[11px] text-slate-500">
                              Latest: {rec.latestEventName}
                            </p>
                          </div>

                          <div className="text-right shrink-0 space-y-1">
                            <span
                              className={cn(
                                'inline-block rounded px-2 py-0.5 text-[10px] font-semibold uppercase',
                                rec.currentReferralStatus === 'Qualified & Approved'
                                  ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                  : rec.currentReferralStatus === 'Rejected (Policy Violation)'
                                    ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300'
                                    : 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
                              )}
                            >
                              {rec.currentReferralStatus}
                            </span>
                            <p className="font-mono text-xs font-bold text-slate-900 dark:text-white">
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
                    {/* 4-Card Referral Overview */}
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0D131F]">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          Referring User Summary
                        </span>
                        <p className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
                          {focusedRecord.referringUserName}
                        </p>
                        <p className="font-mono text-xs text-slate-600 dark:text-slate-300">
                          {showUnmaskedUpi
                            ? verifiedReferrerUpi
                            : focusedRecord.referringUserMaskedUpi}
                        </p>
                      </div>

                      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0D131F]">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          Referred User Summary
                        </span>
                        <p className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
                          {focusedRecord.referredUserName}
                        </p>
                        <p className="font-mono text-xs text-slate-600 dark:text-slate-300">
                          {focusedRecord.referredUserMaskedUpi}
                        </p>
                      </div>

                      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0D131F]">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          Current Referral Milestone
                        </span>
                        <p className="mt-1 text-sm font-bold text-amber-600 dark:text-amber-400">
                          {focusedRecord.latestEventName}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500">
                          Updated: {focusedRecord.latestEventTimestamp}
                        </p>
                      </div>

                      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-[#0D131F]">
                        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          Configured Referral Payout
                        </span>
                        <p className="mt-1 font-mono text-base font-bold text-emerald-600 dark:text-emerald-400">
                          {formatINR(focusedRecord.configuredReferralPayoutInr)}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Settlement: <span className="font-semibold text-slate-800 dark:text-slate-200">{focusedRecord.paymentStatus}</span>
                        </p>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
                      {/* Left 7 Columns: Chronological Referral Timeline */}
                      <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-[#0D131F] space-y-5">
                        <div className="flex items-center justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-bold uppercase tracking-wider text-slate-900 dark:text-white">
                              Referral Lifecycle &amp; Settlement Timeline
                            </h3>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                              Tracks Referral Attribution → Qualification → Payout Eligibility → Verified Settlement
                            </p>
                          </div>
                          <span className="rounded bg-amber-500/10 px-2.5 py-1 font-mono text-xs font-semibold text-amber-700 dark:text-amber-300">
                            {focusedRecord.referralId}
                          </span>
                        </div>

                        <div className="relative pl-6 space-y-4 before:absolute before:left-[11px] before:top-3 before:bottom-3 before:w-0.5 before:bg-slate-200 dark:before:bg-slate-800">
                          {focusedRecord.timeline.map((step) => {
                            const styles = getTimelineStatusStyles(step.status);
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
                                    <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                                      {step.stageCategory}
                                    </span>
                                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                                      {step.eventName}
                                    </h4>
                                  </div>
                                  <span
                                    className={cn(
                                      'rounded px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider border',
                                      styles.badge
                                    )}
                                  >
                                    {step.statusLabel}
                                  </span>
                                </div>

                                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                  {step.detail}
                                </p>

                                {step.timestamp && (
                                  <div className="mt-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                    Timestamp: {step.timestamp}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      {/* Right 5 Columns: Referral Payout Details & Telemetry */}
                      <div className="lg:col-span-5 space-y-6">
                        <div className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-[#0D131F] space-y-4">
                          <div className="flex items-center justify-between">
                            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white flex items-center gap-1.5">
                              <IndianRupee className="h-4 w-4 text-emerald-500" />
                              Referral Payout Details (INR)
                            </h3>
                            {focusedRecord.isCustomPayoutOverride && (
                              <span className="rounded bg-blue-500/10 px-2 py-0.5 text-[10px] font-semibold text-blue-700 dark:text-blue-300">
                                Custom Event Override
                              </span>
                            )}
                          </div>

                          <div className="space-y-2.5 text-xs">
                            <div className="flex items-center justify-between py-2 border-b border-slate-200/60 dark:border-slate-800/60">
                              <span className="text-slate-500">Configured Referral Reward</span>
                              <span className="font-mono font-bold text-sm text-emerald-600 dark:text-emerald-400">
                                {formatINR(focusedRecord.configuredReferralPayoutInr)}
                              </span>
                            </div>
                            <div className="flex items-center justify-between py-2 border-b border-slate-200/60 dark:border-slate-800/60">
                              <span className="text-slate-500">Qualification Milestone</span>
                              <span className="font-mono font-semibold text-slate-900 dark:text-white">
                                {focusedRecord.applicablePayableEvent}
                              </span>
                            </div>
                            <div className="flex items-center justify-between py-2 border-b border-slate-200/60 dark:border-slate-800/60">
                              <span className="text-slate-500">1. Referral Attribution</span>
                              <span className="font-semibold text-slate-900 dark:text-white">
                                {focusedRecord.currentReferralStatus}
                              </span>
                            </div>
                            <div className="flex items-center justify-between py-2 border-b border-slate-200/60 dark:border-slate-800/60">
                              <span className="text-slate-500">2. Qualification Status</span>
                              <span
                                className={cn(
                                  'font-semibold',
                                  focusedRecord.qualificationStatus === 'Qualified'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : focusedRecord.qualificationStatus === 'Disqualified'
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : 'text-amber-600 dark:text-amber-400'
                                )}
                              >
                                {focusedRecord.qualificationStatus}
                              </span>
                            </div>
                            <div className="flex items-center justify-between py-2 border-b border-slate-200/60 dark:border-slate-800/60">
                              <span className="text-slate-500">3. Payout Eligibility</span>
                              <span className="font-semibold text-slate-900 dark:text-white">
                                {focusedRecord.payoutEligibilityStatus}
                              </span>
                            </div>
                            <div className="flex items-center justify-between py-2 border-b border-slate-200/60 dark:border-slate-800/60">
                              <span className="text-slate-500">4. Payment Settlement</span>
                              <span
                                className={cn(
                                  'font-semibold',
                                  focusedRecord.paymentStatus === 'Paid'
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : focusedRecord.paymentStatus === 'Reversed' ||
                                        focusedRecord.paymentStatus === 'Failed'
                                      ? 'text-rose-600 dark:text-rose-400'
                                      : 'text-amber-600 dark:text-amber-400'
                                )}
                              >
                                {focusedRecord.paymentStatus}
                              </span>
                            </div>
                            <div className="flex items-center justify-between py-2">
                              <span className="text-slate-500">Gateway Reference</span>
                              <span className="font-mono text-slate-800 dark:text-slate-200">
                                {focusedRecord.paymentTransactionReference}
                              </span>
                            </div>
                          </div>

                          <div className="rounded-lg border border-amber-500/25 bg-amber-500/[0.05] p-3 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                            <span className="font-bold text-slate-900 dark:text-white block mb-0.5">
                              Strict Settlement Separation:
                            </span>
                            Referral attribution and qualification are tracked separately from payment settlement. A referral payout is marked Paid only when a verified payment record confirms bank/gateway settlement.
                          </div>
                        </div>

                        {/* Server-Resolved Client Telemetry Card */}
                        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-[#0D131F] space-y-3">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                              <Globe className="h-3.5 w-3.5 text-blue-500" />
                              Server-Resolved Telemetry
                            </span>
                            {sessionToken && (
                              <span className="rounded bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                                Token: {sessionToken.slice(0, 14)}…
                              </span>
                            )}
                          </div>

                          {loadingContext ? (
                            <div className="flex items-center gap-2 text-xs text-slate-500 py-2">
                              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                              Resolving server request headers…
                            </div>
                          ) : (
                            <div className="grid grid-cols-2 gap-2.5 text-xs">
                              <div className="rounded-lg border border-slate-200/60 bg-slate-50 p-2.5 dark:border-slate-800/60 dark:bg-slate-950/60">
                                <span className="text-[10px] text-slate-500 block">
                                  Client IP (Masked)
                                </span>
                                <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                                  {serverContext?.maskedIp || '103.21.*.*'}
                                </span>
                              </div>
                              <div className="rounded-lg border border-slate-200/60 bg-slate-50 p-2.5 dark:border-slate-800/60 dark:bg-slate-950/60">
                                <span className="text-[10px] text-slate-500 flex items-center gap-1">
                                  <Laptop className="h-3 w-3" /> Device / OS
                                </span>
                                <span className="font-semibold text-slate-800 dark:text-slate-200">
                                  {serverContext?.device || 'Desktop'} · {serverContext?.os || 'Linux'}
                                </span>
                              </div>
                            </div>
                          )}

                          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                            {serverContext?.privacyNotice ||
                              'Client IP and device telemetry are resolved server-side for anti-fraud and Same-IP/Same-UPI duplicate referral prevention.'}
                          </p>
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </>
            ) : (
              <section className="rounded-xl border border-slate-200 bg-white p-6 text-center dark:border-slate-800 dark:bg-[#0D131F] space-y-2">
                <Users className="mx-auto h-7 w-7 text-amber-500" />
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  No Existing Referrals Found for {verifiedReferrerName} ({trackerEvaluation.referrerMaskedUpi}) on {activeCampaign?.name}
                </h3>
                <p className="mx-auto max-w-lg text-xs text-slate-500 dark:text-slate-400">
                  Enter a Referred Person&apos;s Name and UPI ID in Box 2 above and click &ldquo;Register New Referral Attribution&rdquo; to attribute a new referral under this campaign.
                </p>
              </section>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

export default function UniversalReferralTrackerPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#070B12] flex items-center justify-center p-6">
          <div className="flex items-center gap-2.5 text-sm text-slate-500">
            <RefreshCw className="h-4 w-4 animate-spin text-amber-500" />
            Loading Universal Referral Tracker…
          </div>
        </div>
      }
    >
      <UniversalReferralTrackerContent />
    </Suspense>
  );
}
