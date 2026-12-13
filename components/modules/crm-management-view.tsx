'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  FileSpreadsheet,
  Upload,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Download,
  Sparkles,
  Users,
  Copy,
  ClipboardPaste,
  RefreshCw,
  ArrowRight,
  Ban,
  Search,
} from 'lucide-react';
import { toast } from 'sonner';
import { useCrosXStore } from '@/lib/store-context';
import {
  formatINR,
  parseCrmDelimitedText,
  normalizeCrmUploadedRows,
  matchCrmRowsAgainstReports,
  type CrmRawInputRow,
  type CrmMatchedPreviewRow,
  type CrmCommitItemPayload,
} from '@/lib/crosx-logic';
import { MotionActionButton } from '@/components/ui/button';
import { ThemedSelect } from '@/components/ui/themed-select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';

type InputMode = 'file' | 'paste';
type StatusFilter =
  | 'all'
  | 'ready_to_convert'
  | 'ready_to_reject'
  | 'already_converted'
  | 'unmatched';

interface CrmBatchHistoryEntry {
  id: string;
  fileName: string;
  timestamp: string;
  createdCount: number;
  rejectedCount: number;
  referralsQualifiedCount: number;
  skippedCount: number;
}

export function CrmManagementView() {
  const {
    campaigns,
    submissions,
    conversions,
    referrals,
    settings,
    setActiveSection,
    importCrmConversions,
  } = useCrosXStore();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [inputMode, setInputMode] = useState<InputMode>('file');
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>('auto');
  const [defaultEvent, setDefaultEvent] = useState<string>('kyc_approved');
  const [fileName, setFileName] = useState<string>('');
  const [rawRows, setRawRows] = useState<CrmRawInputRow[]>([]);
  const [pasteText, setPasteText] = useState<string>('');
  const [isParsing, setIsParsing] = useState<boolean>(false);
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [isCommitting, setIsCommitting] = useState<boolean>(false);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [excludedRowKeys, setExcludedRowKeys] = useState<Set<string>>(new Set());
  const [inspectRow, setInspectRow] = useState<CrmMatchedPreviewRow | null>(null);
  const [batchHistory, setBatchHistory] = useState<CrmBatchHistoryEntry[]>([]);

  const selectedCampaign = useMemo(
    () =>
      selectedCampaignId === 'auto'
        ? null
        : campaigns.find((c) => c.id === selectedCampaignId) || null,
    [campaigns, selectedCampaignId]
  );

  const campaignSelectOptions = useMemo(
    () => [
      {
        label: 'Auto-Detect from Sheet / Reports',
        value: 'auto',
        badge: 'ALL',
        description: 'Automatically matches rows across all active campaigns',
      },
      ...campaigns.map((c) => ({
        label: c.name,
        value: c.id,
        badge: c.id,
        description: c.brand || c.offerId,
      })),
    ],
    [campaigns]
  );

  const eventSelectOptions = useMemo(() => {
    const base = new Map<string, { label: string; value: string; badge: string }>();
    if (selectedCampaign?.conversionEvents?.length) {
      for (const ev of selectedCampaign.conversionEvents) {
        base.set(ev.identifier, {
          label: ev.name,
          value: ev.identifier,
          badge: ev.identifier,
        });
      }
    }
    const defaults: [string, string][] = [
      ['kyc_approved', 'KYC Approved'],
      ['account_opened', 'Account Opened'],
      ['first_trade', 'First Trade'],
      ['first_deposit', 'First Deposit'],
      ['lead', 'Lead Qualified'],
      ['sale', 'Sale / Purchase'],
      ['install', 'App Install'],
    ];
    for (const [k, label] of defaults) {
      if (!base.has(k)) {
        base.set(k, { label, value: k, badge: k });
      }
    }
    return Array.from(base.values());
  }, [selectedCampaign]);

  // Live auto-matching against real Reports (Submissions, Referrals, Conversions)
  const matchSummary = useMemo(() => {
    if (rawRows.length === 0) return null;
    return matchCrmRowsAgainstReports(rawRows, {
      campaigns,
      submissions,
      conversions,
      referrals,
      rates: settings.exchangeRates,
      defaultCampaignId: selectedCampaignId === 'auto' ? null : selectedCampaignId,
      defaultEvent,
    });
  }, [
    rawRows,
    campaigns,
    submissions,
    conversions,
    referrals,
    settings.exchangeRates,
    selectedCampaignId,
    defaultEvent,
  ]);

  const actionableRows = useMemo(() => {
    if (!matchSummary) return [];
    return matchSummary.rows.filter(
      (r) =>
        (r.matchStatus === 'ready_to_convert' || r.matchStatus === 'ready_to_reject') &&
        !excludedRowKeys.has(r.rowKey)
    );
  }, [matchSummary, excludedRowKeys]);

  const filteredPreviewRows = useMemo(() => {
    if (!matchSummary) return [];
    const q = searchQuery.trim().toLowerCase();
    return matchSummary.rows.filter((row) => {
      if (statusFilter !== 'all' && row.matchStatus !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        row.userUpiId.toLowerCase().includes(q) ||
        row.userFullName.toLowerCase().includes(q) ||
        row.userMobile.toLowerCase().includes(q) ||
        row.userEmail.toLowerCase().includes(q) ||
        row.campaignName.toLowerCase().includes(q) ||
        (row.referrerName || '').toLowerCase().includes(q) ||
        (row.referrerUpi || '').toLowerCase().includes(q) ||
        (row.submissionId || '').toLowerCase().includes(q) ||
        row.resolvedTxnId.toLowerCase().includes(q)
      );
    });
  }, [matchSummary, statusFilter, searchQuery]);

  const handleParseFile = async (file: File) => {
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      toast.error('File exceeds 10 MB limit. Please upload a smaller report.');
      return;
    }

    setIsParsing(true);
    try {
      const lowerName = file.name.toLowerCase();
      let headers: unknown[] = [];
      let bodyRows: unknown[][] = [];

      if (lowerName.endsWith('.xlsx')) {
        const { readSheet } = await import('read-excel-file/browser');
        const sheetRows = await readSheet(file);
        if (!Array.isArray(sheetRows) || sheetRows.length < 2) {
          toast.error('Excel file needs a header row and at least 1 data row.');
          return;
        }
        headers = sheetRows[0] as unknown[];
        bodyRows = sheetRows.slice(1) as unknown[][];
      } else if (
        lowerName.endsWith('.csv') ||
        lowerName.endsWith('.tsv') ||
        lowerName.endsWith('.txt')
      ) {
        const text = await file.text();
        const parsed = parseCrmDelimitedText(text);
        if (parsed.headers.length === 0 || parsed.rows.length === 0) {
          toast.error('CSV/TSV file needs a header row and at least 1 data row.');
          return;
        }
        headers = parsed.headers;
        bodyRows = parsed.rows;
      } else {
        toast.error(
          'Unsupported format. Please upload an Excel (.xlsx), CSV (.csv), or TSV (.tsv) sheet.'
        );
        return;
      }

      if (bodyRows.length > 500) {
        toast.warning(
          `Sheet has ${bodyRows.length} rows. Processing first 500 rows per batch for fast reconciliation.`
        );
        bodyRows = bodyRows.slice(0, 500);
      }

      const normalized = normalizeCrmUploadedRows(headers, bodyRows);
      if (normalized.length === 0) {
        toast.error('No valid data rows found in the uploaded sheet.');
        return;
      }

      setFileName(file.name);
      setRawRows(normalized);
      setExcludedRowKeys(new Set());
      setStatusFilter('all');
      toast.success(
        `Parsed ${normalized.length} row(s) from ${file.name} and auto-matched against Reports.`
      );
    } catch {
      toast.error(
        'Could not parse this file. If it is an older .xls sheet, please save as .xlsx or .csv and upload again.'
      );
    } finally {
      setIsParsing(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleParsePastedRows = () => {
    const parsed = parseCrmDelimitedText(pasteText);
    if (parsed.headers.length === 0 || parsed.rows.length === 0) {
      toast.error(
        'Paste a header row plus at least 1 data row (CSV or direct copy-paste from Excel / Google Sheets).'
      );
      return;
    }
    const slicedRows = parsed.rows.slice(0, 500);
    const normalized = normalizeCrmUploadedRows(parsed.headers, slicedRows);
    if (normalized.length === 0) {
      toast.error('No valid data rows detected in pasted text.');
      return;
    }
    setFileName(`Pasted Sheet (${normalized.length} rows)`);
    setRawRows(normalized);
    setExcludedRowKeys(new Set());
    setStatusFilter('all');
    toast.success(
      `Parsed ${normalized.length} pasted row(s) and auto-matched against Reports.`
    );
  };

  const handleDownloadSampleExcel = async () => {
    try {
      const writeXlsxModule = await import('write-excel-file/browser');
      const writeXlsxFile = writeXlsxModule.default;

      // Pre-fill up to 3 real pending submissions from Reports so admin gets an instantly usable Excel sheet!
      const convertedSubIds = new Set(
        conversions
          .filter((c) => (c.status || '').toLowerCase() === 'approved' && c.submissionId)
          .map((c) => c.submissionId as string)
      );
      const sampleSubs = submissions
        .filter((s) => !convertedSubIds.has(s.id))
        .slice(0, 3);

      const headerRow = [
        { value: 'UPI ID', fontWeight: 'bold' as const },
        { value: 'Mobile', fontWeight: 'bold' as const },
        { value: 'Email', fontWeight: 'bold' as const },
        { value: 'Full Name', fontWeight: 'bold' as const },
        { value: 'Campaign', fontWeight: 'bold' as const },
        { value: 'Event', fontWeight: 'bold' as const },
        { value: 'Status', fontWeight: 'bold' as const },
        { value: 'Payout', fontWeight: 'bold' as const },
        { value: 'Transaction ID', fontWeight: 'bold' as const },
      ];

      const dataRows =
        sampleSubs.length > 0
          ? sampleSubs.map((sub, i) => {
              const ud = sub.userData || {};
              const upi = String(ud.upi_id || sub.clickId || '');
              const mob = String(ud.mobile || ud.phone || '');
              const name = String(ud.full_name || ud.name || '');
              const camp = campaigns.find((c) => c.id === sub.campaignId);
              return [
                { type: String, value: upi },
                { type: String, value: mob },
                { type: String, value: sub.leadEmail || '' },
                { type: String, value: name },
                { type: String, value: camp?.name || sub.campaignName },
                {
                  type: String,
                  value: camp?.payableEventId || defaultEvent || 'kyc_approved',
                },
                { type: String, value: 'approved' },
                { type: Number, value: camp?.advertiserPayout || camp?.payoutAmount || 0 },
                { type: String, value: `CRM-TXN-${Date.now().toString().slice(-5)}-${i + 1}` },
              ];
            })
          : [
              [
                { type: String, value: 'user123@okaxis' },
                { type: String, value: '9876543210' },
                { type: String, value: 'user@example.com' },
                { type: String, value: 'Rahul Sharma' },
                { type: String, value: campaigns[0]?.name || 'Campaign Name' },
                { type: String, value: defaultEvent || 'kyc_approved' },
                { type: String, value: 'approved' },
                { type: Number, value: campaigns[0]?.advertiserPayout || 500 },
                { type: String, value: 'ADV-TXN-1001' },
              ],
            ];

      await writeXlsxFile([headerRow, ...dataRows]).toFile(
        'crosx-crm-conversion-template.xlsx'
      );
      toast.success('Downloaded Excel template (.xlsx).');
    } catch {
      toast.error('Failed to generate Excel template. Try CSV template instead.');
    }
  };

  const handleDownloadSampleCsv = () => {
    const headers = [
      'UPI ID',
      'Mobile',
      'Email',
      'Full Name',
      'Campaign',
      'Event',
      'Status',
      'Payout',
      'Transaction ID',
    ];
    const campName = campaigns[0]?.name || 'AngelOne';
    const sampleLine = [
      'user123@okaxis',
      '9876543210',
      'user@example.com',
      'Rahul Sharma',
      campName,
      defaultEvent || 'kyc_approved',
      'approved',
      String(campaigns[0]?.advertiserPayout || 500),
      'ADV-TXN-1001',
    ];
    const csv = [headers.join(','), sampleLine.join(',')].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'crosx-crm-conversion-template.csv';
    a.click();
    URL.revokeObjectURL(url);
    toast.success('Downloaded CSV template.');
  };

  const toggleRowSelection = (rowKey: string) => {
    setExcludedRowKeys((prev) => {
      const next = new Set(prev);
      if (next.has(rowKey)) {
        next.delete(rowKey);
      } else {
        next.add(rowKey);
      }
      return next;
    });
  };

  const handleCommitConversions = async () => {
    if (actionableRows.length === 0) {
      toast.error('No matched rows selected to trigger conversions.');
      return;
    }

    const items: CrmCommitItemPayload[] = actionableRows
      .filter((r) => Boolean(r.submissionId && r.campaignId))
      .map((r) => ({
        submissionId: r.submissionId as string,
        campaignId: r.campaignId as string,
        clickId: r.userUpiId,
        userUpiId: r.userUpiId,
        subId: r.referralCode || undefined,
        referralRecordId: r.referralRecordId,
        event: r.resolvedEvent,
        status: r.resolvedStatus,
        payoutInr: r.userPayoutInr,
        revenueInr: r.advertiserRevenueInr,
        txnId: r.resolvedTxnId,
        timestamp: r.input.timestamp || undefined,
      }));

    if (items.length === 0) {
      toast.error('No valid matched submissions found to commit.');
      return;
    }

    setIsCommitting(true);
    try {
      const result = await importCrmConversions({
        fileName: fileName || 'CRM Offline Sheet',
        items,
      });

      if (!result.ok) {
        toast.error(result.message);
        return;
      }

      toast.success(
        `CRM Import Complete: ${result.createdCount} conversion(s) triggered${
          result.referralsQualifiedCount > 0
            ? `, ${result.referralsQualifiedCount} referral(s) unlocked`
            : ''
        }${result.rejectedCount > 0 ? `, ${result.rejectedCount} rejected` : ''}.`
      );

      setBatchHistory((prev) => [
        {
          id: `CRM-${Date.now().toString(36).toUpperCase()}`,
          fileName: fileName || 'CRM Offline Sheet',
          timestamp: new Date().toISOString(),
          createdCount: result.createdCount,
          rejectedCount: result.rejectedCount,
          referralsQualifiedCount: result.referralsQualifiedCount,
          skippedCount: result.skippedCount,
        },
        ...prev.slice(0, 9),
      ]);
      setExcludedRowKeys(new Set());
    } finally {
      setIsCommitting(false);
    }
  };

  const copyValue = (val: string, label: string) => {
    if (!val || val === '—') return;
    navigator.clipboard.writeText(val);
    toast.success(`${label} copied: ${val}`);
  };

  const formatDateTime = (iso: string | null) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    });
  };

  return (
    <div className="space-y-6">
      {/* Header Row with Reports Switcher */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-neutral-900 dark:text-neutral-100">
            CRM Management · Offline Conversion Importer
          </h1>
          <p className="text-xs text-neutral-500 mt-0.5 max-w-2xl">
            Upload offline Excel (.xlsx) or CSV sheets from advertisers. CrosX automatically matches rows against Reports, fetches full unmasked User &amp; Referral details, enforces 1:1 deduplication, and triggers conversions live.
          </p>
        </div>

        <div className="flex items-center gap-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 p-1 bg-white dark:bg-neutral-900 self-start">
          <MotionActionButton
            type="button"
            motionPreset="subtle"
            onClick={() => setActiveSection('reports-submission')}
            className="rounded-md px-3 py-1.5 text-xs font-medium text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200 cursor-pointer"
          >
            Submission
          </MotionActionButton>
          <MotionActionButton
            type="button"
            motionPreset="subtle"
            onClick={() => setActiveSection('reports-conversion')}
            className="rounded-md px-3 py-1.5 text-xs font-medium text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200 cursor-pointer"
          >
            Conversion
          </MotionActionButton>
          <MotionActionButton
            type="button"
            motionPreset="subtle"
            onClick={() => setActiveSection('reports-crm')}
            className="rounded-md px-3 py-1.5 text-xs font-semibold bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 cursor-pointer"
          >
            CRM Management
          </MotionActionButton>
        </div>
      </div>

      {/* Upload & Matching Configuration Bento Card */}
      <div className="rounded-2xl border border-neutral-200/90 dark:border-neutral-800 bg-white dark:bg-[#171210] p-5 shadow-xs space-y-5">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {/* Default Campaign Scope */}
          <div className="space-y-1.5">
            <label
              htmlFor="crm-campaign-select"
              className="block text-[11px] font-semibold uppercase tracking-wider text-neutral-500"
            >
              Campaign Scope (Optional Filter)
            </label>
            <ThemedSelect
              id="crm-campaign-select"
              size="sm"
              searchable
              searchPlaceholder="Search campaigns..."
              value={selectedCampaignId}
              onValueChange={setSelectedCampaignId}
              options={campaignSelectOptions}
            />
          </div>

          {/* Default Goal Event */}
          <div className="space-y-1.5">
            <label
              htmlFor="crm-event-select"
              className="block text-[11px] font-semibold uppercase tracking-wider text-neutral-500"
            >
              Default Goal Event (If Missing in Sheet)
            </label>
            <ThemedSelect
              id="crm-event-select"
              size="sm"
              searchable
              searchPlaceholder="Search goal events..."
              value={defaultEvent}
              onValueChange={setDefaultEvent}
              options={eventSelectOptions}
            />
          </div>

          {/* Template Downloads */}
          <div className="space-y-1.5">
            <span className="block text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
              Offline Sheet Templates
            </span>
            <div className="flex items-center gap-2">
              <MotionActionButton
                type="button"
                motionPreset="subtle"
                onClick={handleDownloadSampleExcel}
                className="flex-1 h-10 inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50/80 hover:bg-emerald-100 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-300 text-xs font-semibold cursor-pointer px-3"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Sample .xlsx</span>
              </MotionActionButton>
              <MotionActionButton
                type="button"
                motionPreset="subtle"
                onClick={handleDownloadSampleCsv}
                className="flex-1 h-10 inline-flex items-center justify-center gap-1.5 rounded-xl border border-neutral-200 bg-neutral-50 hover:bg-neutral-100 text-neutral-800 dark:border-neutral-800 dark:bg-neutral-900 dark:text-neutral-200 text-xs font-semibold cursor-pointer px-3"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Sample .csv</span>
              </MotionActionButton>
            </div>
          </div>
        </div>

        {/* Input Mode Switcher */}
        <div className="flex items-center gap-2 border-b border-neutral-200 dark:border-neutral-800 pb-3">
          <MotionActionButton
            type="button"
            motionPreset="subtle"
            onClick={() => setInputMode('file')}
            className={cn(
              'inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-semibold cursor-pointer transition-colors',
              inputMode === 'file'
                ? 'bg-[#111111] text-white dark:bg-white dark:text-[#111111]'
                : 'bg-neutral-100 text-neutral-600 hover:text-neutral-900 dark:bg-neutral-900 dark:text-neutral-400'
            )}
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Upload Excel (.xlsx) / CSV File</span>
          </MotionActionButton>
          <MotionActionButton
            type="button"
            motionPreset="subtle"
            onClick={() => setInputMode('paste')}
            className={cn(
              'inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-semibold cursor-pointer transition-colors',
              inputMode === 'paste'
                ? 'bg-[#111111] text-white dark:bg-white dark:text-[#111111]'
                : 'bg-neutral-100 text-neutral-600 hover:text-neutral-900 dark:bg-neutral-900 dark:text-neutral-400'
            )}
          >
            <ClipboardPaste className="h-3.5 w-3.5" />
            <span>Paste Rows from Excel / Google Sheets</span>
          </MotionActionButton>
        </div>

        {inputMode === 'file' ? (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              const dropped = e.dataTransfer.files?.[0];
              if (dropped) void handleParseFile(dropped);
            }}
            className={cn(
              'relative rounded-2xl border-2 border-dashed p-7 text-center transition-colors',
              isDragging
                ? 'border-[#E03609] bg-[#E03609]/5'
                : 'border-neutral-300 dark:border-neutral-700 bg-neutral-50/70 dark:bg-neutral-900/40'
            )}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.csv,.tsv,.txt"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void handleParseFile(file);
              }}
              className="hidden"
              id="crm-file-upload"
            />
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#E03609]/10 text-[#E03609] mb-3">
              {isParsing ? (
                <RefreshCw className="h-5 w-5 animate-spin" />
              ) : (
                <FileSpreadsheet className="h-5 w-5" />
              )}
            </div>
            <p className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
              {fileName
                ? `Loaded: ${fileName} (${rawRows.length} rows)`
                : 'Drop advertiser Excel (.xlsx) or CSV report here'}
            </p>
            <p className="text-xs text-neutral-500 mt-1 max-w-xl mx-auto">
              Auto-maps columns like <span className="font-mono text-neutral-700 dark:text-neutral-300">UPI ID / Click ID</span>,{' '}
              <span className="font-mono text-neutral-700 dark:text-neutral-300">Mobile</span>,{' '}
              <span className="font-mono text-neutral-700 dark:text-neutral-300">Email</span>,{' '}
              <span className="font-mono text-neutral-700 dark:text-neutral-300">Full Name</span>,{' '}
              <span className="font-mono text-neutral-700 dark:text-neutral-300">Campaign</span>,{' '}
              <span className="font-mono text-neutral-700 dark:text-neutral-300">Event</span>,{' '}
              <span className="font-mono text-neutral-700 dark:text-neutral-300">Status</span>, and{' '}
              <span className="font-mono text-neutral-700 dark:text-neutral-300">Payout</span>.
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
              <MotionActionButton
                type="button"
                motionPreset="default"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex h-10 items-center gap-2 rounded-full bg-gradient-to-r from-[#B9160A] to-[#EA4310] px-5 text-xs font-semibold text-white shadow-sm cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>{fileName ? 'Upload Another Sheet' : 'Select Excel / CSV File'}</span>
              </MotionActionButton>
              {rawRows.length > 0 && (
                <MotionActionButton
                  type="button"
                  motionPreset="subtle"
                  onClick={() => {
                    setRawRows([]);
                    setFileName('');
                    setExcludedRowKeys(new Set());
                  }}
                  className="inline-flex h-10 items-center gap-1.5 rounded-full border border-neutral-200 dark:border-neutral-700 px-4 text-xs font-medium text-neutral-600 dark:text-neutral-300 cursor-pointer"
                >
                  <span>Clear Sheet</span>
                </MotionActionButton>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <label
              htmlFor="crm-paste-textarea"
              className="block text-xs font-medium text-neutral-600 dark:text-neutral-300"
            >
              Paste rows directly from Excel, Google Sheets, or CSV (first line must be column headers)
            </label>
            <textarea
              id="crm-paste-textarea"
              rows={5}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={'UPI ID,Mobile,Campaign,Event,Status,Payout\nrahul@okaxis,9876543210,AngelOne,kyc_approved,approved,450'}
              className="w-full rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 p-3 font-mono text-xs text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-[#E03609]/30"
            />
            <div className="flex items-center justify-end gap-2">
              <MotionActionButton
                type="button"
                motionPreset="default"
                onClick={handleParsePastedRows}
                className="inline-flex h-9 items-center gap-2 rounded-full bg-gradient-to-r from-[#B9160A] to-[#EA4310] px-5 text-xs font-semibold text-white cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>Match Pasted Rows Against Reports</span>
              </MotionActionButton>
            </div>
          </div>
        )}
      </div>

      {/* Live Matched Preview & Commit Workbench */}
      {matchSummary && (
        <div className="space-y-5">
          {/* 4 Summary Metric Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="rounded-2xl border border-emerald-200/80 dark:border-emerald-900/50 bg-white dark:bg-[#171210] p-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  Matched &amp; Ready
                </span>
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              </div>
              <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-neutral-900 dark:text-white">
                {matchSummary.readyToConvertCount}
              </div>
              <div className="mt-1 text-[11px] text-neutral-500">
                Est. Payout {formatINR(matchSummary.totalEstimatedPayoutInr)} · Rev{' '}
                {formatINR(matchSummary.totalEstimatedRevenueInr)}
              </div>
            </div>

            <div className="rounded-2xl border border-blue-200/80 dark:border-blue-900/50 bg-white dark:bg-[#171210] p-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-blue-700 dark:text-blue-400">
                  Referral Conversions
                </span>
                <Users className="h-4 w-4 text-blue-600" />
              </div>
              <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-neutral-900 dark:text-white">
                {matchSummary.referralLinkedCount}
              </div>
              <div className="mt-1 text-[11px] text-neutral-500">
                Auto-fetched Referrer UPI &amp; Reward
              </div>
            </div>

            <div className="rounded-2xl border border-amber-200/80 dark:border-amber-900/50 bg-white dark:bg-[#171210] p-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                  Already Converted
                </span>
                <AlertTriangle className="h-4 w-4 text-amber-600" />
              </div>
              <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-neutral-900 dark:text-white">
                {matchSummary.alreadyConvertedCount}
              </div>
              <div className="mt-1 text-[11px] text-neutral-500">
                Auto-skipped (1:1 duplicate shield)
              </div>
            </div>

            <div className="rounded-2xl border border-rose-200/80 dark:border-rose-900/50 bg-white dark:bg-[#171210] p-4">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-rose-700 dark:text-rose-400">
                  Unmatched / Reject
                </span>
                <XCircle className="h-4 w-4 text-rose-600" />
              </div>
              <div className="mt-2 text-2xl font-bold font-mono tabular-nums text-neutral-900 dark:text-white">
                {matchSummary.unmatchedCount}
                {matchSummary.readyToRejectCount > 0 && (
                  <span className="ml-1.5 text-sm font-semibold text-amber-600">
                    ({matchSummary.readyToRejectCount} reject)
                  </span>
                )}
              </div>
              <div className="mt-1 text-[11px] text-neutral-500">
                Not found in Reports submissions
              </div>
            </div>
          </div>

          {/* Primary Action Bar */}
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#171210] px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  ['all', `All (${matchSummary.totalRows})`],
                  ['ready_to_convert', `Ready (${matchSummary.readyToConvertCount})`],
                  ['ready_to_reject', `Reject (${matchSummary.readyToRejectCount})`],
                  ['already_converted', `Skipped (${matchSummary.alreadyConvertedCount})`],
                  ['unmatched', `Unmatched (${matchSummary.unmatchedCount})`],
                ] as [StatusFilter, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStatusFilter(key)}
                  className={cn(
                    'rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer',
                    statusFilter === key
                      ? 'bg-[#111111] text-white dark:bg-white dark:text-[#111111]'
                      : 'bg-neutral-100 text-neutral-600 hover:text-neutral-900 dark:bg-neutral-900 dark:text-neutral-400'
                  )}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative">
                <Search className="h-3.5 w-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search UPI, name, mobile, referrer..."
                  className="h-9 w-56 rounded-full border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900 pl-8 pr-3 text-xs text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-[#E03609]/30"
                />
              </div>

              <MotionActionButton
                type="button"
                motionPreset="default"
                disabled={isCommitting || actionableRows.length === 0}
                onClick={() => void handleCommitConversions()}
                className="inline-flex h-9 items-center gap-2 rounded-full bg-gradient-to-r from-[#B9160A] to-[#EA4310] disabled:opacity-50 px-5 text-xs font-semibold text-white shadow-sm cursor-pointer"
              >
                {isCommitting ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                <span>
                  {isCommitting
                    ? 'Triggering Conversions...'
                    : `Confirm & Trigger ${actionableRows.length} Conversion${
                        actionableRows.length === 1 ? '' : 's'
                      }`}
                </span>
                <ArrowRight className="h-3.5 w-3.5" />
              </MotionActionButton>
            </div>
          </div>

          {/* Detailed Matched Preview Table (100% Unmasked Admin View) */}
          <div className="rounded-2xl border border-neutral-200/90 dark:border-neutral-800 bg-white dark:bg-[#171210] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50/80 dark:bg-neutral-900/60 text-[11px] font-semibold uppercase tracking-wider text-neutral-500">
                    <th className="py-3 px-3 w-10">Pick</th>
                    <th className="py-3 px-3">Row &amp; Match</th>
                    <th className="py-3 px-3">Auto-Fetched User Details (Unmasked)</th>
                    <th className="py-3 px-3">Auto-Fetched Referral Details</th>
                    <th className="py-3 px-3">Campaign &amp; Event</th>
                    <th className="py-3 px-3">Payout &amp; Revenue</th>
                    <th className="py-3 px-3 text-right">Inspect</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800/80 text-xs">
                  {filteredPreviewRows.map((row) => {
                    const isSelectable =
                      row.matchStatus === 'ready_to_convert' ||
                      row.matchStatus === 'ready_to_reject';
                    const isChecked = isSelectable && !excludedRowKeys.has(row.rowKey);

                    return (
                      <tr
                        key={row.rowKey}
                        className="hover:bg-neutral-50/70 dark:hover:bg-neutral-900/40 transition-colors"
                      >
                        <td className="py-3 px-3 align-top">
                          <input
                            type="checkbox"
                            disabled={!isSelectable}
                            checked={isChecked}
                            onChange={() => toggleRowSelection(row.rowKey)}
                            aria-label={`Select row ${row.rowNumber}`}
                            className="h-4 w-4 rounded border-neutral-300 accent-[#E03609] cursor-pointer disabled:opacity-35"
                          />
                        </td>

                        <td className="py-3 px-3 align-top whitespace-nowrap">
                          <div className="font-mono text-[11px] font-semibold text-neutral-500">
                            Row #{row.rowNumber}
                            {row.submissionId ? ` · ${row.submissionId}` : ''}
                          </div>
                          <div className="mt-1">
                            {row.matchStatus === 'ready_to_convert' && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 px-2 py-0.5 text-[11px] font-semibold">
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                Ready to Convert
                              </span>
                            )}
                            {row.matchStatus === 'ready_to_reject' && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300 px-2 py-0.5 text-[11px] font-semibold">
                                <Ban className="h-3 w-3" />
                                Ready to Reject
                              </span>
                            )}
                            {row.matchStatus === 'already_converted' && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300 px-2 py-0.5 text-[11px] font-semibold">
                                Already Converted
                              </span>
                            )}
                            {row.matchStatus === 'unmatched' && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-neutral-200 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300 px-2 py-0.5 text-[11px] font-semibold">
                                Unmatched
                              </span>
                            )}
                          </div>
                          {row.matchMethod !== 'none' && (
                            <div className="mt-1 text-[10px] text-neutral-400">
                              Matched by {row.matchMethod.replace(/_/g, ' ')}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3 align-top">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold text-neutral-900 dark:text-white">
                              {row.userUpiId}
                            </span>
                            {row.userUpiId !== '—' && (
                              <button
                                type="button"
                                onClick={() => copyValue(row.userUpiId, 'User UPI ID')}
                                aria-label={`Copy UPI ${row.userUpiId}`}
                                className="text-neutral-400 hover:text-[#E03609] cursor-pointer"
                              >
                                <Copy className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                          <div className="mt-0.5 text-[11px] text-neutral-600 dark:text-neutral-300">
                            {row.userFullName}
                            {row.userMobile !== '—' ? ` · ${row.userMobile}` : ''}
                          </div>
                          {row.userEmail !== '—' && (
                            <div className="text-[11px] font-mono text-neutral-500">
                              {row.userEmail}
                            </div>
                          )}
                        </td>

                        <td className="py-3 px-3 align-top">
                          {row.referrerName || row.referrerUpi || row.referralCode ? (
                            <div className="space-y-0.5">
                              <div className="font-semibold text-blue-700 dark:text-blue-300">
                                {row.referrerName || 'Referred Lead'}
                              </div>
                              {row.referrerUpi && (
                                <div className="flex items-center gap-1.5 font-mono text-[11px] text-neutral-800 dark:text-neutral-200">
                                  <span>{row.referrerUpi}</span>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      copyValue(row.referrerUpi || '', 'Referrer UPI ID')
                                    }
                                    aria-label={`Copy Referrer UPI ${row.referrerUpi}`}
                                    className="text-neutral-400 hover:text-[#E03609] cursor-pointer"
                                  >
                                    <Copy className="h-3 w-3" />
                                  </button>
                                </div>
                              )}
                              {row.referralCode && (
                                <div className="text-[10px] font-mono text-neutral-400">
                                  Ref Code: {row.referralCode}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="text-[11px] text-neutral-400">
                              Direct Submission
                            </span>
                          )}
                        </td>

                        <td className="py-3 px-3 align-top">
                          <div className="font-semibold text-neutral-900 dark:text-neutral-100">
                            {row.campaignName}
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-neutral-500">
                            Event: {row.resolvedEvent}
                          </div>
                          <div className="font-mono text-[10px] text-neutral-400 truncate max-w-[180px]">
                            Txn: {row.resolvedTxnId}
                          </div>
                        </td>

                        <td className="py-3 px-3 align-top whitespace-nowrap">
                          <div className="font-mono font-bold text-neutral-900 dark:text-white tabular-nums">
                            User: {formatINR(row.userPayoutInr)}
                          </div>
                          {row.referrerPayoutInr > 0 && (
                            <div className="font-mono text-[11px] font-semibold text-blue-600 dark:text-blue-400 tabular-nums">
                              Ref: {formatINR(row.referrerPayoutInr)}
                            </div>
                          )}
                          <div className="font-mono text-[11px] text-emerald-600 dark:text-emerald-400 tabular-nums">
                            Adv Rev: {formatINR(row.advertiserRevenueInr)}
                          </div>
                        </td>

                        <td className="py-3 px-3 align-top text-right">
                          <button
                            type="button"
                            onClick={() => setInspectRow(row)}
                            className="rounded-lg border border-neutral-200 dark:border-neutral-700 px-2.5 py-1 text-[11px] font-semibold text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800 cursor-pointer"
                          >
                            Inspect
                          </button>
                        </td>
                      </tr>
                    );
                  })}

                  {filteredPreviewRows.length === 0 && (
                    <tr>
                      <td
                        colSpan={7}
                        className="py-10 text-center text-xs text-neutral-500"
                      >
                        No rows match the current filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Session Import History */}
      {batchHistory.length > 0 && (
        <div className="rounded-2xl border border-neutral-200/90 dark:border-neutral-800 bg-white dark:bg-[#171210] p-4 space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-500">
            Recent CRM Batch Imports (This Session)
          </h2>
          <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
            {batchHistory.map((item) => (
              <div
                key={item.id}
                className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-mono font-semibold text-neutral-900 dark:text-white">
                    {item.id}
                  </span>
                  <span className="mx-2 text-neutral-300">·</span>
                  <span className="font-medium text-neutral-700 dark:text-neutral-300">
                    {item.fileName}
                  </span>
                </div>
                <div className="flex items-center gap-3 font-mono text-[11px]">
                  <span className="text-emerald-600 font-semibold">
                    +{item.createdCount} Converted
                  </span>
                  {item.referralsQualifiedCount > 0 && (
                    <span className="text-blue-600 font-semibold">
                      +{item.referralsQualifiedCount} Referrals
                    </span>
                  )}
                  {item.rejectedCount > 0 && (
                    <span className="text-rose-600 font-semibold">
                      {item.rejectedCount} Rejected
                    </span>
                  )}
                  <span className="text-neutral-400">
                    {formatDateTime(item.timestamp)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Row Inspect Modal */}
      <Dialog open={Boolean(inspectRow)} onOpenChange={(open) => !open && setInspectRow(null)}>
        <DialogContent className="max-w-lg rounded-2xl">
          <DialogHeader>
            <DialogTitle>
              CRM Row #{inspectRow?.rowNumber} · Match Diagnostic
            </DialogTitle>
            <DialogDescription>{inspectRow?.reason}</DialogDescription>
          </DialogHeader>
          {inspectRow && (
            <div className="space-y-4 text-xs">
              <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-3.5 space-y-2 bg-neutral-50/70 dark:bg-neutral-900/50">
                <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                  Auto-Fetched User &amp; Referral Details (Unmasked)
                </div>
                <div className="grid grid-cols-2 gap-2 font-mono">
                  <div>
                    <span className="text-neutral-400 block text-[10px]">User UPI ID</span>
                    <span className="font-semibold text-neutral-900 dark:text-white">
                      {inspectRow.userUpiId}
                    </span>
                  </div>
                  <div>
                    <span className="text-neutral-400 block text-[10px]">Full Name</span>
                    <span className="text-neutral-900 dark:text-white">
                      {inspectRow.userFullName}
                    </span>
                  </div>
                  <div>
                    <span className="text-neutral-400 block text-[10px]">Mobile</span>
                    <span className="text-neutral-900 dark:text-white">
                      {inspectRow.userMobile}
                    </span>
                  </div>
                  <div>
                    <span className="text-neutral-400 block text-[10px]">Email</span>
                    <span className="text-neutral-900 dark:text-white break-all">
                      {inspectRow.userEmail}
                    </span>
                  </div>
                  <div>
                    <span className="text-neutral-400 block text-[10px]">Submission IP</span>
                    <span className="text-neutral-900 dark:text-white">
                      {inspectRow.userIpAddress}
                    </span>
                  </div>
                  <div>
                    <span className="text-neutral-400 block text-[10px]">Submitted At</span>
                    <span className="text-neutral-900 dark:text-white">
                      {formatDateTime(inspectRow.submittedAt)}
                    </span>
                  </div>
                  <div>
                    <span className="text-neutral-400 block text-[10px]">Referrer Name</span>
                    <span className="text-blue-700 dark:text-blue-300 font-semibold">
                      {inspectRow.referrerName || 'Direct'}
                    </span>
                  </div>
                  <div>
                    <span className="text-neutral-400 block text-[10px]">Referrer UPI ID</span>
                    <span className="text-blue-700 dark:text-blue-300 font-semibold">
                      {inspectRow.referrerUpi || '—'}
                    </span>
                  </div>
                </div>
              </div>

              <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-3.5 space-y-2">
                <div className="text-[11px] font-bold uppercase tracking-wider text-neutral-500">
                  Raw Uploaded Excel / CSV Columns
                </div>
                <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                  {Object.entries(inspectRow.input.rawRecord).map(([k, v]) => (
                    <div key={k} className="truncate">
                      <span className="text-neutral-400">{k}: </span>
                      <span className="text-neutral-900 dark:text-neutral-100">
                        {v || '—'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
