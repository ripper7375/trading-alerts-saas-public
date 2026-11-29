/**
 * useMtfOverlay — the PRO multi-timeframe channel overlay following the
 * active-indicator setting (build step 2 part 6; rule 6, ADR-010).
 *
 * The hook sends no variant, titles the lines with the indicator the route
 * answers with, and looks again shortly after every slot boundary so a setting
 * that takes effect at slot T is on screen from the first refresh after the cycle
 * at T is ready, with no page reload. The route's answers here are what the route
 * produces (see market-data-channel-active-indicator.test.ts, which runs the route
 * against the gateway's contract fixtures).
 */

import { act, renderHook } from '@testing-library/react';
import type { IChartApi, ISeriesApi, UTCTimestamp } from 'lightweight-charts';

import {
  REFRESH_AFTER_SLOT_MS,
  msUntilNextCycleCheck,
  useMtfOverlay,
} from '@/components/charts/mtf/useMtfOverlay';
import { updateHoldingView } from '@/lib/charts/hold-chart-view';

import {
  loadRealLibrary,
  type Library,
} from '../../helpers/real-lightweight-charts';

jest.mock('lightweight-charts', () => ({
  __esModule: true,
  LineSeries: 'Line',
  LineStyle: { Solid: 0, Dashed: 2 },
}));

const SLOT_MS = 5 * 60 * 1000;
const SLOT0 = 1789560000 * 1000; // a slot boundary (a multiple of five minutes)

interface FakeSeries {
  options: { title: string; color: string; lineStyle: number };
  setData: jest.Mock;
}

function makeChart() {
  const created: FakeSeries[] = [];
  const removed: FakeSeries[] = [];
  const chart = {
    addSeries: jest.fn((_type: unknown, options: FakeSeries['options']) => {
      const series: FakeSeries = { options, setData: jest.fn() };
      created.push(series);
      return series;
    }),
    removeSeries: jest.fn((series: FakeSeries) => {
      removed.push(series);
    }),
    // A view at the newest point: nothing to hold. The real library is used
    // for that, at the end of this file.
    timeScale: () => ({ scrollPosition: () => 0 }),
  };
  return { chart: chart as unknown as IChartApi, created, removed, raw: chart };
}

const POINTS = [
  { time: 100, upper: 12, mid: 11, lower: 10 },
  { time: 200, upper: 13, mid: null, lower: 11 },
];

const mockFetch = jest.fn();
function answers(
  variant: string | undefined,
  points = POINTS,
  init: {
    ok?: boolean;
    success?: boolean;
    message?: string;
    error?: string;
  } = {}
) {
  mockFetch.mockResolvedValueOnce({
    ok: init.ok ?? true,
    json: async () => ({
      success: init.success ?? true,
      variant,
      points,
      message: init.message,
      error: init.error,
    }),
  });
}

async function advance(ms: number) {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

beforeEach(() => {
  jest.useFakeTimers({ now: SLOT0 + 10_000 }); // ten seconds past a slot
  mockFetch.mockReset();
  global.fetch = mockFetch as unknown as typeof fetch;
});
afterEach(() => {
  jest.useRealTimers();
});

describe('msUntilNextCycleCheck: the next 90 seconds past a slot boundary, strictly in the future', () => {
  it.each([
    [0, 90_000],
    [1_000, 89_000],
    [89_000, 1_000],
    [89_999, 1],
    [90_000, SLOT_MS], // exactly on it: the next one, never "now"
    [90_001, SLOT_MS - 1],
    [150_000, SLOT_MS - 60_000],
    [299_999, 90_001],
  ])('%i ms into a slot: wait %i ms', (offset, expected) => {
    expect(msUntilNextCycleCheck(SLOT0 + offset)).toBe(expected);
    expect(msUntilNextCycleCheck(SLOT0 + 7 * SLOT_MS + offset)).toBe(expected);
  });

  it('is always positive and never longer than one slot', () => {
    for (let offset = 0; offset < SLOT_MS; offset += 997) {
      const wait = msUntilNextCycleCheck(SLOT0 + offset);
      expect(wait).toBeGreaterThan(0);
      expect(wait).toBeLessThanOrEqual(SLOT_MS);
    }
  });

  it('the offset is about the time a cycle takes to become ready (ADR-012: two minutes at most)', () => {
    expect(REFRESH_AFTER_SLOT_MS).toBe(90_000);
    expect(REFRESH_AFTER_SLOT_MS).toBeLessThan(2 * 60 * 1000);
  });
});

describe('the first draw', () => {
  it('asks for the channel without choosing an indicator, and draws three lines titled with the one the route chose', async () => {
    const { chart, created } = makeChart();
    answers('best_fit_a');
    const { result } = renderHook(() =>
      useMtfOverlay(chart, true, { symbol: 'XAUUSD', sourceTimeframe: 'M5' })
    );
    expect(result.current.isLoading).toBe(true);
    await advance(0);

    expect(mockFetch).toHaveBeenCalledTimes(1);
    // 900 M5 points: the 75 hours the M15 chart's 300 candles cover.
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/market-data/channel?symbol=XAUUSD&timeframe=M5&limit=900'
    );
    expect(created.map((s) => s.options.title)).toEqual([
      'M5 upper (best_fit_a)',
      'M5 base (best_fit_a)',
      'M5 lower (best_fit_a)',
    ]);
    expect(created.map((s) => s.options.lineStyle)).toEqual([0, 2, 0]); // the base line dashed
    expect(result.current).toEqual({
      isLoading: false,
      error: null,
      isShown: true,
    });
  });

  it('feeds each line its own values and leaves out the points that have none', async () => {
    const { chart, created } = makeChart();
    answers('cherry_a');
    renderHook(() =>
      useMtfOverlay(chart, true, { symbol: 'XAUUSD', sourceTimeframe: 'M5' })
    );
    await advance(0);
    expect(created[0].setData).toHaveBeenCalledWith([
      { time: 100, value: 12 },
      { time: 200, value: 13 },
    ]);
    expect(created[1].setData).toHaveBeenCalledWith([{ time: 100, value: 11 }]); // 200 has no mid
    expect(created[2].setData).toHaveBeenCalledWith([
      { time: 100, value: 10 },
      { time: 200, value: 11 },
    ]);
  });

  it('a pinned variant is sent, for callers that must not follow the setting', async () => {
    const { chart } = makeChart();
    answers('non_b');
    renderHook(() =>
      useMtfOverlay(chart, true, {
        symbol: 'XAUUSD',
        sourceTimeframe: 'M5',
        variant: 'non_b',
      })
    );
    await advance(0);
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/market-data/channel?symbol=XAUUSD&timeframe=M5&limit=900&variant=non_b'
    );
  });

  it("asks for as many points as the candle feed asks bars of the source's timeframe", async () => {
    const { chart } = makeChart();
    answers('best_fit_a');
    renderHook(() =>
      useMtfOverlay(chart, true, { symbol: 'XAUUSD', sourceTimeframe: 'M15' })
    );
    await advance(0);
    expect(mockFetch).toHaveBeenCalledWith(
      '/api/market-data/channel?symbol=XAUUSD&timeframe=M15&limit=300'
    );
  });

  it('a route that does not say which indicator (the flag is off) falls back to the pin, or to an empty title', async () => {
    const { chart, created } = makeChart();
    answers(undefined);
    renderHook(() =>
      useMtfOverlay(chart, true, {
        symbol: 'XAUUSD',
        sourceTimeframe: 'M5',
        variant: 'cherry_b',
      })
    );
    await advance(0);
    expect(created[0].options.title).toBe('M5 upper (cherry_b)');
  });

  it('is inert while disabled and while there is no chart: nothing is fetched', async () => {
    const { chart } = makeChart();
    renderHook(() =>
      useMtfOverlay(chart, false, { symbol: 'XAUUSD', sourceTimeframe: 'M5' })
    );
    renderHook(() =>
      useMtfOverlay(null, true, { symbol: 'XAUUSD', sourceTimeframe: 'M5' })
    );
    await advance(SLOT_MS * 3);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('a route error is shown, with no lines, and the overlay tries again at the next cycle', async () => {
    const { chart, created } = makeChart();
    answers(undefined, undefined, {
      ok: false,
      success: false,
      message: 'Active indicator unavailable',
    });
    const { result } = renderHook(() =>
      useMtfOverlay(chart, true, { symbol: 'XAUUSD', sourceTimeframe: 'M5' })
    );
    await advance(0);
    expect(result.current).toEqual({
      isLoading: false,
      error: 'Active indicator unavailable',
      isShown: false,
    });
    expect(created).toHaveLength(0);

    answers('best_fit_a');
    await advance(80_000); // 10 s + 80 s = 90 s past the slot
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(created).toHaveLength(3);
    expect(result.current.error).toBeNull();
  });

  it('a network failure is reported and does not stop the refreshing', async () => {
    const { chart } = makeChart();
    mockFetch.mockRejectedValueOnce(new Error('offline'));
    const { result } = renderHook(() =>
      useMtfOverlay(chart, true, { symbol: 'XAUUSD', sourceTimeframe: 'M5' })
    );
    await advance(0);
    expect(result.current.error).toBe('Network error loading MTF channel');
    answers('best_fit_a');
    await advance(80_000);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(result.current.error).toBeNull();
  });
});

describe('whether the lines are on screen (the chart makes room for them)', () => {
  it('not before they are drawn, and not once it is switched off', async () => {
    const { chart } = makeChart();
    answers('best_fit_a');
    const { result, rerender } = renderHook(
      ({ enabled }) =>
        useMtfOverlay(chart, enabled, {
          symbol: 'XAUUSD',
          sourceTimeframe: 'M5',
        }),
      { initialProps: { enabled: true } }
    );
    expect(result.current.isShown).toBe(false);
    await advance(0);
    expect(result.current.isShown).toBe(true);

    rerender({ enabled: false });
    expect(result.current.isShown).toBe(false);
  });

  it('not when the answer has no points', async () => {
    const { chart } = makeChart();
    answers('best_fit_a', []);
    const { result } = renderHook(() =>
      useMtfOverlay(chart, true, { symbol: 'XAUUSD', sourceTimeframe: 'M5' })
    );
    await advance(0);
    expect(result.current.isShown).toBe(false);
  });
});

describe('staying current: the overlay looks again 90 seconds after each slot', () => {
  it('not before the cycle can be ready, then once per slot', async () => {
    const { chart } = makeChart();
    answers('best_fit_a');
    answers('best_fit_a');
    answers('best_fit_a');
    renderHook(() =>
      useMtfOverlay(chart, true, { symbol: 'XAUUSD', sourceTimeframe: 'M5' })
    );
    await advance(0);
    expect(mockFetch).toHaveBeenCalledTimes(1); // mounted ten seconds past the slot

    await advance(79_999);
    expect(mockFetch).toHaveBeenCalledTimes(1); // 89.999 s past the slot: not yet
    await advance(1);
    expect(mockFetch).toHaveBeenCalledTimes(2); // 90 s past the slot

    await advance(SLOT_MS - 1);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    await advance(1);
    expect(mockFetch).toHaveBeenCalledTimes(3); // 90 s past the next slot
  });

  it('the same indicator: the three lines are updated in place with the new bars, nothing is drawn again', async () => {
    const { chart, created, removed, raw } = makeChart();
    answers('best_fit_a');
    renderHook(() =>
      useMtfOverlay(chart, true, { symbol: 'XAUUSD', sourceTimeframe: 'M5' })
    );
    await advance(0);
    const [upper] = created;
    const newer = [...POINTS, { time: 300, upper: 14, mid: 13, lower: 12 }];

    answers('best_fit_a', newer);
    await advance(80_000);

    expect(raw.addSeries).toHaveBeenCalledTimes(3); // no new lines
    expect(removed).toHaveLength(0);
    expect(upper.setData).toHaveBeenLastCalledWith([
      { time: 100, value: 12 },
      { time: 200, value: 13 },
      { time: 300, value: 14 },
    ]);
  });

  it('the active indicator changed at T: the first refresh after the cycle at T replaces the lines and retitles them', async () => {
    const { chart, created, removed } = makeChart();
    answers('best_fit_a'); // the cycle before T
    renderHook(() =>
      useMtfOverlay(chart, true, { symbol: 'XAUUSD', sourceTimeframe: 'M5' })
    );
    await advance(0);
    const before = [...created];
    expect(before.map((s) => s.options.title)).toEqual([
      'M5 upper (best_fit_a)',
      'M5 base (best_fit_a)',
      'M5 lower (best_fit_a)',
    ]);

    answers('cherry_a'); // the cycle at T is ready: the route resolves the new setting
    await advance(80_000);

    expect(removed).toEqual(before);
    const after = created.slice(3);
    expect(after.map((s) => s.options.title)).toEqual([
      'M5 upper (cherry_a)',
      'M5 base (cherry_a)',
      'M5 lower (cherry_a)',
    ]);
  });

  it('until then it does not move: a refresh that still answers the old indicator changes nothing on screen', async () => {
    const { chart, created, removed } = makeChart();
    answers('best_fit_a');
    answers('best_fit_a');
    renderHook(() =>
      useMtfOverlay(chart, true, { symbol: 'XAUUSD', sourceTimeframe: 'M5' })
    );
    await advance(0);
    await advance(80_000);
    expect(created).toHaveLength(3);
    expect(removed).toHaveLength(0);
  });

  it('a refresh that fails keeps the lines on screen, shows the error, and recovers on the next one', async () => {
    const { chart, created, removed } = makeChart();
    answers('best_fit_a');
    const { result } = renderHook(() =>
      useMtfOverlay(chart, true, { symbol: 'XAUUSD', sourceTimeframe: 'M5' })
    );
    await advance(0);

    answers(undefined, undefined, {
      ok: false,
      success: false,
      error: 'Failed to fetch channel data',
    });
    await advance(80_000);
    expect(result.current.error).toBe('Failed to fetch channel data');
    expect(result.current.isShown).toBe(true);
    expect(removed).toHaveLength(0); // still on screen
    expect(created).toHaveLength(3);

    answers('best_fit_a');
    await advance(SLOT_MS);
    expect(result.current.error).toBeNull();
  });

  it('leaving (disabled or unmounted) removes the lines and stops the refreshing', async () => {
    const { chart, created, removed } = makeChart();
    answers('best_fit_a');
    const { rerender, unmount } = renderHook(
      ({ enabled }) =>
        useMtfOverlay(chart, enabled, {
          symbol: 'XAUUSD',
          sourceTimeframe: 'M5',
        }),
      { initialProps: { enabled: true } }
    );
    await advance(0);

    rerender({ enabled: false });
    expect(removed).toEqual(created);
    await advance(SLOT_MS * 3);
    expect(mockFetch).toHaveBeenCalledTimes(1);

    answers('best_fit_a');
    rerender({ enabled: true });
    await advance(0);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    unmount();
    await advance(SLOT_MS * 3);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('an answer that arrives after the overlay was switched off is dropped', async () => {
    const { chart, created } = makeChart();
    let release: (v: unknown) => void = () => undefined;
    mockFetch.mockReturnValueOnce(
      new Promise((resolve) => (release = resolve))
    );
    const { rerender } = renderHook(
      ({ enabled }) =>
        useMtfOverlay(chart, enabled, {
          symbol: 'XAUUSD',
          sourceTimeframe: 'M5',
        }),
      { initialProps: { enabled: true } }
    );
    rerender({ enabled: false });
    await act(async () => {
      release({
        ok: true,
        json: async () => ({
          success: true,
          variant: 'best_fit_a',
          points: POINTS,
        }),
      });
    });
    expect(created).toHaveLength(0);
  });
});

// F3: a refresh must not move a view scrolled back in history. Run on the REAL
// library: it renumbers its slots at every setData but applies a written range
// only on the next frame, which a hand-made chart would have to take on trust.
describe('a refresh and a view scrolled back in history (real chart)', () => {
  const M5 = 5 * 60;
  const M15 = 15 * 60;
  const CANDLES = 100;
  /** Open of the oldest candle and of the oldest channel point. */
  const START = 1789516800;
  /** Long enough for a few frames, far short of the next refresh. */
  const PAINT_MS = 100;

  let library: Library;
  let chart: IChartApi;
  /** The chart as the app hands it to both feeds: one object for the two. */
  let host: IChartApi;
  let candles: ISeriesApi<'Candlestick'>;

  beforeAll(() => {
    library = loadRealLibrary();
  });

  /** `slid` M15 candles on: the windows have moved that far. */
  const candleData = (slid: number) =>
    Array.from({ length: CANDLES }, (_, i) => ({
      time: (START + (slid + i) * M15) as UTCTimestamp,
      open: 100,
      high: 101,
      low: 99,
      close: 100,
    }));
  /** How many of the newest candles the M5 channel runs under. */
  let covered = CANDLES;
  /** The M5 channel under them, three points a candle. */
  const channel = (slid: number) =>
    Array.from({ length: covered * 3 }, (_, i) => ({
      time: START + (slid + CANDLES - covered) * M15 + i * M5,
      upper: 101,
      mid: 100,
      lower: 99,
    }));

  const answerWith = (points: ReturnType<typeof channel>, variant: string) => ({
    ok: true,
    json: async () => ({ success: true, variant, points }),
  });

  async function renderOverlaidChart() {
    const container = document.createElement('div');
    document.body.appendChild(container);
    chart = library.createChart(container, { width: 800, height: 300 });
    candles = chart.addSeries(library.CandlestickSeries);
    candles.setData(candleData(0));
    // The hook names the series type of the mocked module; give the real one.
    host = {
      addSeries: (_type: unknown, options: object) =>
        chart.addSeries(library.LineSeries, options),
      removeSeries: (series: ISeriesApi<'Line'>) => chart.removeSeries(series),
      timeScale: () => chart.timeScale(),
    } as unknown as IChartApi;
    answers('best_fit_a', channel(0));
    renderHook(() =>
      useMtfOverlay(host, true, { symbol: 'XAUUSD', sourceTimeframe: 'M5' })
    );
    await advance(0);
    await advance(PAINT_MS);
  }

  /** Shows candles `from` to `to`, a fraction of a slot off, as a drag leaves it. */
  async function scrollTo(from: number, to: number) {
    const timeScale = chart.timeScale();
    const slot = (i: number) =>
      timeScale.timeToIndex((START + i * M15) as UTCTimestamp, true)!;
    timeScale.setVisibleLogicalRange({
      from: slot(from) + 0.3,
      to: slot(to) + 0.3,
    });
    await advance(PAINT_MS);
  }

  const xOf = (candle: number) =>
    chart
      .timeScale()
      .timeToCoordinate((START + candle * M15) as UTCTimestamp) as number;

  /** The next overlay refresh, with its answer held back until `release`. */
  async function refreshDue() {
    let resolve: (value: unknown) => void = () => undefined;
    mockFetch.mockReturnValueOnce(new Promise((r) => (resolve = r)));
    await advance(80_000 - 2 * PAINT_MS);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    return async (slid: number, variant = 'best_fit_a') => {
      // No timer runs, so no frame is painted: only the answer is handled.
      await act(async () => {
        resolve(answerWith(channel(slid), variant));
      });
    };
  }

  const updateCandles = (slid: number) =>
    updateHoldingView(host, () => candles.setData(candleData(slid)));

  // from, to, the candle whose place is watched, and the channel's length.
  // A channel that starts inside the history drops its oldest points to the
  // RIGHT of an older view, which renumbers the slots under that view. In the
  // straddling view the watched candle is right of that start: left of it the
  // bars have to shift, since the candle the channel leaves loses two slots.
  const VIEWS = [
    ['in the middle of the history', 40, 60, 55, CANDLES],
    ['near the oldest end', 3, 23, 18, CANDLES],
    ['that includes the oldest candle', 0, 20, 15, CANDLES],
    ['older than where the channel starts', 40, 60, 55, 30],
    ['that straddles where the channel starts', 55, 85, 80, 30],
  ] as const;

  beforeEach(() => {
    covered = CANDLES;
  });

  describe.each(VIEWS)('a view %s', (_where, from, to, watched, length) => {
    beforeEach(() => {
      covered = length;
    });

    it('stays when the channel drops its oldest points', async () => {
      await renderOverlaidChart();
      await scrollTo(from, to);
      const release = await refreshDue();
      const before = xOf(watched);

      await release(1);
      await advance(PAINT_MS);

      expect(xOf(watched)).toBeCloseTo(before, 1);
    });

    it('stays when the channel follows the candles before the next frame', async () => {
      await renderOverlaidChart();
      await scrollTo(from, to);
      const release = await refreshDue();
      const before = xOf(watched);

      updateCandles(1);
      await release(1);
      await advance(PAINT_MS);

      expect(xOf(watched)).toBeCloseTo(before, 1);
    });

    it('stays when the candles follow the channel before the next frame', async () => {
      await renderOverlaidChart();
      await scrollTo(from, to);
      const release = await refreshDue();
      const before = xOf(watched);

      await release(1);
      updateCandles(1);
      await advance(PAINT_MS);

      expect(xOf(watched)).toBeCloseTo(before, 1);
    });
  });

  // A hidden tab keeps refreshing the overlay and paints nothing.
  it('stays over several updates with no frame between them', async () => {
    await renderOverlaidChart();
    await scrollTo(40, 60);
    const release = await refreshDue();
    const before = xOf(55);

    updateCandles(1);
    updateCandles(2);
    await release(2);
    updateCandles(3);
    await advance(PAINT_MS);

    expect(xOf(55)).toBeCloseTo(before, 1);
  });

  it('stays when the active indicator changed and the lines are replaced', async () => {
    await renderOverlaidChart();
    await scrollTo(40, 60);
    const release = await refreshDue();
    const before = xOf(55);

    await release(1, 'cherry_a');
    await advance(PAINT_MS);

    expect(xOf(55)).toBeCloseTo(before, 1);
  });

  it('leaves a view that shows the newest point to follow the new ones', async () => {
    await renderOverlaidChart();
    chart.timeScale().scrollToPosition(4, false);
    await advance(PAINT_MS);
    const release = await refreshDue();
    const before = xOf(CANDLES - 1);

    updateCandles(1);
    await release(1);
    await advance(PAINT_MS);

    expect(chart.timeScale().scrollPosition()).toBeCloseTo(4, 5);
    // the new newest candle is where the old newest one was
    expect(xOf(CANDLES)).toBeCloseTo(before, 1);
  });
});
