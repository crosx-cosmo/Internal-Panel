import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PartnerOnboardingSchema,
  normalizePartnerWebsiteUrl,
  formatPartnerModelLabel,
} from './partner-onboarding';

test('PartnerOnboardingSchema validates valid applications, strips HTML/control chars, and rejects invalid inputs', () => {
  const valid = PartnerOnboardingSchema.safeParse({
    fullName: '  Rohan <script>Mehta</script>  ',
    workEmail: '  ROHAN@FinScale.IN ',
    phone: '+91 98765-43210',
    companyName: 'FinScale Media',
    partnerModel: 'media_buyer',
    trafficChannel: 'paid_media',
    monthlyVolume: '2500_to_10000',
    websiteUrl: 'finscale.in',
    notes: 'Looking for BFSI offers\nwith S2S postbacks',
  });

  assert.equal(valid.success, true);
  if (valid.success) {
    assert.equal(valid.data.workEmail, 'rohan@finscale.in');
    assert.equal(valid.data.fullName.includes('<'), false);
    assert.equal(valid.data.fullName.includes('>'), false);
    assert.equal(
      normalizePartnerWebsiteUrl(valid.data.websiteUrl),
      'https://finscale.in/'
    );
    assert.equal(
      formatPartnerModelLabel(valid.data.partnerModel),
      'Media Buyer / Performance Agency'
    );
  }

  const badEmail = PartnerOnboardingSchema.safeParse({
    fullName: 'Rohan Mehta',
    workEmail: 'not-an-email',
    phone: '+91 9876543210',
    companyName: 'FinScale',
    partnerModel: 'affiliate_publisher',
    trafficChannel: 'seo_editorial',
    monthlyVolume: 'under_500',
  });
  assert.equal(badEmail.success, false);

  const badUrl = PartnerOnboardingSchema.safeParse({
    fullName: 'Rohan Mehta',
    workEmail: 'rohan@finscale.in',
    phone: '+91 9876543210',
    companyName: 'FinScale',
    partnerModel: 'affiliate_publisher',
    trafficChannel: 'seo_editorial',
    monthlyVolume: 'under_500',
    websiteUrl: 'javascript:alert(1)',
  });
  assert.equal(badUrl.success, false);
  assert.equal(normalizePartnerWebsiteUrl('javascript:alert(1)'), '');
});
