/**
 * TradingChart Component Tests
 *
 * Tests for the trading chart visualization component.
 * Part 9: Charts & Visualization
 *
 * The component reads its bars from useOhlcvFeed. All tests mock the hook at
 * the module level; the feed has its own suite
 * (__tests__/hooks/use-ohlcv-db-feed.test.ts).
 */

import React from 'react';
import {
  fireEvent,
  render as rtlRender,
  screen,
  waitFor,
  type RenderOptions,
} from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { useSession } from 'next-auth/react';

import { LocaleProvider } from '@/lib/context/locale-context';
import { AppearanceProvider } from '@/components/providers/appearance-provider';
import {
  LOCALE_STORAGE_KEY,
  defaultPreferences,
} from '@/lib/i18n/locale-resolver';

// TradingChart (batch-5 locale wiring) now calls useLocale() -- needs a
// LocaleProvider ancestor. Shadow `render` once here instead of touching
// every one of this file's many render()/rerender() call sites: RTL's own
// `rerender()` re-uses whatever wrapper was passed to the original render(),
// so wrapping only the import fixes every call site in one place
// (LESSONS-LEARNED.md L40). AppearanceProvider added the same way now that
// TradingChart also calls useChartAppearance() (theme-aware chart colors).
function render(ui: React.ReactElement, options?: RenderOptions) {
  return rtlRender(ui, {
    wrapper: ({ children }: { children: React.ReactNode }) => (
      <LocaleProvider>
        <AppearanceProvider>{children}</AppearanceProvider>
      </LocaleProvider>
    ),
    ...options,
  });
}

// LocaleProvider calls usePathname() directly (L40's own stub).
jest.mock('next/navigation', () => ({
  usePathname: () => '/terminal',
}));

// ─────────────────────────────────────────────────────────────
// Mock useOhlcvFeed — no request is sent
// ─────────────────────────────────────────────────────────────
jest.mock('@/hooks/use-ohlcv-feed', () => ({
  useOhlcvFeed: jest.fn(),
}));

import { useOhlcvFeed } from '@/hooks/use-ohlcv-feed';
const mockUseOhlcvFeed = useOhlcvFeed as jest.MockedFunction<
  typeof useOhlcvFeed
>;

// __mocks__/next-auth-react.js: signed out unless a test says otherwise.
const mockUseSession = useSession as jest.MockedFunction<typeof useSession>;

// ─────────────────────────────────────────────────────────────
// Mock lightweight-charts (canvas not available in jsdom)
// ─────────────────────────────────────────────────────────────
const mockChartRemove = jest.fn();
const mockSetData = jest.fn();
const mockFitContent = jest.fn();
const mockApplyOptions = jest.fn();
const mockSeriesApplyOptions = jest.fn();
// The visible part of the time scale, in slots; a test moves it as a user would.
let mockVisibleLogicalRange: { from: number; to: number } | null = null;
const mockSetVisibleLogicalRange = jest.fn();
// The bars last given to the series, one slot each.
const mockBars = (): { time: number }[] => {
  const calls = mockSetData.mock.calls;
  return (calls[calls.length - 1]?.[0] ?? []) as { time: number }[];
};
// The slot a bar time sits on.
const mockTimeToIndex = (time: number): number | null => {
  const index = mockBars().findIndex((bar) => bar.time === time);
  return index < 0 ? null : index;
};
// Slots from the newest bar to the right edge, and the bar times on screen.
const mockScrollPosition = (): number =>
  mockVisibleLogicalRange
    ? mockVisibleLogicalRange.to - (mockBars().length - 1)
    : 0;
const mockVisibleTimeRange = (): { from: number; to: number } | null => {
  const bars = mockBars();
  if (!mockVisibleLogicalRange || bars.length === 0) return null;
  const at = (slot: number): number =>
    bars[Math.min(Math.max(slot, 0), bars.length - 1)]!.time;
  return {
    from: at(Math.ceil(mockVisibleLogicalRange.from)),
    to: at(Math.floor(mockVisibleLogicalRange.to)),
  };
};

jest.mock('lightweight-charts', () => ({
  createChart: jest.fn(() => ({
    // v5 API: chart.addSeries(CandlestickSeries, options)
    addSeries: () => ({
      setData: (...args: unknown[]) => mockSetData(...args),
      setMarkers: jest.fn(),
      applyOptions: (...args: unknown[]) => mockSeriesApplyOptions(...args),
    }),
    remove: () => mockChartRemove(),
    timeScale: () => ({
      fitContent: () => mockFitContent(),
      getVisibleLogicalRange: () => mockVisibleLogicalRange,
      setVisibleLogicalRange: (range: unknown) =>
        mockSetVisibleLogicalRange(range),
      timeToIndex: (time: number) => mockTimeToIndex(time),
      scrollPosition: () => mockScrollPosition(),
      getVisibleRange: () => mockVisibleTimeRange(),
    }),
    applyOptions: (...args: unknown[]) => mockApplyOptions(...args),
    takeScreenshot: () => {
      const canvas = document.createElement('canvas');
      canvas.getContext = () => null;
      return canvas;
    },
    chartElement: () => document.createElement('div'),
    options: () => ({ layout: {} }),
  })),
  ColorType: { Solid: 'Solid' },
  CandlestickSeries: 'Candlestick',
}));

// ─────────────────────────────────────────────────────────────
// Mock DrawingLayer and useFiredAlertMarkers — these pull in
// components/charts/drawing/persistence.ts, which does a real
// `fetch('/api/drawings?...')`. jsdom/undici's fetch requires an
// absolute URL (there's no browser "page origin" to resolve a relative
// path against), so the real call throws "Invalid URL", and React 19's
// act() now aggregates/rethrows any console.error logged during
// rendering — even ones the app itself already caught and handled.
// This file only tests TradingChart's own feed/chart behavior, so we
// isolate it the same way we isolate useOhlcvFeed and lightweight-charts.
// ─────────────────────────────────────────────────────────────
jest.mock('@/components/charts/drawing/DrawingLayer', () => ({
  DrawingLayer: () => null,
}));

jest.mock('@/components/charts/drawing/useFiredAlertMarkers', () => ({
  useFiredAlertMarkers: jest.fn(),
}));

// Same reasoning as useFiredAlertMarkers immediately above: this hook does
// its own real fetch('/api/market/economic-events'), which hits the same
// jsdom "Invalid URL" issue. It has its own dedicated test coverage at
// __tests__/drawing/useEventMarkers.test.ts.
jest.mock('@/components/charts/drawing/useEventMarkers', () => ({
  useEventMarkers: jest.fn(),
}));

// The overlay and its saved preference fetch the same way (a PRO M15 chart
// turns them on); both have their own suites.
const mockOverlay = { isLoading: false, error: null, isShown: false };
jest.mock('@/components/charts/mtf/useMtfOverlay', () => ({
  useMtfOverlay: () => mockOverlay,
}));
jest.mock('@/components/charts/mtf/useMtfPreference', () => ({
  useMtfPreference: () => ({
    enabled: false,
    setEnabled: jest.fn(),
    isSaving: false,
  }),
}));

// MtfToggle calls next/navigation's useRouter(), which requires an App
// Router context this test doesn't set up. It's a tangential subsystem
// (multi-timeframe overlay toggle) unrelated to what this file tests, so
// isolate it the same way.
jest.mock('@/components/charts/mtf/MtfToggle', () => ({
  MtfToggle: () => null,
}));

// ─────────────────────────────────────────────────────────────
// Mock ResizeObserver (not in jsdom). Instances are kept so a test can fire
// a resize at an observed element.
// ─────────────────────────────────────────────────────────────
const resizeObservers: MockResizeObserver[] = [];
class MockResizeObserver {
  observe = jest.fn();
  disconnect = jest.fn();
  unobserve = jest.fn();
  constructor(public callback: ResizeObserverCallback) {
    resizeObservers.push(this);
  }
  fire(width: number): void {
    this.callback(
      [{ contentRect: { width } } as ResizeObserverEntry],
      this as unknown as ResizeObserver
    );
  }
}
global.ResizeObserver = MockResizeObserver as unknown as typeof ResizeObserver;

import { TradingChart } from '@/components/charts/trading-chart';

// ─────────────────────────────────────────────────────────────
// Shared fixtures
// ─────────────────────────────────────────────────────────────
const sampleOhlcvData = {
  symbol: 'XAUUSD',
  timeframe: 'H1',
  ohlcv: [
    { time: 1704067200, open: 2040, high: 2045, low: 2035, close: 2042 },
    { time: 1704070800, open: 2042, high: 2050, low: 2040, close: 2048 },
    { time: 1704074400, open: 2048, high: 2055, low: 2045, close: 2052 },
  ],
  metadata: { timestamp: 1704074400, bars: 3 },
};

const loadingState = {
  data: null,
  isConnected: false,
  isLoading: true,
  error: null,
  source: 'db',
  lastUpdatedAt: null,
} as const;

const connectedState = {
  data: sampleOhlcvData,
  isConnected: true,
  isLoading: false,
  error: null,
  source: 'db',
  lastUpdatedAt: null,
} as const;

const disconnectedState = {
  data: null,
  isConnected: false,
  isLoading: false,
  error: null,
  source: 'db',
  lastUpdatedAt: null,
} as const;

// ─────────────────────────────────────────────────────────────
// Tests
// ─────────────────────────────────────────────────────────────
describe('TradingChart Component', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockVisibleLogicalRange = null;
    // Default: connected with data
    mockUseOhlcvFeed.mockReturnValue(connectedState);
    // Seeding skips LocaleProvider's real geo-IP fetch(), which otherwise
    // races jsdom teardown (LESSONS-LEARNED.md L40).
    localStorage.setItem(
      LOCALE_STORAGE_KEY,
      JSON.stringify(defaultPreferences)
    );
  });

  // ──────────────────────────────────────────────────────────
  // Loading State
  // ──────────────────────────────────────────────────────────
  describe('loading state', () => {
    it('should show loading spinner while socket is connecting', () => {
      mockUseOhlcvFeed.mockReturnValue(loadingState);

      render(<TradingChart symbol="XAUUSD" timeframe="H1" />);

      expect(
        screen.getByText('Connecting to live data...')
      ).toBeInTheDocument();
    });

    it('should show loading animation spinner element', () => {
      mockUseOhlcvFeed.mockReturnValue(loadingState);

      const { container } = render(
        <TradingChart symbol="XAUUSD" timeframe="H1" />
      );

      expect(container.querySelector('.animate-spin')).toBeInTheDocument();
    });
  });

  // ──────────────────────────────────────────────────────────
  // Feed Hook Integration
  // ──────────────────────────────────────────────────────────
  describe('feed hook integration', () => {
    it('should call useOhlcvFeed with correct symbol and timeframe', () => {
      render(<TradingChart symbol="XAUUSD" timeframe="H1" />);

      expect(mockUseOhlcvFeed).toHaveBeenCalledWith('XAUUSD', 'H1', undefined);
    });

    it('should call useOhlcvFeed with new symbol when symbol prop changes', () => {
      const { rerender } = render(
        <TradingChart symbol="XAUUSD" timeframe="H1" />
      );

      expect(mockUseOhlcvFeed).toHaveBeenCalledWith('XAUUSD', 'H1', undefined);

      rerender(<TradingChart symbol="EURUSD" timeframe="H1" />);

      expect(mockUseOhlcvFeed).toHaveBeenCalledWith('EURUSD', 'H1', undefined);
    });

    it('should call useOhlcvFeed with new timeframe when timeframe prop changes', () => {
      const { rerender } = render(
        <TradingChart symbol="XAUUSD" timeframe="H1" />
      );

      rerender(<TradingChart symbol="XAUUSD" timeframe="M15" />);

      expect(mockUseOhlcvFeed).toHaveBeenCalledWith('XAUUSD', 'M15', undefined);
    });

    it('asks for the number of bars it is given', () => {
      render(<TradingChart symbol="XAUUSD" timeframe="H1" barLimit={480} />);

      expect(mockUseOhlcvFeed).toHaveBeenCalledWith('XAUUSD', 'H1', 480);
    });
  });

  // ──────────────────────────────────────────────────────────
  // Error Handling
  // ──────────────────────────────────────────────────────────
  describe('error handling', () => {
    it('should show error heading when socket reports an error', () => {
      mockUseOhlcvFeed.mockReturnValue({
        data: null,
        isConnected: false,
        isLoading: false,
        error: 'Connection failed: ECONNREFUSED',
        source: 'db',
        lastUpdatedAt: null,
      });

      render(<TradingChart symbol="XAUUSD" timeframe="H1" />);

      expect(screen.getByText('Error loading chart')).toBeInTheDocument();
    });

    it('should display the specific error message', () => {
      mockUseOhlcvFeed.mockReturnValue({
        data: null,
        isConnected: false,
        isLoading: false,
        error: 'Symbol not found',
        source: 'db',
        lastUpdatedAt: null,
      });

      render(<TradingChart symbol="INVALID" timeframe="H1" />);

      expect(screen.getByText('Symbol not found')).toBeInTheDocument();
    });
  });

  // ──────────────────────────────────────────────────────────
  // Overlay stacking. Neither the chart's wrapper nor lightweight-charts'
  // cell makes a stacking context, so its canvases (z-index 1 and 2) and the
  // watermark compete with the overlays directly: an overlay without a
  // z-index is painted behind them and its message is never seen. jsdom does
  // no layout, so this reads the Tailwind z classes; the paint order itself
  // was checked in a real browser.
  // ──────────────────────────────────────────────────────────
  describe('loading and error overlay stacking', () => {
    const zIndexOf = (element: Element | null | undefined): number =>
      Number(element?.className.match(/(?:^|\s)z-\[?(\d+)\]?(?=\s|$)/)?.[1]);

    const states = [
      ['loading', loadingState, 'Connecting to live data...'],
      [
        'error',
        { ...disconnectedState, error: 'Connection failed: websocket error' },
        'Error loading chart',
      ],
    ] as const;

    it.each(states)(
      'paints the %s overlay above the watermark and below the top-left badge',
      (_name, state, message) => {
        mockUseOhlcvFeed.mockReturnValue(state);

        const { container } = render(
          <TradingChart
            symbol="XAUUSD"
            timeframe="M5"
            isStacked
            watermark="DavinTrade"
            overlayBadge={<button type="button">badge</button>}
          />
        );

        const overlay = screen.getByText(message).closest('.inset-0');
        const watermark = container.querySelector(
          '[data-slot="chart-watermark"]'
        );
        const badge = screen.getByText('badge').parentElement;

        expect(zIndexOf(overlay)).toBeGreaterThan(zIndexOf(watermark));
        expect(zIndexOf(overlay)).toBeLessThan(zIndexOf(badge));
      }
    );
  });

  // ──────────────────────────────────────────────────────────
  // Chart Rendering
  // ──────────────────────────────────────────────────────────
  describe('chart rendering', () => {
    it('should render the chart container', () => {
      const { container } = render(
        <TradingChart symbol="XAUUSD" timeframe="H1" />
      );

      expect(container.querySelector('.rounded-lg')).toBeInTheDocument();
    });

    it('should display live OHLCV info text', () => {
      render(<TradingChart symbol="XAUUSD" timeframe="H1" />);

      expect(
        screen.getByText('Displaying live OHLCV candlestick data')
      ).toBeInTheDocument();
    });

    it('should display WebSocket update info text', () => {
      render(<TradingChart symbol="XAUUSD" timeframe="H1" />);

      expect(
        screen.getByText('Updates in real-time via WebSocket')
      ).toBeInTheDocument();
    });

    it("labels the time axis in the user's timezone and formats", () => {
      // Preferences that do not change after mount, so the labels must be
      // applied when the chart is created, not by a later preference change.
      const stable = { ...defaultPreferences, timezoneSetByUser: true };
      localStorage.setItem(LOCALE_STORAGE_KEY, JSON.stringify(stable));
      rtlRender(<TradingChart symbol="XAUUSD" timeframe="H1" />, {
        wrapper: ({ children }: { children: React.ReactNode }) => (
          <LocaleProvider
            initialPreferences={stable}
            detectedTimezone={stable.timezone}
          >
            <AppearanceProvider>{children}</AppearanceProvider>
          </LocaleProvider>
        ),
      });

      // Without these formatters lightweight-charts prints UTC.
      const timeOptions = mockApplyOptions.mock.calls
        .map(([options]) => options as Record<string, Record<string, unknown>>)
        .find((options) => options?.localization?.timeFormatter);
      expect(timeOptions?.localization?.timeFormatter).toEqual(
        expect.any(Function)
      );
      expect(timeOptions?.timeScale?.tickMarkFormatter).toEqual(
        expect.any(Function)
      );
    });
  });

  // ──────────────────────────────────────────────────────────
  // Status Bar
  // ──────────────────────────────────────────────────────────
  describe('status bar', () => {
    it('should display symbol and timeframe in header', () => {
      render(<TradingChart symbol="XAUUSD" timeframe="H1" />);

      expect(screen.getByText('XAUUSD/H1')).toBeInTheDocument();
    });

    it('should show "Live" when socket is connected', () => {
      mockUseOhlcvFeed.mockReturnValue(connectedState);

      render(<TradingChart symbol="XAUUSD" timeframe="H1" />);

      expect(screen.getByText('Live')).toBeInTheDocument();
    });

    it('should show "Disconnected" when socket is not connected', () => {
      mockUseOhlcvFeed.mockReturnValue(disconnectedState);

      render(<TradingChart symbol="XAUUSD" timeframe="H1" />);

      expect(screen.getByText('Disconnected')).toBeInTheDocument();
    });

    it('should show green dot when connected', () => {
      mockUseOhlcvFeed.mockReturnValue(connectedState);

      const { container } = render(
        <TradingChart symbol="XAUUSD" timeframe="H1" />
      );

      expect(container.querySelector('.bg-green-500')).toBeInTheDocument();
    });

    it('should show red dot when disconnected', () => {
      mockUseOhlcvFeed.mockReturnValue(disconnectedState);

      const { container } = render(
        <TradingChart symbol="XAUUSD" timeframe="H1" />
      );

      expect(container.querySelector('.bg-red-500')).toBeInTheDocument();
    });
  });

  // ──────────────────────────────────────────────────────────
  // Data Loading and Display
  // ──────────────────────────────────────────────────────────
  describe('data loading and display', () => {
    it('should pass OHLCV data to the chart series when received', async () => {
      mockUseOhlcvFeed.mockReturnValue(connectedState);

      render(<TradingChart symbol="XAUUSD" timeframe="H1" />);

      await waitFor(() => {
        expect(mockSetData).toHaveBeenCalledWith(
          expect.arrayContaining([
            expect.objectContaining({ open: 2040, close: 2042 }),
          ])
        );
      });
    });

    it('should pass JPY pair OHLCV data to the chart series', async () => {
      const jpyData = {
        symbol: 'USDJPY',
        timeframe: 'H1',
        ohlcv: [
          {
            time: 1704067200,
            open: 145.123,
            high: 145.5,
            low: 145.0,
            close: 145.234,
          },
        ],
        metadata: { timestamp: 1704067200, bars: 1 },
      };

      mockUseOhlcvFeed.mockReturnValue({
        data: jpyData,
        isConnected: true,
        isLoading: false,
        error: null,
        source: 'db',
        lastUpdatedAt: null,
      });

      render(<TradingChart symbol="USDJPY" timeframe="H1" />);

      await waitFor(() => {
        expect(mockSetData).toHaveBeenCalledWith(
          expect.arrayContaining([expect.objectContaining({ close: 145.234 })])
        );
      });
    });

    it('should pass EUR pair OHLCV data to the chart series', async () => {
      const eurData = {
        symbol: 'EURUSD',
        timeframe: 'H1',
        ohlcv: [
          {
            time: 1704067200,
            open: 1.085,
            high: 1.086,
            low: 1.084,
            close: 1.08523,
          },
        ],
        metadata: { timestamp: 1704067200, bars: 1 },
      };

      mockUseOhlcvFeed.mockReturnValue({
        data: eurData,
        isConnected: true,
        isLoading: false,
        error: null,
        source: 'db',
        lastUpdatedAt: null,
      });

      render(<TradingChart symbol="EURUSD" timeframe="H1" />);

      await waitFor(() => {
        expect(mockSetData).toHaveBeenCalledWith(
          expect.arrayContaining([expect.objectContaining({ close: 1.08523 })])
        );
      });
    });
  });

  // ──────────────────────────────────────────────────────────
  // The feed answers again every five minutes. A refresh must change the
  // candles and nothing the user did to the view; only another symbol or
  // timeframe starts the view over.
  // ──────────────────────────────────────────────────────────
  describe('refreshes and the visible range', () => {
    /** The next answer of the feed: the same bars and one more. */
    const refreshedState = {
      ...connectedState,
      data: {
        ...sampleOhlcvData,
        ohlcv: [
          ...sampleOhlcvData.ohlcv,
          { time: 1704078000, open: 2052, high: 2060, low: 2050, close: 2058 },
        ],
      },
    };

    const lastBars = (): unknown[] =>
      mockSetData.mock.calls[mockSetData.mock.calls.length - 1]?.[0] as [];

    it('updates the candles on a refresh without fitting the view again', () => {
      const { rerender } = render(
        <TradingChart symbol="XAUUSD" timeframe="M15" />
      );
      expect(mockFitContent).toHaveBeenCalledTimes(1);

      mockUseOhlcvFeed.mockReturnValue(refreshedState);
      rerender(<TradingChart symbol="XAUUSD" timeframe="M15" />);

      expect(lastBars()).toHaveLength(4);
      expect(mockFitContent).toHaveBeenCalledTimes(1);
    });

    it.each([
      ['timeframe', 'XAUUSD', 'M5', undefined],
      ['symbol', 'EURUSD', 'M15', undefined],
      ['bar count', 'XAUUSD', 'M15', 720],
    ])(
      'removes the old candles and fits again after a %s change',
      (
        _what: string,
        symbol: string,
        timeframe: string,
        barLimit: number | undefined
      ) => {
        const { rerender } = render(
          <TradingChart symbol="XAUUSD" timeframe="M15" />
        );
        const changed = () => (
          <TradingChart
            symbol={symbol}
            timeframe={timeframe}
            barLimit={barLimit}
          />
        );

        mockUseOhlcvFeed.mockReturnValue(loadingState);
        rerender(changed());
        expect(lastBars()).toEqual([]);
        expect(mockFitContent).toHaveBeenCalledTimes(1);

        mockUseOhlcvFeed.mockReturnValue(refreshedState);
        rerender(changed());
        expect(lastBars()).toHaveLength(4);
        expect(mockFitContent).toHaveBeenCalledTimes(2);
      }
    );

    // The feed asks for a fixed number of bars, so a new bar drops the oldest
    // one and every slot moves down by one: left alone, a view in history
    // would slide forward by a bar at each refresh.
    const slidState = {
      ...connectedState,
      data: {
        ...sampleOhlcvData,
        ohlcv: refreshedState.data.ohlcv.slice(1),
      },
    };

    it('holds a view scrolled back in history on the same bars', () => {
      const { rerender } = render(
        <TradingChart symbol="XAUUSD" timeframe="M15" />
      );
      // slots 0 to 1 are on screen; the newest bar (slot 2) is not
      mockVisibleLogicalRange = { from: 0, to: 1.5 };

      mockUseOhlcvFeed.mockReturnValue(slidState);
      rerender(<TradingChart symbol="XAUUSD" timeframe="M15" />);

      // the bar that was newest moved from slot 2 to slot 1
      expect(mockSetVisibleLogicalRange).toHaveBeenCalledWith({
        from: -1,
        to: 0.5,
      });
      expect(mockFitContent).toHaveBeenCalledTimes(1);
    });

    // lightweight-charts applies a range on the next frame. Written over a view
    // it had kept itself, the range would land after the M5 overlay's update had
    // renumbered the slots, and move the view.
    it('writes no range when the chart already kept the view in place', () => {
      const { rerender } = render(
        <TradingChart symbol="XAUUSD" timeframe="M15" />
      );
      mockVisibleLogicalRange = { from: 0, to: 1.5 };
      mockSetData.mockImplementationOnce(() => {
        mockVisibleLogicalRange = { from: -1, to: 0.5 };
      });

      mockUseOhlcvFeed.mockReturnValue(slidState);
      rerender(<TradingChart symbol="XAUUSD" timeframe="M15" />);

      expect(lastBars()).toHaveLength(3);
      expect(mockSetVisibleLogicalRange).not.toHaveBeenCalled();
    });

    // The range above is only applied on the next frame. A second answer before
    // it (the mock, like the chart, still shows the old range) must not take
    // that for the user's view: it writes the held one in the new slots.
    it('writes the held view anew for an answer that lands before the next frame', () => {
      /** Five bars; each step on drops the oldest and adds a newer one. */
      const answer = (slid: number) => ({
        ...connectedState,
        data: {
          ...sampleOhlcvData,
          ohlcv: Array.from({ length: 5 }, (_, i) => ({
            time: 1704067200 + (slid + i) * 3600,
            open: 2040,
            high: 2045,
            low: 2035,
            close: 2042,
          })),
        },
      });
      mockUseOhlcvFeed.mockReturnValue(answer(0));
      const { rerender } = render(
        <TradingChart symbol="XAUUSD" timeframe="M15" />
      );
      mockVisibleLogicalRange = { from: 0.5, to: 2.5 };

      mockUseOhlcvFeed.mockReturnValue(answer(1));
      rerender(<TradingChart symbol="XAUUSD" timeframe="M15" />);
      mockUseOhlcvFeed.mockReturnValue(answer(2));
      rerender(<TradingChart symbol="XAUUSD" timeframe="M15" />);

      // the held bar moved from slot 2 to 1 to 0, at the same zoom
      expect(mockSetVisibleLogicalRange.mock.calls).toEqual([
        [{ from: -0.5, to: 1.5 }],
        [{ from: -1.5, to: 0.5 }],
      ]);
    });

    it('leaves a view that shows the newest bar to follow the new one', () => {
      const { rerender } = render(
        <TradingChart symbol="XAUUSD" timeframe="M15" />
      );
      mockVisibleLogicalRange = { from: 0, to: 4 };

      mockUseOhlcvFeed.mockReturnValue(slidState);
      rerender(<TradingChart symbol="XAUUSD" timeframe="M15" />);

      expect(lastBars()).toHaveLength(3);
      expect(mockSetVisibleLogicalRange).not.toHaveBeenCalled();
    });

    it('does not hold the old view for another timeframe', () => {
      const { rerender } = render(
        <TradingChart symbol="XAUUSD" timeframe="M15" />
      );
      mockVisibleLogicalRange = { from: 0, to: 1.5 };

      mockUseOhlcvFeed.mockReturnValue(slidState);
      rerender(<TradingChart symbol="XAUUSD" timeframe="M5" />);

      expect(mockSetVisibleLogicalRange).not.toHaveBeenCalled();
      expect(mockFitContent).toHaveBeenCalledTimes(2);
    });

    it('waits for the first answer that has bars before fitting', () => {
      mockUseOhlcvFeed.mockReturnValue({
        ...connectedState,
        data: {
          ...sampleOhlcvData,
          ohlcv: [],
          metadata: { timestamp: null, bars: 0 },
        },
      });
      const { rerender } = render(
        <TradingChart symbol="XAUUSD" timeframe="M15" />
      );
      expect(mockFitContent).not.toHaveBeenCalled();
      expect(
        screen.queryByText('Connecting to live data...')
      ).not.toBeInTheDocument();

      mockUseOhlcvFeed.mockReturnValue(connectedState);
      rerender(<TradingChart symbol="XAUUSD" timeframe="M15" />);
      expect(mockFitContent).toHaveBeenCalledTimes(1);
    });

    it('removes the candles when an answer has none', () => {
      const { rerender } = render(
        <TradingChart symbol="XAUUSD" timeframe="M15" />
      );

      mockUseOhlcvFeed.mockReturnValue({
        ...connectedState,
        data: {
          ...sampleOhlcvData,
          ohlcv: [],
          metadata: { timestamp: null, bars: 0 },
        },
      });
      rerender(<TradingChart symbol="XAUUSD" timeframe="M15" />);

      expect(lastBars()).toEqual([]);
    });
  });

  // ──────────────────────────────────────────────────────────
  // News lines of upcoming events are drawn right of the last bar, which a
  // chart without a right margin keeps off screen. Only PRO charts have them.
  // ──────────────────────────────────────────────────────────
  describe('room for upcoming news lines', () => {
    const margin = { timeScale: { rightOffset: 12 } };
    const signInAs = (tier: 'FREE' | 'PRO'): void => {
      mockUseSession.mockReturnValue({
        data: { user: { tier } },
        status: 'authenticated',
      } as unknown as ReturnType<typeof useSession>);
    };

    /** The offsets pushed to the chart, in order. */
    const offsets = (): number[] =>
      mockApplyOptions.mock.calls
        .map(
          ([options]) =>
            (options as { timeScale?: { rightOffset?: number } }).timeScale
              ?.rightOffset
        )
        .filter((offset): offset is number => offset !== undefined);

    afterEach(() => {
      mockOverlay.isShown = false;
      mockUseSession.mockReturnValue({
        data: null,
        status: 'unauthenticated',
      } as unknown as ReturnType<typeof useSession>);
    });

    it('keeps 12 empty bar slots right of the last bar on a PRO chart', () => {
      signInAs('PRO');

      render(<TradingChart symbol="XAUUSD" timeframe="M5" />);

      expect(mockApplyOptions).toHaveBeenCalledWith(margin);
    });

    it('leaves the FREE chart without that margin', () => {
      signInAs('FREE');

      render(<TradingChart symbol="XAUUSD" timeframe="M5" />);

      expect(mockApplyOptions).not.toHaveBeenCalledWith(margin);
    });

    // The M5 overlay puts three slots of the time scale under each M15 candle.
    it('keeps the same 12 candles of room when the M5 overlay is on', () => {
      signInAs('PRO');
      mockOverlay.isShown = true;

      render(
        <TradingChart symbol="XAUUSD" timeframe="M15" externalMtfEnabled />
      );

      expect(offsets()).toEqual([36]);
    });

    it('keeps 12 slots when the overlay is on but has no lines to show', () => {
      signInAs('PRO');

      render(
        <TradingChart symbol="XAUUSD" timeframe="M15" externalMtfEnabled />
      );

      expect(offsets()).toEqual([12]);
    });
  });

  // ──────────────────────────────────────────────────────────
  // Cleanup
  // ──────────────────────────────────────────────────────────
  describe('the chart picture menu', () => {
    it('opens on a right-click on the chart', () => {
      const { container } = render(
        <TradingChart symbol="XAUUSD" timeframe="M5" />
      );
      const surface = container.querySelector('[data-chart-surface]');
      expect(surface).not.toBeNull();

      fireEvent.contextMenu(surface as Element);

      expect(
        screen.getByRole('menuitem', { name: 'Share image to social media' })
      ).not.toBeNull();
    });

    it('has a share button once there are candles', () => {
      mockUseOhlcvFeed.mockReturnValue(connectedState);

      render(<TradingChart symbol="XAUUSD" timeframe="M5" />);

      expect(
        screen.getByRole('button', { name: 'Share chart image (M5)' })
      ).not.toBeNull();
    });

    it('has no share button while there is nothing to share', () => {
      mockUseOhlcvFeed.mockReturnValue(loadingState);

      render(<TradingChart symbol="XAUUSD" timeframe="M5" />);

      expect(
        screen.queryByRole('button', { name: /Share chart image/ })
      ).toBeNull();
    });
  });

  describe('cleanup', () => {
    it('should unmount without errors', () => {
      const { unmount } = render(
        <TradingChart symbol="XAUUSD" timeframe="H1" />
      );

      expect(() => unmount()).not.toThrow();
    });
  });

  // ──────────────────────────────────────────────────────────
  // Width follows the container, not the window: collapsing a workspace
  // panel resizes the container while the window stays the same size.
  // ──────────────────────────────────────────────────────────
  describe('container resizing', () => {
    function renderAndFindObserver(): MockResizeObserver {
      resizeObservers.length = 0;
      render(<TradingChart symbol="XAUUSD" timeframe="M5" />);
      const observer = resizeObservers.find(
        (o) => o.observe.mock.calls.length > 0
      );
      expect(observer).toBeDefined();
      return observer as MockResizeObserver;
    }

    it('observes the chart container', () => {
      const observer = renderAndFindObserver();
      const target = observer.observe.mock.calls[0]?.[0] as HTMLElement;
      expect(target.querySelector('canvas')).toBeNull();
      expect(target.className).toBe('w-full');
    });

    it('resizes the chart to the new container width', () => {
      const observer = renderAndFindObserver();
      mockApplyOptions.mockClear();

      observer.fire(1752.6);
      expect(mockApplyOptions).toHaveBeenCalledWith({ width: 1752 });

      observer.fire(683.2);
      expect(mockApplyOptions).toHaveBeenLastCalledWith({ width: 683 });
    });

    it('ignores zero widths and repeats of the current width', () => {
      const observer = renderAndFindObserver();
      observer.fire(900);
      mockApplyOptions.mockClear();

      observer.fire(0);
      observer.fire(900.4);
      expect(mockApplyOptions).not.toHaveBeenCalled();
    });

    it('stops observing on unmount', () => {
      resizeObservers.length = 0;
      const { unmount } = render(
        <TradingChart symbol="XAUUSD" timeframe="M5" />
      );
      const observer = resizeObservers.find(
        (o) => o.observe.mock.calls.length > 0
      );
      unmount();
      expect(observer?.disconnect).toHaveBeenCalled();
    });
  });
});
