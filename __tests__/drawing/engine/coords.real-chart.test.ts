/**
 * Pixels and times where the chart has no bar, on a REAL lightweight-charts
 * chart: right of the last candle, left of the first one, and inside a market
 * closure. The library gives such a place a slot number and no time.
 */

import { afterEach, beforeAll, describe, expect, it } from '@jest/globals';
import type {
  IChartApi,
  ISeriesApi,
  Logical,
  UTCTimestamp,
} from 'lightweight-charts';

import {
  createCoords,
  type Coords,
} from '@/components/charts/drawing/engine/coords';

import {
  loadRealLibrary,
  settle,
  type Library,
} from '../../helpers/real-lightweight-charts';

const M5 = 5 * 60;
const M15 = 15 * 60;
const START = Date.UTC(2026, 10, 25) / 1000;
const TIMES = Array.from({ length: 100 }, (_, index) => START + index * M15);
const LAST = TIMES[99] as number;

let library: Library;
let chart: IChartApi;
let series: ISeriesApi<'Candlestick'>;
let coords: Coords;

const candle = (time: number) => ({
  time: time as UTCTimestamp,
  open: 100,
  high: 110,
  low: 90,
  close: 100,
});

/** A chart of 100 M15 bars showing the slots `from`..`to`. */
async function setup(from: number, to: number): Promise<void> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  chart = library.createChart(container, { width: 800, height: 400 });
  series = chart.addSeries(library.CandlestickSeries);
  series.setData(TIMES.map(candle));
  chart.timeScale().setVisibleLogicalRange({ from, to });
  await settle(3);
  coords = createCoords(chart, series);
}

const xOfSlot = (slot: number): number =>
  chart.timeScale().logicalToCoordinate(slot as Logical) as number;

beforeAll(() => {
  library = loadRealLibrary();
});

afterEach(async () => {
  await settle(2);
  chart.remove();
  document.body.innerHTML = '';
});

describe('right of the last bar', () => {
  it('gives a slot the time its bar will have', async () => {
    await setup(40, 139);

    expect(coords.xToTime(xOfSlot(109))).toBe(LAST + 10 * M15);
  });

  it('puts that time back on the same slot', async () => {
    await setup(40, 139);

    expect(coords.timeToX(LAST + 10 * M15)).toBeCloseTo(xOfSlot(109), 5);
  });

  it('works where the chart was scrolled far, with most of it empty', async () => {
    await setup(90, 189);

    expect(coords.xToTime(xOfSlot(180))).toBe(LAST + 81 * M15);
  });

  it('counts the finer slots another series adds, as the M5 overlay does', async () => {
    await setup(40, 139);
    // M5 points over the newest bars, running two slots past the last M15 one
    chart.addSeries(library.LineSeries).setData(
      Array.from({ length: 63 }, (_, index) => ({
        time: (LAST - 60 * M5 + index * M5) as UTCTimestamp,
        value: 100,
      }))
    );
    await settle(3);
    const last = chart.timeScale().timeToIndex(LAST as UTCTimestamp) as number;

    expect(coords.xToTime(xOfSlot(last + 5))).toBe(LAST + 5 * M5);
    expect(coords.timeToX(LAST + 5 * M5)).toBeCloseTo(xOfSlot(last + 5), 5);
  });
});

describe('left of the first bar', () => {
  // START is an hour after the daily halt: ten bars back is 4 before it, 6 more
  // on the far side.
  it('gives a slot the time a bar there would have had', async () => {
    await setup(-40, 59);

    expect(coords.xToTime(xOfSlot(-10))).toBe(START - 14 * M15);
  });

  it('puts that time back on the same slot', async () => {
    await setup(-40, 59);

    expect(coords.timeToX(START - 14 * M15)).toBeCloseTo(xOfSlot(-10), 5);
  });
});

describe('across a weekend', () => {
  // December: the server is UTC+2, so Friday's last M15 bar opens at 21:45 UTC
  // and the market reopens on Sunday at 23:00 UTC.
  const FRIDAY_LAST = Date.UTC(2026, 11, 18, 21, 45) / 1000;
  const SUNDAY_OPEN = Date.UTC(2026, 11, 20, 23) / 1000;
  const FRIDAY = Array.from(
    { length: 80 },
    (_, index) => FRIDAY_LAST - (79 - index) * M15
  );
  const SUNDAY = Array.from(
    { length: 60 },
    (_, index) => SUNDAY_OPEN + index * M15
  );

  async function show(times: number[]): Promise<void> {
    series.setData(times.map(candle));
    chart.timeScale().setVisibleLogicalRange({ from: -20, to: 120 });
    await settle(3);
  }

  it('keeps a point placed ahead where it was once the market reopens', async () => {
    await setup(40, 139);
    await show(FRIDAY);
    const placed = coords.xToTime(xOfSlot(79 + 28)) as number;

    await show([...FRIDAY, ...SUNDAY]);

    expect(placed).toBe(SUNDAY_OPEN + 27 * M15);
    expect(coords.timeToX(placed)).toBeCloseTo(xOfSlot(79 + 28), 5);
  });

  it('keeps a point older than the loaded bars where it was', async () => {
    await setup(40, 139);
    await show(SUNDAY);

    // the fourth bar from Friday's end
    expect(coords.timeToX(FRIDAY_LAST - 3 * M15)).toBeCloseTo(xOfSlot(-4), 5);
  });
});

describe('between bars', () => {
  it('shows a time the market was closed between the bars around it', async () => {
    await setup(40, 139);
    // a point placed ahead, then the market reopens past it
    const reopen = LAST + 50 * M15;
    series.setData([...TIMES, reopen, reopen + M15].map(candle));
    await settle(3);
    const placed = coords.timeToX(LAST + 25 * M15) as number;

    expect(placed).toBeGreaterThan(xOfSlot(99));
    expect(placed).toBeLessThan(xOfSlot(100));
    expect(placed).toBeCloseTo((xOfSlot(99) + xOfSlot(100)) / 2, 0);
  });
});

describe('a chart with no bars', () => {
  it('has no time to give', async () => {
    await setup(0, 99);
    series.setData([]);
    await settle(3);

    expect(coords.xToTime(400)).toBeNull();
  });
});
