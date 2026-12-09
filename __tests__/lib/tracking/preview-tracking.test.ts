/**
 * TA-T4: the preview events as the browser reports them. Nothing leaves it before Accept, once Reject
 * is pressed, or on an address (or from a referrer) Meta may not be told; after Accept the Pixel and
 * the server get the same id.
 */
import {
  PREVIEW_COMPLETED_STORAGE_KEY,
  clearAttribution,
  isTrackingEventId,
} from '@/lib/tracking/events';
import { setWithdrawalPending } from '@/lib/tracking/browser-gate';
import { trackPreviewEvent } from '@/lib/tracking/preview-tracking';

const fetchMock = jest.fn();
const fbq = jest.fn();
const pixelWindow = window as unknown as { fbq?: jest.Mock };

let mockReferrer = '';
Object.defineProperty(document, 'referrer', {
  configurable: true,
  get: () => mockReferrer,
});

function consent(value: string | null): void {
  document.cookie =
    value === null
      ? 'dt_consent=; Max-Age=0; path=/'
      : `dt_consent=${value}; path=/`;
}

const posted = (): Record<string, unknown>[] =>
  fetchMock.mock.calls.map(([, init]) =>
    JSON.parse((init as RequestInit).body as string)
  );

beforeEach(() => {
  jest.clearAllMocks();
  mockReferrer = '';
  window.sessionStorage.clear();
  window.history.replaceState({}, '', '/terminal-ads');
  consent('v1%3Aaccept');
  setWithdrawalPending(false);
  pixelWindow.fbq = fbq;
  fetchMock.mockResolvedValue({ ok: true });
  global.fetch = fetchMock as never;
});

describe('the gate', () => {
  function expectSilence(): void {
    trackPreviewEvent('PreviewEngaged', { engagement: 'chat' });
    trackPreviewEvent('PreviewCompleted');
    trackPreviewEvent('SignupIntent');

    expect(fbq).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(
      window.sessionStorage.getItem(PREVIEW_COMPLETED_STORAGE_KEY)
    ).toBeNull();
  }

  it.each([
    ['before a choice', null],
    ['after Reject', 'v1%3Areject'],
    ['under an older policy', 'v0%3Aaccept'],
  ])('is closed %s', (_name, value) => {
    consent(value);
    expectSilence();
  });

  it('is closed from the press of Reject, while the cookie still says accept', () => {
    setWithdrawalPending(true);
    expectSilence();
  });

  it('is closed on an address that carries a secret', () => {
    window.history.replaceState({}, '', '/terminal-ads?token=abc');
    expectSilence();
  });

  it('is closed in a page reached from such an address', () => {
    mockReferrer = `${window.location.origin}/reset-password?token=abc`;
    expectSilence();
  });
});

describe('after Accept', () => {
  it('gives the Pixel and the server one id', () => {
    trackPreviewEvent('PreviewEngaged', {
      engagement: 'sheet',
      customData: { topic: 'alerts' },
    });

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/tracking/event',
      expect.objectContaining({ method: 'POST', keepalive: true })
    );
    const [body] = posted();
    expect(body).toMatchObject({
      eventName: 'PreviewEngaged',
      engagement: 'sheet',
      path: '/terminal-ads',
      locale: expect.any(String),
    });
    expect(isTrackingEventId(body!['eventId'])).toBe(true);
    // the extra detail is Meta's only: the server takes the fields it names
    expect(body).not.toHaveProperty('topic');
    expect(fbq.mock.calls).toEqual([
      [
        'trackCustom',
        'PreviewEngaged',
        { topic: 'alerts' },
        { eventID: body!['eventId'] },
      ],
    ]);
  });

  it('gives every engagement and intent its own id', () => {
    trackPreviewEvent('SignupIntent');
    trackPreviewEvent('SignupIntent');

    const [first, second] = posted();
    expect(first).not.toHaveProperty('engagement');
    expect(first!['eventId']).not.toBe(second!['eventId']);
  });

  it('reports PreviewCompleted under one id per preview', () => {
    trackPreviewEvent('PreviewCompleted');
    trackPreviewEvent('PreviewCompleted');

    const [first, second] = posted();
    expect(second!['eventId']).toBe(first!['eventId']);
    expect(window.sessionStorage.getItem(PREVIEW_COMPLETED_STORAGE_KEY)).toBe(
      first!['eventId']
    );

    clearAttribution();
    trackPreviewEvent('PreviewCompleted');
    expect(posted()[2]!['eventId']).not.toBe(first!['eventId']);
  });

  it('tells the server even when the Pixel is not there', () => {
    delete pixelWindow.fbq;
    trackPreviewEvent('SignupIntent');

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('never throws into the page', () => {
    fbq.mockImplementationOnce(() => {
      throw new Error('pixel');
    });
    expect(() => trackPreviewEvent('SignupIntent')).not.toThrow();

    fetchMock.mockRejectedValueOnce(new Error('offline'));
    expect(() => trackPreviewEvent('SignupIntent')).not.toThrow();
  });
});
