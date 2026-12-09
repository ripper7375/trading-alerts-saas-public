/**
 * @jest-environment node
 *
 * The static snapshot behind `/terminal-ads` (plan TA-P1): its shape, and the fetch that serves it.
 * The snapshot has the shape of the four market routes the charts read, and the fetch never reaches
 * the network.
 */

import { afterEach, describe, expect, it, jest } from '@jest/globals';

import {
  SNAPSHOT_BAR_COUNTS,
  SNAPSHOT_NEWEST_M15_OPEN,
  buildTerminalAdsSnapshot,
} from '@/lib/ads/terminal-ads-snapshot';
import { createSnapshotFetch } from '@/lib/ads/terminal-ads-snapshot-fetch';

const snapshot = buildTerminalAdsSnapshot();
const NOW = Date.UTC(2026, 11, 8, 10, 0, 0);

function ask(path: string) {
  return createSnapshotFetch(snapshot, () => NOW)(path);
}

afterEach(() => jest.restoreAllMocks());

describe('buildTerminalAdsSnapshot', () => {
  it('is the same on every call', () => {
    expect(buildTerminalAdsSnapshot()).toEqual(snapshot);
  });

  it('has the bar counts the two panes ask for', () => {
    expect(snapshot.ohlcv.M5).toHaveLength(SNAPSHOT_BAR_COUNTS.M5);
    expect(snapshot.ohlcv.M15).toHaveLength(SNAPSHOT_BAR_COUNTS.M15);
    expect(snapshot.channel).toHaveLength(SNAPSHOT_BAR_COUNTS.M5);
  });

  it.each([
    ['M5', 300],
    ['M15', 900],
  ] as const)(
    'has %s bars in strictly ascending, period-aligned time',
    (tf, period) => {
      const bars = snapshot.ohlcv[tf];
      bars.forEach((bar, index) => {
        if (index === 0) return;
        const delta = bar.time - (bars[index - 1]?.time ?? 0);
        // Real XAUUSD exports include daily 1h rollover closures; spacing is a positive multiple of the period.
        expect(delta).toBeGreaterThanOrEqual(period);
        expect(delta % period).toBe(0);
      });
      expect(bars[0]?.time).toBeGreaterThan(0);
    }
  );

  it('has bars whose high and low contain the open and the close', () => {
    for (const bar of [...snapshot.ohlcv.M5, ...snapshot.ohlcv.M15]) {
      expect(bar.high).toBeGreaterThanOrEqual(Math.max(bar.open, bar.close));
      expect(bar.low).toBeLessThanOrEqual(Math.min(bar.open, bar.close));
      expect(bar.volume).toBeGreaterThan(0);
    }
  });

  it('builds each M15 bar from three contiguous aligned M5 bars', () => {
    snapshot.ohlcv.M15.forEach((bar, index) => {
      const group = snapshot.ohlcv.M5.slice(index * 3, index * 3 + 3);
      expect(bar.time % 900).toBe(0);
      expect(bar.time).toBe(group[0]?.time);
      expect((group[1]?.time ?? 0) - (group[0]?.time ?? 0)).toBe(300);
      expect((group[2]?.time ?? 0) - (group[1]?.time ?? 0)).toBe(300);
      expect(bar.open).toBe(group[0]?.open);
      expect(bar.close).toBe(group[2]?.close);
      expect(bar.high).toBe(Math.max(...group.map((b) => b.high)));
      expect(bar.low).toBe(Math.min(...group.map((b) => b.low)));
    });
    expect(snapshot.ohlcv.M15.at(-1)?.time).toBe(SNAPSHOT_NEWEST_M15_OPEN);
  });

  it('has an EDT channel on the M5 times, upper above mid above lower', () => {
    snapshot.channel.forEach((point, index) => {
      expect(point.time).toBe(snapshot.ohlcv.M5[index]?.time);
      expect(point.upper).toBeGreaterThan(point.mid);
      expect(point.mid).toBeGreaterThan(point.lower);
    });
  });

  it('has events ahead and containment rates in percent', () => {
    expect(snapshot.events.length).toBeGreaterThan(0);
    for (const event of snapshot.events)
      expect(event.inSeconds).toBeGreaterThan(0);
    for (const [source, rate] of snapshot.containment) {
      expect(source).not.toBe('');
      expect(rate).toBeGreaterThanOrEqual(0);
      expect(rate).toBeLessThanOrEqual(100);
    }
  });
});

describe('createSnapshotFetch', () => {
  it('answers the candle route with the newest bars asked for', async () => {
    const response = await ask(
      '/api/market-data/ohlcv?symbol=XAUUSD&timeframe=M15&limit=300'
    );
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.success).toBe(true);
    expect(body.timeframe).toBe('M15');
    expect(body.ohlcv).toHaveLength(300);
    expect(body.metadata).toMatchObject({ bars: 300, source: 'database' });
    expect(body.metadata.timestamp).toBe(SNAPSHOT_NEWEST_M15_OPEN);

    const few = await (
      await ask('/api/market-data/ohlcv?symbol=XAUUSD&timeframe=M5&limit=10')
    ).json();
    expect(few.ohlcv).toHaveLength(10);
    expect(few.ohlcv.at(-1)).toEqual(snapshot.ohlcv.M5.at(-1));
  });

  it('refuses a timeframe or symbol it has no snapshot of', async () => {
    const h4 = await ask('/api/market-data/ohlcv?symbol=XAUUSD&timeframe=H4');
    expect(h4.status).toBe(404);
    expect((await h4.json()).success).toBe(false);
    const eur = await ask('/api/market-data/ohlcv?symbol=EURUSD&timeframe=M5');
    expect(eur.status).toBe(404);
  });

  it('answers the M5 channel route', async () => {
    const body = await (
      await ask('/api/market-data/channel?symbol=XAUUSD&timeframe=M5&limit=900')
    ).json();
    expect(body).toMatchObject({ success: true, timeframe: 'M5' });
    expect(body.points).toHaveLength(900);
    expect(Object.keys(body.points[0]).sort()).toEqual([
      'lower',
      'mid',
      'time',
      'upper',
    ]);
  });

  it('answers the news route with the events counted from now', async () => {
    const { events } = await (await ask('/api/market/economic-events')).json();
    expect(events).toHaveLength(snapshot.events.length);
    expect(events[0].eventTime).toBe(
      NOW / 1000 + (snapshot.events[0]?.inSeconds ?? 0)
    );
    expect(events[0]).toMatchObject({ importance: 'HIGH', currency: 'USD' });
  });

  it('answers the containment route', async () => {
    const { rates } = await (
      await ask('/api/market/indicator-statistics')
    ).json();
    expect(rates).toHaveLength(snapshot.containment.length);
    expect(rates[0]).toMatchObject({ symbol: 'XAUUSD', timeframe: 'M15' });
  });

  it('answers any other route with an empty 404 and never calls the network', async () => {
    const network = jest.fn();
    (globalThis as { fetch: unknown }).fetch = network;
    for (const path of [
      '/api/user/preferences',
      '/api/drawings?symbol=XAUUSD&timeframe=M15',
      '/api/realtime/token',
      '/api/chat/state',
    ]) {
      const response = await ask(path);
      expect(response.status).toBe(404);
    }
    expect(network).not.toHaveBeenCalled();
  });
});
