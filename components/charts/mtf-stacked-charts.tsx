'use client';

/**
 * MtfStackedCharts — the two-panel multi-timeframe layout.
 *
 * Implements Proposed Design:
 * - Component 4: Dual-pane container with M15 (top) and M5 (bottom) separated by resizable divider.
 * - Component 5: Upper Chart top-left overlay badge "[DavinTrade Avatar] XAUUSD M15 Market Context".
 * - Component 6: Lower Chart top-left overlay badge "[DavinTrade Avatar] XAUUSD M5 Market Context".
 * - Component 7: Unified top horizontal drawing toolbar.
 * - Component 8: Chart display mode toggles (Bar vs Candlestick).
 * - Component 9: M5 Overlay button relocated to the top toolbar.
 * - Component 10: the Panel C instant prompts ARE the two Market Context badges (Owner Decision
 *   "Option A", 2026-10-14): with the flag on, a press on a badge asks "Explain the current M15 / M5
 *   chart" (PRO) or opens the upgrade modal (FREE). The badge is the node `TradingChart` already
 *   places at the top left, so nothing is added to the pane and the split arithmetic is untouched.
 *
 * With an `H1` or `H4` pane (the sidebar's Zoom menu, `lib/charts/zoom-profiles`) both panes are
 * view-only: no drawing toolbar, line alerts, M5 overlay or Market Context badge, for PRO and FREE
 * alike. Each pane keeps a plain `XAUUSD H1` label and the toolbar names the profile.
 *
 * @module components/charts/mtf-stacked-charts
 */

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ImperativePanelGroupHandle } from 'react-resizable-panels';
import type { IChartApi } from 'lightweight-charts';
import { Lock, Sparkles } from 'lucide-react';
import { useSession } from 'next-auth/react';

import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from '@/components/ui/resizable';
import { usePresentation } from '@/components/workspace/presentation-context';
import { isViewOnlyPair } from '@/lib/charts/zoom-profiles';
import { useLocale } from '@/lib/context/locale-context';
import { isLineAlertsEnabled } from '@/lib/features/line-alerts';
import { cn } from '@/lib/utils';

import { useOptionalChat } from '@/components/chat/chat-provider';
import { pendingInstant } from '@/components/chat/chat-state';

import { MarketContextBadge } from './ask-ai-button';
import { requestAddAlert } from './drawing/alertRequest';
import { requestStyleEdit } from './drawing/styleEditRequest';
import type { DrawingType } from './drawing/types';
import { ChartPaneLabel } from './mtf/ChartPaneLabel';
import { linkTimeScales } from './mtf/linkTimeScales';
import { MtfTopBar, type IndicatorId } from './mtf/MtfTopBar';
import { useMtfPreference } from './mtf/useMtfPreference';
import { TradingChart } from './trading-chart';
import {
  instantKindFor,
  useInstantPrompt,
  type InstantChat,
} from './use-instant-prompt';
import {
  DEFAULT_SPLIT,
  FALLBACK_TOTAL_HEIGHT_PX,
  FREE_DEFAULT_SPLIT,
  MIN_CHART_HEIGHT,
  minPanePercent,
  paneCanvasHeights,
} from './mtf-split-layout';

export interface MtfStackedChartsProps {
  symbol: string;
  /** Upper panel. Defaults to M15 in the proposed design. */
  upperTimeframe?: string;
  /** Lower panel. Defaults to M5 in the proposed design. */
  lowerTimeframe?: string;
  /** Bars the upper chart asks for. Omitted, its timeframe's own number. */
  upperBarLimit?: number;
  /** Bars the lower chart asks for. Omitted, its timeframe's own number. */
  lowerBarLimit?: number;
  /**
   * Total height for both charts combined. Omit to measure the container,
   * which is what a resizable panel needs.
   */
  totalHeight?: number;
  /** Instant prompt callback to AI chat when clicking market context badge */
  onAskAi?: (prompt: string) => void;
  /** Whether the user has PRO tier. If omitted, resolved from session. */
  isPro?: boolean;
  /**
   * The Panel C instant prompts ("Explain the current M5 chart" and the M15 one): the top-left
   * Market Context badge of each pane becomes the trigger. Off unless the server says
   * `INTAKE_INSTANT_PROMPTS_ENABLED` is `true` (`isInstantPromptsEnabled()`, read by the page and
   * passed down); off, the badges are the older ones.
   */
  instantPromptsEnabled?: boolean;
  /** A Free trader's press on an instant prompt opens this (the existing upgrade modal). */
  onOpenUpgradeModal?: () => void;
  /** The success body of an instant prompt, for the chat that step 7 builds. */
  onInstantResult?: (body: unknown) => void;
  /**
   * Build step 7 part 9: the chat routes are on (the page reads `REPLY_ENABLED`). With the instant
   * prompts also on, a PRO press on a badge goes to the workspace's chat (one request in flight for
   * the whole workspace, the answer in Panel B) instead of `/api/intake/instant`. Off, nothing changes.
   */
  replyEnabled?: boolean;
  /** The chat answered a press: the workspace opens Panel B if it was collapsed. */
  onChatResult?: (result: { threadId: string }) => void;
  /**
   * `stacked` (default): the M15 pane over the M5 pane with the draggable divider. `upper-only`: the
   * upper pane alone, filling the box (the mobile `/terminal-ads` layout, where the M5 channel is
   * drawn on the M15 chart by the overlay). Nothing else changes between the two.
   */
  layout?: 'stacked' | 'upper-only';
  /** Rendered before the toolbar, outside its scroll area (the mobile chart-view toggle). */
  topBarLeading?: React.ReactNode;
  /**
   * Keeps the end corner of the top row free (`TOP_END_INSET_CLASS`): the countdown chip of the ad
   * route sits there, so no control may. Mirrors itself in right-to-left languages.
   */
  reserveTopEndInset?: boolean;
}

/**
 * Space kept free at the end of the top row for the ad route's countdown chip: 88 px chip + 12 px
 * margin + 8 px gap. `w-27` is not in Tailwind's scale, hence the arbitrary value.
 */
const TOP_END_INSET_CLASS = 'w-[6.75rem]';

/** Percentages closer than this are the same divider position. */
const SPLIT_EPSILON = 0.05;

export function MtfStackedCharts({
  symbol,
  upperTimeframe = 'M15',
  lowerTimeframe = 'M5',
  upperBarLimit,
  lowerBarLimit,
  totalHeight,
  onAskAi,
  isPro: isProProp,
  instantPromptsEnabled = false,
  onOpenUpgradeModal,
  onInstantResult,
  replyEnabled = false,
  onChatResult,
  layout = 'stacked',
  topBarLeading,
  reserveTopEndInset = false,
}: MtfStackedChartsProps): React.JSX.Element {
  const { t } = useLocale();
  const { data: session } = useSession();
  const sessionIsPro = session?.user?.tier === 'PRO';
  const isPro = isProProp !== undefined ? isProProp : sessionIsPro;
  const initialSplit = isPro ? DEFAULT_SPLIT : FREE_DEFAULT_SPLIT;

  // Panel C instant prompts: one request in flight for the whole chart. A Free trader with nowhere
  // to be sent (no upgrade modal) gets no badge rather than one that does nothing.
  // the workspace's chat, when the reply flag is on and a provider is above (a Free press never uses it)
  const chat = useOptionalChat();
  const chatState = chat?.state;
  const chatAsk = chat?.ask;
  const chatBusy = chat?.busy ?? false;
  const chatPending =
    chatState === undefined ? null : pendingInstant(chatState);
  const instantChat = useMemo<InstantChat | null>(
    () =>
      replyEnabled && isPro && chatAsk !== undefined
        ? { busy: chatBusy, pending: chatPending, ask: chatAsk }
        : null,
    [replyEnabled, isPro, chatAsk, chatBusy, chatPending]
  );
  const instant = useInstantPrompt({
    isPro,
    onOpenUpgradeModal,
    onResult: onInstantResult,
    chat: instantChat,
    ...(onChatResult === undefined ? {} : { onChatResult }),
  });
  const showInstantPrompts =
    instantPromptsEnabled && (isPro || onOpenUpgradeModal !== undefined);
  const viewOnly = isViewOnlyPair(upperTimeframe, lowerTimeframe);
  // a Free trader sees a badge on a pane only while the instant prompts are on
  const freeBadgeAtTopLeft =
    !isPro && showInstantPrompts && instantKindFor(lowerTimeframe) !== null;

  const containerRef = useRef<HTMLDivElement>(null);
  const panelsContainerRef = useRef<HTMLDivElement>(null);
  const groupRef = useRef<ImperativePanelGroupHandle>(null);
  const [measuredHeight, setMeasuredHeight] = useState<number | null>(null);
  const [split, setSplit] = useState<readonly number[]>(initialSplit);

  // Active chart panel: 'upper' (M15) or 'lower' (M5)
  const [activePanel, setActivePanel] = useState<'upper' | 'lower'>('upper');
  // Visual click/press feedback state: shows thick orange border while clicking
  const [pressingPanel, setPressingPanel] = useState<'upper' | 'lower' | null>(
    null
  );
  const pressStartTimeRef = useRef<number>(0);
  const pressTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Drawing tools state (Component 7) applied to active panel
  const [activeTool, setActiveTool] = useState<DrawingType | null>(null);
  // an armed tool does not survive a change of timeframe profile
  useEffect(() => {
    setActiveTool(null);
  }, [upperTimeframe, lowerTimeframe]);

  // which pane has a selected drawing; only one drawing is selected across the two
  const [selectedIn, setSelectedIn] = useState({ upper: false, lower: false });
  const reportSelection = useCallback(
    (panel: 'upper' | 'lower', hasSelection: boolean) => {
      setSelectedIn((prev) =>
        prev[panel] === hasSelection ? prev : { ...prev, [panel]: hasSelection }
      );
    },
    []
  );

  // line alerts: hidden until switched on, and on the ad route, where no
  // drawing is saved
  const presentation = usePresentation() !== null;
  const lineAlerts = isLineAlertsEnabled() && !presentation;
  // which pane's selected drawing can take an alert
  const [alertableIn, setAlertableIn] = useState({
    upper: false,
    lower: false,
  });
  const reportAlertable = useCallback(
    (panel: 'upper' | 'lower', alertable: boolean) => {
      setAlertableIn((prev) =>
        prev[panel] === alertable ? prev : { ...prev, [panel]: alertable }
      );
    },
    []
  );
  // the pane whose alerts list shows; one list at a time
  const [alertsListIn, setAlertsListIn] = useState<'upper' | 'lower' | null>(
    null
  );
  const showAlertsList = useCallback(
    (panel: 'upper' | 'lower', open: boolean) => {
      setAlertsListIn((prev) => {
        if (open) return panel;
        return prev === panel ? null : prev;
      });
    },
    []
  );

  // Chart price display mode state (Component 8): per-panel candle/bar/hide switch
  const [upperPriceMode, setUpperPriceMode] = useState<
    'CANDLE' | 'BAR' | 'HIDE'
  >('CANDLE');
  const [lowerPriceMode, setLowerPriceMode] = useState<
    'CANDLE' | 'BAR' | 'HIDE'
  >('CANDLE');

  const activePriceMode =
    activePanel === 'upper' ? upperPriceMode : lowerPriceMode;

  // The Free tier notice says the drawing tools are unavailable: a tool picked
  // on the toolbar arms nothing for a Free trader.
  const armedTool = isPro ? activeTool : null;

  const handlePriceModeChange = useCallback(
    (mode: 'CANDLE' | 'BAR' | 'HIDE') => {
      if (activePanel === 'upper') {
        setUpperPriceMode(mode);
      } else {
        setLowerPriceMode(mode);
      }
    },
    [activePanel]
  );

  const handlePanelPress = useCallback((panel: 'upper' | 'lower') => {
    setActivePanel(panel);
    setPressingPanel(panel);
    pressStartTimeRef.current = Date.now();
    if (pressTimeoutRef.current) {
      clearTimeout(pressTimeoutRef.current);
      pressTimeoutRef.current = null;
    }
  }, []);

  useEffect(() => {
    const handlePointerUp = () => {
      const elapsed = Date.now() - pressStartTimeRef.current;
      const remaining = Math.max(0, 180 - elapsed);
      if (remaining > 0) {
        pressTimeoutRef.current = setTimeout(() => {
          setPressingPanel(null);
        }, remaining);
      } else {
        setPressingPanel(null);
      }
    };

    window.addEventListener('pointerup', handlePointerUp);
    return () => {
      window.removeEventListener('pointerup', handlePointerUp);
      if (pressTimeoutRef.current) clearTimeout(pressTimeoutRef.current);
    };
  }, []);

  // Multi-timeframe overlay preference (Component 9)
  const {
    enabled: mtfEnabled,
    setEnabled: setMtfEnabled,
    isSaving: mtfSaving,
  } = useMtfPreference(isPro);

  // Active indicators state (multi-select: EDT, USP, FT, SR, ZZ)
  const [activeIndicators, setActiveIndicators] = useState<IndicatorId[]>([]);
  const handleToggleIndicator = useCallback((id: IndicatorId) => {
    setActiveIndicators((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }, []);

  // Timeframe timeline sync state (the two panes sync their visible range)
  const [isTfLocked, setIsTfLocked] = useState(false);
  const handleToggleTfLock = useCallback(() => {
    setIsTfLocked((prev) => !prev);
  }, []);

  // Chart API references for timeline sync
  const [upperChartApi, setUpperChartApi] = useState<IChartApi | null>(null);
  const [lowerChartApi, setLowerChartApi] = useState<IChartApi | null>(null);

  // Synchronize timeline between upper and lower charts when Padlock TF is enabled
  useEffect(() => {
    if (!isTfLocked || !upperChartApi || !lowerChartApi) return;
    return linkTimeScales(upperChartApi, lowerChartApi);
  }, [isTfLocked, upperChartApi, lowerChartApi]);

  const handleResetSplit = useCallback(() => {
    groupRef.current?.setLayout([...initialSplit]);
    setSplit(initialSplit);
  }, [initialSplit]);

  const handleDeleteSelected = useCallback(() => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete' }));
    }
  }, []);

  const getInstantPrompt = useCallback(
    (tf: string) =>
      t(
        'charts.instant_prompt_analyze',
        'Analyse {symbol} {timeframe} market context and structure.'
      )
        .replace('{symbol}', symbol)
        .replace('{timeframe}', tf),
    [t, symbol]
  );

  /**
   * The top-left Market Context badge of a pane (Components 5 and 6). With the Panel C flag on, a
   * pane that has an instant prompt (M5, M15) gets the badge that asks it, for PRO and FREE alike;
   * otherwise it is the older badge, for PRO only, that hands a canned prompt to the chat.
   * A view-only pane has a plain label instead, `M15` included.
   */
  const marketContextBadge = (
    panel: 'upper' | 'lower',
    timeframe: string
  ): React.ReactNode => {
    if (viewOnly) {
      return <ChartPaneLabel symbol={symbol} timeframe={timeframe} />;
    }
    const active = activePanel === panel;
    const kind = instantKindFor(timeframe);
    if (showInstantPrompts && kind !== null) {
      return (
        <MarketContextBadge
          symbol={symbol}
          timeframe={timeframe}
          active={active}
          instant={{
            kind,
            loading: instant.pending === kind,
            busy: instant.busy,
            notice: instant.notice?.kind === kind ? instant.notice.text : null,
            onPress: instant.press,
          }}
        />
      );
    }
    if (!isPro) return undefined;
    return (
      <MarketContextBadge
        symbol={symbol}
        timeframe={timeframe}
        active={active}
        onPress={() => onAskAi?.(getInstantPrompt(timeframe))}
      />
    );
  };

  /**
   * Observe the panels container box to size the chart canvases accurately.
   */
  useEffect(() => {
    if (totalHeight !== undefined) return;
    const el = panelsContainerRef.current;
    if (!el) return;

    const observer = new ResizeObserver((entries) => {
      const next = entries[0]?.contentRect.height;
      if (next && next > 0) setMeasuredHeight(next);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [totalHeight]);

  /**
   * Fires on every frame of a drag, resizing both canvases live.
   */
  const onLayout = useCallback((next: number[]): void => {
    setSplit((prev) =>
      next.every(
        (size, i) => Math.abs(size - (prev[i] ?? Number.NaN)) < SPLIT_EPSILON
      )
        ? prev
        : next
    );
  }, []);

  const available = totalHeight ?? measuredHeight ?? FALLBACK_TOTAL_HEIGHT_PX;
  const [upperHeight, lowerHeight] = paneCanvasHeights(available, split);
  const minSize = minPanePercent(available);
  const singlePane = layout === 'upper-only';
  // the pane's `p-1` (8 px) and its 1 px border, top and bottom
  const singlePaneCanvasHeight = Math.max(
    MIN_CHART_HEIGHT,
    Math.floor(available) - 10
  );

  const upperPane = (
    <div
      data-testid="mtf-upper-container"
      data-chart-pane=""
      className={cn(
        'relative h-full w-full select-none overflow-hidden rounded-md transition-all duration-300 ease-out',
        pressingPanel === 'upper'
          ? 'border-2 border-amber-500 shadow-[0_0_12px_rgba(245,158,11,0.5)] ring-2 ring-amber-500/30'
          : activePanel === 'upper'
            ? 'border border-border/90 ring-1 ring-border/50'
            : 'border border-border/60'
      )}
      onPointerDownCapture={() => handlePanelPress('upper')}
    >
      {/* keyed: another timeframe is another chart, with none of
                  the previous one's drawings, overlay or scroll position */}
      <TradingChart
        key={upperTimeframe}
        symbol={symbol}
        timeframe={upperTimeframe}
        barLimit={upperBarLimit}
        viewOnly={viewOnly}
        height={singlePane ? singlePaneCanvasHeight : upperHeight}
        showHeader={false}
        showFooter={false}
        isStacked={true}
        hideToolbar={true}
        onChartReady={setUpperChartApi}
        externalTool={activePanel === 'upper' ? armedTool : null}
        onActiveToolChange={(tool) => {
          if (activePanel === 'upper') setActiveTool(tool);
        }}
        onSelectionChange={(selected) => reportSelection('upper', selected)}
        onAlertableChange={(alertable) => reportAlertable('upper', alertable)}
        alertsPanelOpen={alertsListIn === 'upper'}
        onAlertsPanelOpenChange={(open) => showAlertsList('upper', open)}
        priceMode={upperPriceMode}
        externalMtfEnabled={mtfEnabled}
        watermark={!isPro ? 'DavinTrade' : undefined}
        watermarkSubtext={!isPro ? `${symbol} ${upperTimeframe}` : undefined}
        overlayBadge={marketContextBadge('upper', upperTimeframe)}
        label={`${symbol} · ${upperTimeframe}`}
      />
    </div>
  );

  const toolbar = (
    /* Unified top toolbar: Component 7 + 8 + 9 + Indicators + Padlock TF */
    <MtfTopBar
      activeTool={activeTool}
      onSelectTool={setActiveTool}
      onDeleteSelected={handleDeleteSelected}
      hasSelection={selectedIn.upper || selectedIn.lower}
      onEditStyle={requestStyleEdit}
      onAddAlert={lineAlerts ? requestAddAlert : undefined}
      canAddAlert={alertableIn.upper || alertableIn.lower}
      onToggleAlerts={
        lineAlerts
          ? () => showAlertsList(activePanel, alertsListIn !== activePanel)
          : undefined
      }
      alertsOpen={alertsListIn === activePanel}
      onUpgrade={onOpenUpgradeModal}
      priceMode={activePriceMode}
      onPriceModeChange={handlePriceModeChange}
      isPro={isPro}
      mtfEnabled={mtfEnabled}
      mtfLoading={mtfSaving}
      onToggleMtf={setMtfEnabled}
      activeIndicators={activeIndicators}
      onToggleIndicator={handleToggleIndicator}
      isTfLocked={isTfLocked}
      onToggleTfLock={handleToggleTfLock}
      upperTimeframe={upperTimeframe}
      lowerTimeframe={lowerTimeframe}
    />
  );

  return (
    <div
      ref={containerRef}
      className="flex h-full w-full flex-col overflow-hidden bg-background"
      style={totalHeight !== undefined ? { height: totalHeight } : undefined}
    >
      {topBarLeading !== undefined || reserveTopEndInset ? (
        // the ad route's mobile top row: the leading control, the toolbar (scrolls inside its own
        // box) and, at the end, a gap the countdown chip sits in
        <div className="flex shrink-0 items-center pt-[env(safe-area-inset-top,0px)]">
          {topBarLeading}
          <div className="min-w-0 flex-1">{toolbar}</div>
          {reserveTopEndInset && (
            <div
              aria-hidden="true"
              data-testid="mtf-top-end-inset"
              className={cn('h-10 shrink-0', TOP_END_INSET_CLASS)}
            />
          )}
        </div>
      ) : (
        toolbar
      )}

      {/* Panels container */}
      <div ref={panelsContainerRef} className="relative min-h-0 flex-1">
        {singlePane ? (
          <div className="h-full w-full overflow-hidden p-1">{upperPane}</div>
        ) : (
          <ResizablePanelGroup
            ref={groupRef}
            direction="vertical"
            className="h-full w-full"
            onLayout={onLayout}
          >
            {/* Upper chart: M15 with Component 5 overlay badge */}
            <ResizablePanel
              id="mtf-upper"
              order={1}
              defaultSize={initialSplit[0]}
              minSize={minSize}
              className="overflow-hidden p-1"
            >
              {upperPane}
            </ResizablePanel>

            <ResizableHandle
              aria-label={t('Drag to resize the upper and lower charts')}
              onDoubleClick={handleResetSplit}
              tooltipTitle={
                isPro
                  ? 'Reset chart split (50:50)'
                  : 'Reset chart split (60:40)'
              }
              tooltipShortcut="Double-click"
              tooltipSubtitle="Drag to resize"
              tooltipSide="bottom"
            />

            {/* Lower chart: M5 with Component 6 overlay badge */}
            <ResizablePanel
              id="mtf-lower"
              order={2}
              defaultSize={initialSplit[1]}
              minSize={minSize}
              className="overflow-hidden p-1"
            >
              <div
                data-testid="mtf-lower-container"
                data-chart-pane=""
                className={cn(
                  'relative h-full w-full select-none overflow-hidden rounded-md transition-all duration-300 ease-out',
                  pressingPanel === 'lower'
                    ? 'border-2 border-amber-500 shadow-[0_0_12px_rgba(245,158,11,0.5)] ring-2 ring-amber-500/30'
                    : activePanel === 'lower'
                      ? 'border border-border/90 ring-1 ring-border/50'
                      : 'border border-border/60'
                )}
                onPointerDownCapture={() => handlePanelPress('lower')}
              >
                <TradingChart
                  key={lowerTimeframe}
                  symbol={symbol}
                  timeframe={lowerTimeframe}
                  barLimit={lowerBarLimit}
                  viewOnly={viewOnly}
                  height={lowerHeight}
                  showHeader={false}
                  showFooter={false}
                  isStacked={true}
                  hideToolbar={true}
                  onChartReady={setLowerChartApi}
                  externalTool={activePanel === 'lower' ? armedTool : null}
                  onActiveToolChange={(tool) => {
                    if (activePanel === 'lower') setActiveTool(tool);
                  }}
                  onSelectionChange={(selected) =>
                    reportSelection('lower', selected)
                  }
                  onAlertableChange={(alertable) =>
                    reportAlertable('lower', alertable)
                  }
                  alertsPanelOpen={alertsListIn === 'lower'}
                  onAlertsPanelOpenChange={(open) =>
                    showAlertsList('lower', open)
                  }
                  priceMode={lowerPriceMode}
                  watermark={!isPro ? 'DavinTrade' : undefined}
                  watermarkSubtext={
                    !isPro ? `${symbol} ${lowerTimeframe}` : undefined
                  }
                  overlayBadge={marketContextBadge('lower', lowerTimeframe)}
                  label={`${symbol} · ${lowerTimeframe}`}
                />

                {/* view-only profiles offer no drawing tools to either tier */}
                {!isPro && !viewOnly && (
                  <div
                    data-testid="free-tier-tools-banner"
                    className={cn(
                      'shadow-xs backdrop-blur-xs pointer-events-auto absolute z-20 flex items-center gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 px-2.5 py-1 text-foreground',
                      // the Free trader's Market Context badge is at the top left, where this
                      // centred banner would cover it: the banner goes just below the badge
                      freeBadgeAtTopLeft
                        ? 'left-2.5 top-[42px] max-w-[calc(100%-1.25rem)]'
                        : 'left-1/2 top-2.5 -translate-x-1/2'
                    )}
                  >
                    <Lock className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                    <span className="text-[11px] font-medium">
                      {t(
                        'charts.free_tier_tools_notice',
                        'Drawing and Indicator Tools are unavailable for FREE Tier'
                      )}
                    </span>
                    <Link
                      href="/pricing"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => e.stopPropagation()}
                      className="shadow-xs h-5.5 inline-flex items-center gap-1 rounded bg-amber-500 px-2 text-[10px] font-bold text-slate-950 transition-colors hover:bg-amber-400"
                    >
                      <Sparkles className="h-2.5 w-2.5 fill-slate-950" />
                      <span>
                        {t('dashboard.upgrade_to_pro', 'Upgrade to PRO')}
                      </span>
                    </Link>
                  </div>
                )}
              </div>
            </ResizablePanel>
          </ResizablePanelGroup>
        )}
      </div>
    </div>
  );
}
