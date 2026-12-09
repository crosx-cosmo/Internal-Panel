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
  FileCheck2,
  Compass,
  Copy,
  RefreshCw,
  Send,
  Sparkles,
  Eye,
  EyeOff,
} from 'lucide-react';
import { useCrosXStore } from '@/lib/store-context';
import {
  formatINR,
  validateAndNormalizeUpiId,
  evaluateUniversalCampaignTracker,
  buildDefaultTemplatePreviewValues,
  validateTemplatePreviewSubmission,
  getSelectOptionsForTemplateField,
  getCampaignUnitPayoutInINR,
  resolveCampaignEventDisplayName,
  type TrackerTimelineMilestoneStatus,
} from '@/lib/crosx-logic';
import { ThemedSelect } from '@/components/ui/themed-select';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/controls';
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
        text: 'text-emerald-700 dark:text-emerald-300',
        card: 'border-emerald-500/30 bg-emerald-500/[0.04] dark:border-emerald-500/25 dark:bg-emerald-500/[0.04]',
      };
    case 'current':
      return {
        dot: 'border-blue-600 bg-blue-600 text-white ring-4 ring-blue-500/20',
        text: 'text-blue-700 dark:text-blue-300',
        card: 'border-blue-500/40 bg-blue-500/[0.05] dark:border-blue-500/35 dark:bg-blue-500/[0.06]',
      };
    case 'failed':
      return {
        dot: 'border-red-500 bg-red-500 text-white',
        text: 'text-red-700 dark:text-red-300',
        card: 'border-red-500/40 bg-red-500/[0.05] dark:border-red-500/30 dark:bg-red-500/[0.05]',
      };
    case 'sandbox_mock':
      return {
        dot: 'border-amber-500 bg-amber-500 text-white',
        text: 'text-amber-700 dark:text-amber-300',
        card: 'border-amber-500/40 bg-amber-500/[0.05] dark:border-amber-500/30 dark:bg-amber-500/[0.05]',
      };
    default:
      return {
        dot: 'border-slate-300 bg-slate-100 text-slate-400 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-500',
        text: 'text-slate-500 dark:text-slate-400',
        card: 'border-slate-200/80 bg-white dark:border-slate-800 dark:bg-[#0D131F]',
      };
  }
}

function UniversalCampaignTrackerContent() {
  const searchParams = useSearchParams();
  const {
    campaigns,
    templates,
    submissions,
    conversions,
    payments,
    settings,
    addSubmission,
    recordTrackedClick,
    recordUniversalTrackerOpen,
  } = useCrosXStore();
  const didRecordOpenRef = useRef(false);

  // Resolve initial campaign from URL (?offer_id= or ?campaign_id=)
  const urlOfferId = searchParams.get('offer_id') || '';
  const urlCampaignId = searchParams.get('campaign_id') || '';
  const urlClickId = searchParams.get('c') || searchParams.get('click_id') || '';
  const urlSubId = searchParams.get('x') || searchParams.get('sub_id') || '';

  const eligibleCampaigns = useMemo(
    () => campaigns.filter((c) => c.status === 'active' || c.id === urlCampaignId || c.offerId === urlOfferId),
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
    return eligibleCampaigns[0] || campaigns[0];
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

  // Server-resolved IP & Device context
  const [clientContext, setClientContext] = useState<ServerClientContext | null>(
    null
  );
  const [loadingContext, setLoadingContext] = useState<boolean>(true);
  const [showUnmaskedOwnIp, setShowUnmaskedOwnIp] = useState<boolean>(false);

  // Lead intake form state when user wants to submit required template fields
  const [leadFormValues, setLeadFormValues] = useState<
    Record<string, string | boolean>
  >({});
  const [leadFormErrors, setLeadFormErrors] = useState<string[]>([]);

  // Strip any accidental UPI/PII parameters from the URL immediately
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    const forbiddenParams = ['upi', 'upi_id', 'vpa', 'email', 'phone'];
    let modified = false;
    for (const p of forbiddenParams) {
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

  // Sync selected campaign if URL query changes
  useEffect(() => {
    if (initialCampaign?.id) {
      setSelectedCampaignId(initialCampaign.id);
    }
  }, [initialCampaign?.id]);

  // Fetch server-resolved IP & device context and record universal_campaign_tracker_open
  useEffect(() => {
    let active = true;
    setLoadingContext(true);
    const qs = new URLSearchParams({
      event_type: 'universal_campaign_tracker_open',
    });
    if (initialCampaign?.id) qs.set('campaign_id', initialCampaign.id);
    if (initialCampaign?.offerId) qs.set('offer_id', initialCampaign.offerId);

    fetch(`/api/tracker/context?${qs.toString()}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((data) => {
        if (active && data?.ok && data.clientContext) {
          setClientContext(data.clientContext);
          if (!didRecordOpenRef.current) {
            didRecordOpenRef.current = true;
            recordUniversalTrackerOpen({
              eventType: 'universal_campaign_tracker_open',
              ipAddress: data.clientContext.resolvedIp,
              visitorFingerprintOverride: data.visitorFingerprint,
              campaignId: initialCampaign?.id ?? null,
              offerId: initialCampaign?.offerId ?? null,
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
            campaignId: initialCampaign?.id ?? null,
            offerId: initialCampaign?.offerId ?? null,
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

  const selectedCampaign = useMemo(
    () =>
      campaigns.find(
        (c) =>
          c.id === selectedCampaignId || c.offerId === selectedCampaignId
      ) || null,
    [campaigns, selectedCampaignId]
  );

  const boundTemplate = useMemo(
    () =>
      selectedCampaign
        ? templates.find((t) => t.id === selectedCampaign.templateId) || null
        : null,
    [selectedCampaign, templates]
  );

  // Initialize template form defaults when campaign/template changes
  useEffect(() => {
    if (boundTemplate) {
      setLeadFormValues(
        buildDefaultTemplatePreviewValues(boundTemplate.fields, true)
      );
      setLeadFormErrors([]);
    }
  }, [boundTemplate]);

  const campaignOptions = useMemo(
    () =>
      campaigns
        .filter((c) => c.status === 'active' || c.id === selectedCampaignId)
        .map((c) => ({
          label: `${c.name} (${c.offerId} · ${formatINR(getCampaignUnitPayoutInINR(c, settings.exchangeRates))})`,
          value: c.id,
        })),
    [campaigns, selectedCampaignId, settings.exchangeRates]
  );

  const trackerEvaluation = useMemo(() => {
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
        rates: settings.exchangeRates,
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
    settings.exchangeRates,
  ]);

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
          campaignId: selectedCampaign.id,
          offerId: selectedCampaign.offerId,
          upiId: validation.normalizedUpi,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setUpiError(data.error || 'Could not validate UPI ID with tracker service.');
        return;
      }

      setSessionToken(data.sessionToken);
      setSubmittedUpi(validation.normalizedUpi);
      if (data.clientContext) {
        setClientContext((prev) => ({
          ...(prev || data.clientContext),
          ...data.clientContext,
        }));
      }

      // Record tracked click if click tracking is enabled and not already recorded
      if (selectedCampaign.clickTrackingEnabled) {
        recordTrackedClick({
          campaignId: selectedCampaign.id,
          subId: urlSubId && !urlSubId.includes('{') ? urlSubId : 'universal_tracker',
          source: 'universal_campaign_tracker',
          os: data.clientContext?.os || 'macOS 15',
          device: data.clientContext?.device || 'Desktop',
          ipAddress: data.clientContext?.resolvedIp || '103.21.244.14',
        });
      }

      toast.success(
        `Associated masked VPA ${validation.maskedUpi} with ${selectedCampaign.offerId}`
      );
    } catch {
      setUpiError('Network error while verifying tracker session.');
    } finally {
      setIsVerifyingUpi(false);
    }
  };

  const handleQuickFillDemoUpi = (demoCampaignId: string, demoUpi: string) => {
    setSelectedCampaignId(demoCampaignId);
    setUpiInput(demoUpi);
    setUpiError(null);
    setSubmittedUpi(demoUpi);
    setSessionToken(`cx_tok_${demoCampaignId.toLowerCase()}_verified`);
  };

  const handleLeadIntakeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCampaign || !boundTemplate || !trackerEvaluation) return;

    if (trackerEvaluation.hasPersistedSubmission) {
      toast.error(
        `Duplicate submission blocked: submission ${trackerEvaluation.submissionId} is already recorded for ${trackerEvaluation.maskedUpi}.`
      );
      return;
    }

    const val = validateTemplatePreviewSubmission(
      boundTemplate.fields,
      leadFormValues
    );
    if (!val.valid) {
      const errs: string[] = [];
      if (val.missingFields.length > 0) {
        errs.push(`Missing required fields: ${val.missingFields.join(', ')}`);
      }
      if (val.invalidEmailFields.length > 0) {
        errs.push(`Invalid email format: ${val.invalidEmailFields.join(', ')}`);
      }
      setLeadFormErrors(errs);
      return;
    }

    setLeadFormErrors([]);
    const emailField = boundTemplate.fields.find((f) => f.type === 'email');
    const resolvedEmail = emailField
      ? String(val.normalizedValues[emailField.key] || 'participant@crosx.in')
      : 'participant@crosx.in';

    const createdSub = addSubmission({
      campaignId: selectedCampaign.id,
      clickId: trackerEvaluation.clickId,
      subId: trackerEvaluation.subId,
      source: 'universal_campaign_tracker',
      leadEmail: resolvedEmail,
      userData: {
        ...val.normalizedValues,
        upi_hash: trackerEvaluation.upiHash,
        upi_masked: trackerEvaluation.maskedUpi,
      },
      os: clientContext?.os || 'macOS 15',
      device: clientContext?.device || 'Desktop',
      ipAddress: clientContext?.resolvedIp || '103.21.244.14',
    });

    toast.success(
      `Submission ${createdSub.id} recorded! Your campaign timeline has been updated.`
    );
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900 dark:bg-[#070B12] dark:text-slate-100">
      {/* Top User-Facing Tracker Header (No Internal Sidebar Exposed) */}
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/95 backdrop-blur-md dark:border-slate-800/80 dark:bg-[#0B101B]/95">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 font-mono text-xs font-bold text-white shadow-xs">
              CX
            </div>
            <div>
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>CrosX Attribution Network</span>
                <span aria-hidden="true">·</span>
                <span>INR Verified Ledger</span>
              </div>
              <h1 className="text-sm font-bold tracking-tight text-slate-900 sm:text-base dark:text-white">
                Universal Campaign Tracker
              </h1>
            </div>
          </div>

          <nav
            aria-label="Tracker navigation"
            className="flex flex-wrap items-center gap-3 text-xs"
          >
            <Link
              href={`/track/referral${selectedCampaign ? `?offer_id=${encodeURIComponent(selectedCampaign.offerId)}&campaign_id=${encodeURIComponent(selectedCampaign.id)}` : ''}`}
              className="inline-flex items-center gap-1.5 font-medium text-slate-600 hover:text-blue-600 hover:underline dark:text-slate-300 dark:hover:text-blue-400"
            >
              <span>Switch to Universal Referral Tracker</span>
              <ArrowRight className="h-3.5 w-3.5" />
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

        {/* Step 1 & 2: Campaign Selector & UPI Entry Card */}
        <section
          aria-labelledby="tracker-entry-heading"
          className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs sm:p-6 dark:border-slate-800 dark:bg-[#0D131F]"
        >
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="max-w-2xl space-y-1">
              <div className="text-xs font-medium text-blue-600 dark:text-blue-400">
                Real-Time Campaign Event & Payout Status
              </div>
              <h2
                id="tracker-entry-heading"
                className="text-lg font-bold tracking-tight text-slate-900 sm:text-xl dark:text-white"
              >
                {selectedCampaign
                  ? `${selectedCampaign.name} (${selectedCampaign.offerId})`
                  : 'Select an Eligible Campaign'}
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                {selectedCampaign
                  ? `${selectedCampaign.brand} · ${selectedCampaign.category} · ${selectedCampaign.description}`
                  : 'Choose a campaign and enter your UPI ID to view your persisted event milestones and INR payout status.'}
              </p>
            </div>

            {selectedCampaign && (
              <div className="flex flex-wrap items-center gap-4 rounded-lg border border-slate-200/80 bg-slate-50 px-4 py-2.5 text-xs dark:border-slate-800 dark:bg-[#090D16]">
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Campaign / Offer ID
                  </div>
                  <div className="font-mono font-semibold text-slate-900 dark:text-white">
                    {selectedCampaign.id} · {selectedCampaign.offerId}
                  </div>
                </div>
                <div className="h-7 w-px bg-slate-200 dark:bg-slate-800" />
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Configured User Payout (INR)
                  </div>
                  <div className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                    {formatINR(
                      getCampaignUnitPayoutInINR(
                        selectedCampaign,
                        settings.exchangeRates
                      )
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          <form
            onSubmit={handleUpiSubmit}
            className="mt-5 grid grid-cols-1 gap-4 border-t border-slate-200/80 pt-5 md:grid-cols-12 dark:border-slate-800"
          >
            <div className="space-y-1.5 md:col-span-5">
              <Label htmlFor="universal-campaign-select">
                1. Eligible Campaign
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
              <Label htmlFor="universal-upi-input">
                2. Enter Your UPI ID (VPA)
              </Label>
              <Input
                id="universal-upi-input"
                type="text"
                autoComplete="off"
                placeholder="e.g. aarav@okicici or yourname@ybl"
                value={upiInput}
                onChange={(e) => {
                  setUpiInput(e.target.value);
                  if (upiError) setUpiError(null);
                }}
              />
            </div>

            <div className="flex items-end md:col-span-2">
              <Button
                type="submit"
                disabled={isVerifyingUpi}
                className="w-full h-9"
              >
                {isVerifyingUpi ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5" />
                )}
                <span>Track Status</span>
              </Button>
            </div>
          </form>

          {upiError && (
            <div
              role="alert"
              className="mt-3 flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-600 dark:text-red-400"
            >
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{upiError}</span>
            </div>
          )}

          {/* Persisted Submission Records Bar */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/70 bg-slate-50/70 px-3.5 py-2.5 text-[11px] dark:border-slate-800/80 dark:bg-[#090D16]/70">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-slate-600 dark:text-slate-400">
                Persisted Verification Ledger:
              </span>
              {submissions.length === 0 ? (
                <span className="text-slate-500 dark:text-slate-400">
                  No submissions recorded yet. Enter your UPI ID above to initiate real-time tracking.
                </span>
              ) : (
                submissions.slice(0, 4).map((sub) => {
                  const rawVpa =
                    typeof sub.userData?.upi_id === 'string'
                      ? sub.userData.upi_id
                      : '';
                  const maskedLabel =
                    typeof sub.userData?.upi_masked === 'string'
                      ? sub.userData.upi_masked
                      : sub.leadEmail;
                  return (
                    <button
                      key={sub.id}
                      type="button"
                      onClick={() => {
                        if (rawVpa) {
                          handleQuickFillDemoUpi(sub.campaignId, rawVpa);
                        } else {
                          setSelectedCampaignId(sub.campaignId);
                        }
                      }}
                      className="rounded border border-slate-200 bg-white px-2 py-1 font-mono text-[11px] text-slate-700 hover:border-blue-500 hover:text-blue-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer"
                    >
                      {sub.campaignId} · {maskedLabel} ({sub.status})
                    </button>
                  );
                })
              )}
            </div>
            <span className="text-slate-500 dark:text-slate-400">
              <Lock className="mr-1 inline h-3 w-3" />
              UPI IDs are masked & hashed; never placed in URLs.
            </span>
          </div>
        </section>

        {/* Active Tracker Results */}
        {!trackerEvaluation ? (
          <section className="rounded-xl border border-dashed border-slate-300 bg-white/60 p-8 text-center dark:border-slate-800 dark:bg-[#0D131F]/50">
            <Compass className="mx-auto h-8 w-8 text-blue-600 dark:text-blue-400" />
            <h3 className="mt-3 text-sm font-bold text-slate-900 dark:text-white">
              Enter Your UPI ID Above to Load Your Campaign Timeline
            </h3>
            <p className="mx-auto mt-1 max-w-lg text-xs text-slate-500 dark:text-slate-400">
              Select an eligible campaign and enter your UPI ID (or choose one of the persisted sample records above) to view your real-time event progression, next milestone instructions, and INR payout status.
            </p>
          </section>
        ) : !trackerEvaluation.ok ? (
          <section
            role="alert"
            className="rounded-xl border border-red-500/40 bg-red-500/10 p-6 text-xs text-red-700 dark:text-red-300"
          >
            <div className="flex items-center gap-2 font-bold">
              <AlertTriangle className="h-4 w-4" />
              <span>Unable to Resolve Campaign Tracker Session</span>
            </div>
            <p className="mt-1">{trackerEvaluation.error}</p>
          </section>
        ) : (
          <>
            {/* Campaign Status Overview Grid */}
            <section
              aria-labelledby="status-overview-heading"
              data-testid="campaign-tracker-overview"
              className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs sm:p-6 dark:border-slate-800 dark:bg-[#0D131F]"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 pb-4 dark:border-slate-800">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span>Campaign Status Overview</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">
                      Masked UPI: {trackerEvaluation.maskedUpi}
                    </span>
                    {sessionToken && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-[11px]">
                          Token: {sessionToken}
                        </span>
                      </>
                    )}
                  </div>
                  <h3
                    id="status-overview-heading"
                    className="mt-0.5 text-base font-bold text-slate-900 dark:text-white"
                  >
                    {trackerEvaluation.campaign?.name}
                  </h3>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      const shareUrl = `${window.location.origin}/track/campaign?offer_id=${encodeURIComponent(trackerEvaluation.campaign?.offerId || '')}&campaign_id=${encodeURIComponent(trackerEvaluation.campaign?.id || '')}`;
                      navigator.clipboard?.writeText(shareUrl);
                      toast.success(
                        'Copied clean Campaign Tracker URL (zero UPI/PII in link)'
                      );
                    }}
                    className="h-8 text-xs"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy Clean Tracker Link</span>
                  </Button>
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-[#090D16]">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Campaign / Offer ID
                  </div>
                  <div className="mt-1 font-mono text-sm font-bold text-slate-900 dark:text-white">
                    {trackerEvaluation.campaign?.id} ·{' '}
                    {trackerEvaluation.campaign?.offerId}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Payable Event:{' '}
                    {resolveCampaignEventDisplayName(
                      selectedCampaign,
                      trackerEvaluation.campaign?.payableEventId
                    )}
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-[#090D16]">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    User&apos;s Tracking Reference
                  </div>
                  <div className="mt-1 font-mono text-sm font-bold text-blue-600 dark:text-blue-400">
                    {trackerEvaluation.trackingReference}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    Protected VPA: {trackerEvaluation.maskedUpi}
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-[#090D16]">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Current Event Status
                  </div>
                  <div className="mt-1 text-sm font-bold text-slate-900 dark:text-white">
                    {trackerEvaluation.currentEventStatus}
                  </div>
                  <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    Updated: {trackerEvaluation.latestEventTimestamp}
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3.5 dark:border-slate-800 dark:bg-[#090D16]">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Applicable Payout Amount (INR)
                  </div>
                  <div className="mt-1 font-mono text-base font-bold text-emerald-600 dark:text-emerald-400">
                    {formatINR(trackerEvaluation.applicablePayoutInr)}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    {trackerEvaluation.payoutStatusLabel}
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200/80 bg-slate-50/70 p-3.5 sm:col-span-2 dark:border-slate-800 dark:bg-[#090D16]">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Overall Campaign Progress
                    </span>
                    <span className="font-mono font-bold text-slate-900 dark:text-white">
                      {trackerEvaluation.overallProgressPercent}% Completed
                    </span>
                  </div>
                  <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                    <div
                      className="h-full rounded-full bg-blue-600 transition-all duration-300"
                      style={{
                        width: `${trackerEvaluation.overallProgressPercent}%`,
                      }}
                    />
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span>
                      Persisted Submission:{' '}
                      {trackerEvaluation.submissionId || 'Not Yet Submitted'}
                    </span>
                    <span>
                      Confirmed Conversion:{' '}
                      {trackerEvaluation.conversionId || 'Awaiting Confirmation'}
                    </span>
                  </div>
                </div>
              </div>
            </section>

            {/* Two-Column Layout: Event Timeline + Next Milestone Guidance / Intake Form / IP Context */}
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              {/* Left 7 Columns: Chronological Campaign Event Timeline */}
              <section
                aria-labelledby="timeline-heading"
                data-testid="campaign-event-timeline"
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs sm:p-6 lg:col-span-7 dark:border-slate-800 dark:bg-[#0D131F]"
              >
                <div className="border-b border-slate-200/80 pb-3.5 dark:border-slate-800">
                  <h3
                    id="timeline-heading"
                    className="text-sm font-bold text-slate-900 dark:text-white"
                  >
                    Campaign Event Timeline
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Derived strictly from configured campaign milestones and persisted ledger events. Future milestones are never marked completed prematurely.
                  </p>
                </div>

                <ol className="relative mt-5 space-y-4 before:absolute before:top-3 before:bottom-3 before:left-[15px] before:w-0.5 before:bg-slate-200 dark:before:bg-slate-800">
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
                            'rounded-lg border p-3.5 transition-colors',
                            styles.card
                          )}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="font-semibold text-xs text-slate-900 sm:text-sm dark:text-white">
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

                          <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                            {step.progressionInfo}
                          </p>

                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200/60 pt-2 text-[11px] text-slate-500 dark:border-slate-800/80 dark:text-slate-400">
                            <span className="font-mono">
                              Timestamp: {step.timestamp || 'Pending event'}
                            </span>
                            {step.eligiblePayoutInr !== null && (
                              <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                                Milestone Payout: {formatINR(step.eligiblePayoutInr)}
                              </span>
                            )}
                          </div>

                          {step.nextExpectedMilestone && step.status === 'current' && (
                            <div className="mt-1.5 text-[11px] font-medium text-blue-600 dark:text-blue-400">
                              Next Expected Milestone: {step.nextExpectedMilestone}
                            </div>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </section>

              {/* Right 5 Columns: Next Event Guidance + Interactive Submission Form + Server IP Context */}
              <div className="space-y-6 lg:col-span-5">
                {/* Next Event Guidance */}
                <section
                  aria-labelledby="next-guidance-heading"
                  data-testid="next-milestone-guidance"
                  className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-[#0D131F]"
                >
                  <div className="flex items-center gap-2 border-b border-slate-200/80 pb-3 dark:border-slate-800">
                    <FileCheck2 className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                    <h3
                      id="next-guidance-heading"
                      className="text-sm font-bold text-slate-900 dark:text-white"
                    >
                      Next Event Guidance
                    </h3>
                  </div>

                  {trackerEvaluation.nextMilestoneGuidance ? (
                    <div className="mt-4 space-y-3 text-xs">
                      <div className="grid grid-cols-2 gap-2.5 rounded-lg border border-slate-200/80 bg-slate-50 p-3 dark:border-slate-800 dark:bg-[#090D16]">
                        <div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Current Milestone
                          </div>
                          <div className="mt-0.5 font-semibold text-slate-900 dark:text-white">
                            {trackerEvaluation.nextMilestoneGuidance.currentMilestone}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Next Expected Event
                          </div>
                          <div className="mt-0.5 font-semibold text-blue-600 dark:text-blue-400">
                            {trackerEvaluation.nextMilestoneGuidance.nextExpectedEvent}
                          </div>
                        </div>
                      </div>

                      <div className="rounded-lg border border-blue-500/30 bg-blue-500/[0.05] p-3.5 text-slate-700 dark:text-slate-200">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          Campaign Requirements & Instructions
                        </div>
                        <p className="mt-1 leading-relaxed">
                          {trackerEvaluation.nextMilestoneGuidance.instructions}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                        <span>
                          Status:{' '}
                          <strong className="text-slate-800 dark:text-slate-200">
                            {trackerEvaluation.nextMilestoneGuidance.currentStatus}
                          </strong>
                        </span>
                        <span className="font-mono">
                          Last Update:{' '}
                          {trackerEvaluation.nextMilestoneGuidance.lastUpdated}
                        </span>
                      </div>

                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Note: Payout eligibility requires verified advertiser conversion confirmation and compliance clearance.
                      </p>
                    </div>
                  ) : (
                    <div className="mt-4 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs text-emerald-800 dark:text-emerald-300">
                      <div className="flex items-center gap-2 font-bold">
                        <CheckCircle2 className="h-4 w-4" />
                        <span>All Campaign Milestones Completed</span>
                      </div>
                      <p className="mt-1">
                        Your conversion and payout for {trackerEvaluation.campaign?.name} have been verified and completed.
                      </p>
                    </div>
                  )}
                </section>

                {/* Bound Template Lead Intake Form (shown if user hasn't submitted yet) */}
                {!trackerEvaluation.hasPersistedSubmission && boundTemplate && (
                  <section
                    aria-labelledby="intake-form-heading"
                    className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-[#0D131F]"
                  >
                    <div className="flex items-center justify-between border-b border-slate-200/80 pb-3 dark:border-slate-800">
                      <div>
                        <h3
                          id="intake-form-heading"
                          className="text-sm font-bold text-slate-900 dark:text-white"
                        >
                          Complete Campaign Submission ({boundTemplate.id})
                        </h3>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {boundTemplate.name} · Associated with {trackerEvaluation.maskedUpi}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setLeadFormValues(
                            buildDefaultTemplatePreviewValues(
                              boundTemplate.fields,
                              true
                            )
                          )
                        }
                        className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline dark:text-blue-400 cursor-pointer"
                      >
                        <Sparkles className="h-3 w-3" />
                        <span>Fill Sample</span>
                      </button>
                    </div>

                    <form
                      onSubmit={handleLeadIntakeSubmit}
                      className="mt-4 space-y-3 text-xs"
                    >
                      {leadFormErrors.length > 0 && (
                        <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-red-600 dark:text-red-400 space-y-1">
                          {leadFormErrors.map((err, i) => (
                            <div key={i}>• {err}</div>
                          ))}
                        </div>
                      )}

                      {boundTemplate.fields.map((field) => {
                        const fieldId = `trk-sub-field-${field.key}`;
                        if (field.type === 'checkbox') {
                          return (
                            <div
                              key={field.id}
                              className="flex items-center gap-2.5 rounded-lg border border-slate-200/80 bg-slate-50/60 p-2.5 dark:border-slate-800 dark:bg-[#090D16]"
                            >
                              <Checkbox
                                id={fieldId}
                                checked={Boolean(leadFormValues[field.key])}
                                onCheckedChange={(checked) =>
                                  setLeadFormValues((prev) => ({
                                    ...prev,
                                    [field.key]: Boolean(checked),
                                  }))
                                }
                              />
                              <Label
                                htmlFor={fieldId}
                                className="text-xs cursor-pointer"
                              >
                                {field.label}{' '}
                                {field.required && (
                                  <span className="text-red-500">*</span>
                                )}
                              </Label>
                            </div>
                          );
                        }

                        if (field.type === 'select') {
                          const opts = getSelectOptionsForTemplateField(field);
                          return (
                            <div key={field.id} className="space-y-1">
                              <Label htmlFor={fieldId}>
                                {field.label}{' '}
                                {field.required && (
                                  <span className="text-red-500">*</span>
                                )}
                              </Label>
                              <ThemedSelect
                                id={fieldId}
                                ariaLabel={field.label}
                                value={String(leadFormValues[field.key] ?? '')}
                                onValueChange={(val) =>
                                  setLeadFormValues((prev) => ({
                                    ...prev,
                                    [field.key]: val,
                                  }))
                                }
                                options={opts}
                                searchable={false}
                              />
                            </div>
                          );
                        }

                        return (
                          <div key={field.id} className="space-y-1">
                            <Label htmlFor={fieldId}>
                              {field.label}{' '}
                              {field.required && (
                                <span className="text-red-500">*</span>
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
                              placeholder={field.placeholder}
                              value={String(leadFormValues[field.key] ?? '')}
                              onChange={(e) =>
                                setLeadFormValues((prev) => ({
                                  ...prev,
                                  [field.key]: e.target.value,
                                }))
                              }
                            />
                          </div>
                        );
                      })}

                      <Button type="submit" className="w-full h-9">
                        <Send className="h-3.5 w-3.5" />
                        <span>Submit Campaign Application</span>
                      </Button>
                    </form>
                  </section>
                )}

                {/* Server-Resolved IP & Device Context */}
                <section
                  aria-labelledby="device-context-heading"
                  data-testid="server-ip-device-context"
                  className="rounded-xl border border-slate-200 bg-white p-5 shadow-2xs dark:border-slate-800 dark:bg-[#0D131F]"
                >
                  <div className="flex items-center justify-between border-b border-slate-200/80 pb-3 dark:border-slate-800">
                    <div className="flex items-center gap-2">
                      <Globe className="h-4 w-4 text-blue-600 dark:text-blue-400" />
                      <h3
                        id="device-context-heading"
                        className="text-sm font-bold text-slate-900 dark:text-white"
                      >
                        Your Session IP & Device Context
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowUnmaskedOwnIp((v) => !v)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
                    >
                      {showUnmaskedOwnIp ? (
                        <>
                          <EyeOff className="h-3 w-3" />
                          <span>Mask IP</span>
                        </>
                      ) : (
                        <>
                          <Eye className="h-3 w-3" />
                          <span>Show My Full IP</span>
                        </>
                      )}
                    </button>
                  </div>

                  {loadingContext ? (
                    <div className="py-4 text-xs text-slate-500">
                      Resolving server-side request metadata...
                    </div>
                  ) : (
                    <div className="mt-3 space-y-2.5 text-xs">
                      <div className="grid grid-cols-2 gap-2.5 rounded-lg border border-slate-200/80 bg-slate-50 p-3 dark:border-slate-800 dark:bg-[#090D16]">
                        <div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Server-Resolved IP
                          </div>
                          <div className="mt-0.5 font-mono font-semibold text-slate-900 dark:text-white">
                            {showUnmaskedOwnIp
                              ? clientContext?.resolvedIp
                              : clientContext?.maskedIp || '103.21.244.xxx'}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Device & OS
                          </div>
                          <div className="mt-0.5 flex items-center gap-1 font-medium text-slate-900 dark:text-white">
                            <Laptop className="h-3.5 w-3.5 text-slate-400" />
                            <span>
                              {clientContext?.device || 'Desktop'} ·{' '}
                              {clientContext?.os || 'macOS 15'}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Resolution Source:{' '}
                        <span className="font-mono text-slate-700 dark:text-slate-300">
                          {clientContext?.ipSource}
                        </span>
                      </div>

                      <p className="rounded-lg border border-slate-200/70 bg-slate-50/60 p-2.5 text-[11px] leading-relaxed text-slate-500 dark:border-slate-800 dark:bg-[#090D16]/60 dark:text-slate-400">
                        <Lock className="mr-1 inline h-3 w-3 text-slate-400" />
                        Privacy Notice: {clientContext?.privacyNotice}
                      </p>
                    </div>
                  )}
                </section>
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

export default function UniversalCampaignTrackerPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#F8FAFC] p-6 text-xs text-slate-500 dark:bg-[#070B12] dark:text-slate-400">
          Loading Universal Campaign Tracker...
        </div>
      }
    >
      <UniversalCampaignTrackerContent />
    </Suspense>
  );
}
