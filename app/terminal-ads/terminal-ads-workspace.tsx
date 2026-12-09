'use client';

import { SessionContext } from 'next-auth/react';
import { useMemo } from 'react';

import { PreviewLifecycle } from '@/components/ads/preview-lifecycle';
import { createSnapshotFetch } from '@/lib/ads/terminal-ads-snapshot-fetch';
import { TradingWorkspace } from '@/components/workspace/trading-workspace';

/**
 * The visitor the workspace shows: a PRO trader, so that every component that reads the tier from
 * the session (the charts, the drawing layer, the sidebar) draws the PRO workspace. It signs in
 * nobody and creates no cookie or token: it exists only here, in this subtree, and every server
 * route still answers a signed-out request `401`.
 */
const PRESENTATION_SESSION = {
  status: 'authenticated' as const,
  data: {
    user: {
      id: 'terminal-ads-visitor',
      email: 'visitor@terminal-ads.invalid',
      name: null,
      tier: 'PRO' as const,
      role: 'USER' as const,
      isAffiliate: false,
    },
    expires: '2099-01-01T00:00:00.000Z',
  },
  update: async () => null,
};

/**
 * `/terminal-ads` -- the PRO 4-panel workspace for a signed-out visitor (plan TA-P1, desktop), and below
 * 768 px the `Chart over Chat` stack with a bottom tab bar (plan TA-P2). `PreviewLifecycle` (plan
 * TA-P3) wraps it with the 5-minute preview: entry modal, countdown, end modal, quota screen.
 *
 * The candles, the M5 channel, the news and the containment figures come from the static snapshot
 * through `presentationFetch` (`lib/ads/terminal-ads-snapshot.ts`); the AI Analyst is replaced by the
 * guided chat (plan TA-P4: curated answers, no network). See `TradingWorkspace`'s `presentationMode`
 * for everything the mode turns off.
 *
 * `liveAi` is the server's `TERMINAL_ADS_LIVE_AI` decision (`lib/ads/live-ai-flag.ts`); it reaches the
 * chat through `PreviewLifecycle` and is always `false` until P6.
 */
export function TerminalAdsWorkspace({
  liveAi = false,
}: {
  liveAi?: boolean;
}): React.JSX.Element {
  const presentationFetch = useMemo(() => createSnapshotFetch(), []);

  return (
    <SessionContext.Provider value={PRESENTATION_SESSION}>
      <PreviewLifecycle liveAi={liveAi}>
        <TradingWorkspace
          tier="PRO"
          presentationMode
          presentationFetch={presentationFetch}
          mobilePresentationLayout
        />
      </PreviewLifecycle>
    </SessionContext.Provider>
  );
}
