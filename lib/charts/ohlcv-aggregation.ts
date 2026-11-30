/**
 * H1 and H4 candles built from stored M15 candles, for
 * GET /api/market-data/ohlcv. The table holds no H1 or H4 rows.
 *
 * Buckets are counted from the Unix epoch, so H4 candles open at 00:00, 04:00,
 * 08:00 and so on, UTC, all year. A bucket holds whatever M15 candles exist in
 * it: a period without data has no candle, and the newest candle may still be
 * forming.
 *
 * Pure: no database, session or dictionary imports.
 *
 * @module lib/charts/ohlcv-aggregation
 */

import type { OhlcvBar } from '@/lib/charts/ohlcv-validation';

export type DerivedTimeframe = 'H1' | 'H4';

/** The stored timeframe the derived ones are built from. */
export const SOURCE_TIMEFRAME = 'M15';

const SOURCE_PERIOD_SECONDS = 900;

const PERIOD_SECONDS: Readonly<Record<DerivedTimeframe, number>> = {
  H1: 3600,
  H4: 14400,
};

export function isDerivedTimeframe(value: string): value is DerivedTimeframe {
  return value === 'H1' || value === 'H4';
}

/** M15 rows to read for `limit` bars: one extra bucket, so the oldest bar returned is complete. */
export function sourceRowsNeeded(
  timeframe: DerivedTimeframe,
  limit: number
): number {
  const rowsPerBar = PERIOD_SECONDS[timeframe] / SOURCE_PERIOD_SECONDS;
  return limit * rowsPerBar + rowsPerBar;
}

/** Ascending M15 bars in; the newest `limit` bars of `timeframe` out, ascending. */
export function deriveOhlcvBars(
  bars: readonly OhlcvBar[],
  timeframe: DerivedTimeframe,
  limit: number
): OhlcvBar[] {
  // `slice(-0)` would answer every bar.
  if (limit <= 0 || bars.length === 0) return [];

  const period = PERIOD_SECONDS[timeframe];
  const derived: OhlcvBar[] = [];

  for (const bar of bars) {
    const time = Math.floor(bar.time / period) * period;
    const current = derived[derived.length - 1];

    if (current?.time === time) {
      current.high = Math.max(current.high, bar.high);
      current.low = Math.min(current.low, bar.low);
      current.close = bar.close;
      current.volume += bar.volume;
    } else {
      derived.push({
        time,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume: bar.volume,
      });
    }
  }

  return derived.slice(-limit);
}
