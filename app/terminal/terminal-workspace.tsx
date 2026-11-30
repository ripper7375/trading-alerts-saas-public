'use client';

import { TradingWorkspace } from '@/components/workspace/trading-workspace';

/**
 * `/terminal` -- Protected Page #2, PRO 4-panel quantitative workspace.
 *
 * Panel A (ChatSidebar) and Panel C (real charts -- M5 stacked above M15 via
 * components/charts/mtf-stacked-charts.tsx, each a TradingChart with live
 * Socket.IO OHLCV, drawing toolbar and fired-alert markers; the PRO
 * multi-timeframe overlay toggle sits on the M15 chart) are real.
 * Panels B and D (ChatPanel, MarketCommentsPanel) are genuine empty states
 * per this session's Decision 2 -- Stack D/E aren't built until Phases
 * 12/13.
 *
 * The Panel C instant prompts ("Explain the current M5 / M15 chart") are the top-left
 * Market Context badges of the two chart panes, and only when the page says so:
 * `instantPromptsEnabled` is the server's
 * `isInstantPromptsEnabled()` (INTAKE_INSTANT_PROMPTS_ENABLED exactly `true`,
 * set nowhere), read in app/terminal/page.tsx.
 *
 * `replyEnabled` is the server's `isReplyEnabled()` (REPLY_ENABLED exactly `true`, set nowhere), read in
 * app/terminal/page.tsx: it switches on the live AI chat for the whole workspace, which is Panel A's
 * thread list, Panel B's conversation and the Panel C badges sharing one chat (build step 7 part 9).
 *
 * `zoomEnabled` is the server's `isChartZoomEnabled()` (CHART_ZOOM_ENABLED exactly `true`, set
 * nowhere), read in app/terminal/page.tsx: it adds the sidebar's Zoom menu (`H1 - M15` and `H4 - H1`
 * view-only chart profiles).
 *
 * The panel layout and its collapse behaviour live in
 * components/workspace/trading-workspace.tsx, shared with `/free`.
 */
export function TerminalWorkspace({
  instantPromptsEnabled = false,
  replyEnabled = false,
  zoomEnabled = false,
}: {
  instantPromptsEnabled?: boolean;
  replyEnabled?: boolean;
  zoomEnabled?: boolean;
}): React.JSX.Element {
  return (
    <TradingWorkspace
      tier="PRO"
      instantPromptsEnabled={instantPromptsEnabled}
      replyEnabled={replyEnabled}
      zoomEnabled={zoomEnabled}
    />
  );
}
