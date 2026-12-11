'use client';

import { Timer } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';

import {
  fillTemplate,
  formatClock,
  formatCount,
} from '@/lib/ads/preview-format';
import { splitMinutesSeconds } from '@/lib/ads/preview-clock';
import { previewLoginHref, previewRegisterHref } from '@/lib/ads/preview-links';
import { useLocale } from '@/lib/context/locale-context';
import { trackPreviewEvent } from '@/lib/tracking/preview-tracking';
import { cn } from '@/lib/utils';

/**
 * Below 768 px: the corner, 12 px in from the top and end edges plus the device's safe area (plan
 * §5.3.1); the chart row of TA-P2 reserves it. From 768 px up (TA-P7): the middle of the top edge,
 * so a first-time visitor sees at once that the preview is timed. The centring is physical (`left`),
 * so it is the same in right-to-left languages.
 */
const POSITION_CLASSES =
  'fixed z-40 top-[calc(env(safe-area-inset-top,0px)+12px)] end-[calc(env(safe-area-inset-right,0px)+12px)] md:top-[calc(env(safe-area-inset-top,0px)+10px)] md:end-auto md:left-1/2 md:-translate-x-1/2';

interface PreviewCountdownProps {
  /** Whole seconds left (`300` .. `0`). */
  remainingSeconds: number;
  /** The last minute: the chip is marked urgent. */
  warning: boolean;
}

/**
 * The countdown chip. Below 768 px it sits in the top-right corner (mirrored to the top-left in `ar`
 * and `ur`, because it is placed with the logical `end` inset); from 768 px up it is a large amber badge
 * at the middle top with a live dot, and in the last minute a red pulsing halo (the text itself never
 * fades). A button: a tap opens a small menu, `Create free account` /
 * `Sign in`, so an eager visitor can leave early. The time is a `role="timer"` that is NOT live (no
 * announcement every second); the one-minute and end announcements are made by a separate polite
 * region in `PreviewLifecycle`.
 */
export function PreviewCountdown({
  remainingSeconds,
  warning,
}: PreviewCountdownProps): React.JSX.Element {
  const { t, language } = useLocale();
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: PointerEvent): void => {
      if (!rootRef.current?.contains(event.target as Node)) setMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const countIntent = (): void =>
    trackPreviewEvent('SignupIntent', { customData: { source: 'countdown' } });

  const { minutes, seconds } = splitMinutesSeconds(remainingSeconds);
  const time = formatClock(language, remainingSeconds);
  const accessibleName = fillTemplate(t('terminalAds.countdown.aria'), {
    minutes: formatCount(language, minutes),
    seconds: formatCount(language, seconds),
  });

  return (
    <div
      ref={rootRef}
      data-testid="preview-countdown"
      data-warning={warning ? 'true' : 'false'}
      className={POSITION_CLASSES}
    >
      {warning ? (
        <span
          data-testid="preview-countdown-urgent"
          aria-hidden="true"
          className="pointer-events-none absolute -inset-1 hidden rounded-full ring-4 ring-red-500 motion-safe:animate-pulse md:block"
        />
      ) : null}
      <button
        type="button"
        aria-label={accessibleName}
        aria-expanded={menuOpen}
        aria-controls={menuOpen ? menuId : undefined}
        onClick={() => setMenuOpen((open) => !open)}
        className={cn(
          'relative flex h-8 min-w-[88px] items-center justify-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold shadow-lg backdrop-blur transition-colors md:h-11 md:gap-2.5 md:border-2 md:px-5 md:text-base md:font-bold md:shadow-[0_6px_24px_rgba(245,158,11,0.45)]',
          warning
            ? 'max-md:border-amber-400 max-md:bg-amber-500/25 max-md:text-amber-700 max-md:motion-safe:animate-[pulse_1.2s_ease-in-out_1] max-md:dark:text-amber-300'
            : 'max-md:border-border/70 max-md:bg-background/90 max-md:text-foreground',
          'md:border-amber-400 md:bg-amber-500 md:text-slate-950 md:hover:bg-amber-400'
        )}
      >
        <span
          data-testid="preview-countdown-dot"
          aria-hidden="true"
          className="relative hidden h-2.5 w-2.5 shrink-0 md:flex"
        >
          <span className="absolute inset-0 rounded-full bg-red-600 opacity-75 motion-safe:animate-ping" />
          <span className="relative h-2.5 w-2.5 rounded-full bg-red-600" />
        </span>
        <Timer
          className="h-3.5 w-3.5 shrink-0 md:h-[18px] md:w-[18px]"
          aria-hidden="true"
        />
        <span className="hidden whitespace-nowrap md:inline">
          {t('terminalAds.countdown.label')}
        </span>
        <span
          role="timer"
          aria-live="off"
          data-testid="preview-countdown-time"
          className="font-mono tabular-nums md:text-lg md:font-extrabold"
        >
          {time}
        </span>
      </button>
      {menuOpen ? (
        <div
          id={menuId}
          role="group"
          aria-label={t('terminalAds.countdown.menu_label')}
          className="absolute end-0 top-full mt-1.5 w-52 space-y-1 rounded-xl border border-border bg-card p-1.5 shadow-xl md:end-auto md:left-1/2 md:-translate-x-1/2"
        >
          <Link
            href={previewRegisterHref(pathname)}
            onClick={countIntent}
            className="block rounded-lg px-3 py-2.5 text-sm font-semibold text-amber-700 hover:bg-muted dark:text-amber-300"
          >
            {t('terminalAds.countdown.create_account')}
          </Link>
          <Link
            href={previewLoginHref(pathname)}
            onClick={countIntent}
            className="block rounded-lg px-3 py-2.5 text-sm font-medium text-foreground hover:bg-muted"
          >
            {t('terminalAds.countdown.sign_in')}
          </Link>
        </div>
      ) : null}
    </div>
  );
}

/** How long the one-minute toast stays up. */
export const PREVIEW_TOAST_MS = 8_000;

/**
 * The one-minute reminder: a toast at the bottom, above the mobile tab bar (the corner and the chart row hold controls). It never takes focus, never blocks a tap
 * (`pointer-events-none`) and goes away by itself. It is not a live region: the polite announcement
 * of the same text comes from `PreviewLifecycle`, once.
 */
export function PreviewToast(): React.JSX.Element | null {
  const { t } = useLocale();
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(false), PREVIEW_TOAST_MS);
    return () => window.clearTimeout(timer);
  }, []);

  if (!visible) return null;
  return (
    <div
      data-testid="preview-toast"
      // `--consent-banner-inset` (TA-T2): while the consent banner is up, the toast sits above it
      className="pointer-events-none fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom,0px)+72px+var(--consent-banner-inset,0px))] z-40 mx-auto max-w-80 rounded-xl border border-amber-400/70 bg-card/95 px-3.5 py-2.5 text-sm font-medium text-foreground shadow-xl backdrop-blur md:bottom-[calc(1.5rem+var(--consent-banner-inset,0px))] xl:bottom-6"
    >
      {t('terminalAds.toast.message')}
    </div>
  );
}
