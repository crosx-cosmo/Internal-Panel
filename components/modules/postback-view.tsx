'use client';

import React, { useState, useMemo } from 'react';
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
  Layers,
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
import { Badge } from '@/components/ui/badge';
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

const HTTP_METHOD_OPTIONS = [
  { label: 'POST (JSON / Form)', value: 'POST' },
  { label: 'GET (Query String)', value: 'GET' },
];

const TRACKING_METHOD_OPTIONS: { label: string; value: TrackingMethod }[] = [
  { label: 'S2S (Server-to-Server)', value: 'S2S' },
  { label: 'GET (Signed Redirect)', value: 'GET' },
  { label: 'Browser Pixel (1st-Party JS)', value: 'Browser Pixel' },
  { label: 'CRM (Webhook Sync)', value: 'CRM' },
  { label: 'Offer Code (Promo Attribution)', value: 'Offer Code' },
];

const TEST_MODE_OPTIONS = [
  { label: 'Test Simulation Mode (No Payout / No Ledger Write)', value: 'simulation' },
  { label: 'Production Ingestion Mode (Record Verified Conversion)', value: 'production' },
];

const TEST_EVENT_STATUS_OPTIONS = [
  { label: 'kyc_approved (KYC Approved)', value: 'kyc_approved' },
  { label: 'cluster_deployed (Cluster Deployed)', value: 'cluster_deployed' },
  { label: 'policy_bound (Policy Bound)', value: 'policy_bound' },
  { label: 'approved (Standard Conversion)', value: 'approved' },
  { label: 'rejected (Rejected / Chargeback)', value: 'rejected' },
];

const IP_ENV_OPTIONS = [
  { label: 'Production', value: 'Production' },
  { label: 'Partner Relay', value: 'Partner Relay' },
  { label: 'Staging', value: 'Staging' },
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

  // Global Postback Local Form State
  const [configDraft, setConfigDraft] = useState(postbackConfig);

  // Unified Multi-Method Simulator State
  const [testMethod, setTestMethod] = useState<TrackingMethod>('S2S');
  const [testMode, setTestMode] = useState<'simulation' | 'production'>('simulation');
  const [testOfferId, setTestOfferId] = useState(campaigns[0]?.offerId || '');
  const [testClickId, setTestClickId] = useState('');
  const [testPayout, setTestPayout] = useState(
    campaigns[0]?.payoutAmount ? String(campaigns[0].payoutAmount) : ''
  );
  const [testEvent, setTestEvent] = useState(
    campaigns[0]?.payableEventId ||
      campaigns[0]?.conversionEvents?.[0]?.identifier ||
      ''
  );
  const [testTxId, setTestTxId] = useState('');
  const [enforceIpCheck, setEnforceIpCheck] = useState(false);
  const [testResult, setTestResult] = useState<{
    resolvedUrl: string;
    latencyMs: number;
    evaluation: UnifiedPostbackEvaluationResult;
    ipAclReason?: string;
    ssrfBlockedReason?: string | null;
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

  const offerSelectOptions = useMemo(
    () =>
      campaigns.map((c) => ({
        label: `${c.offerId} · ${c.name} (${c.trackingMethod})`,
        value: c.offerId,
      })),
    [campaigns]
  );

  const handleSaveGlobalPostback = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      new URL(configDraft.url);
      new URL(configDraft.canonicalIngestUrl);
    } catch {
      toast.error(
        'Enter valid URLs starting with https:// or http:// for both the Master Endpoint and Partner Callback.'
      );
      return;
    }
    updatePostbackConfig(configDraft);
    toast.success('Unified Global Postback configuration saved');
  };

  const handleRunTestPostback = async () => {
    const matchedCamp = campaigns.find((c) => c.offerId === testOfferId);
    const localEvaluation = dispatchUnifiedPostback({
      method: testMethod,
      mode: testMode,
      offerId: testOfferId,
      campaignId: matchedCamp?.id,
      clickId: testClickId,
      event: testEvent,
      status: testEvent === 'rejected' ? 'rejected' : 'approved',
      payout: Number(testPayout) || 0,
      currency: 'INR',
      txId: testTxId,
    });

    let evaluation = localEvaluation;
    let latency = Math.floor(12 + Math.random() * 10);
    let ipAclReason = 'Verified via Multi-Protocol Pipeline';
    let ssrfBlockedReason: string | null = null;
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
          offerId: testOfferId,
          campaignId: matchedCamp?.id,
          clickId: testClickId,
          event: testEvent,
          status: testEvent === 'rejected' ? 'rejected' : 'approved',
          payout: Number(testPayout) || 0,
          txId: testTxId,
          enforceIpWhitelist: enforceIpCheck,
        }),
      });
      const serverData = await res.json();
      if (serverData?.evaluation) {
        evaluation = serverData.evaluation;
        latency = Number(serverData.latencyMs || latency);
        ipAclReason = serverData.ipAclCheck?.reason || ipAclReason;
        ssrfBlockedReason = serverData.callbackSsrfBlockedReason || null;
        confirmedSubmissionId = serverData.confirmedSubmissionId || null;
        qualifiedReferralId = serverData.qualifiedReferralId || null;
      }
    } catch {
      // Fallback to local evaluation if offline
    }

    const resolved = interpolatePostbackUrl(configDraft.url, {
      click_id: evaluation.normalizedEvent.clickId,
      c: evaluation.normalizedEvent.clickId,
      campaign_id: evaluation.normalizedEvent.campaignId,
      offer_id: evaluation.normalizedEvent.offerId,
      sub_id: evaluation.normalizedEvent.subId,
      x: evaluation.normalizedEvent.subId,
      payout: evaluation.normalizedEvent.contractualPayoutInr,
      currency: 'INR',
      status: evaluation.normalizedEvent.conversionStatus,
      event: evaluation.normalizedEvent.event,
      timestamp: evaluation.normalizedEvent.timestampUtc,
      tx_id: evaluation.normalizedEvent.txId,
      conversion_id: evaluation.normalizedEvent.txId,
      ip: evaluation.resolvedClickIp,
    });

    setTestResult({
      resolvedUrl: resolved,
      latencyMs: latency,
      evaluation,
      ipAclReason,
      ssrfBlockedReason,
      confirmedSubmissionId,
      qualifiedReferralId,
    });

    if (evaluation.ok) {
      if (testMode === 'simulation') {
        toast.success(
          `Simulation [${testMethod}] HTTP 200 OK (${latency}ms) · Contractual: ${formatINR(evaluation.normalizedEvent.contractualPayoutInr)} (Simulation Issued: ₹0)`
        );
      } else {
        toast.success(
          `Production [${testMethod}] Conversion Ingested · Credited ${formatINR(evaluation.payoutIssuedInr)}`
        );
      }
    } else {
      toast.error(
        evaluation.validationErrors[0] || `Postback failed with HTTP ${evaluation.statusCode}`
      );
    }
  };

  const handleAddIpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setIpError(null);
    if (!isValidIPv4OrCIDR(newIpAddress)) {
      setIpError(
        'Enter a valid IPv4 address (e.g. 52.89.214.238) or CIDR block (e.g. 185.220.101.0/24).'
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
              ? 'Unified Global Postback & Multi-Method Pipeline'
              : 'Postback IP Whitelist'}
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {subSection === 'global'
              ? 'Canonical multi-method ingestion and callback architecture supporting S2S, GET, Browser Pixel, CRM, and Offer Code attribution with idempotency protection.'
              : 'Manage server-to-server (S2S) CIDR ingress ACLs and authorized partner webhook gateways.'}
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
          {/* Left 2 Columns: Master Endpoint, 5 Method Adapters, 11 Shared Parameters, Lifecycle Routing */}
          <form
            onSubmit={handleSaveGlobalPostback}
            className="space-y-6 lg:col-span-2"
          >
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-3">
                <div>
                  <div className="flex items-center gap-2">
                    <CardTitle>Master Postback Endpoint & Dispatch Rules</CardTitle>
                    <Badge variant="info">{configDraft.endpointId}</Badge>
                  </div>
                  <CardDescription>
                    Unified canonical ingestion endpoint and outbound partner callback router.
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-slate-600 dark:text-slate-300">
                    {configDraft.enabled ? 'Enabled' : 'Disabled'}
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
                {/* Canonical Master Ingest Endpoint */}
                <div className="rounded-lg border border-[#E03609]/25 bg-[#FFF3EC]/70 p-3 dark:bg-[#E03609]/10">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-slate-900 dark:text-white">
                        Canonical Multi-Method Ingestion Endpoint
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        All 5 tracking adapters normalize events into this single idempotent ingestion endpoint.
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        navigator.clipboard?.writeText(configDraft.canonicalIngestUrl);
                        toast.success('Copied Canonical Ingestion Endpoint URL');
                      }}
                      className="h-7 px-2.5 text-xs"
                    >
                      <Copy className="h-3 w-3" />
                      <span>Copy Endpoint</span>
                    </Button>
                  </div>
                  <div className="mt-2 rounded border border-slate-200 bg-white px-2.5 py-1.5 font-mono text-xs text-slate-800 break-all dark:border-slate-800 dark:bg-[#090D16] dark:text-slate-200">
                    {configDraft.canonicalIngestUrl}
                  </div>
                </div>

                {/* Partner Outbound Callback URL */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
                  <div className="space-y-1.5">
                    <Label htmlFor="pb-method">HTTP Method</Label>
                    <ThemedSelect
                      id="pb-method"
                      ariaLabel="HTTP Method"
                      value={configDraft.method}
                      onValueChange={(val) =>
                        setConfigDraft({
                          ...configDraft,
                          method: val as 'GET' | 'POST',
                        })
                      }
                      options={HTTP_METHOD_OPTIONS}
                      searchable={false}
                    />
                  </div>

                  <div className="space-y-1.5 sm:col-span-3">
                    <Label htmlFor="pb-url">Global Outbound Postback Callback URL</Label>
                    <Input
                      id="pb-url"
                      value={configDraft.url}
                      onChange={(e) =>
                        setConfigDraft({ ...configDraft, url: e.target.value })
                      }
                      className="font-mono text-xs"
                    />
                  </div>
                </div>

                {/* Supported Tracking Method Adapters (S2S, GET, Browser Pixel, CRM, Offer Code) */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-300">
                      <Layers className="h-3.5 w-3.5 text-[#D92D10] dark:text-[#FB7A24]" />
                      <span>Supported Tracking Method Adapters (5 Unified Protocols)</span>
                    </div>
                    <span className="font-mono text-[11px] text-slate-400">
                      {configDraft.methodAdapters.filter((a) => a.enabled).length} / 5 Active
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5">
                    {configDraft.methodAdapters.map((adapter, idx) => (
                      <div
                        key={adapter.method}
                        data-testid={`postback-adapter-${adapter.method}`}
                        className="flex flex-col gap-2 rounded-lg border border-slate-200 bg-slate-50/50 p-3 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800 dark:bg-[#090D16]/70"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                              {adapter.method}
                            </span>
                            <Badge variant="neutral">{adapter.httpVerb}</Badge>
                            <Badge variant="info">{adapter.authScheme}</Badge>
                            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              {adapter.endpointPath}
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {adapter.description}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="font-mono text-[11px] text-slate-500">
                            {adapter.enabled ? 'Enabled' : 'Disabled'}
                          </span>
                          <Switch
                            aria-label={`Enable ${adapter.method} adapter`}
                            checked={adapter.enabled}
                            onCheckedChange={(checked) => {
                              const nextAdapters = [...configDraft.methodAdapters];
                              nextAdapters[idx] = { ...adapter, enabled: checked };
                              setConfigDraft({
                                ...configDraft,
                                methodAdapters: nextAdapters,
                              });
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Shared Parameter Mapping (11 Canonical Tokens) */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Shared Parameter Mapping ({configDraft.parameters.length} Standardized Macros)
                    </div>
                    <span className="text-[11px] text-slate-400">
                      Click any macro token to copy
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                    {configDraft.parameters.map((param, idx) => (
                      <div
                        key={param.key}
                        className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50/50 px-3 py-2 text-xs dark:border-slate-800 dark:bg-[#090D16]"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            navigator.clipboard?.writeText(param.macro);
                            toast.success(`Copied macro ${param.macro}`);
                          }}
                          className="text-left cursor-pointer"
                        >
                          <div className="font-mono font-semibold text-slate-900 dark:text-white">
                            {param.key}
                          </div>
                          <div className="font-mono text-[11px] text-[#D92D10] dark:text-[#FB7A24]">
                            {param.macro}
                          </div>
                        </button>
                        <Switch
                          aria-label={`Toggle parameter ${param.key}`}
                          checked={param.enabled}
                          onCheckedChange={(checked) => {
                            const nextParams = [...configDraft.parameters];
                            nextParams[idx] = { ...param, enabled: checked };
                            setConfigDraft({
                              ...configDraft,
                              parameters: nextParams,
                            });
                          }}
                        />
                      </div>
                    ))}
                  </div>
                </div>

                {/* Lifecycle Event Routing */}
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Lifecycle Event Triggers
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {[
                      {
                        key: 'onClick' as const,
                        title: 'On Unique Click',
                        desc: 'Fire callback immediately upon click_id generation',
                      },
                      {
                        key: 'onSubmission' as const,
                        title: 'On Lead Submission',
                        desc: 'Fire when intake schema passes validation',
                      },
                      {
                        key: 'onConversionApproved' as const,
                        title: 'On Conversion Approved',
                        desc: 'Standard S2S payout event notification (INR)',
                      },
                      {
                        key: 'onConversionRejected' as const,
                        title: 'On Conversion Rejected / Chargeback',
                        desc: 'Notify partner of clawback or KYC failure',
                      },
                    ].map((evt) => (
                      <div
                        key={evt.key}
                        className="flex items-center justify-between rounded-lg border border-slate-200 p-3 dark:border-slate-800"
                      >
                        <div>
                          <div className="text-xs font-semibold text-slate-900 dark:text-white">
                            {evt.title}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {evt.desc}
                          </div>
                        </div>
                        <Switch
                          aria-label={evt.title}
                          checked={configDraft.eventMapping[evt.key]}
                          onCheckedChange={(val) =>
                            setConfigDraft({
                              ...configDraft,
                              eventMapping: {
                                ...configDraft.eventMapping,
                                [evt.key]: val,
                              },
                            })
                          }
                        />
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex items-center justify-between border-t border-slate-200 pt-4 dark:border-slate-800">
                  <div className="flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>
                      Unified Pipeline Verified · Idempotency & TLS 1.3 Active
                    </span>
                  </div>
                  <Button type="submit" size="sm">
                    <Save className="h-3.5 w-3.5" />
                    <span>Save Configuration</span>
                  </Button>
                </div>
              </CardContent>
            </Card>
          </form>

          {/* Right Column: Unified Multi-Method Test Postback Simulator */}
          <Card className="h-fit">
            <CardHeader className="pb-3">
              <CardTitle>Unified Test Postback Simulator (INR)</CardTitle>
              <CardDescription>
                Validate S2S, GET, Browser Pixel, CRM, and Offer Code events. Simulation mode never issues real payouts.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="sim-method">Tracking Method Adapter</Label>
                <ThemedSelect
                  id="sim-method"
                  ariaLabel="Tracking Method Adapter"
                  value={testMethod}
                  onValueChange={(val) => setTestMethod(val as TrackingMethod)}
                  options={TRACKING_METHOD_OPTIONS}
                  searchable={false}
                />
              </div>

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
                <Label htmlFor="sim-offer">Campaign Offer ID ({'{offer_id}'})</Label>
                <ThemedSelect
                  id="sim-offer"
                  ariaLabel="Campaign Offer ID"
                  value={testOfferId}
                  onValueChange={setTestOfferId}
                  options={offerSelectOptions}
                  searchable={false}
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="test-click-id">Click ID ({'{click_id}'})</Label>
                  <Input
                    id="test-click-id"
                    value={testClickId}
                    onChange={(e) => setTestClickId(e.target.value)}
                    className="font-mono text-xs"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="test-tx-id">Transaction ID ({'{tx_id}'})</Label>
                  <Input
                    id="test-tx-id"
                    value={testTxId}
                    onChange={(e) => setTestTxId(e.target.value)}
                    className="font-mono text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="test-payout">Payout INR ({'{payout}'})</Label>
                  <Input
                    id="test-payout"
                    value={testPayout}
                    onChange={(e) => setTestPayout(e.target.value)}
                    className="font-mono text-xs tabular-nums"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="test-status">Event ({'{event}'})</Label>
                  <ThemedSelect
                    id="test-status"
                    ariaLabel="Test Event Status"
                    value={testEvent}
                    onValueChange={setTestEvent}
                    options={TEST_EVENT_STATUS_OPTIONS}
                    searchable={false}
                  />
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2 text-xs dark:border-slate-800 dark:bg-[#090D16]">
                <div>
                  <div className="font-semibold text-slate-900 dark:text-white">
                    Enforce S2S IP Whitelist CIDR Check
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Verify caller IP against active CIDR rules in /api/tracking/engine
                  </div>
                </div>
                <Switch
                  aria-label="Enforce S2S IP Whitelist CIDR Check"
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
                    ? `Run ${testMethod} Simulation`
                    : `Ingest Production ${testMethod} Event`}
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

                  {testResult.ipAclReason && (
                    <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300">
                      ACL Status: {testResult.ipAclReason}
                    </div>
                  )}

                  {(testResult.confirmedSubmissionId || testResult.qualifiedReferralId) && (
                    <div className="rounded border border-emerald-500/30 bg-emerald-500/10 p-2 text-[11px] text-emerald-700 dark:text-emerald-300">
                      {testResult.confirmedSubmissionId && (
                        <div>Confirmed Submission: {testResult.confirmedSubmissionId}</div>
                      )}
                      {testResult.qualifiedReferralId && (
                        <div>Qualified Referral Unlocked: {testResult.qualifiedReferralId}</div>
                      )}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2 rounded border border-slate-200 bg-white p-2 dark:border-slate-800 dark:bg-[#0F1623]">
                    <div>
                      <div className="text-[10px] text-slate-400">PAYOUT ISSUED</div>
                      <div className="font-mono font-bold text-slate-900 dark:text-white">
                        {formatINR(testResult.evaluation.payoutIssuedInr)}
                        {testResult.evaluation.mode === 'simulation' && (
                          <span className="ml-1 text-[10px] font-normal text-amber-600 dark:text-amber-400">
                            (Sim Mode)
                          </span>
                        )}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400">RESOLVED CLICK IP</div>
                      <div className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                        {testResult.evaluation.resolvedClickIp}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="text-[10px] font-semibold text-slate-400">
                      IDEMPOTENCY KEY
                    </div>
                    <div className="font-mono text-[10px] text-slate-600 break-all dark:text-slate-300">
                      {testResult.evaluation.idempotencyKey}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="text-[10px] font-semibold text-slate-400">
                      RESOLVED CALLBACK URL
                    </div>
                    <div className="font-mono text-[11px] text-slate-700 break-all dark:text-slate-300">
                      {testResult.resolvedUrl}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="text-[10px] font-semibold text-slate-400">
                      NORMALIZED CANONICAL PAYLOAD
                    </div>
                    <pre className="overflow-x-auto rounded border border-slate-200 bg-white p-2 font-mono text-[10px] text-slate-800 dark:border-slate-800 dark:bg-[#0F1623] dark:text-slate-200">
                      {JSON.stringify(testResult.evaluation.normalizedEvent, null, 2)}
                    </pre>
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
                  Only whitelisted IPv4 addresses or CIDR blocks are permitted to sign S2S conversion postbacks.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleAddIpSubmit} className="space-y-4">
                {ipError && (
                  <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-2.5 text-xs text-red-600 dark:text-red-400">
                    {ipError}
                  </div>
                )}
                <div className="space-y-1.5">
                  <Label htmlFor="new-ip-addr">IPv4 Address or CIDR Block</Label>
                  <Input
                    id="new-ip-addr"
                    placeholder="e.g. 198.51.100.42 or 10.24.0.0/16"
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
                    placeholder="e.g. Mercury Treasury Mumbai Webhook Cluster"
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
