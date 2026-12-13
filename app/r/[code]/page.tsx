import React from 'react';
import { PartnerReferralGeneratorView } from '@/components/shared/partner-referral-generator-view';
import { getHydratedPublicCatalogForSSR } from '@/lib/backend-tracking-engine';

export const dynamic = 'force-dynamic';

export default async function PartnerReferralGeneratorPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  const normalizedCode = (code || '').trim().toLowerCase();
  const initialCatalog = await getHydratedPublicCatalogForSSR(normalizedCode);

  return (
    <PartnerReferralGeneratorView
      shortCode={normalizedCode}
      initialCatalog={initialCatalog}
    />
  );
}
