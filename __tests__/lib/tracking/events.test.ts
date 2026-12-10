/**
 * TA-T3: the client-safe tracking helpers. Before a choice, campaign parameters wait in
 * `sessionStorage` only; Reject or withdrawal clears them and Meta's cookies (Option A, F-9).
 */
import {
  ATTRIBUTION_STORAGE_KEY,
  CLIENT_EVENT_NAMES,
  PREVIEW_COMPLETED_STORAGE_KEY,
  TRACKABLE_EVENTS,
  buildTrackingContext,
  captureAttribution,
  clearAttribution,
  clearMetaCookies,
  createTrackingEventId,
  getFbcCookie,
  getFbpCookie,
  isPreviewEngagementKind,
  isTrackingEventId,
  readAttribution,
} from '@/lib/tracking/events';

function setCookie(value: string): void {
  document.cookie = value;
}

beforeEach(() => {
  window.sessionStorage.clear();
  clearMetaCookies();
  document.documentElement.lang = 'en-US';
});

describe('createTrackingEventId', () => {
  it('makes a UUIDv7 that carries the time and never repeats', () => {
    const now = Date.UTC(2026, 11, 7, 12);
    const first = createTrackingEventId(now);

    expect(first).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    );
    expect(parseInt(first.replace(/-/g, '').slice(0, 12), 16)).toBe(now);
    expect(createTrackingEventId(now)).not.toBe(first);
    expect(isTrackingEventId(first)).toBe(true);
  });

  it.each([
    'CompleteRegistration:abc',
    'HighIntent:1',
    '',
    'not-a-uuid',
    42,
    null,
  ])('does not accept %p as a client event id', (value) => {
    expect(isTrackingEventId(value)).toBe(false);
  });
});

it('lets a browser report the content view and the preview events', () => {
  expect(CLIENT_EVENT_NAMES).toEqual([
    'ViewContent',
    'PreviewEngaged',
    'PreviewCompleted',
    'SignupIntent',
  ]);
});

it.each([
  'HighIntentVisitor',
  'CompleteRegistration',
  'StartTrial',
  'Subscribe',
])('keeps %s out of what a browser may report', (name) => {
  expect(CLIENT_EVENT_NAMES as readonly string[]).not.toContain(name);
});

it('lets the server send HighIntentVisitor', () => {
  expect(TRACKABLE_EVENTS).toContain('HighIntentVisitor');
});

it('knows the two kinds of preview engagement', () => {
  expect(['chat', 'sheet'].every(isPreviewEngagementKind)).toBe(true);
  expect(
    [undefined, '', 'Chat', 'video', 1].some(isPreviewEngagementKind)
  ).toBe(false);
});

describe('campaign parameters before consent', () => {
  it('keeps utm_* and fbclid, and nothing else, in sessionStorage', () => {
    captureAttribution(
      '?utm_source=meta&utm_medium=paid&utm_campaign=c1&utm_content=a&utm_term=t&fbclid=IwAR1&token=secret&email=a%40b.co',
      1_700_000_000_000
    );

    expect(
      JSON.parse(window.sessionStorage.getItem(ATTRIBUTION_STORAGE_KEY)!)
    ).toEqual({
      utm_source: 'meta',
      utm_medium: 'paid',
      utm_campaign: 'c1',
      utm_content: 'a',
      utm_term: 't',
      fbclid: 'IwAR1',
      fbclidAt: 1_700_000_000_000,
    });
  });

  it('keeps what it has when a later page has no parameters', () => {
    captureAttribution('?utm_source=meta');
    captureAttribution('');
    captureAttribution('?ref=CODE');

    expect(readAttribution()).toEqual({ utm_source: 'meta' });
  });

  it('writes nothing for a page without campaign parameters', () => {
    captureAttribution('?ref=CODE');
    expect(window.sessionStorage.length).toBe(0);
  });

  it('survives unreadable storage content', () => {
    window.sessionStorage.setItem(ATTRIBUTION_STORAGE_KEY, '{oops');
    expect(readAttribution()).toEqual({});
  });

  it('is cleared entirely, utm_* as well as fbclid', () => {
    captureAttribution('?utm_source=meta&fbclid=x');
    clearAttribution();

    expect(window.sessionStorage.getItem(ATTRIBUTION_STORAGE_KEY)).toBeNull();
  });

  it('takes the stored PreviewCompleted id with it', () => {
    window.sessionStorage.setItem(PREVIEW_COMPLETED_STORAGE_KEY, 'x');
    clearAttribution();

    expect(
      window.sessionStorage.getItem(PREVIEW_COMPLETED_STORAGE_KEY)
    ).toBeNull();
  });
});

describe('Meta cookies', () => {
  it('reads _fbp and _fbc, and clears both', () => {
    setCookie('_fbp=fb.1.1700000000000.123456789; path=/');
    setCookie('_fbc=fb.1.1700000000000.IwAR1; path=/');
    setCookie('keep=1; path=/');

    expect(getFbpCookie()).toBe('fb.1.1700000000000.123456789');
    expect(getFbcCookie()).toBe('fb.1.1700000000000.IwAR1');

    clearMetaCookies();

    expect(getFbpCookie()).toBeUndefined();
    expect(getFbcCookie()).toBeUndefined();
    expect(document.cookie).toContain('keep=1');
  });
});

describe('buildTrackingContext', () => {
  it('carries the page, the language and the stored campaign, without the query', () => {
    window.history.replaceState({}, '', '/terminal-ads?utm_source=meta');
    captureAttribution(window.location.search);
    document.documentElement.lang = 'th';

    expect(buildTrackingContext()).toEqual({
      path: '/terminal-ads',
      landingPath: expect.stringMatching(/^\/[^?#]*$/),
      locale: 'th',
      utm_source: 'meta',
    });
  });

  it('forms fbc from fbclid when Meta has not set the cookie', () => {
    captureAttribution('?fbclid=IwAR1', 1_700_000_000_000);

    expect(buildTrackingContext().fbc).toBe('fb.1.1700000000000.IwAR1');
  });

  it('prefers the cookie Meta set', () => {
    captureAttribution('?fbclid=IwAR1', 1_700_000_000_000);
    setCookie('_fbc=fb.1.1600000000000.cookie; path=/');

    expect(buildTrackingContext().fbc).toBe('fb.1.1600000000000.cookie');
  });

  it('truncates long values so a request body stays small', () => {
    captureAttribution(
      `?utm_source=${'a'.repeat(900)}&fbclid=${'b'.repeat(900)}`
    );
    const context = buildTrackingContext();

    expect(context.utm_source).toHaveLength(256);
    expect(context.fbclid).toHaveLength(512);
  });
});
