import { readFileSync } from 'fs';
import path from 'path';
import { describe, it, expect } from '@jest/globals';

import { SUPPORTED_LANGUAGES } from '@/lib/i18n/languages';

/**
 * TA-P5: the preview sheets and the guest footer speak all 19 locales, with a translation in the 17
 * that are not English, and keep the figures and product names of the approved English.
 */

const KEYS = [
  'terminalAds.explore.included',
  'terminalAds.explore.create_account',
  'terminalAds.explore.back',
  'terminalAds.explore.dashboard_title',
  'terminalAds.explore.dashboard_body',
  'terminalAds.explore.alerts_title',
  'terminalAds.explore.alerts_body',
  'terminalAds.explore.notifications_title',
  'terminalAds.explore.notifications_body',
  'terminalAds.sidebar.guest',
  'terminalAds.sidebar.sign_in',
];

/** Words a language shares with English. */
const SAME_AS_ENGLISH = new Set(['fr:terminalAds.explore.notifications_title']);

function dictionary(locale: string): Record<string, string> {
  return JSON.parse(
    readFileSync(
      path.join(process.cwd(), 'lib', 'i18n', 'dictionaries', `${locale}.json`),
      'utf8'
    )
  ) as Record<string, string>;
}

const locales: string[] = SUPPORTED_LANGUAGES.map((language) =>
  typeof language === 'string' ? language : (language as { code: string }).code
);

describe('terminalAds explore and sidebar strings', () => {
  const english = dictionary('en-US');

  it('covers 20 locales', () => {
    expect(locales).toHaveLength(20);
  });

  it.each(locales)('%s has every key, translated unless English', (locale) => {
    const strings = dictionary(locale);
    for (const key of KEYS) {
      const value = strings[key];
      expect(value?.trim()).toBeTruthy();
      if (
        !locale.startsWith('en') &&
        !SAME_AS_ENGLISH.has(`${locale}:${key}`)
      ) {
        expect(value).not.toBe(english[key]);
      }
    }
  });

  it.each(locales)('%s keeps XAUUSD, the limit of 100 and PRO', (locale) => {
    const strings = dictionary(locale);
    expect(strings['terminalAds.explore.included']).toContain('PRO');
    for (const key of [
      'terminalAds.explore.dashboard_body',
      'terminalAds.explore.alerts_body',
    ]) {
      expect(strings[key]).toContain('XAUUSD');
      expect(strings[key]).toContain('100');
    }
  });

  // The dashboard shows no API usage figure: nothing records API requests.
  it.each(locales)('%s promises no API usage on the dashboard', (locale) => {
    expect(
      dictionary(locale)['terminalAds.explore.dashboard_body']
    ).not.toContain('API');
  });
});
