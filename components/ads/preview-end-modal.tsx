'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { PREVIEW_REDIRECT_SECONDS } from '@/lib/ads/preview-clock';
import { fillTemplate, formatCount } from '@/lib/ads/preview-format';
import { previewLoginHref, previewRegisterHref } from '@/lib/ads/preview-links';
import { useLocale } from '@/lib/context/locale-context';
import { trackPreviewEvent } from '@/lib/tracking/preview-tracking';

import { useThTrial } from './th-trial-context';

/**
 * The end modal (plan TA-P3, §5.4): the preview reached 0:00. It cannot be dismissed (no `×`, `Esc`
 * or backdrop close), says what happens next, and 45 seconds later sends the visitor to
 * `/login?from=terminal-ads&callbackUrl=%2Fterminal` under their country prefix. A native modal
 * `<dialog>`, so the browser keeps the focus inside and the page behind inert.
 */
export function PreviewEndModal(): React.JSX.Element {
  const { t, language } = useLocale();
  const thTrial = useThTrial();
  const router = useRouter();
  const pathname = usePathname();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [secondsLeft, setSecondsLeft] = useState(PREVIEW_REDIRECT_SECONDS);
  const loginHref = previewLoginHref(pathname);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    }
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setSecondsLeft((current) => Math.max(0, current - 1));
    }, 1_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (secondsLeft === 0) router.replace(loginHref);
  }, [secondsLeft, router, loginHref]);

  // a press, not the redirect below (TA-T4)
  const countIntent = (): void =>
    trackPreviewEvent('SignupIntent', { customData: { source: 'end_modal' } });

  return (
    <dialog
      ref={dialogRef}
      data-testid="preview-end-modal"
      aria-labelledby="preview-end-title"
      aria-describedby="preview-end-body"
      // `Esc` is refused. Chrome closes a modal dialog on a second `Esc` whatever the first
      // `cancel` handler said, so a `close` that arrives while this modal is mounted opens it again.
      onCancel={(event) => event.preventDefault()}
      onClose={(event) => {
        const dialog = event.currentTarget;
        if (!dialog.open && typeof dialog.showModal === 'function') {
          dialog.showModal();
        }
      }}
      className="m-auto w-[min(30rem,calc(100vw-2rem))] max-w-none rounded-2xl border border-slate-200 bg-white p-0 text-foreground shadow-2xl backdrop:bg-black/60 backdrop:backdrop-blur-sm dark:border-slate-800/80 dark:bg-[#0b0e17]"
    >
      <div className="max-h-[calc(100dvh-2rem)] space-y-5 overflow-y-auto p-6 sm:p-8">
        <div className="space-y-2">
          <h2
            id="preview-end-title"
            className="text-xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100"
          >
            {t('terminalAds.end.title')}
          </h2>
          <p
            id="preview-end-body"
            className="text-sm text-slate-600 dark:text-slate-300"
          >
            {t('terminalAds.end.body')}
          </p>
        </div>

        <div className="space-y-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
            {t('terminalAds.end.next_heading')}
          </h3>
          <ol className="list-decimal space-y-1.5 ps-5 text-sm text-slate-600 marker:font-semibold dark:text-slate-300">
            <li>{t('terminalAds.end.step_1')}</li>
            <li>{t('terminalAds.end.step_2')}</li>
            <li>{t('terminalAds.end.step_3')}</li>
          </ol>
        </div>

        <p className="text-xs text-slate-500 dark:text-slate-400">
          {t(
            thTrial
              ? 'terminalAds.end.small_print_th'
              : 'terminalAds.end.small_print'
          )}
        </p>

        <div className="space-y-3">
          <Button asChild size="lg" className="w-full">
            <Link href={loginHref} onClick={countIntent} autoFocus>
              {t('terminalAds.end.continue')}
            </Link>
          </Button>
          <Button asChild variant="outline" size="lg" className="w-full">
            <Link href={previewRegisterHref(pathname)} onClick={countIntent}>
              {t('terminalAds.end.create_account')}
            </Link>
          </Button>
        </div>

        <p
          aria-live="polite"
          data-testid="preview-end-redirect"
          className="text-center text-xs text-slate-500 dark:text-slate-400"
        >
          {fillTemplate(t('terminalAds.end.redirecting'), {
            seconds: formatCount(language, secondsLeft),
          })}
        </p>
      </div>
    </dialog>
  );
}
