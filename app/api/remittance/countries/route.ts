/**
 * GET /api/remittance/countries
 *
 * Public: the countries that take local payment, with their currency, rails, confirmation time and
 * availability badge. No agent data. Cached for under a minute at the edge.
 */

import { NextResponse } from 'next/server';

import { listRemittanceCountries } from '@/lib/remittance/countries';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const CACHE_CONTROL = 'public, s-maxage=45, stale-while-revalidate=15';

export async function GET(): Promise<NextResponse> {
  try {
    return NextResponse.json(await listRemittanceCountries(), {
      headers: { 'Cache-Control': CACHE_CONTROL },
    });
  } catch (error) {
    console.error('[GET /api/remittance/countries] error:', error);
    return NextResponse.json(
      {
        error: 'Local payment is not available right now.',
        code: 'REMITTANCE_UNAVAILABLE',
      },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
