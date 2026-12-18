'use client';

import React, { useState } from 'react';
import { useTheme } from 'next-themes';
import {
  Sliders,
  Sun,
  Moon,
  Bell,
  Save,
  Check,
  IndianRupee,
  Database,
  Trash2,
  ChevronDown,
  AlertTriangle,
  ShieldAlert,
  Server,
  Download,
  CheckCircle2,
} from 'lucide-react';
import { useCrosXStore } from '@/lib/store-context';
import { getClientSessionHeaders } from '@/lib/auth-rbac';
import type { DatabaseClearCategory } from '@/lib/mock-data';
import type { SupportedCurrency } from '@/lib/crosx-logic';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button, MotionActionButton } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { ThemedSelect } from '@/components/ui/themed-select';
import {
  Switch,
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuCheckboxItem,
  DropdownMenuSeparator,
} from '@/components/ui/controls';
import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

const DATABASE_CLEAR_OPTIONS: {
  id: DatabaseClearCategory;
  label: string;
  description: string;
}[] = [
  {
    id: 'postback',
    label: 'Postback',
    description:
      'Outbound webhooks, delivery history, IP whitelist rules, and global postback config reset.',
  },
  {
    id: 'submission',
    label: 'Submission',
    description:
      'All user intake submissions and submission attribution references.',
  },
  {
    id: 'conversion',
    label: 'Conversion',
    description:
      'All conversion records, tracked clicks, and reconciled campaign conversion/revenue metrics.',
  },
  {
    id: 'authentication',
    label: 'Authentication',
    description:
      'Login attempt history, activity logs, API keys, and other sessions (your admin account stays intact).',
  },
  {
    id: 'payment_revenue',
    label: 'Payment & Revenue',
    description:
      'Payout payment records, advertiser billing invoices, and referral ledger records.',
  },
];

const SETTLEMENT_CURRENCY_OPTIONS = [
  { label: 'INR (₹ · Indian Rupee — Default)', value: 'INR', description: 'Standardized reporting & payout currency' },
  { label: 'USD ($ · Converted to INR)', value: 'USD', description: 'Converted via reference FX rate' },
  { label: 'EUR (€ · Converted to INR)', value: 'EUR', description: 'Converted via reference FX rate' },
  { label: 'GBP (£ · Converted to INR)', value: 'GBP', description: 'Converted via reference FX rate' },
];

export function SettingsView() {
  const {
    settings,
    updateSettings,
    submissions,
    conversions,
    clicks,
    outboundWebhooks,
    webhookDeliveries,
    ipWhitelist,
    authActivityLogs,
    apiKeys,
    payments,
    billings,
    referrals,
    clearDatabaseRecords,
  } = useCrosXStore();
  const { resolvedTheme, setTheme } = useTheme();
  const [draft, setDraft] = useState(settings);
  const [selectedClearCategories, setSelectedClearCategories] = useState<
    DatabaseClearCategory[]
  >([]);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [isClearingDb, setIsClearingDb] = useState(false);
  const [isExportingBackend, setIsExportingBackend] = useState(false);

  const categoryRecordCounts: Record<DatabaseClearCategory, number> = {
    postback:
      outboundWebhooks.length + webhookDeliveries.length + ipWhitelist.length,
    submission: submissions.length,
    conversion: conversions.length + clicks.length,
    authentication: authActivityLogs.length + apiKeys.length,
    payment_revenue: payments.length + billings.length + referrals.length,
  };

  const toggleClearCategory = (cat: DatabaseClearCategory) => {
    setSelectedClearCategories((prev) =>
      prev.includes(cat) ? prev.filter((item) => item !== cat) : [...prev, cat]
    );
  };

  const handleConfirmDatabaseClear = async () => {
    if (selectedClearCategories.length === 0) return;
    setIsClearingDb(true);
    try {
      const res = await clearDatabaseRecords(selectedClearCategories);
      if (res.ok) {
        toast.success(res.message);
        setSelectedClearCategories([]);
        setConfirmClearOpen(false);
      } else {
        toast.error(res.message || 'Unable to clear selected database records');
      }
    } finally {
      setIsClearingDb(false);
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    updateSettings(draft);
    toast.success('System preferences and INR exchange rates saved and applied');
  };

  const handleDownloadAzureBackendZip = async () => {
    setIsExportingBackend(true);
    try {
      const res = await fetch('/api/backend/export', {
        method: 'GET',
        headers: {
          ...getClientSessionHeaders(),
          Accept: 'application/zip',
        },
        credentials: 'include',
        cache: 'no-store',
      });

      if (!res.ok) {
        const errPayload = (await res.json().catch(() => null)) as {
          error?: string;
        } | null;
        toast.error(
          errPayload?.error ||
            'Super Admin authentication required to export the backend ZIP.'
        );
        return;
      }

      const blob = await res.blob();
      const disposition = res.headers.get('content-disposition') || '';
      const nameMatch = disposition.match(/filename="?([^"]+)"?/i);
      const fileName = nameMatch?.[1] || 'crosx-backend-azure.zip';

      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = fileName;
      anchor.rel = 'noopener';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);

      toast.success(`Downloaded ${fileName} (backend-only Azure VM package)`);
    } catch {
      toast.error('Failed to download standalone backend ZIP archive.');
    } finally {
      setIsExportingBackend(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            System Settings
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Configure workspace defaults, INR currency standardization & FX rates, access controls & RBAC, appearance theme, and security policies.
          </p>
        </div>
        <Button size="sm" onClick={handleSave}>
          <Save className="h-3.5 w-3.5" />
          <span>Save All Settings</span>
        </Button>
      </div>

      <Tabs defaultValue="general" className="w-full">
        <TabsList className="w-full sm:w-auto flex flex-wrap h-auto gap-1 p-1">
          <TabsTrigger value="general" className="gap-1.5">
            <Sliders className="h-3.5 w-3.5" />
            <span>General & Currency (INR)</span>
          </TabsTrigger>
          <TabsTrigger value="appearance" className="gap-1.5">
            <Sun className="h-3.5 w-3.5" />
            <span>Appearance</span>
          </TabsTrigger>
          <TabsTrigger value="notifications" className="gap-1.5">
            <Bell className="h-3.5 w-3.5" />
            <span>Notifications</span>
          </TabsTrigger>
          <TabsTrigger value="database" className="gap-1.5">
            <Database className="h-3.5 w-3.5" />
            <span>Database Records</span>
          </TabsTrigger>
          <TabsTrigger value="azure-backend" className="gap-1.5">
            <Server className="h-3.5 w-3.5" />
            <span>Azure Backend</span>
          </TabsTrigger>
        </TabsList>

        {/* 1. GENERAL & CURRENCY */}
        <TabsContent value="general">
          <Card>
            <CardHeader>
              <CardTitle>General Workspace & INR Currency Standardization</CardTitle>
              <CardDescription>
                Default organization name, Indian Rupee (INR) settlement standard, and explicit reference FX conversion rates.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5 max-w-2xl">
              <div className="space-y-1.5">
                <Label htmlFor="set-ws-name">Workspace / Network Name</Label>
                <Input
                  id="set-ws-name"
                  value={draft.workspaceName}
                  onChange={(e) =>
                    setDraft({ ...draft, workspaceName: e.target.value })
                  }
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="set-curr">Default Settlement & Reporting Currency</Label>
                  <ThemedSelect
                    id="set-curr"
                    ariaLabel="Default Settlement Currency"
                    value={draft.defaultCurrency}
                    onValueChange={(val) =>
                      setDraft({
                        ...draft,
                        defaultCurrency: val as SupportedCurrency,
                      })
                    }
                    options={SETTLEMENT_CURRENCY_OPTIONS}
                    searchable={false}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="set-attr-win">Default Attribution Window (Days)</Label>
                  <Input
                    id="set-attr-win"
                    type="number"
                    value={draft.defaultAttributionWindow}
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        defaultAttributionWindow: Number(e.target.value),
                      })
                    }
                  />
                </div>
              </div>

              {/* Reference FX Conversion Table to INR */}
              <div className="rounded-[22px] border border-[#EDE8E0] bg-[#FAF7F2] p-4 space-y-3 dark:border-neutral-800 dark:bg-[#14100E]">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#111111] dark:text-white">
                  <IndianRupee className="h-3.5 w-3.5 text-[#E03609] dark:text-[#FB7A24]" />
                  <span>Reference Exchange Rates to INR (₹)</span>
                </div>
                <p className="text-[11px] text-[#71717A] dark:text-neutral-400">
                  Foreign-denominated campaign contracts and conversion records are converted to INR using these explicit rates rather than relabeling symbols.
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {(['USD', 'EUR', 'GBP'] as const).map((curr) => (
                    <div key={curr} className="space-y-1">
                      <Label htmlFor={`fx-rate-${curr}`} className="text-[11px]">
                        1 {curr} in INR (₹)
                      </Label>
                      <Input
                        id={`fx-rate-${curr}`}
                        type="number"
                        step="0.25"
                        value={draft.exchangeRates[curr]}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            exchangeRates: {
                              ...draft.exchangeRates,
                              [curr]: Number(e.target.value) || 1,
                            },
                          })
                        }
                        className="h-8 font-mono text-xs tabular-nums"
                      />
                    </div>
                  ))}
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* 2. APPEARANCE */}
        <TabsContent value="appearance">
          <Card>
            <CardHeader>
              <CardTitle>Appearance & Interface Density</CardTitle>
              <CardDescription>
                Switch between CrosX Dark Mode and Light Mode or adjust data table row spacing.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6 max-w-2xl">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <MotionActionButton
                  type="button"
                  motionPreset="subtle"
                  onClick={() => setTheme('dark')}
                  className={cn(
                    'flex flex-col justify-between rounded-[22px] border p-4 text-left transition-colors cursor-pointer',
                    resolvedTheme === 'dark'
                      ? 'border-[#E03609] bg-[#FFF3EC]/50 dark:border-[#E03609] dark:bg-[#E03609]/15'
                      : 'border-[#E6E0D6] bg-[#FAF8F5] dark:border-neutral-800 dark:bg-neutral-900/40'
                  )}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 font-semibold text-sm text-[#111111] dark:text-white">
                      <Moon className="h-4 w-4 text-[#E03609]" />
                      <span>CrosX Dark Mode</span>
                    </div>
                    {resolvedTheme === 'dark' && (
                      <Check className="h-4 w-4 text-[#E03609]" />
                    )}
                  </div>
                  <p className="mt-2 text-xs text-[#71717A] dark:text-neutral-400">
                    Deep obsidian canvas (#0D0908) with crimson-vermilion highlights for extended AdOps monitoring.
                  </p>
                </MotionActionButton>

                <MotionActionButton
                  type="button"
                  motionPreset="subtle"
                  onClick={() => setTheme('light')}
                  className={cn(
                    'flex flex-col justify-between rounded-[22px] border p-4 text-left transition-colors cursor-pointer',
                    resolvedTheme === 'light'
                      ? 'border-[#E03609] bg-[#FFF3EC]/70 dark:border-[#E03609]'
                      : 'border-[#E6E0D6] bg-[#FAF8F5] dark:border-neutral-800 dark:bg-neutral-900/40'
                  )}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 font-semibold text-sm text-[#111111] dark:text-white">
                      <Sun className="h-4 w-4 text-[#E03609]" />
                      <span>CrosX Light Mode</span>
                    </div>
                    {resolvedTheme === 'light' && (
                      <Check className="h-4 w-4 text-[#E03609]" />
                    )}
                  </div>
                  <p className="mt-2 text-xs text-[#71717A] dark:text-neutral-400">
                    Warm cream canvas (#F5F1EC) with crisp white Bento cards and Geist split-contrast typography.
                  </p>
                </MotionActionButton>
              </div>

              <div className="flex items-center justify-between rounded-[20px] border border-[#EDE8E0] bg-[#FAF7F2] p-4 dark:border-neutral-800 dark:bg-neutral-900/50">
                <div>
                  <div className="text-xs font-semibold text-[#111111] dark:text-white">
                    Compact Data Grid Density
                  </div>
                  <div className="text-[11px] text-[#71717A] dark:text-neutral-400">
                    Reduce vertical row padding across All Campaigns and Reports tables
                  </div>
                </div>
                <Switch
                  aria-label="Compact Data Grid Density"
                  checked={draft.compactTableDensity}
                  onCheckedChange={(val) => {
                    setDraft({ ...draft, compactTableDensity: val });
                    updateSettings({ compactTableDensity: val });
                  }}
                />
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* 3. NOTIFICATIONS */}
        <TabsContent value="notifications">
          <Card>
            <CardHeader>
              <CardTitle>Alerting & Operational Notifications</CardTitle>
              <CardDescription>
                Configure automated alerts for daily cap exhaustion and S2S postback failures.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4 max-w-2xl">
              <div className="flex items-center justify-between rounded-[20px] border border-[#EDE8E0] bg-[#FAF7F2] p-4 dark:border-neutral-800 dark:bg-neutral-900/50">
                <div>
                  <div className="text-xs font-semibold text-[#111111] dark:text-white">
                    Slack Ops Channel Webhook Alerts
                  </div>
                  <div className="text-[11px] text-[#71717A] dark:text-neutral-400">
                    Dispatch instant alerts when partner S2S endpoints return 5xx errors
                  </div>
                </div>
                <Switch
                  aria-label="Slack Ops Channel Webhook Alerts"
                  checked={draft.slackWebhookAlerts}
                  onCheckedChange={(val) =>
                    setDraft({ ...draft, slackWebhookAlerts: val })
                  }
                />
              </div>

              <div className="flex items-center justify-between rounded-[20px] border border-[#EDE8E0] bg-[#FAF7F2] p-4 dark:border-neutral-800 dark:bg-neutral-900/50">
                <div>
                  <div className="text-xs font-semibold text-[#111111] dark:text-white">
                    Daily Executive Reconciliation Digest (INR)
                  </div>
                  <div className="text-[11px] text-[#71717A] dark:text-neutral-400">
                    Send 06:00 IST summary of gross INR revenue, partner payouts, and chargebacks
                  </div>
                </div>
                <Switch
                  aria-label="Daily Executive Reconciliation Digest"
                  checked={draft.dailyDigestEmail}
                  onCheckedChange={(val) =>
                    setDraft({ ...draft, dailyDigestEmail: val })
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="set-cap-alert">
                  Daily Cap Warning Threshold (%)
                </Label>
                <Input
                  id="set-cap-alert"
                  type="number"
                  min={50}
                  max={100}
                  value={draft.capThresholdAlertPercent}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      capThresholdAlertPercent: Number(e.target.value),
                    })
                  }
                />
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* 4. CLEAR DATABASE RECORDS */}
        <TabsContent value="database">
          <Card className="border-rose-500/20">
            <CardHeader>
              <div className="flex items-center gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400">
                  <Database className="h-4.5 w-4.5" />
                </div>
                <div>
                  <CardTitle>Clear Your Database Records</CardTitle>
                  <CardDescription>
                    Select one or more operational data categories from the dropdown to permanently clear all stored database records for those modules.
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-5 max-w-2xl">
              <div className="rounded-2xl border border-amber-300/60 bg-amber-50/75 p-4 text-xs text-amber-950 dark:border-amber-500/25 dark:bg-amber-950/30 dark:text-amber-100 flex items-start gap-2.5">
                <ShieldAlert className="h-4 w-4 text-amber-700 dark:text-amber-300 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-semibold">
                    Super Admin Permanent Deletion Control
                  </div>
                  <p className="leading-relaxed opacity-90">
                    Clearing records deletes rows directly from your live database and immediately recalculates all dashboard KPIs. Your admin login credentials and campaign configurations remain safe.
                  </p>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <Label>Select Database Categories to Clear</Label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedClearCategories(
                          DATABASE_CLEAR_OPTIONS.map((o) => o.id)
                        )
                      }
                      className="text-[11px] font-semibold text-[#D92D10] hover:underline dark:text-[#FB7A24] cursor-pointer"
                    >
                      Select All
                    </button>
                    {selectedClearCategories.length > 0 && (
                      <>
                        <span className="text-slate-300 dark:text-slate-700">·</span>
                        <button
                          type="button"
                          onClick={() => setSelectedClearCategories([])}
                          className="text-[11px] font-semibold text-slate-500 hover:underline dark:text-slate-400 cursor-pointer"
                        >
                          Clear Selection
                        </button>
                      </>
                    )}
                  </div>
                </div>

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      data-testid="clear-db-category-dropdown"
                      className="w-full justify-between h-12 rounded-2xl px-4 text-sm font-medium border border-black/[0.08] bg-[#FAF8F5] hover:bg-white dark:border-white/[0.12] dark:bg-[#1B1512]"
                    >
                      <span className="truncate">
                        {selectedClearCategories.length === 0
                          ? 'Choose categories (Postback, Submission, Conversion, Authentication, Payment & Revenue)...'
                          : `${selectedClearCategories.length} selected: ${DATABASE_CLEAR_OPTIONS.filter(
                              (o) => selectedClearCategories.includes(o.id)
                            )
                              .map((o) => o.label)
                              .join(', ')}`}
                      </span>
                      <ChevronDown className="h-4 w-4 text-slate-500 shrink-0 ml-2" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="start"
                    className="w-[var(--radix-dropdown-menu-trigger-width)] min-w-[280px] max-w-[92vw]"
                  >
                    {DATABASE_CLEAR_OPTIONS.map((opt) => (
                      <DropdownMenuCheckboxItem
                        key={opt.id}
                        checked={selectedClearCategories.includes(opt.id)}
                        onSelect={(e) => e.preventDefault()}
                        onCheckedChange={() => toggleClearCategory(opt.id)}
                        className="py-2.5 pr-3"
                      >
                        <div className="flex w-full items-center justify-between gap-2">
                          <span className="font-semibold">{opt.label}</span>
                          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                            {categoryRecordCounts[opt.id]} rec
                          </span>
                        </div>
                      </DropdownMenuCheckboxItem>
                    ))}
                    <DropdownMenuSeparator />
                    <div className="flex items-center justify-between px-2.5 py-1.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() =>
                          setSelectedClearCategories(
                            DATABASE_CLEAR_OPTIONS.map((o) => o.id)
                          )
                        }
                        className="font-semibold text-[#D92D10] hover:underline cursor-pointer"
                      >
                        Select all 5
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedClearCategories([])}
                        className="font-medium text-slate-500 hover:underline cursor-pointer"
                      >
                        Reset
                      </button>
                    </div>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              {/* Selected Scope Breakdown */}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {DATABASE_CLEAR_OPTIONS.map((opt) => {
                  const isSelected = selectedClearCategories.includes(opt.id);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => toggleClearCategory(opt.id)}
                      className={cn(
                        'rounded-2xl border p-3.5 text-left transition-all cursor-pointer',
                        isSelected
                          ? 'border-rose-500/60 bg-rose-500/[0.06] dark:border-rose-500/50 dark:bg-rose-500/10'
                          : 'border-[#EDE8E0] bg-[#FAF7F2] hover:border-slate-300 dark:border-neutral-800 dark:bg-neutral-900/50'
                      )}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[#111111] dark:text-white">
                          {opt.label}
                        </span>
                        <span
                          className={cn(
                            'rounded-full px-2 py-0.5 font-mono text-[10px] font-bold tabular-nums',
                            isSelected
                              ? 'bg-rose-600 text-white'
                              : 'bg-white text-slate-600 border border-black/[0.06] dark:bg-neutral-800 dark:text-neutral-300'
                          )}
                        >
                          {categoryRecordCounts[opt.id]}
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-[#71717A] dark:text-neutral-400">
                        {opt.description}
                      </p>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-black/[0.06] dark:border-white/[0.08]">
                <div className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                  <AlertTriangle className="h-3.5 w-3.5 text-rose-500" />
                  <span>
                    {selectedClearCategories.length === 0
                      ? 'Select at least one option to enable deletion.'
                      : `Ready to clear ${selectedClearCategories.length} selected database group(s).`}
                  </span>
                </div>
                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  data-testid="clear-db-records-btn"
                  disabled={selectedClearCategories.length === 0 || isClearingDb}
                  onClick={() => setConfirmClearOpen(true)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>
                    {isClearingDb
                      ? 'Clearing Database...'
                      : 'Clear Selected Database Records'}
                  </span>
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* 5. SEPARATED AZURE BACKEND EXPORT */}
        <TabsContent value="azure-backend">
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E03609]/10 text-[#E03609] dark:text-[#FB7A24]">
                  <Server className="h-4.5 w-4.5" />
                </div>
                <div>
                  <CardTitle>Separated Node.js Backend (Azure VM Bundle)</CardTitle>
                  <CardDescription>
                    Download a standalone backend-only ZIP containing all existing API routes, Global Postback engine, authentication, and Azure VM scripts—with zero frontend UI or live secrets bundled.
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-5 max-w-2xl">
              <div className="rounded-2xl border border-[#EDE8E0] bg-[#FAF7F2] p-4 space-y-2.5 text-xs dark:border-neutral-800 dark:bg-[#14100E]">
                <div className="font-semibold text-[#111111] dark:text-white flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  <span>Zero-Interruption Existing Route & Postback Compatibility</span>
                </div>
                <p className="leading-relaxed text-[#71717A] dark:text-neutral-400">
                  Every existing endpoint—including <code className="font-mono text-[#111111] dark:text-neutral-200">/api/tracking/engine</code>, <code className="font-mono text-[#111111] dark:text-neutral-200">/api/tracker/context</code>, <code className="font-mono text-[#111111] dark:text-neutral-200">/api/auth</code>, <code className="font-mono text-[#111111] dark:text-neutral-200">/api/backend/state</code>, <code className="font-mono text-[#111111] dark:text-neutral-200">/api/v1/*</code>, and outbound webhooks—stays identical so running campaigns continue without disruption.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 text-xs">
                <div className="rounded-2xl border border-[#EDE8E0] bg-white p-3.5 dark:border-neutral-800 dark:bg-neutral-900/50">
                  <div className="font-semibold text-[#111111] dark:text-white">
                    Included on Azure VM ZIP
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#71717A] dark:text-neutral-400">
                    Standalone Node HTTP server, all 10 existing API routes, encryption/RBAC modules, PM2 ecosystem config, Nginx proxy template, and <code className="font-mono">deploy-azure-vm.sh</code>.
                  </p>
                </div>
                <div className="rounded-2xl border border-[#EDE8E0] bg-white p-3.5 dark:border-neutral-800 dark:bg-neutral-900/50">
                  <div className="font-semibold text-[#111111] dark:text-white">
                    Switchover Environment Variables
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#71717A] dark:text-neutral-400">
                    Set <code className="font-mono">BACKEND_API_URL</code> and <code className="font-mono">BACKEND_INTERNAL_PROXY_SECRET</code> on this frontend to forward traffic cleanly to your Azure VM.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-black/[0.06] dark:border-white/[0.08]">
                <span className="text-xs text-[#71717A] dark:text-neutral-400">
                  Super Admin authorization verified server-side. Uses clean <code className="font-mono">.env.example</code> template without exporting live secrets.
                </span>
                <Button
                  type="button"
                  size="sm"
                  data-testid="download-azure-backend-zip-btn"
                  disabled={isExportingBackend}
                  onClick={handleDownloadAzureBackendZip}
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>
                    {isExportingBackend
                      ? 'Building Backend ZIP...'
                      : 'Download Backend-Only ZIP'}
                  </span>
                </Button>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <ConfirmActionDialog
        open={confirmClearOpen}
        onOpenChange={setConfirmClearOpen}
        variant="danger"
        title={`Clear ${selectedClearCategories.length} Database Categor${selectedClearCategories.length === 1 ? 'y' : 'ies'}?`}
        description="All stored database records inside the selected categories will be permanently deleted and cannot be undone. Your admin login account and campaigns will remain preserved."
        itemSummary={DATABASE_CLEAR_OPTIONS.filter((o) =>
          selectedClearCategories.includes(o.id)
        )
          .map((o) => `${o.label} (${categoryRecordCounts[o.id]})`)
          .join(' · ')}
        confirmLabel={isClearingDb ? 'Clearing...' : 'Yes, Clear Selected Records'}
        onConfirm={handleConfirmDatabaseClear}
      />
    </div>
  );
}
