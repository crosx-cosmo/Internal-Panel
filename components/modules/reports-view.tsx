'use client';

import React, { useState, useMemo } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  FileSpreadsheet,
  Repeat,
  CheckCircle2,
  Clock,
  AlertTriangle,
  XCircle,
  RefreshCw,
  Eye,
  Trash2,
  Ban,
  DatabaseZap,
  UserCheck,
  Copy,
} from 'lucide-react';
import { useCrosXStore } from '@/lib/store-context';
import type {
  SubmissionRecord,
  ConversionRecord,
} from '@/lib/mock-data';
import {
  formatCurrency,
  evaluateSubmissionLifecycle,
  filterConfirmedConversionLedger,
  filterDeliveredConversionLedger,
  resolveSubmissionConversionStatus,
  deduplicateSubmissions,
  mapConversionsToSubmissionsOneToOne,
  SUBMISSION_CONFIRMATION_WINDOW_DAYS,
  type ConversionTrackingStatus,
} from '@/lib/crosx-logic';
import { DataTable, type ExportColumnConfig } from '@/components/shared/data-table';
import { StatusIndicator } from '@/components/shared/status-indicator';
import { CampaignLogoCircle } from '@/components/shared/campaign-logo-circle';
import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { Checkbox } from '@/components/ui/controls';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button, MotionActionButton } from '@/components/ui/button';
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

interface ReportsViewProps {
  reportType: 'submission' | 'click' | 'conversion';
}

export function ReportsView({ reportType }: ReportsViewProps) {
  const {
    submissions,
    clicks,
    conversions,
    referrals,
    deleteSubmission,
    updateConversionStatus,
    deleteConversion,
    campaigns,
    settings,
    setActiveSection,
  } = useCrosXStore();

  // Ensure any legacy 'click' reportType falls back cleanly to 'submission'
  const activeTab: 'submission' | 'conversion' =
    reportType === 'conversion' ? 'conversion' : 'submission';

  const [inspectingSubmission, setInspectingSubmission] =
    useState<SubmissionRecord | null>(null);
  const [inspectingConversion, setInspectingConversion] =
    useState<ConversionRecord | null>(null);
  const [pendingConvAction, setPendingConvAction] = useState<{
    mode: 'reject' | 'delete';
    ids: string[];
    summary: string;
    clear?: () => void;
  } | null>(null);
  const [pendingSubDelete, setPendingSubDelete] = useState<{
    ids: string[];
    summary: string;
    clear?: () => void;
  } | null>(null);

  // Deduplicated unique submissions (repeat submissions from same user on same campaign never double-counted)
  const deduplicatedSubmissions = useMemo(
    () => deduplicateSubmissions(submissions, conversions),
    [submissions, conversions]
  );

  // Strict 1:1 conversion-to-submission mapping (payable conversions only, cross-offer aware)
  const oneToOneConversionMap = useMemo(
    () => mapConversionsToSubmissionsOneToOne(deduplicatedSubmissions, conversions, campaigns),
    [deduplicatedSubmissions, conversions, campaigns]
  );

  // Confirmed payable conversions for KPIs & submission lifecycle verification
  const confirmedConversions = useMemo(
    () => filterConfirmedConversionLedger(conversions),
    [conversions]
  );

  // Full delivered conversion ledger including non-payable tracked milestones (e.g. Install / App_installed at ₹0)
  const displayedConversions = useMemo(
    () => filterDeliveredConversionLedger(conversions),
    [conversions]
  );

  const trackedMilestoneCount = useMemo(
    () =>
      displayedConversions.filter((c) => c.isPayableEvent === false).length,
    [displayedConversions]
  );

  // O(1) lookup maps for campaigns & referrals (matches by both campaign id and offerId)
  const campaignById = useMemo(() => {
    const map = new Map<string, (typeof campaigns)[number]>();
    for (const c of campaigns) {
      map.set(c.id, c);
      if (c.offerId) {
        map.set(c.offerId, c);
      }
    }
    return map;
  }, [campaigns]);

  const referralByCampAndCode = useMemo(() => {
    const map = new Map<string, (typeof referrals)[number]>();
    for (const r of referrals) {
      if (r.referrerId) {
        const k1 = `${r.campaignId}::${r.referrerId.toLowerCase()}`;
        if (!map.has(k1)) map.set(k1, r);
      }
      const k2 = `${r.campaignId}::${r.id.toLowerCase()}`;
      if (!map.has(k2)) map.set(k2, r);
    }
    return map;
  }, [referrals]);

  // Extract full unmasked user & referral details for Admin visibility (zero masking inside admin panel)
  const getUnmaskedSubmissionDetails = useMemo(() => {
    const internalKeys = new Set([
      'upi_hash',
      'short_code',
      'campaign_path',
      'user_payout_inr',
      'referrer_payout_inr',
      'referral_id',
      'referrer_upi',
      'referrer_name',
    ]);
    return (rec: SubmissionRecord) => {
      const ud = rec.userData || {};
      const upiId =
        String(ud.upi_id || ud.upi || '').trim() ||
        (rec.clickId && rec.clickId !== '—' ? rec.clickId.trim() : '');
      const fullName = String(
        ud.full_name || ud.name || ud.applicant_name || ud.customer_name || ''
      ).trim();
      const mobile = String(
        ud.mobile ||
          ud.mobile_number ||
          ud.phone ||
          ud.phone_number ||
          ud.whatsapp ||
          ''
      ).trim();
      const email = String(
        ud.email || ud.work_email || rec.leadEmail || ''
      ).trim();
      const matchedRef = rec.referralId
        ? referralByCampAndCode.get(
            `${rec.campaignId}::${rec.referralId.toLowerCase()}`
          )
        : undefined;
      const referrerUpi = String(
        ud.referrer_upi || matchedRef?.referrerId || ''
      ).trim();
      const referrerName = String(
        rec.referrerName || ud.referrer_name || matchedRef?.referrerName || ''
      ).trim();
      const customFields = Object.entries(ud).filter(
        ([k, v]) => !internalKeys.has(k) && String(v ?? '').trim().length > 0
      );
      return {
        upiId,
        fullName,
        mobile,
        email,
        referrerUpi,
        referrerName,
        matchedRef,
        customFields,
      };
    };
  }, [referralByCampAndCode]);

  // O(S + C) lookup: match any ConversionRecord to its exact SubmissionRecord via hash maps
  const submissionByConversionId = useMemo(() => {
    const map = new Map<string, SubmissionRecord>();
    const byId = new Map<string, SubmissionRecord>();
    const byCampClick = new Map<string, SubmissionRecord>();
    for (const s of submissions) {
      byId.set(s.id, s);
      const clk = (s.clickId || '').trim().toLowerCase();
      if (clk && clk !== '—') {
        const k1 = `${s.campaignId}::${clk}`;
        if (!byCampClick.has(k1)) byCampClick.set(k1, s);
      }
      const upi = String(s.userData?.upi_id || '').trim().toLowerCase();
      if (upi) {
        const k2 = `${s.campaignId}::${upi}`;
        if (!byCampClick.has(k2)) byCampClick.set(k2, s);
      }
    }
    for (const conv of conversions) {
      if (conv.submissionId && byId.has(conv.submissionId)) {
        map.set(conv.id, byId.get(conv.submissionId)!);
        continue;
      }
      const clickLower = (conv.clickId || '').trim().toLowerCase();
      if (!clickLower || clickLower === '—') continue;
      const matched = byCampClick.get(`${conv.campaignId}::${clickLower}`);
      if (matched) {
        map.set(conv.id, matched);
      }
    }
    return map;
  }, [submissions, conversions]);

  // Single-pass summary counters for report header cards (eliminates repeated JSX .filter() loops)
  const reportHeaderStats = useMemo(() => {
    let subClickCovered = 0;
    for (const s of deduplicatedSubmissions) {
      if (s.clickId && s.clickId !== '—') subClickCovered++;
    }
    let convVerifiedCallbacks = 0;
    let convApproved = 0;
    let convClickCovered = 0;
    for (const c of displayedConversions) {
      if (c.trackingStatus === 'Delivered' || c.trackingStatus === 'Dispatched') {
        convVerifiedCallbacks++;
      }
      if (c.clickId && c.clickId !== '—') convClickCovered++;
    }
    for (const c of confirmedConversions) {
      if (c.status === 'approved') convApproved++;
    }
    return {
      subClickCovered,
      convVerifiedCallbacks,
      convApprovalPct: Math.round(
        (convApproved / Math.max(1, confirmedConversions.length)) * 100
      ),
      convClickCovered,
    };
  }, [deduplicatedSubmissions, confirmedConversions, displayedConversions]);

  const campaignOptions = useMemo(
    () =>
      campaigns.map((c) => ({
        label: `${c.offerId || c.id} · ${c.name}`,
        value: c.id,
      })),
    [campaigns]
  );

  const sourceOptions = [
    { label: 'crm_offline_excel', value: 'crm_offline_excel' },
    { label: 'direct_s2s', value: 'direct_s2s' },
    { label: 'pub_aff_northstar', value: 'pub_aff_northstar' },
    { label: 'pub_dev_syndicate', value: 'pub_dev_syndicate' },
    { label: 'pub_native_scale', value: 'pub_native_scale' },
  ];

  // Lookup map from clickId -> ClickRecord for IP fallback resolution
  const clickByToken = useMemo(() => {
    const map = new Map<string, string>();
    for (const clk of clicks) {
      if (clk.clickId && clk.ipAddress) {
        map.set(clk.clickId, clk.ipAddress);
      }
    }
    return map;
  }, [clicks]);

  // Submission Columns — includes bulk selection, Offer ID binding, 1:1 status, and row Delete action
  const submissionColumns = useMemo<ColumnDef<SubmissionRecord>[]>(
    () => [
      {
        id: 'select',
        header: ({ table }) => (
          <Checkbox
            aria-label="Select all submissions"
            checked={table.getIsAllPageRowsSelected()}
            onCheckedChange={(val) => table.toggleAllPageRowsSelected(!!val)}
          />
        ),
        cell: ({ row }) => (
          <Checkbox
            aria-label={`Select submission ${row.original.id}`}
            checked={row.getIsSelected()}
            onCheckedChange={(val) => row.toggleSelected(!!val)}
          />
        ),
        enableSorting: false,
        enableHiding: false,
      },
      // 1. Submission ID
      {
        accessorKey: 'id',
        header: 'Submission ID',
        cell: ({ row }) => (
          <span className="font-mono font-semibold text-slate-900 dark:text-white">
            {row.original.id}
          </span>
        ),
      },
      // 2. Campaign & Offer ID
      {
        accessorKey: 'campaignId',
        header: 'Campaign',
        cell: ({ row }) => {
          const matchedCamp =
            campaignById.get(row.original.offerId || '') ||
            campaignById.get(row.original.campaignId);
          const primaryOfferId =
            row.original.offerId || matchedCamp?.offerId || row.original.campaignId;
          return (
            <div className="flex items-center gap-2.5">
              <CampaignLogoCircle
                logoDataUrl={matchedCamp?.logoAsset?.dataUrl}
                brand={matchedCamp?.brand || row.original.campaignName}
                name={row.original.campaignName}
                size="xs"
              />
              <div>
                <div className="font-medium text-slate-900 dark:text-slate-100">
                  {row.original.campaignName}
                </div>
                <div className="font-mono text-[11px] text-slate-400">
                  Offer ID: {primaryOfferId}
                </div>
              </div>
            </div>
          );
        },
      },
      // 3. User UPI & Submitted Details (100% Unmasked for Admin)
      {
        id: 'userData',
        header: 'User UPI & Details',
        accessorFn: (row) => {
          const d = getUnmaskedSubmissionDetails(row);
          return `${d.upiId} ${d.fullName} ${d.mobile} ${d.email} ${row.payloadSummary}`;
        },
        cell: ({ row }) => {
          const rec = row.original;
          const details = getUnmaskedSubmissionDetails(rec);
          const secondaryParts = [details.fullName, details.mobile, details.email].filter(Boolean);
          return (
            <div className="flex items-center justify-between gap-2 max-w-[300px]">
              <div className="min-w-0 space-y-0.5">
                <div className="flex items-center gap-1.5">
                  <span className="truncate font-mono text-xs font-semibold text-[#D92D10] dark:text-[#FB7A24]">
                    {details.upiId || details.email || '—'}
                  </span>
                  {details.upiId && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(details.upiId);
                        toast.success(`Copied UPI ID: ${details.upiId}`);
                      }}
                      aria-label={`Copy UPI ID ${details.upiId}`}
                      className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0"
                    >
                      <Copy className="h-3 w-3" />
                    </button>
                  )}
                </div>
                {secondaryParts.length > 0 && (
                  <div className="truncate text-[11px] text-slate-700 dark:text-slate-300">
                    {secondaryParts.join(' · ')}
                  </div>
                )}
                <div className="truncate font-mono text-[10px] text-slate-400">
                  {details.customFields.length > 0
                    ? `${details.customFields.length} submitted field(s) · Full unmasked`
                    : rec.payloadSummary}
                </div>
              </div>
              <MotionActionButton
                type="button"
                motionPreset="subtle"
                onClick={() => setInspectingSubmission(rec)}
                aria-label={`Inspect user data for ${rec.id}`}
                className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full border border-black/[0.06] bg-slate-50 px-2.5 text-[11px] font-medium text-slate-600 hover:border-[#E03609] hover:text-[#D92D10] dark:border-white/[0.08] dark:bg-slate-800/70 dark:text-slate-300 cursor-pointer"
              >
                <Eye className="h-3 w-3" />
                <span>Inspect</span>
              </MotionActionButton>
            </div>
          );
        },
      },
      // 4. Referral Data (Full Unmasked Referrer Name & UPI for Admin)
      {
        id: 'referralData',
        header: 'Referral Data',
        accessorFn: (row) => {
          const d = getUnmaskedSubmissionDetails(row);
          return `${row.referralId || 'No referral'} ${d.referrerName} ${d.referrerUpi}`;
        },
        cell: ({ row }) => {
          const rec = row.original;
          const details = getUnmaskedSubmissionDetails(rec);
          if (!rec.referralId || rec.referralStatus === 'none') {
            return (
              <span className="text-xs text-slate-400 dark:text-slate-500">
                Direct (No referral)
              </span>
            );
          }
          return (
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5">
                <span className="font-mono text-xs font-semibold text-slate-800 dark:text-slate-200">
                  {rec.referralId}
                </span>
                <Badge
                  variant={
                    rec.referralStatus === 'approved'
                      ? 'success'
                      : rec.referralStatus === 'rejected'
                      ? 'danger'
                      : 'warning'
                  }
                >
                  {rec.referralStatus}
                </Badge>
              </div>
              {details.referrerName && (
                <div className="truncate text-[11px] text-slate-600 dark:text-slate-300">
                  {details.referrerName}
                </div>
              )}
              {details.referrerUpi && (
                <div className="truncate font-mono text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                  {details.referrerUpi}
                </div>
              )}
            </div>
          );
        },
      },
      // 5. Template ID
      {
        accessorKey: 'templateId',
        header: 'Template ID',
        cell: ({ row }) => (
          <div>
            <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
              {row.original.templateId || '—'}
            </span>
            {row.original.templateName && (
              <div className="truncate max-w-[140px] text-[10px] text-slate-400">
                {row.original.templateName}
              </div>
            )}
          </div>
        ),
      },
      // 6. OS
      {
        accessorKey: 'os',
        header: 'OS',
        cell: ({ row }) => (
          <span className="text-xs text-slate-700 dark:text-slate-300">
            {row.original.os || '—'}
          </span>
        ),
      },
      // 7. Device
      {
        accessorKey: 'device',
        header: 'Device',
        cell: ({ row }) => (
          <span className="text-xs text-slate-700 dark:text-slate-300">
            {row.original.device || '—'}
          </span>
        ),
      },
      // 8. IP (Unmasked for Admin)
      {
        accessorKey: 'ipAddress',
        header: 'IP',
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
            {row.original.ipAddress || '—'}
          </span>
        ),
      },
      // 9. Timestamp (UTC)
      {
        accessorKey: 'timestamp',
        header: 'Timestamp (UTC)',
        cell: ({ row }) => (
          <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
            {row.original.timestamp.replace('T', ' ').replace('Z', '')}
          </span>
        ),
      },
      // 10. Status (derived automatically 1:1: Green dot Verified ONLY when mapped to a unique approved conversion, else Yellow dot Pending)
      {
        id: 'conversionStatus',
        header: 'Status',
        accessorFn: (row) =>
          resolveSubmissionConversionStatus(
            row,
            conversions,
            oneToOneConversionMap
          ),
        cell: ({ row }) => {
          const derived = resolveSubmissionConversionStatus(
            row.original,
            conversions,
            oneToOneConversionMap
          );
          const isVerified = derived === 'verified';
          return (
            <span
              data-testid={`submission-status-${row.original.id}`}
              data-status={derived}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold whitespace-nowrap',
                isVerified
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300'
                  : 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300'
              )}
            >
              <span
                className={cn(
                  'h-2 w-2 rounded-full shrink-0',
                  isVerified ? 'bg-emerald-500' : 'bg-amber-400'
                )}
              />
              <span>{isVerified ? 'Verified' : 'Pending'}</span>
            </span>
          );
        },
      },
      // 11. Actions (Delete Submission)
      {
        id: 'actions',
        header: 'Actions',
        enableSorting: false,
        cell: ({ row }) => {
          const rec = row.original;
          const details = getUnmaskedSubmissionDetails(rec);
          return (
            <MotionActionButton
              type="button"
              motionPreset="subtle"
              data-testid={`delete-submission-${rec.id}`}
              onClick={() =>
                setPendingSubDelete({
                  ids: [rec.id],
                  summary: `${rec.id} · ${rec.campaignName} (${details.upiId || rec.leadEmail || rec.clickId})`,
                })
              }
              className="inline-flex h-7 items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/10 px-2.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-500/20 dark:text-rose-300 transition-colors cursor-pointer"
            >
              <Trash2 className="h-3 w-3" />
              <span>Delete</span>
            </MotionActionButton>
          );
        },
      },
    ],
    [campaignById, conversions, oneToOneConversionMap, getUnmaskedSubmissionDetails]
  );

  // Submission CSV Export Columns (Includes full unmasked UPI, User Details, Referral UPI, and auto-derived 1:1 Status)
  const submissionExportColumns = useMemo<ExportColumnConfig<Record<string, unknown>>[]>(
    () => [
      { header: 'Submission ID', getValue: (r) => String(r.id ?? '') },
      { header: 'Campaign', getValue: (r) => `${String(r.campaignName ?? '')} (${String(r.campaignId ?? '')})` },
      {
        header: 'User UPI ID (Click ID)',
        getValue: (r) => getUnmaskedSubmissionDetails(r as unknown as SubmissionRecord).upiId || '—',
      },
      {
        header: 'Full Name',
        getValue: (r) => getUnmaskedSubmissionDetails(r as unknown as SubmissionRecord).fullName || '—',
      },
      {
        header: 'Mobile Number',
        getValue: (r) => getUnmaskedSubmissionDetails(r as unknown as SubmissionRecord).mobile || '—',
      },
      {
        header: 'Email',
        getValue: (r) => getUnmaskedSubmissionDetails(r as unknown as SubmissionRecord).email || '—',
      },
      {
        header: 'All Submitted Fields',
        getValue: (r) =>
          getUnmaskedSubmissionDetails(r as unknown as SubmissionRecord)
            .customFields.map(([k, v]) => `${k}=${String(v)}`)
            .join('; ') || '—',
      },
      {
        header: 'Referral Code',
        getValue: (r) => (r.referralId ? String(r.referralId) : 'Direct'),
      },
      {
        header: 'Referrer UPI ID',
        getValue: (r) =>
          getUnmaskedSubmissionDetails(r as unknown as SubmissionRecord).referrerUpi || '—',
      },
      { header: 'Template ID', getValue: (r) => String(r.templateId ?? '—') },
      { header: 'OS', getValue: (r) => String(r.os ?? '—') },
      { header: 'Device', getValue: (r) => String(r.device ?? '—') },
      { header: 'IP', getValue: (r) => String(r.ipAddress ?? '—') },
      { header: 'Timestamp (UTC)', getValue: (r) => String(r.timestamp ?? '') },
      {
        header: 'Status',
        getValue: (r) =>
          resolveSubmissionConversionStatus(
            r as unknown as SubmissionRecord,
            conversions,
            oneToOneConversionMap
          ) === 'verified'
            ? 'Verified'
            : 'Pending',
      },
    ],
    [conversions, oneToOneConversionMap, getUnmaskedSubmissionDetails]
  );

  // Helper to render Tracking status pill in Conversion Ledger
  const renderTrackingBadge = (rec: ConversionRecord) => {
    const status: ConversionTrackingStatus =
      rec.trackingStatus || (rec.postbackFired ? 'Delivered' : 'Queued');
    const methodLabel = rec.trackingMethod || 'S2S';

    if (status === 'Delivered' || status === 'Dispatched') {
      return (
        <div className="flex items-center gap-1.5">
          <span className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 className="h-3 w-3" /> {status}
          </span>
          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            {methodLabel}
          </span>
        </div>
      );
    }
    if (status === 'Queued' || status === 'Retrying') {
      return (
        <div className="flex items-center gap-1.5">
          <span className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-amber-600 dark:text-amber-400">
            {status === 'Retrying' ? (
              <RefreshCw className="h-3 w-3" />
            ) : (
              <Clock className="h-3 w-3" />
            )}{' '}
            {status}
          </span>
          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            {methodLabel}
          </span>
        </div>
      );
    }
    if (status === 'Failed') {
      return (
        <div className="flex items-center gap-1.5">
          <span className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-red-600 dark:text-red-400">
            <XCircle className="h-3 w-3" /> Failed
          </span>
          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            {methodLabel}
          </span>
        </div>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-400">
        <AlertTriangle className="h-3 w-3" /> Not Configured
      </span>
    );
  };

  // Conversion Columns — Exact 10-column order (Confirmed conversions only; Click ID after Campaign, Tracking, IP, NO Revenue column)
  const conversionColumns = useMemo<ColumnDef<ConversionRecord>[]>(
    () => [
      {
        id: 'select',
        header: ({ table }) => (
          <Checkbox
            aria-label="Select all conversions"
            checked={table.getIsAllPageRowsSelected()}
            onCheckedChange={(val) => table.toggleAllPageRowsSelected(!!val)}
          />
        ),
        cell: ({ row }) => (
          <Checkbox
            aria-label={`Select conversion ${row.original.conversionId}`}
            checked={row.getIsSelected()}
            onCheckedChange={(val) => row.toggleSelected(!!val)}
          />
        ),
        enableSorting: false,
        enableHiding: false,
      },
      // 1. Conversion ID
      {
        accessorKey: 'conversionId',
        header: 'Conversion ID',
        cell: ({ row }) => (
          <span className="font-mono font-semibold text-slate-900 dark:text-white">
            {row.original.conversionId}
          </span>
        ),
      },
      // 2. Campaign & Offer ID
      {
        accessorKey: 'campaignId',
        header: 'Campaign & Offer ID',
        cell: ({ row }) => {
          const rec = row.original;
          const matchedCamp =
            campaignById.get(rec.offerId || '') || campaignById.get(rec.campaignId);
          const primaryOfferId =
            rec.offerId || matchedCamp?.offerId || rec.campaignId;
          const hasDistinctClientOffer =
            Boolean(rec.clientOfferId) &&
            rec.clientOfferId?.toLowerCase() !== primaryOfferId.toLowerCase();
          return (
            <div>
              <div className="font-medium text-slate-900 dark:text-slate-100">
                {rec.campaignName}
              </div>
              <div className="font-mono text-[11px] text-slate-400">
                Offer ID: {primaryOfferId}
                {hasDistinctClientOffer ? ` · Advertiser: ${rec.clientOfferId}` : ''}
              </div>
            </div>
          );
        },
      },
      // 3. User UPI ID (Click ID) & Submitted Details (100% Unmasked for Admin)
      {
        accessorKey: 'clickId',
        header: 'User UPI & Details',
        cell: ({ row }) => {
          const conv = row.original;
          const cid = conv.clickId;
          const hasClick = cid && cid !== '—' && cid.trim().length > 0;
          const linkedSub = submissionByConversionId.get(conv.id);
          const details = linkedSub ? getUnmaskedSubmissionDetails(linkedSub) : null;
          const displayUpi = details?.upiId || (hasClick ? cid : '');
          const userMeta = details
            ? [details.fullName, details.mobile, details.email].filter(Boolean)
            : [];
          return (
            <div className="max-w-[260px] space-y-0.5">
              <div className="flex items-center gap-1.5">
                {displayUpi ? (
                  <>
                    <span className="truncate font-mono text-xs font-semibold text-[#D92D10] dark:text-[#FB7A24]">
                      {displayUpi}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(displayUpi);
                        toast.success(`Copied UPI ID: ${displayUpi}`);
                      }}
                      aria-label={`Copy UPI ID ${displayUpi}`}
                      className="text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0"
                    >
                      <Copy className="h-3 w-3" />
                    </button>
                  </>
                ) : (
                  <span className="font-mono text-xs text-slate-400">—</span>
                )}
              </div>
              {userMeta.length > 0 && (
                <div className="truncate text-[11px] text-slate-700 dark:text-slate-300">
                  {userMeta.join(' · ')}
                </div>
              )}
              {details?.referrerUpi && (
                <div className="truncate font-mono text-[10px] text-emerald-700 dark:text-emerald-400">
                  Ref: {details.referrerName ? `${details.referrerName} · ` : ''}
                  {details.referrerUpi}
                </div>
              )}
            </div>
          );
        },
      },
      // 4. Source / Publisher
      {
        accessorKey: 'source',
        header: 'Source',
        cell: ({ row }) => (
          <div>
            <div className="font-mono text-xs text-slate-700 dark:text-slate-300">
              {row.original.source}
            </div>
            {row.original.subId && (
              <div className="font-mono text-[10px] text-slate-400">
                sub: {row.original.subId}
              </div>
            )}
          </div>
        ),
      },
      // 5. Conversion Event & Postback Macros
      {
        accessorKey: 'eventType',
        header: 'Event & Macros',
        cell: ({ row }) => {
          const rec = row.original;
          const macroSummary = [
            rec.txnId ? `txn:${rec.txnId}` : null,
            rec.deviceId ? `dev:${rec.deviceId}` : null,
            rec.gaid ? `gaid:${rec.gaid}` : null,
            rec.signature ? `sig:✓` : null,
          ].filter(Boolean);
          return (
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-mono text-xs text-slate-700 dark:text-slate-300">
                    {rec.eventType}
                  </span>
                  {rec.isPayableEvent === false && (
                    <Badge variant="info" className="text-[9px] px-1.5 py-0">
                      Milestone · Non-Payable
                    </Badge>
                  )}
                </div>
                {macroSummary.length > 0 && (
                  <div className="truncate max-w-[160px] font-mono text-[10px] text-slate-400">
                    {macroSummary.join(' · ')}
                  </div>
                )}
              </div>
              <MotionActionButton
                type="button"
                motionPreset="subtle"
                aria-label={`Inspect conversion macros for ${rec.conversionId}`}
                onClick={() => setInspectingConversion(rec)}
                className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full border border-black/[0.06] bg-slate-50 px-2 text-[10px] font-medium text-slate-600 hover:border-[#E03609] hover:text-[#D92D10] dark:border-white/[0.08] dark:bg-slate-800/70 dark:text-slate-300 cursor-pointer"
              >
                <Eye className="h-3 w-3" />
                <span>Details</span>
              </MotionActionButton>
            </div>
          );
        },
      },
      // 6. Payout (INR)
      {
        accessorKey: 'payout',
        header: 'Payout (INR)',
        cell: ({ row }) => {
          const rec = row.original;
          return (
            <div>
              <div className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                {formatCurrency(rec.payout, rec.sourceCurrency, settings.exchangeRates)}
              </div>
              {rec.isPayableEvent === false ? (
                <div className="font-mono text-[10px] text-slate-400">
                  Non-payable milestone
                </div>
              ) : rec.sourceCurrency !== 'INR' ? (
                <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                  {rec.sourceCurrency} {rec.payout} @ ₹{rec.exchangeRateToInr}
                </div>
              ) : null}
            </div>
          );
        },
      },
      // 7. Tracking (renamed from S2S Callback)
      {
        accessorKey: 'trackingStatus',
        header: 'Tracking',
        cell: ({ row }) => renderTrackingBadge(row.original),
      },
      // 8. IP (Unmasked for Admin)
      {
        id: 'ipAddress',
        header: 'IP',
        accessorFn: (row) =>
          row.ipAddress || clickByToken.get(row.clickId) || '—',
        cell: ({ row }) => {
          const resolvedIp =
            row.original.ipAddress ||
            clickByToken.get(row.original.clickId) ||
            '—';
          return (
            <span className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
              {resolvedIp}
            </span>
          );
        },
      },
      // 9. Status
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) =>
          row.original.isPayableEvent === false && row.original.status === 'pending' ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/25 bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-medium text-sky-700 dark:text-sky-300">
              <span className="h-1.5 w-1.5 rounded-full bg-sky-500" />
              <span>Milestone (₹0)</span>
            </span>
          ) : (
            <StatusIndicator status={row.original.status} />
          ),
      },
      // 10. Timestamp (UTC)
      {
        accessorKey: 'timestamp',
        header: 'Timestamp (UTC)',
        cell: ({ row }) => (
          <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
            {row.original.timestamp.replace('T', ' ').replace('Z', '')}
          </span>
        ),
      },
      // 11. Actions (Reject or Delete Conversion only)
      {
        id: 'actions',
        header: 'Actions',
        enableSorting: false,
        cell: ({ row }) => {
          const rec = row.original;
          const isAlreadyRejected =
            rec.status === 'rejected' || rec.status === 'chargeback';
          return (
            <div className="flex items-center gap-1.5">
              {!isAlreadyRejected && (
                <MotionActionButton
                  type="button"
                  motionPreset="subtle"
                  data-testid={`reject-conversion-${rec.id}`}
                  onClick={() =>
                    setPendingConvAction({
                      mode: 'reject',
                      ids: [rec.id],
                      summary: `${rec.conversionId} · ${rec.campaignName} (${rec.clickId})`,
                    })
                  }
                  className="inline-flex h-7 items-center gap-1 rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 text-[11px] font-semibold text-amber-700 hover:bg-amber-500/20 dark:text-amber-300 transition-colors cursor-pointer"
                >
                  <Ban className="h-3 w-3" />
                  <span>Reject</span>
                </MotionActionButton>
              )}
              <MotionActionButton
                type="button"
                motionPreset="subtle"
                data-testid={`delete-conversion-${rec.id}`}
                onClick={() =>
                  setPendingConvAction({
                    mode: 'delete',
                    ids: [rec.id],
                    summary: `${rec.conversionId} · ${rec.campaignName} (${rec.clickId})`,
                  })
                }
                className="inline-flex h-7 items-center gap-1 rounded-full border border-rose-500/30 bg-rose-500/10 px-2.5 text-[11px] font-semibold text-rose-700 hover:bg-rose-500/20 dark:text-rose-300 transition-colors cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
                <span>Delete</span>
              </MotionActionButton>
            </div>
          );
        },
      },
    ],
    [campaignById, settings.exchangeRates, clickByToken, submissionByConversionId, getUnmaskedSubmissionDetails]
  );

  // Conversion CSV Export Columns (Includes full unmasked User UPI, Submitted Details, Referral UPI, Client Offer ID & postback macros)
  const conversionExportColumns = useMemo<ExportColumnConfig<Record<string, unknown>>[]>(
    () => [
      { header: 'Conversion ID', getValue: (r) => String(r.conversionId ?? '') },
      { header: 'Campaign', getValue: (r) => `${String(r.campaignName ?? '')} (${String(r.campaignId ?? '')})` },
      { header: 'Client Offer ID', getValue: (r) => String(r.clientOfferId || r.offerId || '—') },
      { header: 'User UPI ID (Click ID)', getValue: (r) => String(r.clickId ?? '—') },
      {
        header: 'User Name',
        getValue: (r) => {
          const sub = submissionByConversionId.get(String(r.id ?? ''));
          return sub ? getUnmaskedSubmissionDetails(sub).fullName || '—' : '—';
        },
      },
      {
        header: 'User Mobile',
        getValue: (r) => {
          const sub = submissionByConversionId.get(String(r.id ?? ''));
          return sub ? getUnmaskedSubmissionDetails(sub).mobile || '—' : '—';
        },
      },
      {
        header: 'User Email',
        getValue: (r) => {
          const sub = submissionByConversionId.get(String(r.id ?? ''));
          return sub ? getUnmaskedSubmissionDetails(sub).email || '—' : '—';
        },
      },
      { header: 'Sub ID / Referral Code', getValue: (r) => String(r.subId ?? '—') },
      {
        header: 'Referrer UPI ID',
        getValue: (r) => {
          const sub = submissionByConversionId.get(String(r.id ?? ''));
          return sub ? getUnmaskedSubmissionDetails(sub).referrerUpi || '—' : '—';
        },
      },
      { header: 'Source', getValue: (r) => String(r.source ?? '') },
      { header: 'Conversion Event', getValue: (r) => String(r.eventType ?? '') },
      { header: 'Txn ID', getValue: (r) => String(r.txnId ?? '—') },
      { header: 'Signature', getValue: (r) => String(r.signature ?? '—') },
      { header: 'Device ID', getValue: (r) => String(r.deviceId ?? '—') },
      { header: 'GAID', getValue: (r) => String(r.gaid ?? '—') },
      {
        header: 'Payout (INR)',
        getValue: (r) =>
          formatCurrency(
            Number(r.payout ?? 0),
            String(r.sourceCurrency ?? 'INR'),
            settings.exchangeRates
          ),
      },
      {
        header: 'Tracking',
        getValue: (r) =>
          `${String(r.trackingStatus ?? (r.postbackFired ? 'Delivered' : 'Queued'))} (${String(r.trackingMethod ?? 'S2S')})`,
      },
      {
        header: 'IP',
        getValue: (r) =>
          String(r.ipAddress || clickByToken.get(String(r.clickId ?? '')) || '—'),
      },
      { header: 'Status', getValue: (r) => String(r.status ?? '') },
      { header: 'Timestamp (UTC)', getValue: (r) => String(r.timestamp ?? '') },
    ],
    [settings.exchangeRates, clickByToken, submissionByConversionId, getUnmaskedSubmissionDetails]
  );

  // Lifecycle stats for Submission Telemetry contextual strip (strictly deduplicated & 1:1)
  const submissionLifecycleStats = useMemo(() => {
    let confirmedCount = 0;
    let awaitingCount = 0;
    let expiredCount = 0;
    for (const sub of deduplicatedSubmissions) {
      const matchedConv = oneToOneConversionMap.get(sub.id);
      if (matchedConv) {
        confirmedCount++;
      } else {
        const ev = evaluateSubmissionLifecycle(sub, []);
        if (ev.isExpired) expiredCount++;
        else awaitingCount++;
      }
    }
    return { confirmedCount, awaitingCount, expiredCount };
  }, [deduplicatedSubmissions, oneToOneConversionMap]);

  const inspectedLifecycle = useMemo(
    () =>
      inspectingSubmission
        ? evaluateSubmissionLifecycle(inspectingSubmission, confirmedConversions)
        : null,
    [inspectingSubmission, confirmedConversions]
  );

  return (
    <div className="space-y-6">
      {/* Header + Report Type Switcher (Submission & Conversion only) */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            {activeTab === 'submission'
              ? 'Submission Telemetry Report'
              : 'Conversion Attribution Ledger (INR)'}
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {activeTab === 'submission'
              ? `Schema-validated user submissions with Sub ID attribution, Template ID binding, device/IP context, and ${SUBMISSION_CONFIRMATION_WINDOW_DAYS}-day conversion confirmation window.`
              : 'Confirmed conversion ledger with Click ID attribution, INR-standardized payouts, multi-method tracking status, and verified client IP.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="tablist"
            aria-label="Report module switcher"
            className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-[#090D16]"
          >
            <MotionActionButton
              type="button"
              motionPreset="subtle"
              role="tab"
              aria-selected={activeTab === 'submission'}
              onClick={() => setActiveSection('reports-submission')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                activeTab === 'submission'
                  ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
              )}
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Submission</span>
            </MotionActionButton>
            <MotionActionButton
              type="button"
              motionPreset="subtle"
              role="tab"
              aria-selected={activeTab === 'conversion'}
              onClick={() => setActiveSection('reports-conversion')}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
                activeTab === 'conversion'
                  ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
              )}
            >
              <Repeat className="h-3.5 w-3.5" />
              <span>Conversion</span>
            </MotionActionButton>
            <MotionActionButton
              type="button"
              motionPreset="subtle"
              role="tab"
              aria-selected={false}
              onClick={() => setActiveSection('reports-crm')}
              className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white transition-colors cursor-pointer"
            >
              <DatabaseZap className="h-3.5 w-3.5" />
              <span>CRM Management</span>
            </MotionActionButton>
          </div>
        </div>
      </div>

      {/* Contextual Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {activeTab === 'submission'
              ? 'Total Stored Submissions'
              : 'Conversion & Milestone Records'}
          </div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
            {activeTab === 'submission'
              ? deduplicatedSubmissions.length
              : displayedConversions.length}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            {activeTab === 'submission'
              ? `${submissionLifecycleStats.confirmedCount} confirmed · ${submissionLifecycleStats.awaitingCount} within 15d window · ${submissionLifecycleStats.expiredCount} expired`
              : `${confirmedConversions.length} payable · ${trackedMilestoneCount} non-payable milestone(s) · ${reportHeaderStats.convVerifiedCallbacks} verified`}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {activeTab === 'submission'
              ? '15-Day Confirmation Rate'
              : 'Payable Approval Rate'}
          </div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
            {activeTab === 'submission'
              ? `${Math.round(
                  (submissionLifecycleStats.confirmedCount /
                    Math.max(1, deduplicatedSubmissions.length)) *
                    100
                )}%`
              : `${reportHeaderStats.convApprovalPct}%`}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            {activeTab === 'submission'
              ? 'Unconfirmed submissions expire automatically after 15 days'
              : 'Payable events only (non-payable milestones stay ₹0)'}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Attributed Click Context Coverage
          </div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
            {activeTab === 'submission'
              ? `${reportHeaderStats.subClickCovered} / ${deduplicatedSubmissions.length}`
              : `${reportHeaderStats.convClickCovered} / ${displayedConversions.length}`}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            Linked to verified Click ID &amp; client IP
          </div>
        </Card>
      </div>

      {/* Submission Telemetry Table (Deduplicated, Strict 1:1 Conversion Verification) */}
      {activeTab === 'submission' && (
        <DataTable
          data={deduplicatedSubmissions as unknown as Record<string, unknown>[]}
          columns={
            submissionColumns as unknown as ColumnDef<Record<string, unknown>, unknown>[]
          }
          searchPlaceholder="Search UPI ID, submission ID, offer ID, sub_id, template ID, IP, mobile, or email..."
          searchKeys={[
            'id',
            'clickId',
            'campaignName',
            'campaignId',
            'offerId',
            'subId',
            'leadEmail',
            'referralId',
            'referrerName',
            'templateId',
            'os',
            'device',
            'ipAddress',
            'payloadSummary',
          ]}
          dateKey="timestamp"
          exportFilename="crosx-submissions-report.csv"
          exportColumns={submissionExportColumns}
          facets={[
            { key: 'campaignId', label: 'Campaign', options: campaignOptions },
            { key: 'source', label: 'Source', options: sourceOptions },
          ]}
          bulkActions={[
            {
              label: 'Delete Submission',
              variant: 'destructive',
              onExecute: (rows, clear) => {
                setPendingSubDelete({
                  ids: rows.map((r) => String(r.id)),
                  summary: `${rows.length} selected submission(s)`,
                  clear,
                });
              },
            },
          ]}
        />
      )}

      {/* Conversion Attribution Ledger Table (Payable Conversions + Delivered Non-Payable Milestones) */}
      {activeTab === 'conversion' && (
        <DataTable
          data={displayedConversions as unknown as Record<string, unknown>[]}
          columns={
            conversionColumns as unknown as ColumnDef<Record<string, unknown>, unknown>[]
          }
          searchPlaceholder="Search conversion_id, click_id, offer_id, txn_id, device_id, gaid, IP, or source..."
          searchKeys={[
            'conversionId',
            'clickId',
            'clientOfferId',
            'offerId',
            'txnId',
            'deviceId',
            'gaid',
            'campaignName',
            'campaignId',
            'source',
            'eventType',
            'trackingStatus',
            'ipAddress',
          ]}
          dateKey="timestamp"
          exportFilename="crosx-conversions-report-inr.csv"
          exportColumns={conversionExportColumns}
          facets={[
            { key: 'campaignId', label: 'Campaign', options: campaignOptions },
            {
              key: 'status',
              label: 'Status',
              options: [
                { label: 'Approved (Payable)', value: 'approved' },
                { label: 'Milestone (Non-Payable)', value: 'pending' },
                { label: 'Rejected', value: 'rejected' },
                { label: 'Chargeback', value: 'chargeback' },
              ],
            },
            { key: 'source', label: 'Source', options: sourceOptions },
          ]}
          bulkActions={[
            {
              label: 'Reject Conversion',
              variant: 'destructive',
              onExecute: (rows, clear) => {
                setPendingConvAction({
                  mode: 'reject',
                  ids: rows.map((r) => String(r.id)),
                  summary: `${rows.length} selected conversion(s)`,
                  clear,
                });
              },
            },
            {
              label: 'Delete Conversion',
              variant: 'destructive',
              onExecute: (rows, clear) => {
                setPendingConvAction({
                  mode: 'delete',
                  ids: rows.map((r) => String(r.id)),
                  summary: `${rows.length} selected conversion(s)`,
                  clear,
                });
              },
            },
          ]}
        />
      )}

      {/* Submission User Data & Attribution Detail Modal (Read-Only Telemetry — No Manual Verify/Reject) */}
      <Dialog
        open={!!inspectingSubmission}
        onOpenChange={(open) => !open && setInspectingSubmission(null)}
      >
        <DialogContent className="max-w-xl">
          {inspectingSubmission && (
            <>
              <DialogHeader>
                <div className="flex flex-wrap items-center gap-2">
                  <DialogTitle>
                    Submission Telemetry · {inspectingSubmission.id}
                  </DialogTitle>
                  <Badge variant="info">{inspectingSubmission.templateId}</Badge>
                  <StatusIndicator
                    status={resolveSubmissionConversionStatus(
                      inspectingSubmission,
                      conversions,
                      oneToOneConversionMap
                    )}
                  />
                </div>
                <DialogDescription>
                  {inspectingSubmission.campaignName} · Offer ID:{' '}
                  {inspectingSubmission.offerId || inspectingSubmission.campaignId}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 text-xs">
                {inspectedLifecycle && (
                  <div
                    data-testid="submission-lifecycle-banner"
                    className={cn(
                      'flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2.5',
                      inspectedLifecycle.isConfirmedConversion
                        ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300'
                        : inspectedLifecycle.isExpired
                        ? 'border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                        : 'border-[#E03609]/30 bg-[#E03609]/10 text-[#9E0E06] dark:text-[#FDBA74]'
                    )}
                  >
                    <div>
                      <div className="font-semibold">
                        15-Day Conversion Lifecycle: {inspectedLifecycle.label}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] opacity-85">
                        {inspectedLifecycle.matchedConversionId
                          ? `Linked Confirmed Conversion: ${inspectedLifecycle.matchedConversionId}`
                          : `Confirmation Window Expires: ${inspectedLifecycle.expiresAt.replace('T', ' ').replace('Z', '')} UTC`}
                      </div>
                    </div>
                    <Badge
                      variant={
                        inspectedLifecycle.isConfirmedConversion
                          ? 'success'
                          : inspectedLifecycle.isExpired
                          ? 'warning'
                          : 'info'
                      }
                    >
                      {inspectedLifecycle.lifecycleState}
                    </Badge>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3 sm:grid-cols-3 dark:border-slate-800 dark:bg-[#090D16]">
                  <div>
                    <div className="text-[10px] font-semibold uppercase text-slate-400">
                      Click ID (Preserved)
                    </div>
                    <div className="mt-0.5 font-mono font-semibold text-[#D92D10] dark:text-[#FB7A24]">
                      {inspectingSubmission.clickId || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-semibold uppercase text-slate-400">
                      Sub ID & Source
                    </div>
                    <div className="mt-0.5 font-mono text-slate-800 dark:text-slate-200">
                      {inspectingSubmission.subId || '—'} ({inspectingSubmission.source})
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-semibold uppercase text-slate-400">
                      Referral Attribution
                    </div>
                    <div className="mt-0.5 font-mono text-slate-800 dark:text-slate-200">
                      {inspectingSubmission.referralId
                        ? `${inspectingSubmission.referralId} (${inspectingSubmission.referralStatus})`
                        : 'No referral'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-semibold uppercase text-slate-400">
                      OS & Device
                    </div>
                    <div className="mt-0.5 text-slate-800 dark:text-slate-200">
                      {inspectingSubmission.os || '—'} · {inspectingSubmission.device || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-semibold uppercase text-slate-400">
                      Client IP (Unmasked)
                    </div>
                    <div className="mt-0.5 font-mono text-slate-800 dark:text-slate-200">
                      {inspectingSubmission.ipAddress || '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-semibold uppercase text-slate-400">
                      Timestamp (UTC)
                    </div>
                    <div className="mt-0.5 font-mono text-slate-800 dark:text-slate-200">
                      {inspectingSubmission.timestamp.replace('T', ' ').replace('Z', '')}
                    </div>
                  </div>
                </div>

                {(() => {
                  const subDetails = getUnmaskedSubmissionDetails(inspectingSubmission);
                  return (
                    <>
                      {inspectingSubmission.referralId &&
                        inspectingSubmission.referralStatus !== 'none' && (
                          <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3 space-y-1.5">
                            <div className="flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-300">
                              <UserCheck className="h-3.5 w-3.5" />
                              <span>Referrer Details (Full Unmasked)</span>
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 font-mono text-[11px]">
                              <div>
                                <span className="text-slate-400 block text-[10px]">Referrer Name</span>
                                <span className="text-slate-900 dark:text-white font-semibold">
                                  {subDetails.referrerName || 'Partner Referrer'}
                                </span>
                              </div>
                              <div>
                                <span className="text-slate-400 block text-[10px]">Referrer UPI ID</span>
                                <span className="text-emerald-700 dark:text-emerald-300 font-semibold break-all">
                                  {subDetails.referrerUpi || '—'}
                                </span>
                              </div>
                              <div>
                                <span className="text-slate-400 block text-[10px]">Referral Code</span>
                                <span className="text-slate-900 dark:text-white font-semibold">
                                  {inspectingSubmission.referralId}
                                </span>
                              </div>
                            </div>
                          </div>
                        )}

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-700 dark:text-slate-300">
                            Submitted User Data (100% Unmasked · {inspectingSubmission.templateName})
                          </span>
                          <span className="font-mono text-[11px] font-semibold text-[#D92D10] dark:text-[#FB7A24]">
                            {subDetails.upiId || subDetails.email}
                          </span>
                        </div>
                        <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-[#0F1623]">
                          <div className="flex items-center justify-between px-3 py-2 text-xs">
                            <span className="font-mono text-slate-500 dark:text-slate-400">
                              lead_email
                            </span>
                            <span className="font-mono font-medium text-slate-900 dark:text-white break-all">
                              {inspectingSubmission.leadEmail || '—'}
                            </span>
                          </div>
                          {Object.entries(inspectingSubmission.userData || {}).map(
                            ([key, val]) => (
                              <div
                                key={key}
                                className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                              >
                                <span className="font-mono text-slate-500 dark:text-slate-400">
                                  {key}
                                </span>
                                <span className="font-mono font-medium text-right text-slate-900 dark:text-white break-all">
                                  {String(val)}
                                </span>
                              </div>
                            )
                          )}
                        </div>
                      </div>
                    </>
                  );
                })()}
              </div>

              <DialogFooter className="flex-wrap justify-between gap-2">
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={() => {
                    const target = inspectingSubmission;
                    setInspectingSubmission(null);
                    setPendingSubDelete({
                      ids: [target.id],
                      summary: `${target.id} · ${target.campaignName} (${target.clickId})`,
                    });
                  }}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete Submission</span>
                </Button>
                <Button
                  size="sm"
                  onClick={() => setInspectingSubmission(null)}
                >
                  Done
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Conversion Full User Details & Postback Payload Inspection Modal (100% Unmasked for Admin) */}
      <Dialog
        open={!!inspectingConversion}
        onOpenChange={(open) => !open && setInspectingConversion(null)}
      >
        <DialogContent className="max-w-xl max-h-[85vh] overflow-y-auto">
          {inspectingConversion && (
            <>
              <DialogHeader>
                <div className="flex flex-wrap items-center gap-2">
                  <DialogTitle>
                    Conversion &amp; User Details · {inspectingConversion.conversionId}
                  </DialogTitle>
                  <StatusIndicator status={inspectingConversion.status} />
                </div>
                <DialogDescription>
                  {inspectingConversion.campaignName} · Offer ID:{' '}
                  {inspectingConversion.offerId || inspectingConversion.campaignId}
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4">
                {(() => {
                  const linkedSub = submissionByConversionId.get(inspectingConversion.id);
                  const details = linkedSub
                    ? getUnmaskedSubmissionDetails(linkedSub)
                    : null;
                  return (
                    <>
                      {/* 1. Submitted User Details (100% Unmasked) */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-700 dark:text-slate-200">
                            Submitted User Details (100% Unmasked)
                          </span>
                          <span className="font-mono text-[11px] font-semibold text-[#D92D10] dark:text-[#FB7A24]">
                            {details?.upiId || inspectingConversion.clickId || '—'}
                          </span>
                        </div>
                        <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white text-xs dark:divide-slate-800 dark:border-slate-800 dark:bg-[#0F1623]">
                          <div className="flex items-center justify-between gap-3 px-3 py-2">
                            <span className="font-mono text-slate-500 dark:text-slate-400">
                              User UPI ID (Click ID)
                            </span>
                            <span className="font-mono font-semibold text-[#D92D10] dark:text-[#FB7A24] break-all">
                              {details?.upiId || inspectingConversion.clickId || '—'}
                            </span>
                          </div>
                          {details?.fullName && (
                            <div className="flex items-center justify-between gap-3 px-3 py-2">
                              <span className="font-mono text-slate-500 dark:text-slate-400">
                                Full Name
                              </span>
                              <span className="font-mono font-medium text-slate-900 dark:text-white">
                                {details.fullName}
                              </span>
                            </div>
                          )}
                          {details?.mobile && (
                            <div className="flex items-center justify-between gap-3 px-3 py-2">
                              <span className="font-mono text-slate-500 dark:text-slate-400">
                                Mobile Number
                              </span>
                              <span className="font-mono font-medium text-slate-900 dark:text-white">
                                {details.mobile}
                              </span>
                            </div>
                          )}
                          {details?.email && (
                            <div className="flex items-center justify-between gap-3 px-3 py-2">
                              <span className="font-mono text-slate-500 dark:text-slate-400">
                                Email Address
                              </span>
                              <span className="font-mono font-medium text-slate-900 dark:text-white break-all">
                                {details.email}
                              </span>
                            </div>
                          )}
                          {linkedSub &&
                            Object.entries(linkedSub.userData || {})
                              .filter(
                                ([k]) =>
                                  ![
                                    'upi_id',
                                    'upi_hash',
                                    'full_name',
                                    'name',
                                    'mobile',
                                    'mobile_number',
                                    'email',
                                    'work_email',
                                  ].includes(k)
                              )
                              .map(([key, val]) => (
                                <div
                                  key={key}
                                  className="flex items-center justify-between gap-3 px-3 py-2"
                                >
                                  <span className="font-mono text-slate-500 dark:text-slate-400">
                                    {key}
                                  </span>
                                  <span className="font-mono font-medium text-right text-slate-900 dark:text-white break-all">
                                    {String(val)}
                                  </span>
                                </div>
                              ))}
                        </div>
                      </div>

                      {/* 2. Referral Details if referred */}
                      {(details?.referrerUpi || details?.referrerName) && (
                        <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3 space-y-1.5 text-xs">
                          <div className="flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-300">
                            <UserCheck className="h-3.5 w-3.5" />
                            <span>Referral Details (100% Unmasked)</span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 font-mono text-[11px]">
                            <div>
                              <span className="text-slate-400 block text-[10px]">Referrer Name</span>
                              <span className="text-slate-900 dark:text-white font-semibold">
                                {details.referrerName || 'Partner Referrer'}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-400 block text-[10px]">Referrer UPI ID</span>
                              <span className="text-emerald-700 dark:text-emerald-300 font-semibold break-all">
                                {details.referrerUpi || '—'}
                              </span>
                            </div>
                            <div>
                              <span className="text-slate-400 block text-[10px]">Referral Code</span>
                              <span className="text-slate-900 dark:text-white font-semibold">
                                {linkedSub?.referralId || inspectingConversion.subId || '—'}
                              </span>
                            </div>
                          </div>
                        </div>
                      )}
                    </>
                  );
                })()}

                {/* 3. Postback & Attribution Payload */}
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Postback &amp; Attribution Telemetry
                  </div>
                  <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white text-xs dark:divide-slate-800 dark:border-slate-800 dark:bg-[#0F1623]">
                    {[
                      { label: 'Click ID (click_id / c)', value: inspectingConversion.clickId || '—' },
                      { label: 'Sub ID (sub_id / x)', value: inspectingConversion.subId || '—' },
                      {
                        label: 'Offer ID (offer_id)',
                        value: inspectingConversion.offerId || inspectingConversion.campaignId || '—',
                      },
                      ...(inspectingConversion.clientOfferId &&
                      inspectingConversion.clientOfferId !== inspectingConversion.offerId
                        ? [
                            {
                              label: 'Advertiser Offer ID',
                              value: inspectingConversion.clientOfferId,
                            },
                          ]
                        : []),
                      { label: 'Matched Submission ID', value: inspectingConversion.submissionId || '—' },
                      { label: 'Conversion Event (event)', value: inspectingConversion.eventType || '—' },
                      { label: 'Transaction ID (txn_id)', value: inspectingConversion.txnId || '—' },
                      { label: 'Signature (sig)', value: inspectingConversion.signature || '—' },
                      { label: 'Traffic Source (source)', value: inspectingConversion.source || '—' },
                      { label: 'Device ID (device_id)', value: inspectingConversion.deviceId || '—' },
                      { label: 'Google Ad ID (gaid)', value: inspectingConversion.gaid || '—' },
                      {
                        label: 'Client IP (Unmasked)',
                        value:
                          inspectingConversion.ipAddress ||
                          clickByToken.get(inspectingConversion.clickId) ||
                          '—',
                      },
                      {
                        label: 'Timestamp (timestamp)',
                        value: inspectingConversion.timestamp.replace('T', ' ').replace('Z', '') + ' UTC',
                      },
                    ].map((row) => (
                      <div
                        key={row.label}
                        className="flex items-center justify-between gap-3 px-3 py-2"
                      >
                        <span className="font-mono text-slate-500 dark:text-slate-400">
                          {row.label}
                        </span>
                        <span className="font-mono font-medium text-right text-slate-900 dark:text-white break-all">
                          {row.value}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <DialogFooter>
                <Button size="sm" onClick={() => setInspectingConversion(null)}>
                  Done
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* Confirmation Dialog for Reject / Delete Conversion */}
      <ConfirmActionDialog
        open={!!pendingConvAction}
        onOpenChange={(open) => !open && setPendingConvAction(null)}
        variant={pendingConvAction?.mode === 'delete' ? 'danger' : 'warning'}
        title={
          pendingConvAction?.mode === 'delete'
            ? `Delete ${pendingConvAction.ids.length} conversion(s)?`
            : `Reject ${pendingConvAction?.ids.length ?? 0} conversion(s)?`
        }
        description={
          pendingConvAction?.mode === 'delete'
            ? 'This permanently removes the conversion record(s) and recalculates all Dashboard KPIs, Overview charts, and Revenue totals immediately.'
            : 'Rejected conversions are excluded from verified revenue, payout totals, and Dashboard charts immediately.'
        }
        itemSummary={pendingConvAction?.summary}
        confirmLabel={
          pendingConvAction?.mode === 'delete'
            ? 'Delete Conversion'
            : 'Reject Conversion'
        }
        onConfirm={() => {
          if (!pendingConvAction) return;
          if (pendingConvAction.mode === 'delete') {
            deleteConversion(pendingConvAction.ids);
            toast.success(
              `Deleted ${pendingConvAction.ids.length} conversion(s) permanently`
            );
          } else {
            updateConversionStatus(pendingConvAction.ids, 'rejected');
            toast.success(
              `Marked ${pendingConvAction.ids.length} conversion(s) as Rejected`
            );
          }
          pendingConvAction.clear?.();
          setPendingConvAction(null);
        }}
      />

      {/* Confirmation Dialog for Delete Submission */}
      <ConfirmActionDialog
        open={!!pendingSubDelete}
        onOpenChange={(open) => !open && setPendingSubDelete(null)}
        variant="danger"
        title={`Delete ${pendingSubDelete?.ids.length ?? 0} submission(s)?`}
        description="This permanently deletes the selected submission record(s) from the database and recalculates campaign submission counts immediately."
        itemSummary={pendingSubDelete?.summary}
        confirmLabel="Delete Submission"
        onConfirm={async () => {
          if (!pendingSubDelete) return;
          const targetIds = pendingSubDelete.ids;
          const clearSelection = pendingSubDelete.clear;
          setPendingSubDelete(null);
          const ok = await deleteSubmission(targetIds);
          if (ok) {
            toast.success(
              `Deleted ${targetIds.length} submission(s) permanently`
            );
            clearSelection?.();
          } else {
            toast.error('Unable to delete submission from database. Please retry.');
          }
        }}
      />
    </div>
  );
}
