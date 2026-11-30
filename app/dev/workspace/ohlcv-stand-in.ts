/**
 * SAMPLE candles for the development preview only (`/dev/workspace`), so both
 * chart panes draw on every zoom profile without a database.
 *
 * The prices are made up. The answer has the route's own shape
 * (`{ success, symbol, timeframe, ohlcv, metadata }`). One price curve is read
 * at four bar lengths, so the panes agree with each other. This is NOT how the
 * server builds `H1` and `H4`: it aggregates them from the stored `M15` rows
 * (lib/charts/ohlcv-aggregation).
 */

const SECONDS_BY_TIMEFRAME: Readonly<Record<string, number>> = {
  M5: 300,
  M15: 900,
  H1: 3600,
  H4: 14400,
};
const OHLCV_PATH = '/api/market-data/ohlcv';
const SAMPLE_STEP = 300;
const DEFAULT_LIMIT = 300;
/**
 * One cap for every timeframe. The route's own caps are lower for `H1` and `H4`
 * (lib/charts/ohlcv-validation); every zoom profile asks for less than those.
 */
const MAX_LIMIT = 1000;

/** A repeatable value in [0, 1) for a whole number. */
function noise(seed: number): number {
  const x = Math.sin(seed * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

/** The made-up price at a Unix time: a few swings of different lengths. */
function priceAt(time: number): number {
  const hours = time / 3600;
  const swings =
    90 * Math.sin(hours / 61) +
    45 * Math.sin(hours / 17 + 1.3) +
    16 * Math.sin(hours / 4.3 + 0.4) +
    6 * Math.sin(hours / 0.9);
  return 3560 + swings + 5 * (noise(time / SAMPLE_STEP) - 0.5);
}

const round = (value: number): number => Math.round(value * 100) / 100;

export function sampleBars(
  period: number,
  limit: number,
  nowSeconds: number
): Array<{
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}> {
  const newest = Math.floor(nowSeconds / period) * period - period;
  return Array.from({ length: limit }, (_, index) => {
    const time = newest - (limit - 1 - index) * period;
    const samples: number[] = [];
    for (let at = time; at <= time + period; at += SAMPLE_STEP) {
      samples.push(priceAt(at));
    }
    const wick = 3 * noise(time / period + period);
    return {
      time,
      open: round(samples[0] as number),
      high: round(Math.max(...samples) + wick),
      low: round(Math.min(...samples) - wick),
      close: round(samples[samples.length - 1] as number),
      volume: Math.round((period / SAMPLE_STEP) * (200 + 300 * noise(time))),
    };
  });
}

function respond(url: URL): Response {
  const symbol = url.searchParams.get('symbol') ?? 'XAUUSD';
  const timeframe = (url.searchParams.get('timeframe') ?? '').toUpperCase();
  const period = SECONDS_BY_TIMEFRAME[timeframe];
  const asked = Number(url.searchParams.get('limit')) || DEFAULT_LIMIT;
  const limit = Math.min(MAX_LIMIT, Math.max(1, Math.floor(asked)));
  const body =
    period === undefined
      ? { success: false, error: 'Invalid timeframe' }
      : (() => {
          const ohlcv = sampleBars(period, limit, Date.now() / 1000);
          return {
            success: true,
            symbol,
            timeframe,
            ohlcv,
            metadata: {
              timestamp: ohlcv[ohlcv.length - 1]?.time ?? null,
              bars: ohlcv.length,
              bars_requested: limit,
              bars_received: ohlcv.length,
              source: 'database' as const,
            },
          };
        })();
  return new Response(JSON.stringify(body), {
    status: period === undefined ? 400 : 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

/**
 * Answers the candle requests of this tab from `sampleBars` and passes every
 * other request on. Returns the function that puts the real `fetch` back.
 */
export function installOhlcvStandIn(): () => void {
  const real = window.fetch;
  const standIn: typeof fetch = async (input, init) => {
    const href =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.href
          : input.url;
    const url = new URL(href, window.location.origin);
    return url.pathname === OHLCV_PATH ? respond(url) : real(input, init);
  };
  window.fetch = standIn;
  return () => {
    if (window.fetch === standIn) window.fetch = real;
  };
}
