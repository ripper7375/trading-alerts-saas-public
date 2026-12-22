/**
 * GET /api/reseller/integrations/youtube/callback  (View Bonus v2 M3)
 *
 * Where Google returns the reseller. The state is consumed first and must have been minted for this
 * session's reseller, so a replayed or foreign callback does nothing. Every outcome is a redirect to
 * the dashboard with a fixed word in `?youtube=`: no code, token or provider message is ever
 * echoed or logged.
 */

import { NextRequest, NextResponse } from 'next/server';

import { AuthError } from '@/lib/auth/errors';
import { requireReseller } from '@/lib/reseller/guard';
import {
  AdminApiError,
  PORTAL_BUDGETS,
  clientIp,
  enforcePortalRateLimit,
  handlePortalError,
} from '@/lib/reseller/portal-api';
import { YouTubeApiError } from '@/lib/reseller/youtube-api';
import { isYouTubeApiEnabled } from '@/lib/reseller/youtube-config';
import {
  completeYouTubeConnect,
  consumeOAuthState,
} from '@/lib/reseller/youtube-connection-ops';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type Result =
  | 'connected'
  | 'denied'
  | 'invalid_state'
  | 'scopes'
  | 'no_channel'
  | 'failed';

const FAILURES: Partial<Record<string, Result>> = {
  SCOPES_MISSING: 'scopes',
  NO_CHANNEL: 'no_channel',
};

export async function GET(request: NextRequest) {
  const back = (result: Result) =>
    NextResponse.redirect(
      new URL(`/reseller/dashboard?youtube=${result}`, request.url),
      { status: 303, headers: { 'Cache-Control': 'no-store' } }
    );
  try {
    const { session, reseller } = await requireReseller();
    if (!isYouTubeApiEnabled()) {
      return handlePortalError(
        new AdminApiError(404, 'NOT_FOUND', 'Not found'),
        'GET /api/reseller/integrations/youtube/callback'
      );
    }
    await enforcePortalRateLimit(session.user.id, PORTAL_BUDGETS.youtube);

    const query = request.nextUrl.searchParams;
    const valid = await consumeOAuthState(
      query.get('state') ?? '',
      reseller.id
    );
    if (!valid) return back('invalid_state');
    if (query.get('error')) return back('denied');
    const code = query.get('code');
    if (!code) return back('failed');

    await completeYouTubeConnect(reseller.id, code, clientIp(request));
    return back('connected');
  } catch (error) {
    // the dashboard sends a signed-out or suspended visitor where they belong
    if (!(error instanceof AuthError)) {
      console.error('[reseller-youtube] connect failed', {
        kind:
          error instanceof YouTubeApiError
            ? error.code
            : error instanceof Error
              ? error.name
              : 'unknown',
      });
    }
    return back(
      error instanceof YouTubeApiError
        ? (FAILURES[error.code] ?? 'failed')
        : 'failed'
    );
  }
}
