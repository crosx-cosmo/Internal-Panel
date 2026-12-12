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
  Shield,
  Trash2,
  Ban,
} from 'lucide-react';
import { useCrosXStore } from '@/lib/store-context';
import type {
  SubmissionRecord,
  ConversionRecord,
} from '@/lib/mock-data';
import {
  formatCurrency,
  maskEmailAddress,
  maskIpAddress,
  evaluateSubmissionLifecycle,
  filterConfirmedConversionLedger,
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
    updateConversionStatus,
    deleteConversion,
    campaigns,
    settings,
    setActiveSection,
  } = useCrosXStore();

  // Ensure any legacy 'click' reportType falls back cleanly to 'submission'
  const activeTab: 'submission' | 'conversion' =
    reportType === 'conversion' ? 'conversion' : 'submission';

  const [maskPii, setMaskPii] = useState(false);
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

  // Deduplicated unique submissions (repeat submissions from same user on same campaign never double-counted)
  const deduplicatedSubmissions = useMemo(
    () => deduplicateSubmissions(submissions, conversions),
    [submissions, conversions]
  );

  // Strict 1:1 conversion-to-submission mapping (1 conversion verifies AT MOST 1 submission)
  const oneToOneConversionMap = useMemo(
    () => mapConversionsToSubmissionsOneToOne(deduplicatedSubmissions, conversions),
    [deduplicatedSubmissions, conversions]
  );

  // Confirmed conversions only for the primary Conversion Attribution Ledger
  const confirmedConversions = useMemo(
    () => filterConfirmedConversionLedger(conversions),
    [conversions]
  );

  const campaignOptions = useMemo(
    () =>
      campaigns.map((c) => ({
        label: `${c.id} · ${c.name}`,
        value: c.id,
      })),
    [campaigns]
  );

  const sourceOptions = [
    { label: 'pub_aff_northstar', value: 'pub_aff_northstar' },
    { label: 'pub_dev_syndicate', value: 'pub_dev_syndicate' },
    { label: 'pub_native_scale', value: 'pub_native_scale' },
    { label: 'pub_b2b_intent', value: 'pub_b2b_intent' },
    { label: 'pub_social_pulse', value: 'pub_social_pulse' },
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

  // Submission Columns — 9-column order (Sub ID, Click ID, and Status removed from primary table; preserved in detail modal)
  const submissionColumns = useMemo<ColumnDef<SubmissionRecord>[]>(
    () => [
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
      // 2. Campaign
      {
        accessorKey: 'campaignId',
        header: 'Campaign',
        cell: ({ row }) => {
          const matchedCamp = campaigns.find(
            (c) => c.id === row.original.campaignId
          );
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
                  {row.original.campaignId} · {row.original.offerId || row.original.campaignId}
                </div>
              </div>
            </div>
          );
        },
      },
      // 3. User Data
      {
        id: 'userData',
        header: 'User Data',
        accessorFn: (row) => `${row.leadEmail} ${row.payloadSummary}`,
        cell: ({ row }) => {
          const rec = row.original;
          const entries = rec.userData ? Object.entries(rec.userData) : [];
          const displayEmail = maskEmailAddress(rec.leadEmail, maskPii);
          return (
            <div className="flex items-center justify-between gap-2 max-w-[250px]">
              <div className="min-w-0">
                <div className="truncate font-mono text-xs text-slate-800 dark:text-slate-200">
                  {displayEmail}
                </div>
                <div className="truncate font-mono text-[10px] text-slate-400">
                  {entries.length > 0
                    ? `${entries.length} schema fields · ${rec.payloadSummary}`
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
      // 4. Referral Data (preserved as historical attribution metadata)
      {
        id: 'referralData',
        header: 'Referral Data',
        accessorFn: (row) => row.referralId || 'No referral',
        cell: ({ row }) => {
          const rec = row.original;
          if (!rec.referralId || rec.referralStatus === 'none') {
            return (
              <span className="text-xs text-slate-400 dark:text-slate-500">
                No referral
              </span>
            );
          }
          return (
            <div>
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
              {rec.referrerName && (
                <div className="truncate text-[10px] text-slate-400">
                  {rec.referrerName}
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
      // 8. IP
      {
        accessorKey: 'ipAddress',
        header: 'IP',
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
            {maskIpAddress(row.original.ipAddress, maskPii)}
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
    ],
    [maskPii, campaigns, conversions, oneToOneConversionMap]
  );

  // Submission CSV Export Columns (Includes auto-derived 1:1 Status after Timestamp)
  const submissionExportColumns = useMemo<ExportColumnConfig<Record<string, unknown>>[]>(
    () => [
      { header: 'Submission ID', getValue: (r) => String(r.id ?? '') },
      { header: 'Campaign', getValue: (r) => `${String(r.campaignName ?? '')} (${String(r.campaignId ?? '')})` },
      { header: 'User Data', getValue: (r) => `${String(r.leadEmail ?? '')} | ${String(r.payloadSummary ?? '')}` },
      {
        header: 'Referral Data',
        getValue: (r) =>
          r.referralId ? `${String(r.referralId)} (${String(r.referralStatus ?? 'pending')})` : 'No referral',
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
    [conversions, oneToOneConversionMap]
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
      // 2. Campaign & Client Offer ID
      {
        accessorKey: 'campaignId',
        header: 'Campaign & Offer ID',
        cell: ({ row }) => {
          const rec = row.original;
          const displayOfferId = rec.clientOfferId || rec.offerId || '—';
          return (
            <div>
              <div className="font-medium text-slate-900 dark:text-slate-100">
                {rec.campaignName}
              </div>
              <div className="font-mono text-[11px] text-slate-400">
                Campaign: {rec.campaignId} · Client Offer: {displayOfferId}
              </div>
            </div>
          );
        },
      },
      // 3. Click ID (placed immediately after Campaign)
      {
        accessorKey: 'clickId',
        header: 'Click ID',
        cell: ({ row }) => {
          const cid = row.original.clickId;
          const hasClick = cid && cid !== '—' && cid.trim().length > 0;
          return hasClick ? (
            <span className="font-mono text-xs font-medium text-[#D92D10] dark:text-[#FB7A24]">
              {cid}
            </span>
          ) : (
            <span className="font-mono text-xs text-slate-400">—</span>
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
                <div className="font-mono text-xs text-slate-700 dark:text-slate-300">
                  {rec.eventType}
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
                <span>Macros</span>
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
              {rec.sourceCurrency !== 'INR' && (
                <div className="font-mono text-[10px] text-slate-400 tabular-nums">
                  {rec.sourceCurrency} {rec.payout} @ ₹{rec.exchangeRateToInr}
                </div>
              )}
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
      // 8. IP (replaces Revenue column)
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
              {maskIpAddress(resolvedIp, maskPii)}
            </span>
          );
        },
      },
      // 9. Status
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => <StatusIndicator status={row.original.status} />,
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
    [settings.exchangeRates, clickByToken, maskPii]
  );

  // Conversion CSV Export Columns (Includes Client Offer ID & new postback macros)
  const conversionExportColumns = useMemo<ExportColumnConfig<Record<string, unknown>>[]>(
    () => [
      { header: 'Conversion ID', getValue: (r) => String(r.conversionId ?? '') },
      { header: 'Campaign', getValue: (r) => `${String(r.campaignName ?? '')} (${String(r.campaignId ?? '')})` },
      { header: 'Client Offer ID', getValue: (r) => String(r.clientOfferId || r.offerId || '—') },
      { header: 'Click ID', getValue: (r) => String(r.clickId ?? '—') },
      { header: 'Sub ID', getValue: (r) => String(r.subId ?? '—') },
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
    [settings.exchangeRates, clickByToken]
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
          <MotionActionButton
            type="button"
            motionPreset="subtle"
            onClick={() => setMaskPii((prev) => !prev)}
            className={cn(
              'inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition-colors cursor-pointer',
              maskPii
                ? 'border-[#E03609]/40 bg-[#E03609]/10 text-[#B9160A] dark:text-[#FDBA74]'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:bg-[#0F1623] dark:text-slate-300'
            )}
          >
            <Shield className="h-3.5 w-3.5" />
            <span>{maskPii ? 'PII / IP Masked' : 'Mask PII / IP'}</span>
          </MotionActionButton>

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
          </div>
        </div>
      </div>

      {/* Contextual Summary Strip */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {activeTab === 'submission'
              ? 'Total Stored Submissions'
              : 'Confirmed Conversion Records'}
          </div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
            {activeTab === 'submission'
              ? deduplicatedSubmissions.length
              : confirmedConversions.length}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            {activeTab === 'submission'
              ? `${submissionLifecycleStats.confirmedCount} confirmed · ${submissionLifecycleStats.awaitingCount} within 15d window · ${submissionLifecycleStats.expiredCount} expired`
              : `${confirmedConversions.filter((c) => c.trackingStatus === 'Delivered' || c.trackingStatus === 'Dispatched').length} with verified callback delivery`}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            {activeTab === 'submission'
              ? '15-Day Confirmation Rate'
              : 'Confirmed Approval Rate'}
          </div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
            {activeTab === 'submission'
              ? `${Math.round(
                  (submissionLifecycleStats.confirmedCount /
                    Math.max(1, deduplicatedSubmissions.length)) *
                    100
                )}%`
              : `${Math.round(
                  (confirmedConversions.filter((c) => c.status === 'approved').length /
                    Math.max(1, confirmedConversions.length)) *
                    100
                )}%`}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            {activeTab === 'submission'
              ? 'Unconfirmed submissions expire automatically after 15 days'
              : 'Excludes unconfirmed pending or failed attempts'}
          </div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Attributed Click Context Coverage
          </div>
          <div className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
            {activeTab === 'submission'
              ? `${deduplicatedSubmissions.filter((s) => s.clickId && s.clickId !== '—').length} / ${deduplicatedSubmissions.length}`
              : `${confirmedConversions.filter((c) => c.clickId && c.clickId !== '—').length} / ${confirmedConversions.length}`}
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
          searchPlaceholder="Search submission ID, sub_id, template ID, IP, or email..."
          searchKeys={[
            'id',
            'campaignName',
            'campaignId',
            'subId',
            'leadEmail',
            'referralId',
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
        />
      )}

      {/* Conversion Attribution Ledger Table (Confirmed Conversions Only, 10 Ordered Columns, No Revenue Column) */}
      {activeTab === 'conversion' && (
        <DataTable
          data={confirmedConversions as unknown as Record<string, unknown>[]}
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
                { label: 'Approved', value: 'approved' },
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
                  {inspectingSubmission.campaignName} ({inspectingSubmission.campaignId} ·{' '}
                  {inspectingSubmission.offerId})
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
                      Client IP
                    </div>
                    <div className="mt-0.5 font-mono text-slate-800 dark:text-slate-200">
                      {maskIpAddress(inspectingSubmission.ipAddress, maskPii)}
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

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-700 dark:text-slate-300">
                      Submitted User Data ({inspectingSubmission.templateId} ·{' '}
                      {inspectingSubmission.templateName})
                    </span>
                    <span className="font-mono text-[11px] text-slate-400">
                      {maskEmailAddress(inspectingSubmission.leadEmail, maskPii)}
                    </span>
                  </div>
                  <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white dark:divide-slate-800 dark:border-slate-800 dark:bg-[#0F1623]">
                    {Object.entries(inspectingSubmission.userData || {}).map(
                      ([key, val]) => (
                        <div
                          key={key}
                          className="flex items-center justify-between px-3 py-2 text-xs"
                        >
                          <span className="font-mono text-slate-500 dark:text-slate-400">
                            {key}
                          </span>
                          <span className="font-mono font-medium text-slate-900 dark:text-white">
                            {key.includes('email')
                              ? maskEmailAddress(String(val), maskPii)
                              : String(val)}
                          </span>
                        </div>
                      )
                    )}
                  </div>
                </div>
              </div>

              <DialogFooter className="flex-wrap gap-2">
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

      {/* Conversion Postback Macros & Offer ID Inspection Modal */}
      <Dialog
        open={!!inspectingConversion}
        onOpenChange={(open) => !open && setInspectingConversion(null)}
      >
        <DialogContent className="max-w-lg">
          {inspectingConversion && (
            <>
              <DialogHeader>
                <div className="flex flex-wrap items-center gap-2">
                  <DialogTitle>
                    Conversion Postback Payload · {inspectingConversion.conversionId}
                  </DialogTitle>
                  <StatusIndicator status={inspectingConversion.status} />
                </div>
                <DialogDescription>
                  {inspectingConversion.campaignName} ({inspectingConversion.campaignId})
                </DialogDescription>
              </DialogHeader>

              <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white text-xs dark:divide-slate-800 dark:border-slate-800 dark:bg-[#0F1623]">
                {[
                  { label: 'Click ID (click_id / c)', value: inspectingConversion.clickId || '—' },
                  { label: 'Sub ID (sub_id / x)', value: inspectingConversion.subId || '—' },
                  {
                    label: 'Client Offer ID (offer_id)',
                    value: inspectingConversion.clientOfferId || inspectingConversion.offerId || '—',
                  },
                  { label: 'Internal Campaign ID', value: inspectingConversion.campaignId || '—' },
                  { label: 'Matched Submission ID', value: inspectingConversion.submissionId || '—' },
                  { label: 'Conversion Event (event)', value: inspectingConversion.eventType || '—' },
                  { label: 'Transaction ID (txn_id)', value: inspectingConversion.txnId || '—' },
                  { label: 'Signature (sig)', value: inspectingConversion.signature || '—' },
                  { label: 'Traffic Source (source)', value: inspectingConversion.source || '—' },
                  { label: 'Device ID (device_id)', value: inspectingConversion.deviceId || '—' },
                  { label: 'Google Ad ID (gaid)', value: inspectingConversion.gaid || '—' },
                  {
                    label: 'Client IP (ip)',
                    value: maskIpAddress(
                      inspectingConversion.ipAddress ||
                        clickByToken.get(inspectingConversion.clickId) ||
                        '—',
                      maskPii
                    ),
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
    </div>
  );
}
