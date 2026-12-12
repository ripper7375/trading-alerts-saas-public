'use client';

import { useRouter } from 'next/navigation';

import { PostPreviewComparisonGate } from '@/components/ads/post-preview-comparison-modal';
import { TradingWorkspace } from '@/components/workspace/trading-workspace';

/**
 * `/free` -- Protected Page #3, FREE-tier quantitative workspace.
 *
 * Same real charts as `/terminal` (components/charts/mtf-stacked-charts.tsx --
 * M5 above M15) -- FREE tier gets the same live XAUUSD data (real per this
 * platform's own FREE/PRO model, see components/alerts/alerts-pro-upgrade.tsx:
 * "Full market data and every indicator overlay — same data as PRO"). The
 * PRO-only M5-on-M15 overlay toggle (MtfToggle) sits on the lower chart and is
 * already real-gated -- it routes a FREE user straight to /pricing on click.
 * Panels B/D are the same genuine empty states as /terminal (Decision 2),
 * with an additional "Get priority access on PRO" nudge. Every upgrade button of
 * this page goes straight to /pricing: there is no intermediate upgrade modal
 * (the owner's call, 2026-12-12), so the trader meets the plans, the prices and
 * the trial wording in one place.
 *
 * The Panel C instant prompts ("Explain the current M5 / M15 chart") are the top-left
 * Market Context badges of the two chart panes, and only when the page says so
 * (`instantPromptsEnabled` is the server's `isInstantPromptsEnabled()`, read in
 * app/free/page.tsx). For a FREE trader a press on a badge goes to /pricing too;
 * no request is made.
 *
 * `replyEnabled` is the server's `isReplyEnabled()` (read in app/free/page.tsx). A Free trader's chat
 * never reads a route (ADR-072): Panel A shows the recorded example as its one thread, Panel B plays
 * it, and a badge press goes to /pricing whatever the flag says.
 *
 * `zoomEnabled` is the server's `isChartZoomEnabled()` (read in app/free/page.tsx): it adds the
 * sidebar's Zoom menu, the same for both tiers.
 *
 * The panel layout and its collapse behaviour live in
 * components/workspace/trading-workspace.tsx, shared with `/terminal`.
 *
 * A Free visitor who ran the `/terminal-ads` preview is shown one Free-vs-PRO comparison after a
 * minute here (plan TA-P8, components/ads/post-preview-comparison-modal.tsx).
 * `aiAnalystEnabled` is the server's `replyAvailability() === 'live'`, the
 * same rule `/pricing` uses to name the analyst; it also decides whether Panel B may say that PRO
 * lets a trader ask the analyst (TA-P9).
 */
export function FreeWorkspace({
  instantPromptsEnabled = false,
  replyEnabled = false,
  zoomEnabled = false,
  isFreeTier = true,
  aiAnalystEnabled = false,
}: {
  instantPromptsEnabled?: boolean;
  replyEnabled?: boolean;
  zoomEnabled?: boolean;
  isFreeTier?: boolean;
  aiAnalystEnabled?: boolean;
}): React.JSX.Element {
  const router = useRouter();

  return (
    <>
      <TradingWorkspace
        tier="FREE"
        onOpenUpgradeModal={() => router.push('/pricing')}
        instantPromptsEnabled={instantPromptsEnabled}
        replyEnabled={replyEnabled}
        zoomEnabled={zoomEnabled}
        aiAnalystEnabled={aiAnalystEnabled}
      />
      <PostPreviewComparisonGate
        isFreeTier={isFreeTier}
        aiAnalystEnabled={aiAnalystEnabled}
      />
    </>
  );
}
