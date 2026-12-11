'use client';

import { createContext, useContext } from 'react';

/**
 * What the ad route tells the guided chat (plan TA-P4). `PreviewLifecycle` provides it:
 *
 * - `running`: the 5-minute clock is running, so the entry modal is closed and the visitor can see the
 *   typing animation. The welcome waits for it.
 * - `resumed`: the visitor reloaded with time left, so the entry modal was skipped; the welcome is shown
 *   at once instead of being typed again.
 * - `liveAi`: the server decided `TERMINAL_ADS_LIVE_AI` (`lib/ads/live-ai-flag.ts`). Always `false` until
 *   P6 builds the guest endpoint; P4 renders the guided chat whatever its value.
 *
 * Without a provider (a panel on its own, the tests) the chat behaves as already running.
 */
export interface AdsPreviewSignal {
  running: boolean;
  resumed: boolean;
  liveAi: boolean;
}

export const DEFAULT_ADS_PREVIEW_SIGNAL: AdsPreviewSignal = {
  running: true,
  resumed: false,
  liveAi: false,
};

export const AdsPreviewSignalContext = createContext<AdsPreviewSignal>(
  DEFAULT_ADS_PREVIEW_SIGNAL
);

export function useAdsPreviewSignal(): AdsPreviewSignal {
  return useContext(AdsPreviewSignalContext);
}
