/**
 * The web side of the Remittance Agent routes (Milestone 3): the route checks who is asking, then
 * the request goes to money-service, which checks again and does all the work.
 *
 * There is NO local fallback: this monolith writes no remittance row and moves no balance, so a
 * money-service outage or a missing step-up token changes nothing.
 *
 * @module lib/remittance/proxy
 */

import 'server-only';

import { NextRequest, NextResponse } from 'next/server';

import { AuthError } from '@/lib/auth/errors';
import {
  forwardWriteRequestToMoneyService,
  MoneyServiceError,
} from '@/lib/money-service/write-routes';

/** The only browser header that crosses to money-service besides Idempotency-Key. */
const STEP_UP_HEADER = 'X-Payout-Step-Up';

/** Never cached: some answers carry account numbers. */
export function remittanceJson(data: unknown, status = 200): NextResponse {
  return NextResponse.json(data, {
    status,
    headers: { 'Cache-Control': 'no-store' },
  });
}

/** Forwards the request body as it is to `/v1/remittance<path>`. */
export async function forwardToRemittance(
  request: NextRequest,
  path: string,
  method: 'GET' | 'POST' | 'PATCH'
): Promise<NextResponse> {
  const data = await forwardWriteRequestToMoneyService<unknown>(
    request,
    `/v1/remittance${path}`,
    { method, forwardHeaders: [STEP_UP_HEADER] }
  );
  return remittanceJson(data);
}

/** money-service's refusals pass through unchanged; anything else is a plain 500. */
export function remittanceError(error: unknown, where: string): NextResponse {
  if (error instanceof AuthError) {
    return remittanceJson(
      { error: error.message, code: error.code },
      error.statusCode
    );
  }
  if (error instanceof MoneyServiceError) {
    return remittanceJson(error.body, error.status);
  }
  console.error(`[${where}] error:`, error);
  return remittanceJson(
    { error: 'Something went wrong', code: 'INTERNAL_ERROR' },
    500
  );
}
