import { NextRequest, NextResponse } from 'next/server';
import {
  getBackendStore,
  processTrackingSubmissionIntake,
  resolveTrackingRequestMetadata,
  verifyProvisionedApiKey,
} from '@/lib/backend-tracking-engine';
import { readSessionFromRequest } from '@/lib/session-server';

export async function POST(req: NextRequest) {
  const authHeader =
    req.headers.get('authorization') || req.headers.get('x-api-key');
  const session = readSessionFromRequest(req);

  if (!session) {
    const verify = verifyProvisionedApiKey(authHeader);
    if (!verify.valid) {
      return NextResponse.json(
        {
          schema_valid: false,
          code: 401,
          error: verify.error || 'Unauthorized API key.',
        },
        { status: 401 }
      );
    }
  }

  try {
    const body = (await req.json()) as Record<string, unknown>;
    const meta = resolveTrackingRequestMetadata(req);
    const store = getBackendStore();

    const campaignId = String(body.campaign_id || body.campaignId || 'CMP-8492');
    const templateId = body.template_id || body.templateId ? String(body.template_id || body.templateId) : undefined;
    const rawPayload = (body.payload || {}) as Record<string, string | number | boolean>;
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
      const intake = processTrackingSubmissionIntake({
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
      });

      return NextResponse.json(
        {
          submission_id: intake.submission?.id || `SUB-${49300 + store.submissions.length}`,
          schema_valid: intake.ok,
          click_id: intake.clickId,
          normalized_upi: intake.normalizedUpi,
          status: intake.submission?.status || 'rejected',
          confirmation_window_days: 15,
          errors: intake.errors,
        },
        { status: intake.ok ? 200 : intake.statusCode }
      );
    }

    return NextResponse.json({
      submission_id: `SUB-${49300 + store.submissions.length}`,
      schema_valid: true,
      status: 'pending',
      confirmation_window_days: 15,
    });
  } catch (err) {
    return NextResponse.json(
      {
        schema_valid: false,
        error: err instanceof Error ? err.message : 'Invalid JSON payload.',
      },
      { status: 400 }
    );
  }
}
