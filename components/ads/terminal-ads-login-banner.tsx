'use client';

import { Info } from 'lucide-react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

import { countryPrefixOf } from '@/lib/ads/preview-links';
import { safeCallbackUrl } from '@/lib/auth/safe-callback-url';
import { useLocale } from '@/lib/context/locale-context';
import { trackPreviewEvent } from '@/lib/tracking/preview-tracking';

/** The path the banner's link returns to after sign-up, when the page was not given one. */
const DEFAULT_RETURN_PATH = '/terminal';

/**
 * The `/login` banner for a visitor sent by the ad preview (plan TA-P3, §5.4): shown above the form
 * when the URL has `from=terminal-ads`. It links to `/register` and keeps the page's `callbackUrl`.
 * Presentation only: it reads the address and changes nothing in the sign-in logic. Read after mount,
 * so the server render and the first client render agree.
 */
export function TerminalAdsLoginBanner(): React.JSX.Element | null {
  const { t } = useLocale();
  const pathname = usePathname();
  const [callbackUrl, setCallbackUrl] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('from') === 'terminal-ads') {
      setCallbackUrl(
        safeCallbackUrl(params.get('callbackUrl'), DEFAULT_RETURN_PATH)
      );
    }
  }, []);

  if (callbackUrl === null) return null;

  return (
    <div
      role="status"
      data-testid="terminal-ads-login-banner"
      className="flex w-full max-w-md items-start gap-3 rounded-xl border border-amber-400/50 bg-amber-500/10 p-4 text-sm text-slate-800 dark:text-slate-100"
    >
      <Info
        className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
        aria-hidden="true"
      />
      <div className="space-y-1.5">
        <p>{t('terminalAds.loginBanner.message')}</p>
        <Link
          href={`${countryPrefixOf(pathname)}/register?callbackUrl=${encodeURIComponent(callbackUrl)}`}
          onClick={() =>
            trackPreviewEvent('SignupIntent', {
              customData: { source: 'login_banner' },
            })
          }
          className="font-semibold text-amber-700 underline underline-offset-4 dark:text-amber-300"
        >
          {t('terminalAds.loginBanner.cta')}
        </Link>
      </div>
    </div>
  );
}
