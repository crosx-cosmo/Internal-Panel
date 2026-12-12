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
  FileCheck2,
  Compass,
  Copy,
  RefreshCw,
  Send,
  Sparkles,
  Eye,
  EyeOff,
  IndianRupee,
  Zap,
} from 'lucide-react';
import { useCrosXStore } from '@/lib/store-context';
import {
  formatINR,
  validateAndNormalizeUpiId,
  evaluateUniversalCampaignTracker,
  validateTemplatePreviewSubmission,
  getSelectOptionsForTemplateField,
  getCampaignUnitPayoutInINR,
  resolveCampaignEventDisplayName,
  type CampaignRecord,
  type TrackerTimelineMilestoneStatus,
} from '@/lib/crosx-logic';
import type { TemplateRecord } from '@/lib/mock-data';
import { ThemedSelect } from '@/components/ui/themed-select';
import { Input, Label } from '@/components/ui/input';
import { Checkbox } from '@/components/ui/controls';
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

function UniversalCampaignTrackerContent() {
  const searchParams = useSearchParams();
  const prefersReducedMotion = useReducedMotion();
  const {
    campaigns: storeCampaigns,
    templates: storeTemplates,
    submissions,
    conversions,
    payments,
    settings,
    addSubmission,
    recordUniversalTrackerOpen,
  } = useCrosXStore();
  const didRecordOpenRef = useRef(false);

  const [serverCampaigns, setServerCampaigns] = useState<CampaignRecord[]>([]);
  const [serverTemplates, setServerTemplates] = useState<TemplateRecord[]>([]);

  const campaigns = useMemo(() => {
    const merged = new Map<string, CampaignRecord>();
    for (const c of storeCampaigns) merged.set(c.id, c);
    for (const c of serverCampaigns) merged.set(c.id, c);
    return Array.from(merged.values());
  }, [storeCampaigns, serverCampaigns]);

  const templates = useMemo(() => {
    const merged = new Map<string, TemplateRecord>();
    for (const t of storeTemplates) merged.set(t.id, t);
    for (const t of serverTemplates) merged.set(t.id, t);
    return Array.from(merged.values());
  }, [storeTemplates, serverTemplates]);

  // Resolve initial campaign from URL (?offer_id= or ?campaign_id=)
  const urlOfferId = searchParams.get('offer_id') || '';
  const urlCampaignId = searchParams.get('campaign_id') || '';
  const urlClickId = searchParams.get('c') || searchParams.get('click_id') || '';
  const urlSubId = searchParams.get('x') || searchParams.get('sub_id') || '';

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

  // Server-resolved IP & Device context
  const [clientContext, setClientContext] = useState<ServerClientContext | null>(
    null
  );
  const [loadingContext, setLoadingContext] = useState<boolean>(true);
  const [showUnmaskedOwnIp, setShowUnmaskedOwnIp] = useState<boolean>(false);

  // Lead intake form state when user submits required template fields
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

  const [serverEvaluation, setServerEvaluation] = useState<ReturnType<
    typeof evaluateUniversalCampaignTracker
  > | null>(null);

  // Sync selected campaign if initialCampaign resolves from server catalog or URL query
  useEffect(() => {
    if (initialCampaign?.id && !selectedCampaignId) {
      setSelectedCampaignId(initialCampaign.id);
    } else if (
      initialCampaign?.id &&
      (urlOfferId || urlCampaignId)
    ) {
      setSelectedCampaignId(initialCampaign.id);
    }
  }, [initialCampaign?.id, selectedCampaignId, urlOfferId, urlCampaignId]);

  // Hydrate instantly from sessionStorage catalog cache + refresh from fast /api/tracker/context
  useEffect(() => {
    let active = true;
    let hydratedFromCache = false;
    if (typeof window !== 'undefined') {
      try {
        const cachedRaw = window.sessionStorage.getItem(
          'crosx_public_catalog_cache_v1'
        );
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
            setLoadingContext(false);
            hydratedFromCache = true;
          }
        }
      } catch {
        // ignore cache parse errors
      }
    }
    if (!hydratedFromCache) {
      setLoadingContext(true);
    }

    const qs = new URLSearchParams({
      event_type: 'universal_campaign_tracker_open',
    });
    if (urlCampaignId) qs.set('campaign_id', urlCampaignId);
    if (urlOfferId) qs.set('offer_id', urlOfferId);

    fetch(`/api/tracker/context?${qs.toString()}`)
      .then((r) => r.json())
      .then((data) => {
        if (!active || !data?.ok) return;
        if (data.publicCatalog) {
          if (Array.isArray(data.publicCatalog.campaigns)) {
            setServerCampaigns(data.publicCatalog.campaigns);
          }
          if (Array.isArray(data.publicCatalog.templates)) {
            setServerTemplates(data.publicCatalog.templates);
          }
          try {
            window.sessionStorage.setItem(
              'crosx_public_catalog_cache_v1',
              JSON.stringify({
                campaigns: data.publicCatalog.campaigns || [],
                templates: data.publicCatalog.templates || [],
                ts: Date.now(),
              })
            );
          } catch {
            // ignore storage errors
          }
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

  // Initialize blank form values when campaign/template changes (no mock/sample pre-fill)
  useEffect(() => {
    if (!boundTemplate) return;
    const blank: Record<string, string | boolean> = {};
    for (const field of boundTemplate.fields) {
      if (field.type === 'checkbox') {
        blank[field.key] = false;
      } else if (field.type === 'select') {
        const opts = getSelectOptionsForTemplateField(field);
        blank[field.key] = opts[0]?.value || '';
      } else {
        blank[field.key] = '';
      }
    }
    setLeadFormValues(blank);
    setLeadFormErrors([]);
  }, [boundTemplate]);

  const campaignOptions = useMemo(
    () =>
      campaigns
        .filter((c) => c.status === 'active' || c.id === selectedCampaignId)
        .map((c) => ({
          label: `${c.name} (${formatINR(getCampaignUnitPayoutInINR(c, settings.exchangeRates))})`,
          value: c.id,
        })),
    [campaigns, selectedCampaignId, settings.exchangeRates]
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
        setUpiError(data.error || 'Could not validate UPI ID with tracker service.');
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
        `Tracking active for ${validation.maskedUpi} on ${selectedCampaign.name}`
      );
    } catch {
      setUpiError('Network error while verifying tracker session.');
    } finally {
      setIsVerifyingUpi(false);
    }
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
      os: clientContext?.os || 'Unknown OS',
      device: clientContext?.device || 'Desktop',
      ipAddress: clientContext?.resolvedIp || '0.0.0.0',
    });

    toast.success(
      `Submission ${createdSub.id} recorded! Your campaign timeline has been updated.`
    );
  };

  const configuredPayoutInr = selectedCampaign
    ? getCampaignUnitPayoutInINR(selectedCampaign, settings.exchangeRates)
    : 0;

  return (
    <div className="izanagi-aurora-canvas min-h-screen text-[#111111] flex flex-col justify-between overflow-x-hidden selection:bg-[#FF3B00] selection:text-white">
      {/* Subtle Architectural Perspective Grid Overlay */}
      <div
        aria-hidden="true"
        className="izanagi-grid-overlay pointer-events-none fixed inset-0 z-0"
      />

      {/* 3-Zone Top Bar Contract (Izanagi Minimalist Header) */}
      <header className="relative z-20 mx-auto w-full max-w-[1220px] px-3.5 sm:px-8 pt-4 sm:pt-5 pb-3 flex items-center justify-between gap-2.5 sm:gap-6">
        <Link
          href="/track/campaign"
          className="inline-flex items-center gap-2 sm:gap-2.5 font-display text-base sm:text-lg font-extrabold tracking-tight text-[#111111] whitespace-nowrap shrink-0"
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-[#FF4D12] to-[#E02800] text-white shadow-[0_6px_16px_-3px_rgba(255,59,0,0.45)]">
            <Sparkles className="h-4 w-4" />
          </span>
          <span>CrosX Tracker</span>
        </Link>

        <nav
          aria-label="Tracker navigation"
          className="hidden md:flex items-center gap-7 text-xs font-medium text-neutral-600"
        >
          <span className="whitespace-nowrap shrink-0 text-[#111111] font-semibold">
            Campaign Tracker
          </span>
          <span className="whitespace-nowrap shrink-0">
            Live Milestone Verification
          </span>
          <span className="whitespace-nowrap shrink-0">
            INR Settlement Ledger
          </span>
        </nav>

        <div className="flex items-center shrink-0">
          <Link
            href={`/track/referral${selectedCampaign ? `?offer_id=${encodeURIComponent(selectedCampaign.offerId)}&campaign_id=${encodeURIComponent(selectedCampaign.id)}` : ''}`}
            className="inline-flex items-center gap-1.5 sm:gap-2 rounded-xl border border-neutral-200/90 bg-white/90 hover:bg-white px-3 sm:px-4 py-1.5 sm:py-2 text-[11px] sm:text-xs font-semibold text-[#111111] shadow-2xs transition-all hover:-translate-y-0.5 whitespace-nowrap shrink-0"
          >
            <span>Referral Tracker</span>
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
                  ? `${selectedCampaign.category} · LIVE CAMPAIGN TRACKER`
                  : 'UNIVERSAL CAMPAIGN TRACKER · REAL-TIME INR LEDGER'}
              </span>
              <ArrowRight className="h-3 w-3 shrink-0 text-[#FF3B00]" />
            </div>

            <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-[#111111] leading-[1.08] text-balance">
              Track your campaign status &amp; UPI cashback live.
            </h1>

            <p className="mx-auto max-w-xl text-xs sm:text-sm text-neutral-600 leading-relaxed">
              {selectedCampaign ? (
                <>
                  Select your campaign and enter your UPI ID to check conversion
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
                'Choose an eligible campaign and enter your UPI ID to view your real-time conversion milestones and INR payout status.'
              )}
            </p>
          </motion.div>

          {/* Floating Frosted-Glass Bento Window (Izanagi Signature Frame) */}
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
                      brand={selectedCampaign?.name || 'CrosX'}
                      name={selectedCampaign?.name || 'CrosX Tracker'}
                      size="md"
                    />
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold uppercase tracking-wider text-[#FF3B00]">
                        Live Cashback &amp; Conversion Tracker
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
                          Payable Goal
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
                    <button
                      type="submit"
                      disabled={isVerifyingUpi}
                      className="izanagi-primary-btn w-full h-10 rounded-xl px-4 text-white font-display font-bold text-xs flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                    >
                      {isVerifyingUpi ? (
                        <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <ShieldCheck className="h-3.5 w-3.5" />
                      )}
                      <span>Track Status</span>
                    </button>
                  </div>
                </form>

                {/* Quick UPI handle pills & Privacy Line */}
                <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-neutral-400 mr-1">
                      Quick tap handle:
                    </span>
                    {QUICK_UPI_HANDLES.map((handle) => (
                      <button
                        key={handle}
                        type="button"
                        onClick={() => handleQuickApplyUpiHandle(handle)}
                        className="rounded-lg border border-neutral-200/90 bg-white hover:border-[#FF3B00]/50 hover:text-[#FF3B00] px-2.5 py-1 font-mono text-[11px] font-medium text-neutral-600 transition-colors cursor-pointer"
                      >
                        {handle}
                      </button>
                    ))}
                  </div>
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-neutral-500">
                    <Lock className="h-3.5 w-3.5 text-emerald-600" />
                    UPI IDs are masked &amp; hashed — never stored in URLs.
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
                      with to inspect verified milestones, next required action,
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
                      <span>Unable to Resolve Campaign Tracker Session</span>
                    </div>
                    <p>{trackerEvaluation.error}</p>
                  </section>
                ) : (
                  <div className="space-y-6">
                    {/* Campaign Status Overview Grid */}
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
                              <span>Campaign Status Overview</span>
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

                        <button
                          type="button"
                          onClick={() => {
                            const shareUrl = `${window.location.origin}/track/campaign?offer_id=${encodeURIComponent(trackerEvaluation.campaign?.offerId || '')}&campaign_id=${encodeURIComponent(trackerEvaluation.campaign?.id || '')}`;
                            navigator.clipboard?.writeText(shareUrl);
                            toast.success(
                              'Copied clean Campaign Tracker URL (zero UPI/PII in link)'
                            );
                          }}
                          className="inline-flex h-8 items-center gap-1.5 rounded-xl border border-neutral-200 bg-white px-3 text-xs font-semibold text-[#111111] hover:border-[#FF3B00]/50 hover:text-[#FF3B00] transition-colors cursor-pointer"
                        >
                          <Copy className="h-3.5 w-3.5" />
                          <span>Copy Clean Tracker Link</span>
                        </button>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        <div className="rounded-xl border border-neutral-200/80 bg-white p-3.5">
                          <div className="text-[11px] text-neutral-500">
                            Campaign
                          </div>
                          <div className="mt-1 text-sm font-bold text-[#111111] truncate">
                            {trackerEvaluation.campaign?.name}
                          </div>
                          <div className="mt-0.5 text-[11px] text-neutral-500">
                            Payable Event:{' '}
                            {resolveCampaignEventDisplayName(
                              selectedCampaign,
                              trackerEvaluation.campaign?.payableEventId
                            )}
                          </div>
                        </div>

                        <div className="rounded-xl border border-neutral-200/80 bg-white p-3.5">
                          <div className="text-[11px] text-neutral-500">
                            Tracking Reference
                          </div>
                          <div className="mt-1 font-mono text-sm font-bold text-[#FF3B00]">
                            {trackerEvaluation.trackingReference}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-neutral-500">
                            Protected VPA: {trackerEvaluation.maskedUpi}
                          </div>
                        </div>

                        <div className="rounded-xl border border-neutral-200/80 bg-white p-3.5">
                          <div className="text-[11px] text-neutral-500">
                            Current Event Status
                          </div>
                          <div className="mt-1 text-sm font-bold text-[#111111]">
                            {trackerEvaluation.currentEventStatus}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-neutral-500">
                            Updated: {trackerEvaluation.latestEventTimestamp}
                          </div>
                        </div>

                        <div className="rounded-xl border border-neutral-200/80 bg-white p-3.5">
                          <div className="text-[11px] text-neutral-500">
                            Applicable Payout Amount (INR)
                          </div>
                          <div className="mt-1 font-mono text-base font-extrabold text-emerald-600 tabular-nums">
                            {formatINR(trackerEvaluation.applicablePayoutInr)}
                          </div>
                          <div className="mt-0.5 text-[11px] text-neutral-500">
                            {trackerEvaluation.payoutStatusLabel}
                          </div>
                        </div>

                        <div className="rounded-xl border border-neutral-200/80 bg-white p-3.5 sm:col-span-2">
                          <div className="flex items-center justify-between text-xs">
                            <span className="text-[11px] text-neutral-500">
                              Overall Campaign Progress
                            </span>
                            <span className="font-mono font-bold text-[#111111]">
                              {trackerEvaluation.overallProgressPercent}% Completed
                            </span>
                          </div>
                          <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-neutral-100">
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-[#FF4D12] to-[#FF3B00] transition-all duration-300"
                              style={{
                                width: `${trackerEvaluation.overallProgressPercent}%`,
                              }}
                            />
                          </div>
                          <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-500">
                            <span>
                              Submission:{' '}
                              <strong className="text-[#111111]">
                                {trackerEvaluation.submissionId ||
                                  'Not Yet Submitted'}
                              </strong>
                            </span>
                            <span>
                              Conversion:{' '}
                              <strong className="text-[#111111]">
                                {trackerEvaluation.conversionId ||
                                  'Awaiting Confirmation'}
                              </strong>
                            </span>
                          </div>
                        </div>
                      </div>
                    </section>

                    {/* Two-Column Split: Timeline + Guidance/Intake/Telemetry */}
                    <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                      {/* Left 7 Columns: Chronological Campaign Event Timeline */}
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
                            Campaign Event Timeline
                          </h3>
                          <p className="mt-0.5 text-xs text-neutral-500">
                            Derived strictly from verified campaign milestones
                            and attribution records.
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
                                      Timestamp: {step.timestamp || 'Pending event'}
                                    </span>
                                    {step.eligiblePayoutInr !== null && (
                                      <span className="font-mono font-semibold text-emerald-600">
                                        Milestone Payout:{' '}
                                        {formatINR(step.eligiblePayoutInr)}
                                      </span>
                                    )}
                                  </div>

                                  {step.nextExpectedMilestone &&
                                    step.status === 'current' && (
                                      <div className="mt-1.5 text-[11px] font-semibold text-[#FF3B00]">
                                        Next Expected Milestone:{' '}
                                        {step.nextExpectedMilestone}
                                      </div>
                                    )}
                                </div>
                              </li>
                            );
                          })}
                        </ol>
                      </section>

                      {/* Right 5 Columns: Next Event Guidance + Intake Form + Session Context */}
                      <div className="space-y-6 lg:col-span-5">
                        {/* Next Event Guidance */}
                        <section
                          aria-labelledby="next-guidance-heading"
                          data-testid="next-milestone-guidance"
                          className="rounded-2xl border border-neutral-200/80 bg-[#FAF9F6]/70 p-5"
                        >
                          <div className="flex items-center gap-2 border-b border-neutral-200/70 pb-3">
                            <FileCheck2 className="h-4 w-4 text-[#FF3B00]" />
                            <h3
                              id="next-guidance-heading"
                              className="font-display text-sm font-bold text-[#111111]"
                            >
                              Next Event Guidance
                            </h3>
                          </div>

                          {trackerEvaluation.nextMilestoneGuidance ? (
                            <div className="mt-4 space-y-3 text-xs">
                              <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-neutral-200/80 bg-white p-3">
                                <div>
                                  <div className="text-[11px] text-neutral-500">
                                    Current Milestone
                                  </div>
                                  <div className="mt-0.5 font-semibold text-[#111111]">
                                    {
                                      trackerEvaluation.nextMilestoneGuidance
                                        .currentMilestone
                                    }
                                  </div>
                                </div>
                                <div>
                                  <div className="text-[11px] text-neutral-500">
                                    Next Expected Event
                                  </div>
                                  <div className="mt-0.5 font-semibold text-[#FF3B00]">
                                    {
                                      trackerEvaluation.nextMilestoneGuidance
                                        .nextExpectedEvent
                                    }
                                  </div>
                                </div>
                              </div>

                              <div className="rounded-xl border border-[#FF3B00]/20 bg-[#FFF7F4] p-3.5 text-neutral-700">
                                <div className="font-semibold text-[#111111]">
                                  Campaign Requirements &amp; Instructions
                                </div>
                                <p className="mt-1 leading-relaxed">
                                  {
                                    trackerEvaluation.nextMilestoneGuidance
                                      .instructions
                                  }
                                </p>
                              </div>

                              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-neutral-500">
                                <span>
                                  Status:{' '}
                                  <strong className="text-[#111111]">
                                    {
                                      trackerEvaluation.nextMilestoneGuidance
                                        .currentStatus
                                    }
                                  </strong>
                                </span>
                                <span className="font-mono">
                                  Updated:{' '}
                                  {
                                    trackerEvaluation.nextMilestoneGuidance
                                      .lastUpdated
                                  }
                                </span>
                              </div>
                            </div>
                          ) : (
                            <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-800">
                              <div className="flex items-center gap-2 font-bold">
                                <CheckCircle2 className="h-4 w-4" />
                                <span>All Campaign Milestones Completed</span>
                              </div>
                              <p className="mt-1">
                                Your conversion and payout for{' '}
                                {trackerEvaluation.campaign?.name} have been
                                verified and completed.
                              </p>
                            </div>
                          )}
                        </section>

                        {/* Bound Template Lead Intake Form */}
                        {!trackerEvaluation.hasPersistedSubmission &&
                          boundTemplate && (
                            <section
                              aria-labelledby="intake-form-heading"
                              className="rounded-2xl border border-neutral-200/80 bg-white p-5"
                            >
                              <div className="border-b border-neutral-100 pb-3">
                                <h3
                                  id="intake-form-heading"
                                  className="font-display text-sm font-bold text-[#111111]"
                                >
                                  Complete Campaign Submission
                                </h3>
                                <p className="text-[11px] text-neutral-500 mt-0.5">
                                  {boundTemplate.name} · Linked to{' '}
                                  <span className="font-mono">
                                    {trackerEvaluation.maskedUpi}
                                  </span>
                                </p>
                              </div>

                              <form
                                onSubmit={handleLeadIntakeSubmit}
                                className="mt-4 space-y-3 text-xs"
                              >
                                {leadFormErrors.length > 0 && (
                                  <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-rose-700 space-y-1">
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
                                        className="flex items-center gap-2.5 rounded-xl border border-neutral-200/80 bg-[#FAF9F6] p-2.5"
                                      >
                                        <Checkbox
                                          id={fieldId}
                                          checked={Boolean(
                                            leadFormValues[field.key]
                                          )}
                                          onCheckedChange={(checked) =>
                                            setLeadFormValues((prev) => ({
                                              ...prev,
                                              [field.key]: Boolean(checked),
                                            }))
                                          }
                                        />
                                        <Label
                                          htmlFor={fieldId}
                                          className="text-xs text-[#111111] cursor-pointer"
                                        >
                                          {field.label}{' '}
                                          {field.required && (
                                            <span className="text-[#FF3B00]">
                                              *
                                            </span>
                                          )}
                                        </Label>
                                      </div>
                                    );
                                  }

                                  if (field.type === 'select') {
                                    const opts =
                                      getSelectOptionsForTemplateField(field);
                                    return (
                                      <div key={field.id} className="space-y-1">
                                        <Label
                                          htmlFor={fieldId}
                                          className="text-xs font-semibold text-[#111111]"
                                        >
                                          {field.label}{' '}
                                          {field.required && (
                                            <span className="text-[#FF3B00]">
                                              *
                                            </span>
                                          )}
                                        </Label>
                                        <ThemedSelect
                                          id={fieldId}
                                          ariaLabel={field.label}
                                          value={String(
                                            leadFormValues[field.key] ?? ''
                                          )}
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
                                      <Label
                                        htmlFor={fieldId}
                                        className="text-xs font-semibold text-[#111111]"
                                      >
                                        {field.label}{' '}
                                        {field.required && (
                                          <span className="text-[#FF3B00]">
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
                                        placeholder={field.placeholder}
                                        value={String(
                                          leadFormValues[field.key] ?? ''
                                        )}
                                        onChange={(e) =>
                                          setLeadFormValues((prev) => ({
                                            ...prev,
                                            [field.key]: e.target.value,
                                          }))
                                        }
                                        className="h-10 rounded-xl bg-[#FAF9F6] focus:bg-white border-neutral-200 text-xs text-[#111111]"
                                      />
                                    </div>
                                  );
                                })}

                                <button
                                  type="submit"
                                  className="izanagi-primary-btn w-full h-10 rounded-xl text-white font-display font-bold text-xs flex items-center justify-center gap-2 cursor-pointer"
                                >
                                  <Send className="h-3.5 w-3.5" />
                                  <span>Submit Campaign Application</span>
                                </button>
                              </form>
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
                            <button
                              type="button"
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
                            </button>
                          </div>

                          {loadingContext ? (
                            <div className="py-4 text-xs text-neutral-500">
                              Resolving session metadata...
                            </div>
                          ) : (
                            <div className="mt-3 space-y-2.5 text-xs">
                              <div className="grid grid-cols-2 gap-2.5 rounded-xl border border-neutral-200/80 bg-white p-3">
                                <div>
                                  <div className="text-[11px] text-neutral-500">
                                    Resolved IP
                                  </div>
                                  <div className="mt-0.5 font-mono font-semibold text-[#111111]">
                                    {showUnmaskedOwnIp
                                      ? clientContext?.resolvedIp || 'Unavailable'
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
                                      {clientContext?.os || 'Detected'}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              <p className="rounded-xl border border-neutral-200/70 bg-white/80 p-2.5 text-[11px] leading-relaxed text-neutral-500">
                                <Lock className="mr-1 inline h-3 w-3 text-emerald-600" />
                                {clientContext?.privacyNotice ||
                                  'IP and device context are resolved securely for attribution integrity and duplicate protection.'}
                              </p>
                            </div>
                          )}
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
          CrosX Attribution Network · Verified INR Cashback Tracking
        </div>
        <Link
          href="/track/referral"
          className="hover:text-[#111111] transition-colors inline-flex items-center gap-1 font-medium"
        >
          <span>Open Referral Tracker</span>
          <ArrowRight className="h-3.5 w-3.5 text-[#FF3B00]" />
        </Link>
      </footer>
    </div>
  );
}

export default function UniversalCampaignTrackerPage() {
  return (
    <Suspense
      fallback={
        <div className="izanagi-aurora-canvas flex min-h-screen items-center justify-center p-6 text-xs text-neutral-600">
          Loading Campaign Tracker...
        </div>
      }
    >
      <UniversalCampaignTrackerContent />
    </Suspense>
  );
}
