/**
 * POST /api/trial/no-card/line/start  ->  { url }
 *
 * Begins the LINE identity link for a no-card trial (WP-B1b). The visitor is
 * already signed in; LINE only proves they control one LINE account.
 *
 * - Not available (flag off, not Thai, already had a trial, ...) is a plain
 *   404 with no reason, so the rules cannot be probed.
 * - A signed flow cookie (httpOnly, SameSite=Lax so it survives LINE's return
 *   navigation, scoped to this path, ten minutes) binds `state`, `nonce` and
 *   the user. The callback refuses anything that does not match it.
 *
 * @module app/api/trial/no-card/line/start/route
 */

import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';

import { authOptions } from '@/lib/auth/auth-options';
import {
  FLOW_COOKIE,
  FLOW_COOKIE_PATH,
  buildAuthorizeUrl,
  lineConfigFrom,
  newFlow,
  signFlowCookie,
} from '@/lib/trial/line-login';
import { isNoCardTrialAvailable } from '@/lib/trial/no-card-availability';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function noStore(response: NextResponse): NextResponse {
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

export async function POST(request: NextRequest): Promise<NextResponse> {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;
  if (!userId) {
    return noStore(
      NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    );
  }

  const config = lineConfigFrom();
  const key = process.env['TRIAL_IDENTITY_HMAC_KEY'];
  if (
    config === null ||
    !key ||
    !(await isNoCardTrialAvailable({ userId, headers: request.headers }))
  ) {
    return noStore(NextResponse.json({ error: 'Not found' }, { status: 404 }));
  }

  const flow = newFlow(userId);
  const response = NextResponse.json({ url: buildAuthorizeUrl(config, flow) });
  response.cookies.set(FLOW_COOKIE, signFlowCookie(flow, key), {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: FLOW_COOKIE_PATH,
    maxAge: 10 * 60,
  });
  return noStore(response);
}
