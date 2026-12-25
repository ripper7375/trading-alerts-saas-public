/**
 * MtfStackedCharts Component Tests
 *
 * The layout is a composition of two TradingChart instances (M5 above, M15
 * below) rather than a chart that owns two canvases, so these tests are mostly
 * about the composition holding: both timeframes subscribed, chrome not
 * duplicated, and — the one that matters — the PRO overlay toggle landing on
 * the M15 chart and nowhere else.
 */

import React from 'react';
import {
  render as rtlRender,
  screen,
  fireEvent,
  within,
  type RenderOptions,
} from '@testing-library/react';
import { describe, it, expect, beforeEach } from '@jest/globals';

import { LocaleProvider } from '@/lib/context/locale-context';
import { AppearanceProvider } from '@/components/providers/appearance-provider';
import { getCountryByCode } from '@/lib/country-config';
import {
  LOCALE_STORAGE_KEY,
  preferencesFromCountry,
} from '@/lib/i18n/locale-resolver';

// These tests assert UK English, sterling and London time, so they seed the UK
// explicitly; the app's own default (no country known) is American English, USD.
const defaultPreferences = preferencesFromCountry(getCountryByCode('gb'));

// Same shadow-render wrapper as trading-chart.test.tsx: TradingChart reaches
// useLocale() and useChartAppearance() (LESSONS-LEARNED.md L40).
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

const mockPush = jest.fn();
jest.mock('next/navigation', () => ({
  usePathname: () => '/terminal',
  useRouter: () => ({ push: mockPush }),
}));

jest.mock('@/hooks/use-ohlcv-feed', () => ({
  useOhlcvFeed: jest.fn(),
}));

import { useOhlcvFeed } from '@/hooks/use-ohlcv-feed';
const mockUseOhlcvFeed = useOhlcvFeed as jest.MockedFunction<
  typeof useOhlcvFeed
>;

// `appliedHeights` records every height pushed to a live chart, which is how
// the divider tests tell a real resize from a decorative one. It is built
// inside the factory rather than closed over: babel-jest only hoists a factory
// with no out-of-scope references, and an unhoisted one registers after the
// imports, letting the real module load first.
jest.mock('lightweight-charts', () => {
  const appliedHeights: number[] = [];
  const mockTimeScale = {
    fitContent: jest.fn(),
    getVisibleRange: jest.fn(() => ({ from: 1000, to: 2000 })),
    setVisibleRange: jest.fn(),
    scrollPosition: jest.fn(() => 0),
    subscribeVisibleLogicalRangeChange: jest.fn(),
    unsubscribeVisibleLogicalRangeChange: jest.fn(),
  };
  return {
    __appliedHeights: appliedHeights,
    __mockTimeScale: mockTimeScale,
    createChart: jest.fn(() => ({
      chartElement: () => document.createElement('div'),
      takeScreenshot: () => {
        const canvas = document.createElement('canvas');
        canvas.getContext = () => null;
        return canvas;
      },
      options: () => ({ layout: {} }),
      addSeries: () => ({
        setData: jest.fn(),
        setMarkers: jest.fn(),
        applyOptions: jest.fn(),
      }),
      remove: jest.fn(),
      timeScale: () => mockTimeScale,
      applyOptions: (options: { height?: number }) => {
        if (typeof options?.height === 'number') {
          appliedHeights.push(options.height);
        }
      },
    })),
    ColorType: { Solid: 'Solid' },
    CandlestickSeries: 'Candlestick',
  };
});

const appliedChartHeights = (
  jest.requireMock('lightweight-charts') as { __appliedHeights: number[] }
).__appliedHeights;

// the two hidden buttons stand in for a press on a drawing of this chart, and off it
jest.mock('@/components/charts/drawing/DrawingLayer', () => ({
  DrawingLayer: ({
    timeframe,
    externalTool,
    onSelectionChange,
    onAlertableChange,
    alertsPanelOpen,
    onAlertsPanelOpenChange,
  }: {
    timeframe: string;
    externalTool?: string | null;
    onSelectionChange?: (hasSelection: boolean) => void;
    onAlertableChange?: (alertable: boolean) => void;
    alertsPanelOpen?: boolean;
    onAlertsPanelOpenChange?: (open: boolean) => void;
  }) => (
    <div
      data-testid={`drawing-layer-${timeframe}`}
      data-tool={externalTool ?? ''}
      data-alerts-open={String(alertsPanelOpen === true)}
    >
      <button
        type="button"
        data-testid={`alertable-${timeframe}`}
        onClick={() => onAlertableChange?.(true)}
      />
      <button
        type="button"
        data-testid={`not-alertable-${timeframe}`}
        onClick={() => onAlertableChange?.(false)}
      />
      <button
        type="button"
        data-testid={`open-alerts-${timeframe}`}
        onClick={() => onAlertsPanelOpenChange?.(true)}
      />
      <button
        type="button"
        data-testid={`close-alerts-${timeframe}`}
        onClick={() => onAlertsPanelOpenChange?.(false)}
      />
      <button
        type="button"
        data-testid={`select-${timeframe}`}
        onClick={() => onSelectionChange?.(true)}
      />
      <button
        type="button"
        data-testid={`deselect-${timeframe}`}
        onClick={() => onSelectionChange?.(false)}
      />
    </div>
  ),
}));

jest.mock('@/components/charts/drawing/useFiredAlertMarkers', () => ({
  useFiredAlertMarkers: jest.fn(),
}));

// NOT stubbed to null here, unlike trading-chart.test.tsx: where the toggle
// renders is the point of this suite.
jest.mock('@/components/charts/mtf/MtfToggle', () => ({
  MtfToggle: ({ isPro }: { isPro: boolean }) => (
    <div data-testid="mtf-toggle" data-is-pro={String(isPro)} />
  ),
}));

const mockUseSession = jest.fn();
jest.mock('next-auth/react', () => ({
  useSession: () => mockUseSession(),
}));

import { onAddAlertRequest } from '@/components/charts/drawing/alertRequest';
import { onStyleEditRequest } from '@/components/charts/drawing/styleEditRequest';
import { useFiredAlertMarkers } from '@/components/charts/drawing/useFiredAlertMarkers';
import { MtfStackedCharts } from '@/components/charts/mtf-stacked-charts';
import {
  DEFAULT_SPLIT,
  FALLBACK_TOTAL_HEIGHT_PX,
  paneCanvasHeights,
} from '@/components/charts/mtf-split-layout';
import {
  fetchNothing,
  PresentationProvider,
} from '@/components/workspace/presentation-context';

describe('MtfStackedCharts', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    appliedChartHeights.length = 0;
    // Seeding skips LocaleProvider's real geo-IP fetch(), which otherwise
    // resolves after jsdom tears the window down and throws
    // "Cannot read properties of null (reading '_location')" — an error that
    // surfaces in whatever suite runs next, not this one
    // (LESSONS-LEARNED.md L40; same reason trading-chart.test.tsx seeds it).
    localStorage.setItem(
      LOCALE_STORAGE_KEY,
      JSON.stringify(defaultPreferences)
    );
    mockUseOhlcvFeed.mockReturnValue({
      data: null,
      isConnected: true,
      isLoading: false,
      error: null,
      source: 'db',
      lastUpdatedAt: null,
    } as ReturnType<typeof useOhlcvFeed>);
    mockUseSession.mockReturnValue({ data: { user: { tier: 'PRO' } } });
  });

  it('subscribes to both M5 and M15', () => {
    render(<MtfStackedCharts symbol="XAUUSD" />);

    const timeframes = mockUseOhlcvFeed.mock.calls.map((c) => c[1]);
    expect(timeframes).toContain('M5');
    expect(timeframes).toContain('M15');
    expect(mockUseOhlcvFeed.mock.calls.every((c) => c[0] === 'XAUUSD')).toBe(
      true
    );
  });

  it('renders the M15 panel above the M5 panel', () => {
    const { container } = render(<MtfStackedCharts symbol="XAUUSD" />);

    const text = container.textContent ?? '';
    const m15At = text.indexOf('XAUUSD · M15');
    const m5At = text.indexOf('XAUUSD · M5');

    expect(m15At).toBeGreaterThanOrEqual(0);
    expect(m5At).toBeGreaterThanOrEqual(0);
    expect(m15At).toBeLessThan(m5At);
  });

  it('does not duplicate the full chart header or footer', () => {
    render(<MtfStackedCharts symbol="XAUUSD" />);

    // The single-chart header renders an <h2>; stacked mode uses clean
    // frameless panels instead, so neither instance should contribute one.
    expect(screen.queryByRole('heading')).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Displaying live OHLCV candlestick data/i)
    ).not.toBeInTheDocument();
  });

  it('places the PRO overlay toggle on the top toolbar', () => {
    render(<MtfStackedCharts symbol="XAUUSD" />);

    const toggles = screen.getAllByTestId('mtf-toggle');
    expect(toggles).toHaveLength(1);
  });

  it('still renders both charts for a FREE user, with the toggle locked and notice card shown', () => {
    mockUseSession.mockReturnValue({ data: { user: { tier: 'FREE' } } });
    render(<MtfStackedCharts symbol="XAUUSD" />);

    const timeframes = mockUseOhlcvFeed.mock.calls.map((c) => c[1]);
    expect(timeframes).toContain('M5');
    expect(timeframes).toContain('M15');

    // The toggle is still shown — MtfToggle renders its own locked/upgrade
    // branch — but flagged non-PRO so it cannot enable the overlay.
    const toggle = screen.getByTestId('mtf-toggle');
    expect(toggle).toHaveAttribute('data-is-pro', 'false');

    // For a FREE user, the slim notice card is rendered on the lower chart
    const banner = screen.getByTestId('free-tier-tools-banner');
    expect(banner).toBeInTheDocument();
    expect(banner).toHaveTextContent(
      'Drawing and Indicator Tools are unavailable for FREE Tier'
    );
    const upgradeLink = screen.getByRole('link', {
      name: /Upgrade to PRO/i,
    });
    expect(upgradeLink).toHaveAttribute('href', '/pricing');
  });

  it('does not render the FREE tier notice card for PRO users', () => {
    render(<MtfStackedCharts symbol="XAUUSD" />);
    expect(
      screen.queryByTestId('free-tier-tools-banner')
    ).not.toBeInTheDocument();
  });

  it.each([
    ['PRO', true, 'HLINE'],
    ['FREE', false, ''],
  ])('arms a picked drawing tool for %s: %s', async (_tier, isPro, armed) => {
    render(<MtfStackedCharts symbol="XAUUSD" isPro={isPro} />);
    const layer = await screen.findByTestId('drawing-layer-M15');

    // a FREE user's button is named as locked
    fireEvent.click(screen.getByRole('button', { name: /^Horizontal Line/ }));

    expect(layer.getAttribute('data-tool')).toBe(armed);
  });

  // two charts share the screen: each button shares the one it sits on
  it.each([
    ['mtf-upper-container', 'M15'],
    ['mtf-lower-container', 'M5'],
  ])('shares from the button on %s the %s chart', async (testId, timeframe) => {
    mockUseOhlcvFeed.mockReturnValue({
      data: {
        symbol: 'XAUUSD',
        timeframe,
        ohlcv: [{ time: 1704067200, open: 1, high: 2, low: 0, close: 1 }],
        metadata: { timestamp: 1704067200, bars: 1 },
      },
      isConnected: true,
      isLoading: false,
      error: null,
      source: 'db',
      lastUpdatedAt: null,
    } as ReturnType<typeof useOhlcvFeed>);
    // jsdom encodes no picture and makes no address for one
    const toBlob = jest
      .spyOn(HTMLCanvasElement.prototype, 'toBlob')
      .mockImplementation((done) => done(new Blob(['png'])));
    URL.createObjectURL = () => 'blob:chart';
    URL.revokeObjectURL = () => {};

    render(<MtfStackedCharts symbol="XAUUSD" isPro={true} />);
    const pane = within(screen.getByTestId(testId));
    fireEvent.click(
      pane.getByRole('button', { name: `Share chart image (${timeframe})` })
    );

    expect(
      await screen.findByRole('img', { name: `XAUUSD ${timeframe}` })
    ).not.toBeNull();
    toBlob.mockRestore();
  });

  it.each(['mtf-upper-container', 'mtf-lower-container'])(
    'opens the chart picture menu from the blank part of %s',
    async (testId) => {
      render(<MtfStackedCharts symbol="XAUUSD" isPro={true} />);
      await screen.findByTestId('drawing-layer-M15');
      const pane = screen.getByTestId(testId);

      fireEvent.contextMenu(pane);

      expect(
        screen.getByRole('menuitem', { name: 'Share image to social media' })
      ).not.toBeNull();
    }
  );

  it('honours explicit timeframes', () => {
    render(
      <MtfStackedCharts
        symbol="XAUUSD"
        upperTimeframe="M1"
        lowerTimeframe="M5"
      />
    );

    const timeframes = mockUseOhlcvFeed.mock.calls.map((c) => c[1]);
    expect(timeframes).toContain('M1');
    expect(timeframes).toContain('M5');
  });
});

/**
 * The toolbar above the two charts. A PRO user edits the selected drawing from
 * it; a FREE user sees which tools PRO unlocks.
 */
describe('MtfStackedCharts drawing toolbar by tier', () => {
  const LOCKED = ': a PRO feature — upgrade to unlock';
  const DRAWING_BUTTONS = [
    'Horizontal Line',
    'Trendline',
    'Parallel Channel',
    'Fib Retracement',
    'Fib Extension',
    'Text',
    'Edit style',
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.setItem(
      LOCALE_STORAGE_KEY,
      JSON.stringify(defaultPreferences)
    );
    mockUseOhlcvFeed.mockReturnValue({
      data: null,
      isConnected: true,
      isLoading: false,
      error: null,
      source: 'db',
      lastUpdatedAt: null,
    } as ReturnType<typeof useOhlcvFeed>);
    mockUseSession.mockReturnValue({ data: { user: { tier: 'PRO' } } });
  });

  const editButton = () => screen.getByRole('button', { name: 'Edit style' });

  it.each(['M15', 'M5'])(
    'offers the style editor while a drawing of the %s chart is selected',
    async (timeframe) => {
      render(<MtfStackedCharts symbol="XAUUSD" />);
      await screen.findByTestId('drawing-layer-M15');
      const asked = jest.fn();
      const stop = onStyleEditRequest(asked);

      expect(editButton()).toBeDisabled();
      fireEvent.click(screen.getByTestId(`select-${timeframe}`));
      expect(editButton()).toBeEnabled();
      fireEvent.click(editButton());
      expect(asked).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByTestId(`deselect-${timeframe}`));
      expect(editButton()).toBeDisabled();
      stop();
    }
  );

  it('keeps the editor offered when the selection moves to the other chart', async () => {
    render(<MtfStackedCharts symbol="XAUUSD" />);
    await screen.findByTestId('drawing-layer-M15');

    fireEvent.click(screen.getByTestId('select-M15'));
    fireEvent.click(screen.getByTestId('select-M5'));
    fireEvent.click(screen.getByTestId('deselect-M15'));

    expect(editButton()).toBeEnabled();
  });

  it('shows a PRO user no locked tool', async () => {
    render(<MtfStackedCharts symbol="XAUUSD" />);
    await screen.findByTestId('drawing-layer-M15');

    expect(
      screen.queryByRole('button', { name: /a PRO feature/ })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByTestId('drawing-tools-pro-badge')
    ).not.toBeInTheDocument();
  });

  it('shows a FREE user every drawing tool as locked', async () => {
    render(<MtfStackedCharts symbol="XAUUSD" isPro={false} />);
    await screen.findByTestId('drawing-layer-M15');

    for (const name of DRAWING_BUTTONS) {
      const button = screen.getByRole('button', { name: `${name}${LOCKED}` });
      expect(button).toBeEnabled();
      expect(button).toHaveAttribute('title', `${name}${LOCKED}`);
    }
    expect(screen.getByTestId('drawing-tools-pro-badge')).toHaveTextContent(
      'PRO'
    );
  });

  it('sends a FREE press on a locked tool to the upgrade modal', async () => {
    const onOpenUpgradeModal = jest.fn();
    render(
      <MtfStackedCharts
        symbol="XAUUSD"
        isPro={false}
        onOpenUpgradeModal={onOpenUpgradeModal}
      />
    );
    const layer = await screen.findByTestId('drawing-layer-M15');

    for (const name of DRAWING_BUTTONS) {
      fireEvent.click(screen.getByRole('button', { name: `${name}${LOCKED}` }));
    }

    expect(onOpenUpgradeModal).toHaveBeenCalledTimes(DRAWING_BUTTONS.length);
    expect(layer.getAttribute('data-tool')).toBe('');
    expect(mockPush).not.toHaveBeenCalled();
  });

  it('sends a FREE press to the pricing page when there is no upgrade modal', async () => {
    render(<MtfStackedCharts symbol="XAUUSD" isPro={false} />);
    await screen.findByTestId('drawing-layer-M15');

    fireEvent.click(screen.getByRole('button', { name: `Trendline${LOCKED}` }));

    expect(mockPush).toHaveBeenCalledWith('/pricing');
  });

  it('keeps a FREE user from the editor even with a saved drawing selected', async () => {
    render(<MtfStackedCharts symbol="XAUUSD" isPro={false} />);
    await screen.findByTestId('drawing-layer-M15');
    const asked = jest.fn();
    const stop = onStyleEditRequest(asked);

    fireEvent.click(screen.getByTestId('select-M15'));
    fireEvent.click(
      screen.getByRole('button', { name: `Edit style${LOCKED}` })
    );

    expect(asked).not.toHaveBeenCalled();
    stop();
  });
});

/**
 * Line alerts, from the same toolbar. They stay hidden until they are switched
 * on: production has nothing that would fire them yet.
 */
describe('MtfStackedCharts line alert controls', () => {
  const FLAG = 'NEXT_PUBLIC_LINE_ALERTS_ENABLED';
  const flagBefore = process.env[FLAG];
  const LOCKED = ': a PRO feature — upgrade to unlock';

  beforeEach(() => {
    jest.clearAllMocks();
    process.env[FLAG] = 'true';
    localStorage.setItem(
      LOCALE_STORAGE_KEY,
      JSON.stringify(defaultPreferences)
    );
    mockUseOhlcvFeed.mockReturnValue({
      data: null,
      isConnected: true,
      isLoading: false,
      error: null,
      source: 'db',
      lastUpdatedAt: null,
    } as ReturnType<typeof useOhlcvFeed>);
    mockUseSession.mockReturnValue({ data: { user: { tier: 'PRO' } } });
  });

  afterEach(() => {
    if (flagBefore === undefined) delete process.env[FLAG];
    else process.env[FLAG] = flagBefore;
  });

  const addButton = () =>
    screen.getByRole('button', { name: 'Add price alert' });
  const listButton = () => screen.getByRole('button', { name: 'Alerts' });
  const listOpenIn = (timeframe: string) =>
    screen
      .getByTestId(`drawing-layer-${timeframe}`)
      .getAttribute('data-alerts-open');

  it.each([true, false])(
    'shows no alert control while they are switched off (PRO: %s)',
    async (isPro) => {
      delete process.env[FLAG];
      render(<MtfStackedCharts symbol="XAUUSD" isPro={isPro} />);
      await screen.findByTestId('drawing-layer-M15');

      expect(
        screen.queryByRole('button', { name: /^(Add price alert|Alerts)/ })
      ).not.toBeInTheDocument();
    }
  );

  it.each(['M15', 'M5'])(
    'asks for an alert only while an alertable drawing of %s is selected',
    async (timeframe) => {
      render(<MtfStackedCharts symbol="XAUUSD" />);
      await screen.findByTestId('drawing-layer-M15');
      const asked = jest.fn();
      const stop = onAddAlertRequest(asked);

      expect(addButton()).toBeDisabled();
      fireEvent.click(screen.getByTestId(`alertable-${timeframe}`));
      expect(addButton()).toBeEnabled();
      fireEvent.click(addButton());
      expect(asked).toHaveBeenCalledTimes(1);

      fireEvent.click(screen.getByTestId(`not-alertable-${timeframe}`));
      expect(addButton()).toBeDisabled();
      stop();
    }
  );

  it('shows and hides the alerts list of the active chart', async () => {
    render(<MtfStackedCharts symbol="XAUUSD" />);
    await screen.findByTestId('drawing-layer-M15');
    expect(listButton()).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(listButton());
    expect(listOpenIn('M15')).toBe('true');
    expect(listOpenIn('M5')).toBe('false');
    expect(listButton()).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(listButton());
    expect(listOpenIn('M15')).toBe('false');
    expect(listButton()).toHaveAttribute('aria-pressed', 'false');
  });

  it('moves the list to the chart last pressed', async () => {
    render(<MtfStackedCharts symbol="XAUUSD" />);
    await screen.findByTestId('drawing-layer-M15');
    fireEvent.click(listButton());

    fireEvent.pointerDown(screen.getByTestId('mtf-lower-container'));
    expect(listButton()).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(listButton());

    expect(listOpenIn('M5')).toBe('true');
    expect(listOpenIn('M15')).toBe('false');
  });

  it('follows a chart that opens or closes its own list', async () => {
    render(<MtfStackedCharts symbol="XAUUSD" />);
    await screen.findByTestId('drawing-layer-M15');

    // what a chart does once an alert of its own is created
    fireEvent.click(screen.getByTestId('open-alerts-M5'));
    expect(listOpenIn('M5')).toBe('true');

    // the other chart closing what it does not show changes nothing
    fireEvent.click(screen.getByTestId('close-alerts-M15'));
    expect(listOpenIn('M5')).toBe('true');

    fireEvent.click(screen.getByTestId('close-alerts-M5'));
    expect(listOpenIn('M5')).toBe('false');
  });

  it('locks both controls for a FREE user', async () => {
    const onOpenUpgradeModal = jest.fn();
    render(
      <MtfStackedCharts
        symbol="XAUUSD"
        isPro={false}
        onOpenUpgradeModal={onOpenUpgradeModal}
      />
    );
    await screen.findByTestId('drawing-layer-M15');
    const asked = jest.fn();
    const stop = onAddAlertRequest(asked);
    // even with a saved drawing selected
    fireEvent.click(screen.getByTestId('alertable-M15'));

    for (const name of ['Add price alert', 'Alerts']) {
      const button = screen.getByRole('button', { name: `${name}${LOCKED}` });
      expect(button).toBeEnabled();
      fireEvent.click(button);
    }

    expect(onOpenUpgradeModal).toHaveBeenCalledTimes(2);
    expect(asked).not.toHaveBeenCalled();
    expect(listOpenIn('M15')).toBe('false');
    stop();
  });

  it('offers neither on the ad route, where nothing is saved', async () => {
    render(
      <PresentationProvider value={{ fetchMarket: fetchNothing }}>
        <MtfStackedCharts symbol="XAUUSD" isPro={true} />
      </PresentationProvider>
    );
    await screen.findByTestId('drawing-layer-M15');

    expect(
      screen.queryByRole('button', { name: /^(Add price alert|Alerts)/ })
    ).not.toBeInTheDocument();
  });
});

/**
 * The divider. Before this the two charts sat in a fixed 50/50 flex column
 * and the band between them was inert, unlike the seed prototype's own
 * drag-resizable one — so these tests are about it being genuinely live:
 * present, between the right two charts, moving when driven, and — the one
 * that matters — carrying both canvases with it. A divider that moves while
 * the charts keep their mount-time height is the failure this guards, the
 * same class as the workspace panels' own collapse-without-resize bug.
 */
describe('MtfStackedCharts divider', () => {
  const dividerOf = (container: HTMLElement): HTMLElement => {
    const divider = container.querySelector<HTMLElement>('[role="separator"]');
    if (!divider) throw new Error('no divider rendered');
    return divider;
  };

  const growthOf = (container: HTMLElement, panelId: string): number =>
    Number(
      container.querySelector<HTMLElement>(`[data-panel-id="${panelId}"]`)
        ?.style.flexGrow
    );

  it('stacks the two charts in a vertical group', () => {
    const { container } = render(<MtfStackedCharts symbol="XAUUSD" />);

    expect(
      container
        .querySelector('[data-panel-group]')
        ?.getAttribute('data-panel-group-direction')
    ).toBe('vertical');
  });

  it('puts a labelled divider between the upper and lower charts', () => {
    const { container } = render(<MtfStackedCharts symbol="XAUUSD" />);

    const divider = dividerOf(container);
    expect(divider).toHaveAccessibleName(
      'Drag to resize the upper and lower charts'
    );

    const order = Array.from(
      container.querySelectorAll('[data-panel-id], [role="separator"]')
    );
    expect(order.map((el) => el.getAttribute('data-panel-id'))).toEqual([
      'mtf-upper',
      null,
      'mtf-lower',
    ]);
  });

  it('starts at an even split', () => {
    const { container } = render(<MtfStackedCharts symbol="XAUUSD" />);

    expect(growthOf(container, 'mtf-upper')).toBe(50);
    expect(growthOf(container, 'mtf-lower')).toBe(50);
  });

  it('moves the split when the divider is driven', () => {
    const { container } = render(<MtfStackedCharts symbol="XAUUSD" />);

    fireEvent.keyDown(dividerOf(container), { key: 'ArrowDown' });

    expect(growthOf(container, 'mtf-upper')).toBeGreaterThan(50);
    expect(growthOf(container, 'mtf-lower')).toBeLessThan(50);
    expect(
      growthOf(container, 'mtf-upper') + growthOf(container, 'mtf-lower')
    ).toBeCloseTo(100);
  });

  it('resizes both canvases to follow the divider', () => {
    const { container } = render(<MtfStackedCharts symbol="XAUUSD" />);
    const before = paneCanvasHeights(FALLBACK_TOTAL_HEIGHT_PX, DEFAULT_SPLIT);
    appliedChartHeights.length = 0;

    fireEvent.keyDown(dividerOf(container), { key: 'ArrowDown' });

    const expected = paneCanvasHeights(FALLBACK_TOTAL_HEIGHT_PX, [
      growthOf(container, 'mtf-upper'),
      growthOf(container, 'mtf-lower'),
    ]);
    expect(expected[0]).toBeGreaterThan(before[0]);
    expect(expected[1]).toBeLessThan(before[1]);
    expect(appliedChartHeights).toEqual(expect.arrayContaining(expected));
  });

  it('keeps both charts mounted and subscribed across a resize', () => {
    const { container } = render(<MtfStackedCharts symbol="XAUUSD" />);

    fireEvent.keyDown(dividerOf(container), { key: 'ArrowDown' });

    const text = container.textContent ?? '';
    expect(text).toContain('XAUUSD · M5');
    expect(text).toContain('XAUUSD · M15');
    expect(screen.getAllByTestId('mtf-toggle')).toHaveLength(1);
  });

  it('renders thin rectangular borders on both chart panels and reacts to click', () => {
    const { getByTestId } = render(<MtfStackedCharts symbol="XAUUSD" />);

    const upperBox = getByTestId('mtf-upper-container');
    const lowerBox = getByTestId('mtf-lower-container');

    expect(upperBox.className).toContain('border');
    expect(lowerBox.className).toContain('border');

    // Clicking lower box activates it and displays thick orange border
    fireEvent.pointerDown(lowerBox);
    expect(lowerBox.className).toContain('border-amber-500');
  });
});

describe('MtfStackedCharts indicators and Padlock TF sync', () => {
  it('renders all 5 indicator toggle buttons', () => {
    render(<MtfStackedCharts symbol="XAUUSD" />);

    const edt = screen.getByRole('button', {
      name: /Equal Distance Trendline/i,
    });
    const usp = screen.getByRole('button', {
      name: 'USP : Ultra Smooth Price',
    });
    const ft = screen.getByRole('button', { name: /Fractal/i });
    const sr = screen.getByRole('button', { name: /Support and Resistance/i });
    const zz = screen.getByRole('button', { name: /Zigzag/i });

    expect(edt).toBeInTheDocument();
    expect(usp).toHaveTextContent('USP');
    expect(ft).toBeInTheDocument();
    expect(sr).toBeInTheDocument();
    expect(zz).toBeInTheDocument();
    // The former name of the second button must not come back anywhere.
    expect(
      screen.queryByRole('button', { name: /SSA|Singular Spectrum/ })
    ).not.toBeInTheDocument();

    expect(edt).toHaveAttribute('aria-pressed', 'false');
    expect(usp).toHaveAttribute('aria-pressed', 'false');
  });

  it('allows multi-selecting and unselecting indicators simultaneously', () => {
    render(<MtfStackedCharts symbol="XAUUSD" />);

    const edt = screen.getByRole('button', {
      name: /Equal Distance Trendline/i,
    });
    const usp = screen.getByRole('button', {
      name: 'USP : Ultra Smooth Price',
    });

    // Select EDT
    fireEvent.click(edt);
    expect(edt).toHaveAttribute('aria-pressed', 'true');
    expect(usp).toHaveAttribute('aria-pressed', 'false');

    // Select USP as well (multi-select)
    fireEvent.click(usp);
    expect(edt).toHaveAttribute('aria-pressed', 'true');
    expect(usp).toHaveAttribute('aria-pressed', 'true');

    // Unselect EDT
    fireEvent.click(edt);
    expect(edt).toHaveAttribute('aria-pressed', 'false');
    expect(usp).toHaveAttribute('aria-pressed', 'true');
  });

  it('renders Padlock TF button and toggles sync state', () => {
    render(<MtfStackedCharts symbol="XAUUSD" />);

    const padlockBtn = screen.getByRole('button', {
      name: 'Toggle Timeframe Timeline Sync',
    });
    expect(padlockBtn).toBeInTheDocument();
    expect(padlockBtn).toHaveAttribute('aria-pressed', 'false');

    // Click to lock (enable sync)
    fireEvent.click(padlockBtn);
    expect(padlockBtn).toHaveAttribute('aria-pressed', 'true');

    // Click to unlock (disable sync)
    fireEvent.click(padlockBtn);
    expect(padlockBtn).toHaveAttribute('aria-pressed', 'false');
  });

  it('renders localized instant prompt buttons for PRO and triggers onAskAi', () => {
    const handleAskAi = jest.fn();
    render(
      <MtfStackedCharts symbol="XAUUSD" isPro={true} onAskAi={handleAskAi} />
    );

    const promptButtons = screen.getAllByTitle('Instant prompt to AI chat');
    expect(promptButtons).toHaveLength(2);

    // Click upper prompt button (M15)
    fireEvent.click(promptButtons[0]);
    expect(handleAskAi).toHaveBeenCalledWith(
      'Analyse XAUUSD M15 market context and structure.'
    );

    // Click lower prompt button (M5)
    fireEvent.click(promptButtons[1]);
    expect(handleAskAi).toHaveBeenCalledWith(
      'Analyse XAUUSD M5 market context and structure.'
    );
  });

  it('does not render instant prompt buttons for FREE tier users', () => {
    const handleAskAi = jest.fn();
    render(
      <MtfStackedCharts symbol="XAUUSD" isPro={false} onAskAi={handleAskAi} />
    );

    expect(
      screen.queryByTitle('Instant prompt to AI chat')
    ).not.toBeInTheDocument();
  });
});

/**
 * The sidebar's Zoom menu: `H1 - M15` and `H4 - H1` take away the drawing
 * toolbar, the M5 Overlay button and the Market Context badges, for both
 * tiers, and name the profile and the panes instead.
 */
describe('MtfStackedCharts view-only timeframe profiles', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.setItem(
      LOCALE_STORAGE_KEY,
      JSON.stringify(defaultPreferences)
    );
    mockUseOhlcvFeed.mockReturnValue({
      data: null,
      isConnected: true,
      isLoading: false,
      error: null,
      source: 'db',
      lastUpdatedAt: null,
    } as ReturnType<typeof useOhlcvFeed>);
    mockUseSession.mockReturnValue({ data: { user: { tier: 'PRO' } } });
  });

  const zoomedOut = [
    ['H1', 'M15'],
    ['H4', 'H1'],
  ] as const;

  const renderPair = (upper: string, lower: string, isPro = true) =>
    render(
      <MtfStackedCharts
        symbol="XAUUSD"
        upperTimeframe={upper}
        lowerTimeframe={lower}
        isPro={isPro}
        instantPromptsEnabled
        onOpenUpgradeModal={jest.fn()}
      />
    );

  it.each(zoomedOut)('names the %s - %s profile', (upper, lower) => {
    renderPair(upper, lower);

    expect(screen.getByTestId('tf-profile-label')).toHaveTextContent(
      `TF Profile : ${upper} - ${lower}`
    );
  });

  it.each(zoomedOut)(
    'labels the %s and %s panes without a Market Context badge',
    (upper, lower) => {
      renderPair(upper, lower);

      for (const timeframe of [upper, lower]) {
        expect(
          screen.getByTestId(`chart-pane-label-${timeframe.toLowerCase()}`)
        ).toHaveTextContent(`XAUUSD ${timeframe} (View-Only)`);
      }
      expect(screen.queryByText('Market Context')).not.toBeInTheDocument();
    }
  );

  const everyProfile = [['M15', 'M5'], ...zoomedOut] as const;
  const watermarkOf = (pane: 'upper' | 'lower'): Element | null =>
    screen
      .getByTestId(`mtf-${pane}-container`)
      .querySelector('[data-slot="chart-watermark"]');

  it.each(everyProfile)(
    'keeps the watermark on both FREE panes of %s - %s',
    (upper, lower) => {
      mockUseSession.mockReturnValue({ data: { user: { tier: 'FREE' } } });
      renderPair(upper, lower, false);

      expect(watermarkOf('upper')).toHaveTextContent(
        `DavinTradeXAUUSD ${upper}`
      );
      expect(watermarkOf('lower')).toHaveTextContent(
        `DavinTradeXAUUSD ${lower}`
      );
    }
  );

  it.each(everyProfile)(
    'puts no watermark on the PRO panes of %s - %s',
    (upper, lower) => {
      renderPair(upper, lower);

      expect(watermarkOf('upper')).toBeNull();
      expect(watermarkOf('lower')).toBeNull();
    }
  );

  it.each(zoomedOut)(
    'offers no drawing, line-alert or overlay tool on %s - %s',
    (upper, lower) => {
      renderPair(upper, lower);

      for (const name of ['Select / cursor', 'Trendline', 'Delete selected']) {
        expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
      }
      expect(screen.queryByTestId('mtf-toggle')).not.toBeInTheDocument();
      // no drawing layer, so nothing is asked of /api/drawings
      expect(screen.queryByTestId(/^drawing-layer-/)).not.toBeInTheDocument();
      const markers = useFiredAlertMarkers as jest.Mock;
      expect(markers).toHaveBeenCalled();
      expect(markers.mock.calls.every((call) => call[0] === null)).toBe(true);
    }
  );

  it.each(zoomedOut)(
    'keeps the indicators, the price modes and the Padlock TF on %s - %s',
    (upper, lower) => {
      renderPair(upper, lower);

      expect(
        screen.getByRole('button', { name: 'USP : Ultra Smooth Price' })
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Price Candle Mode' })
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: 'Toggle Timeframe Timeline Sync' })
      ).toHaveAttribute(
        'title',
        `Sync Timeline (${upper} & ${lower}) - Click to lock`
      );
    }
  );

  it('shows no FREE tools banner where neither tier has the tools', () => {
    mockUseSession.mockReturnValue({ data: { user: { tier: 'FREE' } } });
    renderPair('H1', 'M15', false);

    expect(
      screen.queryByTestId('free-tier-tools-banner')
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('chart-pane-label-m15')).toBeInTheDocument();
  });

  it('asks each pane for its own number of bars', () => {
    render(
      <MtfStackedCharts
        symbol="XAUUSD"
        upperTimeframe="H1"
        lowerTimeframe="M15"
        upperBarLimit={180}
        lowerBarLimit={720}
      />
    );

    expect(mockUseOhlcvFeed).toHaveBeenCalledWith('XAUUSD', 'H1', 180);
    expect(mockUseOhlcvFeed).toHaveBeenCalledWith('XAUUSD', 'M15', 720);
  });

  it('brings every tool back on M15 - M5', () => {
    const { rerender } = renderPair('H1', 'M15');

    rerender(<MtfStackedCharts symbol="XAUUSD" isPro />);

    expect(screen.queryByTestId('tf-profile-label')).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Trendline' })
    ).toBeInTheDocument();
    expect(screen.getByTestId('mtf-toggle')).toBeInTheDocument();
    expect(screen.getByTestId('drawing-layer-M15')).toBeInTheDocument();
    expect(screen.getByTestId('drawing-layer-M5')).toBeInTheDocument();
    expect(screen.getAllByTitle('Instant prompt to AI chat')).toHaveLength(2);
  });
});

describe('MtfStackedCharts upper-only layout (the mobile ad route)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    localStorage.setItem(
      LOCALE_STORAGE_KEY,
      JSON.stringify(defaultPreferences)
    );
    mockUseOhlcvFeed.mockReturnValue({
      data: null,
      isConnected: true,
      isLoading: false,
      error: null,
      source: 'db',
      lastUpdatedAt: null,
    } as ReturnType<typeof useOhlcvFeed>);
    mockUseSession.mockReturnValue({ data: { user: { tier: 'PRO' } } });
  });

  it('draws the M15 pane alone, with no M5 pane and no divider', () => {
    render(<MtfStackedCharts symbol="XAUUSD" isPro layout="upper-only" />);

    expect(screen.getByTestId('mtf-upper-container')).toBeInTheDocument();
    expect(screen.queryByTestId('mtf-lower-container')).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText('Drag to resize the upper and lower charts')
    ).not.toBeInTheDocument();
    const timeframes = mockUseOhlcvFeed.mock.calls.map((c) => c[1]);
    expect(timeframes).toContain('M15');
    expect(timeframes).not.toContain('M5');
  });

  it('keeps the toolbar and gives the single canvas the whole box', () => {
    render(<MtfStackedCharts symbol="XAUUSD" isPro layout="upper-only" />);

    expect(screen.getByTestId('mtf-toggle')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Trendline' })
    ).toBeInTheDocument();
    expect(screen.getByTestId('drawing-layer-M15')).toBeInTheDocument();
  });

  it('renders a leading control and keeps the end corner free when asked', () => {
    render(
      <MtfStackedCharts
        symbol="XAUUSD"
        isPro
        layout="upper-only"
        reserveTopEndInset
        topBarLeading={<button type="button">leading</button>}
      />
    );

    expect(screen.getByText('leading')).toBeInTheDocument();
    expect(screen.getByTestId('mtf-top-end-inset')).toHaveAttribute(
      'aria-hidden',
      'true'
    );
  });

  it('changes nothing for the default stacked layout', () => {
    render(<MtfStackedCharts symbol="XAUUSD" isPro />);

    expect(screen.getByTestId('mtf-lower-container')).toBeInTheDocument();
    expect(screen.queryByTestId('mtf-top-end-inset')).not.toBeInTheDocument();
  });
});
