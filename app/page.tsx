'use client';

import React, { memo } from 'react';
import dynamic from 'next/dynamic';
import { motion, useReducedMotion } from 'motion/react';
import { AppShell } from '@/components/shared/app-shell';
import { useCrosXStore, type NavSectionId } from '@/lib/store-context';
import { DashboardView } from '@/components/modules/dashboard-view';

function ModuleLoadingFallback() {
  return (
    <div className="space-y-4 py-2 animate-pulse">
      <div className="h-7 w-56 rounded-xl bg-black/[0.06] dark:bg-white/[0.08]" />
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="h-28 rounded-2xl bg-black/[0.04] dark:bg-white/[0.05]" />
        <div className="h-28 rounded-2xl bg-black/[0.04] dark:bg-white/[0.05]" />
        <div className="h-28 rounded-2xl bg-black/[0.04] dark:bg-white/[0.05]" />
      </div>
      <div className="h-72 rounded-2xl bg-black/[0.04] dark:bg-white/[0.05]" />
    </div>
  );
}

const CampaignCreateView = dynamic(
  () =>
    import('@/components/modules/campaign-create-view').then(
      (m) => m.CampaignCreateView
    ),
  { loading: () => <ModuleLoadingFallback /> }
);
const CampaignListView = dynamic(
  () =>
    import('@/components/modules/campaign-list-view').then(
      (m) => m.CampaignListView
    ),
  { loading: () => <ModuleLoadingFallback /> }
);
const ReportsView = dynamic(
  () =>
    import('@/components/modules/reports-view').then((m) => m.ReportsView),
  { loading: () => <ModuleLoadingFallback /> }
);
const CrmManagementView = dynamic(
  () =>
    import('@/components/modules/crm-management-view').then(
      (m) => m.CrmManagementView
    ),
  { loading: () => <ModuleLoadingFallback /> }
);
const TrackerView = dynamic(
  () =>
    import('@/components/modules/tracker-view').then((m) => m.TrackerView),
  { loading: () => <ModuleLoadingFallback /> }
);
const PaymentsView = dynamic(
  () =>
    import('@/components/modules/payments-view').then((m) => m.PaymentsView),
  { loading: () => <ModuleLoadingFallback /> }
);
const RevenueView = dynamic(
  () =>
    import('@/components/modules/revenue-view').then((m) => m.RevenueView),
  { loading: () => <ModuleLoadingFallback /> }
);
const PostbackView = dynamic(
  () =>
    import('@/components/modules/postback-view').then((m) => m.PostbackView),
  { loading: () => <ModuleLoadingFallback /> }
);
const TemplateView = dynamic(
  () =>
    import('@/components/modules/template-view').then((m) => m.TemplateView),
  { loading: () => <ModuleLoadingFallback /> }
);
const ProfileView = dynamic(
  () =>
    import('@/components/modules/profile-view').then((m) => m.ProfileView),
  { loading: () => <ModuleLoadingFallback /> }
);
const ApiView = dynamic(
  () => import('@/components/modules/api-view').then((m) => m.ApiView),
  { loading: () => <ModuleLoadingFallback /> }
);
const SettingsView = dynamic(
  () =>
    import('@/components/modules/settings-view').then((m) => m.SettingsView),
  { loading: () => <ModuleLoadingFallback /> }
);

type ActivePanelSlot =
  | 'dashboard'
  | 'campaign-create'
  | 'campaign-all'
  | 'reports-submission'
  | 'reports-conversion'
  | 'reports-crm'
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

function normalizeSlot(section: NavSectionId): ActivePanelSlot {
  if (section === 'management-referral') return 'dashboard';
  if (section === 'reports-click') return 'reports-submission';
  return section as ActivePanelSlot;
}

const MemoDashboardView = memo(DashboardView);
const MemoSubmissionReportsView = memo(function SubmissionReportsSlot() {
  return <ReportsView reportType="submission" />;
});
const MemoConversionReportsView = memo(function ConversionReportsSlot() {
  return <ReportsView reportType="conversion" />;
});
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

const SLOT_COMPONENTS: Record<ActivePanelSlot, React.ComponentType> = {
  dashboard: MemoDashboardView,
  'campaign-create': CampaignCreateView,
  'campaign-all': CampaignListView,
  'reports-submission': MemoSubmissionReportsView,
  'reports-conversion': MemoConversionReportsView,
  'reports-crm': CrmManagementView,
  'management-tracker': TrackerView,
  'earning-payments': PaymentsView,
  'earning-revenue': RevenueView,
  'postback-global': MemoPostbackGlobalView,
  'postback-ip': MemoPostbackIpView,
  'template-create': MemoTemplateCreateView,
  'template-all': MemoTemplateAllView,
  profile: ProfileView,
  api: ApiView,
  settings: SettingsView,
};

export default function CrosXCampaignPlatformPage() {
  const { activeSection } = useCrosXStore();
  const prefersReducedMotion = Boolean(useReducedMotion());
  const activeSlot = normalizeSlot(activeSection);
  const ActiveSlotComponent = SLOT_COMPONENTS[activeSlot] || MemoDashboardView;

  return (
    <AppShell>
      <motion.section
        key={activeSlot}
        initial={prefersReducedMotion ? false : { opacity: 0.9, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.14, ease: [0.22, 1, 0.36, 1] }}
      >
        <ActiveSlotComponent />
      </motion.section>
    </AppShell>
  );
}
