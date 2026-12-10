/**
 * The curated static snapshot behind `/terminal-ads` (plan TA-P1, decision D1 = Option A).
 *
 * The signed-out ad page shows the PRO workspace over this data instead of the database, so an ad
 * spike costs the database and the VPS nothing and no public market API exists. It has the shape of
 * the four routes the charts and the Market Comments panel read:
 *
 * - `/api/market-data/ohlcv`          -> `ohlcv.M15` and `ohlcv.M5` (closed bars, ascending)
 * - `/api/market-data/channel`        -> `channel`, the M5 equal-distance (EDT) overlay points
 * - `/api/market/economic-events`     -> `events`, as offsets from the moment the page loads
 * - `/api/market/indicator-statistics`-> `containment`
 *
 * REAL HISTORICAL XAUUSD SNAPSHOT. Built from 900 closed XAUUSD M5 bars (2026-12-01 16:00 UTC to
 * 2026-12-04 21:55 UTC, exported from `OHLCV_XAUUSD_M5.csv`). The same bytes are produced on every
 * load, so the ad shows the same chart to every visitor while costing the live database and VPS
 * nothing. Swapping the export later only means replacing `lib/ads/xauusd-m5-bars.ts`.
 *
 * The M15 bars are the M5 bars aggregated three at a time (aligned to 15-minute buckets, with zero
 * rollover split inside any M15 bar), so the two panes agree with each other.
 *
 * @module lib/ads/terminal-ads-snapshot
 */

import type { UpcomingEconomicEvent } from '@/lib/economic-events/queries';
import type { LatestContainmentRate } from '@/lib/indicator-statistics/queries';

import { XAUUSD_M5_BARS } from './xauusd-m5-bars';

export const SNAPSHOT_SYMBOL = 'XAUUSD';

const M15_SECONDS = 900;
const M5_BAR_COUNT = XAUUSD_M5_BARS.length;
const M15_BAR_COUNT = M5_BAR_COUNT / 3;

/** Open time (Unix UTC seconds) of the newest M5 bar: 2026-12-04 21:55 UTC. */
const NEWEST_M5_OPEN = XAUUSD_M5_BARS[XAUUSD_M5_BARS.length - 1]![0];

/** Width of the window the M5 channel is fitted to, in M5 bars (5 hours). */
const CHANNEL_WINDOW = 60;

export interface SnapshotBar {
  /** Bar open time, Unix UTC seconds. */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface SnapshotChannelPoint {
  time: number;
  upper: number;
  mid: number;
  lower: number;
}

/** An upcoming event, as the seconds from the moment the page loads (the banner counts down to it). */
export interface SnapshotEvent {
  name: string;
  currency: string;
  countryCode: string;
  inSeconds: number;
}

export interface TerminalAdsSnapshot {
  symbol: typeof SNAPSHOT_SYMBOL;
  ohlcv: { M15: SnapshotBar[]; M5: SnapshotBar[] };
  channel: SnapshotChannelPoint[];
  events: SnapshotEvent[];
  containment: ReadonlyArray<readonly [source: string, rate: number]>;
}

const round2 = (value: number): number => Math.round(value * 100) / 100;

function buildM5Bars(): SnapshotBar[] {
  return XAUUSD_M5_BARS.map(([time, open, high, low, close, volume]) => ({
    time,
    open,
    high,
    low,
    close,
    volume,
  }));
}

function aggregateM15(m5: readonly SnapshotBar[]): SnapshotBar[] {
  const bars: SnapshotBar[] = [];
  for (let index = 0; index < m5.length; index += 3) {
    const group = m5.slice(index, index + 3);
    const first = group[0] as SnapshotBar;
    const last = group[group.length - 1] as SnapshotBar;
    bars.push({
      time: first.time,
      open: first.open,
      high: Math.max(...group.map((bar) => bar.high)),
      low: Math.min(...group.map((bar) => bar.low)),
      close: last.close,
      volume: group.reduce((sum, bar) => sum + bar.volume, 0),
    });
  }
  return bars;
}

/**
 * The M5 equal-distance channel: for every bar, the straight line that fits the closes of the last
 * `CHANNEL_WINDOW` bars and two parallels through the highest and the lowest close of that window.
 */
function buildChannel(m5: readonly SnapshotBar[]): SnapshotChannelPoint[] {
  return m5.map((bar, index) => {
    const from = Math.max(0, index - CHANNEL_WINDOW + 1);
    const window = m5.slice(from, index + 1);
    const count = window.length;
    const meanX = (count - 1) / 2;
    const meanY = window.reduce((sum, item) => sum + item.close, 0) / count;
    let covariance = 0;
    let variance = 0;
    window.forEach((item, x) => {
      covariance += (x - meanX) * (item.close - meanY);
      variance += (x - meanX) ** 2;
    });
    const slope = variance === 0 ? 0 : covariance / variance;
    const fitted = (x: number): number => meanY + slope * (x - meanX);
    const offsets = window.map((item, x) => item.close - fitted(x));
    const mid = fitted(count - 1);
    return {
      time: bar.time,
      upper: round2(mid + Math.max(...offsets) + 0.6),
      mid: round2(mid),
      lower: round2(mid + Math.min(...offsets) - 0.6),
    };
  });
}

/** Three high-impact events ahead, the first close enough to show on both charts. */
const SAMPLE_EVENTS: readonly SnapshotEvent[] = [
  {
    name: 'ADP Non-Farm Employment Change',
    currency: 'USD',
    countryCode: 'US',
    inSeconds: 45 * 60,
  },
  {
    name: 'ISM Services PMI',
    currency: 'USD',
    countryCode: 'US',
    inSeconds: 3 * 3600 + 30 * 60,
  },
  {
    name: 'FOMC Member Speaks',
    currency: 'USD',
    countryCode: 'US',
    inSeconds: 27 * 3600,
  },
];

/** The latest containment rate (percent) per EDT source of the M15 chart. */
const SAMPLE_CONTAINMENT: TerminalAdsSnapshot['containment'] = [
  ['best_fit_a', 72],
  ['best_fit_b', 81],
  ['cherry_a', 88],
  ['cherry_b', 84],
  ['most_recent', 79],
  ['non_a', 68],
  ['non_b', 64],
];

export function buildTerminalAdsSnapshot(): TerminalAdsSnapshot {
  const m5 = buildM5Bars();
  return {
    symbol: SNAPSHOT_SYMBOL,
    ohlcv: { M15: aggregateM15(m5), M5: m5 },
    channel: buildChannel(m5),
    events: [...SAMPLE_EVENTS],
    containment: SAMPLE_CONTAINMENT,
  };
}

/** Open time of the newest M15 bar of the snapshot. */
export const SNAPSHOT_NEWEST_M15_OPEN =
  NEWEST_M5_OPEN - (NEWEST_M5_OPEN % M15_SECONDS);

export const SNAPSHOT_BAR_COUNTS = {
  M5: M5_BAR_COUNT,
  M15: M15_BAR_COUNT,
} as const;

/** The events as the route answers them, the offsets resolved against `nowSeconds`. */
export function snapshotEvents(
  snapshot: TerminalAdsSnapshot,
  nowSeconds: number
): UpcomingEconomicEvent[] {
  return snapshot.events.map((event, index) => ({
    valueId: `snapshot-${index}`,
    eventId: `snapshot-${index}`,
    eventName: event.name,
    eventTime: nowSeconds + event.inSeconds,
    currency: event.currency,
    countryCode: event.countryCode,
    importance: 'HIGH',
    forecastValue: null,
    previousValue: null,
    digits: null,
    timeMode: 0,
    sourceUrl: null,
  }));
}

/** The containment rates as the route answers them. */
export function snapshotContainment(
  snapshot: TerminalAdsSnapshot,
  nowSeconds: number
): LatestContainmentRate[] {
  return snapshot.containment.map(([source, containmentRate]) => ({
    symbol: snapshot.symbol,
    timeframe: 'M15',
    source,
    capturedAt: nowSeconds,
    containmentRate,
    containmentCount: null,
    containmentN: null,
  }));
}
