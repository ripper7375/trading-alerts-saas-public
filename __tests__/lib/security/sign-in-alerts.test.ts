/**
 * @jest-environment node
 */
/**
 * WS-21: the server raises the sign-in alert (`lib/security/sign-in-alerts.ts`).
 *
 * The browser hook that used to do it (`POST /api/auth/track-login`) never ran for a
 * mobile sign-in, a closed tab or a blocked script. Now the `jwt` callback reads the
 * login context while the request is live and records the login and alerts in
 * `after()`. A failure in any of it never fails or delays the sign-in. The e-mail is
 * written in the language of the browser that signed in (request first), because
 * `after()` can outlive the request's cookie scope.
 */

const mockHeaders = jest.fn();
const mockCookieSet = jest.fn();
const mockCookies = jest.fn();
jest.mock('next/headers', () => ({
  __esModule: true,
  headers: () => mockHeaders(),
  cookies: () => mockCookies(),
}));

const afterCallbacks: Array<() => unknown> = [];
const mockAfter = jest.fn((fn: () => unknown) => {
  afterCallbacks.push(fn);
});
jest.mock('next/server', () => ({
  __esModule: true,
  after: (fn: () => unknown) => mockAfter(fn),
}));

const mockHistoryFindFirst = jest.fn();
const mockHistoryCreate = jest.fn();
const mockUserUpdate = jest.fn();
const mockUserFindUnique = jest.fn();
const mockPrefsFindUnique = jest.fn();
const mockPrefsFindFirst = jest.fn();
const mockAlertCreate = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  __esModule: true,
  prisma: {
    loginHistory: {
      findFirst: (...a: unknown[]) => mockHistoryFindFirst(...a),
      create: (...a: unknown[]) => mockHistoryCreate(...a),
    },
    user: {
      update: (...a: unknown[]) => mockUserUpdate(...a),
      findUnique: (...a: unknown[]) => mockUserFindUnique(...a),
    },
    userPreferences: {
      findUnique: (...a: unknown[]) => mockPrefsFindUnique(...a),
      findFirst: (...a: unknown[]) => mockPrefsFindFirst(...a),
    },
    securityAlert: { create: (...a: unknown[]) => mockAlertCreate(...a) },
  },
}));

const mockSendEmail = jest.fn();
jest.mock('@/lib/email/email', () => ({
  __esModule: true,
  sendNewDeviceLoginEmail: (...a: unknown[]) => mockSendEmail(...a),
}));

import { sendNewDeviceAlert } from '@/lib/security/device-detection';
import {
  SESSION_ENDED_COOKIE,
  captureSignIn,
  describeDevice,
  markSessionEnded,
  raiseSignInAlert,
  scheduleSignInAlert,
} from '@/lib/security/sign-in-alerts';

const CHROME_ON_WINDOWS =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

function requestHeaders(extra: Record<string, string> = {}): Headers {
  return new Headers({
    'user-agent': CHROME_ON_WINDOWS,
    'x-forwarded-for': '203.0.113.7, 10.0.0.1',
    'x-vercel-ip-country': 'TH',
    'x-vercel-ip-city': 'Bangkok',
    ...extra,
  });
}

/** The cookie jar `requestEmailLocaleHint` reads: `davintrade-locale` is the language. */
function cookieJar(values: Record<string, string>) {
  return {
    get: (name: string) =>
      name in values ? { name, value: values[name] } : undefined,
    set: (...a: unknown[]) => mockCookieSet(...a),
  };
}

beforeEach(() => {
  jest.resetAllMocks();
  afterCallbacks.length = 0;
  mockAfter.mockImplementation((fn: () => unknown) => {
    afterCallbacks.push(fn);
  });
  mockHeaders.mockResolvedValue(requestHeaders());
  mockCookies.mockResolvedValue(cookieJar({ 'davintrade-locale': 'th' }));
  mockHistoryFindFirst.mockResolvedValue(null); // a device never seen
  mockHistoryCreate.mockResolvedValue({});
  mockUserUpdate.mockResolvedValue({});
  mockUserFindUnique.mockResolvedValue({
    email: 'alice@example.com',
    name: 'Alice',
  });
  mockPrefsFindUnique.mockResolvedValue(null); // every alert on
  mockPrefsFindFirst.mockResolvedValue({ preferences: { language: 'de' } });
  mockAlertCreate.mockResolvedValue({});
  mockSendEmail.mockResolvedValue({ success: true });
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => {
  jest.restoreAllMocks();
});

async function captured() {
  const value = await captureSignIn();
  if (!value) throw new Error('the sign-in context was not captured');
  return value;
}

describe('raiseSignInAlert', () => {
  it('a new device: one login record, one alert row and one mail', async () => {
    await raiseSignInAlert('user-1', await captured(), { provider: 'google' });

    expect(mockHistoryCreate).toHaveBeenCalledTimes(1);
    const history = mockHistoryCreate.mock.calls[0][0].data;
    expect(history).toMatchObject({
      userId: 'user-1',
      status: 'SUCCESS',
      provider: 'google',
      isNewDevice: true,
      browser: 'Chrome',
      ipAddress: '203.0.113.7',
    });
    expect(mockAlertCreate).toHaveBeenCalledTimes(1);
    expect(mockAlertCreate.mock.calls[0][0].data).toMatchObject({
      userId: 'user-1',
      type: 'NEW_DEVICE_LOGIN',
    });
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    const [to, name, details] = mockSendEmail.mock.calls[0];
    expect([to, name]).toEqual(['alice@example.com', 'Alice']);
    expect(details.browser).toBe('Chrome 126.0');
    expect(details.signedOutDevices).toBeUndefined();
  });

  it('records the provider it is given, and credentials by default', async () => {
    await raiseSignInAlert('user-1', await captured());
    expect(mockHistoryCreate.mock.calls[0][0].data.provider).toBe(
      'credentials'
    );
  });

  it('a known device: the login is recorded, nothing is sent', async () => {
    mockHistoryFindFirst.mockResolvedValue({ id: 'earlier' });

    await raiseSignInAlert('user-1', await captured());

    expect(mockHistoryCreate).toHaveBeenCalledTimes(1);
    expect(mockHistoryCreate.mock.calls[0][0].data.isNewDevice).toBe(false);
    expect(mockAlertCreate).not.toHaveBeenCalled();
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it('honours the newDeviceAlerts switch for a new device', async () => {
    mockPrefsFindUnique.mockResolvedValue({
      preferences: { newDeviceAlerts: false },
    });

    await raiseSignInAlert('user-1', await captured());

    expect(mockHistoryCreate).toHaveBeenCalledTimes(1);
    expect(mockAlertCreate).not.toHaveBeenCalled();
    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it('mails a signed-out list on a known device with the switch off (D-23)', async () => {
    mockHistoryFindFirst.mockResolvedValue({ id: 'earlier' });
    mockPrefsFindUnique.mockResolvedValue({
      preferences: { newDeviceAlerts: false },
    });

    await raiseSignInAlert('user-1', await captured(), {
      signedOutDevices: ['Safari on iOS'],
    });

    expect(mockAlertCreate).toHaveBeenCalledTimes(1);
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockSendEmail.mock.calls[0][2].signedOutDevices).toEqual([
      'Safari on iOS',
    ]);
  });

  it('an empty signed-out list is not a reason to send', async () => {
    mockHistoryFindFirst.mockResolvedValue({ id: 'earlier' });

    await raiseSignInAlert('user-1', await captured(), {
      signedOutDevices: [],
    });

    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  it('a blank device name is not a reason to send, and is not listed', async () => {
    mockHistoryFindFirst.mockResolvedValue({ id: 'earlier' });

    await raiseSignInAlert('user-1', await captured(), {
      signedOutDevices: ['  ', ''],
    });
    expect(mockSendEmail).not.toHaveBeenCalled();

    await raiseSignInAlert('user-1', await captured(), {
      signedOutDevices: ['', 'Safari on iOS'],
    });
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockSendEmail.mock.calls[0][2].signedOutDevices).toEqual([
      'Safari on iOS',
    ]);
  });

  it('sendNewDeviceAlert itself ignores blank names: switch off, nothing is sent', async () => {
    mockPrefsFindUnique.mockResolvedValue({
      preferences: { newDeviceAlerts: false },
    });

    await sendNewDeviceAlert('user-1', (await captured()).context, {
      signedOutDevices: ['  '],
    });

    expect(mockSendEmail).not.toHaveBeenCalled();
  });

  describe('the language of the mail (Language Matching)', () => {
    it('is the browser that signed in, before what the account saved', async () => {
      await raiseSignInAlert('user-1', await captured());

      const locale = mockSendEmail.mock.calls[0][3];
      expect(locale.language).toBe('th');
    });

    it('is the saved language when the browser said nothing', async () => {
      mockCookies.mockResolvedValue(cookieJar({}));

      await raiseSignInAlert('user-1', await captured());

      expect(mockSendEmail.mock.calls[0][3].language).toBe('de');
    });

    it('is fixed when the sign-in is captured: a later request cannot change it', async () => {
      const value = await captured();
      mockCookies.mockResolvedValue(cookieJar({ 'davintrade-locale': 'ja' }));
      mockHeaders.mockRejectedValue(new Error('outside the request'));

      await raiseSignInAlert('user-1', value);

      expect(mockSendEmail.mock.calls[0][3].language).toBe('th');
    });
  });

  describe('a failure never escapes', () => {
    it('the mail fails', async () => {
      mockSendEmail.mockRejectedValue(new Error('resend is down'));
      await expect(
        raiseSignInAlert('user-1', await captured())
      ).resolves.toBeUndefined();
    });

    it('the mail reports failure', async () => {
      mockSendEmail.mockResolvedValue({ success: false, error: 'bounced' });
      await expect(
        raiseSignInAlert('user-1', await captured())
      ).resolves.toBeUndefined();
    });

    it('the database fails: nothing is sent', async () => {
      mockHistoryCreate.mockRejectedValue(new Error('db down'));
      await expect(
        raiseSignInAlert('user-1', await captured())
      ).resolves.toBeUndefined();
      expect(mockSendEmail).not.toHaveBeenCalled();
    });
  });
});

describe('captureSignIn', () => {
  it('reads the device and the language hint of the request', async () => {
    const value = await captureSignIn();
    expect(value?.context.device.browser).toBe('Chrome');
    expect(value?.hint.language).toBe('th');
  });

  it('is null, never a throw, when the request cannot be read', async () => {
    mockHeaders.mockRejectedValue(new Error('no request'));
    await expect(captureSignIn()).resolves.toBeNull();
  });
});

describe('scheduleSignInAlert', () => {
  it('reads the request now and does the work in after()', async () => {
    await scheduleSignInAlert('user-1', 'credentials');

    expect(mockAfter).toHaveBeenCalledTimes(1);
    // Nothing is written during the sign-in itself.
    expect(mockHistoryCreate).not.toHaveBeenCalled();

    // The request is gone by the time after() runs.
    mockHeaders.mockRejectedValue(new Error('outside the request'));
    mockCookies.mockRejectedValue(new Error('outside the request'));
    await afterCallbacks[0]();

    expect(mockHistoryCreate).toHaveBeenCalledTimes(1);
    expect(mockHistoryCreate.mock.calls[0][0].data.provider).toBe(
      'credentials'
    );
    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockSendEmail.mock.calls[0][3].language).toBe('th');
  });

  it('never throws when the request cannot be read, and schedules nothing', async () => {
    mockHeaders.mockRejectedValue(new Error('no request'));

    await expect(
      scheduleSignInAlert('user-1', 'credentials')
    ).resolves.toBeUndefined();
    expect(mockAfter).not.toHaveBeenCalled();
  });

  it('never throws when after() is not available', async () => {
    mockAfter.mockImplementation(() => {
      throw new Error('after was called outside a request scope');
    });

    await expect(
      scheduleSignInAlert('user-1', 'credentials')
    ).resolves.toBeUndefined();
  });
});

describe('markSessionEnded', () => {
  it('sets the notice cookie: 10 minutes, lax, readable by script, no user data', async () => {
    mockCookies.mockResolvedValue(cookieJar({}));

    await markSessionEnded();

    expect(SESSION_ENDED_COOKIE).toBe('dt-session-ended');
    expect(mockCookieSet).toHaveBeenCalledTimes(1);
    const [name, value, options] = mockCookieSet.mock.calls[0];
    expect(name).toBe('dt-session-ended');
    expect(value).toBe('1');
    expect(options).toMatchObject({
      maxAge: 600,
      sameSite: 'lax',
      path: '/',
      httpOnly: false,
    });
    // Jest runs with NODE_ENV=test.
    expect(options.secure).toBe(false);
  });

  it('is secure in production', async () => {
    mockCookies.mockResolvedValue(cookieJar({}));
    const previous = process.env.NODE_ENV;
    Reflect.set(process.env, 'NODE_ENV', 'production');
    try {
      await markSessionEnded();
    } finally {
      Reflect.set(process.env, 'NODE_ENV', previous);
    }
    expect(mockCookieSet.mock.calls[0][2].secure).toBe(true);
  });

  it('never throws where cookies cannot be set (a server render)', async () => {
    mockCookieSet.mockImplementation(() => {
      throw new Error(
        'Cookies can only be modified in a Server Action or Route Handler'
      );
    });
    mockCookies.mockResolvedValue(cookieJar({}));

    await expect(markSessionEnded()).resolves.toBeUndefined();
  });

  it('never throws when cookies() itself fails', async () => {
    mockCookies.mockRejectedValue(new Error('no request'));
    await expect(markSessionEnded()).resolves.toBeUndefined();
  });
});

// WS-22: the names of the devices the two-device limit signed out, and their way into the mail.
describe('describeDevice', () => {
  // The same table is literal in operation-service/src/auth/auth.service.spec.ts.
  it.each([
    [
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      'Chrome on Windows',
    ],
    [
      'Mozilla/5.0 (X11; Linux x86_64; rv:127.0) Gecko/20100101 Firefox/127.0',
      'Firefox on Linux',
    ],
    [
      'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
      'Chrome on Android',
    ],
    ['Mozilla/5.0 (Windows NT 10.0)', 'Windows'],
    ['Firefox/127.0', 'Firefox'],
    ['curl/8.4.0', 'Unknown device'],
    ['', 'Unknown device'],
    [null, 'Unknown device'],
  ])('names %s as %s', (userAgent, name) => {
    expect(describeDevice(userAgent)).toBe(name);
  });
});

describe('scheduleSignInAlert with signed-out devices (WS-22)', () => {
  it('hands them to the mail, for a known device with the switch off', async () => {
    mockHistoryFindFirst.mockResolvedValue({ id: 'seen' });
    mockPrefsFindUnique.mockResolvedValue({
      preferences: { newDeviceAlerts: false },
    });

    await scheduleSignInAlert('user-1', 'google', {
      signedOutDevices: ['Safari on macOS'],
    });
    for (const run of afterCallbacks) await run();

    expect(mockSendEmail).toHaveBeenCalledTimes(1);
    expect(mockSendEmail.mock.calls[0][2].signedOutDevices).toEqual([
      'Safari on macOS',
    ]);
    expect(mockHistoryCreate.mock.calls[0][0].data.provider).toBe('google');
  });
});
