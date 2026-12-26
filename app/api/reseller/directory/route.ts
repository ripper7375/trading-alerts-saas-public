/**
 * GET /api/reseller/directory?country=TH&q=@handle&page=1&pageSize=24&sort=rating
 *
 * The public, read-only twin of the `/reseller/directory` page (Reseller Milestone 6d): a buyer, or
 * Support sending a link, checks whether a seller is an authorized DavinTrade reseller. No session
 * is needed, so the route answers ONLY what `lib/reseller/directory.ts` allows (handle, country,
 * a three-value status and, for a verified AND published partner, the public brand and chat
 * handle, and while reviews are on the rating average, the number of reviews and the share paid in
 * time). Never an onboarding score, a legal name, an e-mail, a payout detail or a price.
 *
 * - Off when the reseller program is off (404 `RESELLER_PROGRAM_DISABLED`, never cached).
 * - Anti-scraping: 60 requests a minute per client address (Redis). A Redis outage fails OPEN here:
 *   the data is public by design and the edge cache and Vercel Firewall are the other lines.
 * - A success is cacheable at the edge: `public, s-maxage=60, stale-while-revalidate=120`.
 * - Read-only (GET): the central CSRF check of `proxy.ts` does not apply and no cookie is read.
 *
 * @module app/api/reseller/directory/route
 */

import { NextRequest, NextResponse } from 'next/server';

import { clientIp } from '@/lib/auth/auth-throttle';
import {
  isResellerProgramEnabled,
  isResellerReviewsEnabled,
} from '@/lib/reseller/config';
import {
  directoryQuerySchema,
  searchDirectory,
} from '@/lib/reseller/directory';
import { checkRateLimit, type RateLimitConfig } from '@/lib/rate-limit';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const DIRECTORY_RATE_LIMIT: RateLimitConfig = {
  limit: 60,
  windowSeconds: 60,
  prefix: 'ratelimit:reseller-directory',
};

export const DIRECTORY_CACHE_CONTROL =
  'public, s-maxage=60, stale-while-revalidate=120';

/** The directory is a verification aid, not a search-engine landing page. */
const ROBOTS = { 'X-Robots-Tag': 'noindex, nofollow' } as const;
const NO_STORE = { 'Cache-Control': 'no-store', ...ROBOTS } as const;

function refusal(
  status: number,
  code: string,
  error: string,
  extra: Record<string, string> = {}
): NextResponse {
  return NextResponse.json(
    { error, code },
    { status, headers: { ...NO_STORE, ...extra } }
  );
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    if (!(await isResellerProgramEnabled())) {
      return refusal(
        404,
        'RESELLER_PROGRAM_DISABLED',
        'The reseller directory is not available right now'
      );
    }

    try {
      const verdict = await checkRateLimit(
        clientIp(request.headers) ?? 'unknown',
        DIRECTORY_RATE_LIMIT
      );
      if (!verdict.success) {
        return refusal(429, 'RATE_LIMITED', 'Too many requests', {
          'Retry-After': String(DIRECTORY_RATE_LIMIT.windowSeconds),
        });
      }
    } catch (error) {
      console.warn(
        '[reseller-directory] rate limiter unavailable, failing open:',
        error instanceof Error ? error.name : 'unknown error'
      );
    }

    const parsed = directoryQuerySchema.safeParse(
      Object.fromEntries(request.nextUrl.searchParams)
    );
    if (!parsed.success) {
      return refusal(400, 'INVALID_QUERY', 'Invalid query');
    }

    const result = await searchDirectory(parsed.data, new Date(), {
      reviews: await isResellerReviewsEnabled(),
    });
    return NextResponse.json(
      { enabled: true, ...result },
      {
        status: 200,
        headers: { 'Cache-Control': DIRECTORY_CACHE_CONTROL, ...ROBOTS },
      }
    );
  } catch (error) {
    // The query holds a handle a buyer typed: log the error class only.
    console.error(
      '[reseller-directory] lookup failed:',
      error instanceof Error ? error.name : 'unknown error'
    );
    return refusal(500, 'INTERNAL_ERROR', 'Something went wrong');
  }
}
