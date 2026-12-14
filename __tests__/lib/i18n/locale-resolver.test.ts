/**
 * Server-side locale resolution (`resolvePreferences`).
 *
 * The language comes from the URL prefix or cookie and brings its country's
 * formats and currency; the currency cookie refines it (Thai with GBP); the
 * timezone is the user's own pick, else the IP-detected zone, never the
 * country's.
 *
 * @module __tests__/lib/i18n/locale-resolver.test
 */

import {
  preferenceCookieStrings,
  resolvePreferences,
} from '@/lib/i18n/locale-resolver';

describe('resolvePreferences', () => {
  it('defaults to American English and US dollars when nothing is known', () => {
    expect(resolvePreferences({})).toMatchObject({
      countryCode: 'US',
      language: 'en-US',
      currency: 'USD',
      timezone: 'America/New_York',
      dateFormat: 'MDY',
      timeFormat: '12h',
      timezoneSetByUser: false,
    });
  });

  it('uses the IP-detected timezone instead of the country default', () => {
    const prefs = resolvePreferences({
      cookieLanguage: 'th',
      detectedTimezone: 'Europe/London',
    });
    expect(prefs).toMatchObject({
      language: 'th',
      currency: 'THB',
      timezone: 'Europe/London',
      timezoneSetByUser: false,
    });
  });

  it("prefers the user's own timezone over the detected one", () => {
    expect(
      resolvePreferences({
        cookieLanguage: 'en-GB',
        cookieTimezone: 'Asia/Tokyo',
        detectedTimezone: 'Europe/London',
      })
    ).toMatchObject({ timezone: 'Asia/Tokyo', timezoneSetByUser: true });
  });

  it('ignores a timezone that is not a real IANA zone', () => {
    expect(
      resolvePreferences({
        cookieLanguage: 'en-GB',
        cookieTimezone: 'Mars/Olympus',
        detectedTimezone: 'Not/AZone',
      })
    ).toMatchObject({ timezone: 'Europe/London', timezoneSetByUser: false });
  });

  it('honours the currency cookie (Thai with GBP)', () => {
    expect(
      resolvePreferences({ cookieLanguage: 'th', cookieCurrency: 'GBP' })
    ).toMatchObject({ language: 'th', currency: 'GBP' });
  });

  it('drops a currency cookie without a rate (withdrawn CNY)', () => {
    expect(
      resolvePreferences({ cookieLanguage: 'th', cookieCurrency: 'CNY' })
    ).toMatchObject({ currency: 'THB' });
  });

  it('lets a URL country prefix bring its own currency', () => {
    expect(
      resolvePreferences({ countryPrefix: 'th', cookieCurrency: 'GBP' })
    ).toMatchObject({ language: 'th', currency: 'THB' });
  });

  it("honours the user's date and time format (Thai with MM/DD, 12-hour)", () => {
    expect(
      resolvePreferences({ cookieLanguage: 'th', cookieFormats: 'MDY.12h' })
    ).toMatchObject({ language: 'th', dateFormat: 'MDY', timeFormat: '12h' });
  });

  it('ignores a malformed formats cookie', () => {
    expect(
      resolvePreferences({ cookieLanguage: 'th', cookieFormats: 'XYZ.13h' })
    ).toMatchObject({ dateFormat: 'DMY', timeFormat: '24h' });
  });

  it.each(['zh', 'zh-TW'])(
    'keeps %s, a language with no country, instead of falling back to English, priced in USD',
    (language) => {
      expect(resolvePreferences({ cookieLanguage: language })).toMatchObject({
        language,
        countryCode: 'US',
        currency: 'USD',
        dateFormat: 'MDY',
      });
      // The user's own currency still wins.
      expect(
        resolvePreferences({ cookieLanguage: language, cookieCurrency: 'THB' })
      ).toMatchObject({ language, currency: 'THB' });
    }
  );

  it.each(['it', 'pt', 'es'])(
    'resolves %s to Eurozone formats and EUR currency',
    (language) => {
      expect(resolvePreferences({ cookieLanguage: language })).toMatchObject({
        language,
        countryCode: 'EU',
        currency: 'EUR',
        dateFormat: 'DMY',
        timeFormat: '24h',
      });
      // The user's own currency still wins.
      expect(
        resolvePreferences({ cookieLanguage: language, cookieCurrency: 'THB' })
      ).toMatchObject({ language, currency: 'THB' });
    }
  );

  it("resolves Hindi to India's formats and currency", () => {
    expect(resolvePreferences({ cookieLanguage: 'hi' })).toMatchObject({
      language: 'hi',
      countryCode: 'IN',
      currency: 'INR',
    });
  });

  it("resolves Brazilian Portuguese to Brazil's formats and currency", () => {
    expect(resolvePreferences({ cookieLanguage: 'pt-BR' })).toMatchObject({
      language: 'pt-BR',
      countryCode: 'BR',
      currency: 'BRL',
      timezone: 'America/Sao_Paulo',
    });
  });

  // The language reaches <html lang> and an inline script in app/layout.tsx.
  it.each(["x'+alert(1)+'", '</script><img src=x onerror=alert(1)>', 'xx', ''])(
    'ignores an unknown language cookie (%j)',
    (cookieLanguage) => {
      expect(resolvePreferences({ cookieLanguage })).toMatchObject({
        language: 'en-US',
        countryCode: 'US',
      });
    }
  );
});

describe('preferenceCookieStrings', () => {
  const base = {
    countryCode: 'TH',
    language: 'th',
    timezone: 'Europe/London',
    dateFormat: 'DMY' as const,
    timeFormat: '24h' as const,
    currency: 'GBP',
  };

  const cookie = (cookies: string[], name: string): string | undefined =>
    cookies.find((c) => c.startsWith(`${name}=`));

  it('writes the currency, formats and a user-picked timezone', () => {
    const cookies = preferenceCookieStrings({
      ...base,
      timezoneSetByUser: true,
    });
    expect(cookie(cookies, 'davintrade-currency')).toMatch(/=GBP;/);
    expect(cookie(cookies, 'davintrade-formats')).toMatch(/=DMY\.24h;/);
    expect(cookie(cookies, 'davintrade-timezone')).toMatch(/=Europe%2FLondon;/);
  });

  it('clears the timezone cookie while the timezone is IP-detected', () => {
    const cookies = preferenceCookieStrings({
      ...base,
      timezoneSetByUser: false,
    });
    expect(cookie(cookies, 'davintrade-timezone')).toMatch(/=;.*max-age=0/);
  });
});

describe('resolvePreferences: a first visit (nothing chosen yet)', () => {
  it('reads the region from the IP country and the language from the IP country when the browser sends none', () => {
    expect(resolvePreferences({ geoCountry: 'TH' })).toMatchObject({
      countryCode: 'TH',
      language: 'th',
      currency: 'THB',
      timezone: 'Asia/Bangkok',
      dateFormat: 'DMY',
      timeFormat: '24h',
    });
  });

  it('shows a Spanish visitor Spanish, not the German of the largest euro market', () => {
    expect(resolvePreferences({ geoCountry: 'ES' })).toMatchObject({
      language: 'es',
      currency: 'EUR',
      timezone: 'Europe/Madrid',
    });
  });

  it("puts the browser's language ahead of the IP country's", () => {
    // A Thai resident whose browser is in English: English text, baht.
    expect(
      resolvePreferences({
        geoCountry: 'TH',
        acceptLanguage: 'en-GB,en;q=0.9,th;q=0.8',
      })
    ).toMatchObject({
      language: 'en-GB',
      currency: 'THB',
      timezone: 'Asia/Bangkok',
      dateFormat: 'DMY',
      timeFormat: '24h',
    });
  });

  it("takes the date and time format from the browser's own locale", () => {
    expect(
      resolvePreferences({ geoCountry: 'TH', acceptLanguage: 'en-US' })
    ).toMatchObject({
      language: 'en-US',
      currency: 'THB',
      dateFormat: 'MDY',
      timeFormat: '12h',
    });
  });

  it("falls back to the IP country's language when the browser's are all unsupported", () => {
    expect(
      resolvePreferences({ geoCountry: 'JP', acceptLanguage: 'nl, ru' })
    ).toMatchObject({ language: 'ja', currency: 'JPY' });
  });

  it('shows a visitor from an unsupported country US dollars and American English', () => {
    expect(
      resolvePreferences({ geoCountry: 'SG', acceptLanguage: undefined })
    ).toMatchObject({ language: 'en-US', currency: 'USD', countryCode: 'US' });
    expect(resolvePreferences({ geoCountry: 'XX' })).toMatchObject({
      language: 'en-US',
      currency: 'USD',
    });
  });

  it('keeps the IP-detected timezone over the country default', () => {
    expect(
      resolvePreferences({
        geoCountry: 'TH',
        detectedTimezone: 'Asia/Phnom_Penh',
      })
    ).toMatchObject({ timezone: 'Asia/Phnom_Penh', timezoneSetByUser: false });
  });

  it("never overrides a visitor's own saved language with the request", () => {
    expect(
      resolvePreferences({
        cookieLanguage: 'ja',
        geoCountry: 'TH',
        acceptLanguage: 'en-US',
      })
    ).toMatchObject({ language: 'ja', currency: 'JPY' });
  });

  it('never overrides a URL country prefix with the request', () => {
    expect(
      resolvePreferences({
        countryPrefix: 'br',
        geoCountry: 'TH',
        acceptLanguage: 'en-US',
      })
    ).toMatchObject({ language: 'pt-BR', currency: 'BRL' });
  });

  it("still lets the visitor's own currency and formats cookies refine the guess", () => {
    expect(
      resolvePreferences({
        geoCountry: 'TH',
        acceptLanguage: 'th',
        cookieCurrency: 'USD',
        cookieFormats: 'YMD.12h',
      })
    ).toMatchObject({
      language: 'th',
      currency: 'USD',
      dateFormat: 'YMD',
      timeFormat: '12h',
    });
  });
});
