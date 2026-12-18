'use client';

import React, { memo } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { AppShell } from '@/components/shared/app-shell';
import { useCrosXStore, type NavSectionId } from '@/lib/store-context';
import { DashboardView } from '@/components/modules/dashboard-view';
import { PostbackView } from '@/components/modules/postback-view';
import { CampaignCreateView } from '@/components/modules/campaign-create-view';
import { CampaignListView } from '@/components/modules/campaign-list-view';
import { ReportsView } from '@/components/modules/reports-view';
import { CrmManagementView } from '@/components/modules/crm-management-view';
import { TrackerView } from '@/components/modules/tracker-view';
import { PaymentsView } from '@/components/modules/payments-view';
import { RevenueView } from '@/components/modules/revenue-view';
import { TemplateView } from '@/components/modules/template-view';
import { ProfileView } from '@/components/modules/profile-view';
import { ApiView } from '@/components/modules/api-view';
import { SettingsView } from '@/components/modules/settings-view';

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
  | 'postback-webhooks'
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
const MemoPostbackWebhooksView = memo(function PostbackWebhooksSlot() {
  return <PostbackView subSection="webhooks" />;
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
  'postback-webhooks': MemoPostbackWebhooksView,
  'postback-ip': MemoPostbackIpView,
  'template-create': MemoTemplateCreateView,
  'template-all': MemoTemplateAllView,
  profile: ProfileView,
  api: ApiView,
  settings: SettingsView,
};

export default function CrosXAdminConsolePage() {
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
