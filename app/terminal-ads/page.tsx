import type { Metadata } from 'next';
import { connection } from 'next/server';

import { isTerminalAdsLiveAiEnabled } from '@/lib/ads/live-ai-flag';
import { localizedMetadata } from '@/lib/i18n/server-metadata';

import { TerminalAdsWorkspace } from './terminal-ads-workspace';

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
 * `/terminal-ads` -- the ad landing route (plan TA-P1): the PRO 4-panel workspace over a curated
 * static snapshot, open to a visitor who is not signed in.
 *
 * It reads no session. It reads one flag, at request time on the server (the browser never sees the
 * variables): `TERMINAL_ADS_LIVE_AI` counts only while the analyst is `live` for everybody (plan TA-P4,
 * `lib/ads/live-ai-flag.ts`), which is never the case today, so the page always runs the guided chat.
 * Every other per-visitor state is kept in the browser. The workspace is a client component.
 */
export default async function TerminalAdsPage(): Promise<React.ReactElement> {
  // opt into dynamic rendering: the flag is read from the environment of this request, not frozen at build
  await connection();
  return (
    <TerminalAdsWorkspace liveAi={isTerminalAdsLiveAiEnabled(process.env)} />
  );
}
