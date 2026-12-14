export type OutboundWebhookEventType =
  | 'conversion.approved'
  | 'conversion.pending'
  | 'conversion.rejected'
  | 'campaign.created'
  | 'campaign.updated'
  | 'campaign.status_changed'
  | 'campaign.alert_triggered'
  | 'submission.created'
  | 'webhook.test';

export const ALL_OUTBOUND_WEBHOOK_EVENTS: {
  id: OutboundWebhookEventType;
  label: string;
  category: 'conversion' | 'campaign';
  description: string;
}[] = [
  {
    id: 'conversion.approved',
    label: 'Conversion Approved',
    category: 'conversion',
    description: 'Fires immediately when an S2S, GET, Pixel, or CRM conversion is approved.',
  },
  {
    id: 'conversion.pending',
    label: 'Conversion Pending',
    category: 'conversion',
    description: 'Fires when a conversion postback enters pending verification.',
  },
  {
    id: 'conversion.rejected',
    label: 'Conversion Rejected / Chargeback',
    category: 'conversion',
    description: 'Fires when a conversion is rejected or reversed as a chargeback.',
  },
  {
    id: 'submission.created',
    label: 'Lead Submission Created',
    category: 'conversion',
    description: 'Fires when a user submits a campaign form with UPI and attribution details.',
  },
  {
    id: 'campaign.created',
    label: 'Campaign Created',
    category: 'campaign',
    description: 'Fires when a new campaign is created or published in the panel.',
  },
  {
    id: 'campaign.updated',
    label: 'Campaign Updated',
    category: 'campaign',
    description: 'Fires when campaign payouts, caps, or tracking settings are modified.',
  },
  {
    id: 'campaign.status_changed',
    label: 'Campaign Status Changed',
    category: 'campaign',
    description: 'Fires when a campaign transitions between Active, Paused, Draft, or Ended.',
  },
  {
    id: 'campaign.alert_triggered',
    label: 'Campaign Event Alert',
    category: 'campaign',
    description: 'Fires when a cap threshold, rejection spike, or low-CR campaign alert triggers.',
  },
];

export interface OutboundWebhookEndpoint {
  id: string;
  name: string;
  url: string;
  method: 'POST' | 'GET';
  events: OutboundWebhookEventType[];
  /** Empty array = subscribed to all campaigns; non-empty = scoped to matching campaignIds */
  campaignIds: string[];
  enabled: boolean;
  signingSecret: string;
  timeoutMs: number;
  maxRetries: number;
  customHeaders?: Record<string, string>;
  createdAt: string;
  updatedAt: string;
  lastTriggeredAt?: string | null;
  lastStatus?: 'delivered' | 'failed' | 'blocked' | null;
  successCount: number;
  failureCount: number;
}

export interface OutboundWebhookDeliveryLog {
  id: string;
  webhookId: string;
  webhookName: string;
  eventType: OutboundWebhookEventType;
  targetUrl: string;
  method: 'POST' | 'GET';
  status: 'delivered' | 'failed' | 'blocked';
  httpStatus: number | null;
  attempts: number;
  latencyMs: number;
  campaignId?: string;
  conversionId?: string;
  errorMessage?: string | null;
  responseSnippet?: string | null;
  signaturePreview?: string | null;
  payloadSummary: Record<string, unknown>;
  dispatchedAt: string;
}

export interface WebhookEventEnvelope {
  id: string;
  event: OutboundWebhookEventType;
  occurred_at: string;
  source: 'crosx.tracking.engine';
  data: Record<string, unknown>;
}
