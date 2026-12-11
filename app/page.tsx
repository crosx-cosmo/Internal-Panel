'use client';

import React, { useEffect, useState, memo } from 'react';
import { AppShell } from '@/components/shared/app-shell';
import { useCrosXStore, type NavSectionId } from '@/lib/store-context';
import { DashboardView } from '@/components/modules/dashboard-view';
import { CampaignCreateView } from '@/components/modules/campaign-create-view';
import { CampaignListView } from '@/components/modules/campaign-list-view';
import { ReportsView } from '@/components/modules/reports-view';
import { TrackerView } from '@/components/modules/tracker-view';
import { PostbackView } from '@/components/modules/postback-view';
import { TemplateView } from '@/components/modules/template-view';
import { ProfileView } from '@/components/modules/profile-view';
import { ApiView } from '@/components/modules/api-view';
import { SettingsView } from '@/components/modules/settings-view';
import { PaymentsView } from '@/components/modules/payments-view';
import { RevenueView } from '@/components/modules/revenue-view';

type KeepAliveSlot =
  | 'dashboard'
  | 'campaign-create'
  | 'campaign-all'
  | 'reports-submission'
  | 'reports-conversion'
  | 'management-tracker'
  | 'earning-payments'
  | 'earning-revenue'
  | 'postback-global'
  | 'postback-ip'
  | 'template-create'
  | 'template-all'
  | 'profile'
  | 'api'
  | 'settings';

function normalizeSlot(section: NavSectionId): KeepAliveSlot {
  if (section === 'management-referral') return 'dashboard';
  if (section === 'reports-click') return 'reports-submission';
  return section as KeepAliveSlot;
}

const MemoDashboardView = memo(DashboardView);
const MemoCampaignCreateView = memo(CampaignCreateView);
const MemoCampaignListView = memo(CampaignListView);
const MemoSubmissionReportsView = memo(function SubmissionReportsSlot() {
  return <ReportsView reportType="submission" />;
});
const MemoConversionReportsView = memo(function ConversionReportsSlot() {
  return <ReportsView reportType="conversion" />;
});
const MemoTrackerView = memo(TrackerView);
const MemoPaymentsView = memo(PaymentsView);
const MemoRevenueView = memo(RevenueView);
const MemoPostbackGlobalView = memo(function PostbackGlobalSlot() {
  return <PostbackView subSection="global" />;
});
const MemoPostbackIpView = memo(function PostbackIpSlot() {
  return <PostbackView subSection="ip" />;
});
const MemoTemplateCreateView = memo(function TemplateCreateSlot() {
  return <TemplateView subSection="create" />;
});
const MemoTemplateAllView = memo(function TemplateAllSlot() {
  return <TemplateView subSection="all" />;
});
const MemoProfileView = memo(ProfileView);
const MemoApiView = memo(ApiView);
const MemoSettingsView = memo(SettingsView);

const SLOT_COMPONENTS: Record<KeepAliveSlot, React.ComponentType> = {
  dashboard: MemoDashboardView,
  'campaign-create': MemoCampaignCreateView,
  'campaign-all': MemoCampaignListView,
  'reports-submission': MemoSubmissionReportsView,
  'reports-conversion': MemoConversionReportsView,
  'management-tracker': MemoTrackerView,
  'earning-payments': MemoPaymentsView,
  'earning-revenue': MemoRevenueView,
  'postback-global': MemoPostbackGlobalView,
  'postback-ip': MemoPostbackIpView,
  'template-create': MemoTemplateCreateView,
  'template-all': MemoTemplateAllView,
  profile: MemoProfileView,
  api: MemoApiView,
  settings: MemoSettingsView,
};

// Core modules pre-warmed silently during browser idle time for 0ms instant SPA transitions
const IDLE_PREWARM_SLOTS: KeepAliveSlot[] = [
  'dashboard',
  'campaign-all',
  'campaign-create',
  'reports-submission',
  'reports-conversion',
  'management-tracker',
  'earning-payments',
  'earning-revenue',
];

export default function CrosXInternalPanelPage() {
  const { activeSection } = useCrosXStore();
  const activeSlot = normalizeSlot(activeSection);

  const [mountedSlots, setMountedSlots] = useState<KeepAliveSlot[]>(() => [
    activeSlot,
  ]);

  // Keep every visited section mounted once so switching tabs is 0ms instant (true One-Time Loading SPA)
  useEffect(() => {
    setMountedSlots((prev) =>
      prev.includes(activeSlot) ? prev : [...prev, activeSlot]
    );
  }, [activeSlot]);

  // Background idle pre-warming of primary operational views after first paint
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const prewarm = () => {
      setMountedSlots((prev) => {
        const next = new Set(prev);
        for (const slot of IDLE_PREWARM_SLOTS) {
          next.add(slot);
        }
        return next.size === prev.length ? prev : Array.from(next);
      });
    };

    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(prewarm, { timeout: 1200 });
      return () => win.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(prewarm, 450);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <AppShell>
      {mountedSlots.map((slot) => {
        const SlotComponent = SLOT_COMPONENTS[slot];
        const isActive = slot === activeSlot;
        return (
          <section
            key={slot}
            aria-hidden={!isActive}
            className={isActive ? 'block' : 'hidden'}
          >
            <SlotComponent />
          </section>
        );
      })}
    </AppShell>
  );
}
