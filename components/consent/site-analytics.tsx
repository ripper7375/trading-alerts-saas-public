'use client';

import { Analytics, type BeforeSendEvent } from '@vercel/analytics/react';
import { usePathname } from 'next/navigation';

import { isAdminPath } from '@/lib/consent/paths';

/**
 * What leaves the browser for Vercel Web Analytics: nothing for the admin panel, and no query string
 * or fragment except the campaign tags (`utm_*`). Several pages carry one-time tokens or e-mail
 * addresses in the URL (password reset, e-mail verification, account deletion), and an ad click
 * arrives with `fbclid`.
 */
export function redactAnalyticsEvent(
  event: BeforeSendEvent
): BeforeSendEvent | null {
  let url: URL;
  try {
    url = new URL(event.url);
  } catch {
    return null;
  }
  if (isAdminPath(url.pathname)) return null;
  for (const key of [...url.searchParams.keys()]) {
    if (!key.startsWith('utm_')) url.searchParams.delete(key);
  }
  url.hash = '';
  return { ...event, url: url.toString() };
}

/**
 * Cookieless Vercel Web Analytics (order TA-T2, counsel item 4: no opt-in, disclosed in `/privacy`
 * section 4). Production builds only: in development the package loads its script from
 * `va.vercel-scripts.com`, which the Content-Security-Policy does not allow.
 */
export function SiteAnalytics(): React.JSX.Element | null {
  const pathname = usePathname() ?? '/';
  if (process.env.NODE_ENV !== 'production' || isAdminPath(pathname)) {
    return null;
  }
  return <Analytics beforeSend={redactAnalyticsEvent} />;
}
