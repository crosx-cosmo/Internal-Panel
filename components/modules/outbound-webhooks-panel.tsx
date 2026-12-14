'use client';

import React, { useMemo, useState } from 'react';
import {
  Plus,
  Send,
  RefreshCw,
  Trash2,
  KeyRound,
  Copy,
  CheckCircle2,
  XCircle,
  ShieldAlert,
  Pencil,
  Activity,
  Clock,
  Radio,
  RotateCw,
} from 'lucide-react';
import { toast } from 'sonner';
import { useCrosXStore } from '@/lib/store-context';
import {
  ALL_OUTBOUND_WEBHOOK_EVENTS,
  type OutboundWebhookEndpoint,
  type OutboundWebhookEventType,
} from '@/lib/webhook-types';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Button, MotionActionButton } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { Switch } from '@/components/ui/controls';
import { Badge } from '@/components/ui/badge';
import { ThemedSelect } from '@/components/ui/themed-select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ConfirmActionDialog } from '@/components/shared/confirm-action-dialog';
import { cn } from '@/lib/utils';

const METHOD_OPTIONS = [
  { label: 'POST (JSON Signed Payload)', value: 'POST' },
  { label: 'GET (Query Macro Callback)', value: 'GET' },
];

const RETRY_OPTIONS = [
  { label: '0 retries (1 attempt)', value: '0' },
  { label: '1 retry (2 attempts)', value: '1' },
  { label: '2 retries (3 attempts)', value: '2' },
  { label: '3 retries (4 attempts)', value: '3' },
];

const DELIVERY_STATUS_FILTERS = [
  { label: 'All Statuses', value: 'all' },
  { label: 'Delivered', value: 'delivered' },
  { label: 'Failed', value: 'failed' },
  { label: 'Blocked', value: 'blocked' },
];

export function OutboundWebhooksPanel() {
  const {
    campaigns,
    outboundWebhooks,
    webhookDeliveries,
    refreshOutboundWebhooks,
    addOutboundWebhook,
    updateOutboundWebhook,
    toggleOutboundWebhook,
    deleteOutboundWebhook,
    rotateWebhookSecret,
    testOutboundWebhook,
    retryWebhookDelivery,
  } = useCrosXStore();

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [method, setMethod] = useState<'POST' | 'GET'>('POST');
  const [selectedEvents, setSelectedEvents] = useState<OutboundWebhookEventType[]>([
    'conversion.approved',
    'campaign.status_changed',
  ]);
  const [campaignScope, setCampaignScope] = useState<string>('all');
  const [timeoutMs, setTimeoutMs] = useState('4000');
  const [maxRetries, setMaxRetries] = useState('2');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [revealedSecretModal, setRevealedSecretModal] = useState<{
    title: string;
    secret: string;
  } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<OutboundWebhookEndpoint | null>(null);
  const [busyWebhookId, setBusyWebhookId] = useState<string | null>(null);
  const [busyDeliveryId, setBusyDeliveryId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [eventFilter, setEventFilter] = useState<string>('all');

  const campaignOptions = useMemo(
    () => [
      { label: 'All Campaigns (Global)', value: 'all' },
      ...campaigns.map((c) => ({
        label: `${c.name} (${c.offerId || c.id})`,
        value: c.id,
      })),
    ],
    [campaigns]
  );

  const eventFilterOptions = useMemo(
    () => [
      { label: 'All Events', value: 'all' },
      ...ALL_OUTBOUND_WEBHOOK_EVENTS.map((e) => ({
        label: e.label,
        value: e.id,
      })),
      { label: 'Webhook Test Ping', value: 'webhook.test' },
    ],
    []
  );

  const metrics = useMemo(() => {
    const activeCount = outboundWebhooks.filter((w) => w.enabled).length;
    const total = webhookDeliveries.length;
    const delivered = webhookDeliveries.filter((d) => d.status === 'delivered').length;
    const successRate = total > 0 ? Math.round((delivered / total) * 100) : 100;
    const avgLatency =
      total > 0
        ? Math.round(
            webhookDeliveries.reduce((sum, d) => sum + (d.latencyMs || 0), 0) / total
          )
        : 0;
    return { activeCount, total, delivered, successRate, avgLatency };
  }, [outboundWebhooks, webhookDeliveries]);

  const filteredDeliveries = useMemo(() => {
    return webhookDeliveries.filter((d) => {
      if (statusFilter !== 'all' && d.status !== statusFilter) return false;
      if (eventFilter !== 'all' && d.eventType !== eventFilter) return false;
      return true;
    });
  }, [webhookDeliveries, statusFilter, eventFilter]);

  const openCreateModal = () => {
    setEditingId(null);
    setName('');
    setUrl('');
    setMethod('POST');
    setSelectedEvents(['conversion.approved', 'campaign.status_changed']);
    setCampaignScope('all');
    setTimeoutMs('4000');
    setMaxRetries('2');
    setFormError(null);
    setModalOpen(true);
  };

  const openEditModal = (wh: OutboundWebhookEndpoint) => {
    setEditingId(wh.id);
    setName(wh.name);
    setUrl(wh.url);
    setMethod(wh.method);
    setSelectedEvents(wh.events.length > 0 ? wh.events : ['conversion.approved']);
    setCampaignScope(wh.campaignIds?.[0] || 'all');
    setTimeoutMs(String(wh.timeoutMs || 4000));
    setMaxRetries(String(wh.maxRetries ?? 2));
    setFormError(null);
    setModalOpen(true);
  };

  const toggleEventSelection = (evt: OutboundWebhookEventType) => {
    setSelectedEvents((prev) =>
      prev.includes(evt) ? prev.filter((item) => item !== evt) : [...prev, evt]
    );
  };

  const handleSaveWebhook = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (name.trim().length < 2) {
      setFormError('Enter an endpoint name (at least 2 characters).');
      return;
    }
    if (!url.trim()) {
      setFormError('Enter a target HTTPS or HTTP webhook URL.');
      return;
    }
    if (selectedEvents.length === 0) {
      setFormError('Select at least one conversion or campaign event.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        name: name.trim(),
        url: url.trim(),
        method,
        events: selectedEvents,
        campaignIds: campaignScope === 'all' ? [] : [campaignScope],
        timeoutMs: Math.min(10000, Math.max(1000, Number(timeoutMs) || 4000)),
        maxRetries: Math.min(3, Math.max(0, Number(maxRetries) || 0)),
      };

      if (editingId) {
        const res = await updateOutboundWebhook(editingId, payload);
        if (!res.ok) {
          setFormError(res.message);
          return;
        }
        toast.success(res.message);
        setModalOpen(false);
      } else {
        const res = await addOutboundWebhook(payload);
        if (!res.ok) {
          setFormError(res.message);
          return;
        }
        toast.success(res.message);
        setModalOpen(false);
        if (res.webhook?.signingSecret) {
          setRevealedSecretModal({
            title: `Signing Secret for ${res.webhook.name}`,
            secret: res.webhook.signingSecret,
          });
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleTest = async (wh: OutboundWebhookEndpoint) => {
    setBusyWebhookId(wh.id);
    try {
      const res = await testOutboundWebhook(wh.id);
      if (res.ok) {
        toast.success(res.message);
      } else {
        toast.error(res.message);
      }
    } finally {
      setBusyWebhookId(null);
    }
  };

  const handleRotate = async (wh: OutboundWebhookEndpoint) => {
    setBusyWebhookId(wh.id);
    try {
      const res = await rotateWebhookSecret(wh.id);
      if (res.ok && res.signingSecret) {
        toast.success('HMAC signing secret rotated');
        setRevealedSecretModal({
          title: `New Signing Secret for ${wh.name}`,
          secret: res.signingSecret,
        });
      } else {
        toast.error(res.message);
      }
    } finally {
      setBusyWebhookId(null);
    }
  };

  const handleRetry = async (deliveryId: string) => {
    setBusyDeliveryId(deliveryId);
    try {
      const res = await retryWebhookDelivery(deliveryId);
      if (res.ok) {
        toast.success(res.message);
      } else {
        toast.error(res.message);
      }
    } finally {
      setBusyDeliveryId(null);
    }
  };

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await refreshOutboundWebhooks();
      toast.success('Webhook telemetry refreshed');
    } finally {
      setRefreshing(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Telemetry Summary Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Active Endpoints</span>
              <Radio className="h-3.5 w-3.5 text-[#E03609]" />
            </div>
            <div className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              {metrics.activeCount}
              <span className="ml-1 text-xs font-medium text-slate-400">
                / {outboundWebhooks.length}
              </span>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Dispatched Events</span>
              <Activity className="h-3.5 w-3.5 text-emerald-500" />
            </div>
            <div className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              {metrics.total}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Delivery Rate</span>
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" />
            </div>
            <div className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              {metrics.successRate}%
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Avg Latency</span>
              <Clock className="h-3.5 w-3.5 text-amber-500" />
            </div>
            <div className="mt-1.5 text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              {metrics.avgLatency}ms
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Configured Outbound Webhook Endpoints */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Subscribed Outbound Endpoints</CardTitle>
            <CardDescription>
              Real-time HMAC-SHA256 signed HTTP webhooks fired automatically on conversion postbacks and campaign lifecycle events.
            </CardDescription>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleRefresh}
              disabled={refreshing}
            >
              <RefreshCw className={cn('h-3.5 w-3.5', refreshing && 'animate-spin')} />
              <span>Refresh</span>
            </Button>
            <Button type="button" size="sm" onClick={openCreateModal}>
              <Plus className="h-3.5 w-3.5" />
              <span>Add Webhook</span>
            </Button>
          </div>
        </CardHeader>

        <CardContent className="space-y-3">
          {outboundWebhooks.length === 0 ? (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-6 py-10 text-center dark:border-slate-800 dark:bg-[#090D16]/60">
              <Radio className="mx-auto h-7 w-7 text-slate-400" />
              <div className="mt-2.5 text-sm font-semibold text-slate-900 dark:text-white">
                No outbound webhook endpoints configured
              </div>
              <p className="mx-auto mt-1 max-w-md text-xs text-slate-500 dark:text-slate-400">
                Add an HTTPS endpoint to stream approved/rejected conversion postbacks, lead submissions, campaign updates, and cap alerts in real time.
              </p>
              <Button
                type="button"
                size="sm"
                className="mt-4"
                onClick={openCreateModal}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add First Webhook</span>
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              {outboundWebhooks.map((wh) => {
                const isBusy = busyWebhookId === wh.id;
                const scopedCamp =
                  wh.campaignIds?.[0]
                    ? campaigns.find((c) => c.id === wh.campaignIds[0])
                    : null;
                return (
                  <div
                    key={wh.id}
                    data-testid={`outbound-webhook-${wh.id}`}
                    className={cn(
                      'rounded-xl border p-4 transition-colors',
                      wh.enabled
                        ? 'border-slate-200 bg-white dark:border-slate-800 dark:bg-[#0B111E]'
                        : 'border-dashed border-slate-200 bg-slate-50/50 opacity-75 dark:border-slate-800/70 dark:bg-[#090D16]/50'
                    )}
                  >
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-slate-900 dark:text-white">
                            {wh.name}
                          </span>
                          <Badge variant={wh.enabled ? 'success' : 'neutral'}>
                            {wh.enabled ? 'Active' : 'Paused'}
                          </Badge>
                          <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white dark:bg-slate-800">
                            {wh.method}
                          </span>
                          {scopedCamp ? (
                            <Badge variant="default">{scopedCamp.name}</Badge>
                          ) : (
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">
                              All Campaigns
                            </span>
                          )}
                        </div>

                        <div className="truncate font-mono text-xs text-slate-600 dark:text-slate-300">
                          {wh.url}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {wh.events.map((evt) => (
                            <span
                              key={evt}
                              className="rounded border border-[#EA4310]/20 bg-[#FFF3EB] px-2 py-0.5 font-mono text-[10px] font-medium text-[#D92D10] dark:bg-[#EA4310]/15 dark:text-[#FB923C]"
                            >
                              {evt}
                            </span>
                          ))}
                        </div>

                        <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400">
                          <span className="font-mono">Secret: {wh.signingSecret}</span>
                          <span>
                            Timeout: {wh.timeoutMs}ms · Retries: {wh.maxRetries}
                          </span>
                          <span>
                            Delivered: <strong className="text-emerald-600 dark:text-emerald-400">{wh.successCount || 0}</strong> · Failed: <strong className="text-red-500">{wh.failureCount || 0}</strong>
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <Switch
                          aria-label={`Toggle ${wh.name}`}
                          checked={wh.enabled}
                          onCheckedChange={async () => {
                            const res = await toggleOutboundWebhook(wh.id);
                            if (res.ok) toast.success(res.message);
                            else toast.error(res.message);
                          }}
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => handleTest(wh)}
                        >
                          <Send className="h-3.5 w-3.5" />
                          <span>{isBusy ? 'Sending...' : 'Test'}</span>
                        </Button>
                        <MotionActionButton
                          type="button"
                          motionPreset="icon"
                          aria-label={`Rotate secret for ${wh.name}`}
                          disabled={isBusy}
                          onClick={() => handleRotate(wh)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:border-[#E03609]/40 hover:text-[#D92D10] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 cursor-pointer"
                        >
                          <KeyRound className="h-3.5 w-3.5" />
                        </MotionActionButton>
                        <MotionActionButton
                          type="button"
                          motionPreset="icon"
                          aria-label={`Edit ${wh.name}`}
                          onClick={() => openEditModal(wh)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:border-[#E03609]/40 hover:text-[#D92D10] dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 cursor-pointer"
                        >
                          <Pencil className="h-3.5 w-3.5" />
                        </MotionActionButton>
                        <MotionActionButton
                          type="button"
                          motionPreset="icon"
                          aria-label={`Delete ${wh.name}`}
                          onClick={() => setConfirmDelete(wh)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:border-red-500/40 hover:text-red-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 cursor-pointer"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </MotionActionButton>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Real-Time Delivery Log */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Real-Time Delivery Log</CardTitle>
            <CardDescription>
              Live HTTP response codes, retry attempts, latency, and one-click replay for failed deliveries.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="w-40">
              <ThemedSelect
                ariaLabel="Filter delivery status"
                value={statusFilter}
                onValueChange={setStatusFilter}
                options={DELIVERY_STATUS_FILTERS}
                searchable={false}
              />
            </div>
            <div className="w-48">
              <ThemedSelect
                ariaLabel="Filter delivery event"
                value={eventFilter}
                onValueChange={setEventFilter}
                options={eventFilterOptions}
                searchable={false}
              />
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {filteredDeliveries.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 py-8 text-center text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
              No webhook deliveries recorded yet. Trigger a Test ping, conversion postback, or campaign update to inspect live dispatch logs.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:text-slate-400">
                    <th className="py-2.5 pr-3">Status</th>
                    <th className="py-2.5 px-3">Event</th>
                    <th className="py-2.5 px-3">Endpoint</th>
                    <th className="py-2.5 px-3">HTTP / Attempts</th>
                    <th className="py-2.5 px-3">Latency</th>
                    <th className="py-2.5 px-3">Response / Error</th>
                    <th className="py-2.5 pl-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                  {filteredDeliveries.slice(0, 40).map((log) => (
                    <tr
                      key={log.id}
                      className="hover:bg-slate-50/70 dark:hover:bg-slate-900/40"
                    >
                      <td className="py-2.5 pr-3 whitespace-nowrap">
                        {log.status === 'delivered' ? (
                          <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                            <CheckCircle2 className="h-3 w-3" />
                            Delivered
                          </span>
                        ) : log.status === 'blocked' ? (
                          <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
                            <ShieldAlert className="h-3 w-3" />
                            Blocked
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded bg-red-500/15 px-2 py-0.5 text-[11px] font-semibold text-red-600 dark:text-red-400">
                            <XCircle className="h-3 w-3" />
                            Failed
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className="font-mono text-[11px] font-medium text-slate-900 dark:text-slate-100">
                          {log.eventType}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 max-w-[220px]">
                        <div className="truncate font-medium text-slate-900 dark:text-white">
                          {log.webhookName}
                        </div>
                        <div className="truncate font-mono text-[10px] text-slate-400">
                          {log.targetUrl}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap font-mono text-[11px] text-slate-600 dark:text-slate-300">
                        {log.httpStatus ? `HTTP ${log.httpStatus}` : '—'} · {log.attempts}x
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap font-mono text-[11px] text-slate-500">
                        {log.latencyMs}ms
                      </td>
                      <td className="py-2.5 px-3 max-w-[260px] truncate text-[11px] text-slate-500 dark:text-slate-400">
                        {log.errorMessage || log.responseSnippet || 'OK'}
                      </td>
                      <td className="py-2.5 pl-3 text-right whitespace-nowrap">
                        {log.status !== 'delivered' &&
                          outboundWebhooks.some((w) => w.id === log.webhookId) && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={busyDeliveryId === log.id}
                              onClick={() => handleRetry(log.id)}
                            >
                              <RotateCw
                                className={cn(
                                  'h-3 w-3',
                                  busyDeliveryId === log.id && 'animate-spin'
                                )}
                              />
                              <span>Retry</span>
                            </Button>
                          )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Add / Edit Outbound Webhook Modal */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingId ? 'Edit Outbound Webhook' : 'Add Real-Time Outbound Webhook'}
            </DialogTitle>
            <DialogDescription>
              Configure a destination URL to receive real-time signed HTTP notifications for conversion postbacks and campaign events.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveWebhook} className="space-y-4">
            {formError && (
              <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-2.5 text-xs text-red-600 dark:text-red-400">
                {formError}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="wh-name">Endpoint Name</Label>
                <Input
                  id="wh-name"
                  placeholder="e.g. Partner Conversion Relay"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="wh-method">HTTP Method</Label>
                <ThemedSelect
                  id="wh-method"
                  ariaLabel="HTTP Method"
                  value={method}
                  onValueChange={(v) => setMethod(v === 'GET' ? 'GET' : 'POST')}
                  options={METHOD_OPTIONS}
                  searchable={false}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="wh-url">Target Webhook URL</Label>
              <Input
                id="wh-url"
                placeholder="https://receiver.partner.com/webhooks/crosx?click_id={click_id}&event={event}"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                className="font-mono text-xs"
              />
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Public HTTPS/HTTP URLs only. Supports optional macros:{' '}
                <code className="font-mono">{'{click_id}'}</code>,{' '}
                <code className="font-mono">{'{sub1}'}</code>,{' '}
                <code className="font-mono">{'{offer_id}'}</code>,{' '}
                <code className="font-mono">{'{event}'}</code>,{' '}
                <code className="font-mono">{'{payout}'}</code>,{' '}
                <code className="font-mono">{'{txn_id}'}</code>.
              </p>
            </div>

            <div className="space-y-2">
              <Label>Subscribed Events ({selectedEvents.length} selected)</Label>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {ALL_OUTBOUND_WEBHOOK_EVENTS.map((evt) => {
                  const active = selectedEvents.includes(evt.id);
                  return (
                    <label
                      key={evt.id}
                      className={cn(
                        'flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 text-left transition-colors',
                        active
                          ? 'border-[#EA4310]/50 bg-[#FFF3EB]/60 dark:border-[#EA4310]/50 dark:bg-[#EA4310]/10'
                          : 'border-slate-200 bg-slate-50/40 dark:border-slate-800 dark:bg-[#090D16]'
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={active}
                        onChange={() => toggleEventSelection(evt.id)}
                        className="mt-0.5 h-3.5 w-3.5 accent-[#E03609]"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 dark:text-white">
                          {evt.label}
                        </div>
                        <div className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                          {evt.id}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="wh-scope">Campaign Scope</Label>
                <ThemedSelect
                  id="wh-scope"
                  ariaLabel="Campaign Scope"
                  value={campaignScope}
                  onValueChange={setCampaignScope}
                  options={campaignOptions}
                  searchable={campaigns.length > 5}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="wh-timeout">Timeout (ms)</Label>
                <Input
                  id="wh-timeout"
                  type="number"
                  min={1000}
                  max={10000}
                  step={500}
                  value={timeoutMs}
                  onChange={(e) => setTimeoutMs(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="wh-retries">Retry Policy</Label>
                <ThemedSelect
                  id="wh-retries"
                  ariaLabel="Retry Policy"
                  value={maxRetries}
                  onValueChange={setMaxRetries}
                  options={RETRY_OPTIONS}
                  searchable={false}
                />
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setModalOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={submitting}>
                {submitting
                  ? 'Saving...'
                  : editingId
                    ? 'Save Changes'
                    : 'Create Webhook'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* One-Time Revealed Signing Secret Modal */}
      <Dialog
        open={Boolean(revealedSecretModal)}
        onOpenChange={(open) => !open && setRevealedSecretModal(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{revealedSecretModal?.title}</DialogTitle>
            <DialogDescription>
              Copy this HMAC-SHA256 secret now. It signs every request via the{' '}
              <code className="font-mono">X-CrosX-Signature</code> header and will not be shown in full again.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-[#090D16]">
            <code className="flex-1 break-all font-mono text-xs text-slate-900 dark:text-slate-100">
              {revealedSecretModal?.secret}
            </code>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                if (revealedSecretModal?.secret) {
                  navigator.clipboard?.writeText(revealedSecretModal.secret);
                  toast.success('Signing secret copied');
                }
              }}
            >
              <Copy className="h-3.5 w-3.5" />
              <span>Copy</span>
            </Button>
          </div>
          <DialogFooter>
            <Button
              type="button"
              size="sm"
              onClick={() => setRevealedSecretModal(null)}
            >
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Confirm Delete Dialog */}
      <ConfirmActionDialog
        open={Boolean(confirmDelete)}
        onOpenChange={(open) => !open && setConfirmDelete(null)}
        variant="danger"
        title={`Delete webhook "${confirmDelete?.name ?? ''}"?`}
        description="Real-time outbound event delivery to this URL will stop immediately."
        itemSummary={confirmDelete?.url}
        confirmLabel="Delete Webhook"
        onConfirm={async () => {
          if (!confirmDelete) return;
          const res = await deleteOutboundWebhook(confirmDelete.id);
          if (res.ok) toast.success(res.message);
          else toast.error(res.message);
          setConfirmDelete(null);
        }}
      />
    </div>
  );
}
