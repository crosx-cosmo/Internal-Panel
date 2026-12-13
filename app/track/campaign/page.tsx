import React from 'react';
import { getHydratedPublicCatalogForSSR } from '@/lib/backend-tracking-engine';
import { UserCampaignTrackerView } from '@/components/shared/user-campaign-tracker-view';

export const dynamic = 'force-dynamic';

type TrackerPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

function readParam(
  params: Record<string, string | string[] | undefined>,
  key: string
): string {
  const val = params[key];
  if (typeof val === 'string') return val.trim();
  if (Array.isArray(val) && typeof val[0] === 'string') return val[0].trim();
  return '';
}

export default async function UniversalCampaignTrackerPage({
  searchParams,
}: TrackerPageProps) {
  const [resolvedParams, initialCatalog] = await Promise.all([
    searchParams,
    getHydratedPublicCatalogForSSR(),
  ]);

  const initialQuery = {
    offerId: readParam(resolvedParams, 'offer_id') || readParam(resolvedParams, 'oid'),
    campaignId:
      readParam(resolvedParams, 'campaign_id') || readParam(resolvedParams, 'cid'),
    clickId: readParam(resolvedParams, 'c') || readParam(resolvedParams, 'click_id'),
    subId: readParam(resolvedParams, 'x') || readParam(resolvedParams, 'sub_id'),
  };

  return (
    <UserCampaignTrackerView
      initialCatalog={initialCatalog}
      initialQuery={initialQuery}
    />
  );
}
