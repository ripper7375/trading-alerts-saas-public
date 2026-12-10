/**
 * Presentation mode of the trading workspace (plan TA-P1, `/terminal-ads`).
 *
 * What is held here: inside a `PresentationProvider` the market hooks read the injected fetch and
 * never the network (the real `fetch` is a spy that must stay unused), the M5 overlay preference
 * starts on without a request, and outside the provider every hook still calls `fetch` as before.
 */

import { act, renderHook, waitFor } from '@testing-library/react';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import type { ReactNode } from 'react';

import { useMtfPreference } from '@/components/charts/mtf/useMtfPreference';
import { useContainmentRates } from '@/components/market-sessions/useContainmentRates';
import { useUpcomingEvents } from '@/components/market-sessions/useUpcomingEvents';
import {
  PresentationProvider,
  usePresentation,
} from '@/components/workspace/presentation-context';
import { useOhlcvDbFeed } from '@/hooks/use-ohlcv-db-feed';

const answer = (payload: unknown, status = 200) =>
  ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  }) as unknown as Response;

const bar = (time: number) => ({
  time,
  open: 1,
  high: 2,
  low: 0.5,
  close: 1.5,
  volume: 1,
});

let network: jest.Mock;
let injected: jest.Mock;

function wrapper({ children }: { children: ReactNode }) {
  return (
    <PresentationProvider value={{ fetchMarket: injected as typeof fetch }}>
      {children}
    </PresentationProvider>
  );
}

beforeEach(() => {
  network = jest.fn(() =>
    Promise.reject(new Error('network must stay unused'))
  );
  (globalThis as { fetch: unknown }).fetch = network;
  injected = jest.fn((input: unknown) => {
    const url = String(input);
    if (url.startsWith('/api/market-data/ohlcv')) {
      return Promise.resolve(
        answer({ success: true, ohlcv: [bar(100), bar(400)] })
      );
    }
    if (url.startsWith('/api/market/economic-events')) {
      return Promise.resolve(answer({ events: [{ eventName: 'x' }] }));
    }
    if (url.startsWith('/api/market/indicator-statistics')) {
      return Promise.resolve(answer({ rates: [{ source: 'a' }] }));
    }
    return Promise.resolve(answer({}, 404));
  });
});

afterEach(() => jest.restoreAllMocks());

describe('usePresentation', () => {
  it('is null outside a provider', () => {
    const { result } = renderHook(() => usePresentation());
    expect(result.current).toBeNull();
  });
});

describe('inside presentation mode', () => {
  it('reads the candles from the injected fetch', async () => {
    const { result } = renderHook(() => useOhlcvDbFeed('XAUUSD', 'M5', 2), {
      wrapper,
    });
    await waitFor(() => expect(result.current.data?.ohlcv).toHaveLength(2));
    expect(injected).toHaveBeenCalledTimes(1);
    expect(String(injected.mock.calls[0]?.[0])).toContain(
      '/api/market-data/ohlcv?symbol=XAUUSD&timeframe=M5&limit=2'
    );
    expect(network).not.toHaveBeenCalled();
  });

  it('reads the news and the containment rates from the injected fetch', async () => {
    const events = renderHook(() => useUpcomingEvents(), { wrapper });
    const rates = renderHook(() => useContainmentRates(), { wrapper });
    await waitFor(() => expect(events.result.current).toHaveLength(1));
    await waitFor(() => expect(rates.result.current).toHaveLength(1));
    expect(network).not.toHaveBeenCalled();
  });

  it('starts the M5 overlay on and neither reads nor saves the preference', async () => {
    const { result } = renderHook(() => useMtfPreference(true), { wrapper });
    expect(result.current.enabled).toBe(true);
    await act(async () => {
      result.current.setEnabled(false);
    });
    expect(result.current.enabled).toBe(false);
    expect(result.current.isSaving).toBe(false);
    expect(network).not.toHaveBeenCalled();
    expect(injected).not.toHaveBeenCalled();
  });
});

describe('outside presentation mode', () => {
  it('still reads the preference from the network and starts the overlay off', async () => {
    network.mockImplementation(() =>
      Promise.resolve(answer({ preferences: { m5OnM15: false } }))
    );
    const { result } = renderHook(() => useMtfPreference(true));
    expect(result.current.enabled).toBe(false);
    await waitFor(() => expect(network).toHaveBeenCalledTimes(1));
    expect(String(network.mock.calls[0]?.[0])).toBe('/api/user/preferences');
  });

  it('still reads the candles from the network', async () => {
    network.mockImplementation(() =>
      Promise.resolve(answer({ success: true, ohlcv: [bar(100)] }))
    );
    const { result } = renderHook(() => useOhlcvDbFeed('XAUUSD', 'M5', 1));
    await waitFor(() => expect(result.current.data?.ohlcv).toHaveLength(1));
    expect(network).toHaveBeenCalledTimes(1);
  });
});
