import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import {
  PartnerOnboardingSchema,
  formatPartnerModelLabel,
  normalizePartnerWebsiteUrl,
  type PartnerOnboardingApplication,
} from '@/lib/partner-onboarding';
import {
  loadBackendStoreFromSupabase,
  persistActivityLogToSupabase,
} from '@/lib/backend-tracking-engine';
import { isSameOriginMutationRequest } from '@/lib/edge-security';
import { getUpstashRedis } from '@/lib/upstash-redis';

export const runtime = 'nodejs';
export const maxDuration = 15;

const LOCAL_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000;
const LOCAL_RATE_LIMIT_MAX = 6;
const localIpBuckets = new Map<string, { count: number; resetAt: number }>();

function extractClientIp(req: NextRequest): string {
  const fwd = req.headers.get('x-forwarded-for');
  if (fwd) {
    return fwd.split(',')[0]?.trim().slice(0, 64) || 'unknown';
  }
  return (
    req.headers.get('cf-connecting-ip') ||
    req.headers.get('x-real-ip') ||
    'unknown'
  ).slice(0, 64);
}

async function checkPartnerOnboardingRateLimit(ip: string): Promise<boolean> {
  const now = Date.now();
  const key = `crosx:rl:partner_onboard:${ip}`;
  try {
    const redis = getUpstashRedis();
    const count = await redis.incr(key);
    if (count === 1) {
      await redis.expire(key, 600);
    }
    return count <= LOCAL_RATE_LIMIT_MAX;
  } catch {
    // In-memory fallback when Redis is unavailable
    const existing = localIpBuckets.get(ip);
    if (!existing || now > existing.resetAt) {
      localIpBuckets.set(ip, { count: 1, resetAt: now + LOCAL_RATE_LIMIT_WINDOW_MS });
      return true;
    }
    existing.count += 1;
    return existing.count <= LOCAL_RATE_LIMIT_MAX;
  }
}

export async function POST(req: NextRequest) {
  try {
    const sameOrigin = isSameOriginMutationRequest({
      origin: req.headers.get('origin'),
      referer: req.headers.get('referer'),
      host: req.headers.get('host'),
      forwardedHost: req.headers.get('x-forwarded-host'),
      requestedWith: req.headers.get('x-requested-with'),
      hasBearerOrApiKey: false,
      hasSessionHeader: false,
    });
    if (!sameOrigin) {
      return NextResponse.json(
        { ok: false, error: 'Cross-origin partner application blocked.' },
        { status: 403 }
      );
    }

    const clientIp = extractClientIp(req);
    const allowed = await checkPartnerOnboardingRateLimit(clientIp);
    if (!allowed) {
      return NextResponse.json(
        {
          ok: false,
          error:
            'Too many onboarding requests from this network. Please try again in a few minutes.',
        },
        { status: 429 }
      );
    }

    const rawBody = await req.json().catch(() => null);
    const parsed = PartnerOnboardingSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        {
          ok: false,
          error:
            parsed.error.issues[0]?.message ||
            'Please verify all required partner onboarding fields.',
        },
        { status: 400 }
      );
    }

    const data = parsed.data;

    // Honeypot triggered — return quiet success without storing spam
    if (data.websiteConfirm && data.websiteConfirm.trim().length > 0) {
      return NextResponse.json({
        ok: true,
        application: {
          referenceId: `PRT-${Date.now().toString(36).toUpperCase()}`,
          status: 'under_review',
          submittedAt: new Date().toISOString(),
        },
      });
    }

    const referenceId = `PRT-${Date.now().toString(36).toUpperCase()}-${crypto
      .randomBytes(2)
      .toString('hex')
      .toUpperCase()}`;

    const application: PartnerOnboardingApplication = {
      referenceId,
      fullName: data.fullName,
      workEmail: data.workEmail,
      phone: data.phone,
      companyName: data.companyName,
      partnerModel: data.partnerModel,
      trafficChannel: data.trafficChannel,
      monthlyVolume: data.monthlyVolume,
      websiteUrl: normalizePartnerWebsiteUrl(data.websiteUrl),
      notes: data.notes,
      submittedAt: new Date().toISOString(),
      status: 'under_review',
    };

    // Persist into Redis partner onboarding queue & operational activity log so admins see every signup immediately
    try {
      const redis = getUpstashRedis();
      await redis.set(
        `crosx:partner_application:${referenceId}`,
        application,
        { ex: 60 * 60 * 24 * 90 }
      );
    } catch {
      // Non-fatal fallback
    }

    try {
      await loadBackendStoreFromSupabase();
      await persistActivityLogToSupabase(
        `${application.fullName} (${application.workEmail})`,
        `Partner Onboarding Application · ${referenceId}`,
        `${application.companyName} · ${formatPartnerModelLabel(application.partnerModel)} · Volume: ${application.monthlyVolume} · Phone: ${application.phone}`,
        'campaign'
      );
    } catch {
      // Non-fatal persistence fallback
    }

    return NextResponse.json(
      {
        ok: true,
        message:
          'Application received. Our Crosmo × CrosX partner desk will review and activate your account within 24 hours.',
        application: {
          referenceId: application.referenceId,
          fullName: application.fullName,
          companyName: application.companyName,
          partnerModel: formatPartnerModelLabel(application.partnerModel),
          status: application.status,
          submittedAt: application.submittedAt,
        },
      },
      { status: 201 }
    );
  } catch {
    return NextResponse.json(
      {
        ok: false,
        error:
          'Unable to submit your partner application right now. Please try again shortly.',
      },
      { status: 500 }
    );
  }
}
