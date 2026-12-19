/**
 * Reseller pass redemption API Route
 *
 * POST /api/reseller/redeem   body: { code: string }
 *
 * A signed-in customer turns a reseller pass code into PRO (Reseller M2). The
 * route authenticates, reads the body and shapes the answer; everything that
 * decides lives in `lib/reseller/redeem.ts`. The central CSRF check in
 * `proxy.ts` covers every non-GET `/api/**` request, this one included.
 *
 * Never leaks the wholesale price, the creator, or a code: the answer carries
 * the tier, the end date, the days added and whether they were stacked. The
 * code the user typed is not logged here or anywhere below.
 *
 * Every answer is `Cache-Control: no-store`.
 *
 * @module app/api/reseller/redeem/route
 */

import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';

import { authOptions } from '@/lib/auth/auth-options';
import { clientIp } from '@/lib/auth/auth-throttle';
import { redeemResellerCode } from '@/lib/reseller/redeem';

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

/** Two-letter country the edge reports, or null (never a default). */
function edgeCountry(request: NextRequest): string | null {
  const raw =
    request.headers.get('x-vercel-ip-country') ??
    request.headers.get('cf-ipcountry');
  return raw && /^[A-Z]{2}$/.test(raw) && raw !== 'XX' && raw !== 'T1'
    ? raw
    : null;
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return json({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401);
    }

    let rawCode: unknown;
    try {
      const body: unknown = await request.json();
      rawCode =
        body !== null && typeof body === 'object'
          ? (body as { code?: unknown }).code
          : undefined;
    } catch {
      rawCode = undefined;
    }

    const result = await redeemResellerCode({
      userId: session.user.id,
      rawCode,
      ip: clientIp(request.headers),
      country: edgeCountry(request),
    });

    if (result.ok) {
      return json(
        {
          ok: true,
          tier: result.tier,
          expiresAt: result.expiresAt.toISOString(),
          durationDays: result.durationDays,
          stacked: result.stacked,
        },
        200
      );
    }

    const headers: Record<string, string> = {};
    if (result.retryAfterSeconds !== undefined) {
      headers['Retry-After'] = String(result.retryAfterSeconds);
    }
    return json(
      {
        ok: false,
        code: result.code,
        ...(result.earliestRedeemAt && {
          earliestRedeemAt: result.earliestRedeemAt.toISOString(),
        }),
        ...(result.retryAfterSeconds !== undefined && {
          retryAfterSeconds: result.retryAfterSeconds,
        }),
      },
      result.status,
      headers
    );
  } catch (error) {
    // Nothing from the request (it holds a code) goes into the log.
    console.error(
      '[Reseller] Redemption failed:',
      error instanceof Error ? error.name : 'unknown error'
    );
    return json({ ok: false, code: 'REDEEM_FAILED' }, 500);
  }
}
