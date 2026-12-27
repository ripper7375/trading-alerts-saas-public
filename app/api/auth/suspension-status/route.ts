import { NextRequest, NextResponse } from 'next/server';
import { getToken } from 'next-auth/jwt';

import { SUSPENDED_NOTICE_COOKIE } from '@/lib/auth/account-suspended';
import {
  ACCOUNT_BANNED_CODE,
  getSessionState,
  judgeSession,
} from '@/lib/auth/user-active';
import { SESSION_COOKIE_NAME } from '@/lib/operation-service/cookies';

export const dynamic = 'force-dynamic';

/**
 * GET /api/auth/suspension-status: `{ suspended }` for the caller, for `SuspendedAccountWatcher`.
 *
 * The account comes only from the session cookie this app signed; nothing in the request names one.
 * With no such cookie, the notice left when it was refused answers. It reads, grants nothing and
 * writes no cookie (the ordinary session read is what ends the session).
 */
export async function GET(request: NextRequest): Promise<NextResponse> {
  return NextResponse.json(
    { suspended: await isCallerSuspended(request) },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

async function isCallerSuspended(request: NextRequest): Promise<boolean> {
  const token = await getToken({
    req: request,
    secret: process.env.NEXTAUTH_SECRET,
    cookieName: SESSION_COOKIE_NAME,
  }).catch(() => null);

  if (!token) {
    return request.cookies.get(SUSPENDED_NOTICE_COOKIE)?.value === '1';
  }
  if (typeof token.id !== 'string' || token.id === '') return false;

  const verdict = judgeSession(token, await getSessionState(token.id));
  return !verdict.ok && verdict.code === ACCOUNT_BANNED_CODE;
}
