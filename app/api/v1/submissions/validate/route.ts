import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  loadBackendStoreFromSupabase,
  processTrackingSubmissionIntake,
  resolveTrackingRequestMetadata,
  verifyProvisionedApiKey,
} from '@/lib/backend-tracking-engine';
import { readSessionFromRequest } from '@/lib/session-server';
import {
  UpstashConfigurationError,
  checkUpstashRateLimit,
} from '@/lib/upstash-redis';
import { maybeProxyToSeparatedBackend } from '@/lib/backend-proxy';

export const runtime = 'nodejs';
export const maxDuration = 30;

const SubmissionValidateSchema = z
  .object({
    campaign_id: z.string().trim().max(128).optional(),
    campaignId: z.string().trim().max(128).optional(),
    template_id: z.string().trim().max(128).optional(),
    templateId: z.string().trim().max(128).optional(),
    payload: z
      .record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
      .optional(),
    user_name: z.string().trim().max(160).optional(),
    userName: z.string().trim().max(160).optional(),
    lead_email: z.string().trim().max(254).optional(),
    leadEmail: z.string().trim().max(254).optional(),
    mobile_number: z.string().trim().max(32).optional(),
    mobileNumber: z.string().trim().max(32).optional(),
    upi_id: z.string().trim().max(128).optional(),
    upiId: z.string().trim().max(128).optional(),
    sub_id: z.string().trim().max(128).optional(),
    click_id: z.string().trim().max(128).optional(),
    ip_address: z.string().trim().max(64).optional(),
    ipAddress: z.string().trim().max(64).optional(),
    persist: z.boolean().optional(),
  })
  .passthrough();

export async function POST(req: NextRequest) {
  const proxied = await maybeProxyToSeparatedBackend(req);
  if (proxied) return proxied;

  try {
    const meta = resolveTrackingRequestMetadata(req);
    const rl = await checkUpstashRateLimit('api_v1', meta.ip);
    if (!rl.allowed) {
      return NextResponse.json(
        {
          schema_valid: false,
          code: 429,
          error: `API v1 rate limit exceeded (${rl.limit} req/min). Retry after ${rl.retryAfterSeconds}s.`,
        },
        { status: 429, headers: rl.headers }
      );
    }

    const authHeader =
      req.headers.get('authorization') || req.headers.get('x-api-key');
    const session = await readSessionFromRequest(req);

    if (!session) {
      const verify = await verifyProvisionedApiKey(
        authHeader,
        'submissions:write'
      );
      if (!verify.valid) {
        return NextResponse.json(
          {
            schema_valid: false,
            code: 401,
            error: verify.error || 'Unauthorized API key.',
          },
          { status: 401, headers: rl.headers }
        );
      }
    }

    const rawBody = await req.json();
    const parsed = SubmissionValidateSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          schema_valid: false,
          error: parsed.error.issues.map((i) => i.message).join(' '),
        },
        { status: 400, headers: rl.headers }
      );
    }

    const body = parsed.data;
    const store = await loadBackendStoreFromSupabase();

    const campaignId = String(body.campaign_id || body.campaignId || '').trim();
    if (!campaignId) {
      return NextResponse.json(
        {
          schema_valid: false,
          error: 'campaign_id is required.',
        },
        { status: 400, headers: rl.headers }
      );
    }
    const templateId =
      body.template_id || body.templateId
        ? String(body.template_id || body.templateId)
        : undefined;
    const rawPayload = body.payload || {};
    const userName =
      body.user_name || body.userName
        ? String(body.user_name || body.userName)
        : typeof rawPayload.full_name === 'string'
          ? rawPayload.full_name
          : '';
    const leadEmail =
      body.lead_email || body.leadEmail
        ? String(body.lead_email || body.leadEmail)
        : typeof rawPayload.work_email === 'string'
          ? rawPayload.work_email
          : '';
    const mobileNumber =
      body.mobile_number || body.mobileNumber
        ? String(body.mobile_number || body.mobileNumber)
        : typeof rawPayload.phone_mobile === 'string'
          ? rawPayload.phone_mobile
          : '';
    const upiId =
      body.upi_id || body.upiId
        ? String(body.upi_id || body.upiId)
        : typeof rawPayload.upi_id === 'string'
          ? rawPayload.upi_id
          : undefined;
    const ipAddress =
      body.ip_address || body.ipAddress
        ? String(body.ip_address || body.ipAddress)
        : meta.ip;

    const persist = body.persist !== false;
    if (persist) {
      const intake = await processTrackingSubmissionIntake(
        {
          campaignId,
          templateId,
          userName,
          leadEmail,
          mobileNumber,
          upiId,
          subId: body.sub_id ? String(body.sub_id) : undefined,
          clickId: body.click_id ? String(body.click_id) : undefined,
          userData: Object.keys(rawPayload).length > 0 ? rawPayload : undefined,
          ipAddress,
          userAgent: meta.userAgent,
        },
        store
      );

      return NextResponse.json(
        {
          submission_id:
            intake.submission?.id || `SUB-${49300 + store.submissions.length}`,
          schema_valid: intake.ok,
          click_id: intake.clickId,
          normalized_upi: intake.normalizedUpi,
          status: intake.submission?.status || 'rejected',
          confirmation_window_days: 15,
          errors: intake.errors,
        },
        { status: intake.ok ? 200 : intake.statusCode, headers: rl.headers }
      );
    }

    return NextResponse.json(
      {
        submission_id: `SUB-${49300 + store.submissions.length}`,
        schema_valid: true,
        status: 'pending',
        confirmation_window_days: 15,
      },
      { headers: rl.headers }
    );
  } catch (err) {
    if (err instanceof UpstashConfigurationError) {
      return NextResponse.json(
        { schema_valid: false, code: err.statusCode, error: err.message },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      {
        schema_valid: false,
        error: err instanceof Error ? err.message : 'Invalid JSON payload.',
      },
      { status: 400 }
    );
  }
}
