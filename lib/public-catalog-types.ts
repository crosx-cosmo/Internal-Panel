import type { CampaignRecord, ExchangeRateTable } from './crosx-logic';
import type { TemplateRecord } from './mock-data';

export interface CustomReferralShortLinkConfig {
  shortCode: string;
  referralId: string;
  campaignId: string;
  offerId: string;
  referrerName: string;
  maskedReferrerName?: string;
  referrerUpi: string;
  maskedReferrerUpi: string;
  userPayoutInr: number;
  referrerPayoutInr: number;
  createdAt: string;
}

export interface HydratedPublicCatalog {
  campaigns: CampaignRecord[];
  templates: TemplateRecord[];
  exchangeRates: ExchangeRateTable;
  customReferralLinks: Record<string, CustomReferralShortLinkConfig>;
  matchedCustomReferral?: CustomReferralShortLinkConfig | null;
}
