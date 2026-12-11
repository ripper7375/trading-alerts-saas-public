'use client';

import { useConsent } from '@/components/consent/consent-provider';
import { useLocale } from '@/lib/context/locale-context';

/**
 * Opens the cookie settings dialog: the way to withdraw consent from the footer, the privacy policy
 * and Settings -> Privacy (order TA-T2). A plain button; the caller styles it. Its words default to
 * "Cookie settings" in the visitor's language.
 */
export function CookieSettingsTrigger({
  className,
  children,
}: {
  className?: string;
  children?: React.ReactNode;
}): React.JSX.Element {
  const { t } = useLocale();
  const { openSettings } = useConsent();

  return (
    <button
      type="button"
      data-testid="cookie-settings-trigger"
      aria-haspopup="dialog"
      onClick={openSettings}
      className={className}
    >
      {children ?? t('consent.trigger', 'Cookie settings')}
    </button>
  );
}
