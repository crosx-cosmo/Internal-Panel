'use client';

import React, { useState, useMemo } from 'react';
import { motion } from 'motion/react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  PlusCircle,
  MoreHorizontal,
  Eye,
  Pencil,
  Copy,
  Pause,
  Play,
  Trash2,
  Link2,
  ExternalLink,
  CheckCircle2,
  AlertTriangle,
  FileCode2,
  MousePointerClick,
  Users,
  Send,
  ArrowLeft,
} from 'lucide-react';
import { useCrosXStore } from '@/lib/store-context';
import {
  formatINR,
  formatCompactNumber,
  getCampaignRevenueInINR,
  getCampaignUnitPayoutInINR,
  getCampaignAdvertiserPayoutInINR,
  getCampaignReferralPayoutInINR,
  calculateProfitMargins,
  buildCampaignPermanentLinks,
  buildDefaultTemplatePreviewValues,
  validateTemplatePreviewSubmission,
  getSelectOptionsForTemplateField,
  deduplicateSubmissions,
  isDeliveredNonRejectedConversion,
  type CampaignRecord,
} from '@/lib/crosx-logic';
import { DataTable } from '@/components/shared/data-table';
import { StatusIndicator } from '@/components/shared/status-indicator';
import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { Button, MotionActionButton } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { ThemedSelect } from '@/components/ui/themed-select';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  Checkbox,
} from '@/components/ui/controls';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

const EDIT_STATUS_OPTIONS = [
  { label: 'Active', value: 'active' },
  { label: 'Paused', value: 'paused' },
  { label: 'Draft', value: 'draft' },
  { label: 'Completed', value: 'completed' },
];

export function CampaignListView() {
  const {
    campaigns,
    templates,
    submissions,
    clicks,
    conversions,
    referrals,
    settings,
    updateCampaign,
    deleteCampaign,
    recordTrackedClick,
    addSubmission,
    dispatchUnifiedPostback,
    setActiveSection,
    setEditingWizardCampaignId,
  } = useCrosXStore();

  const [viewingCampaignId, setViewingCampaignId] = useState<string | null>(null);
  const [fullPageCampaignId, setFullPageCampaignId] = useState<string | null>(null);
  const [editingCampaign, setEditingCampaign] = useState<CampaignRecord | null>(null);
  const [deletingCampaign, setDeletingCampaign] = useState<CampaignRecord | null>(null);
  const [pausingCampaign, setPausingCampaign] = useState<CampaignRecord | null>(null);
  const [bulkPausePending, setBulkPausePending] = useState<{
    ids: string[];
    clear: () => void;
  } | null>(null);

  const deduplicatedSubmissions = useMemo(
    () => deduplicateSubmissions(submissions, conversions),
    [submissions, conversions]
  );

  // Pre-aggregated O(S + V) per-campaign counts for O(1) table cell & card lookup
  const campaignLiveStatsMap = useMemo(() => {
    const map = new Map<string, { submissions: number; conversions: number }>();
    for (const s of deduplicatedSubmissions) {
      const entry = map.get(s.campaignId);
      if (entry) {
        entry.submissions += 1;
      } else {
        map.set(s.campaignId, { submissions: 1, conversions: 0 });
      }
    }
    for (const cv of conversions) {
      if (!isDeliveredNonRejectedConversion(cv)) continue;
      const entry = map.get(cv.campaignId);
      if (entry) {
        entry.conversions += 1;
      } else {
        map.set(cv.campaignId, { submissions: 0, conversions: 1 });
      }
    }
    return map;
  }, [deduplicatedSubmissions, conversions]);

  const defaultAuthorizedReferrerId = 'PRT-204';

  // End-to-End Tracking & Live User Submission Modal State
  const [submissionModalCampaignId, setSubmissionModalCampaignId] = useState<string | null>(null);
  const [activeClickContextId, setActiveClickContextId] = useState<string>('cx_clk_9948210a');
  const [activeSubIdContext, setActiveSubIdContext] = useState<string>('ns_in_search_88');
  const [activeReferralContextId, setActiveReferralContextId] = useState<string>('');
  const [submissionFormValues, setSubmissionFormValues] = useState<Record<string, string | boolean>>({});
  const [submissionErrors, setSubmissionErrors] = useState<string[]>([]);

  const viewingCampaign = useMemo(
    () => campaigns.find((c) => c.id === viewingCampaignId) ?? null,
    [campaigns, viewingCampaignId]
  );

  const fullPageCampaign = useMemo(
    () => campaigns.find((c) => c.id === fullPageCampaignId) ?? null,
    [campaigns, fullPageCampaignId]
  );

  const submissionModalCampaign = useMemo(
    () => campaigns.find((c) => c.id === submissionModalCampaignId) ?? null,
    [campaigns, submissionModalCampaignId]
  );

  const openLiveSubmissionModal = React.useCallback(
    (campaign: CampaignRecord, prefilledClickId?: string) => {
      const boundTpl = templates.find((t) => t.id === campaign.templateId);
      if (!boundTpl) {
        toast.error(
          `Campaign ${campaign.id} has no valid bound Template ID (${campaign.templateId || 'None'}).`
        );
        return;
      }
      const latestCampaignClick = clicks.find((c) => c.campaignId === campaign.id);
      setActiveClickContextId(
        prefilledClickId || latestCampaignClick?.clickId || 'cx_clk_9948210a'
      );
      setActiveSubIdContext(latestCampaignClick?.subId || 'ns_in_search_88');
      const latestCampaignRef = referrals.find(
        (r) => r.campaignId === campaign.id && r.status !== 'rejected'
      );
      setActiveReferralContextId(latestCampaignRef?.id || '');
      setSubmissionFormValues(buildDefaultTemplatePreviewValues(boundTpl.fields, true));
      setSubmissionErrors([]);
      setSubmissionModalCampaignId(campaign.id);
    },
    [templates, clicks, referrals]
  );

  const handleTriggerTrackedClick = (campaign: CampaignRecord) => {
    if (!campaign.clickTrackingEnabled) {
      toast.error(`Click tracking is disabled for campaign ${campaign.id}`);
      return;
    }
    const clk = recordTrackedClick({
      campaignId: campaign.id,
      subId: 'ops_verified_sub_01',
      source: 'pub_aff_northstar',
      os: 'macOS 15',
      device: 'Desktop',
      ipAddress: '0.0.0.0',
    });
    setActiveClickContextId(clk.clickId);
    setActiveSubIdContext(clk.subId || 'direct_trk');
    toast.success(
      `Tracked Click ${clk.clickId} recorded (${clk.latencyMs}ms) · Attribution context ready for User Submission`
    );
  };

  const handleLiveUserSubmissionSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!submissionModalCampaign) return;
    const boundTpl = templates.find((t) => t.id === submissionModalCampaign.templateId);
    if (!boundTpl) {
      setSubmissionErrors(['No valid template bound to this campaign.']);
      return;
    }

    const validation = validateTemplatePreviewSubmission(
      boundTpl.fields,
      submissionFormValues
    );
    if (!validation.valid) {
      const errs: string[] = [];
      if (validation.missingFields.length > 0) {
        errs.push(`Missing required fields: ${validation.missingFields.join(', ')}`);
      }
      if (validation.invalidEmailFields.length > 0) {
        errs.push(`Invalid email format: ${validation.invalidEmailFields.join(', ')}`);
      }
      setSubmissionErrors(errs);
      return;
    }

    const emailField = boundTpl.fields.find((f) => f.type === 'email');
    const resolvedEmail = emailField
      ? String(validation.normalizedValues[emailField.key] || 'operator@crosx.io')
      : String(
          Object.values(validation.normalizedValues).find(
            (v) => typeof v === 'string' && v.includes('@')
          ) || 'verified.lead@crosx.io'
        );

    const record = addSubmission({
      campaignId: submissionModalCampaign.id,
      clickId: activeClickContextId.trim() || '—',
      subId: activeSubIdContext.trim() || 'direct_intake',
      source: 'pub_aff_northstar',
      leadEmail: resolvedEmail,
      userData: validation.normalizedValues,
      referralId: activeReferralContextId.trim() || null,
      os: 'macOS 15',
      device: 'Desktop',
      ipAddress: '0.0.0.0',
    });

    toast.success(
      `Submission ${record.id} validated against ${boundTpl.id} and recorded in Submission Telemetry`
    );
    setSubmissionModalCampaignId(null);
  };

  const renderPermanentLinksPanel = (campaign: CampaignRecord) => {
    const boundTemplate = templates.find((t) => t.id === campaign.templateId);
    const origin =
      typeof window !== 'undefined' && window.location.origin
        ? window.location.origin
        : 'https://crosmo.crosx.in';
    const links = buildCampaignPermanentLinks(campaign, {
      templateExists: Boolean(boundTemplate),
      templateName: boundTemplate?.name ?? null,
      referrerId: defaultAuthorizedReferrerId,
      rates: settings.exchangeRates,
      origin,
      allCampaigns: campaigns,
    });

    const rows = [
      {
        key: 'main-advertiser',
        item: links.trackingUrl,
        actionButton: (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => handleTriggerTrackedClick(campaign)}
            className="h-7 px-2.5 text-[11px]"
          >
            <MousePointerClick className="h-3 w-3" />
            <span>Test Click Attribution</span>
          </Button>
        ),
      },
      {
        key: 'user-submission',
        item: links.userSubmissionUrl,
        actionButton: links.userSubmissionUrl.configured ? (
          <div className="inline-flex items-center gap-1.5">
            <a
              href={links.userSubmissionUrl.appRoute}
              className="inline-flex h-7 items-center gap-1.5 rounded-lg bg-[#E03609] px-2.5 text-[11px] font-medium text-white hover:bg-[#B9160A] transition-colors"
            >
              <ExternalLink className="h-3 w-3" />
              <span>Open Submission Link ({links.userSubmissionUrl.appRoute})</span>
            </a>
            {links.userSubmissionUrl.alternateShortUrl && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  navigator.clipboard?.writeText(
                    links.userSubmissionUrl.alternateShortUrl!
                  );
                  toast.success('Copied compact /l/ alias link to clipboard');
                }}
                className="h-7 px-2 text-[11px]"
              >
                <Copy className="h-3 w-3" />
                <span>Copy Short Alias</span>
              </Button>
            )}
          </div>
        ) : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setViewingCampaignId(null);
              setEditingWizardCampaignId(campaign.id);
              setActiveSection('campaign-create');
            }}
            className="h-7 px-2.5 text-[11px]"
          >
            <FileCode2 className="h-3 w-3" />
            <span>Bind Template in Wizard</span>
          </Button>
        ),
      },
      {
        key: 'referral',
        item: links.referralLink,
        actionButton: (
          <a
            href={links.referralLink.appRoute}
            className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 text-[11px] font-medium text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700 transition-colors"
          >
            <ExternalLink className="h-3 w-3" />
            <span>Open Referral Generator (/r/{links.referralLink.shortCode})</span>
          </a>
        ),
      },
    ];

    return (
      <div
        data-testid="campaign-permanent-links"
        className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-[#090D16]/90"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Link2 className="h-4 w-4 text-[#D92D10] dark:text-[#FB7A24]" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white">
              Campaign Links (Main Advertiser · User Submission · Referral)
            </h3>
          </div>
          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
            Campaign: {campaign.id} · Offer ID: {campaign.offerId || campaign.id} · Method: {campaign.trackingMethod}
          </span>
        </div>

        <div className="space-y-3">
          {rows.map(({ key, item, actionButton }, index) => (
            <motion.div
              key={key}
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              whileHover={{ y: -2, scale: 1.004 }}
              transition={{
                duration: 0.28,
                delay: index * 0.05,
                ease: [0.22, 1, 0.36, 1],
              }}
              data-testid={`campaign-link-row-${key}`}
              className="rounded-lg border border-slate-200 bg-white p-3.5 shadow-2xs transition-shadow hover:shadow-md dark:border-slate-800 dark:bg-[#0F1623]"
            >
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="text-xs font-semibold text-slate-900 dark:text-white">
                    {item.label}
                  </span>
                  <span
                    className={cn(
                      'inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-medium shrink-0',
                      item.configured
                        ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                        : 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
                    )}
                  >
                    {item.configured ? (
                      <CheckCircle2 className="h-3 w-3" />
                    ) : (
                      <AlertTriangle className="h-3 w-3" />
                    )}
                    {item.statusLabel}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  {actionButton}
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={!item.url.startsWith('http')}
                    onClick={() => {
                      navigator.clipboard?.writeText(item.url);
                      toast.success(`Copied ${item.shortLabel} to clipboard`);
                    }}
                    className="h-7 px-2.5 text-[11px]"
                  >
                    <Copy className="h-3 w-3" />
                    <span>Copy Link</span>
                  </Button>
                </div>
              </div>

              <div className="mt-2 min-w-0 overflow-hidden rounded border border-slate-200/90 bg-slate-50 px-2.5 py-1.5 font-mono text-[11px] text-slate-800 break-all dark:border-slate-800 dark:bg-[#090D16] dark:text-slate-200">
                {item.url}
              </div>

              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="min-w-0 break-words">
                  Identifier:{' '}
                  <strong className="font-mono text-slate-700 dark:text-slate-300">
                    {item.campaignId} / {item.offerId}
                  </strong>
                </span>
                <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 break-words">
                  Params & Macros: {item.requiredParams.join(' · ')}
                </span>
              </div>

              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {item.description}
              </p>

              {item.errorMessage && (
                <div
                  role="alert"
                  className="mt-2 flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-800 dark:text-amber-300"
                >
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{item.errorMessage}</span>
                </div>
              )}
            </motion.div>
          ))}
        </div>
      </div>
    );
  };

  const columns = useMemo<ColumnDef<CampaignRecord>[]>(
    () => [
      {
        id: 'select',
        header: ({ table }) => (
          <Checkbox
            aria-label="Select all campaigns"
            checked={table.getIsAllPageRowsSelected()}
            onCheckedChange={(val) => table.toggleAllPageRowsSelected(!!val)}
          />
        ),
        cell: ({ row }) => (
          <Checkbox
            aria-label={`Select ${row.original.name}`}
            checked={row.getIsSelected()}
            onCheckedChange={(val) => row.toggleSelected(!!val)}
          />
        ),
        enableSorting: false,
        enableHiding: false,
      },
      {
        accessorKey: 'name',
        header: 'Campaign & Offer ID',
        cell: ({ row }) => {
          const c = row.original;
          return (
            <div className="flex items-center gap-2.5">
              {c.logoAsset?.dataUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={c.logoAsset.dataUrl}
                  alt={c.name}
                  className="h-8 w-8 shrink-0 rounded-lg border border-slate-200 object-cover dark:border-slate-700"
                />
              ) : (
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#E03609]/10 font-mono text-[11px] font-bold text-[#D92D10] dark:bg-[#E03609]/20 dark:text-[#FB7A24]">
                  {(c.brand || c.name || 'CX').slice(0, 2).toUpperCase()}
                </div>
              )}
              <div>
                <MotionActionButton
                  type="button"
                  motionPreset="subtle"
                  onClick={() => setFullPageCampaignId(c.id)}
                  className="font-semibold text-left text-slate-900 hover:text-[#D92D10] dark:text-white dark:hover:text-blue-400 cursor-pointer"
                >
                  {c.name}
                </MotionActionButton>
                <div className="font-mono text-[11px] text-slate-400">
                  {c.offerId || c.id} · {c.trackingMethod || 'S2S'} · {c.templateId || 'No TPL'}
                </div>
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: 'brand',
        header: 'Brand',
        cell: ({ row }) => (
          <span className="font-medium text-slate-700 dark:text-slate-300">
            {row.original.brand}
          </span>
        ),
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => <StatusIndicator status={row.original.status} />,
      },
      {
        id: 'submissionCount',
        header: 'Submission',
        accessorFn: (row) => campaignLiveStatsMap.get(row.id)?.submissions ?? 0,
        cell: ({ row }) => {
          const subCount = campaignLiveStatsMap.get(row.original.id)?.submissions ?? 0;
          return (
            <span className="font-mono font-medium tabular-nums text-slate-800 dark:text-slate-200">
              {formatCompactNumber(subCount)}
            </span>
          );
        },
      },
      {
        id: 'conversionCount',
        header: 'Conversion',
        accessorFn: (row) => campaignLiveStatsMap.get(row.id)?.conversions ?? 0,
        cell: ({ row }) => {
          const convCount = campaignLiveStatsMap.get(row.original.id)?.conversions ?? 0;
          return (
            <span className="font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200">
              {formatCompactNumber(convCount)}
            </span>
          );
        },
      },
      {
        id: 'revenue',
        header: 'Revenue (INR)',
        accessorFn: (row) => getCampaignRevenueInINR(row, settings.exchangeRates),
        cell: ({ row }) => {
          const c = row.original;
          const revInr = getCampaignRevenueInINR(c, settings.exchangeRates);
          return (
            <div>
              <div className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                {formatINR(revInr)}
              </div>
              {c.currency !== 'INR' && (
                <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                  {c.currency} {formatCompactNumber(c.revenue)} @ ₹{c.exchangeRateToInr}
                </div>
              )}
            </div>
          );
        },
      },
      {
        id: 'payoutAmount',
        header: 'Payout & Margin (INR)',
        accessorFn: (row) => getCampaignUnitPayoutInINR(row, settings.exchangeRates),
        cell: ({ row }) => {
          const c = row.original;
          const advInr = getCampaignAdvertiserPayoutInINR(c, settings.exchangeRates);
          const unitInr = getCampaignUnitPayoutInINR(c, settings.exchangeRates);
          const refInr = getCampaignReferralPayoutInINR(c, settings.exchangeRates);
          const margins = calculateProfitMargins(advInr, unitInr, refInr);
          return (
            <div>
              <span className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                {c.payoutType} {formatINR(unitInr)}
              </span>
              <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                Adv: {formatINR(advInr)} ·{' '}
                <span
                  className={
                    margins.isNegativeGross
                      ? 'text-red-500 font-semibold'
                      : 'text-emerald-600 dark:text-emerald-400 font-semibold'
                  }
                >
                  {margins.isZeroAdvertiser ? 'N/A' : `${margins.grossMarginPercent}%`}
                </span>
              </div>
            </div>
          );
        },
      },
      {
        accessorKey: 'createdAt',
        header: 'Created Date',
        cell: ({ row }) => (
          <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
            {row.original.createdAt}
          </span>
        ),
      },
      {
        id: 'actions',
        header: 'Actions',
        enableSorting: false,
        cell: ({ row }) => {
          const c = row.original;
          const isActive = c.status === 'active';
          return (
            <div className="flex items-center gap-1.5">
              <MotionActionButton
                type="button"
                motionPreset="icon"
                aria-label={`View ${c.name}`}
                title={`View ${c.name}`}
                onClick={() => setViewingCampaignId(c.id)}
                className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[#FFF3EB] text-[#D92D10] shadow-2xs transition-colors duration-150 hover:bg-[#E03609] hover:text-white hover:shadow-[0_6px_14px_-3px_rgba(217,45,16,0.45)] dark:bg-[#EA4310]/15 dark:text-[#FB923C] dark:hover:bg-[#E03609] dark:hover:text-white cursor-pointer"
              >
                <Eye className="h-4 w-4" />
              </MotionActionButton>

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`Actions for ${c.name}`}
                    className="h-9 w-9 rounded-full"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="end"
                  data-testid={`campaign-menu-${c.id}`}
                >
                  <DropdownMenuItem
                    onClick={() => {
                      if (isActive) {
                        setPausingCampaign(c);
                      } else {
                        updateCampaign(c.id, { status: 'active' });
                        toast.success(`Campaign ${c.id} resumed`);
                      }
                    }}
                  >
                    {isActive ? (
                      <>
                        <Pause className="h-3.5 w-3.5" />
                        <span>Pause</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3.5 w-3.5" />
                        <span>Resume</span>
                      </>
                    )}
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => setEditingCampaign(c)}>
                    <Pencil className="h-3.5 w-3.5" />
                    <span>Edit</span>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onClick={() => setDeletingCampaign(c)}
                    className="text-red-600 focus:text-red-600 dark:text-red-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Delete</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          );
        },
      },
    ],
    [
      campaignLiveStatsMap,
      updateCampaign,
      settings.exchangeRates,
    ]
  );

  // Render Live User Submission Modal (shared between Table, Modal, and Full Campaign View)
  const boundModalTemplate = submissionModalCampaign
    ? templates.find((t) => t.id === submissionModalCampaign.templateId)
    : null;

  const submissionModalDialog = (
    <Dialog
      open={!!submissionModalCampaign}
      onOpenChange={(open) => !open && setSubmissionModalCampaignId(null)}
    >
      <DialogContent className="max-w-xl">
        {submissionModalCampaign && boundModalTemplate && (
          <>
            <DialogHeader>
              <div className="flex flex-wrap items-center gap-2">
                <DialogTitle>
                  User Submission Intake · {submissionModalCampaign.offerId}
                </DialogTitle>
                <Badge variant="info">{boundModalTemplate.id}</Badge>
              </div>
              <DialogDescription>
                Live campaign intake form rendered from saved template &ldquo;{boundModalTemplate.name}&rdquo; ({boundModalTemplate.id}). Validated submissions are stored in Submission Telemetry.
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={handleLiveUserSubmissionSubmit} className="space-y-4 text-xs">
              {submissionErrors.length > 0 && (
                <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-400 space-y-1">
                  {submissionErrors.map((err, idx) => (
                    <div key={idx}>• {err}</div>
                  ))}
                </div>
              )}

              {/* Attribution Context Strip */}
              <div className="grid grid-cols-1 gap-2.5 rounded-lg border border-slate-200 bg-slate-50/80 p-3 sm:grid-cols-2 dark:border-slate-800 dark:bg-[#090D16]">
                <div className="space-y-1">
                  <Label htmlFor="sub-ctx-click" className="text-[10px]">
                    Click ID Attribution ({'{c}'})
                  </Label>
                  <Input
                    id="sub-ctx-click"
                    value={activeClickContextId}
                    onChange={(e) => setActiveClickContextId(e.target.value)}
                    className="h-7 font-mono text-[11px]"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="sub-ctx-subid" className="text-[10px]">
                    Sub ID ({'{x}'})
                  </Label>
                  <Input
                    id="sub-ctx-subid"
                    value={activeSubIdContext}
                    onChange={(e) => setActiveSubIdContext(e.target.value)}
                    className="h-7 font-mono text-[11px]"
                  />
                </div>
              </div>

              {/* Dynamic Schema Fields from Bound Template */}
              <div className="space-y-3 rounded-lg border border-slate-200 p-3.5 dark:border-slate-800">
                <div className="flex items-center justify-between border-b border-slate-200 pb-2 dark:border-slate-800">
                  <span className="font-mono text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    Template Schema: {boundModalTemplate.id} ({boundModalTemplate.fields.length} fields)
                  </span>
                </div>

                {boundModalTemplate.fields.map((field) => {
                  const fieldId = `live-sub-field-${field.key}`;
                  if (field.type === 'checkbox') {
                    return (
                      <div
                        key={field.id}
                        className="flex items-center gap-2.5 rounded-md border border-slate-200/80 bg-slate-50/50 p-2.5 dark:border-slate-800 dark:bg-[#090D16]/50"
                      >
                        <Checkbox
                          id={fieldId}
                          checked={Boolean(submissionFormValues[field.key])}
                          onCheckedChange={(checked) =>
                            setSubmissionFormValues((prev) => ({
                              ...prev,
                              [field.key]: Boolean(checked),
                            }))
                          }
                        />
                        <Label htmlFor={fieldId} className="text-xs cursor-pointer">
                          {field.label}{' '}
                          {field.required && <span className="text-red-500">*</span>}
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
                          {field.required && <span className="text-red-500">*</span>}
                        </Label>
                        <ThemedSelect
                          id={fieldId}
                          ariaLabel={field.label}
                          value={String(submissionFormValues[field.key] ?? '')}
                          onValueChange={(val) =>
                            setSubmissionFormValues((prev) => ({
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
                        {field.required && <span className="text-red-500">*</span>}
                      </Label>
                      <Input
                        id={fieldId}
                        type={field.type === 'number' ? 'number' : field.type === 'email' ? 'email' : 'text'}
                        placeholder={field.placeholder}
                        value={String(submissionFormValues[field.key] ?? '')}
                        onChange={(e) =>
                          setSubmissionFormValues((prev) => ({
                            ...prev,
                            [field.key]: e.target.value,
                          }))
                        }
                      />
                    </div>
                  );
                })}
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setSubmissionModalCampaignId(null)}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm">
                  <Send className="h-3.5 w-3.5" />
                  <span>Validate & Record Submission</span>
                </Button>
              </DialogFooter>
            </form>
          </>
        )}
      </DialogContent>
    </Dialog>
  );

  // Full Campaign Details & End-to-End Attribution View
  if (fullPageCampaign) {
    const campaignSubmissions = deduplicatedSubmissions.filter(
      (s) => s.campaignId === fullPageCampaign.id
    );
    const campaignConversions = conversions.filter(
      (c) => c.campaignId === fullPageCampaign.id
    );
    const campaignClicks = clicks.filter(
      (clk) => clk.campaignId === fullPageCampaign.id
    );

    return (
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setFullPageCampaignId(null)}
              className="h-8 px-2.5 text-xs"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>All Campaigns</span>
            </Button>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
                  {fullPageCampaign.name}
                </h1>
                <Badge variant="info">{fullPageCampaign.offerId}</Badge>
                <Badge variant="neutral">{fullPageCampaign.trackingMethod}</Badge>
                <StatusIndicator status={fullPageCampaign.status} />
              </div>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {fullPageCampaign.id} · {fullPageCampaign.brand} · Bound Template:{' '}
                {fullPageCampaign.templateId || 'None'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleTriggerTrackedClick(fullPageCampaign)}
            >
              <MousePointerClick className="h-3.5 w-3.5" />
              <span>Simulate Click</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => openLiveSubmissionModal(fullPageCampaign)}
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Open Submission Form</span>
            </Button>
            <Button
              size="sm"
              onClick={() => {
                const latestClick = campaignClicks[0]?.clickId || 'cx_clk_9948210a';
                const evtId =
                  fullPageCampaign.payableEventId ||
                  fullPageCampaign.conversionEvents[0]?.identifier ||
                  'approved';
                const res = dispatchUnifiedPostback({
                  method: fullPageCampaign.trackingMethod || 'S2S',
                  mode: 'production',
                  clickId: latestClick,
                  offerId: fullPageCampaign.offerId,
                  campaignId: fullPageCampaign.id,
                  event: evtId,
                  status: 'approved',
                  txId: `conv_${Date.now().toString(36)}`,
                });
                if (res.ok) {
                  toast.success(
                    `Recorded verified conversion (${evtId}) for Click ${latestClick} · Payout ${formatINR(res.payoutIssuedInr)}`
                  );
                } else {
                  toast.error(res.validationErrors[0] || 'Postback rejected');
                }
              }}
            >
              <Send className="h-3.5 w-3.5" />
              <span>Fire Conversion Event</span>
            </Button>
          </div>
        </div>

        {/* Permanent Campaign Links Section */}
        {renderPermanentLinksPanel(fullPageCampaign)}

        {/* Attribution Telemetry Summary Cards */}
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {[
            {
              key: 'clicks',
              label: 'Tracked Clicks',
              value: `${formatCompactNumber(fullPageCampaign.clicks)} (${campaignClicks.length} recent)`,
              valueClass: 'text-slate-900 dark:text-white',
            },
            {
              key: 'submissions',
              label: `User Submissions (${fullPageCampaign.templateId})`,
              value: String(campaignSubmissions.length),
              valueClass: 'text-[#D92D10] dark:text-[#FB7A24]',
            },
            {
              key: 'conversions',
              label: 'Conversions / Cap',
              value: `${formatCompactNumber(fullPageCampaign.conversions)} / ${
                fullPageCampaign.unlimitedCap
                  ? '∞'
                  : formatCompactNumber(fullPageCampaign.totalCap)
              }`,
              valueClass: 'text-emerald-600 dark:text-emerald-400',
            },
            {
              key: 'confirmed',
              label: 'Confirmed Ledger Events',
              value: String(
                campaignConversions.filter(
                  (c) => c.status === 'approved' && c.isPayableEvent !== false
                ).length
              ),
              valueClass: 'text-slate-900 dark:text-white',
            },
          ].map((stat, idx) => (
            <motion.div
              key={stat.key}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              whileHover={{ y: -3, scale: 1.015 }}
              transition={{
                duration: 0.3,
                delay: idx * 0.05,
                ease: [0.22, 1, 0.36, 1],
              }}
            >
              <Card className="p-4 transition-shadow hover:shadow-md">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {stat.label}
                </div>
                <div
                  className={cn(
                    'mt-1 font-mono text-lg font-bold',
                    stat.valueClass
                  )}
                >
                  {stat.value}
                </div>
              </Card>
            </motion.div>
          ))}
        </div>

        {/* Linked Submissions, Conversions & Click Attribution Stream */}
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            whileHover={{ y: -2 }}
            transition={{ duration: 0.32, delay: 0.15, ease: [0.22, 1, 0.36, 1] }}
          >
            <Card className="p-4 space-y-3 transition-shadow hover:shadow-md">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white">
                  Linked User Submissions ({campaignSubmissions.length})
                </h3>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setActiveSection('reports-submission')}
                  className="h-7 text-xs"
                >
                  View Submission Report
                </Button>
              </div>
              {campaignSubmissions.length === 0 ? (
                <p className="text-xs text-slate-400 py-4">
                  No submissions recorded for this campaign yet. Click &ldquo;Open Submission Form&rdquo; above to test.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {campaignSubmissions.slice(0, 5).map((sub) => (
                    <div key={sub.id} className="py-2.5 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-mono font-semibold text-slate-900 dark:text-white">
                          {sub.id} · Click: {sub.clickId}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {sub.leadEmail} · {sub.templateId} · {sub.ipAddress}
                        </div>
                      </div>
                      <StatusIndicator status={sub.status} />
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            whileHover={{ y: -2 }}
            transition={{ duration: 0.32, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
          >
            <Card className="p-4 space-y-3 transition-shadow hover:shadow-md">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white">
                  Linked Conversions & Clicks ({campaignConversions.length} Conv / {campaignClicks.length} Clicks)
                </h3>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setActiveSection('reports-conversion')}
                  className="h-7 text-xs"
                >
                  View Conversion Ledger
                </Button>
              </div>
              {campaignConversions.length === 0 ? (
                <p className="text-xs text-slate-400 py-4">
                  No conversions recorded for this campaign yet.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {campaignConversions.slice(0, 5).map((conv) => (
                    <div key={conv.id} className="py-2.5 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-mono font-semibold text-slate-900 dark:text-white">
                          {conv.conversionId} · Click: {conv.clickId}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Event: {conv.eventType} · Tracking: {conv.trackingStatus} · IP: {conv.ipAddress}
                        </div>
                      </div>
                      <StatusIndicator status={conv.status} />
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </motion.div>
        </div>

        {submissionModalDialog}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            All Campaigns
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Manage active offers, permanent Tracking / User Submission / Referral links, Offer IDs, INR payouts & margins, and total cap states.
          </p>
        </div>
        <Button
          size="sm"
          onClick={() => {
            setEditingWizardCampaignId(null);
            setActiveSection('campaign-create');
          }}
        >
          <PlusCircle className="h-3.5 w-3.5" />
          <span>Create Campaign</span>
        </Button>
      </div>

      {/* Animated Campaign Cards Grid */}
      <div
        data-testid="campaign-cards-grid"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3"
      >
        {campaigns.map((c, index) => {
          const revInr = getCampaignRevenueInINR(c, settings.exchangeRates);
          const advInr = getCampaignAdvertiserPayoutInINR(c, settings.exchangeRates);
          const unitInr = getCampaignUnitPayoutInINR(c, settings.exchangeRates);
          const refInr = getCampaignReferralPayoutInINR(c, settings.exchangeRates);
          const margins = calculateProfitMargins(advInr, unitInr, refInr);
          const liveStats = campaignLiveStatsMap.get(c.id);
          const subCount = liveStats?.submissions ?? 0;
          const approvedConvCount = liveStats?.conversions ?? 0;

          return (
            <motion.div
              key={c.id}
              data-testid={`campaign-card-${c.id}`}
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              whileHover={{ y: -4, scale: 1.012 }}
              whileTap={{ scale: 0.995 }}
              transition={{
                duration: 0.32,
                delay: index * 0.045,
                ease: [0.22, 1, 0.36, 1],
              }}
              className="group relative flex flex-col justify-between rounded-[22px] border border-black/[0.06] bg-white p-5 shadow-2xs transition-shadow duration-200 hover:shadow-[0_14px_30px_-10px_rgba(217,45,16,0.16)] dark:border-white/[0.08] dark:bg-[#16110F]"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {c.logoAsset?.dataUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={c.logoAsset.dataUrl}
                        alt={c.name}
                        className="h-10 w-10 shrink-0 rounded-xl border border-slate-200 object-cover dark:border-slate-700"
                      />
                    ) : (
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E03609]/10 font-mono text-xs font-bold text-[#D92D10] dark:bg-[#E03609]/20 dark:text-[#FB7A24]">
                        {(c.brand || c.name || 'CX').slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <MotionActionButton
                        type="button"
                        motionPreset="subtle"
                        onClick={() => setFullPageCampaignId(c.id)}
                        className="truncate block text-left text-sm font-bold text-slate-900 group-hover:text-[#D92D10] dark:text-white dark:group-hover:text-[#FB7A24] transition-colors cursor-pointer"
                      >
                        {c.name}
                      </MotionActionButton>
                      <div className="mt-0.5 flex flex-wrap items-center gap-1.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                        <span>{c.offerId || c.id}</span>
                        <span>·</span>
                        <span>{c.brand}</span>
                      </div>
                    </div>
                  </div>
                  <StatusIndicator status={c.status} />
                </div>

                <div className="mt-4 grid grid-cols-3 gap-2 rounded-xl bg-[#FAF8F5] p-3 text-xs dark:bg-neutral-900/70">
                  <div>
                    <div className="text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Payout
                    </div>
                    <div className="mt-0.5 font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                      {formatINR(unitInr)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Conv / Sub
                    </div>
                    <div className="mt-0.5 font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                      {formatCompactNumber(approvedConvCount)} / {formatCompactNumber(subCount)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Revenue
                    </div>
                    <div className="mt-0.5 font-mono font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {formatINR(revInr)}
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between gap-2 border-t border-black/[0.05] pt-3 text-[11px] dark:border-white/[0.06]">
                <div className="flex items-center gap-2 font-mono text-slate-500 dark:text-slate-400">
                  <span className="rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-slate-700 dark:bg-neutral-800 dark:text-slate-300">
                    {c.trackingMethod || 'S2S'}
                  </span>
                  <span
                    className={cn(
                      'font-semibold',
                      margins.isNegativeGross
                        ? 'text-red-500'
                        : 'text-emerald-600 dark:text-emerald-400'
                    )}
                  >
                    {margins.isZeroAdvertiser ? 'N/A' : `${margins.grossMarginPercent}% margin`}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setViewingCampaignId(c.id)}
                    className="h-7 px-2.5 text-[11px]"
                  >
                    <Link2 className="h-3 w-3" />
                    <span>Links</span>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setFullPageCampaignId(c.id)}
                    className="h-7 px-2.5 text-[11px] text-[#D92D10] hover:text-[#B9160A] dark:text-[#FB7A24]"
                  >
                    <Eye className="h-3 w-3" />
                    <span>Details</span>
                  </Button>
                </div>
              </div>
            </motion.div>
          );
        })}
      </div>

      <DataTable
        data={campaigns as unknown as Record<string, unknown>[]}
        columns={columns as unknown as ColumnDef<Record<string, unknown>, unknown>[]}
        searchPlaceholder="Search campaign name, Offer ID, brand, or vertical..."
        searchKeys={['name', 'id', 'offerId', 'brand', 'category', 'trackingMethod', 'payoutType']}
        dateKey="createdAt"
        exportFilename="crosx-campaigns-v2-inr.csv"
        facets={[
          {
            key: 'status',
            label: 'Status',
            options: [
              { label: 'Active', value: 'active' },
              { label: 'Paused', value: 'paused' },
              { label: 'Draft', value: 'draft' },
              { label: 'Completed', value: 'completed' },
            ],
          },
          {
            key: 'trackingMethod',
            label: 'Method',
            options: [
              { label: 'S2S', value: 'S2S' },
              { label: 'GET', value: 'GET' },
              { label: 'Browser Pixel', value: 'Browser Pixel' },
              { label: 'CRM', value: 'CRM' },
              { label: 'Offer Code', value: 'Offer Code' },
            ],
          },
        ]}
        bulkActions={[
          {
            label: 'Pause Selected',
            variant: 'outline',
            onExecute: (rows, clear) => {
              setBulkPausePending({
                ids: rows.map((r) => String(r.id)),
                clear,
              });
            },
          },
          {
            label: 'Activate Selected',
            variant: 'default',
            onExecute: (rows, clear) => {
              rows.forEach((r) =>
                updateCampaign(String(r.id), { status: 'active' })
              );
              toast.success(`Activated ${rows.length} campaign(s)`);
              clear();
            },
          },
        ]}
      />

      {/* Simplified Campaign Details Modal — Displays strictly the 3 main links */}
      <Dialog
        open={!!viewingCampaign}
        onOpenChange={(open) => !open && setViewingCampaignId(null)}
      >
        <DialogContent className="max-w-3xl max-h-[90vh] overflow-y-auto">
          {viewingCampaign && (
            <>
              <DialogHeader>
                <div className="flex flex-wrap items-center gap-2">
                  <DialogTitle>{viewingCampaign.name}</DialogTitle>
                  <StatusIndicator status={viewingCampaign.status} />
                </div>
                <DialogDescription>
                  Campaign ID: {viewingCampaign.id} · Offer ID:{' '}
                  {viewingCampaign.offerId || viewingCampaign.id} · Brand:{' '}
                  {viewingCampaign.brand} · Method: {viewingCampaign.trackingMethod || 'S2S'}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 text-xs">
                {/* Strictly the 3 Primary Campaign Links: Main Advertiser URL, User Submission URL, Referral URL */}
                {renderPermanentLinksPanel(viewingCampaign)}
              </div>

              <DialogFooter className="flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setViewingCampaignId(null)}
                >
                  Close
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    const id = viewingCampaign.id;
                    setViewingCampaignId(null);
                    setFullPageCampaignId(id);
                  }}
                >
                  <Users className="h-3.5 w-3.5" />
                  <span>Full Campaign Attribution View</span>
                </Button>
                <Button
                  size="sm"
                  onClick={() => {
                    const camp = viewingCampaign;
                    setViewingCampaignId(null);
                    setEditingWizardCampaignId(camp.id);
                    setActiveSection('campaign-create');
                  }}
                >
                  Edit in Wizard
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Live User Submission Modal */}
      {submissionModalDialog}

      {/* Quick Edit Campaign Modal */}
      <Dialog
        open={!!editingCampaign}
        onOpenChange={(open) => !open && setEditingCampaign(null)}
      >
        <DialogContent>
          {editingCampaign && (
            <>
              <DialogHeader>
                <DialogTitle>
                  Quick Edit · {editingCampaign.offerId || editingCampaign.id}
                </DialogTitle>
                <DialogDescription>
                  Update campaign name, status, payout amount, or total conversion cap.
                </DialogDescription>
              </DialogHeader>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const nextRefPayout = Math.max(
                    0,
                    Number(editingCampaign.referralPayout) || 0
                  );
                  updateCampaign(editingCampaign.id, {
                    name: editingCampaign.name,
                    brand: editingCampaign.brand,
                    status: editingCampaign.status,
                    payoutAmount: Number(editingCampaign.payoutAmount),
                    referralPayout: nextRefPayout,
                    totalCap: Number(editingCampaign.totalCap ?? editingCampaign.dailyCap),
                    dailyCap: Number(editingCampaign.totalCap ?? editingCampaign.dailyCap),
                    advancedOptions: {
                      ...editingCampaign.advancedOptions,
                      referralFeaturesEnabled:
                        nextRefPayout > 0
                          ? true
                          : Boolean(editingCampaign.advancedOptions?.referralFeaturesEnabled),
                    },
                  });
                  toast.success(`Saved changes to ${editingCampaign.id}`);
                  setEditingCampaign(null);
                }}
                className="space-y-4"
              >
                <div className="space-y-1.5">
                  <Label htmlFor="edit-cmp-name">Campaign Name</Label>
                  <Input
                    id="edit-cmp-name"
                    value={editingCampaign.name}
                    onChange={(e) =>
                      setEditingCampaign({ ...editingCampaign, name: e.target.value })
                    }
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="edit-cmp-status">Status</Label>
                    <ThemedSelect
                      id="edit-cmp-status"
                      ariaLabel="Campaign Status"
                      value={editingCampaign.status}
                      onValueChange={(val) =>
                        setEditingCampaign({
                          ...editingCampaign,
                          status: val as CampaignRecord['status'],
                        })
                      }
                      options={EDIT_STATUS_OPTIONS}
                      searchable={false}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="edit-cmp-payout">
                      User Payout ({editingCampaign.currency})
                    </Label>
                    <Input
                      id="edit-cmp-payout"
                      type="number"
                      step="0.5"
                      min={0}
                      value={editingCampaign.payoutAmount}
                      onChange={(e) =>
                        setEditingCampaign({
                          ...editingCampaign,
                          payoutAmount: Number(e.target.value),
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="edit-cmp-referral-payout">
                      Referral Payout ({editingCampaign.currency})
                    </Label>
                    <Input
                      id="edit-cmp-referral-payout"
                      type="number"
                      step="0.5"
                      min={0}
                      value={editingCampaign.referralPayout ?? 0}
                      onChange={(e) =>
                        setEditingCampaign({
                          ...editingCampaign,
                          referralPayout: Number(e.target.value),
                        })
                      }
                    />
                  </div>
                </div>
                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setEditingCampaign(null)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" size="sm">
                    Save Changes
                  </Button>
                </DialogFooter>
              </form>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Pause Single Campaign Confirmation Modal */}
      <ConfirmActionDialog
        open={!!pausingCampaign}
        onOpenChange={(open) => !open && setPausingCampaign(null)}
        variant="warning"
        title={`Pause campaign ${pausingCampaign?.id ?? ''}?`}
        description="Pausing stops new submissions and pauses live tracking intake for this campaign until resumed."
        itemSummary={
          pausingCampaign
            ? `${pausingCampaign.name} (${pausingCampaign.offerId || pausingCampaign.id})`
            : undefined
        }
        confirmLabel="Pause Campaign"
        onConfirm={() => {
          if (!pausingCampaign) return;
          updateCampaign(pausingCampaign.id, { status: 'paused' });
          toast.success(`Campaign ${pausingCampaign.id} paused`);
          setPausingCampaign(null);
        }}
      />

      {/* Bulk Pause Confirmation Modal */}
      <ConfirmActionDialog
        open={!!bulkPausePending}
        onOpenChange={(open) => !open && setBulkPausePending(null)}
        variant="warning"
        title={`Pause ${bulkPausePending?.ids.length ?? 0} selected campaign(s)?`}
        description="Selected campaigns will immediately stop accepting new user submissions until resumed."
        itemSummary={
          bulkPausePending
            ? `Campaign IDs: ${bulkPausePending.ids.join(', ')}`
            : undefined
        }
        confirmLabel="Pause Selected"
        onConfirm={() => {
          if (!bulkPausePending) return;
          bulkPausePending.ids.forEach((id) =>
            updateCampaign(id, { status: 'paused' })
          );
          toast.success(`Paused ${bulkPausePending.ids.length} campaign(s)`);
          bulkPausePending.clear();
          setBulkPausePending(null);
        }}
      />

      {/* Delete Campaign Confirmation Modal */}
      <ConfirmActionDialog
        open={!!deletingCampaign}
        onOpenChange={(open) => !open && setDeletingCampaign(null)}
        variant="danger"
        title={`Delete campaign ${deletingCampaign?.id ?? ''}?`}
        description="This permanently removes the campaign and halts all associated tracking links. This action cannot be undone."
        itemSummary={
          deletingCampaign
            ? `${deletingCampaign.name} (${deletingCampaign.offerId || deletingCampaign.id})`
            : undefined
        }
        confirmLabel="Delete Campaign"
        onConfirm={() => {
          if (!deletingCampaign) return;
          deleteCampaign(deletingCampaign.id);
          toast.success(`Deleted campaign ${deletingCampaign.id}`);
          setDeletingCampaign(null);
        }}
      />
    </div>
  );
}
