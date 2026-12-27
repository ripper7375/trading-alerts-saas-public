import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterAll, beforeEach, describe, expect, it } from '@jest/globals';

import {
  ConsentProvider,
  useConsent,
} from '@/components/consent/consent-provider';
import { MetaPixelTracker } from '@/components/tracking/meta-pixel';
import type { ConsentRecord } from '@/lib/consent/consent';
import { hasBrowserConsent } from '@/lib/tracking/browser-gate';
import { ATTRIBUTION_STORAGE_KEY } from '@/lib/tracking/events';

/**
 * TA-T3: nothing of Meta exists before Accept or after Reject; after Accept the Pixel loads once,
 * reports PageView (browser only) on pages that are safe to name, and its ViewContent carries the id
 * the server is given.
 */

let mockPathname = '/terminal-ads';
let mockSession: { data: unknown; status: string } = {
  data: null,
  status: 'unauthenticated',
};

jest.mock('next/navigation', () => ({
  usePathname: () => mockPathname,
}));
jest.mock('next-auth/react', () => ({
  useSession: () => mockSession,
}));

const PIXEL_SRC = 'https://connect.facebook.net/en_US/fbevents.js';
const env = process.env as Record<string, string | undefined>;
const fetchMock = jest.fn();

type PixelWindow = Window & {
  fbq?: {
    queue: unknown[][];
    disablePushState?: boolean;
    callMethod?: (...args: unknown[]) => void;
  };
  _fbq?: unknown;
};

const pixelWindow = (): PixelWindow => window as unknown as PixelWindow;
const scripts = (): NodeListOf<HTMLScriptElement> =>
  document.querySelectorAll(`script[src="${PIXEL_SRC}"]`);
const calls = (): unknown[][] => pixelWindow().fbq?.queue ?? [];
const tracked = (): unknown[][] => calls().filter((c) => c[0] === 'track');
const views = (): unknown[][] =>
  tracked().filter((c) => c[1] === 'ViewContent');
const pageViews = (): unknown[][] =>
  tracked().filter((c) => c[1] === 'PageView');

let mockReferrer = '';
Object.defineProperty(document, 'referrer', {
  configurable: true,
  get: () => mockReferrer,
});

/** Stands in for the loaded library: later calls go to it instead of the queue. */
function libraryArrives(): unknown[][] {
  const received: unknown[][] = [];
  pixelWindow().fbq!.callMethod = (...args) => received.push(args);
  return received;
}

async function goTo(
  view: Awaited<ReturnType<typeof mount>>,
  url: string
): Promise<void> {
  window.history.replaceState({}, '', url);
  mockPathname = url.split('?')[0]!;
  await act(async () => view.rerender(tree(ACCEPTED)));
}

function sent(url: string): Record<string, string>[] {
  return fetchMock.mock.calls
    .filter(([called]) => called === url)
    .map(([, init]) => JSON.parse((init as RequestInit).body as string));
}

function Buttons(): React.JSX.Element {
  const { saveConsent } = useConsent();
  return (
    <>
      <button onClick={() => void saveConsent('accept')}>accept</button>
      <button onClick={() => void saveConsent('reject')}>reject</button>
    </>
  );
}

function tree(initialConsent: ConsentRecord | null) {
  return (
    <ConsentProvider initialConsent={initialConsent}>
      <MetaPixelTracker />
      <Buttons />
    </ConsentProvider>
  );
}

async function mount(initialConsent: ConsentRecord | null = null) {
  let view!: ReturnType<typeof render>;
  await act(async () => {
    view = render(tree(initialConsent));
  });
  return view;
}

async function press(name: string): Promise<void> {
  await act(async () => {
    fireEvent.click(screen.getByText(name));
  });
}

const ACCEPTED: ConsentRecord = { version: 'v1', choice: 'accept' };

beforeEach(() => {
  mockReferrer = '';
  mockPathname = '/terminal-ads';
  mockSession = { data: null, status: 'unauthenticated' };
  env['NEXT_PUBLIC_META_PIXEL_ID'] = '1234567890';
  delete pixelWindow().fbq;
  delete pixelWindow()._fbq;
  scripts().forEach((script) => script.remove());
  window.sessionStorage.clear();
  document.cookie = '_fbp=; Max-Age=0; path=/';
  document.cookie = '_fbc=; Max-Age=0; path=/';
  document.cookie = 'dt_consent=; Max-Age=0; path=/';
  window.history.replaceState({}, '', '/terminal-ads?utm_source=meta&fbclid=X');
  fetchMock.mockReset();
  fetchMock.mockResolvedValue({ ok: true });
  global.fetch = fetchMock as never;
});

afterAll(() => {
  delete env['NEXT_PUBLIC_META_PIXEL_ID'];
});

describe('before consent', () => {
  it('loads nothing, calls nothing, and keeps the campaign in sessionStorage', async () => {
    mockSession = { data: { user: { id: 'u1' } }, status: 'authenticated' };
    await mount(null);

    expect(scripts()).toHaveLength(0);
    expect(pixelWindow().fbq).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(window.sessionStorage.getItem(ATTRIBUTION_STORAGE_KEY)).toContain(
      'meta'
    );
  });

  it('asks again, loading nothing, for an Accept of an older policy', async () => {
    await mount({ version: 'v0', choice: 'accept' });

    expect(scripts()).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('after Reject: still nothing of Meta, and the campaign is gone', async () => {
    await mount(null);
    await press('reject');

    expect(scripts()).toHaveLength(0);
    expect(pixelWindow().fbq).toBeUndefined();
    expect(sent('/api/tracking/event')).toEqual([]);
    expect(window.sessionStorage.getItem(ATTRIBUTION_STORAGE_KEY)).toBeNull();
  });

  it('keeps nothing for a visitor who rejected earlier', async () => {
    document.cookie = '_fbp=fb.1.1.2; path=/';
    await mount({ version: 'v1', choice: 'reject' });

    expect(window.sessionStorage.getItem(ATTRIBUTION_STORAGE_KEY)).toBeNull();
    expect(document.cookie).not.toContain('_fbp');
  });
});

describe('after Accept', () => {
  it('loads the Pixel once and sends ViewContent with one id to Meta and the server', async () => {
    await mount(null);
    await press('accept');

    expect(scripts()).toHaveLength(1);
    expect(pixelWindow().fbq!.disablePushState).toBe(true);
    expect(calls().slice(0, 2)).toEqual([
      ['set', 'autoConfig', false, '1234567890'],
      ['init', '1234567890'],
    ]);
    const [event] = sent('/api/tracking/event');
    expect(event).toMatchObject({
      eventName: 'ViewContent',
      path: '/terminal-ads',
      utm_source: 'meta',
      fbclid: 'X',
      fbc: expect.stringMatching(/^fb\.1\.\d+\.X$/),
    });
    expect(tracked()).toEqual([
      ['track', 'PageView'],
      ['track', 'ViewContent', {}, { eventID: event!['eventId'] }],
    ]);
    expect(sent('/api/tracking/event')).toHaveLength(1);
    expect(sent('/api/tracking/identify')).toEqual([]);
  });

  it('reports other pages as PageView to Meta only, never to the server', async () => {
    mockPathname = '/pricing';
    await mount(ACCEPTED);

    expect(scripts()).toHaveLength(1);
    expect(tracked()).toEqual([['track', 'PageView']]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('counts no content view on the quota path', async () => {
    mockPathname = '/terminal-ads/preview-used';
    await mount(ACCEPTED);

    expect(views()).toEqual([]);
    expect(pageViews()).toHaveLength(1);
  });

  it('still records the view for the server when no Pixel is configured', async () => {
    delete env['NEXT_PUBLIC_META_PIXEL_ID'];
    await mount(ACCEPTED);

    expect(scripts()).toHaveLength(0);
    expect(pixelWindow().fbq).toBeUndefined();
    expect(sent('/api/tracking/event')).toHaveLength(1);
  });

  it('fires nothing when another tab has since rejected', async () => {
    document.cookie = 'dt_consent=v1%3Areject; path=/';
    await mount(ACCEPTED);

    expect(scripts()).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('on withdrawal revokes the Pixel, clears its cookies and stops', async () => {
    const view = await mount(ACCEPTED);
    document.cookie = '_fbp=fb.1.1.2; path=/';
    document.cookie = '_fbc=fb.1.1.x; path=/';

    await press('reject');
    mockPathname = '/pricing';
    await act(async () => view.rerender(tree(ACCEPTED)));
    mockPathname = '/terminal-ads';
    await act(async () => view.rerender(tree(ACCEPTED)));

    expect(calls()).toContainEqual(['consent', 'revoke']);
    expect(views()).toHaveLength(1);
    expect(pageViews()).toHaveLength(1);
    expect(sent('/api/tracking/event')).toHaveLength(1);
    expect(document.cookie).not.toContain('_fb');
    expect(window.sessionStorage.getItem(ATTRIBUTION_STORAGE_KEY)).toBeNull();
  });

  it('stops the moment Reject is pressed, before the server has answered', async () => {
    mockPathname = '/pricing';
    const view = await mount(ACCEPTED);
    fetchMock.mockReturnValue(new Promise(() => undefined));

    await press('reject');
    mockPathname = '/terminal-ads';
    await act(async () => view.rerender(tree(ACCEPTED)));

    expect(calls()).toContainEqual(['consent', 'revoke']);
    expect(tracked()).toEqual([['track', 'PageView']]); // from before Reject
    expect(sent('/api/tracking/event')).toEqual([]);
  });

  it('carries on when the Reject could not be saved', async () => {
    mockPathname = '/pricing';
    await mount(ACCEPTED);
    fetchMock.mockResolvedValue({ ok: false });

    await press('reject');

    expect(calls()).toContainEqual(['consent', 'grant']);
  });

  it('grants again, without a second script, when consent comes back', async () => {
    await mount(ACCEPTED);
    await press('reject');
    await press('accept');

    expect(calls()).toContainEqual(['consent', 'grant']);
    expect(scripts()).toHaveLength(1);
    expect(views()).toHaveLength(2);
    expect(pageViews()).toHaveLength(2);
  });
});

describe('PageView', () => {
  it('follows client navigation, once per page', async () => {
    mockPathname = '/';
    window.history.replaceState({}, '', '/');
    const view = await mount(ACCEPTED);
    const received = libraryArrives();

    await goTo(view, '/pricing');
    await goTo(view, '/pricing');
    await goTo(view, '/about');

    expect(received).toEqual([
      ['track', 'PageView'],
      ['track', 'PageView'],
    ]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    '/admin',
    '/verify-email?token=t',
    '/reset-password?token=t',
    '/th/reset-password',
    '/forgot-password',
    '/verify-2fa',
    '/account-suspended',
    '/settings/account',
    '/api/trial/no-card/line/callback?code=c&state=s',
    '/api/reseller/integrations/youtube/callback?code=c&state=s',
    '/checkout/transfer/DT23456789AB',
    '/checkout/return?payment_id=D-1',
    '/redeem',
    '/th/redeem',
    '/redeem?code=DAVIN-TON-ABCDEFGHJK',
  ])('loads nothing when the visit starts on %s', async (url) => {
    window.history.replaceState({}, '', url);
    mockPathname = url.split('?')[0]!;
    await mount(ACCEPTED);

    expect(scripts()).toHaveLength(0);
    expect(pixelWindow().fbq).toBeUndefined();
  });

  it('stays silent on a sensitive page reached later, and resumes after it', async () => {
    mockPathname = '/pricing';
    window.history.replaceState({}, '', '/pricing');
    const view = await mount(ACCEPTED);
    const received = libraryArrives();

    await goTo(view, '/settings/account');
    expect(received).toEqual([]);
    await goTo(view, '/pricing');

    expect(received).toEqual([['track', 'PageView']]);
  });

  it('withdraws what is still queued before the library can read a sensitive address', async () => {
    mockPathname = '/pricing';
    window.history.replaceState({}, '', '/pricing');
    const view = await mount(ACCEPTED);
    expect(pageViews()).toHaveLength(1);

    await goTo(view, '/settings/account');

    expect(tracked()).toEqual([]);
  });

  it('loads nothing after arriving from the reseller pass page', async () => {
    mockReferrer = `${window.location.origin}/redeem?code=DAVIN-TON-ABCDEFGHJK`;
    mockPathname = '/pricing';
    window.history.replaceState({}, '', '/pricing');
    await mount(ACCEPTED);

    expect(scripts()).toHaveLength(0);
  });

  it('loads nothing after arriving from a page whose address carried a token', async () => {
    mockReferrer = `${window.location.origin}/reset-password?token=t`;
    mockPathname = '/login';
    window.history.replaceState({}, '', '/login');
    await mount(ACCEPTED);

    expect(scripts()).toHaveLength(0);
  });

  it('does not mind another site as the referrer', async () => {
    mockReferrer = 'https://l.facebook.com/';
    await mount(ACCEPTED);

    expect(pageViews()).toHaveLength(1);
  });

  it('still tells the server about a view the Pixel may not report', async () => {
    window.history.replaceState({}, '', '/terminal-ads?email=a%40b.co');
    await mount(ACCEPTED);

    expect(scripts()).toHaveLength(0);
    expect(sent('/api/tracking/event')).toHaveLength(1);
  });
});

describe('identify', () => {
  beforeEach(() => {
    mockPathname = '/dashboard';
    mockSession = { data: { user: { id: 'u1' } }, status: 'authenticated' };
  });

  it('runs once per browser session for a signed-in, consented visitor', async () => {
    const view = await mount(ACCEPTED);
    view.unmount();
    await mount(ACCEPTED);

    expect(sent('/api/tracking/identify')).toEqual([
      expect.objectContaining({ landingPath: expect.any(String) }),
    ]);
    expect(JSON.stringify(sent('/api/tracking/identify'))).not.toContain('u1');
  });

  it('tries again after a failure', async () => {
    fetchMock.mockResolvedValue({ ok: false });
    const view = await mount(ACCEPTED);
    view.unmount();
    await mount(ACCEPTED);

    expect(sent('/api/tracking/identify')).toHaveLength(2);
  });

  it('runs again for another account in the same tab', async () => {
    const view = await mount(ACCEPTED);
    mockSession = { data: { user: { id: 'u2' } }, status: 'authenticated' };
    await act(async () => view.rerender(tree(ACCEPTED)));

    expect(sent('/api/tracking/identify')).toHaveLength(2);
  });
});

describe('queued preview events (TA-T4)', () => {
  it('drops queued trackCustom calls too on an address Meta may not be told', async () => {
    const view = await mount(ACCEPTED);
    (pixelWindow().fbq as unknown as (...args: unknown[]) => void)(
      'trackCustom',
      'SignupIntent'
    );
    expect(calls().some((c) => c[0] === 'trackCustom')).toBe(true);

    await goTo(view, '/reset-password?token=abc');

    expect(calls().some((c) => c[0] === 'trackCustom')).toBe(false);
    expect(tracked()).toEqual([]);
  });
});

describe('preview events while a Reject is being saved (TA-T4)', () => {
  it('closes the browser gate at the press, though the cookie still says accept', async () => {
    document.cookie = 'dt_consent=v1%3Aaccept; path=/';
    await mount(ACCEPTED);
    expect(hasBrowserConsent()).toBe(true);
    let answer!: (response: { ok: boolean }) => void;
    fetchMock.mockImplementation(
      () => new Promise((resolve) => (answer = resolve))
    );

    await press('reject');
    expect(document.cookie).toContain('dt_consent=v1%3Aaccept');
    expect(hasBrowserConsent()).toBe(false);

    // the save failed: the earlier choice stands, so the gate opens again
    await act(async () => answer({ ok: false }));
    expect(hasBrowserConsent()).toBe(true);
  });
});
