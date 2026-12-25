/**
 * GET or POST /api/cron/reseller-queue-digest  (Authorization: Bearer CRON_SECRET)
 *
 * Claim on redeem: once a day, before the 10:00 ICT batch, tells the admins how many wholesale
 * payments wait for a check and how many buyers wait for their code. Scheduled in `vercel.json`
 * at about 09:00 ICT. Queues nothing while the claim switch is off.
 *
 * @module app/api/cron/reseller-queue-digest/route
 */

import { timingSafeEqual } from 'crypto';

import { NextRequest, NextResponse } from 'next/server';

import { queueAdminDigest } from '@/lib/reseller/claim-jobs';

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
    return reply({ error: 'Reseller digest job is not configured' }, 503);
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
    return reply(await queueAdminDigest(), 200);
  } catch {
    return reply({ error: 'Reseller digest job unavailable' }, 503);
  }
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  return handle(request);
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  return handle(request);
}
