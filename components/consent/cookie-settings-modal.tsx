'use client';

import { X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { useConsent } from '@/components/consent/consent-provider';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { useLocale } from '@/lib/context/locale-context';

const CHOICE_BUTTON_CLASSES = 'h-auto min-h-11 w-full whitespace-normal';

/**
 * Cookie & tracking settings (order TA-T2): where consent is given, changed or withdrawn after the
 * banner. A native modal `<dialog>`, kept mounted so that `close()` is what ends it (as
 * `components/ads/explore-sheet.tsx` does): the browser makes the page behind inert, handles `Escape`
 * and returns the focus. A press on the dimmed area closes it without saving.
 */
export function CookieSettingsModal(): React.JSX.Element {
  const { isSettingsOpen, closeSettings } = useConsent();
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isSettingsOpen && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
      dialog.querySelector<HTMLElement>('[role="switch"]')?.focus();
    } else if (!isSettingsOpen && dialog.open) {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }
  }, [isSettingsOpen]);

  return (
    <dialog
      ref={dialogRef}
      data-testid="cookie-settings-modal"
      aria-labelledby="cookie-settings-title"
      // `Escape` ends in the native `close` event. It arrives a frame later, so one that finds the
      // dialog open again belongs to the previous opening and is ignored.
      onClose={(event) => {
        if (!event.currentTarget.open) closeSettings();
      }}
      // a press on the dimmed area is on the dialog itself, never on the panel
      onClick={(event) => {
        if (event.target === event.currentTarget) closeSettings();
      }}
      className="m-auto w-[min(32rem,calc(100vw-1.5rem))] max-w-none overscroll-contain rounded-2xl border border-slate-200 bg-white p-0 text-start text-foreground shadow-2xl backdrop:overflow-hidden backdrop:overscroll-contain backdrop:bg-black/60 backdrop:backdrop-blur-sm dark:border-slate-800/80 dark:bg-[#0b0e17]"
    >
      {/* mounted on each opening, so the switch starts from the recorded choice */}
      {isSettingsOpen ? <SettingsPanel /> : null}
    </dialog>
  );
}

function SettingsPanel(): React.JSX.Element {
  const { t } = useLocale();
  const {
    isMarketingAllowed,
    isPending,
    hasError,
    closeSettings,
    saveConsent,
  } = useConsent();
  const [marketing, setMarketing] = useState(isMarketingAllowed);

  return (
    <div className="max-h-[calc(100dvh-2rem)] space-y-4 overflow-y-auto p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <h2
          id="cookie-settings-title"
          className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-slate-100"
        >
          {t('consent.settings.title', 'Cookie & tracking settings')}
        </h2>
        <button
          type="button"
          onClick={closeSettings}
          aria-label={t('consent.settings.close', 'Close')}
          title={t('consent.settings.close', 'Close')}
          className="-me-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-slate-100"
        >
          <X className="h-5 w-5" aria-hidden="true" />
        </button>
      </div>

      <section className="space-y-1.5 rounded-xl border border-border p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-foreground">
            {t('consent.settings.essential_title', 'Essential storage')}
          </h3>
          <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
            {t('consent.settings.always_active', 'Always active')}
          </span>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {t(
            'consent.settings.essential_body',
            'Required for sign-in sessions, security, language and display preferences, and enforcing the one-per-browser 5-minute guest preview quota (no personal identifier stored).'
          )}
        </p>
      </section>

      <section className="space-y-1.5 rounded-xl border border-border p-4">
        <div className="flex items-center justify-between gap-3">
          <h3
            id="cookie-settings-marketing"
            className="text-sm font-bold text-foreground"
          >
            {t(
              'consent.settings.marketing_title',
              'Marketing & ad attribution'
            )}
          </h3>
          <Switch
            checked={marketing}
            onCheckedChange={setMarketing}
            aria-labelledby="cookie-settings-marketing"
            aria-describedby="cookie-settings-marketing-body"
          />
        </div>
        <p
          id="cookie-settings-marketing-body"
          className="text-xs leading-relaxed text-muted-foreground"
        >
          {t(
            'consent.settings.marketing_body',
            'Allows Meta Pixel, Meta Conversions API, and shared cross-domain attribution between davintrade.app and davintrade.com. Turning this off stops future marketing events and removes your marketing visitor token, though hashed data already sent to Meta before withdrawal cannot be recalled.'
          )}
        </p>
      </section>

      {hasError ? (
        <p role="alert" className="text-xs font-medium text-destructive">
          {t(
            'consent.error',
            'We could not save your choice. Please try again.'
          )}
        </p>
      ) : null}

      <div className="space-y-2">
        <Button
          type="button"
          disabled={isPending}
          onClick={() => void saveConsent(marketing ? 'accept' : 'reject')}
          className={CHOICE_BUTTON_CLASSES}
        >
          {t('consent.settings.save', 'Save preferences')}
        </Button>
        <div className="grid grid-cols-2 gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={isPending}
            onClick={() => void saveConsent('accept')}
            className={CHOICE_BUTTON_CLASSES}
          >
            {t('consent.accept', 'Accept marketing cookies')}
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={isPending}
            onClick={() => void saveConsent('reject')}
            className={CHOICE_BUTTON_CLASSES}
          >
            {t('consent.reject', 'Reject marketing cookies')}
          </Button>
        </div>
      </div>
    </div>
  );
}
