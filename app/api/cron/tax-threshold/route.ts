/**
 * GET or POST /api/cron/tax-threshold  (Authorization: Bearer CRON_SECRET)
 *
 * Mails the operator when a country's sales near its VAT threshold. Scheduled
 * daily in `vercel.json`.
 *
 * @module app/api/cron/tax-threshold/route
 */

import { timingSafeEqual } from 'crypto';

import { NextRequest, NextResponse } from 'next/server';

import { runThresholdAlert } from '@/lib/admin/analytics/threshold-alerts';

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
    return reply({ error: 'Tax threshold alert is not configured' }, 503);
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
    const result = await runThresholdAlert();
    // A run that could not warn anyone must not look like a quiet day.
    const failed =
      result.status === 'NOT_CONFIGURED' || result.status === 'SEND_FAILED';
    return reply(result, failed ? 503 : 200);
  } catch {
    return reply({ error: 'Tax threshold alert unavailable' }, 503);
  }
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  return handle(request);
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  return handle(request);
}
