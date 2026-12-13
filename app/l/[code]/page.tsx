import React from 'react';
import { CampaignSubmissionPortalView } from '@/components/shared/campaign-submission-portal-view';
import { getHydratedPublicCatalogForSSR } from '@/lib/backend-tracking-engine';

export const dynamic = 'force-dynamic';

export default async function LegacyShortCampaignSubmissionPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const normalizedCode = (code || '').trim().toLowerCase();
  const initialCatalog = await getHydratedPublicCatalogForSSR(normalizedCode);

  return (
    <CampaignSubmissionPortalView
      legacyCode={normalizedCode}
      initialCatalog={initialCatalog}
    />
  );
}
