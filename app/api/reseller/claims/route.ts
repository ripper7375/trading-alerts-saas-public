/**
 * GET /api/reseller/claims  (claim on redeem, Stage 1)
 *
 * The signed-in buyer's registered codes with their state. Any that was paid for since the last
 * visit is activated first, so the answer and the account agree.
 *
 * @module app/api/reseller/claims/route
 */

import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';

import { authOptions } from '@/lib/auth/auth-options';
import { activateClaimsForUser } from '@/lib/reseller/activation';
import { listClaimsForUser } from '@/lib/reseller/claims';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const NO_STORE = { 'Cache-Control': 'no-store' } as const;

const reply = (body: object, status: number): NextResponse =>
  NextResponse.json(body, { status, headers: NO_STORE });

const log = (what: string, error: unknown): void => {
  console.error(
    `[Reseller] ${what} failed:`,
    error instanceof Error ? error.name : 'unknown error'
  );
};

export async function GET(): Promise<NextResponse> {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;
  if (!userId) {
    return reply({ error: 'Unauthorized', code: 'UNAUTHORIZED' }, 401);
  }
  let activated = 0;
  try {
    ({ activated } = await activateClaimsForUser(userId));
  } catch (error) {
    log('claim activation', error);
  }
  try {
    // `activated` lets the page show the new plan: the claim itself has left the list.
    return reply({ claims: await listClaimsForUser(userId), activated }, 200);
  } catch (error) {
    log('claim list', error);
    return reply({ error: 'Claims unavailable' }, 500);
  }
}
