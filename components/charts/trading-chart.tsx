'use client';

import {
  createChart,
  CandlestickSeries,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
  ColorType,
} from 'lightweight-charts';
import { useSession } from 'next-auth/react';
import { useEffect, useRef, useState } from 'react';

import { useOhlcvFeed } from '@/hooks/use-ohlcv-feed';
import { updateHoldingView } from '@/lib/charts/hold-chart-view';
import { useLocale } from '@/lib/context/locale-context';
import { useChartAppearance } from '@/components/providers/appearance-provider';
import { usePresentation } from '@/components/workspace/presentation-context';

import { ChartImageMenu } from './chart-image-menu';
import { DrawingLayer } from './drawing/DrawingLayer';
import { useEventMarkers } from './drawing/useEventMarkers';
import { useFiredAlertMarkers } from './drawing/useFiredAlertMarkers';
import { MtfToggle } from './mtf/MtfToggle';
import { useMtfOverlay } from './mtf/useMtfOverlay';
import { useMtfPreference } from './mtf/useMtfPreference';
import { useChartSnapshot } from '@/components/charts/use-chart-snapshot';
import { useChartTimeOptions } from '@/components/charts/use-chart-time-options';

import type { DrawingType } from '@/components/charts/drawing/types';

/** Empty candles right of the last one: 3 hours on M15, 1 hour on M5. */
const NEWS_RIGHT_OFFSET_BARS = 12;
/** The higher timeframes need fewer: 3 hours on H1, one candle (4 hours) on H4. */
const NEWS_RIGHT_OFFSET_BARS_BY_TIMEFRAME: Readonly<Record<string, number>> = {
  H1: 3,
  H4: 1,
};
const M5_SLOTS_PER_M15_BAR = 3;

/**
 * TradingChart Props
 *
 * Everything past `timeframe` is optional and defaulted to the component's
 * previous behaviour, so single-chart callers are unaffected. They exist so
 * two instances can be stacked (MtfStackedCharts) without each one drawing
 * its own header, footer and 600px of height.
 */
interface TradingChartProps {
  symbol: string;
  timeframe: string;
  /** Canvas height in px. lightweight-charts needs an explicit number. */
  height?: number;
  /** Symbol/timeframe title + connection indicator. */
  showHeader?: boolean;
  /** The "Displaying live OHLCV data" explanatory footer. */
  showFooter?: boolean;
  /**
   * Compact caption drawn over the chart when the header is hidden, so a
   * stacked pair stays labelled without repeating the full header chrome.
   */
  label?: string;
  /** Hide internal vertical drawing toolbar strip */
  hideToolbar?: boolean;
  /** Pass armed tool from external toolbar */
  externalTool?: DrawingType | null;
  onActiveToolChange?: (tool: DrawingType | null) => void;
  /** Whether a drawing of this chart is selected, for a toolbar outside it. */
  onSelectionChange?: (hasSelection: boolean) => void;
  /** Whether the selected drawing of this chart can take a line alert. */
  onAlertableChange?: (alertable: boolean) => void;
  /** Whether this chart's alerts list shows. Omitted, the chart decides. */
  alertsPanelOpen?: boolean;
  /** The chart opened or closed its alerts list. */
  onAlertsPanelOpenChange?: (open: boolean) => void;
  /** Price display mode: candlestick, bar, or hidden (indicators only) */
  priceMode?: 'CANDLE' | 'BAR' | 'HIDE';
  /** Stacked mode: fills pane and removes borders/padding */
  isStacked?: boolean;
  /** Overlay badge rendered in the top-left inside the chart */
  overlayBadge?: React.ReactNode;
  /** Optional external MTF overlay enabled state */
  externalMtfEnabled?: boolean;
  /** Callback notifying parent when IChartApi is ready or destroyed */
  onChartReady?: (chart: IChartApi | null) => void;
  /** Background watermark text (e.g. "DavinTrade") */
  watermark?: string;
  /** Background secondary watermark text (e.g. "XAUUSD M15") */
  watermarkSubtext?: string;
  /**
   * Candles and news lines only: no drawings (nothing is read from or written
   * to `/api/drawings`), no fired-alert markers and no M5 overlay.
   */
  viewOnly?: boolean;
  /** Bars to ask the feed for. Omitted, the timeframe's own number. */
  barLimit?: number;
}

/** lightweight-charts renders to a <canvas> -- it can't read CSS custom
 * properties or the .dark class, so its chrome (background/text/grid/
 * borders/crosshair) has to be told the resolved theme directly and kept
 * in sync via applyOptions() whenever it changes. */
function chartChromeColors(
  theme: 'light' | 'dark',
  gridOpacityDecimal: number
) {
  return theme === 'dark'
    ? {
        background: '#0a0e17',
        text: '#94a3b8',
        grid: `rgba(148, 163, 184, ${gridOpacityDecimal})`,
        border: '#1e293b',
        crosshair: '#758696',
        crosshairLabelBg: '#1e293b',
      }
    : {
        background: '#ffffff',
        text: '#334155',
        grid: `rgba(203, 213, 225, ${gridOpacityDecimal})`,
        border: '#cbd5e1',
        crosshair: '#94a3b8',
        crosshairLabelBg: '#e2e8f0',
      };
}

/**
 * TradingChart Component
 *
 * Displays a TradingView-style candlestick chart using lightweight-charts.
 * The bars come from `useOhlcvFeed`: read from the database and read again
 * after each 5-minute cycle. Both FREE and PRO tiers get them.
 */
export function TradingChart({
  symbol,
  timeframe,
  height = 600,
  showHeader = true,
  showFooter = true,
  label,
  hideToolbar = false,
  externalTool,
  onActiveToolChange,
  onSelectionChange,
  onAlertableChange,
  alertsPanelOpen,
  onAlertsPanelOpenChange,
  priceMode = 'CANDLE',
  isStacked = false,
  overlayBadge,
  externalMtfEnabled,
  onChartReady,
  watermark,
  watermarkSubtext,
  viewOnly = false,
  barLimit,
}: TradingChartProps): React.JSX.Element {
  const { t } = useLocale();
  const chartContainerRef = useRef<HTMLDivElement>(null);
  // the card around the chart, and the box that holds its canvases
  const cardRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const chartTime = useChartTimeOptions(chartRef);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const isFirstLoadRef = useRef(true);
  // Read by the mount-once creation effect, which deliberately has no deps.
  const heightRef = useRef(height);
  heightRef.current = height;

  // Exposed once the chart + series exist, so the drawing layer can mount.
  const [chartApi, setChartApi] = useState<IChartApi | null>(null);
  const [seriesApi, setSeriesApi] = useState<ISeriesApi<'Candlestick'> | null>(
    null
  );

  const { data, isConnected, isLoading, error } = useOhlcvFeed(
    symbol,
    timeframe,
    barLimit
  );

  const { chartUpColor, chartDownColor, gridOpacityDecimal, resolvedTheme } =
    useChartAppearance();

  // Render "alert fired here" markers when a line-touch alert fires.
  useFiredAlertMarkers(viewOnly ? null : seriesApi, symbol, timeframe);

  // V8 PRO feature: multi-timeframe visualization — overlay the M5
  // equal-distance channel on the M15 chart (v2.29 design). Only offered
  // on M15 (overlaying M5 structure onto its own chart adds nothing).
  const { data: session } = useSession();
  // presentation mode (`/terminal-ads`) shows the PRO workspace to a signed-out visitor
  const presentation = usePresentation() !== null;
  const isPro = presentation || session?.user?.tier === 'PRO';

  // Vertical lines at upcoming high-impact economic-event times. Gated on
  // isPro purely to skip a request the API route would 403 anyway -- not a
  // separate entitlement decision, the route already owns that check.
  useEventMarkers(chartApi, seriesApi, isPro);

  const mtfAvailable = !viewOnly && timeframe.toUpperCase() === 'M15';
  // Persisted, not component state: /api/chart/download reads the same
  // preference to decide which rendered variant to serve, so the downloaded
  // PNG matches what is on screen. Inert unless the toggle is actually shown.
  const {
    enabled: internalMtfEnabled,
    setEnabled: setMtfEnabled,
    isSaving: mtfSaving,
  } = useMtfPreference(isPro && mtfAvailable);
  const mtfEnabled =
    externalMtfEnabled !== undefined ? externalMtfEnabled : internalMtfEnabled;
  const {
    isLoading: mtfLoading,
    error: mtfError,
    isShown: mtfShown,
  } = useMtfOverlay(chartApi, isPro && mtfAvailable && mtfEnabled, {
    symbol,
    sourceTimeframe: 'M5',
  });

  // Upcoming events are drawn right of the last bar, which is off screen
  // without a margin there. Not applied where no markers are drawn. The margin
  // counts time-scale slots, of which the M5 overlay, once its lines are on
  // screen, puts three under a candle.
  const rightOffset =
    (NEWS_RIGHT_OFFSET_BARS_BY_TIMEFRAME[timeframe.toUpperCase()] ??
      NEWS_RIGHT_OFFSET_BARS) * (mtfShown ? M5_SLOTS_PER_M15_BAR : 1);
  useEffect(() => {
    if (!chartApi || !isPro) return;
    chartApi.applyOptions({ timeScale: { rightOffset } });
  }, [chartApi, isPro, rightOffset]);

  /**
   * Initialize chart when container is available
   */
  useEffect(() => {
    if (!chartContainerRef.current) return;
    if (chartRef.current) return;

    const containerWidth =
      chartContainerRef.current.clientWidth ||
      chartContainerRef.current.parentElement?.clientWidth ||
      800;

    const chrome = chartChromeColors(resolvedTheme, gridOpacityDecimal);

    const chart = createChart(chartContainerRef.current, {
      width: containerWidth,
      // Only the mount-time value: this effect creates the chart once. Later
      // height changes are pushed by the reactive effect below, the same way
      // appearance changes are.
      height: heightRef.current,
      layout: {
        background: { type: ColorType.Solid, color: chrome.background },
        textColor: chrome.text,
      },
      grid: {
        vertLines: { visible: !isStacked, color: chrome.grid },
        horzLines: { color: chrome.grid },
      },
      crosshair: {
        mode: 1,
        vertLine: {
          visible: !isStacked,
          width: 1,
          color: chrome.crosshair,
          style: 3,
          labelBackgroundColor: chrome.crosshairLabelBg,
        },
        horzLine: {
          width: 1,
          color: chrome.crosshair,
          style: 3,
          labelBackgroundColor: chrome.crosshairLabelBg,
        },
      },
      rightPriceScale: {
        borderColor: isStacked ? 'transparent' : chrome.border,
        scaleMargins: { top: 0.1, bottom: 0.1 },
      },
      timeScale: {
        borderColor: isStacked ? 'transparent' : chrome.border,
        timeVisible: true,
        secondsVisible: false,
      },
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: chartUpColor,
      downColor: chartDownColor,
      borderVisible: false,
      wickUpColor: chartUpColor,
      wickDownColor: chartDownColor,
      visible: priceMode !== 'HIDE',
    });

    chartRef.current = chart;
    chartTime.applyTo(chart);
    candleSeriesRef.current = candleSeries;
    setChartApi(chart);
    setSeriesApi(candleSeries);
    onChartReady?.(chart);

    // Follow the container, not the window: collapsing or dragging a
    // workspace panel resizes the container while the window stays the same
    // size, and a window `resize` listener left the canvas at its old width.
    // The container is a block box, so its width comes from its parent and
    // never from the canvas inside it -- resizing the chart cannot loop.
    let lastWidth = containerWidth;
    const observer = new ResizeObserver((entries) => {
      const width = Math.floor(entries[0]?.contentRect.width ?? 0);
      if (width <= 0 || width === lastWidth || !chartRef.current) return;
      lastWidth = width;
      chartRef.current.applyOptions({ width });
    });
    observer.observe(chartContainerRef.current);

    return (): void => {
      observer.disconnect();
      onChartReady?.(null);
      if (chartRef.current) {
        chartRef.current.remove();
        chartRef.current = null;
        candleSeriesRef.current = null;
        setChartApi(null);
        setSeriesApi(null);
      }
    };
    // Only the initial mount value is used here -- this effect creates the
    // chart exactly once (guarded above by `if (chartRef.current) return`).
    // Live appearance changes are applied via the reactive effect below
    // instead of tearing down and recreating the whole chart.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * Reactively apply theme/candle-color/grid-opacity changes to the
   * already-created chart -- lightweight-charts renders to a <canvas>, so
   * picking a new Theme Mode or candle color in Settings has no effect on
   * it unless we explicitly push the new colors via applyOptions().
   */
  useEffect(() => {
    if (!chartRef.current || !candleSeriesRef.current) return;
    const chrome = chartChromeColors(resolvedTheme, gridOpacityDecimal);
    chartRef.current.applyOptions({
      layout: {
        background: { type: ColorType.Solid, color: chrome.background },
        textColor: chrome.text,
      },
      grid: {
        vertLines: { visible: !isStacked, color: chrome.grid },
        horzLines: { color: chrome.grid },
      },
      crosshair: {
        vertLine: {
          visible: !isStacked,
          color: chrome.crosshair,
          labelBackgroundColor: chrome.crosshairLabelBg,
        },
        horzLine: {
          color: chrome.crosshair,
          labelBackgroundColor: chrome.crosshairLabelBg,
        },
      },
      rightPriceScale: {
        borderColor: isStacked ? 'transparent' : chrome.border,
      },
      timeScale: {
        borderColor: isStacked ? 'transparent' : chrome.border,
      },
    });
    candleSeriesRef.current.applyOptions({
      upColor: chartUpColor,
      downColor: chartDownColor,
      wickUpColor: chartUpColor,
      wickDownColor: chartDownColor,
      visible: priceMode !== 'HIDE',
    });
  }, [
    resolvedTheme,
    gridOpacityDecimal,
    chartUpColor,
    chartDownColor,
    isStacked,
    priceMode,
  ]);

  /**
   * Reactively apply priceMode (CANDLE vs BAR vs HIDE).
   */
  useEffect(() => {
    if (!candleSeriesRef.current) return;
    candleSeriesRef.current.applyOptions({
      visible: priceMode !== 'HIDE',
    });
  }, [priceMode]);

  /**
   * Push height changes to the already-created chart. Needed because the
   * creation effect runs once, so a stacked layout resizing its panes would
   * otherwise leave both canvases at their mount-time height.
   */
  useEffect(() => {
    if (!chartRef.current) return;
    chartRef.current.applyOptions({ height });
  }, [height]);

  /**
   * Another symbol, timeframe or number of bars starts the view over: its first
   * bars are fitted again. Declared before the data effect, which reads the
   * flag.
   */
  useEffect(() => {
    isFirstLoadRef.current = true;
  }, [symbol, timeframe, barLimit]);

  /**
   * Update chart data whenever the feed delivers new OHLCV data. A refresh
   * only replaces the candles, so the user's zoom and scroll stay. No data
   * (another key still loading, or an answer without bars) empties the series
   * rather than leaving the previous bars under the new name.
   */
  useEffect(() => {
    if (!candleSeriesRef.current) return;

    // Cast timestamps to UTCTimestamp as required by lightweight-charts
    const chartData = (data?.ohlcv ?? []).map((bar) => ({
      time: bar.time as UTCTimestamp,
      open: bar.open,
      high: bar.high,
      low: bar.low,
      close: bar.close,
    }));

    // A refresh holds a view scrolled back in history on the same candles. The
    // feed returns a fixed number of bars, so each new one drops the oldest:
    // left alone, such a view slides forward by a bar at every refresh. The
    // first bars of a symbol and timeframe have no earlier view to hold.
    const candles = candleSeriesRef.current;
    const replace = (): void => candles.setData(chartData);
    if (chartRef.current && !isFirstLoadRef.current) {
      updateHoldingView(chartRef.current, replace);
    } else {
      replace();
    }

    if (chartData.length === 0) return;
    if (isFirstLoadRef.current && chartRef.current) {
      chartRef.current.timeScale().fitContent();
      isFirstLoadRef.current = false;
    }
  }, [data]);

  // nothing to share until there are candles on the chart
  const hasBars = chartApi !== null && (data?.ohlcv.length ?? 0) > 0;
  // the chart's own right-click menu: its picture has everything on it, not one
  // canvas layer
  const imageMenu = useChartSnapshot(chartApi, surfaceRef, () => ({
    watermark:
      cardRef.current?.querySelector('[data-slot="chart-watermark"]') ?? null,
    caption: `${symbol} · ${timeframe}`,
  }));

  return (
    <div className="w-full space-y-4">
      {/* Chart header */}
      {showHeader && (
        <div className="flex items-center justify-between">
          <h2 className="text-xl font-semibold">
            {symbol}/{timeframe}
          </h2>
          <div className="flex items-center gap-3">
            {mtfAvailable && (
              <MtfToggle
                isPro={isPro}
                enabled={mtfEnabled}
                isLoading={mtfLoading || mtfSaving}
                onToggle={setMtfEnabled}
              />
            )}
            <span className="flex items-center gap-2 text-sm text-muted-foreground">
              <span
                className={`inline-block h-2 w-2 rounded-full ${
                  isConnected ? 'bg-green-500' : 'bg-red-500'
                }`}
              />
              {isConnected
                ? t('charts.live', 'Live')
                : t('charts.disconnected', 'Disconnected')}
            </span>
          </div>
        </div>
      )}

      {/*
        Stacked mode: no full header, so carry the label, the connection dot
        and — critically — the MtfToggle in a compact strip instead. The
        toggle must still render, because `mtfAvailable` is what places it on
        the M15 chart and nowhere else.
      */}
      {!showHeader && !isStacked && (
        // Fixed height on purpose: the M15 strip carries MtfToggle and the M5
        // strip does not, so an auto height made the two stacked charts differ
        // by ~18px of chrome. mtf-split-layout.ts subtracts one CHROME_PER_CHART
        // for both, so the taller strip pushed the lower chart past the bottom
        // of its pane, where it was clipped.
        <div className="flex h-9 items-center justify-between px-1">
          <span className="flex items-center gap-2 text-xs font-semibold text-muted-foreground">
            <span
              className={`inline-block h-1.5 w-1.5 rounded-full ${
                isConnected ? 'bg-green-500' : 'bg-red-500'
              }`}
              title={
                isConnected
                  ? t('charts.live', 'Live')
                  : t('charts.disconnected', 'Disconnected')
              }
            />
            {label ?? `${symbol}/${timeframe}`}
          </span>
          {mtfAvailable && (
            <MtfToggle
              isPro={isPro}
              enabled={mtfEnabled}
              isLoading={mtfLoading || mtfSaving}
              onToggle={setMtfEnabled}
            />
          )}
        </div>
      )}

      {mtfEnabled && mtfError && (
        <p className="text-sm text-destructive">{mtfError}</p>
      )}

      {/* Chart container */}
      <div
        ref={cardRef}
        className={
          isStacked
            ? 'relative h-full w-full overflow-hidden bg-card'
            : 'relative rounded-lg border bg-card p-4'
        }
      >
        {watermark && (
          <div
            data-slot="chart-watermark"
            className="pointer-events-none absolute inset-0 z-10 flex select-none flex-col items-center justify-center text-center"
          >
            {watermark.split('\n').map((line, idx) => (
              <span
                key={idx}
                className={
                  idx === 0
                    ? 'font-sans text-5xl font-bold tracking-widest text-slate-400/40 dark:text-slate-500/35 sm:text-6xl md:text-7xl'
                    : 'mt-1 font-sans text-4xl font-bold tracking-widest text-slate-400/40 dark:text-slate-500/35 sm:text-5xl md:text-6xl'
                }
              >
                {line}
              </span>
            ))}
            {watermarkSubtext && (
              <span className="mt-1 font-sans text-4xl font-bold tracking-widest text-slate-400/40 dark:text-slate-500/35 sm:text-5xl md:text-6xl">
                {watermarkSubtext}
              </span>
            )}
          </div>
        )}
        {/* the top-left corner: the pane's badge, then its share button */}
        <div className="pointer-events-auto absolute left-2.5 top-2.5 z-20 flex items-start gap-2">
          {overlayBadge}
          <ChartImageMenu
            request={imageMenu.request}
            onClose={imageMenu.close}
            takePicture={hasBars ? imageMenu.takePicture : undefined}
            symbol={symbol}
            timeframe={timeframe}
          />
        </div>
        {/*
          The z-index of both overlays is required. Nothing between them and
          the canvases below makes a stacking context, so lightweight-charts'
          canvases (z-index 1 and 2) paint over an overlay without one. 15 is
          also above the watermark and the drawing toolbar and alerts panel
          (10), and below the top-left badge and the Free tier banner (20),
          which stay clickable.
        */}
        {isLoading && (
          <div className="absolute inset-0 z-[15] flex items-center justify-center bg-background/50">
            <div className="text-center">
              <div className="mb-2 h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
              <p className="text-sm text-muted-foreground">
                {t('charts.connecting', 'Connecting to live data...')}
              </p>
            </div>
          </div>
        )}

        {error && (
          <div className="absolute inset-0 z-[15] flex items-center justify-center bg-background/50">
            <div className="text-center text-destructive">
              <p className="font-semibold">
                {t('charts.error_loading', 'Error loading chart')}
              </p>
              <p className="text-sm">{error}</p>
            </div>
          </div>
        )}

        <div ref={surfaceRef} className="relative w-full">
          <div
            ref={chartContainerRef}
            className="w-full"
            data-chart-surface=""
          />
          {!viewOnly && chartApi && seriesApi && (
            <DrawingLayer
              chart={chartApi}
              series={seriesApi}
              symbol={symbol}
              timeframe={timeframe}
              chartHeight={height}
              hideToolbar={hideToolbar}
              externalTool={externalTool}
              onActiveToolChange={onActiveToolChange}
              onSelectionChange={onSelectionChange}
              onAlertableChange={onAlertableChange}
              alertsPanelOpen={alertsPanelOpen}
              onAlertsPanelOpenChange={onAlertsPanelOpenChange}
            />
          )}
        </div>
      </div>

      {/* Chart info */}
      {showFooter && (
        <div className="text-sm text-muted-foreground">
          <p>
            {t(
              'charts.displaying_ohlcv',
              'Displaying live OHLCV candlestick data'
            )}
          </p>
          <p>
            {t('charts.updates_realtime', 'Updates in real-time via WebSocket')}
          </p>
        </div>
      )}
    </div>
  );
}
