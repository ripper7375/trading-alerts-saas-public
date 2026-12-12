/**
 * Automatic private offer: runs on the 2nd and the 17th of every month (vercel.json).
 *
 * Does nothing unless PRIVATE_OFFER_ENABLED is on AND the admin chose AUTO on the private-offers
 * page; in MANUAL mode a run answers `MANUAL_MODE` and sends nothing. The scheduler calls it with
 * `Authorization: Bearer $CRON_SECRET`, like the other cron routes.
 *
 * @module app/api/cron/private-offer/route
 */

import { timingSafeEqual } from 'crypto';

import { NextRequest, NextResponse } from 'next/server';

import { getOfferSendMode } from '@/lib/offers/offer-config';
import { isPrivateOfferEnabled } from '@/lib/offers/offer-flag';
import { dispatchAutoOffers } from '@/lib/offers/dispatch';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const NO_STORE = { 'Cache-Control': 'no-store' };

function reply(body: object, status: number): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

async function handle(request: NextRequest): Promise<NextResponse> {
  const secret = process.env['CRON_SECRET']?.trim();
  if (!secret) {
    return reply({ error: 'Automatic offer is not configured' }, 503);
  }
  const authorization = request.headers.get('authorization') ?? '';
  const expected = `Bearer ${secret}`;
  if (
    Buffer.byteLength(authorization) !== Buffer.byteLength(expected) ||
    !timingSafeEqual(Buffer.from(authorization), Buffer.from(expected))
  ) {
    return reply({ error: 'Unauthorized' }, 401);
  }

  if (!isPrivateOfferEnabled()) return reply({ status: 'DISABLED' }, 200);
  if ((await getOfferSendMode()) !== 'AUTO') {
    return reply({ status: 'MANUAL_MODE' }, 200);
  }

  try {
    const result = await dispatchAutoOffers();
    if (result.status === 'NOBODY') return reply({ status: 'NOBODY' }, 200);
    return reply(
      {
        status: 'SENT',
        sent: result.sent,
        batchId: result.batchId,
        priceUsd: result.priceUsd,
        expiresAt: result.expiresAt.toISOString(),
      },
      200
    );
  } catch (error) {
    console.error('[Cron] Automatic private offer failed:', error);
    return reply({ error: 'Automatic offer unavailable' }, 503);
  }
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  return handle(request);
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  return handle(request);
}
