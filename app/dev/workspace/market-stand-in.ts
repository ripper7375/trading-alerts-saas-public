/**
 * SAMPLE data for the rest of Panel C on the development preview only (`/dev/workspace`): the M5
 * channel the `M5 Overlay` button draws, the upcoming high-impact news (the banner's row and the
 * charts' news lines) and the EDT containment card.
 *
 * The preview reads no database and nobody is signed in, so the real routes answer 401 and those parts
 * of the screen stay away. `/terminal` reads the database; this file is not part of it. Every value
 * here is made up. Each answer has the real route's own shape, and the channel is laid on the same
 * sample bars as the candles (`ohlcv-stand-in.ts`).
 */

import type { UpcomingEconomicEvent } from '@/lib/economic-events/queries';
import type { LatestContainmentRate } from '@/lib/indicator-statistics/queries';

import { sampleBars } from './ohlcv-stand-in';

const CHANNEL_PATH = '/api/market-data/channel';
const EVENTS_PATH = '/api/market/economic-events';
const STATISTICS_PATH = '/api/market/indicator-statistics';
const M5_SECONDS = 300;
const DEFAULT_LIMIT = 300;
const MAX_LIMIT = 1000;

const round = (value: number): number => Math.round(value * 100) / 100;

/**
 * An equal-distance channel over the newest M5 sample bars: the straight line that fits their closes,
 * and a parallel line through the highest and the lowest close.
 */
function samplePoints(limit: number, nowSeconds: number) {
  const bars = sampleBars(M5_SECONDS, limit, nowSeconds);
  const meanX = (bars.length - 1) / 2;
  const meanY = bars.reduce((sum, bar) => sum + bar.close, 0) / bars.length;
  let covariance = 0;
  let variance = 0;
  bars.forEach((bar, x) => {
    covariance += (x - meanX) * (bar.close - meanY);
    variance += (x - meanX) ** 2;
  });
  const slope = variance === 0 ? 0 : covariance / variance;
  const fitted = (x: number): number => meanY + slope * (x - meanX);
  const offsets = bars.map((bar, x) => bar.close - fitted(x));
  const above = Math.max(...offsets) + 1;
  const below = Math.min(...offsets) - 1;
  return bars.map((bar, x) => ({
    time: bar.time,
    upper: round(fitted(x) + above),
    mid: round(fitted(x)),
    lower: round(fitted(x) + below),
  }));
}

/** Two events ahead of `nowSeconds`, the first close enough to show on both charts. */
function sampleEvents(nowSeconds: number): UpcomingEconomicEvent[] {
  return [
    { name: 'SAMPLE: Chicago Business Barometer', inSeconds: 45 * 60 },
    { name: 'SAMPLE: Manufacturing PMI', inSeconds: 26 * 3600 },
  ].map((event, index) => ({
    valueId: `sample-${index}`,
    eventId: `sample-${index}`,
    eventName: event.name,
    eventTime: nowSeconds + event.inSeconds,
    currency: 'USD',
    countryCode: 'US',
    importance: 'HIGH',
    forecastValue: null,
    previousValue: null,
    digits: null,
    timeMode: 0,
    sourceUrl: null,
  }));
}

const SAMPLE_CONTAINMENT: ReadonlyArray<readonly [string, number]> = [
  ['best_fit_a', 40],
  ['best_fit_b', 75],
  ['cherry_a', 90],
  ['cherry_b', 85],
  ['most_recent', 80],
  ['non_a', 70],
  ['non_b', 65],
];

function sampleRates(nowSeconds: number): LatestContainmentRate[] {
  return SAMPLE_CONTAINMENT.map(([source, containmentRate]) => ({
    symbol: 'XAUUSD',
    timeframe: 'M15',
    source,
    capturedAt: nowSeconds,
    containmentRate,
    containmentCount: null,
    containmentN: null,
  }));
}

const json = (body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });

/**
 * Answers the channel, news and statistics requests of this tab with sample data and passes every other
 * request on. Returns the function that puts the previous `fetch` back.
 */
export function installMarketStandIn(): () => void {
  const previous = window.fetch;
  // fixed for the life of the preview, so that the news countdown runs down
  const events = sampleEvents(Math.floor(Date.now() / 1000));
  const standIn: typeof fetch = async (input, init) => {
    const href =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const url = new URL(href, window.location.origin);
    const nowSeconds = Math.floor(Date.now() / 1000);
    if (url.pathname === CHANNEL_PATH) {
      const asked = Number(url.searchParams.get('limit')) || DEFAULT_LIMIT;
      const limit = Math.min(MAX_LIMIT, Math.max(1, Math.floor(asked)));
      return json({
        success: true,
        symbol: url.searchParams.get('symbol') ?? 'XAUUSD',
        timeframe: 'M5',
        variant: 'best_fit_a',
        points: samplePoints(limit, nowSeconds),
      });
    }
    if (url.pathname === EVENTS_PATH) return json({ events });
    if (url.pathname === STATISTICS_PATH) {
      return json({ rates: sampleRates(nowSeconds) });
    }
    return previous(input, init);
  };
  window.fetch = standIn;
  return () => {
    if (window.fetch === standIn) window.fetch = previous;
  };
}
