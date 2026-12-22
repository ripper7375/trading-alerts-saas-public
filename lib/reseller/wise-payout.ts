/**
 * The monolith side of the monthly Wise payout (View Bonus v2 M4). money-service owns every rule
 * and every write; these helpers only forward the caller's own session token to it.
 *
 * OFF unless `RESELLER_WISE_PAYOUT_ENABLED` is exactly `true` (money-service reads the same
 * variable): the routes answer 404 and the dashboard shows nothing.
 */

import 'server-only';

import { NextRequest } from 'next/server';

import { prisma } from '@/lib/db/prisma';
import { callMoneyServiceWithToken } from '@/lib/money-service/client';
import { getMoneyServiceToken } from '@/lib/money-service/routes';
import { forwardWriteRequestToMoneyService } from '@/lib/money-service/write-routes';

import { AdminApiError } from './admin-api';

export function isResellerWisePayoutEnabled(): boolean {
  return process.env['RESELLER_WISE_PAYOUT_ENABLED'] === 'true';
}

export function requireResellerWisePayout(): void {
  if (!isResellerWisePayoutEnabled()) {
    throw new AdminApiError(404, 'NOT_FOUND', 'Not found');
  }
}

/** Whether the portal shows the bank card: the feature is on and Wise is the reseller's method. */
export async function getWisePayoutStatus(
  resellerId: string
): Promise<{ enabled: true } | { enabled: false }> {
  if (!isResellerWisePayoutEnabled()) return { enabled: false };
  const profile = await prisma.resellerProfile.findUnique({
    where: { id: resellerId },
    select: { payoutMethod: true },
  });
  return { enabled: profile?.payoutMethod === 'WISE' };
}

/** A GET on money-service with the caller's token. A 204 arrives as `{}`. */
export async function readFromMoneyService<T>(path: string): Promise<T> {
  const token = await getMoneyServiceToken();
  if (!token) {
    throw new AdminApiError(401, 'UNAUTHORIZED', 'Unauthorized');
  }
  return callMoneyServiceWithToken<T>(path, token, { method: 'GET' });
}

/** A POST with the VALIDATED body; only the step-up token crosses from the browser. */
export async function writeToMoneyService<T>(
  request: NextRequest,
  path: string,
  body: unknown
): Promise<T> {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  const stepUp = request.headers.get('X-Payout-Step-Up');
  if (stepUp) headers.set('X-Payout-Step-Up', stepUp);
  const forwarded = new NextRequest(request.url, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  return forwardWriteRequestToMoneyService<T>(forwarded, path, {
    forwardHeaders: ['X-Payout-Step-Up'],
  });
}
