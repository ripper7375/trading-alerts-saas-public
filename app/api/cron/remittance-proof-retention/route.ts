/**
 * Daily deletion of old payment proofs (Remittance Agent M4c): see lib/remittance/proof-retention.
 * Scheduled in vercel.json; the scheduler calls it with `Authorization: Bearer $CRON_SECRET`, like
 * the other cron routes.
 *
 * @module app/api/cron/remittance-proof-retention/route
 */

import { timingSafeEqual } from 'crypto';

import { NextRequest, NextResponse } from 'next/server';

import { runProofRetention } from '@/lib/remittance/proof-retention';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' };

function reply(body: object, status: number): NextResponse {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

async function handle(request: NextRequest): Promise<NextResponse> {
  const secret = process.env['CRON_SECRET']?.trim();
  if (!secret) {
    return reply({ error: 'Proof retention is not configured' }, 503);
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
    const result = await runProofRetention();
    // A deleted file that could not be recorded, or a refused delete, shows as a failed run.
    const failed = result.status === 'DONE' && result.failed > 0;
    return reply(result, failed ? 503 : 200);
  } catch (error) {
    console.error('[Cron] Remittance proof retention failed:', error);
    return reply({ error: 'Proof retention unavailable' }, 503);
  }
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  return handle(request);
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  return handle(request);
}
