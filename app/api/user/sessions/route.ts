/**
 * User Sessions API
 *
 * GET - List all active sessions for the authenticated user
 * DELETE - Revoke all sessions, the current one included
 *
 * @module app/api/user/sessions/route
 */

import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';

import { authOptions } from '@/lib/auth/auth-options';
import { endAllSessions } from '@/lib/auth/session-version';
import { forgetDeviceSession } from '@/lib/auth/user-active';
import {
  getUserSessions,
  recordSessionCountry,
  revokeAllSessions,
  trackSession,
} from '@/lib/auth/session-tracker';
import { shouldUseOperationServiceForUserSessions } from '@/lib/operation-service/flags';
import {
  forwardRequestToOperationService,
  OperationServiceError,
} from '@/lib/operation-service/write-routes';
import { trustedCountry } from '@/lib/trial/trusted-country';

/**
 * GET /api/user/sessions
 *
 * Returns all active sessions for the authenticated user.
 */
export async function GET(req: NextRequest): Promise<NextResponse> {
  try {
    const session = await getServerSession(authOptions);

    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get session token from cookies
    const sessionToken =
      req.cookies.get('next-auth.session-token')?.value ||
      req.cookies.get('__Secure-next-auth.session-token')?.value;

    if (shouldUseOperationServiceForUserSessions()) {
      // operation-service refreshes the row but cannot see the country.
      await recordSessionCountry(sessionToken, req.headers);
      const { status: opStatus, body } = await forwardRequestToOperationService(
        req,
        '/user/sessions'
      );
      return NextResponse.json(body, { status: opStatus });
    }

    // Track current session if not already tracked
    if (sessionToken) {
      const userAgent = req.headers.get('user-agent') || '';
      const ip =
        req.headers.get('x-forwarded-for')?.split(',')[0] ||
        req.headers.get('x-real-ip') ||
        'Unknown';

      await trackSession({
        userId: session.user.id,
        sessionToken,
        userAgent,
        ipAddress: ip,
        country: trustedCountry(req.headers),
      });
    }

    // Get all sessions
    const sessions = await getUserSessions(session.user.id, sessionToken);

    return NextResponse.json({ sessions });
  } catch (error) {
    if (error instanceof OperationServiceError) {
      return NextResponse.json(error.body, { status: error.status });
    }
    console.error('[Sessions API] Error fetching sessions:', error);
    return NextResponse.json(
      { error: 'Failed to fetch sessions' },
      { status: 500 }
    );
  }
}

/**
 * DELETE /api/user/sessions
 *
 * Ends every session of the account, the current one included.
 */
export async function DELETE(req: NextRequest): Promise<NextResponse> {
  try {
    const session = await getServerSession(authOptions);

    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    if (shouldUseOperationServiceForUserSessions()) {
      const { status: opStatus, body } = await forwardRequestToOperationService(
        req,
        '/user/sessions'
      );
      return NextResponse.json(body, { status: opStatus });
    }

    // CODE-02B: "log out all" raises the account's session version, deletes its refresh tokens
    // and ends its device rows in one transaction: every access token minted so far is refused,
    // the caller's own included. First, so a failure here leaves the list of devices as it was
    // instead of claiming a revocation that did not happen.
    const ended = await endAllSessions(session.user.id);
    for (const id of ended) forgetDeviceSession(id);

    // Sweeps up a row written since (WS-12b: no session is kept).
    const count = ended.length + (await revokeAllSessions(session.user.id));

    return NextResponse.json({
      success: true,
      message: `Revoked ${count} session${count === 1 ? '' : 's'}`,
      revokedCount: count,
    });
  } catch (error) {
    if (error instanceof OperationServiceError) {
      return NextResponse.json(error.body, { status: error.status });
    }
    console.error('[Sessions API] Error revoking sessions:', error);
    return NextResponse.json(
      { error: 'Failed to revoke sessions' },
      { status: 500 }
    );
  }
}
