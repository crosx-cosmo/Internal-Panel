'use client';

import React, { useState, useMemo, useEffect } from 'react';
import {
  Radar,
  MousePointerClick,
  Users,
  Plus,
  Copy,
  Check,
  ExternalLink,
  Share2,
  ShieldCheck,
} from 'lucide-react';
import Link from 'next/link';
import { useCrosXStore } from '@/lib/store-context';
import {
  calculateUniversalTrackerKpis,
  buildUniversalShareableTrackerLinks,
  buildExampleTrackingUrl,
  formatCompactNumber,
  type TrackingMethod,
} from '@/lib/crosx-logic';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input, Label } from '@/components/ui/input';
import { ThemedSelect } from '@/components/ui/themed-select';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog';
import { toast } from 'sonner';

const METHOD_FILTER_OPTIONS = [
  { label: 'All Tracking Methods', value: 'all' },
  { label: 'S2S (Server-to-Server)', value: 'S2S' },
  { label: 'GET Redirect', value: 'GET' },
  { label: 'Browser Pixel', value: 'Browser Pixel' },
  { label: 'CRM Webhook', value: 'CRM' },
  { label: 'Offer Code', value: 'Offer Code' },
];

export function TrackerView() {
  const {
    trackers,
    campaigns,
    trackerOpenEvents,
    addTracker,
  } = useCrosXStore();

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [runtimeOrigin, setRuntimeOrigin] = useState<string>(
    'https://admin.as.crosx.in'
  );

  // Create Tracker Modal State
  const [createModalOpen, setCreateModalOpen] = useState(false);
  const [trackerName, setTrackerName] = useState('');
  const [selectedCampaignId, setSelectedCampaignId] = useState(
    campaigns[0]?.id ?? 'CMP-8492'
  );
  const [partnerSource, setPartnerSource] = useState('pub_aff_partner');
  const [trackingMethod, setTrackingMethod] = useState<TrackingMethod>('S2S');
  const [postbackCallbackUrl, setPostbackCallbackUrl] = useState(
    'https://admin.as.crosx.in/api/tracking/engine?click_id={c}&sub_id={x}&payout={payout}&event={event}'
  );

  const shareableLinks = useMemo(
    () => buildUniversalShareableTrackerLinks(runtimeOrigin),
    [runtimeOrigin]
  );

  const universalKpis = useMemo(
    () =>
      calculateUniversalTrackerKpis(trackers, trackerOpenEvents, campaigns),
    [trackers, trackerOpenEvents, campaigns]
  );

  const selectedCampaign = useMemo(
    () =>
      campaigns.find((c) => c.id === selectedCampaignId) ?? campaigns[0],
    [campaigns, selectedCampaignId]
  );

  const previewTrackingUrl = useMemo(
    () =>
      buildExampleTrackingUrl(
        trackingMethod,
        selectedCampaign?.offerId || 'OFR-8492'
      ),
    [trackingMethod, selectedCampaign]
  );

  const handleCopyUrl = (url: string, id: string, label: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(url).catch(() => {});
    }
    setCopiedId(id);
    toast.success(`Copied ${label} URL to clipboard`);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const handleCreateTrackerSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!trackerName.trim() || trackerName.trim().length < 3) {
      toast.error('Enter a tracker name (at least 3 characters)');
      return;
    }
    if (!partnerSource.trim()) {
      toast.error('Enter a partner or referral source identifier');
      return;
    }

    const created = addTracker({
      name: trackerName.trim(),
      campaignId: selectedCampaign.id,
      offerId: selectedCampaign.offerId,
      campaignName: selectedCampaign.name,
      trackingMethod,
      partnerSource: partnerSource.trim(),
      primarySubIdParam: 'x',
      secondarySubIds: ['x1', 'x2'],
      trackingUrl: previewTrackingUrl,
      postbackCallbackUrl: postbackCallbackUrl.trim(),
      status: 'active',
    });

    toast.success(`Provisioned tracker ${created.id} (${created.offerId})`);
    setCreateModalOpen(false);
    setTrackerName('');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
            Attribution & Referral Tracker Management
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Provision S2S, Redirect, Pixel, CRM, and Offer Code tracking links with dynamic Sub-ID macros and shareable public tracker experiences.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={shareableLinks.campaignTrackerRoute}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-black/[0.06] bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/[0.08] dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <span>Universal Campaign Tracker</span>
            <ExternalLink className="h-3 w-3 text-[#D92D10] dark:text-[#FB7A24]" />
          </Link>
          <Link
            href={shareableLinks.referralTrackerRoute}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-8 items-center gap-1.5 rounded-md border border-black/[0.06] bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-white/[0.08] dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <span>Universal Referral Tracker</span>
            <ExternalLink className="h-3 w-3 text-amber-600 dark:text-amber-400" />
          </Link>
          <Button
            type="button"
            size="sm"
            onClick={() => setCreateModalOpen(true)}
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Provision Tracker</span>
          </Button>
        </div>
      </div>

      {/* 3 Primary Attribution Tracker KPI Cards */}
      <div
        className="grid grid-cols-1 gap-4 md:grid-cols-3"
        data-testid="attribution-tracker-kpi-grid"
      >
        <Card data-testid="kpi-universal-campaign-tracker-clicks">
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
              <span>1. Universal Campaign Tracker Clicks</span>
              <MousePointerClick className="h-4 w-4 text-[#D92D10] dark:text-[#FB7A24]" />
            </div>
            <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {formatCompactNumber(universalKpis.universalCampaignTrackerClicks)}
            </div>
            <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>
                Deduplicated opens ({universalKpis.universalCampaignTrackerTotalVisits} total visits)
              </span>
              <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                {universalKpis.universalCampaignTrackerBotFiltered} bots filtered
              </span>
            </div>
          </CardContent>
        </Card>

        <Card data-testid="kpi-referral-tracker-clicks">
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
              <span>2. Referral Tracker Clicks</span>
              <Users className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            </div>
            <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {formatCompactNumber(universalKpis.referralTrackerClicks)}
            </div>
            <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>
                Deduplicated opens ({universalKpis.referralTrackerTotalVisits} total visits)
              </span>
              <span className="font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                {universalKpis.referralTrackerBotFiltered} bots filtered
              </span>
            </div>
          </CardContent>
        </Card>

        <Card data-testid="kpi-active-trackers">
          <CardContent className="p-4">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
              <span>3. Active Trackers</span>
              <Radar className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
            </div>
            <div className="mt-2 font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
              {universalKpis.activeTrackers}
            </div>
            <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
              <span>
                {universalKpis.activeTrackers} active of {universalKpis.totalTrackers} provisioned
              </span>
              <span className="font-mono text-[10px] text-[#D92D10] dark:text-[#FB7A24]">
                Live campaign routing
              </span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Directly Shareable Universal Tracker Links */}
      <Card
        data-testid="shareable-universal-trackers-card"
      >
        <CardContent className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between border-b border-black/[0.04] pb-3 dark:border-white/[0.06]">
            <div className="flex items-start gap-2.5">
              <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[#FDBA74]/60 bg-[#FFF3EC] text-[#D92D10] dark:border-[#E03609]/40 dark:bg-[#E03609]/20 dark:text-[#FB7A24]">
                <Share2 className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  Directly Shareable Universal Tracker Links
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Publicly accessible user-facing tracker URLs suitable for sharing on WhatsApp, Telegram, Instagram, and partner websites. Opens directly without admin login.
                </p>
              </div>
            </div>
            <div className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50/70 px-2.5 py-1 text-[11px] font-medium text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/30 dark:text-emerald-400">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Public Routes · Bot-Filtered 30m Dedup</span>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {/* A. Universal Campaign Tracker */}
            <div
              className="rounded-xl border border-black/[0.04] bg-[#FAF8F5] p-3.5 space-y-2.5 dark:border-white/[0.06] dark:bg-[#090D16]/80"
              data-testid="shareable-campaign-tracker-box"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white">
                    A. Universal Campaign Tracker
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Allows users to select an eligible campaign, submit their UPI ID, and inspect their live event timeline.
                  </div>
                </div>
                <span className="shrink-0 rounded border border-[#FDBA74]/60 bg-[#FFF3EC] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#B9160A] dark:border-[#E03609]/40 dark:bg-[#E03609]/15 dark:text-[#FB7A24]">
                  /track/campaign
                </span>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <input
                  type="text"
                  readOnly
                  aria-label="Shareable Universal Campaign Tracker URL"
                  data-testid="universal-campaign-tracker-url-input"
                  value={shareableLinks.campaignTrackerUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="h-8 w-full flex-1 rounded-md border border-black/[0.06] bg-white px-2.5 font-mono text-xs text-slate-800 focus:outline-none dark:border-white/[0.08] dark:bg-slate-900 dark:text-slate-100"
                />
                <div className="flex items-center gap-1.5 shrink-0">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="copy-universal-campaign-tracker-btn"
                    onClick={() =>
                      handleCopyUrl(
                        shareableLinks.campaignTrackerUrl,
                        'shareable-campaign-tracker',
                        'Universal Campaign Tracker'
                      )
                    }
                    className="h-8 px-2.5 text-xs"
                  >
                    {copiedId === 'shareable-campaign-tracker' ? (
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {copiedId === 'shareable-campaign-tracker'
                        ? 'Copied'
                        : 'Copy Link'}
                    </span>
                  </Button>
                  <Link
                    href={shareableLinks.campaignTrackerRoute}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="open-universal-campaign-tracker-btn"
                    className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#E03609] px-3 text-xs font-semibold text-white hover:bg-[#B9160A]"
                  >
                    <span>Open Tracker</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            </div>

            {/* B. Universal Referral Tracker */}
            <div
              className="rounded-xl border border-black/[0.04] bg-[#FAF8F5] p-3.5 space-y-2.5 dark:border-white/[0.06] dark:bg-[#090D16]/80"
              data-testid="shareable-referral-tracker-box"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-slate-900 dark:text-white">
                    B. Universal Referral Tracker
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Allows referrers to select eligible referral campaigns, enroll friends, and track verified INR referral payouts.
                  </div>
                </div>
                <span className="shrink-0 rounded border border-amber-200 bg-amber-50 px-2 py-0.5 font-mono text-[10px] font-semibold text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/40 dark:text-amber-400">
                  /track/referral
                </span>
              </div>

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <input
                  type="text"
                  readOnly
                  aria-label="Shareable Universal Referral Tracker URL"
                  data-testid="universal-referral-tracker-url-input"
                  value={shareableLinks.referralTrackerUrl}
                  onFocus={(e) => e.currentTarget.select()}
                  className="h-8 w-full flex-1 rounded-md border border-black/[0.06] bg-white px-2.5 font-mono text-xs text-slate-800 focus:outline-none dark:border-white/[0.08] dark:bg-slate-900 dark:text-slate-100"
                />
                <div className="flex items-center gap-1.5 shrink-0">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    data-testid="copy-universal-referral-tracker-btn"
                    onClick={() =>
                      handleCopyUrl(
                        shareableLinks.referralTrackerUrl,
                        'shareable-referral-tracker',
                        'Universal Referral Tracker'
                      )
                    }
                    className="h-8 px-2.5 text-xs"
                  >
                    {copiedId === 'shareable-referral-tracker' ? (
                      <Check className="h-3.5 w-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {copiedId === 'shareable-referral-tracker'
                        ? 'Copied'
                        : 'Copy Link'}
                    </span>
                  </Button>
                  <Link
                    href={shareableLinks.referralTrackerRoute}
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="open-universal-referral-tracker-btn"
                    className="inline-flex h-8 items-center gap-1.5 rounded-md bg-amber-600 px-3 text-xs font-semibold text-white hover:bg-amber-700"
                  >
                    <span>Open Tracker</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Provision New Tracker Modal */}
      <Dialog open={createModalOpen} onOpenChange={setCreateModalOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Provision Attribution & Referral Tracker</DialogTitle>
            <DialogDescription>
              Generate a dedicated S2S, Redirect, Pixel, CRM, or Offer Code endpoint bound to a CrosX Offer ID.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateTrackerSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="trk-name">Tracker Name / Placement Label</Label>
              <Input
                id="trk-name"
                placeholder="e.g. FinPartners S2S High-Intent Router"
                value={trackerName}
                onChange={(e) => setTrackerName(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="trk-campaign">Linked Campaign & Offer ID</Label>
                <ThemedSelect
                  id="trk-campaign"
                  ariaLabel="Linked Campaign"
                  value={selectedCampaignId}
                  onValueChange={(val) => {
                    setSelectedCampaignId(val);
                    const found = campaigns.find((c) => c.id === val);
                    if (found) {
                      setTrackingMethod(found.trackingMethod);
                    }
                  }}
                  options={campaigns.map((c) => ({
                    label: `${c.name} (${c.offerId})`,
                    value: c.id,
                  }))}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="trk-method">Tracking Method</Label>
                <ThemedSelect
                  id="trk-method"
                  ariaLabel="Tracking Method"
                  value={trackingMethod}
                  onValueChange={(val) =>
                    setTrackingMethod(val as TrackingMethod)
                  }
                  options={METHOD_FILTER_OPTIONS.filter(
                    (o) => o.value !== 'all'
                  )}
                  searchable={false}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="trk-source">Partner / Referral Source ID</Label>
              <Input
                id="trk-source"
                placeholder="e.g. pub_aff_northstar"
                value={partnerSource}
                onChange={(e) => setPartnerSource(e.target.value)}
                className="font-mono text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <Label>Generated Ingress Tracking URL (Live Preview)</Label>
              <div className="rounded-lg border border-slate-200 bg-slate-950 p-3 font-mono text-[11px] text-emerald-400 break-all dark:border-slate-800">
                {previewTrackingUrl}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="trk-callback">
                Partner Postback Callback URL
              </Label>
              <Input
                id="trk-callback"
                value={postbackCallbackUrl}
                onChange={(e) => setPostbackCallbackUrl(e.target.value)}
                className="font-mono text-xs"
              />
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
                <Plus className="h-3.5 w-3.5" />
                <span>Provision Tracker</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}

