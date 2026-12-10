import type { Metadata } from 'next';
import { headers } from 'next/headers';

import { ThTrialProvider } from '@/components/ads/th-trial-context';
import { getServerAppearance } from '@/lib/appearance/server-appearance';
import { isNoCardTrialOfferedHere } from '@/lib/trial/no-card-availability';

interface TerminalAdsLayoutProps {
  children: React.ReactNode;
}

/**
 * The ad route is a preview, not a page of the product: nothing on it should be found by a search
 * engine (plan decision D13).
 */
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

/**
 * `/terminal-ads` layout (plan TA-P1) -- the signed-out twin of `app/terminal/layout.tsx`.
 *
 * It sets the same appearance context and nothing else: no session is read here, no login redirect,
 * no `<LoginTracker />` and no `<TokenRefreshProvider />` (a visitor has no session to track or
 * refresh). The route is public in `middleware.ts` because `/terminal-ads` is not under the
 * `/terminal` prefix (the match is segment-bounded).
 */
export default async function TerminalAdsLayout({
  children,
}: TerminalAdsLayoutProps): Promise<React.ReactElement> {
  const appearance = await getServerAppearance();
  // WP-B4: which trial wording this visitor reads
  const thTrial = isNoCardTrialOfferedHere(await headers());

  return (
    <div
      data-accent={appearance.accent}
      style={
        {
          '--chart-candle-up': appearance.chartUpColor,
          '--chart-candle-down': appearance.chartDownColor,
          '--chart-grid-opacity': (appearance.gridOpacity / 100).toString(),
        } as React.CSSProperties
      }
    >
      <ThTrialProvider available={thTrial}>{children}</ThTrialProvider>
    </div>
  );
}
