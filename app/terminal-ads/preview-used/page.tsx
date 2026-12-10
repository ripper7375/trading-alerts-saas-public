import type { Metadata } from 'next';

import { PreviewQuotaView } from '@/components/ads/preview-quota-view';
import { localizedMetadata } from '@/lib/i18n/server-metadata';

/**
 * Never indexed, whatever the layout says (plan D13): this page exists only for a browser whose
 * preview is used up.
 */
export async function generateMetadata(): Promise<Metadata> {
  const base = await localizedMetadata(
    {
      key: 'terminalAds.quota.title',
      fallback: 'Your preview quota has been used up',
    },
    {
      key: 'terminalAds.quota.body',
      fallback:
        "You've already used your 5-minute PRO preview on this browser. Please sign in, or create a free account, to keep using DavinTrade.",
    }
  );
  return { ...base, robots: { index: false, follow: false } };
}

/**
 * `/terminal-ads/preview-used` (plan TA-P3, §5.3.2): the quota page. `middleware.ts` rewrites
 * `/terminal-ads` and `/<cc>/terminal-ads` here (the URL does not change) once the preview is used.
 * Opening it directly is harmless: it only shows this page. It reads no session and sets nothing.
 */
export default function PreviewUsedPage(): React.ReactElement {
  return <PreviewQuotaView />;
}
