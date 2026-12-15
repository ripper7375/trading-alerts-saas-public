/**
 * @jest-environment node
 */
/**
 * Which language an e-mail to one person is written in (the monolith side):
 * what they saved in Settings, then the request that triggered the mail, then
 * English. And the one-time capture of a signed-in browser's language.
 */
const mockCookies = jest.fn();
const mockHeaders = jest.fn();
jest.mock('next/headers', () => ({
  cookies: () => mockCookies(),
  headers: () => mockHeaders(),
}));

const mockFindFirst = jest.fn();
const mockFindUnique = jest.fn();
const mockUpsert = jest.fn();
jest.mock('@/lib/db/prisma', () => ({
  prisma: {
    userPreferences: {
      findFirst: (...args: unknown[]) => mockFindFirst(...args),
      findUnique: (...args: unknown[]) => mockFindUnique(...args),
      upsert: (...args: unknown[]) => mockUpsert(...args),
    },
  },
}));

import {
  emailLocaleForRecipient,
  rememberAccountLocaleIfAbsent,
  requestEmailLocaleHint,
  syncAccountLocaleFromRequest,
} from '@/lib/email/recipient-locale';

function request(
  cookieValues: Record<string, string>,
  headerValues: Record<string, string> = {}
): void {
  mockCookies.mockResolvedValue({
    get: (name: string) =>
      name in cookieValues ? { value: cookieValues[name] } : undefined,
  });
  mockHeaders.mockResolvedValue({
    get: (name: string) => headerValues[name] ?? null,
  });
}

beforeEach(() => {
  jest.resetAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  mockFindFirst.mockResolvedValue(null);
  mockFindUnique.mockResolvedValue(null);
  mockUpsert.mockResolvedValue({});
  mockCookies.mockRejectedValue(new Error('outside a request'));
  mockHeaders.mockRejectedValue(new Error('outside a request'));
});

describe('requestEmailLocaleHint', () => {
  it('reads the locale cookies and the IP-derived timezone of the request', async () => {
    request(
      { 'davintrade-locale': 'th', 'davintrade-formats': 'DMY.24h' },
      { 'x-vercel-ip-timezone': 'Asia/Bangkok' }
    );
    await expect(requestEmailLocaleHint()).resolves.toEqual({
      language: 'th',
      timezone: 'Asia/Bangkok',
      dateFormat: 'DMY',
      timeFormat: '24h',
    });
  });

  it('prefers a timezone the user pinned over the detected one', async () => {
    request(
      { 'davintrade-timezone': 'Europe/Paris' },
      { 'x-vercel-ip-timezone': 'Asia/Bangkok' }
    );
    expect((await requestEmailLocaleHint()).timezone).toBe('Europe/Paris');
  });

  it('is empty outside a request (a webhook retry, a cron, a test)', async () => {
    await expect(requestEmailLocaleHint()).resolves.toEqual({});
  });
});

describe('emailLocaleForRecipient', () => {
  it('is English and UTC for someone nothing is known about', async () => {
    await expect(emailLocaleForRecipient('new@user.test')).resolves.toEqual({
      language: 'en-US',
    });
  });

  it('uses what the person saved in Settings', async () => {
    mockFindFirst.mockResolvedValue({
      preferences: {
        language: 'ja',
        timezone: 'Asia/Tokyo',
        dateFormat: 'YMD',
        timeFormat: '24h',
        theme: 'dark',
      },
    });
    await expect(emailLocaleForRecipient('a@b.test')).resolves.toEqual({
      language: 'ja',
      timezone: 'Asia/Tokyo',
      dateFormat: 'YMD',
      timeFormat: '24h',
    });
    expect(mockFindFirst).toHaveBeenCalledWith({
      where: { user: { email: 'a@b.test' } },
      select: { preferences: true },
    });
  });

  it('lets the saved choice win over the browser that triggered the mail', async () => {
    mockFindFirst.mockResolvedValue({ preferences: { language: 'th' } });
    request({ 'davintrade-locale': 'de' });
    expect((await emailLocaleForRecipient('a@b.test')).language).toBe('th');
  });

  it('lets the request fill what was never saved', async () => {
    mockFindFirst.mockResolvedValue({ preferences: { language: 'th' } });
    request(
      { 'davintrade-formats': 'MDY.12h' },
      { 'x-vercel-ip-timezone': 'Asia/Bangkok' }
    );
    await expect(emailLocaleForRecipient('a@b.test')).resolves.toEqual({
      language: 'th',
      timezone: 'Asia/Bangkok',
      dateFormat: 'MDY',
      timeFormat: '12h',
    });
  });

  it('writes in the language of the request for someone with no saved choice', async () => {
    request({ 'davintrade-locale': 'ko' });
    expect((await emailLocaleForRecipient('a@b.test')).language).toBe('ko');
  });

  it('ignores a stored value that is not a language the app has', async () => {
    mockFindFirst.mockResolvedValue({ preferences: { language: 'klingon' } });
    request({ 'davintrade-locale': 'it' });
    expect((await emailLocaleForRecipient('a@b.test')).language).toBe('it');
  });

  it('still answers when the database does not', async () => {
    mockFindFirst.mockRejectedValue(new Error('db down'));
    request({ 'davintrade-locale': 'fr' });
    expect((await emailLocaleForRecipient('a@b.test')).language).toBe('fr');
  });
});

describe('emailLocaleForRecipient: the signed-in caller acting on their own account', () => {
  it('lets the active UI language win over a stale saved one with preferRequest', async () => {
    mockFindFirst.mockResolvedValue({ preferences: { language: 'ms-MY' } });
    request({ 'davintrade-locale': 'en-GB' });
    expect(
      (await emailLocaleForRecipient('a@b.test', { preferRequest: true }))
        .language
    ).toBe('en-GB');
  });

  it('keeps the saved choice first by default (forgot-password, resend-verification, verify-email)', async () => {
    mockFindFirst.mockResolvedValue({ preferences: { language: 'ms-MY' } });
    request({ 'davintrade-locale': 'de' });
    expect((await emailLocaleForRecipient('a@b.test')).language).toBe('ms-MY');
    expect(
      (await emailLocaleForRecipient('a@b.test', { preferRequest: false }))
        .language
    ).toBe('ms-MY');
    expect((await emailLocaleForRecipient('a@b.test', {})).language).toBe(
      'ms-MY'
    );
  });

  it('falls back to what was saved for what the request lacks', async () => {
    mockFindFirst.mockResolvedValue({
      preferences: {
        language: 'ms-MY',
        timezone: 'Asia/Kuala_Lumpur',
        dateFormat: 'DMY',
        timeFormat: '24h',
      },
    });
    request({ 'davintrade-locale': 'en-GB', 'davintrade-formats': 'MDY.12h' });
    await expect(
      emailLocaleForRecipient('a@b.test', { preferRequest: true })
    ).resolves.toEqual({
      language: 'en-GB',
      timezone: 'Asia/Kuala_Lumpur',
      dateFormat: 'MDY',
      timeFormat: '12h',
    });
  });

  it('uses the saved choice with preferRequest when the request carries nothing', async () => {
    mockFindFirst.mockResolvedValue({ preferences: { language: 'ms-MY' } });
    request({});
    expect(
      (await emailLocaleForRecipient('a@b.test', { preferRequest: true }))
        .language
    ).toBe('ms-MY');
  });
});

describe('syncAccountLocaleFromRequest', () => {
  const cookiesOf = (values: Record<string, string>) => ({
    cookies: {
      get: (name: string) =>
        name in values ? { value: values[name] } : undefined,
    },
  });

  it('saves the active language and formats, keeping every other stored key', async () => {
    mockFindUnique.mockResolvedValue({
      preferences: {
        theme: 'dark',
        m5OnM15: true,
        newDeviceAlerts: false,
        passwordChangeAlerts: true,
        currency: 'MYR',
        language: 'ms-MY',
        dateFormat: 'DMY',
        timeFormat: '24h',
      },
    });
    await syncAccountLocaleFromRequest(
      'user-1',
      cookiesOf({
        'davintrade-locale': 'en-GB',
        'davintrade-formats': 'MDY.12h',
      })
    );
    const preferences = {
      theme: 'dark',
      m5OnM15: true,
      newDeviceAlerts: false,
      passwordChangeAlerts: true,
      currency: 'MYR',
      language: 'en-GB',
      dateFormat: 'MDY',
      timeFormat: '12h',
    };
    expect(mockUpsert).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      create: { userId: 'user-1', preferences },
      update: { preferences },
    });
  });

  it('creates the row for an account with no preferences yet', async () => {
    await syncAccountLocaleFromRequest(
      'user-1',
      cookiesOf({ 'davintrade-locale': 'th' })
    );
    expect(mockUpsert.mock.calls[0]?.[0].update.preferences).toEqual({
      language: 'th',
    });
  });

  it('saves a timezone only when the user pinned one', async () => {
    mockFindUnique.mockResolvedValue({ preferences: { language: 'th' } });
    await syncAccountLocaleFromRequest(
      'user-1',
      cookiesOf({
        'davintrade-locale': 'th',
        'davintrade-timezone': 'Asia/Tokyo',
      })
    );
    expect(mockUpsert.mock.calls[0]?.[0].update.preferences).toEqual({
      language: 'th',
      timezone: 'Asia/Tokyo',
    });
  });

  it('never writes the IP-detected timezone', async () => {
    request({}, { 'x-vercel-ip-timezone': 'Asia/Bangkok' });
    mockFindUnique.mockResolvedValue({ preferences: { language: 'de' } });
    await syncAccountLocaleFromRequest(
      'user-1',
      cookiesOf({ 'davintrade-locale': 'th' })
    );
    expect(
      mockUpsert.mock.calls[0]?.[0].update.preferences.timezone
    ).toBeUndefined();
  });

  it('writes nothing when the account already matches', async () => {
    mockFindUnique.mockResolvedValue({
      preferences: {
        language: 'en-GB',
        dateFormat: 'MDY',
        timeFormat: '12h',
        timezone: 'Asia/Tokyo',
        theme: 'dark',
      },
    });
    await syncAccountLocaleFromRequest(
      'user-1',
      cookiesOf({
        'davintrade-locale': 'en-GB',
        'davintrade-formats': 'MDY.12h',
        'davintrade-timezone': 'Asia/Tokyo',
      })
    );
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it('writes nothing when the request carries no locale of its own', async () => {
    await syncAccountLocaleFromRequest('user-1', cookiesOf({}));
    expect(mockFindUnique).not.toHaveBeenCalled();
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it('ignores values that are not a language, a format or a timezone', async () => {
    mockFindUnique.mockResolvedValue({ preferences: { language: 'de' } });
    await syncAccountLocaleFromRequest(
      'user-1',
      cookiesOf({
        'davintrade-locale': 'klingon',
        'davintrade-formats': 'XYZ.99h',
        'davintrade-timezone': 'Mars/Olympus',
      })
    );
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it('never throws: a payment must not fail over a language', async () => {
    mockFindUnique.mockRejectedValue(new Error('db down'));
    await expect(
      syncAccountLocaleFromRequest(
        'user-1',
        cookiesOf({ 'davintrade-locale': 'th' })
      )
    ).resolves.toBeUndefined();

    mockFindUnique.mockResolvedValue(null);
    mockUpsert.mockRejectedValue(new Error('db down'));
    await expect(
      syncAccountLocaleFromRequest(
        'user-1',
        cookiesOf({ 'davintrade-locale': 'th' })
      )
    ).resolves.toBeUndefined();
  });

  describe('an explicit choice (the browser carried davintrade-locale-explicit to sign-in)', () => {
    it('replaces a language the account saved earlier and takes the chosen currency', async () => {
      mockFindUnique.mockResolvedValue({
        preferences: { language: 'ms-MY', currency: 'MYR', theme: 'dark' },
      });
      await syncAccountLocaleFromRequest(
        'user-1',
        cookiesOf({
          'davintrade-locale': 'th',
          'davintrade-currency': 'THB',
          'davintrade-formats': 'DMY.24h',
        }),
        { explicit: true }
      );
      expect(mockUpsert.mock.calls[0]?.[0].update.preferences).toEqual({
        theme: 'dark',
        language: 'th',
        currency: 'THB',
        dateFormat: 'DMY',
        timeFormat: '24h',
      });
    });

    it('does not touch the currency without an explicit choice', async () => {
      mockFindUnique.mockResolvedValue({
        preferences: { language: 'ms-MY', currency: 'MYR' },
      });
      await syncAccountLocaleFromRequest(
        'user-1',
        cookiesOf({
          'davintrade-locale': 'th',
          'davintrade-currency': 'THB',
        })
      );
      expect(mockUpsert.mock.calls[0]?.[0].update.preferences.currency).toBe(
        'MYR'
      );
    });

    it('ignores a currency the app does not price in', async () => {
      mockFindUnique.mockResolvedValue({
        preferences: { language: 'th', currency: 'THB' },
      });
      await syncAccountLocaleFromRequest(
        'user-1',
        cookiesOf({
          'davintrade-locale': 'th',
          'davintrade-currency': 'CNY',
        }),
        { explicit: true }
      );
      expect(mockUpsert).not.toHaveBeenCalled();
    });
  });
});

describe('rememberAccountLocaleIfAbsent', () => {
  it("saves the browser's language, formats and timezone for an account with none", async () => {
    request(
      { 'davintrade-locale': 'th', 'davintrade-formats': 'DMY.24h' },
      { 'x-vercel-ip-timezone': 'Asia/Bangkok' }
    );
    await rememberAccountLocaleIfAbsent('user-1');
    expect(mockUpsert).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      create: {
        userId: 'user-1',
        preferences: {
          language: 'th',
          dateFormat: 'DMY',
          timeFormat: '24h',
          timezone: 'Asia/Bangkok',
        },
      },
      update: {
        preferences: {
          language: 'th',
          dateFormat: 'DMY',
          timeFormat: '24h',
          timezone: 'Asia/Bangkok',
        },
      },
    });
  });

  it('keeps everything else already stored', async () => {
    mockFindUnique.mockResolvedValue({
      preferences: { theme: 'dark', timezone: 'Europe/Rome' },
    });
    request(
      { 'davintrade-locale': 'it' },
      { 'x-vercel-ip-timezone': 'Asia/Bangkok' }
    );
    await rememberAccountLocaleIfAbsent('user-1');
    expect(mockUpsert.mock.calls[0]?.[0].update.preferences).toEqual({
      theme: 'dark',
      timezone: 'Europe/Rome',
      language: 'it',
    });
  });

  it('never replaces a language the account already saved', async () => {
    mockFindUnique.mockResolvedValue({ preferences: { language: 'de' } });
    request({ 'davintrade-locale': 'th' });
    await rememberAccountLocaleIfAbsent('user-1');
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it('saves nothing when the request carried no language of its own', async () => {
    request({}, { 'x-vercel-ip-timezone': 'Asia/Bangkok' });
    await rememberAccountLocaleIfAbsent('user-1');
    expect(mockFindUnique).not.toHaveBeenCalled();
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it('saves nothing for a cookie that is not a language', async () => {
    request({ 'davintrade-locale': 'klingon' });
    await rememberAccountLocaleIfAbsent('user-1');
    expect(mockUpsert).not.toHaveBeenCalled();
  });

  it('never throws: a sign-in must not fail over a language', async () => {
    request({ 'davintrade-locale': 'th' });
    mockFindUnique.mockRejectedValue(new Error('db down'));
    await expect(
      rememberAccountLocaleIfAbsent('user-1')
    ).resolves.toBeUndefined();
  });
});
