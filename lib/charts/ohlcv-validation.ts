/**
 * Query validation and bar sanitization for GET /api/market-data/ohlcv.
 *
 * Pure: no database, session or dictionary imports.
 *
 * @module lib/charts/ohlcv-validation
 */

import { SYMBOLS } from '@/lib/tier-config';

export const DEFAULT_OHLCV_LIMIT = 300;
export const MAX_OHLCV_LIMIT = 1000;

/**
 * The timeframes the route serves. M5 and M15 are stored; H1 and H4 are built
 * from M15 (lib/charts/ohlcv-aggregation). This is the route's own list: the
 * app's `TIMEFRAMES` stays M5 and M15.
 */
export const OHLCV_TIMEFRAMES = ['M5', 'M15', 'H1', 'H4'] as const;

type OhlcvTimeframe = (typeof OHLCV_TIMEFRAMES)[number];

/** The most bars one request gets. One H1 bar reads 4 rows, one H4 bar 16. */
export const MAX_OHLCV_LIMIT_BY_TIMEFRAME: Readonly<
  Record<OhlcvTimeframe, number>
> = {
  M5: MAX_OHLCV_LIMIT,
  M15: MAX_OHLCV_LIMIT,
  H1: 500,
  H4: 200,
};

/** The `market_data_v6` columns a candle is built from. */
export interface OhlcvRow {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface OhlcvBar {
  /** Unix UTC seconds, the bar's open time. */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export type OhlcvQuery =
  | { ok: true; symbol: string; timeframe: string; limit: number }
  | { ok: false; error: string };

/**
 * The `limit` rule: a positive whole number written in digits is capped at
 * MAX_OHLCV_LIMIT; anything else (absent, empty, zero, negative, decimal,
 * exponent, text) is DEFAULT_OHLCV_LIMIT. It never rejects a request.
 * `parseOhlcvQuery` then applies the cap of the timeframe.
 */
export function parseOhlcvLimit(raw: string | null): number {
  if (raw === null || !/^\d+$/.test(raw)) return DEFAULT_OHLCV_LIMIT;
  const limit = Number(raw);
  return limit >= 1 ? Math.min(limit, MAX_OHLCV_LIMIT) : DEFAULT_OHLCV_LIMIT;
}

function isOhlcvTimeframe(value: string): value is OhlcvTimeframe {
  return (OHLCV_TIMEFRAMES as readonly string[]).includes(value);
}

export function parseOhlcvQuery(params: URLSearchParams): OhlcvQuery {
  const symbol = (params.get('symbol') ?? 'XAUUSD').toUpperCase();
  const timeframe = (params.get('timeframe') ?? 'M5').toUpperCase();

  if (!(SYMBOLS as readonly string[]).includes(symbol)) {
    return { ok: false, error: 'Unsupported symbol (XAUUSD only)' };
  }
  if (!isOhlcvTimeframe(timeframe)) {
    return {
      ok: false,
      error: 'Unsupported timeframe (M5, M15, H1, H4 only)',
    };
  }
  return {
    ok: true,
    symbol,
    timeframe,
    limit: Math.min(
      parseOhlcvLimit(params.get('limit')),
      MAX_OHLCV_LIMIT_BY_TIMEFRAME[timeframe]
    ),
  };
}

function isDrawable(row: OhlcvRow): boolean {
  const { timestamp, open, high, low, close, volume } = row;
  if (!Number.isInteger(timestamp) || timestamp <= 0) return false;
  if (![open, high, low, close].every((p) => Number.isFinite(p) && p > 0)) {
    return false;
  }
  if (!Number.isFinite(volume) || volume < 0) return false;
  return (
    high >= low && open >= low && open <= high && close >= low && close <= high
  );
}

/**
 * The bars a chart can draw, oldest first with strictly ascending times
 * (`lightweight-charts` throws on anything else). Unusable and repeated rows are
 * dropped; timestamps are passed through unchanged, so a bar lines up with the
 * same bar of /api/market-data/channel.
 */
export function toOhlcvBars(rows: readonly OhlcvRow[]): OhlcvBar[] {
  const ascending = rows
    .filter(isDrawable)
    .sort((a, b) => a.timestamp - b.timestamp);

  const bars: OhlcvBar[] = [];
  for (const row of ascending) {
    if (bars[bars.length - 1]?.time === row.timestamp) continue;
    bars.push({
      time: row.timestamp,
      open: row.open,
      high: row.high,
      low: row.low,
      close: row.close,
      volume: row.volume,
    });
  }
  return bars;
}
