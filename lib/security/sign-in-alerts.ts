/**
 * Server-side sign-in alerts and the "you were signed out" notice (WS-21, D-23).
 *
 * The browser hook that used to record a login and raise the new-device alert
 * (`POST /api/auth/track-login`) never ran for a mobile sign-in, a closed tab or a blocked
 * script. The `jwt` callback of `lib/auth/auth-options.ts` now calls `scheduleSignInAlert` at
 * every sign-in: the login context (device, place, IP) and the language hint of the request
 * are read while the request is live, and the work itself runs in `after()`, so the sign-in is
 * neither delayed nor failed by it.
 *
 * Every function here is best effort and never throws.
 *
 * @module lib/security/sign-in-alerts
 */

import 'server-only';

import { cookies } from 'next/headers';
import { after } from 'next/server';

import type { EmailLocaleHint } from '@/lib/email/i18n';
import { requestEmailLocaleHint } from '@/lib/email/recipient-locale';

import {
  getLoginContext,
  parseUserAgent,
  recordLoginAttempt,
  sendNewDeviceAlert,
  type LoginContext,
} from './device-detection';

/**
 * The cookie that tells the login page a session ended. The login form (a client component)
 * reads the same literal; a test of each side pins it.
 */
export const SESSION_ENDED_COOKIE = 'dt-session-ended';

/** The notice cookie lives 10 minutes: long enough for the redirects, short enough to go stale. */
const SESSION_ENDED_MAX_AGE_SECONDS = 10 * 60;

/** What a sign-in request tells us, read while the request is live. */
export interface CapturedSignIn {
  context: LoginContext;
  /** The reader's language and formats as this request carried them. */
  hint: EmailLocaleHint;
}

/** Reads the request in flight. `null` when it cannot be read (never throws). */
export async function captureSignIn(): Promise<CapturedSignIn | null> {
  try {
    const [context, hint] = await Promise.all([
      getLoginContext(),
      requestEmailLocaleHint(),
    ]);
    return { context, hint };
  } catch (error) {
    console.error(
      '[SignInAlerts] Could not read the sign-in request:',
      error instanceof Error ? error.message : 'Unknown error'
    );
    return null;
  }
}

/**
 * Records the sign-in in the login history and, when the device is new (or devices were signed
 * out), raises the alert row and the e-mail. The e-mail honours the `newDeviceAlerts` switch,
 * except for a signed-out list. Never throws: a failure of the database or the mail service
 * costs the alert, never the sign-in.
 */
export async function raiseSignInAlert(
  userId: string,
  captured: CapturedSignIn,
  options: { provider?: string; signedOutDevices?: string[] } = {}
): Promise<void> {
  try {
    const { isNewDevice } = await recordLoginAttempt(
      userId,
      'SUCCESS',
      options.provider ?? 'credentials',
      captured.context
    );
    const signedOutDevices = (options.signedOutDevices ?? []).filter(
      (name) => name.trim() !== ''
    );
    if (!isNewDevice && signedOutDevices.length === 0) return;

    await sendNewDeviceAlert(userId, captured.context, {
      requestHint: captured.hint,
      signedOutDevices,
    });
  } catch (error) {
    console.error(
      '[SignInAlerts] Could not raise the sign-in alert:',
      error instanceof Error ? error.message : 'Unknown error'
    );
  }
}

/**
 * The name of a signed-out device in the alert (WS-22): the browser and the system, as the alert
 * already names devices, never the raw user agent. Never blank: a blank name is dropped, and the
 * person would not learn that a device lost its session. operation-service has its own copy
 * (`auth.service.ts`); both test suites run one table.
 */
export function describeDevice(userAgent: string | null): string {
  const { browser, os } = parseUserAgent(userAgent ?? '');
  return (
    [browser, os].filter((part) => part !== 'Unknown').join(' on ') ||
    'Unknown device'
  );
}

/**
 * Called by the `jwt` callback at a sign-in. Reads the request now; the rest runs in `after()`.
 * Never throws (`after()` itself throws outside a request scope, which a test or a script can be).
 */
export async function scheduleSignInAlert(
  userId: string,
  provider: string,
  options: { signedOutDevices?: string[] } = {}
): Promise<void> {
  try {
    const captured = await captureSignIn();
    if (!captured) return;
    after(() => raiseSignInAlert(userId, captured, { ...options, provider }));
  } catch (error) {
    console.error(
      '[SignInAlerts] Could not schedule the sign-in alert:',
      error instanceof Error ? error.message : 'Unknown error'
    );
  }
}

/**
 * Leaves the notice cookie for the login page: the session of this browser just ended. Not
 * possible while a Server Component renders (Next refuses `cookies().set` there), so the caller
 * lives with a refusal: this swallows it, and the notice then simply does not appear.
 * HTTP-readable on purpose (the login form deletes it) and without any user data.
 */
export async function markSessionEnded(): Promise<void> {
  try {
    (await cookies()).set(SESSION_ENDED_COOKIE, '1', {
      maxAge: SESSION_ENDED_MAX_AGE_SECONDS,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      httpOnly: false,
      path: '/',
    });
  } catch {
    // Read-only cookies (a render) or no request at all: no notice, the refusal stands.
  }
}
