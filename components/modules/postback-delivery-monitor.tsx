'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  RefreshCw,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Clock,
  Search,
  Pause,
  Play,
  Activity,
} from 'lucide-react';
import { getClientSessionHeaders } from '@/lib/auth-rbac';
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

interface PostbackDeliveryLogItem {
  id: string;
  timestamp: string;
  protocol: string;
  endpoint: string;
  campaignId: string;
  clickId: string;
  txnId: string;
  event: string;
  statusCode: number;
  outcome: string;
  clientIpMasked: string;
  latencyMs: number;
  message: string;
  timestampAutoFilled?: boolean;
  isPayableEvent?: boolean;
}

interface PostbackMonitorStats {
  total: number;
  http200Count: number;
  errorCount: number;
  autoTimestampedCount: number;
  advertiserTimestampCount: number;
  avgLatencyMs: number;
}

type MonitorFilter = 'all' | 'http200' | 'missing_ts' | 'errors';

function formatUtcCompact(iso: string): string {
  if (!iso) return '—';
  const cleaned = iso.replace('T', ' ').replace(/\.\d+Z$/, ' UTC').replace('Z', ' UTC');
  return cleaned;
}

export function PostbackDeliveryMonitor() {
  const [logs, setLogs] = useState<PostbackDeliveryLogItem[]>([]);
  const [stats, setStats] = useState<PostbackMonitorStats>({
    total: 0,
    http200Count: 0,
    errorCount: 0,
    autoTimestampedCount: 0,
    advertiserTimestampCount: 0,
    avgLatencyMs: 0,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [livePolling, setLivePolling] = useState(true);
  const [lastSyncedUtc, setLastSyncedUtc] = useState<string | null>(null);
  const [filter, setFilter] = useState<MonitorFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const mountedRef = useRef(true);

  const fetchMonitorData = useCallback(async (isBackground = false) => {
    if (!isBackground) {
      setRefreshing(true);
    }
    try {
      const res = await fetch('/api/tracking/engine?action=telemetry', {
        cache: 'no-store',
        headers: getClientSessionHeaders(),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => null);
        throw new Error(
          errBody?.error || `Unable to load postback monitor (HTTP ${res.status})`
        );
      }
      const json = await res.json();
      if (!mountedRef.current) return;

      const list: PostbackDeliveryLogItem[] = Array.isArray(
        json.postbackDeliveryLogs
      )
        ? json.postbackDeliveryLogs
        : Array.isArray(json.recentTelemetryLogs)
          ? json.recentTelemetryLogs
          : [];

      setLogs(list);
      if (json.postbackMonitorStats) {
        setStats(json.postbackMonitorStats);
      } else {
        const http200Count = list.filter((l) => l.statusCode === 200).length;
        const autoTimestampedCount = list.filter(
          (l) =>
            Boolean(l.timestampAutoFilled) ||
            (l.message || '').includes('[Auto-Timestamped]')
        ).length;
        setStats({
          total: list.length,
          http200Count,
          errorCount: list.length - http200Count,
          autoTimestampedCount,
          advertiserTimestampCount: Math.max(0, http200Count - autoTimestampedCount),
          avgLatencyMs:
            list.length > 0
              ? Math.round(
                  list.reduce((sum, l) => sum + (l.latencyMs || 0), 0) /
                    list.length
                )
              : 0,
        });
      }
      setLastSyncedUtc(json.serverTimeUtc || new Date().toISOString());
      setError(null);
    } catch (err) {
      if (!mountedRef.current) return;
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to sync postback delivery status.'
      );
    } finally {
      if (mountedRef.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    fetchMonitorData(false);
    return () => {
      mountedRef.current = false;
    };
  }, [fetchMonitorData]);

  useEffect(() => {
    if (!livePolling) return;
    const timer = window.setInterval(() => {
      fetchMonitorData(true);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [livePolling, fetchMonitorData]);

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return logs.filter((item) => {
      const isAutoTs =
        Boolean(item.timestampAutoFilled) ||
        (item.message || '').includes('[Auto-Timestamped]');

      if (filter === 'http200' && item.statusCode !== 200) return false;
      if (filter === 'missing_ts' && !isAutoTs) return false;
      if (filter === 'errors' && item.statusCode === 200) return false;

      if (!q) return true;
      return (
        (item.clickId || '').toLowerCase().includes(q) ||
        (item.event || '').toLowerCase().includes(q) ||
        (item.campaignId || '').toLowerCase().includes(q) ||
        (item.txnId || '').toLowerCase().includes(q) ||
        String(item.statusCode).includes(q) ||
        (item.message || '').toLowerCase().includes(q)
      );
    });
  }, [logs, filter, searchQuery]);

  return (
    <Card data-testid="postback-delivery-monitor">
      <CardHeader className="flex flex-col gap-3 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle className="flex items-center gap-2">
            <Activity className="h-4 w-4 text-[#D92D10] dark:text-[#FB7A24]" />
            <span>Real-Time Postback Delivery Monitor</span>
          </CardTitle>
          <CardDescription>
            Inspect live HTTP 200 responses, blocked requests, and missing advertiser timestamps automatically filled by CrosX.
          </CardDescription>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {lastSyncedUtc && (
            <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-neutral-400">
              Synced {lastSyncedUtc.slice(11, 19)} UTC
            </span>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setLivePolling((prev) => !prev)}
            className="h-8 px-2.5 text-xs whitespace-nowrap"
          >
            {livePolling ? (
              <>
                <Pause className="h-3.5 w-3.5" />
                <span>Auto-Refresh: On (5s)</span>
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" />
                <span>Auto-Refresh: Paused</span>
              </>
            )}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => fetchMonitorData(false)}
            disabled={refreshing}
            className="h-8 px-2.5 text-xs whitespace-nowrap"
          >
            <RefreshCw
              className={cn('h-3.5 w-3.5', refreshing && 'animate-spin')}
            />
            <span>Refresh</span>
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* 4-Column Tabular Summary Strip (Flat Hairline Grid, No Nested Card Shadows) */}
        <div className="grid grid-cols-2 divide-y divide-slate-200/80 rounded-xl border border-slate-200/90 bg-[#FAF8F5] dark:divide-white/[0.08] dark:border-white/[0.1] dark:bg-[#1B1512] sm:grid-cols-4 sm:divide-x sm:divide-y-0">
          <div className="px-4 py-3">
            <div className="text-[11px] font-medium text-slate-600 dark:text-neutral-400">
              HTTP 200 Delivered
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-mono text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                {stats.http200Count}
              </span>
              <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-neutral-400">
                / {stats.total} hits
              </span>
            </div>
          </div>

          <div className="px-4 py-3">
            <div className="text-[11px] font-medium text-slate-600 dark:text-neutral-400">
              Missing Client Timestamp
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-mono text-xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
                {stats.autoTimestampedCount}
              </span>
              <span className="text-[11px] text-slate-500 dark:text-neutral-400">
                auto-filled UTC
              </span>
            </div>
          </div>

          <div className="px-4 py-3">
            <div className="text-[11px] font-medium text-slate-600 dark:text-neutral-400">
              Errors / Blocked
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-mono text-xl font-bold tabular-nums text-rose-700 dark:text-rose-400">
                {stats.errorCount}
              </span>
              <span className="text-[11px] text-slate-500 dark:text-neutral-400">
                4xx / IP / WAF
              </span>
            </div>
          </div>

          <div className="px-4 py-3">
            <div className="text-[11px] font-medium text-slate-600 dark:text-neutral-400">
              Avg Engine Latency
            </div>
            <div className="mt-1 flex items-baseline gap-2">
              <span className="font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-[#F5F2EE]">
                {stats.avgLatencyMs}
              </span>
              <span className="font-mono text-[11px] text-slate-500 dark:text-neutral-400">
                ms
              </span>
            </div>
          </div>
        </div>

        {/* Filter Controls + Search */}
        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-slate-100/90 p-1 dark:border-white/[0.08] dark:bg-[#14100E]">
            {(
              [
                { key: 'all', label: `All (${stats.total})` },
                { key: 'http200', label: `HTTP 200 (${stats.http200Count})` },
                {
                  key: 'missing_ts',
                  label: `Auto-Timestamped (${stats.autoTimestampedCount})`,
                },
                { key: 'errors', label: `Errors (${stats.errorCount})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setFilter(tab.key)}
                className={cn(
                  'rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition-colors cursor-pointer',
                  filter === tab.key
                    ? 'bg-white text-slate-900 shadow-2xs dark:bg-[#29211D] dark:text-[#F5F2EE]'
                    : 'text-slate-600 hover:text-slate-900 dark:text-neutral-400 dark:hover:text-[#F5F2EE]'
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter Click ID, event, or HTTP..."
              aria-label="Filter postback deliveries"
              className="h-8 pl-8 text-xs"
            />
          </div>
        </div>

        {/* Error State */}
        {error && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300">
            <div className="flex items-center gap-2">
              <XCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => fetchMonitorData(false)}
              className="h-7 px-2.5 text-xs"
            >
              Retry
            </Button>
          </div>
        )}

        {/* High-Density Delivery Table */}
        <div className="overflow-x-auto rounded-xl border border-slate-200/90 dark:border-white/[0.1]">
          <table className="w-full min-w-[760px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200/90 bg-slate-50/90 text-[11px] font-semibold text-slate-600 dark:border-white/[0.08] dark:bg-[#1B1512] dark:text-neutral-300">
                <th className="px-3.5 py-2.5">HTTP Status</th>
                <th className="px-3.5 py-2.5">Event &amp; Type</th>
                <th className="px-3.5 py-2.5">Click ID / Campaign</th>
                <th className="px-3.5 py-2.5">Timestamp Source</th>
                <th className="px-3.5 py-2.5 text-right">Protocol &amp; Latency</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 dark:divide-white/[0.06]">
              {loading ? (
                Array.from({ length: 4 }).map((_, idx) => (
                  <tr key={idx} className="animate-pulse">
                    <td className="px-3.5 py-3">
                      <div className="h-4 w-20 rounded bg-slate-200 dark:bg-white/10" />
                    </td>
                    <td className="px-3.5 py-3">
                      <div className="h-4 w-28 rounded bg-slate-200 dark:bg-white/10" />
                    </td>
                    <td className="px-3.5 py-3">
                      <div className="h-4 w-36 rounded bg-slate-200 dark:bg-white/10" />
                    </td>
                    <td className="px-3.5 py-3">
                      <div className="h-4 w-32 rounded bg-slate-200 dark:bg-white/10" />
                    </td>
                    <td className="px-3.5 py-3 text-right">
                      <div className="ml-auto h-4 w-20 rounded bg-slate-200 dark:bg-white/10" />
                    </td>
                  </tr>
                ))
              ) : filteredLogs.length === 0 ? (
                <tr>
                  <td
                    colSpan={5}
                    className="px-4 py-10 text-center text-slate-500 dark:text-neutral-400"
                  >
                    <div className="font-medium text-slate-700 dark:text-neutral-200">
                      {logs.length === 0
                        ? 'No postback deliveries recorded yet'
                        : 'No deliveries match the current filter'}
                    </div>
                    <p className="mt-1 text-[11px]">
                      {logs.length === 0
                        ? 'Fire a live or Test Postback to your Global Postback URL to see instant HTTP 200 status and timestamp verification here.'
                        : 'Clear your search query or switch back to All to inspect every recorded delivery.'}
                    </p>
                  </td>
                </tr>
              ) : (
                filteredLogs.map((item) => {
                  const isOk = item.statusCode === 200;
                  const isDuplicate = item.statusCode === 409;
                  const isAutoTs =
                    Boolean(item.timestampAutoFilled) ||
                    (item.message || '').includes('[Auto-Timestamped]');
                  const isNonPayable =
                    item.isPayableEvent === false ||
                    (item.message || '')
                      .toLowerCase()
                      .includes('non-payable milestone');

                  return (
                    <tr
                      key={item.id}
                      className="transition-colors hover:bg-slate-50/80 dark:hover:bg-white/[0.03]"
                    >
                      {/* HTTP Status */}
                      <td className="px-3.5 py-2.5 align-top whitespace-nowrap">
                        <div
                          className={cn(
                            'inline-flex items-center gap-1.5 font-mono font-semibold tabular-nums',
                            isOk
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : isDuplicate
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-rose-700 dark:text-rose-400'
                          )}
                        >
                          {isOk ? (
                            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                          ) : isDuplicate ? (
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          ) : (
                            <XCircle className="h-3.5 w-3.5 shrink-0" />
                          )}
                          <span>
                            HTTP {item.statusCode}{' '}
                            {isOk
                              ? 'OK'
                              : isDuplicate
                                ? 'Duplicate'
                                : item.outcome === 'ip_rejected'
                                  ? 'IP Blocked'
                                  : item.outcome === 'waf_blocked'
                                    ? 'WAF Blocked'
                                    : 'Rejected'}
                          </span>
                        </div>
                        <div className="mt-0.5 max-w-[190px] truncate text-[11px] text-slate-500 dark:text-neutral-400">
                          {(item.message || '').replace(' [Auto-Timestamped]', '')}
                        </div>
                      </td>

                      {/* Event & Type */}
                      <td className="px-3.5 py-2.5 align-top whitespace-nowrap">
                        <div className="font-mono font-semibold text-slate-900 dark:text-[#F5F2EE]">
                          {item.event || '—'}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 dark:text-neutral-400">
                          {isOk
                            ? isNonPayable
                              ? 'Milestone · Non-Payable (₹0)'
                              : 'Payable Conversion'
                            : item.outcome.replace(/_/g, ' ')}
                        </div>
                      </td>

                      {/* Click ID / Campaign */}
                      <td className="px-3.5 py-2.5 align-top">
                        <div className="font-mono font-medium text-[#C8280D] dark:text-[#FB923C]">
                          {item.clickId || '—'}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-neutral-400">
                          {item.campaignId || '—'}
                          {item.txnId && item.txnId !== '—'
                            ? ` · ${item.txnId}`
                            : ''}
                        </div>
                      </td>

                      {/* Timestamp Source */}
                      <td className="px-3.5 py-2.5 align-top whitespace-nowrap">
                        <div
                          className={cn(
                            'inline-flex items-center gap-1 font-medium',
                            isAutoTs
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-emerald-700 dark:text-emerald-400'
                          )}
                        >
                          <Clock className="h-3 w-3 shrink-0" />
                          <span>
                            {isAutoTs
                              ? 'Missing Client TS · Auto-Filled'
                              : 'Advertiser Supplied'}
                          </span>
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500 dark:text-neutral-400">
                          {formatUtcCompact(item.timestamp)}
                        </div>
                      </td>

                      {/* Protocol & Latency */}
                      <td className="px-3.5 py-2.5 align-top text-right whitespace-nowrap">
                        <div className="font-mono font-medium tabular-nums text-slate-800 dark:text-neutral-200">
                          {item.protocol} · {item.latencyMs} ms
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500 dark:text-neutral-400">
                          {item.clientIpMasked || '—'}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}
