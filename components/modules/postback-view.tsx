'use client';

import React, { useState, useMemo, useEffect } from 'react';
import type { ColumnDef } from '@tanstack/react-table';
import {
  Globe,
  ShieldCheck,
  Save,
  Plus,
  Trash2,
  CheckCircle2,
  Power,
  Send,
  Copy,
  AlertTriangle,
} from 'lucide-react';
import { useCrosXStore } from '@/lib/store-context';
import {
  interpolatePostbackUrl,
  isValidIPv4OrCIDR,
  formatINR,
  type TrackingMethod,
  type UnifiedPostbackEvaluationResult,
} from '@/lib/crosx-logic';
import type { IpWhitelistRecord } from '@/lib/mock-data';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { ThemedSelect } from '@/components/ui/themed-select';
import { Switch } from '@/components/ui/controls';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { DataTable } from '@/components/shared/data-table';
import { StatusIndicator } from '@/components/shared/status-indicator';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

interface PostbackViewProps {
  subSection: 'global' | 'ip';
}

const TRACKING_METHOD_OPTIONS: { label: string; value: TrackingMethod }[] = [
  { label: 'S2S (Server-to-Server)', value: 'S2S' },
  { label: 'GET (Query String)', value: 'GET' },
  { label: 'Browser Pixel', value: 'Browser Pixel' },
  { label: 'CRM Webhook', value: 'CRM' },
  { label: 'Offer Code', value: 'Offer Code' },
];

const TEST_MODE_OPTIONS = [
  { label: 'Test Simulation Mode (No Payout / No Ledger Write)', value: 'simulation' },
  { label: 'Production Ingestion Mode (Record Verified Conversion)', value: 'production' },
];

const IP_ENV_OPTIONS = [
  { label: 'Production', value: 'Production' },
  { label: 'Partner Relay', value: 'Partner Relay' },
  { label: 'Staging', value: 'Staging' },
];

const ACTIVE_POSTBACK_PARAMETERS = [
  {
    key: 'click_id',
    macro: '{c}',
    desc: 'User UPI ID (accepts click_id or c)',
  },
  {
    key: 'sub_id',
    macro: '{x}',
    desc: 'Referral UPI / ID (accepts sub_id, x, or sub1)',
  },
  {
    key: 'event',
    macro: '{event}',
    desc: 'Conversion Event Identifier (defaults to Payable Event)',
  },
  {
    key: 'payout',
    macro: '{payout}',
    desc: 'Advertiser Payout (auto-defaults to Campaign Payout if omitted)',
  },
  {
    key: 'ip',
    macro: '{ip}',
    desc: 'IPv4 or IPv6 address (auto-defaults to Click/Server IP if omitted)',
  },
  {
    key: 'timestamp',
    macro: '{timestamp}',
    desc: 'Event Timestamp (auto-defaults to Click & Conversion Time)',
  },
];

export function PostbackView({ subSection }: PostbackViewProps) {
  const {
    campaigns,
    postbackConfig,
    updatePostbackConfig,
    dispatchUnifiedPostback,
    ipWhitelist,
    addIpWhitelist,
    toggleIpStatus,
    deleteIpWhitelist,
    setActiveSection,
  } = useCrosXStore();

  const [configDraft, setConfigDraft] = useState(postbackConfig);

  useEffect(() => {
    setConfigDraft(postbackConfig);
  }, [postbackConfig]);

  // Live Postback Tester State
  const [testMethod, setTestMethod] = useState<TrackingMethod>('S2S');
  const [testMode, setTestMode] = useState<'simulation' | 'production'>('simulation');
  const [testOfferId, setTestOfferId] = useState('__auto__');
  const [testClickId, setTestClickId] = useState('');
  const [testPayout, setTestPayout] = useState('');
  const [testEvent, setTestEvent] = useState(
    campaigns[0]?.payableEventId ||
      campaigns[0]?.conversionEvents?.[0]?.identifier ||
      ''
  );
  const [testClientIp, setTestClientIp] = useState('');
  const [enforceIpCheck, setEnforceIpCheck] = useState(false);
  const [testResult, setTestResult] = useState<{
    resolvedUrl: string;
    latencyMs: number;
    evaluation: UnifiedPostbackEvaluationResult;
    ipAclReason?: string;
    confirmedSubmissionId?: string | null;
    qualifiedReferralId?: string | null;
  } | null>(null);

  // IP Whitelist Modal State
  const [addIpOpen, setAddIpOpen] = useState(false);
  const [newIpAddress, setNewIpAddress] = useState('');
  const [newIpDesc, setNewIpDesc] = useState('');
  const [newIpEnv, setNewIpEnv] =
    useState<IpWhitelistRecord['environment']>('Production');
  const [ipError, setIpError] = useState<string | null>(null);

  const selectedTestCampaign = useMemo(
    () => campaigns.find((c) => c.offerId === testOfferId) || campaigns[0] || null,
    [campaigns, testOfferId]
  );

  // Keep selected test campaign event in sync once campaigns hydrate
  useEffect(() => {
    if (!testEvent && campaigns[0]) {
      setTestEvent(
        campaigns[0].payableEventId ||
          campaigns[0].conversionEvents?.[0]?.identifier ||
          ''
      );
    }
  }, [campaigns, testEvent]);

  const offerSelectOptions = useMemo(
    () => [
      {
        label: 'Auto-Resolve from Click ID (Recommended · No offer_id)',
        value: '__auto__',
      },
      ...campaigns.map((c) => ({
        label: `${c.offerId} · ${c.name}`,
        value: c.offerId,
      })),
    ],
    [campaigns]
  );

  const campaignEventOptions = useMemo(() => {
    const events = selectedTestCampaign?.conversionEvents || [];
    const list = events.map((e) => ({
      label: `${e.name} (${e.identifier})`,
      value: e.identifier,
    }));
    if (!list.some((e) => e.value === 'rejected')) {
      list.push({ label: 'Rejected / Chargeback (rejected)', value: 'rejected' });
    }
    return list;
  }, [selectedTestCampaign]);

  const liveGlobalPostbackUrl = useMemo(() => {
    const base = (
      configDraft.canonicalIngestUrl ||
      'https://admin.as.crosx.in/api/tracking/engine'
    ).replace(/\?.*$/, '');
    return `${base}?click_id={c}&sub_id={x}&event={event}&payout={payout}&ip={ip}&timestamp={timestamp}`;
  }, [configDraft.canonicalIngestUrl]);

  const handleSaveGlobalPostback = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      new URL(configDraft.canonicalIngestUrl);
    } catch {
      toast.error('Enter a valid Postback Endpoint URL starting with https:// or http://.');
      return;
    }
    updatePostbackConfig({
      ...configDraft,
      url: liveGlobalPostbackUrl,
    });
    toast.success('Global Postback settings saved');
  };

  const handleRunTestPostback = async () => {
    if (!testClickId.trim()) {
      toast.error('Enter a Click ID (User UPI ID) to test.');
      return;
    }
    const resolvedEvent =
      testEvent.trim() ||
      selectedTestCampaign?.payableEventId ||
      selectedTestCampaign?.conversionEvents?.[0]?.identifier ||
      'approved';
    const parsedPayout =
      testPayout.trim() && Number.isFinite(Number(testPayout))
        ? Number(testPayout)
        : undefined;
    const cleanIp = testClientIp.trim() || undefined;
    const nowIso = new Date().toISOString();

    const effectiveOfferId =
      testOfferId && testOfferId !== '__auto__' ? testOfferId : undefined;

    const localEvaluation = dispatchUnifiedPostback({
      method: testMethod,
      mode: testMode,
      offerId: effectiveOfferId,
      clickId: testClickId.trim(),
      event: resolvedEvent,
      status: resolvedEvent === 'rejected' ? 'rejected' : 'approved',
      payout: parsedPayout,
      currency: 'INR',
      ip: cleanIp,
      timestamp: nowIso,
    });

    let evaluation = localEvaluation;
    let latency = 15;
    let ipAclReason = 'Verified via /api/tracking/engine';
    let confirmedSubmissionId: string | null = null;
    let qualifiedReferralId: string | null = null;

    try {
      const res = await fetch('/api/tracking/engine', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'postback',
          method: testMethod,
          mode: testMode,
          offerId: effectiveOfferId,
          clickId: testClickId.trim(),
          event: resolvedEvent,
          status: resolvedEvent === 'rejected' ? 'rejected' : 'approved',
          payout: parsedPayout,
          clientIp: cleanIp,
          enforceIpWhitelist: enforceIpCheck,
        }),
      });
      const serverData = await res.json();
      if (serverData?.evaluation) {
        evaluation = serverData.evaluation;
        latency = Number(serverData.latencyMs || latency);
        ipAclReason = serverData.ipAclCheck?.reason || ipAclReason;
        confirmedSubmissionId = serverData.confirmedSubmissionId || null;
        qualifiedReferralId = serverData.qualifiedReferralId || null;
      }
    } catch {
      // Fallback to local evaluation if offline
    }

    const resolved = interpolatePostbackUrl(liveGlobalPostbackUrl, {
      click_id: evaluation.normalizedEvent.clickId,
      c: evaluation.normalizedEvent.clickId,
      sub_id: evaluation.normalizedEvent.subId,
      x: evaluation.normalizedEvent.subId,
      payout: evaluation.normalizedEvent.advertiserPayoutInr,
      event: evaluation.normalizedEvent.event,
      ip: evaluation.normalizedEvent.resolvedClickIp,
      timestamp: evaluation.normalizedEvent.timestampUtc,
    });

    setTestResult({
      resolvedUrl: resolved,
      latencyMs: latency,
      evaluation,
      ipAclReason,
      confirmedSubmissionId,
      qualifiedReferralId,
    });

    if (evaluation.ok) {
      if (testMode === 'simulation') {
        toast.success(
          `Simulation HTTP 200 OK (${latency}ms) · Contractual: ${formatINR(evaluation.normalizedEvent.contractualPayoutInr)} (Simulation: ₹0)`
        );
      } else {
        toast.success(
          `Production Conversion Recorded · Credited ${formatINR(evaluation.payoutIssuedInr)}`
        );
      }
    } else {
      toast.error(
        evaluation.validationErrors[0] ||
          `Postback failed with HTTP ${evaluation.statusCode}`
      );
    }
  };

  const handleAddIpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setIpError(null);
    if (!isValidIPv4OrCIDR(newIpAddress)) {
      setIpError(
        'Enter a valid IPv4/IPv6 address (e.g. 52.89.214.238 or 2001:db8::1) or CIDR block (e.g. 185.220.101.0/24 or 2401:4900::/32).'
      );
      return;
    }
    if (!newIpDesc || newIpDesc.trim().length < 4) {
      setIpError('Provide a descriptive label for this IP or gateway.');
      return;
    }

    const added = addIpWhitelist({
      ipAddress: newIpAddress.trim(),
      description: newIpDesc.trim(),
      environment: newIpEnv,
      status: 'active',
    });

    toast.success(`Whitelisted ${added.ipAddress}`);
    setNewIpAddress('');
    setNewIpDesc('');
    setAddIpOpen(false);
  };

  const ipColumns = useMemo<ColumnDef<IpWhitelistRecord>[]>(
    () => [
      {
        accessorKey: 'ipAddress',
        header: 'IP Address / CIDR',
        cell: ({ row }) => (
          <span className="font-mono font-semibold text-slate-900 dark:text-white">
            {row.original.ipAddress}
          </span>
        ),
      },
      {
        accessorKey: 'description',
        header: 'Description',
        cell: ({ row }) => (
          <div>
            <div className="font-medium text-slate-800 dark:text-slate-200">
              {row.original.description}
            </div>
            <div className="text-[11px] text-slate-400">
              {row.original.id} · {row.original.environment}
            </div>
          </div>
        ),
      },
      {
        accessorKey: 'status',
        header: 'Status',
        cell: ({ row }) => <StatusIndicator status={row.original.status} />,
      },
      {
        accessorKey: 'addedDate',
        header: 'Added Date',
        cell: ({ row }) => (
          <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
            {row.original.addedDate}
          </span>
        ),
      },
      {
        id: 'actions',
        header: 'Actions',
        enableSorting: false,
        cell: ({ row }) => {
          const item = row.original;
          return (
            <div className="flex items-center gap-1.5">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  toggleIpStatus(item.id);
                  toast.success(
                    `${item.ipAddress} ${item.status === 'active' ? 'disabled' : 'activated'}`
                  );
                }}
                className="h-7 px-2.5 text-xs"
              >
                <Power className="h-3 w-3" />
                <span>{item.status === 'active' ? 'Disable' : 'Enable'}</span>
              </Button>
              <Button
                variant="ghost"
                size="icon"
                aria-label={`Remove ${item.ipAddress}`}
                onClick={() => {
                  deleteIpWhitelist(item.id);
                  toast.success(`Removed ${item.ipAddress} from whitelist`);
                }}
                className="h-7 w-7 text-red-600 hover:text-red-700 dark:text-red-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          );
        },
      },
    ],
    [toggleIpStatus, deleteIpWhitelist]
  );

  return (
    <div className="space-y-6">
      {/* Header + Sub-module Switcher */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            {subSection === 'global'
              ? 'Global S2S Postback'
              : 'Postback IP Whitelist'}
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {subSection === 'global'
              ? 'Copy your live S2S Postback URL for advertiser networks and test real conversions.'
              : 'Manage authorized advertiser server IPs and CIDR blocks allowed to fire S2S postbacks.'}
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-[#090D16]">
          <button
            type="button"
            onClick={() => setActiveSection('postback-global')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
              subSection === 'global'
                ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
            )}
          >
            <Globe className="h-3.5 w-3.5" />
            <span>Global Postback</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveSection('postback-ip')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
              subSection === 'ip'
                ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
            )}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>IP Whitelist ({ipWhitelist.length})</span>
          </button>
        </div>
      </div>

      {subSection === 'global' ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {/* Left 2 Columns: Single Working Global S2S Postback URL & Supported Macros */}
          <form
            onSubmit={handleSaveGlobalPostback}
            className="space-y-6 lg:col-span-2"
          >
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-3">
                <div>
                  <CardTitle>Your Global S2S Postback URL</CardTitle>
                  <CardDescription>
                    Paste this single URL into your advertiser or affiliate network postback settings.
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    {configDraft.enabled ? 'Active' : 'Paused'}
                  </span>
                  <Switch
                    aria-label="Enable Global Postback"
                    checked={configDraft.enabled}
                    onCheckedChange={(val) =>
                      setConfigDraft({ ...configDraft, enabled: val })
                    }
                  />
                </div>
              </CardHeader>

              <CardContent className="space-y-5">
                {/* Ready-to-Copy Global Postback URL */}
                <div className="rounded-xl border border-[#E03609]/25 bg-[#FFF3EC]/70 p-4 space-y-3 dark:bg-[#E03609]/10">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-slate-900 dark:text-white">
                        Ready-to-Use Advertiser Postback URL (All Methods · IPv4 &amp; IPv6 Supported)
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Auto-matches campaign from <code className="font-mono">click_id</code> / <code className="font-mono">c</code> (User UPI ID). If client omits <code className="font-mono">payout</code>, <code className="font-mono">ip</code>, or <code className="font-mono">timestamp</code>, CrosX automatically fills Campaign Payout, Click &amp; Conversion Timestamps, and IPv4/IPv6 Click/Server IP.
                      </div>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => {
                        navigator.clipboard?.writeText(liveGlobalPostbackUrl);
                        toast.success('Copied Global Postback URL');
                      }}
                      className="h-8 px-3 text-xs"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy Postback URL</span>
                    </Button>
                  </div>
                  <div className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 font-mono text-xs text-slate-800 break-all select-all dark:border-slate-800 dark:bg-[#090D16] dark:text-slate-200">
                    {liveGlobalPostbackUrl}
                  </div>
                </div>

                {/* Base Postback Domain / Endpoint */}
                <div className="space-y-1.5">
                  <Label htmlFor="pb-base-endpoint">
                    Postback Base Endpoint (Change domain if self-hosted)
                  </Label>
                  <Input
                    id="pb-base-endpoint"
                    value={configDraft.canonicalIngestUrl}
                    onChange={(e) =>
                      setConfigDraft({
                        ...configDraft,
                        canonicalIngestUrl: e.target.value,
                      })
                    }
                    placeholder="https://admin.as.crosx.in/api/tracking/engine"
                    className="font-mono text-xs"
                  />
                </div>

                {/* Working Query Parameters Reference */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Supported Postback Parameters (Click to Copy)
                    </div>
                    <span className="text-[11px] text-slate-400">
                      Only active parameters used by /api/tracking/engine
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {ACTIVE_POSTBACK_PARAMETERS.map((param) => (
                      <button
                        key={param.key}
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(`${param.key}=${param.macro}`);
                          toast.success(`Copied ${param.key}=${param.macro}`);
                        }}
                        className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50/60 px-3 py-2 text-left transition-colors hover:border-[#E03609]/40 hover:bg-white cursor-pointer dark:border-slate-800 dark:bg-[#090D16] dark:hover:bg-slate-900"
                      >
                        <div>
                          <div className="flex items-center gap-1.5 font-mono text-xs font-semibold text-slate-900 dark:text-white">
                            <span>{param.key}</span>
                            <span className="text-[#D92D10] dark:text-[#FB7A24]">
                              ={param.macro}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {param.desc}
                          </div>
                        </div>
                        <Copy className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-slate-200 pt-4 dark:border-slate-800">
                  <div className="flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>All Protocols Active (S2S, GET, Pixel, CRM) · IPv4 + IPv6 Native</span>
                  </div>
                  <Button type="submit" size="sm">
                    <Save className="h-3.5 w-3.5" />
                    <span>Save Settings</span>
                  </Button>
                </div>
              </CardContent>
            </Card>
          </form>

          {/* Right Column: Live Postback Tester */}
          <Card className="h-fit">
            <CardHeader className="pb-3">
              <CardTitle>Test Postback (Live)</CardTitle>
              <CardDescription>
                Fire a test request to /api/tracking/engine against your real campaigns.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="sim-mode">Execution Mode</Label>
                <ThemedSelect
                  id="sim-mode"
                  ariaLabel="Execution Mode"
                  value={testMode}
                  onValueChange={(val) =>
                    setTestMode(val as 'simulation' | 'production')
                  }
                  options={TEST_MODE_OPTIONS}
                  searchable={false}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="sim-method">Protocol</Label>
                <ThemedSelect
                  id="sim-method"
                  ariaLabel="Protocol"
                  value={testMethod}
                  onValueChange={(val) => setTestMethod(val as TrackingMethod)}
                  options={TRACKING_METHOD_OPTIONS}
                  searchable={false}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="sim-offer">Campaign Resolution (Optional Override)</Label>
                {campaigns.length > 0 ? (
                  <ThemedSelect
                    id="sim-offer"
                    ariaLabel="Campaign Resolution"
                    value={testOfferId}
                    onValueChange={(val) => {
                      setTestOfferId(val);
                      const matched = campaigns.find((c) => c.offerId === val);
                      if (matched) {
                        setTestEvent(
                          matched.payableEventId ||
                            matched.conversionEvents?.[0]?.identifier ||
                            ''
                        );
                      }
                    }}
                    options={offerSelectOptions}
                    searchable={false}
                  />
                ) : (
                  <div className="rounded-lg border border-dashed border-slate-300 px-3 py-2 text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
                    No campaigns created yet. Create a campaign first.
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="test-click-id">Click ID / User UPI ({'{c}'})</Label>
                  <Input
                    id="test-click-id"
                    placeholder="user@okaxis"
                    value={testClickId}
                    onChange={(e) => setTestClickId(e.target.value)}
                    className="font-mono text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="test-client-ip">Client IP ({'{ip}'} · Optional)</Label>
                  <Input
                    id="test-client-ip"
                    placeholder="Auto (IPv4 or IPv6)"
                    value={testClientIp}
                    onChange={(e) => setTestClientIp(e.target.value)}
                    className="font-mono text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="test-payout">Payout INR (Optional)</Label>
                  <Input
                    id="test-payout"
                    placeholder="Auto (Campaign Payout)"
                    value={testPayout}
                    onChange={(e) => setTestPayout(e.target.value)}
                    className="font-mono text-xs tabular-nums"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="test-event">Event ({'{event}'})</Label>
                  {campaignEventOptions.length > 0 ? (
                    <ThemedSelect
                      id="test-event"
                      ariaLabel="Conversion Event"
                      value={testEvent}
                      onValueChange={setTestEvent}
                      options={campaignEventOptions}
                      searchable={false}
                    />
                  ) : (
                    <Input
                      id="test-event"
                      placeholder="trade_complete"
                      value={testEvent}
                      onChange={(e) => setTestEvent(e.target.value)}
                      className="font-mono text-xs"
                    />
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs dark:border-slate-800 dark:bg-[#090D16]">
                <div>
                  <div className="font-semibold text-slate-900 dark:text-white">
                    Enforce IP Whitelist Check
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Test against your active IP Whitelist rules
                  </div>
                </div>
                <Switch
                  aria-label="Enforce IP Whitelist Check"
                  checked={enforceIpCheck}
                  onCheckedChange={setEnforceIpCheck}
                />
              </div>

              <Button
                type="button"
                onClick={handleRunTestPostback}
                className="w-full"
              >
                <Send className="h-3.5 w-3.5" />
                <span>
                  {testMode === 'simulation'
                    ? 'Run Simulation Test'
                    : 'Fire Production Postback'}
                </span>
              </Button>

              {testResult && (
                <div className="space-y-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs dark:border-slate-800 dark:bg-[#090D16]">
                  <div className="flex items-center justify-between">
                    <span
                      className={cn(
                        'font-mono font-semibold',
                        testResult.evaluation.ok
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-red-600 dark:text-red-400'
                      )}
                    >
                      HTTP {testResult.evaluation.statusCode}{' '}
                      {testResult.evaluation.ok ? 'OK' : 'REJECTED'}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      {testResult.latencyMs}ms · {testResult.evaluation.mode.toUpperCase()}
                    </span>
                  </div>

                  {!testResult.evaluation.ok && (
                    <div className="rounded border border-red-500/30 bg-red-500/10 p-2 text-[11px] text-red-600 dark:text-red-400 space-y-1">
                      {testResult.evaluation.validationErrors.map((err, i) => (
                        <div key={i} className="flex items-start gap-1.5">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                          <span>{err}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {(testResult.confirmedSubmissionId || testResult.qualifiedReferralId) && (
                    <div className="rounded border border-emerald-500/30 bg-emerald-500/10 p-2 text-[11px] text-emerald-700 dark:text-emerald-300">
                      {testResult.confirmedSubmissionId && (
                        <div>Confirmed Submission: {testResult.confirmedSubmissionId}</div>
                      )}
                      {testResult.qualifiedReferralId && (
                        <div>Qualified Referral: {testResult.qualifiedReferralId}</div>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2 rounded border border-slate-200 bg-white p-2 dark:border-slate-800 dark:bg-[#0F1623]">
                    <div>
                      <div className="text-[10px] text-slate-400">PAYOUT ISSUED</div>
                      <div className="font-mono font-bold text-slate-900 dark:text-white">
                        {formatINR(testResult.evaluation.payoutIssuedInr)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400">EVENT</div>
                      <div className="font-mono font-semibold text-slate-800 dark:text-slate-200 truncate">
                        {testResult.evaluation.normalizedEvent.event}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="text-[10px] font-semibold text-slate-400">
                      RESOLVED POSTBACK URL
                    </div>
                    <div className="font-mono text-[11px] text-slate-700 break-all dark:text-slate-300">
                      {testResult.resolvedUrl}
                    </div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex justify-end">
            <Button size="sm" onClick={() => setAddIpOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              <span>Whitelist IP / CIDR</span>
            </Button>
          </div>

          <DataTable
            data={ipWhitelist as unknown as Record<string, unknown>[]}
            columns={
              ipColumns as unknown as ColumnDef<Record<string, unknown>, unknown>[]
            }
            searchPlaceholder="Search IP address, CIDR, or gateway description..."
            searchKeys={['ipAddress', 'description', 'environment', 'id']}
            dateKey="addedDate"
            exportFilename="crosx-ip-whitelist.csv"
            facets={[
              {
                key: 'status',
                label: 'Status',
                options: [
                  { label: 'Active', value: 'active' },
                  { label: 'Disabled', value: 'disabled' },
                ],
              },
              {
                key: 'environment',
                label: 'Environment',
                options: [
                  { label: 'Production', value: 'Production' },
                  { label: 'Partner Relay', value: 'Partner Relay' },
                  { label: 'Staging', value: 'Staging' },
                ],
              },
            ]}
          />

          <Dialog open={addIpOpen} onOpenChange={setAddIpOpen}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Add IP Address to Whitelist</DialogTitle>
                <DialogDescription>
                  Only whitelisted IPv4 or IPv6 addresses and CIDR blocks are permitted to fire postbacks when IP enforcement is enabled.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleAddIpSubmit} className="space-y-4">
                {ipError && (
                  <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-2.5 text-xs text-red-600 dark:text-red-400">
                    {ipError}
                  </div>
                )}
                <div className="space-y-1.5">
                  <Label htmlFor="new-ip-addr">IPv4 / IPv6 Address or CIDR Block</Label>
                  <Input
                    id="new-ip-addr"
                    placeholder="e.g. 198.51.100.42, 10.24.0.0/16, 2001:db8::1 or 2401:4900::/32"
                    value={newIpAddress}
                    onChange={(e) => setNewIpAddress(e.target.value)}
                    className="font-mono"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="new-ip-env">Environment</Label>
                  <ThemedSelect
                    id="new-ip-env"
                    ariaLabel="Gateway Environment"
                    value={newIpEnv}
                    onValueChange={(val) =>
                      setNewIpEnv(val as IpWhitelistRecord['environment'])
                    }
                    options={IP_ENV_OPTIONS}
                    searchable={false}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="new-ip-desc">Gateway Description</Label>
                  <Input
                    id="new-ip-desc"
                    placeholder="e.g. Advertiser Server Webhook IP"
                    value={newIpDesc}
                    onChange={(e) => setNewIpDesc(e.target.value)}
                  />
                </div>
                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setAddIpOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit" size="sm">
                    Add to Whitelist
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      )}
    </div>
  );
}
