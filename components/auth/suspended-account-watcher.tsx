'use client';

import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';
import { useCallback, useEffect, useRef } from 'react';

import {
  ACCOUNT_SUSPENDED_PATH,
  SUSPENDED_NOTICE_COOKIE,
  SUSPENDED_SEEN_KEY,
  SUSPENSION_STATUS_PATH,
  onSuspensionCheckRequested,
} from '@/lib/auth/account-suspended';
import { goToSuspendedPage } from '@/lib/auth/suspended-navigation';
import { withoutCountryPrefix } from '@/lib/consent/paths';

const CHECK_INTERVAL_MS = 30_000;
/** The server keeps a ban answer for 2 s (GATE_CACHE_TTL_MS in lib/auth/user-active.ts). */
const SECOND_ASK_MS = 3_000;

function hasNotice(): boolean {
  return document.cookie.split('; ').includes(`${SUSPENDED_NOTICE_COOKIE}=1`);
}

function hasSeenPage(): boolean {
  try {
    return sessionStorage.getItem(SUSPENDED_SEEN_KEY) !== null;
  } catch {
    return false;
  }
}

/** A new sign-in: what an earlier suspension left in this browser no longer applies. */
function forgetSuspension(): void {
  document.cookie = `${SUSPENDED_NOTICE_COOKIE}=; Max-Age=0; path=/`;
  try {
    sessionStorage.removeItem(SUSPENDED_SEEN_KEY);
  } catch {
    // Storage refused: there is nothing in it to remove.
  }
}

/**
 * Takes an account that is suspended while the app is in use to /account-suspended. The server
 * decides (`/api/auth/suspension-status`); this only chooses when to ask:
 *
 * - signed in: on every page change, every 30 s and on return to the tab while it is visible, and
 *   at once when the realtime socket is closed by the server;
 * - signed out: when the session ends under an open page, on arriving at /login (where a reload or
 *   a click after the ban lands), or while the server's notice cookie is there.
 */
export function SuspendedAccountWatcher(): null {
  const { status } = useSession();
  const path = withoutCountryPrefix(usePathname() ?? '/');
  const onPage = path === ACCOUNT_SUSPENDED_PATH;
  const signedIn = status === 'authenticated' && !onPage;

  const asking = useRef(false);
  const leaving = useRef(false);
  const wasSignedIn = useRef(false);

  const ask = useCallback(async (): Promise<void> => {
    if (asking.current || leaving.current) return;
    asking.current = true;
    try {
      const response = await fetch(SUSPENSION_STATUS_PATH, {
        cache: 'no-store',
      });
      if (!response.ok) return;
      const body = (await response.json()) as { suspended?: unknown };
      if (body.suspended === true) {
        leaving.current = true;
        goToSuspendedPage();
      }
    } catch {
      // Offline or a server error: the next occasion asks again.
    } finally {
      asking.current = false;
    }
  }, []);

  useEffect(() => {
    if (status === 'authenticated') forgetSuspension();
  }, [status]);

  // Signed in: a page change is an occasion of its own (a plain click after the ban).
  useEffect(() => {
    if (!signedIn) return;
    wasSignedIn.current = true;
    void ask();
  }, [signedIn, path, ask]);

  useEffect(() => {
    if (!signedIn) return;

    const askIfVisible = (): void => {
      if (!document.hidden) void ask();
    };
    let secondAsk: ReturnType<typeof setTimeout> | undefined;
    const stopListening = onSuspensionCheckRequested(() => {
      void ask();
      clearTimeout(secondAsk);
      secondAsk = setTimeout(() => void ask(), SECOND_ASK_MS);
    });
    const interval = setInterval(askIfVisible, CHECK_INTERVAL_MS);
    window.addEventListener('focus', askIfVisible);
    document.addEventListener('visibilitychange', askIfVisible);

    return () => {
      stopListening();
      clearTimeout(secondAsk);
      clearInterval(interval);
      window.removeEventListener('focus', askIfVisible);
      document.removeEventListener('visibilitychange', askIfVisible);
    };
  }, [signedIn, ask]);

  useEffect(() => {
    if (status !== 'unauthenticated' || onPage) return;
    const ended = wasSignedIn.current;
    wasSignedIn.current = false;
    if (hasSeenPage()) return;
    if (ended || path === '/login' || hasNotice()) void ask();
  }, [status, path, onPage, ask]);

  return null;
}
