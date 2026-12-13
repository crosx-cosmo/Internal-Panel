import React from 'react';
import { getHydratedPublicCatalogForSSR } from '@/lib/backend-tracking-engine';
import { PartnerReferralTrackerView } from '@/components/shared/partner-referral-tracker-view';

export const dynamic = 'force-dynamic';

type ReferralTrackerPageProps = {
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

export default async function UniversalReferralTrackerPage({
  searchParams,
}: ReferralTrackerPageProps) {
  const [resolvedParams, initialCatalog] = await Promise.all([
    searchParams,
    getHydratedPublicCatalogForSSR(),
  ]);

  const initialQuery = {
    campaignId:
      readParam(resolvedParams, 'campaign_id') || readParam(resolvedParams, 'cid'),
    offerId:
      readParam(resolvedParams, 'offer_id') || readParam(resolvedParams, 'oid'),
  };

  return (
    <PartnerReferralTrackerView
      initialCatalog={initialCatalog}
      initialQuery={initialQuery}
    />
  );
}
