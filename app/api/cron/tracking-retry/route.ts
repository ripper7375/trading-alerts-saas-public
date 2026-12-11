/**
 * GET or POST /api/cron/tracking-retry  (Authorization: Bearer CRON_SECRET)
 *
 * Re-sends the Conversions API events that failed (order TA-T3, ⚠ sign-off #3): at most 5 attempts
 * in all, inside Meta's 7-day window, and never for a visitor who has withdrawn. Scheduled in
 * `vercel.json` (Vercel calls it with GET and the secret).
 *
 * @module app/api/cron/tracking-retry/route
 */

import { timingSafeEqual } from 'crypto';

import { NextRequest, NextResponse } from 'next/server';

import { drainCapiRetries } from '@/lib/tracking/server/capi';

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
    return reply({ error: 'Tracking retry is not configured' }, 503);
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
    return reply(await drainCapiRetries(), 200);
  } catch {
    return reply({ error: 'Tracking retry unavailable' }, 503);
  }
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  return handle(request);
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  return handle(request);
}
