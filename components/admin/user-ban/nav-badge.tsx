'use client';

/**
 * The count beside "User Ban" in the admin sidebar, and a toast when a new case arrives (design
 * §11.5). It polls every 30 s while the tab is visible.
 */

import { useCallback, useEffect, useRef, useState } from 'react';

import { ToastContainer } from '@/components/ui/toast-container';
import { useToast } from '@/hooks/use-toast';
import type { BanSummary } from '@/lib/admin/user-ban/types';

export const BADGE_POLL_MS = 30_000;

/** A case page sends this after it changed what the badge counts. */
export const BAN_CHANGED_EVENT = 'user-ban:changed';

export function UserBanNavBadge(): React.ReactElement {
  const [count, setCount] = useState(0);
  const previousUnseen = useRef<number | null>(null);
  const { toasts, info, removeToast } = useToast();

  const poll = useCallback(async (): Promise<void> => {
    if (document.hidden) return;
    try {
      const response = await fetch('/api/admin/user-ban/summary', {
        cache: 'no-store',
      });
      if (!response.ok) return;
      const { unseen, appealsPending } = (await response.json()) as BanSummary;
      setCount(unseen + appealsPending);
      if (previousUnseen.current !== null && unseen > previousUnseen.current) {
        info('New ban case', `${unseen} not opened yet`);
      }
      previousUnseen.current = unseen;
    } catch {
      // The next poll tries again; a badge is not worth an error message.
    }
  }, [info]);

  useEffect(() => {
    const run = (): void => void poll();
    run();
    const timer = setInterval(run, BADGE_POLL_MS);
    window.addEventListener(BAN_CHANGED_EVENT, run);
    document.addEventListener('visibilitychange', run);
    return () => {
      clearInterval(timer);
      window.removeEventListener(BAN_CHANGED_EVENT, run);
      document.removeEventListener('visibilitychange', run);
    };
  }, [poll]);

  return (
    <>
      {count > 0 && (
        <span
          data-testid="user-ban-badge"
          className="pointer-events-none absolute right-1 top-1 rounded-full bg-red-600 px-1.5 text-xs font-bold text-white sm:right-3 sm:top-1/2 sm:-translate-y-1/2"
        >
          {count > 99 ? '99+' : count}
          <span className="sr-only"> unseen ban cases and waiting appeals</span>
        </span>
      )}
      <ToastContainer toasts={toasts} onDismiss={removeToast} />
    </>
  );
}
