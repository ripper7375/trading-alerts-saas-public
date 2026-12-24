'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useSession } from 'next-auth/react';

import { Button } from '@/components/ui/button';
import { useLocale } from '@/lib/context/locale-context';
import {
  dismissPendingRedemption,
  readPendingRedemption,
} from '@/lib/reseller/pending-code';

/** `/redeem` and `/<cc>/redeem`: the page already says what to do. */
const REDEEM_PATH = /^(?:\/[A-Za-z]{2})?\/redeem\/?$/;

/**
 * Asks a signed-in visitor to finish a redemption they started on `/redeem`.
 * E-mail sign-up and verification end on the workbench, not on `/redeem`.
 *
 * The link is the bare `/redeem`: the code stays in this browser's storage and
 * never travels in a URL.
 */
export function PendingCodePrompt(): React.ReactElement | null {
  const { t } = useLocale();
  const { status } = useSession();
  const pathname = usePathname();
  const [show, setShow] = useState(false);

  // Storage exists in the browser only, so this is read after hydration and
  // again on each page: a redemption or a dismissal ends the reminder.
  useEffect(() => {
    const entry =
      status === 'authenticated' && !REDEEM_PATH.test(pathname ?? '')
        ? readPendingRedemption()
        : null;
    setShow(entry !== null && !entry.dismissed);
  }, [status, pathname]);

  if (!show) return null;

  return (
    // Above the support button, or above the consent banner when that is
    // taller; from xl up the banner is beside the card, not under it.
    <div
      role="status"
      data-testid="pending-code-prompt"
      className="fixed inset-x-3 bottom-[calc(max(5.5rem,var(--consent-banner-inset,0px)+1.5rem)+var(--floating-bottom-inset,0px))] z-40 mx-auto max-w-sm space-y-3 rounded-xl border border-amber-400/70 bg-card p-4 text-center shadow-xl xl:bottom-[calc(5.5rem+var(--floating-bottom-inset,0px))]"
    >
      <p className="text-sm font-medium text-foreground">
        {t('redeem.resume.message', 'Finish activating your code.')}
      </p>
      <div className="flex flex-wrap justify-center gap-2">
        <Button asChild size="sm">
          <Link href="/redeem">
            {t('redeem.resume.action', 'Activate code')}
          </Link>
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => {
            dismissPendingRedemption();
            setShow(false);
          }}
        >
          {t('Dismiss')}
        </Button>
      </div>
    </div>
  );
}
