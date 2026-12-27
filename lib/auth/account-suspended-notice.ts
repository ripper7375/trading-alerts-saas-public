import { cookies } from 'next/headers';

import {
  SUSPENDED_NOTICE_COOKIE,
  SUSPENDED_NOTICE_MAX_AGE_SECONDS,
} from '@/lib/auth/account-suspended';

/**
 * Leaves the notice that this browser's session was refused because the account is suspended
 * (server only). Call it only after the browser's own session or refresh token named the account.
 * Not possible while a Server Component renders (Next refuses `cookies().set` there); the session
 * cookie then stays, and the status route reads it instead.
 */
export async function markAccountSuspended(): Promise<void> {
  try {
    (await cookies()).set(SUSPENDED_NOTICE_COOKIE, '1', {
      maxAge: SUSPENDED_NOTICE_MAX_AGE_SECONDS,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      httpOnly: false,
      path: '/',
    });
  } catch {
    // Read-only cookies or no request at all: the refusal stands without the notice.
  }
}
