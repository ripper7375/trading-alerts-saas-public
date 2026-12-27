/**
 * The watcher that takes a suspended account to /account-suspended while the app is in use
 * (components/auth/suspended-account-watcher.tsx, mounted once in app/providers.tsx).
 */
import React from 'react';
import { act, render } from '@testing-library/react';

let mockStatus = 'authenticated';
jest.mock('next-auth/react', () => ({
  useSession: () => ({ status: mockStatus }),
}));

let mockPathname = '/terminal';
jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
}));

const mockLeave = jest.fn();
jest.mock('@/lib/auth/suspended-navigation', () => ({
  goToSuspendedPage: () => mockLeave(),
}));

import { SuspendedAccountWatcher } from '@/components/auth/suspended-account-watcher';
import {
  SUSPENDED_NOTICE_COOKIE,
  SUSPENDED_SEEN_KEY,
  requestSuspensionCheck,
} from '@/lib/auth/account-suspended';

const originalFetch = global.fetch;
const mockFetch = jest.fn();
let suspended = false;
let hidden = false;

async function flush(ms = 0): Promise<void> {
  await act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });
}

async function mount() {
  const view = render(<SuspendedAccountWatcher />);
  await flush();
  return view;
}

/** Forget the check made on arrival, so a test sees only what it triggers. */
function forgetArrival(): void {
  mockFetch.mockClear();
}

beforeEach(() => {
  jest.useFakeTimers();
  mockStatus = 'authenticated';
  mockPathname = '/terminal';
  suspended = false;
  hidden = false;
  mockLeave.mockClear();
  mockFetch.mockReset();
  mockFetch.mockImplementation(async () => ({
    ok: true,
    json: async () => ({ suspended }),
  }));
  global.fetch = mockFetch as unknown as typeof fetch;
  Object.defineProperty(document, 'hidden', {
    configurable: true,
    get: () => hidden,
  });
  sessionStorage.clear();
  document.cookie = `${SUSPENDED_NOTICE_COOKIE}=; Max-Age=0; path=/`;
});

afterEach(() => {
  jest.useRealTimers();
});

afterAll(() => {
  global.fetch = originalFetch;
});

describe('while signed in', () => {
  it('asks on arrival at a page, and stays when the account is fine', async () => {
    await mount();

    expect(mockFetch).toHaveBeenCalledWith('/api/auth/suspension-status', {
      cache: 'no-store',
    });
    expect(mockLeave).not.toHaveBeenCalled();
  });

  it('leaves after a plain click that follows the ban', async () => {
    const view = await mount();
    suspended = true;

    mockPathname = '/settings';
    view.rerender(<SuspendedAccountWatcher />);
    await flush();

    expect(mockLeave).toHaveBeenCalledTimes(1);
  });

  it('leaves within 30 seconds of the ban without any click', async () => {
    await mount();
    suspended = true;

    await flush(29_000);
    expect(mockLeave).not.toHaveBeenCalled();
    await flush(1_000);

    expect(mockLeave).toHaveBeenCalledTimes(1);
  });

  it.each(['focus', 'visibilitychange'])('asks on %s', async (name) => {
    await mount();
    suspended = true;

    await act(async () => {
      (name === 'focus' ? window : document).dispatchEvent(new Event(name));
    });
    await flush();

    expect(mockLeave).toHaveBeenCalledTimes(1);
  });

  it('does not poll a hidden tab', async () => {
    await mount();
    forgetArrival();
    hidden = true;

    await flush(120_000);

    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('asks at once when the realtime socket is dropped, hidden tab or not', async () => {
    await mount();
    forgetArrival();
    hidden = true;
    suspended = true;

    await act(async () => requestSuspensionCheck());
    await flush();

    expect(mockLeave).toHaveBeenCalledTimes(1);
  });

  // The server keeps a ban answer for 2 s, so an answer given just before the ban can be stale.
  it('asks again a moment after the socket is dropped', async () => {
    await mount();

    await act(async () => requestSuspensionCheck());
    await flush();
    expect(mockLeave).not.toHaveBeenCalled();
    suspended = true;
    await flush(3_000);

    expect(mockLeave).toHaveBeenCalledTimes(1);
  });

  it('leaves once, however many answers say so', async () => {
    suspended = true;
    await mount();

    await flush(90_000);

    expect(mockLeave).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the request fails', () => Promise.reject(new Error('offline'))],
    ['the server errs', async () => ({ ok: false, json: async () => ({}) })],
  ])('stays when %s', async (_n, answer) => {
    mockFetch.mockImplementation(answer);
    await mount();

    await flush(30_000);

    expect(mockLeave).not.toHaveBeenCalled();
  });

  it('forgets an earlier notice and visit', async () => {
    document.cookie = `${SUSPENDED_NOTICE_COOKIE}=1; path=/`;
    sessionStorage.setItem(SUSPENDED_SEEN_KEY, '1');

    await mount();

    expect(document.cookie).not.toContain(SUSPENDED_NOTICE_COOKIE);
    expect(sessionStorage.getItem(SUSPENDED_SEEN_KEY)).toBeNull();
  });
});

describe('signed out', () => {
  beforeEach(() => {
    mockStatus = 'unauthenticated';
    mockPathname = '/pricing';
  });

  it('asks nothing of an ordinary visitor', async () => {
    await mount();
    await flush(120_000);
    await act(async () => requestSuspensionCheck());

    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('asks when the session ends under the open page', async () => {
    mockStatus = 'authenticated';
    const view = await mount();
    suspended = true;

    mockStatus = 'unauthenticated';
    view.rerender(<SuspendedAccountWatcher />);
    await flush();

    expect(mockLeave).toHaveBeenCalledTimes(1);
  });

  // A reload or a click after the ban lands on /login, the session cookie possibly gone by then.
  it.each(['/login', '/th/login'])('asks on arriving at %s', async (path) => {
    mockPathname = path;
    suspended = true;

    await mount();

    expect(mockLeave).toHaveBeenCalledTimes(1);
  });

  it('asks on any page when a refusal left the notice', async () => {
    document.cookie = `${SUSPENDED_NOTICE_COOKIE}=1; path=/`;
    suspended = true;

    await mount();

    expect(mockLeave).toHaveBeenCalledTimes(1);
  });

  it('lets someone who saw the suspended page go back to sign-in', async () => {
    mockPathname = '/login';
    sessionStorage.setItem(SUSPENDED_SEEN_KEY, '1');
    document.cookie = `${SUSPENDED_NOTICE_COOKIE}=1; path=/`;
    suspended = true;

    await mount();

    expect(mockFetch).not.toHaveBeenCalled();
    expect(mockLeave).not.toHaveBeenCalled();
  });
});

describe('on the suspended page itself', () => {
  it.each(['authenticated', 'unauthenticated'])(
    'does nothing (%s)',
    async (status) => {
      mockStatus = status;
      mockPathname = '/th/account-suspended';
      document.cookie = `${SUSPENDED_NOTICE_COOKIE}=1; path=/`;
      suspended = true;

      await mount();
      await flush(60_000);

      expect(mockFetch).not.toHaveBeenCalled();
      expect(mockLeave).not.toHaveBeenCalled();
    }
  );
});
