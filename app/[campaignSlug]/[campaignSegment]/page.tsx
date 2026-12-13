import React from 'react';
import { notFound } from 'next/navigation';
import { CampaignSubmissionPortalView } from '@/components/shared/campaign-submission-portal-view';
import { getHydratedPublicCatalogForSSR } from '@/lib/backend-tracking-engine';

export const dynamic = 'force-dynamic';

export default async function CampaignSlugSubmissionPage({
  params,
  searchParams,
}: {
  params: Promise<{ campaignSlug: string; campaignSegment: string }>;
  searchParams: Promise<{ ref?: string; r?: string }>;
}) {
  const { campaignSlug, campaignSegment } = await params;
  const resolvedSearch = await searchParams;

  if (!campaignSegment || campaignSegment.toLowerCase() !== 'campaign') {
    notFound();
  }

  const refCode = (resolvedSearch?.ref || resolvedSearch?.r || '')
    .trim()
    .toLowerCase();

  const initialCatalog = await getHydratedPublicCatalogForSSR(refCode);

  return (
    <CampaignSubmissionPortalView
      campaignSlug={campaignSlug}
      refCode={refCode}
      initialCatalog={initialCatalog}
    />
  );
}
