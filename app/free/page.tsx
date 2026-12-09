import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { getSession } from '@/lib/auth/session';
import { isChartZoomEnabled } from '@/lib/charts/zoom-flag';
import { localizedMetadata } from '@/lib/i18n/server-metadata';
import { isInstantPromptsEnabled } from '@/lib/intake/server/flags';
import { isReplyEnabled, replyAvailability } from '@/lib/reply/server/flags';

import { FreeWorkspace } from './free-workspace';

export async function generateMetadata(): Promise<Metadata> {
  return localizedMetadata(
    { key: 'free.meta_title', fallback: 'Free Workspace | DavinTrade' },
    {
      key: 'free.meta_description',
      fallback: 'Real-Time XAUUSD Trading Workspace',
    }
  );
}

/**
 * `/free` -- Protected Page #3 (FREE-tier workspace).
 *
 * Any authenticated user (FREE or PRO) can view it -- there is no reason to
 * redirect a PRO user away, mirroring `AppHeader`'s own tier-switcher which
 * lets either tier navigate to either workspace page directly.
 */
export default async function FreePage(): Promise<React.ReactElement> {
  const session = await getSession();

  if (!session?.user?.id) {
    redirect('/login');
  }

  // read here, on the server, at request time: the browser never sees the variables
  return (
    <FreeWorkspace
      instantPromptsEnabled={isInstantPromptsEnabled()}
      replyEnabled={isReplyEnabled(process.env)}
      zoomEnabled={isChartZoomEnabled()}
      isFreeTier={(session.user.tier ?? 'FREE') !== 'PRO'}
      aiAnalystEnabled={replyAvailability(process.env) === 'live'}
    />
  );
}
