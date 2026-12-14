'use client';

import React, { memo } from 'react';
import dynamic from 'next/dynamic';
import { motion, useReducedMotion } from 'motion/react';
import { AppShell } from '@/components/shared/app-shell';
import { useCrosXStore, type NavSectionId } from '@/lib/store-context';
import { DashboardView } from '@/components/modules/dashboard-view';
import { PostbackView } from '@/components/modules/postback-view';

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

const CHUNK_RELOAD_STORAGE_KEY = 'crosx_chunk_reload_at';

function isChunkLoadFailure(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { name?: string; message?: string };
  const name = err.name || '';
  const msg = err.message || '';
  return (
    name === 'ChunkLoadError' ||
    /ChunkLoadError|Loading chunk [\w-]+ failed|Failed to fetch dynamically imported module|CSS_CHUNK_LOAD_FAILED/i.test(
      msg
    )
  );
}

function loadModuleWithChunkRecovery<T>(loader: () => Promise<T>): () => Promise<T> {
  return async () => {
    try {
      return await loader();
    } catch (firstErr) {
      if (!isChunkLoadFailure(firstErr)) {
        throw firstErr;
      }
      await new Promise((resolve) => setTimeout(resolve, 350));
      try {
        return await loader();
      } catch (secondErr) {
        if (typeof window !== 'undefined' && isChunkLoadFailure(secondErr)) {
          try {
            const lastReload = Number(
              window.sessionStorage.getItem(CHUNK_RELOAD_STORAGE_KEY) || '0'
            );
            const now = Date.now();
            if (!Number.isFinite(lastReload) || now - lastReload > 15_000) {
              window.sessionStorage.setItem(CHUNK_RELOAD_STORAGE_KEY, String(now));
              window.location.reload();
              return new Promise<T>(() => {
                // Hold pending state while browser refreshes the updated chunk manifest
              });
            }
          } catch {
            // sessionStorage unavailable
          }
        }
        throw secondErr;
      }
    }
  };
}

const CampaignCreateView = dynamic(
  loadModuleWithChunkRecovery(() =>
    import('@/components/modules/campaign-create-view').then(
      (m) => m.CampaignCreateView
    )
  ),
  { loading: () => <ModuleLoadingFallback /> }
);
const CampaignListView = dynamic(
  loadModuleWithChunkRecovery(() =>
    import('@/components/modules/campaign-list-view').then(
      (m) => m.CampaignListView
    )
  ),
  { loading: () => <ModuleLoadingFallback /> }
);
const ReportsView = dynamic(
  loadModuleWithChunkRecovery(() =>
    import('@/components/modules/reports-view').then((m) => m.ReportsView)
  ),
  { loading: () => <ModuleLoadingFallback /> }
);
const CrmManagementView = dynamic(
  loadModuleWithChunkRecovery(() =>
    import('@/components/modules/crm-management-view').then(
      (m) => m.CrmManagementView
    )
  ),
  { loading: () => <ModuleLoadingFallback /> }
);
const TrackerView = dynamic(
  loadModuleWithChunkRecovery(() =>
    import('@/components/modules/tracker-view').then((m) => m.TrackerView)
  ),
  { loading: () => <ModuleLoadingFallback /> }
);
const PaymentsView = dynamic(
  loadModuleWithChunkRecovery(() =>
    import('@/components/modules/payments-view').then((m) => m.PaymentsView)
  ),
  { loading: () => <ModuleLoadingFallback /> }
);
const RevenueView = dynamic(
  loadModuleWithChunkRecovery(() =>
    import('@/components/modules/revenue-view').then((m) => m.RevenueView)
  ),
  { loading: () => <ModuleLoadingFallback /> }
);
const TemplateView = dynamic(
  loadModuleWithChunkRecovery(() =>
    import('@/components/modules/template-view').then((m) => m.TemplateView)
  ),
  { loading: () => <ModuleLoadingFallback /> }
);
const ProfileView = dynamic(
  loadModuleWithChunkRecovery(() =>
    import('@/components/modules/profile-view').then((m) => m.ProfileView)
  ),
  { loading: () => <ModuleLoadingFallback /> }
);
const ApiView = dynamic(
  loadModuleWithChunkRecovery(() =>
    import('@/components/modules/api-view').then((m) => m.ApiView)
  ),
  { loading: () => <ModuleLoadingFallback /> }
);
const SettingsView = dynamic(
  loadModuleWithChunkRecovery(() =>
    import('@/components/modules/settings-view').then((m) => m.SettingsView)
  ),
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
