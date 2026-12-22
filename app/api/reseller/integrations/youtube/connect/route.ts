/**
 * GET /api/reseller/integrations/youtube/connect  (View Bonus v2 M3)
 *
 * Starts the OAuth flow: mints the single-use state for the session's reseller and redirects to
 * Google's consent screen (offline, read-only). A plain link in the portal points here. Answers 404
 * while `RESELLER_YOUTUBE_API_ENABLED` is off.
 */

import { NextResponse } from 'next/server';

import { requireReseller } from '@/lib/reseller/guard';
import {
  AdminApiError,
  PORTAL_BUDGETS,
  enforcePortalRateLimit,
  handlePortalError,
} from '@/lib/reseller/portal-api';
import {
  isYouTubeApiEnabled,
  isYouTubeApiUsable,
} from '@/lib/reseller/youtube-config';
import { startYouTubeConnect } from '@/lib/reseller/youtube-connection-ops';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const { session, reseller } = await requireReseller();
    if (!isYouTubeApiEnabled()) {
      throw new AdminApiError(404, 'NOT_FOUND', 'Not found');
    }
    await enforcePortalRateLimit(session.user.id, PORTAL_BUDGETS.youtube);
    if (!isYouTubeApiUsable()) {
      throw new AdminApiError(
        503,
        'YOUTUBE_NOT_CONFIGURED',
        'YouTube connection is not available right now'
      );
    }
    return NextResponse.redirect(await startYouTubeConnect(reseller.id), {
      status: 302,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    return handlePortalError(
      error,
      'GET /api/reseller/integrations/youtube/connect'
    );
  }
}
