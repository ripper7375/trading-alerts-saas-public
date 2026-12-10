import { headers } from 'next/headers';
import { redirect } from 'next/navigation';

import { ThTrialProvider } from '@/components/ads/th-trial-context';
import { LoginTracker } from '@/components/auth/login-tracker';
import { TokenRefreshProvider } from '@/components/auth/token-refresh-provider';
import { getSession } from '@/lib/auth/session';
import { getServerAppearance } from '@/lib/appearance/server-appearance';
import { isNoCardTrialOfferedHere } from '@/lib/trial/no-card-availability';

interface FreeLayoutProps {
  children: React.ReactNode;
}

/**
 * `/free` layout -- see app/terminal/layout.tsx's own doc comment for why
 * this is deliberately outside `app/(dashboard)/` (Deviation 6, same
 * reasoning, mirrored for the FREE-tier workspace).
 *
 * Protected route - requires valid session.
 */
export default async function FreeLayout({
  children,
}: FreeLayoutProps): Promise<React.ReactElement> {
  const session = await getSession();

  if (!session?.user?.id) {
    redirect('/login');
  }

  const appearance = await getServerAppearance();
  // WP-B4: the post-preview comparison words the trial by country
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
      <LoginTracker />
      <TokenRefreshProvider />
      <ThTrialProvider available={thTrial}>{children}</ThTrialProvider>
    </div>
  );
}
