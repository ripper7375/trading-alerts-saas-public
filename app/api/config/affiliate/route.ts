/**
 * Public Affiliate Config API
 *
 * Returns the current plan prices and affiliate rates from SystemConfig. This
 * endpoint is public (no authentication required) and the CDN keeps an answer
 * for one minute.
 *
 * Also exposes `minimumPayoutUsd` (DECISION-LOG F83, spec §8A.2), resolved
 * through `getDisbursementSettings()` so there is one reader and one set of
 * defaults/bounds. ONLY the minimum is public — the pause switch, batch
 * size, approval window and provider are operational and never appear here.
 *
 * davintrade.com reads this too (M1.0), so it also carries the public program
 * and tier terms that live in code, `schemaVersion`, and `source`: `live`
 * when SystemConfig answered, `fallback` when it did not. A fallback is the
 * last real figures (at most 24 hours old), or, with none, a 503 with no
 * figure at all. It is never a price written in code, and it is `no-store`, so
 * neither the CDN nor a consumer's last good copy is replaced by it.
 *
 * @module app/api/config/affiliate/route
 */

import { NextRequest, NextResponse } from 'next/server';
import {
  lastRealPublicConfig,
  refreshPublicConfig,
  unavailablePublicConfig,
  type AffiliateConfigResponse,
} from '@/lib/billing/public-config';

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// GET HANDLER
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * GET /api/config/affiliate
 *
 * Returns current affiliate configuration.
 * Public endpoint - no authentication required.
 */
export async function GET(
  _request: NextRequest
): Promise<
  NextResponse<
    | AffiliateConfigResponse
    | ReturnType<typeof unavailablePublicConfig>
    | { error: string }
  >
> {
  try {
    const response = await refreshPublicConfig();

    return NextResponse.json(response, {
      headers: {
        'Cache-Control': 'public, s-maxage=60, stale-while-revalidate=30',
      },
    });
  } catch (error) {
    console.error('[Config API] Failed to fetch affiliate config:', error);
    const headers = { 'Cache-Control': 'no-store' };

    const last = await lastRealPublicConfig();
    if (last) return NextResponse.json(last, { headers });

    return NextResponse.json(
      {
        ...unavailablePublicConfig(),
        error: 'Prices are temporarily unavailable',
      },
      { status: 503, headers }
    );
  }
}
