/**
 * Shared pieces of the transfer routes (WP-B2). Route files may export only
 * their handlers, so the gate and the response helpers live here.
 *
 * `gate` is the order every transfer route follows: signed in (401), then
 * available to this visitor (a plain 404 with no reason, so flag, country,
 * configuration and eligibility cannot be probed). Every response is
 * `Cache-Control: no-store`.
 *
 * @module lib/transfer/route-helpers
 */

import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';

import { authOptions } from '@/lib/auth/auth-options';

import { isTransferAvailable } from './availability';
import { transferConfigFrom, type TransferConfig } from './config';

export function respond(body: unknown, status = 200): NextResponse {
  const response =
    body === null
      ? new NextResponse(null, { status })
      : NextResponse.json(body, { status });
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

export const notFound = (): NextResponse =>
  respond({ error: 'Not found' }, 404);

export type Gate =
  | { ok: true; userId: string; role?: string; config: TransferConfig }
  | { ok: false; response: NextResponse };

export async function gate(request: NextRequest): Promise<Gate> {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;
  if (!userId) {
    return { ok: false, response: respond({ error: 'Unauthorized' }, 401) };
  }
  const config = transferConfigFrom();
  if (
    config === null ||
    !(await isTransferAvailable({ userId, headers: request.headers }))
  ) {
    return { ok: false, response: notFound() };
  }
  return { ok: true, userId, role: session.user.role, config };
}
