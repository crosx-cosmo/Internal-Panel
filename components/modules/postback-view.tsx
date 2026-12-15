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
  Copy,
  Radio,
  Lock,
  LockOpen,
} from 'lucide-react';
import { OutboundWebhooksPanel } from './outbound-webhooks-panel';
import { PostbackDeliveryMonitor } from './postback-delivery-monitor';
import { useCrosXStore } from '@/lib/store-context';
import { isValidIPv4OrCIDR } from '@/lib/crosx-logic';
import type { IpWhitelistRecord } from '@/lib/mock-data';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from '@/components/ui/card';
import { Button, MotionActionButton } from '@/components/ui/button';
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
import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

interface PostbackViewProps {
  subSection: 'global' | 'webhooks' | 'ip';
}

const IP_ENV_OPTIONS = [
  { label: 'Production', value: 'Production' },
  { label: 'Partner Relay', value: 'Partner Relay' },
  { label: 'Staging', value: 'Staging' },
];

interface PostbackParamSpec {
  key: string;
  displayKey?: string;
  macro: string;
  aliases?: string;
  required?: boolean;
  desc: string;
}

const ACTIVE_POSTBACK_PARAMETERS: PostbackParamSpec[] = [
  {
    key: 'click_id',
    displayKey: 'click_id / c',
    macro: '{click_id}',
    required: true,
    desc: 'User Click / UPI ID sent via our {c} macro into client click_id parameter',
  },
  {
    key: 'sub_id',
    displayKey: 'sub_id / x',
    macro: '{sub1}',
    required: true,
    desc: 'Referral / Sub ID sent via our {x} macro into client sub1 parameter',
  },
  {
    key: 'offer_id',
    macro: '{offer_id}',
    desc: "Client's own Offer ID from their offer link (stored separately from our internal Campaign ID)",
  },
  {
    key: 'event',
    macro: '{event}',
    desc: 'Conversion event identifier fired by the client (defaults to Payable Event)',
  },
  {
    key: 'payout',
    macro: '{payout}',
    desc: 'Advertiser payout amount (auto-defaults to Campaign Payout if omitted)',
  },
  {
    key: 'txn_id',
    macro: '{txn_id}',
    desc: 'Client transaction / order reference ID for audit & deduplication',
  },
  {
    key: 'source',
    macro: '{source}',
    desc: 'Client traffic source / publisher placement label',
  },
  {
    key: 'device_id',
    macro: '{device_id}',
    desc: 'Client device identifier reported on conversion',
  },
  {
    key: 'gaid',
    macro: '{gaid}',
    desc: 'Google Advertising ID reported by the client',
  },
  {
    key: 'ip',
    macro: '{ip}',
    desc: 'Conversion IPv4/IPv6 address (auto-defaults to Click/Server IP if omitted)',
  },
  {
    key: 'timestamp',
    macro: '{timestamp}',
    desc: 'Event timestamp (auto-defaults to Click & Conversion Time)',
  },
];

export function PostbackView({ subSection }: PostbackViewProps) {
  const {
    postbackConfig,
    updatePostbackConfig,
    outboundWebhooks,
    ipWhitelist,
    addIpWhitelist,
    toggleIpStatus,
    deleteIpWhitelist,
    setActiveSection,
  } = useCrosXStore();

  const [configDraft, setConfigDraft] = useState(() => ({
    ...postbackConfig,
    canonicalIngestUrl: (
      postbackConfig.canonicalIngestUrl ||
      'https://crosmo.crosx.in/api/tracking/engine'
    ).replace(/admin\.as\.crosx\.in/gi, 'crosmo.crosx.in'),
  }));

  useEffect(() => {
    setConfigDraft({
      ...postbackConfig,
      canonicalIngestUrl: (
        postbackConfig.canonicalIngestUrl ||
        'https://crosmo.crosx.in/api/tracking/engine'
      ).replace(/admin\.as\.crosx\.in/gi, 'crosmo.crosx.in'),
    });
  }, [postbackConfig]);

  // IP Whitelist Modal & Confirmation Dialog States
  const [addIpOpen, setAddIpOpen] = useState(false);
  const [newIpAddress, setNewIpAddress] = useState('');
  const [newIpDesc, setNewIpDesc] = useState('');
  const [newIpEnv, setNewIpEnv] =
    useState<IpWhitelistRecord['environment']>('Production');
  const [ipError, setIpError] = useState<string | null>(null);
  const [confirmPausePostback, setConfirmPausePostback] = useState(false);
  const [confirmDisableIp, setConfirmDisableIp] =
    useState<IpWhitelistRecord | null>(null);
  const [confirmDeleteIp, setConfirmDeleteIp] =
    useState<IpWhitelistRecord | null>(null);

  const enabledParamKeys = useMemo(() => {
    const map = new Map<string, boolean>();
    for (const p of configDraft.parameters || []) {
      map.set(p.key, p.enabled);
    }
    return ACTIVE_POSTBACK_PARAMETERS.filter((spec) =>
      spec.required ? true : map.has(spec.key) ? Boolean(map.get(spec.key)) : true
    ).map((spec) => spec.key);
  }, [configDraft.parameters]);

  const toggleOptionalParam = (key: string) => {
    const spec = ACTIVE_POSTBACK_PARAMETERS.find((p) => p.key === key);
    if (!spec || spec.required) return;
    const currentlyEnabled = enabledParamKeys.includes(key);
    const nextEnabled = !currentlyEnabled;
    const existingList = configDraft.parameters || [];
    const merged = ACTIVE_POSTBACK_PARAMETERS.map((item) => {
      const found = existingList.find((p) => p.key === item.key);
      if (item.key === key) {
        return {
          key: item.key,
          macro: item.macro,
          enabled: nextEnabled,
        };
      }
      return {
        key: item.key,
        macro: item.macro,
        enabled: item.required ? true : found ? found.enabled : true,
      };
    });
    setConfigDraft({ ...configDraft, parameters: merged });
  };

  const liveGlobalPostbackUrl = useMemo(() => {
    const base = (
      configDraft.canonicalIngestUrl ||
      'https://crosmo.crosx.in/api/tracking/engine'
    )
      .replace(/admin\.as\.crosx\.in/gi, 'crosmo.crosx.in')
      .replace(/\?.*$/, '');
    const query = ACTIVE_POSTBACK_PARAMETERS.filter((p) =>
      enabledParamKeys.includes(p.key)
    )
      .map((p) => `${p.key}=${p.macro}`)
      .join('&');
    return `${base}?${query}`;
  }, [configDraft.canonicalIngestUrl, enabledParamKeys]);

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

  const activeWhitelistCount = useMemo(
    () => ipWhitelist.filter((ip) => ip.status === 'active').length,
    [ipWhitelist]
  );

  const handleToggleIpWhitelistEnforcement = (nextEnforced: boolean) => {
    if (nextEnforced && activeWhitelistCount === 0) {
      toast.error(
        'Add at least one active advertiser server IP below before enabling IP Whitelist Lock.'
      );
      return;
    }
    const nextConfig = {
      ...postbackConfig,
      ipWhitelistEnforced: nextEnforced,
    };
    setConfigDraft((prev) => ({
      ...prev,
      ipWhitelistEnforced: nextEnforced,
    }));
    updatePostbackConfig(nextConfig);
    toast.success(
      nextEnforced
        ? `IP Whitelist Lock ENABLED — only ${activeWhitelistCount} whitelisted IP(s) can fire postbacks.`
        : 'IP Whitelist Lock DISABLED — postbacks accepted from any IP.'
    );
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
                  if (item.status === 'active') {
                    setConfirmDisableIp(item);
                  } else {
                    toggleIpStatus(item.id);
                    toast.success(`${item.ipAddress} activated`);
                  }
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
                onClick={() => setConfirmDeleteIp(item)}
                className="h-7 w-7 text-red-600 hover:text-red-700 dark:text-red-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          );
        },
      },
    ],
    [toggleIpStatus]
  );

  return (
    <div className="space-y-6">
      {/* Header + Sub-module Switcher */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            {subSection === 'global'
              ? 'Global S2S Postback'
              : subSection === 'webhooks'
                ? 'Real-Time Outbound Webhooks'
                : 'Postback IP Whitelist'}
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {subSection === 'global'
              ? 'Copy your live Global Postback URL and macro mapping for advertiser networks.'
              : subSection === 'webhooks'
                ? 'Dispatch real-time HMAC-signed HTTP webhooks on conversion postbacks and campaign lifecycle events.'
                : 'Manage authorized advertiser server IPs and CIDR blocks allowed to fire S2S postbacks.'}
          </p>
        </div>

        <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-[#090D16]">
          <MotionActionButton
            type="button"
            motionPreset="subtle"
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
          </MotionActionButton>
          <MotionActionButton
            type="button"
            motionPreset="subtle"
            onClick={() => setActiveSection('postback-webhooks')}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer',
              subSection === 'webhooks'
                ? 'bg-white text-slate-900 shadow-2xs dark:bg-slate-800 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
            )}
          >
            <Radio className="h-3.5 w-3.5" />
            <span>Outbound Webhooks ({outboundWebhooks.length})</span>
          </MotionActionButton>
          <MotionActionButton
            type="button"
            motionPreset="subtle"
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
          </MotionActionButton>
        </div>
      </div>

      {subSection === 'webhooks' ? (
        <OutboundWebhooksPanel />
      ) : subSection === 'global' ? (
        <div className="max-w-6xl space-y-6">
          {/* Full-width Global Postback URL & Supported Macros */}
          <form onSubmit={handleSaveGlobalPostback} className="space-y-6">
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
                    onCheckedChange={(val) => {
                      if (!val && configDraft.enabled) {
                        setConfirmPausePostback(true);
                      } else {
                        setConfigDraft({ ...configDraft, enabled: true });
                      }
                    }}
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
                    placeholder="https://crosmo.crosx.in/api/tracking/engine"
                    className="font-mono text-xs"
                  />
                </div>

                {/* Explicit CrosX Parameter vs Client Macro Mapping Explainer */}
                <div
                  data-testid="postback-param-macro-guide"
                  className="rounded-xl border border-slate-200/90 bg-[#FAF8F5] p-3.5 text-xs space-y-2 dark:border-white/[0.1] dark:bg-[#1E1815]"
                >
                  <div className="flex flex-wrap items-center gap-2 font-semibold text-slate-900 dark:text-[#F5F2EE]">
                    <span>Parameter vs. Macro Mapping Guide</span>
                    <span className="rounded-full bg-white border border-slate-300/90 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-slate-800 shadow-2xs dark:bg-[#29211D] dark:border-white/15 dark:text-[#F5F2EE]">
                      Left = Our Parameter (CrosX)
                    </span>
                    <span className="rounded-full bg-[#FFF3EB] border border-[#EA4310]/30 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#C8280D] dark:bg-[#EA4310]/15 dark:border-[#FB923C]/30 dark:text-[#FDBA74]">
                      Right {'{...}'} = Client Macro (Advertiser Fills)
                    </span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-slate-700 dark:text-neutral-300">
                    Outbound redirect links pass our unique macros <strong className="text-slate-900 dark:text-white"><code className="font-mono">&#123;c&#125;</code> (Click ID) and <code className="font-mono">&#123;x&#125;</code> (Sub ID)</strong> into the client&apos;s <code className="font-mono">click_id</code> and <code className="font-mono">sub1</code> parameters by default. Inbound postbacks accept <code className="font-mono">click_id</code>/<code className="font-mono">c</code> and <code className="font-mono">sub_id</code>/<code className="font-mono">x</code>/<code className="font-mono">sub1</code> aliases. <strong className="text-slate-900 dark:text-white">Offer ID (<code className="font-mono">offer_id</code>)</strong> comes from the client&apos;s offer link and is stored separately from CrosX&apos;s internal Campaign ID.
                  </p>
                </div>

                {/* Working Query Parameters Reference with Our Parameter vs Client Macro labels */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-semibold text-slate-800 dark:text-neutral-200">
                      Supported Postback Parameters ({enabledParamKeys.length}/{ACTIVE_POSTBACK_PARAMETERS.length} included in URL)
                    </div>
                    <span className="text-[11px] text-slate-600 dark:text-neutral-400">
                      Toggle optional macros or click to copy pair
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {ACTIVE_POSTBACK_PARAMETERS.map((param) => {
                      const isIncluded = enabledParamKeys.includes(param.key);
                      return (
                        <div
                          key={param.key}
                          data-testid={`postback-param-${param.key}`}
                          className={cn(
                            'flex items-start justify-between gap-2.5 rounded-xl border px-3 py-2.5 transition-colors',
                            isIncluded
                              ? 'border-slate-200/90 bg-[#FAF8F5] dark:border-white/[0.1] dark:bg-[#1E1815]'
                              : 'border-dashed border-slate-300/80 bg-slate-50/50 opacity-70 dark:border-white/[0.08] dark:bg-[#181310]/60'
                          )}
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="inline-flex items-center gap-1 rounded-md bg-white border border-slate-300/90 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-900 shadow-2xs dark:bg-[#29211D] dark:border-white/15 dark:text-[#F5F2EE]">
                                <span className="text-[9px] uppercase tracking-wider text-slate-500 font-sans dark:text-neutral-400">
                                  Our Param:
                                </span>
                                {param.displayKey || param.key}
                              </span>
                              <span className="font-mono text-xs font-semibold text-slate-500 dark:text-neutral-400">=</span>
                              <span className="inline-flex items-center gap-1 rounded-md bg-[#FFF3EB] border border-[#EA4310]/25 px-2 py-0.5 font-mono text-[11px] font-semibold text-[#C8280D] dark:bg-[#EA4310]/15 dark:border-[#FB923C]/30 dark:text-[#FDBA74]">
                                <span className="text-[9px] uppercase tracking-wider opacity-85 font-sans">
                                  Client Macro:
                                </span>
                                {param.macro}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-600 dark:text-neutral-300">
                              {param.desc}
                              {param.aliases ? (
                                <span className="ml-1 font-mono text-[10px] text-slate-500 dark:text-neutral-400">
                                  ({param.aliases})
                                </span>
                              ) : null}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0 pt-0.5">
                            {!param.required && (
                              <Switch
                                aria-label={`Include ${param.key} in Postback URL`}
                                checked={isIncluded}
                                onCheckedChange={() => toggleOptionalParam(param.key)}
                              />
                            )}
                            <MotionActionButton
                              type="button"
                              motionPreset="icon"
                              aria-label={`Copy ${param.key}=${param.macro}`}
                              onClick={() => {
                                navigator.clipboard?.writeText(
                                  `${param.key}=${param.macro}`
                                );
                                toast.success(`Copied ${param.key}=${param.macro}`);
                              }}
                              className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 hover:border-[#E03609]/40 hover:text-[#D92D10] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-400 cursor-pointer"
                            >
                              <Copy className="h-3.5 w-3.5" />
                            </MotionActionButton>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 dark:border-white/[0.08]">
                  <div className="flex flex-wrap items-center gap-3 text-xs">
                    <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                      <CheckCircle2 className="h-4 w-4" />
                      <span>All Protocols Active (S2S, GET, Pixel, CRM) · IPv4 + IPv6</span>
                    </span>
                    <span aria-hidden="true" className="text-slate-300 dark:text-neutral-700">·</span>
                    <button
                      type="button"
                      onClick={() => setActiveSection('postback-ip')}
                      className={cn(
                        'inline-flex items-center gap-1.5 font-medium underline-offset-4 hover:underline cursor-pointer',
                        postbackConfig.ipWhitelistEnforced
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-amber-400'
                      )}
                    >
                      {postbackConfig.ipWhitelistEnforced ? (
                        <Lock className="h-3.5 w-3.5" />
                      ) : (
                        <LockOpen className="h-3.5 w-3.5" />
                      )}
                      <span>
                        IP Whitelist Lock:{' '}
                        {postbackConfig.ipWhitelistEnforced
                          ? `ON (${activeWhitelistCount} IPs)`
                          : 'OFF — Configure in IP Whitelist'}
                      </span>
                    </button>
                  </div>
                  <Button type="submit" size="sm">
                    <Save className="h-3.5 w-3.5" />
                    <span>Save Settings</span>
                  </Button>
                </div>
              </CardContent>
            </Card>
          </form>

          {/* Real-Time Postback Delivery Status Monitor */}
          <PostbackDeliveryMonitor />
        </div>
      ) : (
        <div className="space-y-4">
          {/* Strict IP Whitelist Enforcement Toggle Bar */}
          <Card data-testid="ip-whitelist-enforcement-card">
            <CardContent className="flex flex-col gap-4 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-[#F5F2EE]">
                  {postbackConfig.ipWhitelistEnforced ? (
                    <Lock className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                  ) : (
                    <LockOpen className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                  )}
                  <span>Strict IP Whitelist Enforcement</span>
                  <span
                    className={cn(
                      'font-mono text-xs font-semibold',
                      postbackConfig.ipWhitelistEnforced
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    )}
                  >
                    · {postbackConfig.ipWhitelistEnforced ? 'ACTIVE' : 'OFF'}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-neutral-300">
                  When enabled, incoming S2S/GET postbacks from any IP not listed below are automatically blocked with{' '}
                  <span className="font-mono font-semibold">HTTP 403</span>. Active rules:{' '}
                  <span className="font-mono font-semibold tabular-nums">
                    {activeWhitelistCount}
                  </span>
                  .
                </p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-slate-700 dark:text-neutral-200 whitespace-nowrap">
                    {postbackConfig.ipWhitelistEnforced ? 'Lock ON' : 'Lock OFF'}
                  </span>
                  <Switch
                    aria-label="Enforce IP Whitelist on incoming postbacks"
                    checked={Boolean(postbackConfig.ipWhitelistEnforced)}
                    onCheckedChange={handleToggleIpWhitelistEnforcement}
                  />
                </div>
                <Button size="sm" onClick={() => setAddIpOpen(true)}>
                  <Plus className="h-3.5 w-3.5" />
                  <span>Whitelist IP / CIDR</span>
                </Button>
              </div>
            </CardContent>
          </Card>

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

      {/* Confirm Pause Global Postback */}
      <ConfirmActionDialog
        open={confirmPausePostback}
        onOpenChange={setConfirmPausePostback}
        variant="warning"
        title="Pause Global S2S Postback?"
        description="Pausing the global postback configuration will stop outbound relay dispatch when saved."
        itemSummary={liveGlobalPostbackUrl}
        confirmLabel="Pause Postback"
        onConfirm={() => {
          setConfigDraft({ ...configDraft, enabled: false });
          toast.info('Global Postback marked as Paused — click Save Settings to apply');
        }}
      />

      {/* Confirm Disable Whitelisted IP */}
      <ConfirmActionDialog
        open={!!confirmDisableIp}
        onOpenChange={(open) => !open && setConfirmDisableIp(null)}
        variant="warning"
        title={`Disable whitelisted IP ${confirmDisableIp?.ipAddress ?? ''}?`}
        description="Incoming S2S postbacks from this IP or CIDR block will be rejected while disabled."
        itemSummary={
          confirmDisableIp
            ? `${confirmDisableIp.ipAddress} · ${confirmDisableIp.description}`
            : undefined
        }
        confirmLabel="Disable IP"
        onConfirm={() => {
          if (!confirmDisableIp) return;
          toggleIpStatus(confirmDisableIp.id);
          toast.success(`${confirmDisableIp.ipAddress} disabled`);
          setConfirmDisableIp(null);
        }}
      />

      {/* Confirm Delete Whitelisted IP */}
      <ConfirmActionDialog
        open={!!confirmDeleteIp}
        onOpenChange={(open) => !open && setConfirmDeleteIp(null)}
        variant="danger"
        title={`Remove ${confirmDeleteIp?.ipAddress ?? ''} from whitelist?`}
        description="This permanently deletes the IP rule from the postback allowlist."
        itemSummary={
          confirmDeleteIp
            ? `${confirmDeleteIp.ipAddress} · ${confirmDeleteIp.description}`
            : undefined
        }
        confirmLabel="Remove IP"
        onConfirm={() => {
          if (!confirmDeleteIp) return;
          deleteIpWhitelist(confirmDeleteIp.id);
          toast.success(`Removed ${confirmDeleteIp.ipAddress} from whitelist`);
          setConfirmDeleteIp(null);
        }}
      />
    </div>
  );
}
