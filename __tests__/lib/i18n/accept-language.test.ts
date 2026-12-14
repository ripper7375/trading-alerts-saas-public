/**
 * The browser's own language preference for a first-time visitor
 * (`lib/i18n/accept-language.ts`).
 *
 * @module __tests__/lib/i18n/accept-language.test
 */

import {
  formatsForTag,
  languageForTag,
  languageFromAcceptLanguage,
  parseAcceptLanguage,
} from '@/lib/i18n/accept-language';

describe('parseAcceptLanguage', () => {
  it('orders tags by quality, keeping the browser order for ties', () => {
    expect(parseAcceptLanguage('th;q=0.8, en-US, fr;q=0.8, de;q=0.9')).toEqual([
      'en-US',
      'de',
      'th',
      'fr',
    ]);
  });

  it('drops the wildcard, q=0 and empty parts', () => {
    expect(parseAcceptLanguage('*, de;q=0, , th')).toEqual(['th']);
  });

  it.each([undefined, null, ''])('reads %j as no preference', (header) => {
    expect(parseAcceptLanguage(header)).toEqual([]);
  });
});

describe('languageForTag', () => {
  it.each([
    ['en', 'en-US'],
    ['en-US', 'en-US'],
    ['en-CA', 'en-US'],
    ['en-GB', 'en-GB'],
    ['en-AU', 'en-GB'],
    ['en-SG', 'en-GB'],
    ['th', 'th'],
    ['th-TH', 'th'],
    ['pt-BR', 'pt-BR'],
    ['pt-PT', 'pt'],
    ['pt', 'pt'],
    ['zh-CN', 'zh'],
    ['zh-Hans-CN', 'zh'],
    ['zh-TW', 'zh-TW'],
    ['zh-HK', 'zh-TW'],
    ['zh-Hant', 'zh-TW'],
    ['ms', 'ms-MY'],
    ['ms-BN', 'ms-MY'],
    ['es-MX', 'es'],
    ['de-AT', 'de'],
    ['fr-CA', 'fr'],
    ['ja-JP', 'ja'],
  ])('maps %s to %s', (tag, expected) => {
    expect(languageForTag(tag)).toBe(expected);
  });

  it.each(['nl', 'sv-SE', 'ru', 'xx', ''])('has no language for %j', (tag) => {
    expect(languageForTag(tag)).toBeNull();
  });
});

describe('languageFromAcceptLanguage', () => {
  it("takes the first language the app can show, skipping ones it can't", () => {
    expect(
      languageFromAcceptLanguage('nl, ru;q=0.9, th;q=0.8, en;q=0.7')
    ).toEqual({ language: 'th', tag: 'th' });
  });

  it('keeps the browser tag so formats can follow it', () => {
    expect(languageFromAcceptLanguage('en-GB,en;q=0.9')).toEqual({
      language: 'en-GB',
      tag: 'en-GB',
    });
  });

  it('is null when nothing is usable', () => {
    expect(languageFromAcceptLanguage('nl, ru')).toBeNull();
    expect(languageFromAcceptLanguage(undefined)).toBeNull();
  });
});

describe('formatsForTag', () => {
  it.each([
    ['en-US', 'MDY', '12h'],
    ['en-GB', 'DMY', '24h'],
    ['de-DE', 'DMY', '24h'],
    ['ja-JP', 'YMD', '24h'],
    ['th-TH', 'DMY', '24h'],
  ])('derives %s as %s with a %s clock', (tag, dateFormat, timeFormat) => {
    expect(formatsForTag(tag)).toEqual({ dateFormat, timeFormat });
  });

  it('is null for a tag Intl rejects', () => {
    expect(formatsForTag('not a tag')).toBeNull();
  });
});
