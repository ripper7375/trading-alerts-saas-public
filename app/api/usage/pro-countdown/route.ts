/**
 * PRO countdown snapshot API Route
 *
 * GET /api/usage/pro-countdown
 *
 * Feeds the "Remaining Time on PRO Plan" meter on /usage with the end date of
 * the signed-in user's Reseller-code plan. Display-only: nothing may gate
 * access on this answer. Every decision lives in `lib/billing/pro-countdown`;
 * this route adds the kill switch, the session, a per-user throttle and
 * `no-store`.
 *
 * Answers: 200 snapshot, 401 UNAUTHORIZED, 503 DISABLED, 429 RATE_LIMITED
 * (with Retry-After), 500 SNAPSHOT_FAILED. No internals reach the body.
 *
 * @module app/api/usage/pro-countdown/route
 */

import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';

import { authOptions } from '@/lib/auth/auth-options';
import {
  PRO_COUNTDOWN_RATE_LIMIT,
  isProCountdownEnabled,
  readProCountdownSnapshot,
} from '@/lib/billing/pro-countdown/read';
import { checkRateLimit } from '@/lib/rate-limit';
import { reportRateRefusal } from '@/lib/security/user-ban/rate-refusal';

export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

function json(
  body: Record<string, unknown>,
  status: number,
  headers: Record<string, string> = {}
): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { ...NO_STORE, ...headers },
  });
}

export async function GET(): Promise<NextResponse> {
  if (!isProCountdownEnabled()) {
    return json({ code: 'DISABLED' }, 503);
  }

  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;
  if (!userId) {
    return json({ code: 'UNAUTHORIZED' }, 401);
  }

  try {
    const limit = await checkRateLimit(userId, PRO_COUNTDOWN_RATE_LIMIT);
    if (!limit.success) {
      await reportRateRefusal(userId);
      const retryAfter = Math.max(
        1,
        Math.ceil(limit.reset - Date.now() / 1000)
      );
      return json({ code: 'RATE_LIMITED' }, 429, {
        'Retry-After': String(retryAfter),
      });
    }
  } catch (error) {
    // Fail open: the meter is display-only, so a broken limiter must not hide it.
    console.warn(
      '[ProCountdown] Rate limiter unavailable:',
      error instanceof Error ? error.name : 'unknown error'
    );
  }

  try {
    const snapshot = await readProCountdownSnapshot(userId);
    return NextResponse.json(snapshot, { status: 200, headers: NO_STORE });
  } catch (error) {
    console.error(
      '[ProCountdown] Snapshot failed:',
      error instanceof Error ? error.name : 'unknown error'
    );
    return json({ code: 'SNAPSHOT_FAILED' }, 500);
  }
}
