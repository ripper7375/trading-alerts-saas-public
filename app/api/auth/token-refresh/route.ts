import { cookies } from 'next/headers';
import { NextRequest, NextResponse } from 'next/server';

import {
  createOperationApi,
  unwrapOperationApi,
} from '@/lib/api/generated/operation-api/client';
import { markAccountSuspended } from '@/lib/auth/account-suspended-notice';
import { recordSessionCountry } from '@/lib/auth/session-tracker';
import { ACCOUNT_BANNED_CODE } from '@/lib/auth/user-active';
import { csrfErrorResponse, validateOrigin } from '@/lib/csrf';
import {
  forwardedRequestContext,
  OperationServiceError,
} from '@/lib/operation-service/client';
import {
  REFRESH_COOKIE_MAX_AGE,
  REFRESH_COOKIE_NAME,
  SESSION_COOKIE_MAX_AGE,
  SESSION_COOKIE_NAME,
  tokenCookieOptions,
} from '@/lib/operation-service/cookies';

interface RefreshSuccessBody {
  accessToken: string;
  refreshToken: string;
}

// Backs the silent-refresh loop (components/auth/token-refresh-provider.tsx).
// Rotates the refresh token on every call (operation-service's
// RefreshTokenService.rotate — old token revoked, new one issued) rather than
// reusing a static one, per the order's candidate step. The raw refresh
// token never reaches client JS — it lives only in this httpOnly cookie,
// stricter than the order's literal "client-side... replace" wording, which
// assumed client-visible storage; recorded as a Deviation (security-
// hardening, not a downgrade, so not escalated).
export async function POST(request: NextRequest): Promise<NextResponse> {
  if (!(await validateOrigin())) {
    return csrfErrorResponse() as NextResponse;
  }

  const cookieStore = await cookies();
  const refreshToken = cookieStore.get(REFRESH_COOKIE_NAME)?.value;

  if (!refreshToken) {
    return NextResponse.json(
      { error: 'NO_REFRESH_TOKEN', message: 'Not authenticated' },
      { status: 401 }
    );
  }

  try {
    const api = createOperationApi(null);
    const apiResult = await api.POST('/auth/refresh', {
      body: { refreshToken } as never,
      headers: forwardedRequestContext(request),
    });
    const result = await unwrapOperationApi<RefreshSuccessBody>(apiResult);

    cookieStore.set(
      SESSION_COOKIE_NAME,
      result.accessToken,
      tokenCookieOptions(SESSION_COOKIE_MAX_AGE)
    );
    cookieStore.set(
      REFRESH_COOKIE_NAME,
      result.refreshToken,
      tokenCookieOptions(REFRESH_COOKIE_MAX_AGE)
    );

    await recordSessionCountry(result.accessToken, request.headers);

    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof OperationServiceError) {
      // Only a rejection of the token itself ends the session: 401 (invalid,
      // revoked or expired) or 403 (account deactivated). Both cookies are
      // then cleared, so the client's next request falls through to a
      // logged-out state instead of retrying a dead refresh token forever.
      // Any other failure (database timeout, rate limit, service down) says
      // nothing about the token: the cookies stay and the next tick retries.
      if (error.status === 401 || error.status === 403) {
        cookieStore.delete(SESSION_COOKIE_NAME);
        cookieStore.delete(REFRESH_COOKIE_NAME);
      }
      // The cookies that said who this was are gone: leave the reason for the watcher.
      if (error.body.error === ACCOUNT_BANNED_CODE) {
        await markAccountSuspended();
      }

      return NextResponse.json(
        {
          error: error.body.error,
          message: error.body.message,
          // A banned or terminated account is also named in `code` (UB-2a).
          ...(error.body.error === ACCOUNT_BANNED_CODE
            ? { code: ACCOUNT_BANNED_CODE }
            : {}),
        },
        { status: error.status }
      );
    }
    console.error('[token-refresh] operation-service call failed:', error);
    return NextResponse.json(
      { error: 'SERVER_ERROR', message: 'Something went wrong' },
      { status: 500 }
    );
  }
}
