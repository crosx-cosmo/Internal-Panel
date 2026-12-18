import { GoogleGenAI } from '@google/genai';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import {
  SessionConfigurationError,
  verifyRequestSession,
} from '@/lib/session-server';
import {
  UpstashConfigurationError,
  checkUpstashRateLimit,
} from '@/lib/upstash-redis';
import { maybeProxyToSeparatedBackend } from '@/lib/backend-proxy';

const GeminiBriefSchema = z.object({
  prompt: z.string().trim().min(1, 'Prompt is required.').max(8000, 'Prompt exceeds maximum allowed length.'),
  systemInstruction: z.string().trim().max(4000).optional(),
});

export async function POST(req: NextRequest) {
  const proxied = await maybeProxyToSeparatedBackend(req);
  if (proxied) return proxied;

  try {
    const session = await verifyRequestSession(req);
    if (!session) {
      return NextResponse.json(
        { error: 'Unauthorized: Active administrator session required.' },
        { status: 401 }
      );
    }

    const rl = await checkUpstashRateLimit(
      'gemini_brief',
      session.email || session.adminId
    );
    if (!rl.allowed) {
      return NextResponse.json(
        {
          error: `Rate limit exceeded (${rl.limit} requests/hour per administrator). Retry after ${rl.retryAfterSeconds}s.`,
        },
        { status: 429, headers: rl.headers }
      );
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return NextResponse.json(
        { error: 'GEMINI_API_KEY is not configured on the server.' },
        { status: 500, headers: rl.headers }
      );
    }

    const rawBody = await req.json();
    const parsed = GeminiBriefSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues.map((i) => i.message).join(' ') },
        { status: 400, headers: rl.headers }
      );
    }

    const { prompt, systemInstruction } = parsed.data;
    const ai = new GoogleGenAI({ apiKey });

    const response = await ai.models.generateContent({
      model: 'gemini-3-flash-preview',
      contents: prompt,
      config: {
        systemInstruction:
          systemInstruction ||
          'You are CrosX Strategic Intelligence Engine, an elite affiliate tracking, attribution, and performance marketing analyst. Provide concise, actionable, high-density insights formatted with clear bullet points and financial precision.',
        temperature: 0.4,
      },
    });

    return NextResponse.json(
      { text: response.text ?? '' },
      { headers: rl.headers }
    );
  } catch (error) {
    if (
      error instanceof UpstashConfigurationError ||
      error instanceof SessionConfigurationError
    ) {
      return NextResponse.json(
        { error: error.message },
        { status: error.statusCode }
      );
    }
    return NextResponse.json(
      { error: 'Failed to generate operational brief.' },
      { status: 500 }
    );
  }
}
