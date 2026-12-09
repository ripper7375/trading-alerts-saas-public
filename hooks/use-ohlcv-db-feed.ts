'use client';

/**
 * useOhlcvDbFeed — candlesticks read from the database.
 *
 * Asks GET /api/market-data/ohlcv for the bars of one symbol and timeframe, at
 * once and then shortly after each 5-minute slot boundary
 * (`lib/charts/cycle-refresh`), the same moment `useMtfOverlay` looks.
 *
 * The caller may say how many bars; without a number the timeframe's own is
 * asked for (`ohlcvFeedLimit`). M5 and M15 bars are closed ones. The route
 * builds H1 and H4 from M15, so their newest bar may still be forming.
 *
 * - A hidden tab sends nothing. Back in view, a check that fell due meanwhile
 *   runs at once.
 * - One request at a time, abandoned after `OHLCV_REQUEST_TIMEOUT_MS`.
 * - A refresh that fails keeps the bars already on screen and reports no error
 *   (`TradingChart` covers the whole pane when `error` is set); only a chart
 *   with nothing to show gets one. The next slot tries again.
 *
 * It opens no socket.
 *
 * @module hooks/use-ohlcv-db-feed
 */

import { useEffect, useState } from 'react';

import { usePresentation } from '@/components/workspace/presentation-context';
import { msUntilNextCycleCheck } from '@/lib/charts/cycle-refresh';

/** Bars asked for when a timeframe has no limit of its own. */
export const OHLCV_FEED_LIMIT = 300;
/**
 * 900 M5 bars cover the same 75 hours as 300 M15 bars, so the two stacked
 * panes can be locked to one UTC time anywhere in the M15 history.
 */
export const OHLCV_LIMIT_BY_TIMEFRAME: Readonly<Record<string, number>> = {
  M5: 900,
};
export const OHLCV_REQUEST_TIMEOUT_MS = 10_000;

export function ohlcvFeedLimit(timeframe: string): number {
  return (
    OHLCV_LIMIT_BY_TIMEFRAME[timeframe.trim().toUpperCase()] ?? OHLCV_FEED_LIMIT
  );
}

export interface OhlcvFeedCandle {
  /** Bar open time, Unix UTC seconds. */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface OhlcvFeedData {
  symbol: string;
  timeframe: string;
  /** Ascending by time; empty when there is nothing to show. */
  ohlcv: OhlcvFeedCandle[];
  metadata: {
    /** Open time of the newest bar, or null when there is none. */
    timestamp: number | null;
    bars: number;
    bars_requested?: number;
    bars_received?: number;
    source?: 'database' | 'socket';
  };
}

export interface UseOhlcvFeedResult {
  data: OhlcvFeedData | null;
  /** The last request succeeded. */
  isConnected: boolean;
  /** No answer yet for this symbol, timeframe and number of bars. */
  isLoading: boolean;
  /** Set only while there is nothing to show. */
  error: string | null;
  source: 'db' | 'hybrid';
  /** `Date.now()` of the last successful request. */
  lastUpdatedAt: number | null;
}

interface OhlcvApiBody {
  success?: boolean;
  ohlcv?: OhlcvFeedCandle[];
  metadata?: OhlcvFeedData['metadata'];
  error?: string;
}

type FeedState = Omit<UseOhlcvFeedResult, 'source'> & { key: string };

const FETCH_FAILED = 'Failed to fetch OHLCV data';

const initialState = (key: string): FeedState => ({
  key,
  data: null,
  isConnected: false,
  isLoading: true,
  error: null,
  lastUpdatedAt: null,
});

/** A request that was answered, but not with bars. */
class FeedError extends Error {}

async function requestBars(
  url: string,
  signal: AbortSignal,
  doFetch: typeof fetch
): Promise<OhlcvApiBody & { ohlcv: OhlcvFeedCandle[] }> {
  const res = await doFetch(url, { signal });
  // A proxy's error page is not JSON; the status already says it failed.
  const body = (await res.json().catch(() => null)) as OhlcvApiBody | null;
  if (!res.ok || !body?.success || !Array.isArray(body.ohlcv)) {
    throw new FeedError(body?.error ?? FETCH_FAILED);
  }
  return { ...body, ohlcv: body.ohlcv };
}

export function useOhlcvDbFeed(
  symbol: string,
  timeframe: string,
  limit?: number
): UseOhlcvFeedResult {
  const barLimit = limit ?? ohlcvFeedLimit(timeframe);
  const key = `${symbol}|${timeframe}|${barLimit}`;
  const [state, setState] = useState<FeedState>(() => initialState(key));
  // presentation mode (`/terminal-ads`): the snapshot answers, never the network
  const marketFetch = usePresentation()?.fetchMarket;

  useEffect(() => {
    const requestKey = `${symbol}|${timeframe}|${barLimit}`;
    const url =
      `/api/market-data/ohlcv?symbol=${encodeURIComponent(symbol)}` +
      `&timeframe=${encodeURIComponent(timeframe)}` +
      `&limit=${barLimit}`;

    let stopped = false;
    let request: AbortController | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let requestTimeout: ReturnType<typeof setTimeout> | undefined;
    /** When the next check is due; in the past until the first one has run. */
    let dueAt = 0;

    const isHidden = (): boolean => document.visibilityState === 'hidden';

    /** Waits for `dueAt`. A hidden tab waits for nothing: its return does. */
    const arm = (): void => {
      clearTimeout(timer);
      if (stopped || isHidden()) return;
      timer = setTimeout(() => void load(), Math.max(0, dueAt - Date.now()));
    };

    const load = async (): Promise<void> => {
      if (stopped || request || isHidden()) return;
      clearTimeout(timer);

      const controller = new AbortController();
      request = controller;
      let timedOut = false;
      requestTimeout = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, OHLCV_REQUEST_TIMEOUT_MS);
      // Counted from the start, so a check that falls due while this request
      // is open is run right after it, not one slot later.
      const startedAt = Date.now();
      dueAt = startedAt + msUntilNextCycleCheck(startedAt);

      try {
        const body = await requestBars(
          url,
          controller.signal,
          marketFetch ?? ((...args) => fetch(...args))
        );
        if (stopped) return;
        setState({
          key: requestKey,
          data: {
            symbol,
            timeframe,
            ohlcv: body.ohlcv,
            metadata: body.metadata ?? {
              timestamp: body.ohlcv[body.ohlcv.length - 1]?.time ?? null,
              bars: body.ohlcv.length,
            },
          },
          isConnected: true,
          isLoading: false,
          error: null,
          lastUpdatedAt: Date.now(),
        });
      } catch (error) {
        if (stopped) return;
        const message = timedOut
          ? 'Request timed out'
          : error instanceof FeedError
            ? error.message
            : 'Network error loading chart data';
        setState((previous) => ({
          ...previous,
          isConnected: false,
          isLoading: false,
          error: previous.data ? null : message,
        }));
      } finally {
        clearTimeout(requestTimeout);
        request = null;
        arm();
      }
    };

    const onVisibilityChange = (): void => {
      if (isHidden()) {
        clearTimeout(timer);
        return;
      }
      if (request) return;
      if (Date.now() >= dueAt) void load();
      else arm();
    };

    // A no-op for the first key; after a change it drops the old key's bars.
    setState((previous) =>
      previous.key === requestKey ? previous : initialState(requestKey)
    );
    document.addEventListener('visibilitychange', onVisibilityChange);
    void load();

    return (): void => {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(requestTimeout);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      request?.abort();
    };
  }, [symbol, timeframe, barLimit, marketFetch]);

  // The render that brings a new key comes before the effect that resets the
  // state: it must not hand the old key's bars out under the new name.
  const current = state.key === key ? state : initialState(key);

  return {
    data: current.data,
    isConnected: current.isConnected,
    isLoading: current.isLoading,
    error: current.error,
    source: 'db',
    lastUpdatedAt: current.lastUpdatedAt,
  };
}
