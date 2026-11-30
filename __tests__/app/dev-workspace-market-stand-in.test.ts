/**
 * The sample data behind Panel C on the development preview (`/dev/workspace`): the M5 channel of the
 * M5 Overlay button, the high-impact news row and the containment card. Each answer must have the shape
 * the real route has, or the preview shows an empty space where the product shows data.
 */

import { installMarketStandIn } from '@/app/dev/workspace/market-stand-in';
import { sampleBars } from '@/app/dev/workspace/ohlcv-stand-in';

const NOW = Date.UTC(2026, 8, 30, 3, 2, 0);
const NOW_SECONDS = NOW / 1000;

const realFetch = jest.fn(async () => new Response('from the network'));
let remove: () => void = () => undefined;
let original: typeof fetch;

beforeEach(() => {
  original = window.fetch;
  window.fetch = realFetch as unknown as typeof fetch;
  jest.spyOn(Date, 'now').mockReturnValue(NOW);
  realFetch.mockClear();
  remove = installMarketStandIn();
});

afterEach(() => {
  remove();
  window.fetch = original;
  jest.restoreAllMocks();
});

const read = async (url: string) => {
  const response = await window.fetch(url);
  return { ok: response.ok, body: (await response.json()) as any };
};

describe('the M5 channel of the M5 Overlay button', () => {
  it('answers a line point for every sample M5 bar, with the bars inside the channel', async () => {
    const { ok, body } = await read(
      '/api/market-data/channel?symbol=XAUUSD&timeframe=M5&limit=900'
    );
    expect(ok).toBe(true);
    expect(body).toMatchObject({
      success: true,
      symbol: 'XAUUSD',
      timeframe: 'M5',
      variant: 'best_fit_a',
    });
    const bars = sampleBars(300, 900, NOW_SECONDS);
    expect(body.points.map((p: { time: number }) => p.time)).toEqual(
      bars.map((bar) => bar.time)
    );
    body.points.forEach(
      (p: { upper: number; mid: number; lower: number }, i: number) => {
        const close = bars[i]?.close as number;
        expect(p.upper).toBeGreaterThan(p.mid);
        expect(p.mid).toBeGreaterThan(p.lower);
        expect(close).toBeLessThanOrEqual(p.upper + 0.01);
        expect(close).toBeGreaterThanOrEqual(p.lower - 0.01);
      }
    );
  });
});

describe('the high-impact news row', () => {
  it('lists sample events still to come, soonest first, and says they are samples', async () => {
    const { ok, body } = await read('/api/market/economic-events');
    expect(ok).toBe(true);
    // more than one, so the row can be opened
    expect(body.events.length).toBeGreaterThan(1);
    const times = body.events.map((e: { eventTime: number }) => e.eventTime);
    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(times[0]).toBeGreaterThan(NOW_SECONDS);
    for (const event of body.events) {
      expect(event.eventName).toMatch(/^SAMPLE/);
      expect(event.currency).toBe('USD');
    }
  });

  it('keeps the same times when asked again, so the countdown runs down', async () => {
    const first = await read('/api/market/economic-events');
    jest.spyOn(Date, 'now').mockReturnValue(NOW + 5 * 60 * 1000);
    const second = await read('/api/market/economic-events');
    expect(second.body.events).toEqual(first.body.events);
  });
});

describe('the containment card', () => {
  it('has a percentage for each M15 channel', async () => {
    const { ok, body } = await read('/api/market/indicator-statistics');
    expect(ok).toBe(true);
    expect(body.rates).toHaveLength(7);
    for (const rate of body.rates) {
      expect(rate).toMatchObject({ symbol: 'XAUUSD', timeframe: 'M15' });
      expect(rate.containmentRate).toBeGreaterThan(0);
      expect(rate.containmentRate).toBeLessThanOrEqual(100);
    }
  });
});

describe('every other request', () => {
  it('goes to the network, and removing the stand-in puts the real fetch back', async () => {
    await window.fetch('/api/market-data/ohlcv?timeframe=M5');
    await window.fetch('/api/drawings');
    expect(realFetch).toHaveBeenCalledTimes(2);
    remove();
    expect(window.fetch).toBe(realFetch);
  });
});
