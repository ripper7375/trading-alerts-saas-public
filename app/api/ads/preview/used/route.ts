/**
 * POST /api/ads/preview/used
 *
 * Called by the `/terminal-ads` page when a visitor's 5-minute preview reaches 0:00 (plan TA-P3,
 * §5.3.2, decision D16). It sets one cookie, `dt_tads_used=1` for 365 days, which `middleware.ts`
 * reads to show the quota page instead of a second preview.
 *
 * The cookie holds no identifier and nothing is stored: no body in, no body out. The route is a
 * same-origin browser call, so it stays under the central CSRF check in `middleware.ts`
 * (`validateOrigin()`); it is deliberately NOT in `CSRF_EXEMPT_API_PREFIXES`. It is rate-limited per
 * client address. It must not import `lib/i18n/get-dictionary.ts` or any dictionary (a route
 * handler that reached them cost 62 MB of `.next`, see `.claude/rules/i18n-compliance.md`).
 *
 * @module app/api/ads/preview/used/route
 */

import { NextRequest, NextResponse } from 'next/server';

import {
  USED_COOKIE_MAX_AGE_SECONDS,
  USED_COOKIE_NAME,
  USED_COOKIE_VALUE,
} from '@/lib/ads/preview-clock';
import { clientIp } from '@/lib/auth/auth-throttle';
import { checkRateLimit, type RateLimitConfig } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

/**
 * 30 calls per hour per address. A visitor calls this once; the limit is generous because a mobile
 * carrier can put many ad visitors behind one address.
 */
export const PREVIEW_USED_RATE_LIMIT: RateLimitConfig = {
  limit: 30,
  windowSeconds: 60 * 60,
  prefix: 'ratelimit:ads-preview-used',
};

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const rate = await checkRateLimit(
      clientIp(request.headers) ?? 'unknown',
      PREVIEW_USED_RATE_LIMIT
    );
    if (!rate.success) {
      return new NextResponse(null, {
        status: 429,
        headers: {
          'Retry-After': String(PREVIEW_USED_RATE_LIMIT.windowSeconds),
        },
      });
    }
  } catch (error) {
    // Redis unavailable: the cookie is harmless (it only blocks the visitor's own browser), so the
    // limiter fails open rather than leaving a finished preview unmarked.
    console.warn('[ads/preview/used] rate limiter unavailable:', error);
  }

  const response = new NextResponse(null, {
    status: 204,
    headers: { 'Cache-Control': 'no-store' },
  });
  response.cookies.set(USED_COOKIE_NAME, USED_COOKIE_VALUE, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: USED_COOKIE_MAX_AGE_SECONDS,
  });
  return response;
}
