'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { useAllowConsentBannerOnPreview } from '@/components/consent/preview-gate';
import { Button } from '@/components/ui/button';
import { previewLoginHref, previewRegisterHref } from '@/lib/ads/preview-links';
import { useLocale } from '@/lib/context/locale-context';
import { trackPreviewEvent } from '@/lib/tracking/preview-tracking';

import { useThTrial } from './th-trial-context';

/**
 * The quota screen (plan TA-P3, §5.3.2): a browser that has used its 5-minute preview sees this
 * instead of the workspace. It is the body of `/terminal-ads/preview-used` (which `middleware.ts`
 * rewrites `/terminal-ads` to) and the full-page fallback when only `localStorage` remembers the
 * used preview. The visitor chooses: there is no automatic redirect here.
 */
export function PreviewQuotaView(): React.JSX.Element {
  const { t } = useLocale();
  const thTrial = useThTrial();
  const pathname = usePathname();
  useAllowConsentBannerOnPreview(true);
  const countIntent = (): void =>
    trackPreviewEvent('SignupIntent', { customData: { source: 'quota' } });

  return (
    <main
      data-testid="preview-quota"
      // below 768 px the consent banner is a bottom sheet (TA-T2): leave it room, so nothing hides under it
      className="flex min-h-svh items-center justify-center bg-background p-4 pb-[calc(1rem+var(--consent-banner-inset,0px))] md:pb-4"
    >
      <section
        aria-labelledby="preview-quota-title"
        className="w-full max-w-md space-y-6 rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-2xl dark:border-slate-800/80 dark:bg-[#0b0e17]"
      >
        <h1
          id="preview-quota-title"
          className="text-2xl font-extrabold tracking-tight text-slate-900 dark:bg-gradient-to-r dark:from-amber-400 dark:via-amber-200 dark:to-amber-500 dark:bg-clip-text dark:text-transparent"
        >
          {t('terminalAds.quota.title')}
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          {t('terminalAds.quota.body')}
        </p>
        <div className="space-y-3">
          <Button asChild size="lg" className="w-full">
            <Link href={previewLoginHref(pathname)} onClick={countIntent}>
              {t('terminalAds.quota.sign_in')}
            </Link>
          </Button>
          <Link
            href={previewRegisterHref(pathname)}
            onClick={countIntent}
            className="block text-sm font-semibold text-amber-600 underline-offset-4 hover:underline dark:text-amber-400"
          >
            {t('terminalAds.quota.create_account')}
          </Link>
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {t(
            thTrial
              ? 'terminalAds.end.small_print_th'
              : 'terminalAds.end.small_print'
          )}
        </p>
      </section>
    </main>
  );
}
