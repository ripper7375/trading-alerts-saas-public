'use client';

import { CandlestickChart, Menu, Newspaper } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

import {
  ExploreSheet,
  type ExploreTopic,
} from '@/components/ads/explore-sheet';
import { GuidedChatPanel } from '@/components/ads/guided-chat-panel';
import { ChatSidebar } from '@/components/chat-sidebar';
import ChatPanel from '@/components/chat-panel';
import MarketCommentsPanel from '@/components/market-comments-panel';
import {
  DEFAULT_ZOOM_PROFILE_ID,
  getZoomProfile,
} from '@/lib/charts/zoom-profiles';
import { useLocale } from '@/lib/context/locale-context';
import type { Tier } from '@/lib/tier-config';
import { cn } from '@/lib/utils';

import { MobileMenuSheet } from './mobile-menu-sheet';
import { MtfStackedCharts } from './workspace-charts';

export type MobileSection = 'chart-ai' | 'market-context';
export type MobileChartView = 'overlay' | 'stacked';

interface MobileWorkspaceBodyProps {
  tier: Tier;
  presentationMode?: boolean;
  onOpenUpgradeModal?: (() => void) | undefined;
  instantPromptsEnabled?: boolean;
  replyEnabled?: boolean;
}

/**
 * The compact toggle between the two chart views, at the start of the top row: the M15 chart with
 * the M5 channel overlay (default, one pane, as tall as the area allows) or the stacked M5 / M15 panes.
 */
function ChartViewToggle({
  view,
  onChange,
}: {
  view: MobileChartView;
  onChange: (view: MobileChartView) => void;
}): React.JSX.Element {
  const { t } = useLocale();
  const stacked = view === 'stacked';
  const label = t(
    'terminalAds.mobile.view_stacked',
    'Stacked M5 and M15 charts'
  );
  return (
    <button
      type="button"
      data-testid="mobile-chart-view-toggle"
      aria-pressed={stacked}
      aria-label={label}
      title={label}
      onClick={() => onChange(stacked ? 'overlay' : 'stacked')}
      className={cn(
        'ms-2 flex h-8 shrink-0 items-center whitespace-nowrap rounded-lg border px-2 font-mono text-[10.5px] font-bold transition-colors',
        stacked
          ? 'border-[#2962FF] bg-[#2962FF]/20 text-[#2962FF] dark:text-blue-400'
          : 'border-border/70 bg-background/90 text-muted-foreground'
      )}
    >
      {stacked ? 'M5 / M15' : 'M15 + M5'}
    </button>
  );
}

interface TabButtonProps {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  active?: boolean;
  expanded?: boolean;
  onPress: () => void;
  testId: string;
}

function TabButton({
  label,
  icon: Icon,
  active = false,
  expanded,
  onPress,
  testId,
}: TabButtonProps): React.JSX.Element {
  return (
    <button
      type="button"
      data-testid={testId}
      aria-current={active ? 'true' : undefined}
      {...(expanded === undefined
        ? {}
        : { 'aria-haspopup': 'dialog' as const, 'aria-expanded': expanded })}
      onClick={onPress}
      className={cn(
        'flex min-h-14 w-full flex-col items-center justify-center gap-0.5 px-1 text-[11px] font-medium transition-colors',
        active
          ? 'text-amber-400'
          : 'text-muted-foreground hover:text-foreground'
      )}
    >
      <Icon className="h-5 w-5" aria-hidden="true" />
      <span className="max-w-full truncate">{label}</span>
    </button>
  );
}

/**
 * `/terminal-ads` below 768 px (plan TA-P2, decision D7): `Chart over Chat`.
 *
 * - `Chart + AI` (default): the chart area (about 52svh: M15 with the M5 channel overlay, a toggle
 *   for the stacked M5 / M15 view) with the AI chat under it, both visible without scrolling on
 *   390x844.
 * - `Market context`: the Market Comments panel (news countdown, containment statistics).
 * - `Menu`: the sidebar in a modal sheet.
 *
 * The chat state lives in the `ChatWorkspace` above, so it survives every tab switch; the chart
 * and the chat stay mounted (hidden) while another tab is shown, so a drawing, the overlay and the
 * stacked choice are not lost either. The end corner of the top row is left free for the countdown chip.
 */
export function MobileWorkspaceBody({
  tier,
  presentationMode = false,
  onOpenUpgradeModal,
  instantPromptsEnabled = false,
  replyEnabled = false,
}: MobileWorkspaceBodyProps): React.JSX.Element {
  const { t } = useLocale();
  const [section, setSection] = useState<MobileSection>('chart-ai');
  const [menuOpen, setMenuOpen] = useState(false);
  const [chartView, setChartView] = useState<MobileChartView>('overlay');
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);

  const zoomProfile = getZoomProfile(DEFAULT_ZOOM_PROFILE_ID);

  const handleAskAi = useCallback((prompt: string): void => {
    setSection('chart-ai');
    setPendingPrompt(prompt);
  }, []);
  const onChatResult = useCallback((): void => setSection('chart-ai'), []);
  const closeMenu = useCallback((): void => setMenuOpen(false), []);
  // the preview sheet (TA-P5) is held here: closing the menu unmounts the sidebar that asked for it
  const [exploreTopic, setExploreTopic] = useState<ExploreTopic | null>(null);
  const openExplore = useCallback((topic: ExploreTopic): void => {
    setMenuOpen(false);
    setExploreTopic(topic);
  }, []);
  const closeExplore = useCallback((): void => setExploreTopic(null), []);

  const menuLabel = t('terminalAds.mobile.tab_menu', 'Menu');

  // The site-wide Support Centre button is `fixed` at the bottom end: lift it above the tab bar
  // (`FloatingChatTrigger` reads this variable, `0px` elsewhere) so it never covers a tab.
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty(
      '--floating-bottom-inset',
      'calc(3.5rem + env(safe-area-inset-bottom, 0px))'
    );
    return () => {
      root.style.removeProperty('--floating-bottom-inset');
    };
  }, []);

  return (
    <div
      data-testid="mobile-workspace"
      className="flex h-dvh w-full select-none flex-col overflow-hidden bg-background"
    >
      <main className="flex min-h-0 flex-1 flex-col">
        <div
          data-testid="mobile-section-chart-ai"
          className={cn(
            'min-h-0 flex-1 flex-col',
            section === 'chart-ai' ? 'flex' : 'hidden'
          )}
        >
          <section className="h-[52svh] min-h-64 shrink-0 border-b border-border">
            <MtfStackedCharts
              symbol="XAUUSD"
              upperTimeframe={zoomProfile.upper}
              lowerTimeframe={zoomProfile.lower}
              upperBarLimit={zoomProfile.upperBars}
              lowerBarLimit={zoomProfile.lowerBars}
              onAskAi={handleAskAi}
              isPro={tier === 'PRO'}
              instantPromptsEnabled={instantPromptsEnabled}
              replyEnabled={replyEnabled}
              onChatResult={onChatResult}
              onOpenUpgradeModal={onOpenUpgradeModal}
              layout={chartView === 'stacked' ? 'stacked' : 'upper-only'}
              reserveTopEndInset
              topBarLeading={
                <ChartViewToggle view={chartView} onChange={setChartView} />
              }
            />
          </section>
          <section className="min-h-0 flex-1 overflow-hidden">
            {presentationMode ? (
              // `/terminal-ads`: the guided chat (plan TA-P4), which never touches the network
              <GuidedChatPanel />
            ) : (
              <ChatPanel
                tier={tier}
                onOpenUpgradeModal={onOpenUpgradeModal}
                pendingPrompt={pendingPrompt}
                onClearPendingPrompt={() => setPendingPrompt(null)}
              />
            )}
          </section>
        </div>

        {section === 'market-context' && (
          <div
            data-testid="mobile-section-market-context"
            className="min-h-0 flex-1 overflow-hidden pt-[env(safe-area-inset-top,0px)]"
          >
            <MarketCommentsPanel
              tier={tier}
              onOpenUpgradeModal={onOpenUpgradeModal}
            />
          </div>
        )}
      </main>

      <nav
        aria-label={t('terminalAds.mobile.tabs_label', 'Workspace sections')}
        className="shrink-0 border-t border-border bg-card pb-[env(safe-area-inset-bottom,0px)] pe-[env(safe-area-inset-right,0px)] ps-[env(safe-area-inset-left,0px)]"
      >
        <div className="grid grid-cols-3">
          <TabButton
            testId="mobile-tab-chart-ai"
            icon={CandlestickChart}
            label={t('terminalAds.mobile.tab_chart_ai', 'Chart + AI')}
            active={section === 'chart-ai'}
            onPress={() => setSection('chart-ai')}
          />
          <TabButton
            testId="mobile-tab-market-context"
            icon={Newspaper}
            label={t('terminalAds.mobile.tab_market_context', 'Market context')}
            active={section === 'market-context'}
            onPress={() => setSection('market-context')}
          />
          <TabButton
            testId="mobile-tab-menu"
            icon={Menu}
            label={menuLabel}
            expanded={menuOpen}
            onPress={() => setMenuOpen(true)}
          />
        </div>
      </nav>

      <MobileMenuSheet
        open={menuOpen}
        onClose={closeMenu}
        label={menuLabel}
        closeLabel={t('terminalAds.mobile.menu_close', 'Close menu')}
      >
        <ChatSidebar
          tier={tier}
          presentationMode={presentationMode}
          isCollapsed={false}
          onToggleCollapse={closeMenu}
          onOpenExplore={openExplore}
        />
      </MobileMenuSheet>

      {/* After the menu: its dialog closes (and gives the focus back to its tab) before this opens. */}
      {presentationMode ? (
        <ExploreSheet topic={exploreTopic} onClose={closeExplore} />
      ) : null}
    </div>
  );
}
