/**
 * useOhlcvDbFeed — the database-backed candlestick feed (Phase 2B).
 *
 * What is held here: the request it makes, the slot-aligned and
 * visibility-aware schedule, one request at a time with a 10 s timeout, and
 * what stays on screen when a request fails.
 */

import { act, renderHook } from '@testing-library/react';
import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';

import { useOhlcvDbFeed } from '@/hooks/use-ohlcv-db-feed';
import { useOhlcvFeed } from '@/hooks/use-ohlcv-feed';

const SLOT_MS = 5 * 60 * 1000;
/** A slot boundary (a multiple of five minutes since the epoch). */
const SLOT0 = 5_900_000 * SLOT_MS;
/** Where each test starts: 10 s into a slot, so the next check is 80 s away. */
const START = SLOT0 + 10_000;
const TO_FIRST_CHECK = 80_000;

const bar = (time: number, close = 2400) => ({
  time,
  open: 2399,
  high: 2402,
  low: 2398,
  close,
  volume: 10,
});

function body(
  bars: ReturnType<typeof bar>[],
  timeframe = 'M5',
  symbol = 'XAUUSD'
) {
  return {
    success: true,
    symbol,
    timeframe,
    ohlcv: bars,
    metadata: {
      timestamp: bars[bars.length - 1]?.time ?? null,
      bars: bars.length,
      bars_requested: 300,
      bars_received: bars.length,
      source: 'database',
    },
  };
}

/** A fetch answer: jsdom here has no `Response`, the hook reads these three. */
const answer = (payload: unknown, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => payload,
});

type Answer = ReturnType<typeof answer>;
type FetchCall = (url: string, init: RequestInit) => Promise<Answer>;

const mockFetch = jest.fn<Promise<Answer>, Parameters<FetchCall>>();
const ORIGINAL_FETCH = global.fetch;

const respondWith = (payload: unknown, status = 200): FetchCall => {
  return async () => answer(payload, status);
};

/** A request that is never answered; it only ends when its signal aborts. */
const hang: FetchCall = (_url, init) =>
  new Promise((_resolve, reject) => {
    init.signal?.addEventListener('abort', () =>
      reject(new DOMException('aborted', 'AbortError'))
    );
  });

const signalOf = (call: number): AbortSignal =>
  mockFetch.mock.calls[call]![1].signal as AbortSignal;

const advance = async (ms: number): Promise<void> => {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
};

let visibility: DocumentVisibilityState = 'visible';
const setVisibility = async (next: DocumentVisibilityState): Promise<void> => {
  visibility = next;
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
    await jest.advanceTimersByTimeAsync(0);
  });
};

const mountFeed = async (
  symbol = 'XAUUSD',
  timeframe = 'M5',
  limit?: number
) => {
  const hook = renderHook(
    (props: { symbol: string; timeframe: string }) =>
      useOhlcvDbFeed(props.symbol, props.timeframe, limit),
    { initialProps: { symbol, timeframe } }
  );
  await advance(0);
  return hook;
};

beforeEach(() => {
  jest.useFakeTimers({ now: START });
  visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => visibility,
  });
  mockFetch.mockReset();
  mockFetch.mockImplementation(respondWith(body([bar(1000), bar(1300)])));
  global.fetch = mockFetch as unknown as typeof fetch;
});

afterEach(() => {
  jest.useRealTimers();
  global.fetch = ORIGINAL_FETCH;
  delete (document as unknown as Record<string, unknown>)['visibilityState'];
});

describe('useOhlcvDbFeed: the first request', () => {
  it('asks the OHLCV route at once for 300 bars of the chart', async () => {
    await mountFeed('XAUUSD', 'M15');

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch.mock.calls[0]![0]).toBe(
      '/api/market-data/ohlcv?symbol=XAUUSD&timeframe=M15&limit=300'
    );
    expect(signalOf(0).aborted).toBe(false);
  });

  it('encodes the symbol and timeframe', async () => {
    await mountFeed('XAU/USD', 'M5&x=1');

    expect(mockFetch.mock.calls[0]![0]).toBe(
      '/api/market-data/ohlcv?symbol=XAU%2FUSD&timeframe=M5%26x%3D1&limit=300'
    );
  });

  // 900 M5 bars span the same 75 hours as 300 M15 bars, so the two stacked
  // panes can be locked to one UTC time anywhere in the M15 history.
  it.each(['M5', 'm5', ' M5 '])(
    'asks for 900 bars of the %j timeframe',
    async (timeframe) => {
      await mountFeed('XAUUSD', timeframe);

      expect(mockFetch.mock.calls[0]![0]).toBe(
        `/api/market-data/ohlcv?symbol=XAUUSD&timeframe=${encodeURIComponent(timeframe)}&limit=900`
      );
    }
  );

  it.each(['M15', 'm15', 'H1', 'M1', 'M50', 'XM5', 'M5&x=1', ''])(
    'asks for 300 bars of the %j timeframe',
    async (timeframe) => {
      await mountFeed('XAUUSD', timeframe);

      expect(mockFetch.mock.calls[0]![0]).toContain('&limit=300');
    }
  );

  it('takes the limit of the new timeframe after a change', async () => {
    const { rerender } = await mountFeed('XAUUSD', 'M15');

    rerender({ symbol: 'XAUUSD', timeframe: 'M5' });
    await advance(0);
    rerender({ symbol: 'XAUUSD', timeframe: 'M15' });
    await advance(0);

    expect(
      mockFetch.mock.calls.map(([url]) => url.split('&limit=')[1])
    ).toEqual(['300', '900', '300']);
  });

  it('keeps asking for 900 M5 bars at each refresh', async () => {
    await mountFeed('XAUUSD', 'M5');

    await advance(TO_FIRST_CHECK);

    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockFetch.mock.calls[1]![0]).toContain('&limit=900');
  });

  it('is loading, without an error, until the answer arrives', async () => {
    mockFetch.mockImplementation(hang);
    const { result } = await mountFeed();

    expect(result.current).toEqual({
      data: null,
      isConnected: false,
      isLoading: true,
      error: null,
      source: 'db',
      lastUpdatedAt: null,
    });
  });

  it('hands out the bars of a successful answer', async () => {
    const { result } = await mountFeed();

    expect(result.current.data?.ohlcv).toEqual([bar(1000), bar(1300)]);
    expect(result.current.data?.symbol).toBe('XAUUSD');
    expect(result.current.data?.timeframe).toBe('M5');
    expect(result.current.data?.metadata.timestamp).toBe(1300);
    expect(result.current.data?.metadata.source).toBe('database');
    expect(result.current.isLoading).toBe(false);
    expect(result.current.isConnected).toBe(true);
    expect(result.current.error).toBeNull();
    expect(result.current.lastUpdatedAt).toBe(START);
  });

  it('stops loading on an answer with no bars (timestamp null)', async () => {
    mockFetch.mockImplementation(respondWith(body([])));
    const { result } = await mountFeed();

    expect(result.current.data?.ohlcv).toEqual([]);
    expect(result.current.data?.metadata.timestamp).toBeNull();
    expect(result.current.isLoading).toBe(false);
    expect(result.current.isConnected).toBe(true);
    expect(result.current.error).toBeNull();
  });
});

describe('useOhlcvDbFeed: a number of bars of its own', () => {
  it('asks for the number of bars it is given', async () => {
    await mountFeed('XAUUSD', 'M15', 720);

    expect(mockFetch.mock.calls[0]![0]).toBe(
      '/api/market-data/ohlcv?symbol=XAUUSD&timeframe=M15&limit=720'
    );
  });

  it('drops the old bars and asks again when only the number changes', async () => {
    const { result, rerender } = renderHook(
      (limit: number) => useOhlcvDbFeed('XAUUSD', 'H1', limit),
      { initialProps: 180 }
    );
    await advance(0);
    expect(result.current.data).not.toBeNull();
    mockFetch.mockImplementation(hang);

    rerender(480);

    expect(result.current.data).toBeNull();
    expect(result.current.isLoading).toBe(true);
    await advance(0);
    expect(mockFetch.mock.calls[1]![0]).toContain('timeframe=H1&limit=480');
  });

  // What counts is the number asked for, whether it was given or not.
  it("keeps its bars when the number given is the timeframe's own", async () => {
    const { result, rerender } = renderHook(
      (limit: number | undefined) => useOhlcvDbFeed('XAUUSD', 'M5', limit),
      { initialProps: undefined as number | undefined }
    );
    await advance(0);

    rerender(900);
    await advance(0);

    expect(result.current.data).not.toBeNull();
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});

describe('useOhlcvDbFeed: slot-aligned refresh', () => {
  it('asks again 90 s after each slot boundary, not before', async () => {
    await mountFeed();

    await advance(TO_FIRST_CHECK - 1);
    expect(mockFetch).toHaveBeenCalledTimes(1);

    await advance(1);
    expect(mockFetch).toHaveBeenCalledTimes(2);

    await advance(SLOT_MS - 1);
    expect(mockFetch).toHaveBeenCalledTimes(2);

    await advance(1);
    expect(mockFetch).toHaveBeenCalledTimes(3);
  });

  it('takes the new bars and the time of the refresh', async () => {
    const { result } = await mountFeed();
    mockFetch.mockImplementation(
      respondWith(body([bar(1300), bar(1600, 2401)]))
    );

    await advance(TO_FIRST_CHECK);

    expect(result.current.data?.ohlcv).toEqual([bar(1300), bar(1600, 2401)]);
    expect(result.current.lastUpdatedAt).toBe(START + TO_FIRST_CHECK);
    expect(result.current.isLoading).toBe(false);
  });

  it('does not lose a check that fell due while a request was open', async () => {
    // Mounted 5 s before the check; the answer arrives 3 s after it.
    jest.setSystemTime(SLOT0 + 85_000);
    mockFetch.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          setTimeout(() => resolve(answer(body([bar(1000)]))), 8_000);
        })
    );
    await mountFeed();

    await advance(7_999);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    // the answer, then the overdue check on the next tick
    await advance(10);

    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('stops asking after unmount', async () => {
    const { unmount } = await mountFeed();

    unmount();
    await advance(SLOT_MS * 3);
    await setVisibility('hidden');
    await setVisibility('visible');

    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});

describe('useOhlcvDbFeed: hidden tab', () => {
  it('does not ask while hidden and asks at once when first shown', async () => {
    visibility = 'hidden';
    const { result } = await mountFeed();

    await advance(SLOT_MS * 2);
    expect(mockFetch).not.toHaveBeenCalled();
    expect(result.current.isLoading).toBe(true);

    await setVisibility('visible');
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(result.current.data).not.toBeNull();
  });

  it('skips the checks while hidden and catches up once on return', async () => {
    await mountFeed();

    await setVisibility('hidden');
    await advance(SLOT_MS * 3);
    expect(mockFetch).toHaveBeenCalledTimes(1);

    await setVisibility('visible');
    expect(mockFetch).toHaveBeenCalledTimes(2);

    // and the schedule is the slot one again
    await advance(SLOT_MS);
    expect(mockFetch).toHaveBeenCalledTimes(3);
  });

  it('does not ask on return when no check was missed', async () => {
    await mountFeed();

    await setVisibility('hidden');
    await advance(30_000);
    await setVisibility('visible');
    expect(mockFetch).toHaveBeenCalledTimes(1);

    await advance(TO_FIRST_CHECK - 30_000);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });
});

describe('useOhlcvDbFeed: timeout and overlap', () => {
  it('aborts a request that is not answered within 10 s', async () => {
    mockFetch.mockImplementation(hang);
    const { result } = await mountFeed();

    await advance(9_999);
    expect(signalOf(0).aborted).toBe(false);

    await advance(1);
    expect(signalOf(0).aborted).toBe(true);
    expect(result.current.isLoading).toBe(false);
    expect(result.current.error).toBe('Request timed out');
  });

  it('never has two requests open', async () => {
    jest.setSystemTime(SLOT0 + 85_000);
    mockFetch.mockImplementation(hang);
    await mountFeed();

    // the 90 s check falls due while the first request is open
    await advance(6_000);
    await setVisibility('hidden');
    await setVisibility('visible');

    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('keeps going after a timeout', async () => {
    mockFetch.mockImplementationOnce(hang);
    const { result } = await mountFeed();

    await advance(10_000);
    await advance(TO_FIRST_CHECK - 10_000);

    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(result.current.data?.ohlcv).toHaveLength(2);
    expect(result.current.error).toBeNull();
  });
});

describe('useOhlcvDbFeed: failures', () => {
  const failures: [string, FetchCall, string][] = [
    [
      'an error status',
      respondWith({ success: false, error: 'Failed to fetch OHLCV data' }, 500),
      'Failed to fetch OHLCV data',
    ],
    [
      '401',
      respondWith({ success: false, error: 'Unauthorized' }, 401),
      'Unauthorized',
    ],
    [
      'an error status whose body is not JSON',
      async () => ({
        ok: false,
        status: 502,
        json: async () => {
          throw new SyntaxError('Unexpected token <');
        },
      }),
      'Failed to fetch OHLCV data',
    ],
    [
      'success false with status 200',
      respondWith({ success: false }),
      'Failed to fetch OHLCV data',
    ],
    [
      'a body without bars',
      respondWith({ success: true }),
      'Failed to fetch OHLCV data',
    ],
    ['a null body', respondWith(null), 'Failed to fetch OHLCV data'],
    [
      'an error status that carries bars',
      respondWith(body([bar(1000)]), 503),
      'Failed to fetch OHLCV data',
    ],
    [
      'a network error',
      async () => {
        throw new TypeError('Failed to fetch');
      },
      'Network error loading chart data',
    ],
  ];

  it.each(failures)(
    'reports %s as an error when there is nothing to show',
    async (_name, call, message) => {
      mockFetch.mockImplementation(call);
      const { result } = await mountFeed();

      expect(result.current.data).toBeNull();
      expect(result.current.error).toBe(message);
      expect(result.current.isLoading).toBe(false);
      expect(result.current.isConnected).toBe(false);
      expect(result.current.lastUpdatedAt).toBeNull();
    }
  );

  it.each(failures)(
    'keeps the bars on screen when a refresh meets %s',
    async (_name, call) => {
      const { result } = await mountFeed();
      const shown = result.current.data;
      mockFetch.mockImplementation(call);

      await advance(TO_FIRST_CHECK);

      expect(mockFetch).toHaveBeenCalledTimes(2);
      expect(result.current.data).toBe(shown);
      expect(result.current.error).toBeNull();
      expect(result.current.isLoading).toBe(false);
      expect(result.current.isConnected).toBe(false);
      expect(result.current.lastUpdatedAt).toBe(START);
    }
  );

  it('recovers at the next check after a first failure', async () => {
    mockFetch.mockImplementationOnce(
      respondWith({ success: false, error: 'Unauthorized' }, 401)
    );
    const { result } = await mountFeed();

    await advance(TO_FIRST_CHECK);

    expect(result.current.error).toBeNull();
    expect(result.current.isConnected).toBe(true);
    expect(result.current.data?.ohlcv).toHaveLength(2);
  });
});

describe('useOhlcvDbFeed: another symbol or timeframe', () => {
  it('drops the old bars at once and loads the new ones', async () => {
    const seen: (string | undefined)[] = [];
    const { result, rerender } = renderHook(
      (props: { timeframe: string }) => {
        const feed = useOhlcvDbFeed('XAUUSD', props.timeframe);
        seen.push(`${props.timeframe}:${feed.data?.timeframe ?? 'none'}`);
        return feed;
      },
      { initialProps: { timeframe: 'M5' } }
    );
    await advance(0);
    mockFetch.mockImplementation(hang);

    rerender({ timeframe: 'M15' });

    // never, not even for one render, the M5 bars under the M15 name
    expect(seen).not.toContain('M15:M5');
    expect(result.current).toEqual({
      data: null,
      isConnected: false,
      isLoading: true,
      error: null,
      source: 'db',
      lastUpdatedAt: null,
    });
    await advance(0);
    expect(mockFetch.mock.calls[1]![0]).toContain('timeframe=M15');
  });

  it('aborts the open request and ignores its late answer', async () => {
    let answerOld: (value: Answer) => void = () => undefined;
    mockFetch.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answerOld = resolve;
        })
    );
    const { result, rerender } = await mountFeed();
    mockFetch.mockImplementation(respondWith(body([bar(9000)], 'M15')));

    rerender({ symbol: 'XAUUSD', timeframe: 'M15' });
    await advance(0);
    expect(signalOf(0).aborted).toBe(true);

    await act(async () => {
      answerOld(answer(body([bar(1)], 'M5')));
      await jest.advanceTimersByTimeAsync(0);
    });

    expect(result.current.data?.timeframe).toBe('M15');
    expect(result.current.data?.ohlcv).toEqual([bar(9000)]);
  });

  it('asks for the new symbol and keeps one schedule', async () => {
    const { rerender } = await mountFeed();

    rerender({ symbol: 'EURUSD', timeframe: 'M5' });
    await advance(0);
    expect(mockFetch.mock.calls[1]![0]).toContain('symbol=EURUSD');

    await advance(TO_FIRST_CHECK);
    expect(mockFetch).toHaveBeenCalledTimes(3);
    expect(mockFetch.mock.calls[2]![0]).toContain('symbol=EURUSD');
  });

  it('aborts the open request on unmount', async () => {
    mockFetch.mockImplementation(hang);
    const { unmount } = await mountFeed();

    unmount();

    expect(signalOf(0).aborted).toBe(true);
  });
});

describe('useOhlcvFeed: the facade', () => {
  it('is the database feed', async () => {
    const { result } = renderHook(() => useOhlcvFeed('XAUUSD', 'M5'));
    await advance(0);

    expect(mockFetch.mock.calls[0]![0]).toBe(
      '/api/market-data/ohlcv?symbol=XAUUSD&timeframe=M5&limit=900'
    );
    expect(result.current.source).toBe('db');
    expect(result.current.data?.ohlcv).toHaveLength(2);
  });

  it('hands the number of bars on', async () => {
    renderHook(() => useOhlcvFeed('XAUUSD', 'H1', 180));
    await advance(0);

    expect(mockFetch.mock.calls[0]![0]).toBe(
      '/api/market-data/ohlcv?symbol=XAUUSD&timeframe=H1&limit=180'
    );
  });
});
