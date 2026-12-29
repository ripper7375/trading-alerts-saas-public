import 'server-only';

/**
 * The web side of `/api/account/ban/*` (order UB-4 §5.3): the appeal ticket cookie goes to
 * operation-service and nothing else of the request does. A suspended person has no session.
 */

import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';

import type { AppealStatus } from '@/lib/auth/account-suspended';
import {
  APPEAL_COOKIE_NAME,
  APPEAL_TICKET_HEADER,
} from '@/lib/auth/appeal-ticket';
import { callOperationService } from '@/lib/operation-service/client';
import { ipThrottleKey } from '@/lib/reseller/redeem-throttle';

export const APPEAL_SERVICE_PATH = '/internal/user-ban/appeal';

/** Sends one address may make in an hour (order UB-4, UB4-7). */
export const APPEAL_SEND_LIMIT = 5;
export const APPEAL_SEND_WINDOW_SECONDS = 60 * 60;
/**
 * Reads one address may make. The service counts the web app's calls per address of the web app, so
 * one visitor must not be able to use that budget up (order UB-4, D9).
 */
export const APPEAL_READ_LIMIT = 60;
export const APPEAL_READ_WINDOW_SECONDS = 15 * 60;

/** An answer about one person's case: never cached. */
export function appealJson(
  body: Record<string, unknown>,
  status = 200,
  headers: Record<string, string> = {}
): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store', ...headers },
  });
}

/** The counter of one limit for this address, or null when the address is not known. */
export function addressKey(
  kind: 'send' | 'read',
  ip: string | null
): string | null {
  const address = ipThrottleKey(ip);
  return address ? `ub:rl:appeal-${kind}:ip:${address}` : null;
}

export async function readAppealTicket(): Promise<string | null> {
  return (await cookies()).get(APPEAL_COOKIE_NAME)?.value || null;
}

export function callAppealService(
  path: '' | '/addendum' | '/status',
  ticket: string,
  body?: Record<string, unknown>
): Promise<AppealStatus> {
  return callOperationService<AppealStatus>(`${APPEAL_SERVICE_PATH}${path}`, {
    ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
    headers: { [APPEAL_TICKET_HEADER]: ticket },
  });
}
