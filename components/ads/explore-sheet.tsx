'use client';

import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { previewRegisterHref } from '@/lib/ads/preview-links';
import { useLocale } from '@/lib/context/locale-context';
import { trackPreviewEvent } from '@/lib/tracking/preview-tracking';

export type ExploreTopic = 'dashboard' | 'alerts' | 'notifications';

/** The screenshots of the signed-in pages, `1920x902` each (`public/ads/terminal/`). */
const SHEETS: Record<
  ExploreTopic,
  { image: string; titleKey: string; bodyKey: string }
> = {
  dashboard: {
    image: '/ads/terminal/dashboard.webp',
    titleKey: 'terminalAds.explore.dashboard_title',
    bodyKey: 'terminalAds.explore.dashboard_body',
  },
  alerts: {
    image: '/ads/terminal/alerts.webp',
    titleKey: 'terminalAds.explore.alerts_title',
    bodyKey: 'terminalAds.explore.alerts_body',
  },
  notifications: {
    image: '/ads/terminal/notifications.webp',
    titleKey: 'terminalAds.explore.notifications_title',
    bodyKey: 'terminalAds.explore.notifications_body',
  },
};

interface ExploreSheetProps {
  /** The page to show; `null` closes the sheet. */
  topic: ExploreTopic | null;
  onClose: () => void;
}

/**
 * The preview sheet of `/terminal-ads` (plan TA-P5, §5.5, decision D6): a signed-out visitor who
 * chooses Main Dashboard, Real-Time Alerts or Notifications sees the page here, with a way to a free
 * account, instead of being sent to the login by a protected route.
 *
 * A native modal `<dialog>`, kept mounted so that `close()` is what ends it: the browser makes the page
 * behind it inert, handles `Escape` and returns the focus to where it was. A press on the dimmed area
 * and "Back to workspace" close it as well. The countdown keeps running underneath, and the end modal
 * opens above it.
 */
export function ExploreSheet({
  topic,
  onClose,
}: ExploreSheetProps): React.JSX.Element {
  const { t } = useLocale();
  const pathname = usePathname();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const ctaRef = useRef<HTMLAnchorElement>(null);
  const sheet = topic === null ? null : SHEETS[topic];
  const countedRef = useRef<ExploreTopic | null>(null);

  // each opening counts once (TA-T4); an effect that runs again for the same sheet does not
  useEffect(() => {
    if (topic !== null && topic !== countedRef.current) {
      trackPreviewEvent('PreviewEngaged', {
        engagement: 'sheet',
        customData: { topic },
      });
    }
    countedRef.current = topic;
  }, [topic]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (topic !== null && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
      ctaRef.current?.focus();
    } else if (topic === null && dialog.open) {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }
  }, [topic]);

  return (
    <dialog
      ref={dialogRef}
      data-testid="explore-sheet"
      aria-labelledby="explore-sheet-title"
      aria-describedby="explore-sheet-body"
      // `Escape` and `dialog.close()` both end in the native `close` event. It arrives a frame later, so
      // one that finds the dialog open again belongs to the previous sheet and is ignored.
      onClose={(event) => {
        if (!event.currentTarget.open) onClose();
      }}
      // a press on the dimmed area is on the dialog itself, never on the panel
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="m-auto w-[min(56rem,calc(100vw-1.5rem))] max-w-none overscroll-contain rounded-2xl border border-slate-200 bg-white p-0 text-foreground shadow-2xl backdrop:bg-black/60 backdrop:backdrop-blur-sm dark:border-slate-800/80 dark:bg-[#0b0e17]"
    >
      {sheet === null ? null : (
        <div className="max-h-[calc(100dvh-2rem)] space-y-4 overflow-y-auto p-4 sm:p-6">
          <Image
            src={sheet.image}
            alt={t(sheet.titleKey)}
            width={1920}
            height={902}
            sizes="(max-width: 928px) 100vw, 848px"
            loading="eager"
            className="h-auto w-full rounded-lg border border-slate-200 bg-[#0a0a0f] dark:border-slate-800"
          />

          <div className="space-y-2">
            <Badge className="border-amber-500/40 bg-amber-500/20 font-bold text-amber-700 dark:text-amber-300">
              {t('terminalAds.explore.included')}
            </Badge>
            <h2
              id="explore-sheet-title"
              className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-slate-100"
            >
              {t(sheet.titleKey)}
            </h2>
            <p
              id="explore-sheet-body"
              className="text-sm text-slate-600 dark:text-slate-300"
            >
              {t(sheet.bodyKey)}
            </p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row-reverse">
            <Button asChild size="lg" className="w-full sm:flex-1">
              <Link
                ref={ctaRef}
                prefetch={false}
                href={previewRegisterHref(pathname)}
                onClick={() =>
                  trackPreviewEvent('SignupIntent', {
                    customData: { source: 'sheet' },
                  })
                }
              >
                {t('terminalAds.explore.create_account')}
              </Link>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="lg"
              onClick={onClose}
              className="w-full sm:flex-1"
            >
              {t('terminalAds.explore.back')}
            </Button>
          </div>
        </div>
      )}
    </dialog>
  );
}
