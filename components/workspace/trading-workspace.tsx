'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bot, MessageSquareText } from 'lucide-react';
import type { ImperativePanelGroupHandle } from 'react-resizable-panels';

import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from '@/components/ui/resizable';
import { GuidedChatPanel } from '@/components/ads/guided-chat-panel';
import { ChatSidebar } from '@/components/chat-sidebar';
import ChatPanel from '@/components/chat-panel';
import { ChatWorkspace } from '@/components/chat/chat-workspace';
import MarketCommentsPanel from '@/components/market-comments-panel';
import { useZoomProfilePreference } from '@/hooks/use-zoom-profile-preference';
import {
  DEFAULT_ZOOM_PROFILE_ID,
  getZoomProfile,
} from '@/lib/charts/zoom-profiles';
import { useLocale } from '@/lib/context/locale-context';
import type { Tier } from '@/lib/tier-config';
import { cn } from '@/lib/utils';

import { CollapsedPanelRail } from './collapsed-panel-rail';
import {
  ANALYST,
  CHART,
  COMMENTS,
  SIDEBAR,
  buildPanelConstraints,
  collapseLayout,
  expandLayout,
  isPanelCollapsed,
  type CollapsiblePanelIndex,
} from './panel-layout';
import {
  PresentationProvider,
  fetchNothing,
  type PresentationValue,
} from './presentation-context';
import { MobileWorkspaceBody } from './mobile-presentation-layout';
import { useBelowMd } from './use-below-md';
import { ChartsLoading, MtfStackedCharts } from './workspace-charts';

interface TradingWorkspaceProps {
  tier: Tier;
  /**
   * FREE only: the empty-state panels' "Get priority access on PRO" nudge, and the press of a
   * Panel C instant prompt.
   */
  onOpenUpgradeModal?: () => void;
  /**
   * Whether the Market Context badges of the chart are the Panel C instant prompts. The server decides
   * (`isInstantPromptsEnabled()`: `INTAKE_INSTANT_PROMPTS_ENABLED` is exactly `true`) and the page
   * passes it down; off when omitted.
   */
  instantPromptsEnabled?: boolean;
  /**
   * Whether the chat routes are on. The server decides (`isReplyEnabled`: `REPLY_ENABLED` is exactly
   * `true`) and the page passes it down; off when omitted. Off, the chat reads nothing: Panel A and
   * Panel B say it is not switched on, and the Panel C badges behave as they always did.
   */
  replyEnabled?: boolean;
  /**
   * Whether the sidebar offers the chart's Zoom menu (the `M15 - M5`, `H1 - M15` and `H4 - H1`
   * timeframe profiles). The server decides (`isChartZoomEnabled()`: `CHART_ZOOM_ENABLED` is exactly
   * `true`) and the page passes it down; off when omitted. Off, the charts are `M15 - M5`.
   */
  zoomEnabled?: boolean;
  /**
   * Whether the AI Analyst is on for everybody (`replyAvailability() === 'live'`). Off, a Free
   * trader's Panel B says live questions are not available yet instead of offering them with PRO.
   */
  aiAnalystEnabled?: boolean;
  /**
   * Replaces the network for the chat only (the development preview `/dev/workspace` and the tests):
   * the chat's reads and posts, the thread list and the trade setup launcher all go through it. Never
   * given by a page.
   */
  chatFetchImpl?: typeof fetch;
  /**
   * The signed-out ad route (`/terminal-ads`, plan TA-P1): the workspace shows the PRO visuals over a
   * snapshot and reads nothing protected. The charts, the news banner and the containment strip take
   * their data from `presentationFetch`, the chat is switched off and cut off from the network, the
   * M5 overlay starts on and drawings stay in memory. Off when omitted: `/terminal` and `/free` never
   * pass it and behave as before.
   */
  presentationMode?: boolean;
  /** The snapshot's answer to the market GET requests; read only with `presentationMode`. */
  presentationFetch?: typeof fetch;
  /**
   * With `presentationMode`: below 768 px the workspace is the `Chart over Chat` stack with a
   * bottom tab bar (plan TA-P2) instead of the 4-panel group. At 768 px and wider the 4-panel
   * layout is unchanged. Off when omitted: `/terminal` and `/free` never pass it.
   */
  mobilePresentationLayout?: boolean;
}

type CollapsedState = Record<CollapsiblePanelIndex, boolean>;

/**
 * The 4-panel workbench shared by `/terminal` (PRO) and `/free` (FREE):
 * sidebar | AI Analyst | M5+M15 charts | Market Comments.
 *
 * ONE chat provider sits above the panels (build step 7 part 9, `ChatWorkspace` below): Panel A's
 * thread list, Panel B's conversation and Panel C's two Market Context badges share one thread and one
 * request in flight, and collapsing Panel B to its rail no longer discards the conversation.
 *
 * Collapsing a panel resizes the panel itself. Before this, the collapse
 * buttons only changed what a panel rendered: the sidebar showed its icon
 * column inside a 16%-wide panel, and a dragged-narrow sidebar re-expanded its
 * labels into a panel that stayed narrow. The AI Analyst and Market Comments
 * panels were unmounted instead, which made react-resizable-panels rebuild the
 * whole layout from the remaining default sizes (every panel grew, the
 * sidebar included, and manual resizing was lost) and moved the reopen button
 * to a bar above the workspace.
 *
 * Now all four panels stay mounted, the three side panels are `collapsible`
 * down to a rail, and the group layout is the single source of truth: the
 * buttons set it, dragging a handle past a panel's minimum collapses it, and
 * the library's onCollapse/onExpand callbacks tell each panel which content to
 * render, whichever of the two moved it.
 */
export function TradingWorkspace(
  props: TradingWorkspaceProps
): React.JSX.Element {
  const presentationMode = props.presentationMode ?? false;
  const presentationFetch = props.presentationFetch;
  const presentation = useMemo<PresentationValue | null>(
    () =>
      presentationMode
        ? { fetchMarket: presentationFetch ?? fetchNothing }
        : null,
    [presentationMode, presentationFetch]
  );

  const workspace = (
    <ChatWorkspace
      tier={props.tier === 'PRO' ? 'PRO' : 'FREE'}
      // a presentation has no chat: switched off, and cut off from the network as well
      replyEnabled={presentationMode ? false : (props.replyEnabled ?? false)}
      {...(presentationMode
        ? { fetchImpl: fetchNothing }
        : props.chatFetchImpl === undefined
          ? {}
          : { fetchImpl: props.chatFetchImpl })}
    >
      <WorkspaceBody {...props} />
    </ChatWorkspace>
  );

  return presentation === null ? (
    workspace
  ) : (
    <PresentationProvider value={presentation}>
      {workspace}
    </PresentationProvider>
  );
}

function WorkspaceBody(props: TradingWorkspaceProps): React.JSX.Element {
  const belowMd = useBelowMd();
  if (!props.mobilePresentationLayout) {
    return <DesktopWorkspaceBody {...props} />;
  }
  // The width is unknown while the server renders and while the client hydrates: a neutral
  // placeholder, so neither layout is hydrated by guess and the heavy panels mount once.
  if (belowMd === null) {
    return (
      <div className="h-dvh w-full bg-background">
        <ChartsLoading />
      </div>
    );
  }
  return belowMd ? (
    <MobileWorkspaceBody
      tier={props.tier}
      presentationMode={props.presentationMode ?? false}
      onOpenUpgradeModal={props.onOpenUpgradeModal}
      instantPromptsEnabled={props.instantPromptsEnabled ?? false}
      replyEnabled={props.replyEnabled ?? false}
    />
  ) : (
    <DesktopWorkspaceBody {...props} />
  );
}

function DesktopWorkspaceBody({
  tier,
  onOpenUpgradeModal,
  instantPromptsEnabled = false,
  replyEnabled = false,
  zoomEnabled = false,
  aiAnalystEnabled = false,
  presentationMode = false,
}: TradingWorkspaceProps): React.JSX.Element {
  const { t } = useLocale();

  // Which timeframes the two chart panes show. Chosen in the sidebar, drawn by
  // Panel C, and remembered by the browser for the next visit. `null` until the
  // remembered choice has been read. With the menu off the charts are M15 - M5
  // whatever is remembered, and the choice is kept.
  const { profileId: chosenProfileId, selectProfile } =
    useZoomProfilePreference();
  const zoomProfileId = zoomEnabled ? chosenProfileId : DEFAULT_ZOOM_PROFILE_ID;
  const zoomProfile =
    zoomProfileId === null ? null : getZoomProfile(zoomProfileId);

  const groupRef = useRef<ImperativePanelGroupHandle>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [panelSpacePx, setPanelSpacePx] = useState(0);
  const constraints = useMemo(
    () => buildPanelConstraints(panelSpacePx, tier === 'FREE'),
    [panelSpacePx, tier]
  );

  const [collapsed, setCollapsed] = useState<CollapsedState>({
    [SIDEBAR]: false,
    [ANALYST]: false,
    [COMMENTS]: false,
  });
  // Width each panel had when last expanded, restored when it is reopened.
  const lastExpandedSize = useRef<
    Partial<Record<CollapsiblePanelIndex, number>>
  >({});
  // Layout when the current handle drag began. A drag that collapses a panel
  // passes through its minimum on the way, so without this, reopening it
  // would restore the minimum instead of the width it had before the drag.
  const dragStartLayout = useRef<number[] | null>(null);
  const onHandleDragging = (isDragging: boolean): void => {
    dragStartLayout.current = isDragging
      ? (groupRef.current?.getLayout() ?? null)
      : null;
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const measure = (): void => {
      const handles = container.querySelectorAll<HTMLElement>(
        '[data-panel-resize-handle-id]'
      );
      let handlesPx = 0;
      handles.forEach((handle) => {
        handlesPx += handle.offsetWidth;
      });
      setPanelSpacePx(Math.max(0, container.clientWidth - handlesPx));
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    return () => observer.disconnect();
  }, []);

  const [isMac, setIsMac] = useState(false);
  useEffect(() => {
    if (
      typeof window !== 'undefined' &&
      /Mac|iPod|iPhone|iPad/.test(navigator.platform)
    ) {
      setIsMac(true);
    }
  }, []);

  const togglePanel = useCallback(
    (index: CollapsiblePanelIndex): void => {
      const group = groupRef.current;
      if (!group) return;
      const layout = group.getLayout();
      group.setLayout(
        isPanelCollapsed(layout, index, constraints)
          ? expandLayout(
              layout,
              index,
              constraints,
              lastExpandedSize.current[index]
            )
          : collapseLayout(layout, index, constraints)
      );
    },
    [constraints]
  );

  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);

  const handleAskAi = useCallback(
    (prompt: string) => {
      if (collapsed[ANALYST]) {
        togglePanel(ANALYST);
      }
      setPendingPrompt(prompt);
    },
    [collapsed, togglePanel]
  );

  /**
   * Open Panel B if it is on its rail; do nothing if it is already open. A Panel C badge calls this when
   * its answer has arrived (the answer is in Panel B, which may have been collapsed meanwhile). It looks
   * at the live layout, never at a value captured when the badge was pressed, so it cannot close a panel
   * that is open: `togglePanel` alone would.
   */
  const expandAnalyst = useCallback((): void => {
    const group = groupRef.current;
    if (!group) return;
    const layout = group.getLayout();
    if (!isPanelCollapsed(layout, ANALYST, constraints)) return;
    group.setLayout(
      expandLayout(
        layout,
        ANALYST,
        constraints,
        lastExpandedSize.current[ANALYST]
      )
    );
  }, [constraints]);
  const expandAnalystRef = useRef(expandAnalyst);
  expandAnalystRef.current = expandAnalyst;
  const onChatResult = useCallback((): void => expandAnalystRef.current(), []);

  // Keyboard shortcut Ctrl+B / Cmd+B to toggle the sidebar (matching Image 2)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent): void => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'b') {
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.isContentEditable)
        ) {
          return;
        }
        e.preventDefault();
        togglePanel(SIDEBAR);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [togglePanel]);

  const collapsiblePanelProps = (index: CollapsiblePanelIndex) => {
    const constraint = constraints[index];
    const setPanelCollapsed = (value: boolean): void =>
      setCollapsed((prev) =>
        prev[index] === value ? prev : { ...prev, [index]: value }
      );

    return {
      order: index + 1,
      collapsible: true,
      defaultSize: constraint?.defaultSize,
      minSize: constraint?.minSize,
      maxSize: constraint?.maxSize,
      collapsedSize: constraint?.collapsedSize,
      onCollapse: () => {
        const sizeBeforeDrag = dragStartLayout.current?.[index];
        if (
          constraint &&
          sizeBeforeDrag !== undefined &&
          sizeBeforeDrag >= constraint.minSize - 0.01
        ) {
          lastExpandedSize.current[index] = sizeBeforeDrag;
        }
        setPanelCollapsed(true);
      },
      onExpand: () => setPanelCollapsed(false),
      onResize: (size: number) => {
        if (constraint && size >= constraint.minSize - 0.01) {
          lastExpandedSize.current[index] = size;
        }
      },
      className: 'h-full overflow-hidden',
    };
  };

  const chartConstraint = constraints[CHART];

  return (
    <div
      className={cn(
        'flex h-screen w-full select-none overflow-hidden bg-background',
        // `/terminal-ads`: a free strip for the countdown badge at the middle top (TA-P7), which
        // would otherwise sit on the drawing toolbar
        presentationMode && 'md:pt-16'
      )}
    >
      <div
        ref={containerRef}
        className={cn(
          'flex flex-1 overflow-hidden',
          presentationMode ? 'h-full md:border-t md:border-border' : 'h-screen'
        )}
      >
        <ResizablePanelGroup
          ref={groupRef}
          direction="horizontal"
          className="h-full w-full"
        >
          <ResizablePanel
            id="panel-a-sidebar"
            {...collapsiblePanelProps(SIDEBAR)}
          >
            <ChatSidebar
              isCollapsed={collapsed[SIDEBAR]}
              onToggleCollapse={() => togglePanel(SIDEBAR)}
              tier={tier}
              presentationMode={presentationMode}
              {...(zoomEnabled
                ? {
                    zoomProfileId: zoomProfileId ?? DEFAULT_ZOOM_PROFILE_ID,
                    onSelectZoomProfile: selectProfile,
                  }
                : {})}
            />
          </ResizablePanel>

          <ResizableHandle
            onDragging={onHandleDragging}
            onDoubleClick={() => togglePanel(SIDEBAR)}
            tooltipTitle={
              collapsed[SIDEBAR]
                ? t('Expand Sidebar', 'Show sidebar')
                : t('Collapse Sidebar', 'Hide sidebar')
            }
            tooltipShortcut={isMac ? '⌘B' : 'Ctrl+B'}
            tooltipSubtitle="Drag to resize"
            tooltipSide="right"
            aria-label="Drag to resize the sidebar"
          />

          <ResizablePanel id="panel-b-chat" {...collapsiblePanelProps(ANALYST)}>
            {presentationMode ? (
              // `/terminal-ads`: the guided chat (plan TA-P4). It stays mounted behind the rail, so
              // collapsing the panel does not discard the conversation or type the welcome again.
              <>
                {collapsed[ANALYST] ? (
                  <CollapsedPanelRail
                    side="left"
                    icon={Bot}
                    label={t('AI Analyst')}
                    actionLabel={t('Show AI Analyst')}
                    accent="amber"
                    onExpand={() => togglePanel(ANALYST)}
                  />
                ) : null}
                <div className={collapsed[ANALYST] ? 'hidden' : 'h-full'}>
                  <GuidedChatPanel
                    onCollapsePanel={() => togglePanel(ANALYST)}
                  />
                </div>
              </>
            ) : collapsed[ANALYST] ? (
              <CollapsedPanelRail
                side="left"
                icon={Bot}
                label={t('AI Analyst')}
                actionLabel={t('Show AI Analyst')}
                accent="amber"
                onExpand={() => togglePanel(ANALYST)}
              />
            ) : (
              <ChatPanel
                tier={tier}
                onCollapsePanel={() => togglePanel(ANALYST)}
                onOpenUpgradeModal={onOpenUpgradeModal}
                aiAnalystEnabled={aiAnalystEnabled}
                pendingPrompt={pendingPrompt}
                onClearPendingPrompt={() => setPendingPrompt(null)}
              />
            )}
          </ResizablePanel>

          <ResizableHandle
            onDragging={onHandleDragging}
            onDoubleClick={() => togglePanel(ANALYST)}
            tooltipTitle={
              collapsed[ANALYST] ? 'Show AI Analyst' : 'Hide AI Analyst'
            }
            tooltipShortcut="Double-click"
            tooltipSubtitle="Drag to resize"
            tooltipSide="right"
            aria-label="Drag to resize AI Analyst"
          />

          <ResizablePanel
            id="panel-c-chart"
            order={CHART + 1}
            defaultSize={chartConstraint?.defaultSize}
            minSize={chartConstraint?.minSize}
            className="h-full overflow-hidden"
          >
            <div className="flex h-full flex-col overflow-hidden bg-background">
              {/* Both timeframes are always shown in clean dual-pane layout. */}
              <div className="min-h-0 flex-1">
                {zoomProfile === null ? (
                  <ChartsLoading />
                ) : (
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
                  />
                )}
              </div>
            </div>
          </ResizablePanel>

          <ResizableHandle
            onDragging={onHandleDragging}
            onDoubleClick={() => togglePanel(COMMENTS)}
            tooltipTitle={
              collapsed[COMMENTS] ? 'Show Comments' : 'Hide Comments'
            }
            tooltipShortcut="Double-click"
            tooltipSubtitle="Drag to resize"
            tooltipSide="left"
            aria-label="Drag to resize Market Comments"
          />

          <ResizablePanel
            id="panel-d-comments"
            {...collapsiblePanelProps(COMMENTS)}
          >
            {collapsed[COMMENTS] ? (
              <CollapsedPanelRail
                side="right"
                icon={MessageSquareText}
                label={t('Market Comments')}
                actionLabel={t('Show Comments')}
                accent="emerald"
                onExpand={() => togglePanel(COMMENTS)}
              />
            ) : (
              <MarketCommentsPanel
                tier={tier}
                onCollapsePanel={() => togglePanel(COMMENTS)}
                onOpenUpgradeModal={onOpenUpgradeModal}
              />
            )}
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>
    </div>
  );
}
