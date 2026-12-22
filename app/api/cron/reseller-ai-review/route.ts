/**
 * GET or POST /api/cron/reseller-ai-review  (Authorization: Bearer CRON_SECRET)
 *
 * The safety net of the screen-recording pre-screen (View Bonus v2 M2): runs reviews left QUEUED or
 * PROCESSING for over ten minutes and sends those that failed three times to the AMBER lane.
 * Scheduled daily in `vercel.json`; the admin queue's Retry button does the same for one claim at
 * once. Harmless while the feature is switched off (there is nothing queued).
 *
 * M3: the same run finishes the YouTube API checks still waiting for data (`apiChecked`), which is
 * a no-op while `RESELLER_YOUTUBE_API_ENABLED` is off.
 *
 * @module app/api/cron/reseller-ai-review/route
 */

import { timingSafeEqual } from 'crypto';

import { NextRequest, NextResponse } from 'next/server';

import {
  recoverStuckAiReviews,
  retryPendingYouTubeVerifications,
} from '@/lib/reseller/ai-video-review';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

/** One run's worth: each review can take a minute. */
const BATCH = 3;

const NO_STORE = { 'Cache-Control': 'no-store' };

function reply(body: object, status: number): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

async function handle(request: NextRequest): Promise<NextResponse> {
  const secret = process.env['CRON_SECRET']?.trim();
  if (!secret) {
    return reply({ error: 'Reseller AI review is not configured' }, 503);
  }
  const authorization = request.headers.get('authorization') ?? '';
  const expected = `Bearer ${secret}`;
  if (
    Buffer.byteLength(authorization) !== Buffer.byteLength(expected) ||
    !timingSafeEqual(Buffer.from(authorization), Buffer.from(expected))
  ) {
    return reply({ error: 'Unauthorized' }, 401);
  }
  try {
    const recovery = await recoverStuckAiReviews({ limit: BATCH });
    const apiChecked = await retryPendingYouTubeVerifications();
    return reply({ ...recovery, apiChecked }, 200);
  } catch {
    return reply({ error: 'Reseller AI review unavailable' }, 503);
  }
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  return handle(request);
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  return handle(request);
}
