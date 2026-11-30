import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { getSession } from '@/lib/auth/session';
import { isChartZoomEnabled } from '@/lib/charts/zoom-flag';
import { localizedMetadata } from '@/lib/i18n/server-metadata';
import { isInstantPromptsEnabled } from '@/lib/intake/server/flags';
import { isReplyEnabled } from '@/lib/reply/server/flags';
import type { Tier } from '@/lib/tier-config';

import { TerminalWorkspace } from './terminal-workspace';

export async function generateMetadata(): Promise<Metadata> {
  return localizedMetadata(
    { key: 'terminal.meta_title', fallback: 'Terminal | DavinTrade' },
    {
      key: 'terminal.meta_description',
      fallback: 'Real-Time XAUUSD Quantitative Trading Terminal',
    }
  );
}

/**
 * `/terminal` -- Protected Page #2 (PRO 4-panel workspace).
 *
 * PRO-only, matching `frontend-swap-route-map.md` row 57's own tier gate
 * ("PRO only (4-panel)"). A FREE-tier session is redirected to the
 * equivalent `/free` workspace rather than shown an upgrade landing here --
 * mirrors how `AppHeader`'s own "AI Analyst Workbench" nav link already
 * routes FREE users to `/free` instead of `/terminal`.
 */
export default async function TerminalPage(): Promise<React.ReactElement> {
  const session = await getSession();

  if (!session?.user?.id) {
    redirect('/login');
  }

  const tier = (session.user.tier || 'FREE') as Tier;

  if (tier !== 'PRO') {
    redirect('/free');
  }

  // read here, on the server, at request time: the browser never sees the variables
  return (
    <TerminalWorkspace
      instantPromptsEnabled={isInstantPromptsEnabled()}
      replyEnabled={isReplyEnabled(process.env)}
      zoomEnabled={isChartZoomEnabled()}
    />
  );
}
