'use client';

import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';

import { Button } from '@/components/ui/button';
import { useLocale } from '@/lib/context/locale-context';

import { useThTrial } from './th-trial-context';

interface PreviewEntryModalProps {
  /** The primary button, `Esc` and `×` all call this: the visitor never loses time to the modal. */
  onStart: () => void;
}

/**
 * The entry modal (plan TA-P3, §5.2). It opens over the softly blurred workspace and starts the
 * 5-minute clock when it closes, by any of its three exits. A native modal `<dialog>`: the browser
 * keeps focus inside, handles `Esc` (the `cancel` event, turned into a start here) and gives focus
 * back when it closes.
 */
export function PreviewEntryModal({
  onStart,
}: PreviewEntryModalProps): React.JSX.Element {
  const { t } = useLocale();
  const thTrial = useThTrial();
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (!dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    }
    return () => {
      if (dialog.open) {
        if (typeof dialog.close === 'function') dialog.close();
        else dialog.removeAttribute('open');
      }
    };
  }, []);

  return (
    <dialog
      ref={dialogRef}
      data-testid="preview-entry-modal"
      aria-labelledby="preview-entry-title"
      aria-describedby="preview-entry-body"
      onCancel={(event) => {
        event.preventDefault();
        onStart();
      }}
      className="m-auto w-[min(28rem,calc(100vw-2rem))] max-w-none rounded-2xl border border-slate-200 bg-white p-0 text-foreground shadow-2xl backdrop:bg-black/50 backdrop:backdrop-blur-sm dark:border-slate-800/80 dark:bg-[#0b0e17]"
    >
      <div className="relative space-y-5 p-6 pt-8 sm:p-8">
        <h2
          id="preview-entry-title"
          className="pe-8 text-xl font-extrabold tracking-tight text-slate-900 dark:text-slate-100"
        >
          {t('terminalAds.entry.title')}
        </h2>
        <p
          id="preview-entry-body"
          className="text-sm leading-relaxed text-slate-600 dark:text-slate-300"
        >
          {t('terminalAds.entry.body')}
        </p>
        <Button size="lg" className="w-full" autoFocus onClick={onStart}>
          {t('terminalAds.entry.start')}
        </Button>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {t(
            thTrial
              ? 'terminalAds.entry.small_print_th'
              : 'terminalAds.entry.small_print'
          )}
        </p>
        <button
          type="button"
          onClick={onStart}
          aria-label={t('terminalAds.entry.close')}
          title={t('terminalAds.entry.close')}
          className="absolute end-2 top-2 flex h-11 w-11 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-slate-100"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>
    </dialog>
  );
}
