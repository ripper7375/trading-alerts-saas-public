/**
 * A `fetch` that answers the market GET requests of the workspace from the static snapshot
 * (`terminal-ads-snapshot.ts`), for `/terminal-ads` (plan TA-P1).
 *
 * It is handed to the workspace as `presentationFetch`; nothing patches `window.fetch`. Every answer
 * has the real route's own shape, so the charts, the news banner and the containment strip read it
 * with the code they use against the database. A request for anything else gets an empty 404 and
 * goes nowhere: this function never calls the network.
 *
 * @module lib/ads/terminal-ads-snapshot-fetch
 */

import {
  SNAPSHOT_SYMBOL,
  buildTerminalAdsSnapshot,
  snapshotContainment,
  snapshotEvents,
  type SnapshotBar,
  type TerminalAdsSnapshot,
} from './terminal-ads-snapshot';

const OHLCV_PATH = '/api/market-data/ohlcv';
const CHANNEL_PATH = '/api/market-data/channel';
const EVENTS_PATH = '/api/market/economic-events';
const STATISTICS_PATH = '/api/market/indicator-statistics';
const DEFAULT_LIMIT = 300;

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

function requestUrl(input: Parameters<typeof fetch>[0]): URL {
  const href =
    typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : input.url;
  // a base only so that a relative path parses; the host is never used
  return new URL(href, 'https://snapshot.invalid');
}

/** The newest `limit` items, or all of them when `limit` is missing or not a positive number. */
function newest<T>(items: readonly T[], limit: string | null): T[] {
  const asked = Math.floor(Number(limit) || DEFAULT_LIMIT);
  return items.slice(-Math.max(1, asked));
}

export function createSnapshotFetch(
  snapshot: TerminalAdsSnapshot = buildTerminalAdsSnapshot(),
  now: () => number = Date.now
): typeof fetch {
  return (input) => {
    const url = requestUrl(input);
    const nowSeconds = Math.floor(now() / 1000);
    const symbol = url.searchParams.get('symbol') ?? SNAPSHOT_SYMBOL;

    if (url.pathname === OHLCV_PATH) {
      const timeframe = (url.searchParams.get('timeframe') ?? '').toUpperCase();
      const series: SnapshotBar[] | undefined =
        timeframe === 'M15' || timeframe === 'M5'
          ? snapshot.ohlcv[timeframe]
          : undefined;
      if (series === undefined || symbol !== snapshot.symbol) {
        return Promise.resolve(
          json({ success: false, error: 'No snapshot for this chart' }, 404)
        );
      }
      const limit = url.searchParams.get('limit');
      const ohlcv = newest(series, limit);
      return Promise.resolve(
        json({
          success: true,
          symbol,
          timeframe,
          ohlcv,
          metadata: {
            timestamp: ohlcv[ohlcv.length - 1]?.time ?? null,
            bars: ohlcv.length,
            bars_requested: Number(limit) || DEFAULT_LIMIT,
            bars_received: ohlcv.length,
            source: 'database' as const,
          },
        })
      );
    }

    if (url.pathname === CHANNEL_PATH) {
      return Promise.resolve(
        json({
          success: true,
          symbol,
          timeframe: 'M5',
          variant: 'best_fit_a',
          points: newest(snapshot.channel, url.searchParams.get('limit')),
        })
      );
    }

    if (url.pathname === EVENTS_PATH) {
      return Promise.resolve(
        json({ events: snapshotEvents(snapshot, nowSeconds) })
      );
    }

    if (url.pathname === STATISTICS_PATH) {
      return Promise.resolve(
        json({ rates: snapshotContainment(snapshot, nowSeconds) })
      );
    }

    return Promise.resolve(new Response(null, { status: 404 }));
  };
}
