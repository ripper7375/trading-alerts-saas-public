/**
 * H1 and H4 candles built from stored M15 candles (lib/charts/ohlcv-aggregation).
 */

import {
  deriveOhlcvBars,
  isDerivedTimeframe,
  sourceRowsNeeded,
} from '@/lib/charts/ohlcv-aggregation';

/** 2026-11-30 00:00:00 UTC, a multiple of 14400. */
const T = 1_795_996_800;

const m15 = (
  time: number,
  open = 100,
  high = 101,
  low = 99,
  close = 100,
  volume = 1
) => ({ time, open, high, low, close, volume });

describe('deriveOhlcvBars', () => {
  it('makes one H1 bar of four M15 bars', () => {
    const bars = [
      m15(T, 100, 105, 99, 104, 10),
      m15(T + 900, 104, 110, 103, 108, 20),
      m15(T + 1800, 108, 109, 101, 102, 30),
      m15(T + 2700, 102, 106, 100, 105, 40),
    ];
    expect(deriveOhlcvBars(bars, 'H1', 10)).toEqual([
      { time: T, open: 100, high: 110, low: 99, close: 105, volume: 100 },
    ]);
  });

  it('starts H4 bars at 00:00, 04:00 UTC and so on', () => {
    const bars = [m15(T + 14400 - 900), m15(T + 14400)];
    expect(deriveOhlcvBars(bars, 'H4', 10).map((b) => b.time)).toEqual([
      T,
      T + 14400,
    ]);
  });

  it('uses what a bucket has when the market was shut for part of it', () => {
    const bars = [
      m15(T, 100, 102, 98, 101, 5),
      m15(T + 2700, 101, 104, 100, 103, 7),
    ];
    expect(deriveOhlcvBars(bars, 'H1', 10)).toEqual([
      { time: T, open: 100, high: 104, low: 98, close: 103, volume: 12 },
    ]);
  });

  it('makes no bar for an hour without data', () => {
    const bars = [m15(T), m15(T + 7200)];
    expect(deriveOhlcvBars(bars, 'H1', 10).map((b) => b.time)).toEqual([
      T,
      T + 7200,
    ]);
  });

  it('keeps the first bucket when the history starts part way into it', () => {
    const bars = [m15(T + 1800), m15(T + 3600)];
    expect(deriveOhlcvBars(bars, 'H1', 10).map((b) => b.time)).toEqual([
      T,
      T + 3600,
    ]);
  });

  it('returns the newest bars, complete except the one still forming', () => {
    // 11.5 hours of M15 bars, cut to the read the route makes for 3 H1 bars
    const all = Array.from({ length: 46 }, (_, i) => m15(T + i * 900));
    const read = all.slice(-sourceRowsNeeded('H1', 3));
    expect(
      deriveOhlcvBars(read, 'H1', 3).map((b) => [b.time, b.volume])
    ).toEqual([
      [T + 9 * 3600, 4],
      [T + 10 * 3600, 4],
      [T + 11 * 3600, 2],
    ]);
  });

  it('leaves the M15 bars it was given unchanged', () => {
    const bars = [
      m15(T, 100, 105, 99, 104, 10),
      m15(T + 900, 104, 110, 103, 108, 20),
    ];
    const before = JSON.parse(JSON.stringify(bars));

    deriveOhlcvBars(bars, 'H1', 10);

    expect(bars).toEqual(before);
  });

  it('answers nothing for nothing', () => {
    expect(deriveOhlcvBars([], 'H4', 120)).toEqual([]);
  });

  it.each([0, -1])('answers nothing for a limit of %i', (limit) => {
    expect(deriveOhlcvBars([m15(T), m15(T + 3600)], 'H1', limit)).toEqual([]);
  });
});

describe('sourceRowsNeeded', () => {
  it.each([
    ['H1', 180, 724],
    ['H1', 500, 2004],
    ['H4', 120, 1936],
    ['H4', 200, 3216],
  ] as const)('%s x %i reads %i M15 rows', (timeframe, limit, rows) => {
    expect(sourceRowsNeeded(timeframe, limit)).toBe(rows);
  });
});

describe('isDerivedTimeframe', () => {
  it('is true for H1 and H4 only', () => {
    const all = ['M5', 'M15', 'H1', 'H4', 'H2'];
    expect(all.filter(isDerivedTimeframe)).toEqual(['H1', 'H4']);
  });
});
