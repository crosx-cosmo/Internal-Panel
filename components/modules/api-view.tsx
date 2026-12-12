'use client';

import React, { useState } from 'react';
import {
  KeyRound,
  Plus,
  Copy,
  Ban,
  Terminal,
  Check,
  Code2,
} from 'lucide-react';
import { useCrosXStore } from '@/lib/store-context';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Button, MotionActionButton } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { ThemedSelect } from '@/components/ui/themed-select';
import { Checkbox } from '@/components/ui/controls';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { StatusIndicator } from '@/components/shared/status-indicator';
import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { toast } from 'sonner';

const AVAILABLE_SCOPES = [
  'campaigns:read',
  'campaigns:write',
  'clicks:write',
  'conversions:write',
  'reports:read',
  'postbacks:trigger',
];

const API_ENV_OPTIONS = [
  { label: 'Production (cx_live_)', value: 'live' },
  { label: 'Sandbox / Staging (cx_test_)', value: 'sandbox' },
];

const API_REFERENCE_ENDPOINTS = [
  {
    id: 'campaigns',
    method: 'GET',
    path: '/v1/campaigns',
    liveApiRoute: '/api/v1/campaigns?status=active',
    summary: 'List active campaigns, INR-standardized payout rates, and daily conversion caps.',
    curl: `curl -X GET "https://api.crosx.internal/api/v1/campaigns?status=active" \\
  -H "Authorization: Bearer cx_live_98a4_secret" \\
  -H "Accept: application/json"`,
    sampleBody: null,
    response: `{
  "object": "list",
  "data": [
    {
      "id": "CMP-8492",
      "name": "Vanguard NeoBank Premier Card",
      "payout_type": "CPA",
      "payout_amount": 5712.00,
      "currency": "INR",
      "daily_cap": 800
    }
  ]
}`,
  },
  {
    id: 'conversions',
    method: 'POST',
    path: '/v1/conversions/ingest',
    liveApiRoute: '/api/v1/conversions/ingest',
    summary: 'Record a verified server-to-server conversion event by click_id in INR.',
    curl: `curl -X POST "https://api.crosx.internal/api/v1/conversions/ingest" \\
  -H "Authorization: Bearer cx_live_98a4_secret" \\
  -H "Content-Type: application/json" \\
  -d '{
    "click_id": "cx_clk_9948210a",
    "campaign_id": "CMP-8492",
    "event_type": "kyc_approved",
    "mode": "simulation",
    "payout": 5712.00,
    "currency": "INR"
  }'`,
    sampleBody: {
      click_id: 'cx_clk_9948210a',
      campaign_id: 'CMP-8492',
      event_type: 'kyc_approved',
      mode: 'simulation',
      payout: 5712.0,
      currency: 'INR',
    },
    response: `{
  "conversion_id": "conv_8821909",
  "status": "approved",
  "settled_payout_inr": 5712.00,
  "postback_dispatched": true,
  "latency_ms": 14
}`,
  },
  {
    id: 'submissions',
    method: 'POST',
    path: '/v1/submissions/validate',
    liveApiRoute: '/api/v1/submissions/validate',
    summary: 'Validate and ingest lead attributes against a bound CrosX Template.',
    curl: `curl -X POST "https://api.crosx.internal/api/v1/submissions/validate" \\
  -H "Authorization: Bearer cx_live_98a4_secret" \\
  -H "Content-Type: application/json" \\
  -d '{
    "template_id": "TPL-401",
    "campaign_id": "CMP-8492",
    "payload": {
      "full_name": "Aarav Mehta",
      "work_email": "aarav@enterprise.in",
      "phone_mobile": "+91 98201 44810",
      "pan_tier": "Tier-1 Verified",
      "consent_kyc": true
    }
  }'`,
    sampleBody: {
      template_id: 'TPL-401',
      campaign_id: 'CMP-8492',
      payload: {
        full_name: 'Aarav Mehta',
        work_email: 'aarav@enterprise.in',
        phone_mobile: '+91 98201 44810',
        pan_tier: 'Tier-1 Verified',
        consent_kyc: true,
      },
    },
    response: `{
  "submission_id": "SUB-99219",
  "schema_valid": true,
  "status": "pending"
}`,
  },
];

export function ApiView() {
  const { apiKeys, createApiKey, revokeApiKey } = useCrosXStore();

  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [keyName, setKeyName] = useState('');
  const [keyEnv, setKeyEnv] = useState<'live' | 'sandbox'>('live');
  const [selectedScopes, setSelectedScopes] = useState<string[]>([
    'campaigns:read',
    'conversions:write',
  ]);
  const [newlyCreatedSecret, setNewlyCreatedSecret] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [liveResponses, setLiveResponses] = useState<Record<string, string>>({});
  const [testingEndpointId, setTestingEndpointId] = useState<string | null>(null);
  const [revokingKey, setRevokingKey] = useState<{
    id: string;
    name: string;
    prefix: string;
  } | null>(null);

  const handleCopyText = (text: string, label: string, id: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(text).catch(() => {});
    }
    setCopiedId(id);
    toast.success(`Copied ${label} to clipboard`);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handleTestLiveEndpoint = async (
    ep: (typeof API_REFERENCE_ENDPOINTS)[number]
  ) => {
    setTestingEndpointId(ep.id);
    try {
      const activeKey =
        apiKeys.find((k) => k.status === 'active') || apiKeys[0];
      const bearerToken = activeKey
        ? `${activeKey.prefix}_secret_token_${activeKey.id.toLowerCase()}`
        : 'cx_live_98a4_secret';

      const res = await fetch(ep.liveApiRoute, {
        method: ep.method,
        headers: {
          Authorization: `Bearer ${bearerToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: ep.sampleBody ? JSON.stringify(ep.sampleBody) : undefined,
      });
      const json = await res.json();
      setLiveResponses((prev) => ({
        ...prev,
        [ep.id]: JSON.stringify(json, null, 2),
      }));
      if (res.ok) {
        toast.success(`Live ${ep.method} ${ep.path} returned HTTP ${res.status} OK`);
      } else {
        toast.error(json.error || `Endpoint returned HTTP ${res.status}`);
      }
    } catch {
      toast.error(`Failed to execute live test against ${ep.path}`);
    } finally {
      setTestingEndpointId(null);
    }
  };

  const handleCreateKeySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!keyName.trim() || keyName.trim().length < 3) {
      toast.error('Enter a descriptive name for the API key');
      return;
    }
    const created = await createApiKey(keyName.trim(), keyEnv, selectedScopes);
    if (!created) {
      toast.error('Failed to provision API key (Super Admin session required)');
      return;
    }
    setNewlyCreatedSecret(created.rawSecret);
    setKeyName('');
    toast.success('API key provisioned');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            API Keys & Developer Reference
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Provision scoped bearer tokens for programmatic campaign management, S2S ingestion, and BI warehouse exports.
          </p>
        </div>
        <Button
          size="sm"
          onClick={() => {
            setNewlyCreatedSecret(null);
            setCreateModalOpen(true);
          }}
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Create API Key</span>
        </Button>
      </div>

      {/* API Keys Table Card */}
      <Card className="overflow-hidden">
        <CardHeader className="pb-3">
          <CardTitle>Provisioned API Keys</CardTitle>
          <CardDescription>
            Keys authenticate requests via the <code className="font-mono text-xs">Authorization: Bearer</code> HTTP header.
          </CardDescription>
        </CardHeader>
        <div className="overflow-x-auto border-t border-slate-200 dark:border-slate-800">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-[#090D16]/60 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Key Name & Scopes</th>
                <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Token Prefix</th>
                <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Status</th>
                <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Created Date</th>
                <th className="py-2.5 px-4 font-semibold whitespace-nowrap">Last Used</th>
                <th className="py-2.5 px-4 font-semibold text-right whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/70">
              {apiKeys.map((k) => (
                <tr
                  key={k.id}
                  className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <td className="py-3 px-4">
                    <div className="font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                      {k.name}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                      {k.scopes.join(' · ')}
                    </div>
                  </td>
                  <td className="py-3 px-4 font-mono text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {k.maskedKey}
                  </td>
                  <td className="py-3 px-4 whitespace-nowrap">
                    <StatusIndicator status={k.status} />
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {k.createdAt}
                  </td>
                  <td className="py-3 px-4 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {k.lastUsed}
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          handleCopyText(
                            `${k.prefix}_secret_token_${k.id.toLowerCase()}`,
                            k.name,
                            k.id
                          )
                        }
                        className="h-7 px-2.5 text-xs"
                      >
                        {copiedId === k.id ? (
                          <Check className="h-3.5 w-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        <span>Copy Key</span>
                      </Button>

                      {k.status === 'active' && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() =>
                            setRevokingKey({
                              id: k.id,
                              name: k.name,
                              prefix: k.prefix,
                            })
                          }
                          className="h-7 px-2.5 text-xs text-red-600 hover:text-red-700 dark:text-red-400"
                        >
                          <Ban className="h-3.5 w-3.5" />
                          <span>Revoke</span>
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* API Documentation / Reference UI */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle>CrosX Core API Reference (v1 · INR Standard)</CardTitle>
              <CardDescription>
                Base URL: <code className="font-mono text-[#D92D10] dark:text-[#FB7A24]">https://api.crosx.internal/v1</code> · Content-Type: <code className="font-mono">application/json</code>
              </CardDescription>
            </div>
            <Code2 className="h-5 w-5 text-slate-400" />
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          {API_REFERENCE_ENDPOINTS.map((ep) => (
            <div
              key={ep.path}
              className="rounded-xl border border-slate-200 bg-slate-50/50 p-4 dark:border-slate-800 dark:bg-[#090D16]"
            >
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
                <div className="flex items-center gap-2.5">
                  <span className="font-mono text-xs font-bold text-[#D92D10] dark:text-[#FB7A24]">
                    {ep.method}
                  </span>
                  <span className="font-mono text-xs font-semibold text-slate-900 dark:text-white">
                    {ep.path}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    {ep.summary}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid={`run-live-api-${ep.id}`}
                    disabled={testingEndpointId === ep.id}
                    onClick={() => handleTestLiveEndpoint(ep)}
                    className="h-7 px-2.5 text-xs"
                  >
                    <Terminal className="h-3 w-3 text-[#D92D10] dark:text-[#FB7A24]" />
                    <span>
                      {testingEndpointId === ep.id
                        ? 'Executing...'
                        : 'Test Live Endpoint'}
                    </span>
                  </Button>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-slate-400">
                    <span className="inline-flex items-center gap-1">
                      <Terminal className="h-3 w-3" /> cURL Request
                    </span>
                    <MotionActionButton
                      type="button"
                      motionPreset="subtle"
                      onClick={() =>
                        handleCopyText(ep.curl, `${ep.method} ${ep.path} snippet`, ep.path)
                      }
                      className="text-[#D92D10] hover:underline dark:text-[#FB7A24] cursor-pointer"
                    >
                      Copy Snippet
                    </MotionActionButton>
                  </div>
                  <pre className="overflow-x-auto rounded-lg border border-slate-200 bg-slate-950 p-3 font-mono text-[11px] text-slate-200 dark:border-slate-800">
                    {ep.curl}
                  </pre>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-semibold text-slate-400">
                    <span>
                      {liveResponses[ep.id]
                        ? 'Live Server 200 OK Response Payload'
                        : '200 OK Response Payload'}
                    </span>
                    {liveResponses[ep.id] && (
                      <span className="font-mono text-[10px] text-emerald-500">
                        Verified from /api{ep.path}
                      </span>
                    )}
                  </div>
                  <pre
                    data-testid={`api-response-${ep.id}`}
                    className="overflow-x-auto rounded-lg border border-slate-200 bg-slate-950 p-3 font-mono text-[11px] text-emerald-400 dark:border-slate-800"
                  >
                    {liveResponses[ep.id] || ep.response}
                  </pre>
                </div>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Create API Key Dialog */}
      <Dialog open={createModalOpen} onOpenChange={setCreateModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create New API Key</DialogTitle>
            <DialogDescription>
              Generate a scoped bearer key for external services or warehouse pipelines.
            </DialogDescription>
          </DialogHeader>

          {newlyCreatedSecret ? (
            <div className="space-y-4">
              <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3.5 text-xs text-emerald-700 dark:text-emerald-300">
                Save this secret key now. For security, the full token will not be shown again.
              </div>
              <div className="space-y-1.5">
                <Label>Secret API Token</Label>
                <div className="flex items-center gap-2">
                  <Input
                    readOnly
                    value={newlyCreatedSecret}
                    className="font-mono text-xs"
                  />
                  <Button
                    type="button"
                    size="sm"
                    onClick={() =>
                      handleCopyText(newlyCreatedSecret, 'new API secret', 'new-secret')
                    }
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copy</span>
                  </Button>
                </div>
              </div>
              <DialogFooter>
                <Button size="sm" onClick={() => setCreateModalOpen(false)}>
                  Done
                </Button>
              </DialogFooter>
            </div>
          ) : (
            <form onSubmit={handleCreateKeySubmit} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="api-key-name">Key Name / Description</Label>
                <Input
                  id="api-key-name"
                  placeholder="e.g. BigQuery Attribution Sync Worker"
                  value={keyName}
                  onChange={(e) => setKeyName(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="api-key-env">Environment</Label>
                <ThemedSelect
                  id="api-key-env"
                  ariaLabel="API Key Environment"
                  value={keyEnv}
                  onValueChange={(val) =>
                    setKeyEnv(val as 'live' | 'sandbox')
                  }
                  options={API_ENV_OPTIONS}
                  searchable={false}
                />
              </div>

              <div className="space-y-2">
                <Label>Permission Scopes</Label>
                <div className="grid grid-cols-2 gap-2">
                  {AVAILABLE_SCOPES.map((scope) => {
                    const checked = selectedScopes.includes(scope);
                    return (
                      <label
                        key={scope}
                        className="flex items-center gap-2 rounded-lg border border-slate-200 p-2 text-xs font-mono cursor-pointer dark:border-slate-800"
                      >
                        <Checkbox
                          checked={checked}
                          onCheckedChange={(val) => {
                            if (val) {
                              setSelectedScopes((prev) => [...prev, scope]);
                            } else {
                              setSelectedScopes((prev) =>
                                prev.filter((s) => s !== scope)
                              );
                            }
                          }}
                        />
                        <span>{scope}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setCreateModalOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm">
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>Generate Key</span>
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>

      {/* Confirm Revoke API Key */}
      <ConfirmActionDialog
        open={!!revokingKey}
        onOpenChange={(open) => !open && setRevokingKey(null)}
        variant="danger"
        title={`Revoke API key "${revokingKey?.name ?? ''}"?`}
        description="Any server integration using this bearer token will immediately receive 401 Unauthorized errors. This cannot be undone."
        itemSummary={
          revokingKey
            ? `${revokingKey.name} (${revokingKey.prefix}…)`
            : undefined
        }
        confirmLabel="Revoke Key"
        onConfirm={() => {
          if (!revokingKey) return;
          revokeApiKey(revokingKey.id);
          toast.success(`Revoked API key ${revokingKey.prefix}`);
          setRevokingKey(null);
        }}
      />
    </div>
  );
}
