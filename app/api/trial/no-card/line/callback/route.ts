/**
 * GET /api/trial/no-card/line/callback?code&state  (LINE redirects here)
 *
 * Finishes the LINE identity link and starts the no-card trial (WP-B1b).
 *
 * Every outcome is a redirect to `/settings/billing?trial=<outcome>`, a URL
 * with no `code` and no `state` in it, so neither the page nor the Meta Pixel
 * ever sees them. The flow cookie is cleared every time.
 *
 *   started    the trial began
 *   refused    not eligible (any reason: the visitor is never told which),
 *              or the LINE account already had its trial
 *   cancelled  the visitor declined at LINE
 *   error      anything else (bad or expired cookie, state mismatch, LINE
 *              failed, database failed); nothing was started
 *
 * @module app/api/trial/no-card/line/callback/route
 */

import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';

import { authOptions } from '@/lib/auth/auth-options';
import { logger } from '@/lib/logger';
import { hashIdentity } from '@/lib/trial/identity-hash';
import {
  FLOW_COOKIE,
  FLOW_COOKIE_PATH,
  exchangeCodeForIdToken,
  lineConfigFrom,
  verifyFlowCookie,
  verifyIdToken,
} from '@/lib/trial/line-login';
import { isNoCardTrialAvailable } from '@/lib/trial/no-card-availability';
import { startNoCardTrial } from '@/lib/trial/start-no-card-trial';
import { trustedCountry } from '@/lib/trial/trusted-country';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Outcome = 'started' | 'refused' | 'cancelled' | 'error';

function finish(request: NextRequest, path: string, search = ''): NextResponse {
  const base = process.env['NEXT_PUBLIC_APP_URL'] || request.nextUrl.origin;
  const response = NextResponse.redirect(new URL(`${path}${search}`, base));
  response.cookies.set(FLOW_COOKIE, '', {
    httpOnly: true,
    path: FLOW_COOKIE_PATH,
    maxAge: 0,
  });
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

const billing =
  (request: NextRequest) =>
  (outcome: Outcome): NextResponse =>
    finish(request, '/settings/billing', `?trial=${outcome}`);

export async function GET(request: NextRequest): Promise<NextResponse> {
  const to = billing(request);

  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;
  if (!userId) {
    return finish(request, '/login', '?callbackUrl=%2Fsettings%2Fbilling');
  }

  const config = lineConfigFrom();
  const key = process.env['TRIAL_IDENTITY_HMAC_KEY'];
  if (config === null || !key) return to('error');

  const flow = verifyFlowCookie(request.cookies.get(FLOW_COOKIE)?.value, key);
  const params = request.nextUrl.searchParams;
  if (
    flow === null ||
    flow.userId !== userId ||
    flow.state !== params.get('state')
  ) {
    return to('error');
  }

  if (params.get('error')) return to('cancelled');

  const code = params.get('code');
  if (!code) return to('error');

  // Eligibility again, now, not only when the flow began.
  if (!(await isNoCardTrialAvailable({ userId, headers: request.headers }))) {
    return to('refused');
  }

  try {
    const idToken = await exchangeCodeForIdToken(config, code);
    const { subject } = await verifyIdToken(config, idToken, flow.nonce);
    const result = await startNoCardTrial({
      userId,
      subjectHash: hashIdentity('LINE', subject, key),
      country: trustedCountry(request.headers),
    });
    return to(result.ok ? 'started' : 'refused');
  } catch (error) {
    // The message never carries the channel secret (see line-login.ts).
    logger.error('No-card trial: LINE link failed', {
      error: error instanceof Error ? error.message : 'Unknown error',
    });
    return to('error');
  }
}
