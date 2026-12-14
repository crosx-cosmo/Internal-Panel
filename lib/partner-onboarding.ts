import { z } from 'zod';

export const PARTNER_MODEL_OPTIONS = [
  { label: 'Affiliate Publisher', value: 'affiliate_publisher' },
  { label: 'Media Buyer / Performance Agency', value: 'media_buyer' },
  { label: 'Sub-Affiliate Network', value: 'sub_affiliate_network' },
  { label: 'Creator / Community Operator', value: 'creator_community' },
] as const;

export const TRAFFIC_CHANNEL_OPTIONS = [
  { label: 'Meta / Google / Native Paid Ads', value: 'paid_media' },
  { label: 'Telegram / WhatsApp Communities', value: 'messaging_communities' },
  { label: 'SEO / Editorial / Comparison Sites', value: 'seo_editorial' },
  { label: 'YouTube / Influencer Campaigns', value: 'influencer_video' },
  { label: 'In-App / SDK / Reward Inventory', value: 'in_app_sdk' },
] as const;

export const MONTHLY_VOLUME_OPTIONS = [
  { label: 'Under 500 conversions / month', value: 'under_500' },
  { label: '500 – 2,500 conversions / month', value: '500_to_2500' },
  { label: '2,500 – 10,000 conversions / month', value: '2500_to_10000' },
  { label: '10,000+ conversions / month (Enterprise)', value: '10000_plus' },
] as const;

export type PartnerModelValue = (typeof PARTNER_MODEL_OPTIONS)[number]['value'];
export type TrafficChannelValue = (typeof TRAFFIC_CHANNEL_OPTIONS)[number]['value'];
export type MonthlyVolumeValue = (typeof MONTHLY_VOLUME_OPTIONS)[number]['value'];

export interface PartnerOnboardingApplication {
  referenceId: string;
  fullName: string;
  workEmail: string;
  phone: string;
  companyName: string;
  partnerModel: PartnerModelValue;
  trafficChannel: TrafficChannelValue;
  monthlyVolume: MonthlyVolumeValue;
  websiteUrl: string;
  notes: string;
  submittedAt: string;
  status: 'under_review' | 'approved' | 'waitlisted';
}

function sanitizePlainText(input: string): string {
  return input
    .replace(/[<>]/g, '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const PartnerOnboardingSchema = z.object({
  fullName: z
    .string()
    .transform(sanitizePlainText)
    .pipe(z.string().min(2, 'Enter your full name (at least 2 characters).').max(80)),
  workEmail: z
    .string()
    .trim()
    .toLowerCase()
    .email('Enter a valid work or partner email address.')
    .max(120),
  phone: z
    .string()
    .trim()
    .transform((v) => v.replace(/[^\d+\-\s()]/g, '').trim())
    .pipe(
      z
        .string()
        .min(8, 'Enter a valid phone or WhatsApp number.')
        .max(20, 'Phone number is too long.')
    ),
  companyName: z
    .string()
    .transform(sanitizePlainText)
    .pipe(
      z
        .string()
        .min(2, 'Enter your company, agency, or channel name.')
        .max(100)
    ),
  partnerModel: z.enum([
    'affiliate_publisher',
    'media_buyer',
    'sub_affiliate_network',
    'creator_community',
  ]),
  trafficChannel: z.enum([
    'paid_media',
    'messaging_communities',
    'seo_editorial',
    'influencer_video',
    'in_app_sdk',
  ]),
  monthlyVolume: z.enum([
    'under_500',
    '500_to_2500',
    '2500_to_10000',
    '10000_plus',
  ]),
  websiteUrl: z
    .string()
    .trim()
    .max(240)
    .optional()
    .default('')
    .refine(
      (val) => {
        if (!val) return true;
        try {
          const parsed = new URL(
            /^https?:\/\//i.test(val) ? val : `https://${val}`
          );
          return (
            (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
            parsed.hostname.includes('.')
          );
        } catch {
          return false;
        }
      },
      { message: 'Enter a valid website, social profile, or channel URL.' }
    ),
  notes: z
    .string()
    .optional()
    .default('')
    .transform((v) => sanitizePlainText(v).slice(0, 500)),
  // Invisible honeypot field to silently drop automated spam submissions
  websiteConfirm: z.string().max(120).optional().default(''),
});

export type PartnerOnboardingInput = z.input<typeof PartnerOnboardingSchema>;

export function normalizePartnerWebsiteUrl(raw?: string): string {
  const clean = (raw || '').trim();
  if (!clean) return '';
  try {
    const withProto = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
    const parsed = new URL(withProto);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return '';
    return parsed.toString();
  } catch {
    return '';
  }
}

export function formatPartnerModelLabel(value: PartnerModelValue): string {
  return (
    PARTNER_MODEL_OPTIONS.find((opt) => opt.value === value)?.label ||
    'Affiliate Partner'
  );
}
