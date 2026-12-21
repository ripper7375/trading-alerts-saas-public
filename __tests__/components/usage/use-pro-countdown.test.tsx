import { act, renderHook } from '@testing-library/react';

const mockRefresh = jest.fn();
jest.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));

import {
  BACKOFF_STEPS_MS,
  PRO_COUNTDOWN_ENDPOINT,
  backoffDelayMs,
  computeSkewMs,
  msUntilNextSecond,
  resyncDelayMs,
  useProCountdown,
} from '@/components/usage/use-pro-countdown';
import { breakdown } from '@/lib/billing/pro-countdown/breakdown';
import type { ActiveProCountdownSnapshot } from '@/lib/billing/pro-countdown/types';

const T0 = '2026-12-21T05:44:18.250Z';

const ACTIVE: ActiveProCountdownSnapshot = {
  version: 1,
  serverNow: '2026-12-21T05:44:18.000Z',
  state: 'ACTIVE',
  endsAt: '2027-04-08T18:00:00.000Z',
  expiringAt: '2027-04-05T18:00:00.000Z',
  accessEndsAt: '2027-04-08T18:50:00.000Z',
};

const NONE = {
  version: 1,
  serverNow: '2026-12-21T05:44:48.000Z',
  state: 'NONE',
  endsAt: null,
  expiringAt: null,
  accessEndsAt: null,
};

const mockFetch = jest.fn();

/**
 * A minimal stand-in for `Response`: the polyfilled one reads its body through
 * stream timers that fake timers never release.
 */
function fakeResponse(
  status: number,
  body: unknown,
  headers: Record<string, string> = {}
) {
  const lower = Object.fromEntries(
    Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])
  );
  return {
    status,
    ok: status >= 200 && status < 300,
    headers: { get: (name: string) => lower[name.toLowerCase()] ?? null },
    json: () => Promise.resolve(body),
  };
}

function respond(
  status: number,
  body: unknown,
  headers?: Record<string, string>
): void {
  mockFetch.mockImplementation(() =>
    Promise.resolve(fakeResponse(status, body, headers))
  );
}
/** An ACTIVE answer for the current fake time with the end date moved. */
function active(
  endsAt: string,
  serverOffsetMs = 0
): ActiveProCountdownSnapshot {
  return {
    ...ACTIVE,
    serverNow: new Date(Date.now() + serverOffsetMs).toISOString(),
    endsAt,
    expiringAt: new Date(Date.parse(endsAt) - 72 * 3_600_000).toISOString(),
    accessEndsAt: new Date(Date.parse(endsAt) + 50 * 60_000).toISOString(),
  };
}

/** Answers every call with an ACTIVE snapshot built at call time. */
function respondActive(endsAt: string, serverOffsetMs = 0): void {
  mockFetch.mockImplementation(() =>
    Promise.resolve(fakeResponse(200, active(endsAt, serverOffsetMs)))
  );
}
let visibility: 'visible' | 'hidden' = 'visible';
function setVisibility(next: 'visible' | 'hidden'): void {
  visibility = next;
  document.dispatchEvent(new Event('visibilitychange'));
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

function mount(initial = ACTIVE) {
  return renderHook(() => useProCountdown(initial));
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(new Date(T0));
  jest.spyOn(Math, 'random').mockReturnValue(0.5);
  mockRefresh.mockReset();
  mockFetch.mockReset();
  global.fetch = mockFetch as unknown as typeof fetch;
  respond(200, ACTIVE);
  visibility = 'visible';
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    get: () => visibility,
  });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('pure helpers', () => {
  it('computeSkewMs', () => {
    expect(computeSkewMs(0, 20_000, 30_000)).toBe(0);
    expect(computeSkewMs(0, 40_000, 30_000)).toBe(-40_000);
    expect(computeSkewMs(1_000, 0, 2_000, 400)).toBe(0);
    expect(computeSkewMs(5_000, 0, 2_000, 400)).toBe(5_200);
  });

  it('msUntilNextSecond', () => {
    expect(msUntilNextSecond(Date.parse('2026-12-21T05:44:18.250Z'))).toBe(750);
    expect(msUntilNextSecond(Date.parse('2026-12-21T05:44:18.000Z'))).toBe(
      1000
    );
    expect(msUntilNextSecond(Date.parse('2026-12-21T05:44:19.999Z'))).toBe(1);
  });

  it('resyncDelayMs', () => {
    expect(resyncDelayMs(0.5)).toBe(30_000);
    expect(resyncDelayMs(0)).toBe(27_000);
    expect(resyncDelayMs(1)).toBe(33_000);
  });

  it('backoffDelayMs', () => {
    expect([1, 2, 3, 4, 9].map(backoffDelayMs)).toEqual([
      30_000, 60_000, 120_000, 300_000, 300_000,
    ]);
    expect([...BACKOFF_STEPS_MS]).toEqual([30_000, 60_000, 120_000, 300_000]);
  });
});

describe('useProCountdown', () => {
  it('follows the server clock after mount when the device is 10 minutes ahead', async () => {
    jest.setSystemTime(new Date(Date.parse(T0) + 10 * 60_000));
    const { result } = mount();
    const server = Date.parse(ACTIVE.serverNow);
    expect(Math.abs(result.current.nowMs - server)).toBeLessThan(1000);
    await advance(1000);
    expect(Math.abs(result.current.nowMs - (server + 1000))).toBeLessThan(1000);
  });

  it('treats a gap under 30 s as network noise', () => {
    jest.setSystemTime(new Date(Date.parse(ACTIVE.serverNow) + 20_000));
    const { result } = mount();
    expect(result.current.nowMs).toBe(Date.now());
  });

  it('ticks on whole seconds', async () => {
    const { result } = mount();
    const end = Date.parse(ACTIVE.endsAt);
    await advance(749);
    expect(result.current.nowMs).toBe(Date.parse(T0));
    await advance(1);
    expect(result.current.nowMs).toBe(Date.parse('2026-12-21T05:44:19.000Z'));
    expect(result.current.breakdown).toEqual(
      breakdown(result.current.nowMs, end)
    );
  });

  it('stops every timer while hidden and resumes on return', async () => {
    mount();
    act(() => setVisibility('hidden'));
    expect(jest.getTimerCount()).toBe(0);
    await advance(600_000);
    expect(mockFetch).not.toHaveBeenCalled();
    act(() => setVisibility('visible'));
    await advance(0);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBeGreaterThan(0);
  });

  it('re-syncs every 30 s', async () => {
    mount();
    await advance(29_999);
    expect(mockFetch).not.toHaveBeenCalled();
    await advance(1);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(mockFetch).toHaveBeenCalledWith(
      PRO_COUNTDOWN_ENDPOINT,
      expect.objectContaining({ cache: 'no-store' })
    );
  });

  it('keeps 5 s between calls', async () => {
    mount();
    await advance(1000);
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await advance(0);
    expect(mockFetch).not.toHaveBeenCalled();
    await advance(5000);
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await advance(0);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('corrects a re-sync only beyond 2 s', async () => {
    respondActive(ACTIVE.endsAt, 1500);
    const { result } = mount();
    await advance(30_000);
    expect(result.current.nowMs).toBe(Date.now());

    mockFetch.mockClear();
    respondActive(ACTIVE.endsAt, 5000);
    await advance(30_000);
    expect(Math.abs(result.current.nowMs - (Date.now() + 5000))).toBeLessThan(
      1000
    );
  });

  it('shows the added chip for 12 s', async () => {
    const { result } = mount();
    respondActive('2027-05-08T18:00:00.000Z');
    await advance(30_000);
    expect(result.current.added).toEqual({
      id: expect.any(Number),
      amount: { unit: 'day', value: 30 },
    });
    expect(result.current.snapshot.endsAt).toBe('2027-05-08T18:00:00.000Z');
    await advance(11_999);
    expect(result.current.added).not.toBeNull();
    await advance(1);
    expect(result.current.added).toBeNull();
  });

  it('ignores a move under an hour silently', async () => {
    const { result } = mount();
    respondActive('2027-04-08T18:59:00.000Z');
    await advance(30_000);
    expect(result.current.snapshot.endsAt).toBe('2027-04-08T18:59:00.000Z');
    expect(result.current.added).toBeNull();
  });

  it('notes a move backwards', async () => {
    const { result } = mount();
    respondActive('2027-04-07T18:00:00.000Z');
    await advance(30_000);
    expect(result.current.dateChanged).toBe(true);
    await advance(12_000);
    expect(result.current.dateChanged).toBe(false);
  });

  it('refreshes the page once for NONE answers', async () => {
    mount();
    respond(200, NONE);
    await advance(30_000);
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    await advance(6_000);
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await advance(0);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    await advance(30_000);
    expect(mockRefresh).toHaveBeenCalledTimes(2);
  });

  it('refreshes the page on 401, once under the same guard', async () => {
    mount();
    respond(401, { code: 'UNAUTHORIZED' });
    await advance(30_000);
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    await advance(30_000);
    expect(mockRefresh).toHaveBeenCalledTimes(2);
    await advance(60_000);
    expect(mockRefresh.mock.calls.length).toBeLessThanOrEqual(4);
  });

  it('obeys Retry-After on 429', async () => {
    mount();
    respond(429, { code: 'RATE_LIMITED' }, { 'retry-after': '90' });
    await advance(30_000);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    await advance(89_999);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('falls back to the first backoff step on a garbage Retry-After', async () => {
    mount();
    respond(429, { code: 'RATE_LIMITED' }, { 'retry-after': 'abc' });
    await advance(30_000);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    await advance(29_999);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('caps a huge Retry-After at the longest backoff step', async () => {
    mount();
    respond(429, { code: 'RATE_LIMITED' }, { 'retry-after': '86400' });
    await advance(30_000);
    await advance(300_000);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('refreshes the page once when time is added', async () => {
    mount();
    respondActive('2027-05-08T18:00:00.000Z');
    await advance(30_000);
    expect(mockRefresh).toHaveBeenCalledTimes(1);

    // a further addition soon after: the 30 s guard keeps the count at one
    respondActive('2027-06-08T18:00:00.000Z');
    await advance(6_000);
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await advance(0);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockRefresh).toHaveBeenCalledTimes(1);
  });

  it('does not refresh for a move under an hour or backwards', async () => {
    mount();
    respondActive('2027-04-08T18:59:00.000Z');
    await advance(30_000);
    respondActive('2027-04-07T18:00:00.000Z');
    await advance(30_000);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    expect(mockRefresh).not.toHaveBeenCalled();
  });

  it('does not count a re-sync aborted by hiding the tab as a failure', async () => {
    mockFetch.mockImplementationOnce(
      (_url: string, init: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () =>
            reject(new DOMException('aborted', 'AbortError'))
          );
        })
    );
    mount();
    await advance(30_000); // the first re-sync is now in flight
    act(() => setVisibility('hidden')); // aborts it
    await advance(6_000);
    respond(500, { code: 'SNAPSHOT_FAILED' });
    act(() => setVisibility('visible')); // one real failure follows
    await advance(0);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    await advance(29_999);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    await advance(1); // first backoff step, not the second
    expect(mockFetch).toHaveBeenCalledTimes(3);
  });

  it('backs off on 5xx and marks stale', async () => {
    const { result } = mount();
    respond(500, { code: 'SNAPSHOT_FAILED' });
    await advance(30_000); // first call
    expect(mockFetch).toHaveBeenCalledTimes(1);
    await advance(29_999);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    await advance(1); // +30 s
    expect(mockFetch).toHaveBeenCalledTimes(2);
    await advance(60_000);
    expect(mockFetch).toHaveBeenCalledTimes(3);
    await advance(120_000);
    expect(mockFetch).toHaveBeenCalledTimes(4);
    await advance(299_999);
    expect(mockFetch).toHaveBeenCalledTimes(4);
    await advance(1);
    expect(mockFetch).toHaveBeenCalledTimes(5);
    expect(result.current.stale).toBe(false); // 540 s after mount
    await advance(60_000);
    expect(result.current.stale).toBe(true); // 600 s without a success

    respondActive(ACTIVE.endsAt);
    await advance(300_000);
    expect(result.current.stale).toBe(false);
    mockFetch.mockClear();
    await advance(30_000);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });
});

describe('wake (push signal)', () => {
  type Mounted = ReturnType<typeof mount>;
  const wake = (result: Mounted['result']): void => {
    act(() => {
      result.current.wake();
    });
  };

  it('re-syncs at once when the 5 s gap allows', async () => {
    const { result } = mount();
    await advance(6_000);
    expect(mockFetch).not.toHaveBeenCalled();
    wake(result);
    await advance(0);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('inside the gap makes one call at the end of it', async () => {
    const { result } = mount();
    await advance(1_000);
    wake(result);
    await advance(3_999);
    expect(mockFetch).not.toHaveBeenCalled();
    await advance(1);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('a burst inside the gap makes one call, at the end of it', async () => {
    const { result } = mount();
    await advance(1_000);
    for (let i = 0; i < 5; i += 1) wake(result);
    await advance(3_999);
    expect(mockFetch).not.toHaveBeenCalled();
    await advance(1);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    await advance(10_000);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('a burst when the gap allows makes one call now and at most one follow-up', async () => {
    const { result } = mount();
    await advance(6_000);
    for (let i = 0; i < 5; i += 1) wake(result);
    await advance(0);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    await advance(5_000);
    expect(mockFetch).toHaveBeenCalledTimes(2);
    await advance(10_000);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });
  it('a signal during a call causes one follow-up after the gap', async () => {
    let release: (value: unknown) => void = () => {};
    mockFetch.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        })
    );
    const { result } = mount();
    await advance(6_000);
    wake(result);
    await advance(0);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    wake(result);
    wake(result);
    release(fakeResponse(200, ACTIVE));
    await advance(0);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    await advance(4_999);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    await advance(1);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('is ignored while hidden', async () => {
    const { result } = mount();
    act(() => setVisibility('hidden'));
    wake(result);
    await advance(60_000);
    expect(mockFetch).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('is ignored while the last call failed (the backoff is in charge)', async () => {
    const { result } = mount();
    respond(500, { code: 'SNAPSHOT_FAILED' });
    await advance(30_000);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    await advance(10_000);
    wake(result);
    await advance(0);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    await advance(20_000);
    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('keeps one identity and does nothing after unmount', async () => {
    const { result, rerender, unmount } = mount();
    const first = result.current.wake;
    await advance(1_000);
    rerender();
    expect(result.current.wake).toBe(first);
    unmount();
    await advance(6_000);
    act(() => {
      first();
    });
    await advance(0);
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
