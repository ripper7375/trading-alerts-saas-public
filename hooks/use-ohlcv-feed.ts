'use client';

/**
 * useOhlcvFeed — the candlestick feed `TradingChart` reads.
 *
 * Where the bars come from is decided here and nowhere in the chart. Today it
 * is the database feed alone (`source: 'db'`); a hybrid feed that adds live
 * ticks on top of the same history (`source: 'hybrid'`) goes in this function.
 *
 * @module hooks/use-ohlcv-feed
 */

import { useOhlcvDbFeed, type UseOhlcvFeedResult } from './use-ohlcv-db-feed';

export type {
  OhlcvFeedCandle,
  OhlcvFeedData,
  UseOhlcvFeedResult,
} from './use-ohlcv-db-feed';

/** `limit` is the number of bars; omitted, the timeframe's own number. */
export function useOhlcvFeed(
  symbol: string,
  timeframe: string,
  limit?: number
): UseOhlcvFeedResult {
  return useOhlcvDbFeed(symbol, timeframe, limit);
}
