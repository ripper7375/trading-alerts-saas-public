'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

import { useConsent } from '@/components/consent/consent-provider';
import { useIsConsentBannerAllowedOnPreview } from '@/components/consent/preview-gate';
import { Button } from '@/components/ui/button';
import { isAdminPath, isTerminalAdsPath } from '@/lib/consent/paths';
import { useLocale } from '@/lib/context/locale-context';

/**
 * The room the banner takes at the bottom of the screen, published while it is shown so that the
 * preview's one-minute toast can sit above it (`PreviewToast`).
 */
export const CONSENT_BANNER_INSET_VAR = '--consent-banner-inset';

/** Accept and Reject are the same button twice: equal prominence (counsel, plan §6.4). */
const CHOICE_BUTTON_CLASSES =
  'h-auto min-h-11 w-full whitespace-normal px-3 py-2 text-center text-xs font-bold leading-tight sm:text-sm';

/**
 * The consent banner (order TA-T2): a bottom sheet below 768 px, a card in the bottom left corner
 * above that. It is not modal and not in the top layer, so every dialog of the site opens above it.
 * It is rendered in the browser only, to a visitor with no answer for the current policy version,
 * never in the admin panel, and on `/terminal-ads` only while the preview leaves room for it.
 *
 * Placement: `--floating-bottom-inset` is the height of the mobile preview's tab bar (`0px`
 * elsewhere), so the sheet stands on it; the extra pixel is the bar's top border (unset, it is 0). The card is anchored to the physical left, also in `ar` and
 * `ur`, because the Support Centre button is fixed to the physical right.
 */
export function ConsentBanner(): React.JSX.Element | null {
  const pathname = usePathname() ?? '/';
  const { hasDecided, isSettingsOpen } = useConsent();
  const allowedOnPreview = useIsConsentBannerAllowedOnPreview();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const visible =
    mounted &&
    !hasDecided &&
    !isAdminPath(pathname) &&
    (!isTerminalAdsPath(pathname) || allowedOnPreview);

  if (!visible) return null;
  return <BannerCard hidden={isSettingsOpen} />;
}

function BannerCard({ hidden }: { hidden: boolean }): React.JSX.Element {
  const { t } = useLocale();
  const { saveConsent, isPending, hasError } = useConsent();
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const banner = ref.current;
    if (!banner) return;
    const root = document.documentElement;
    const publish = (): void => {
      const height = `${banner.offsetHeight + 16}px`;
      root.style.setProperty(CONSENT_BANNER_INSET_VAR, height);
      // a focused control scrolled into view must not end up under the banner (WCAG 2.4.11)
      root.style.scrollPaddingBottom = height;
    };
    publish();
    const observer =
      typeof ResizeObserver === 'function' ? new ResizeObserver(publish) : null;
    observer?.observe(banner);
    return () => {
      observer?.disconnect();
      root.style.removeProperty(CONSENT_BANNER_INSET_VAR);
      root.style.scrollPaddingBottom = '';
    };
  }, []);

  return (
    <section
      ref={ref}
      data-testid="consent-banner"
      aria-labelledby="consent-banner-title"
      aria-describedby="consent-banner-body"
      // the settings dialog covers it; keep it mounted so its measurements stay
      aria-hidden={hidden || undefined}
      className="fixed inset-x-0 bottom-[calc(var(--floating-bottom-inset,-1px)+1px)] z-[45] flex max-h-[70dvh] flex-col gap-3 rounded-t-2xl border border-slate-200 bg-white p-4 text-start shadow-[0_-8px_30px_rgba(0,0,0,0.25)] dark:border-slate-700/80 dark:bg-[#0b0e17] md:bottom-4 md:left-4 md:right-auto md:w-[26rem] md:rounded-2xl md:shadow-2xl"
    >
      <div className="min-h-0 space-y-1.5 overflow-y-auto">
        <h2
          id="consent-banner-title"
          className="text-sm font-extrabold text-slate-900 dark:text-slate-100"
        >
          {t('consent.banner.title', 'Your privacy choices')}
        </h2>
        <p
          id="consent-banner-body"
          className="text-xs leading-relaxed text-slate-600 dark:text-slate-300"
        >
          {t(
            'consent.banner.body',
            'We use essential storage to keep DavinTrade working and to run your 5-minute preview. With your permission, we also use Meta Pixel and Meta Conversions API to measure ad performance, prevent duplicate event counting, and show relevant ads, and we store consented campaign attribution across davintrade.app and davintrade.com. You can accept or reject marketing tracking now, and change your choice anytime in Cookie settings.'
          )}
        </p>
        <Link
          href="/privacy"
          prefetch={false}
          className="inline-block text-xs font-semibold text-amber-700 underline underline-offset-2 dark:text-amber-400"
        >
          {t('Privacy Policy')}
        </Link>
      </div>

      {hasError ? (
        <p role="alert" className="text-xs font-medium text-destructive">
          {t(
            'consent.error',
            'We could not save your choice. Please try again.'
          )}
        </p>
      ) : null}

      <div className="grid shrink-0 grid-cols-2 gap-2">
        <Button
          type="button"
          disabled={isPending}
          onClick={() => void saveConsent('accept')}
          className={CHOICE_BUTTON_CLASSES}
        >
          {t('consent.accept', 'Accept marketing cookies')}
        </Button>
        <Button
          type="button"
          disabled={isPending}
          onClick={() => void saveConsent('reject')}
          className={CHOICE_BUTTON_CLASSES}
        >
          {t('consent.reject', 'Reject marketing cookies')}
        </Button>
      </div>
    </section>
  );
}
