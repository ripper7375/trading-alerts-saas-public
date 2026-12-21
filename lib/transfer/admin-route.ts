/**
 * Shared pieces of the admin transfer routes (WP-B3): admin only (with the
 * same refusal codes as the other admin routes), never cached, and a failure
 * answers without detail.
 *
 * @module lib/transfer/admin-route
 */

import { NextResponse } from 'next/server';

import { AuthError } from '@/lib/auth/errors';
import { requireAdmin } from '@/lib/auth/session';
import { logger } from '@/lib/logger';

export function noStore<T extends NextResponse>(response: T): T {
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

export function reply(body: unknown, status = 200): NextResponse {
  return noStore(NextResponse.json(body, { status }));
}

export async function asAdmin(
  work: (adminId: string) => Promise<NextResponse>
): Promise<NextResponse> {
  try {
    const session = await requireAdmin();
    return noStore(await work(session.user.id));
  } catch (error) {
    if (error instanceof AuthError) {
      return reply(
        { error: error.message, code: error.code },
        error.statusCode
      );
    }
    logger.error('Admin transfer route failed', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return reply({ error: 'Internal error' }, 500);
  }
}

export const REFUSAL_STATUS: Record<string, number> = {
  NOT_FOUND: 404,
  NOT_PENDING: 409,
  BANK_REFERENCE_USED: 409,
  LIVE_CARD_SUBSCRIPTION: 409,
  PARTNER_PLAN_ACTIVE: 409,
  UNDERPAID: 422,
  INVALID_INPUT: 400,
};
