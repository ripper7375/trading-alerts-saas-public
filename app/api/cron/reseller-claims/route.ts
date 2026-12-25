/**
 * GET or POST /api/cron/reseller-claims  (Authorization: Bearer CRON_SECRET)
 *
 * Claim on redeem: activates paid codes that a buyer registered and that were not activated at
 * confirm time (or were paid by card, which does not pass through the confirm route). Scheduled in
 * `vercel.json` shortly after the 10:00 ICT batch.
 *
 * @module app/api/cron/reseller-claims/route
 */

import { timingSafeEqual } from 'crypto';

import { NextRequest, NextResponse } from 'next/server';

import { activateDueClaims } from '@/lib/reseller/activation';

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
    return reply({ error: 'Reseller claims job is not configured' }, 503);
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
    return reply(await activateDueClaims(), 200);
  } catch {
    return reply({ error: 'Reseller claims job unavailable' }, 503);
  }
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  return handle(request);
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  return handle(request);
}
