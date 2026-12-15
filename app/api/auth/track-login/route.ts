import { NextRequest, NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';

import { authOptions } from '@/lib/auth/auth-options';
import {
  rememberAccountLocaleIfAbsent,
  syncAccountLocaleFromRequest,
} from '@/lib/email/recipient-locale';
import { LOCALE_EXPLICIT_COOKIE } from '@/lib/i18n/locale-resolver';
import { getLoginContext } from '@/lib/security/device-detection';

/**
 * Track Login API Route
 *
 * POST: After a successful sign-in, start the account's saved language from the
 * browser's (see below) and answer with the device and the place.
 *
 * This endpoint is called client-side after NextAuth redirects to the dashboard.
 * Since WS-21 it writes NO login history and sends NO new-device alert: the server
 * does both at sign-in (`lib/security/sign-in-alerts.ts`, called from the `jwt`
 * callback), so a mobile sign-in, a closed tab or a blocked script no longer skips
 * them and this hook can no longer raise a second one.
 */

/**
 * POST /api/auth/track-login
 * After a successful sign-in: start the saved language, answer with the device and place.
 * The body the hook sends (`{ provider }`) is no longer read: nothing is recorded here.
 */
export async function POST(request: NextRequest): Promise<NextResponse> {
  try {
    // Check authentication
    const session = await getServerSession(authOptions);
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Get login context (device and location, for the answer only)
    const context = await getLoginContext();

    // The mail no request triggers (receipts, commissions) is written in the
    // account's saved language. A visitor who picked a language or a country
    // before signing in (the explicit marker) has it saved over whatever an older
    // sign-in left; with no pick, a browser only starts a language the account
    // has none of yet, so opening another browser never overwrites the account.
    const pickedBeforeSignIn = request.cookies.has(LOCALE_EXPLICIT_COOKIE);
    if (pickedBeforeSignIn) {
      await syncAccountLocaleFromRequest(session.user.id, request, {
        explicit: true,
      });
    } else {
      await rememberAccountLocaleIfAbsent(session.user.id);
    }

    const response = NextResponse.json({
      success: true,
      deviceType: context.device.deviceType,
      location: `${context.location.city}, ${context.location.country}`,
    });
    // Spent: the pick is on the account now.
    if (pickedBeforeSignIn) {
      response.cookies.set(LOCALE_EXPLICIT_COOKIE, '', {
        path: '/',
        maxAge: 0,
        sameSite: 'lax',
      });
    }
    return response;
  } catch (error) {
    console.error('[POST /api/auth/track-login] Error:', error);
    return NextResponse.json(
      { error: 'Failed to track login' },
      { status: 500 }
    );
  }
}
