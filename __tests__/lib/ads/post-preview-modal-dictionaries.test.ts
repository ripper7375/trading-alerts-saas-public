import { describe, expect, it } from '@jest/globals';
import fs from 'fs';
import path from 'path';

import { fillPlanTerms } from '@/lib/billing/plan-terms-text';
import { FREE_MODAL_DICTIONARY_KEYS } from '@/lib/ads/post-preview-modal';
import { SUPPORTED_LANGUAGE_CODES } from '@/lib/i18n/languages';

/**
 * TA-P8: every offered language carries the whole comparison (`terminalAds.freeModal.*`), with
 * `{price}` where English has it, no hard-coded price and the real alert figures.
 */

const DIR = path.join(process.cwd(), 'lib/i18n/dictionaries');
const dictionaries: Record<string, Record<string, string>> = {};
for (const code of SUPPORTED_LANGUAGE_CODES) {
  dictionaries[code] = JSON.parse(
    fillPlanTerms(fs.readFileSync(path.join(DIR, `${code}.json`), 'utf8'))
  ) as Record<string, string>;
}
const en = dictionaries['en-US'] as Record<string, string>;
const NON_ENGLISH = SUPPORTED_LANGUAGE_CODES.filter(
  (code) => !code.startsWith('en-')
);
// the price line: monthly today, every four months while the server flag is on
const PRICE_KEYS = [
  'terminalAds.freeModal.pro_price',
  'terminalAds.freeModal.pro_price_four',
];

const placeholders = (value: string): string[] =>
  value.match(/\{[A-Za-z_]+\}/g) ?? [];

describe('terminalAds.freeModal.* in the dictionaries', () => {
  it('covers the 20 languages', () => {
    expect(SUPPORTED_LANGUAGE_CODES).toHaveLength(20);
    expect(NON_ENGLISH).toHaveLength(18);
  });

  it.each(SUPPORTED_LANGUAGE_CODES)(
    '%s has exactly the listed keys, none empty',
    (code) => {
      const dictionary = dictionaries[code] as Record<string, string>;
      const present = Object.keys(dictionary).filter((key) =>
        key.startsWith('terminalAds.freeModal.')
      );
      expect(present.sort()).toEqual([...FREE_MODAL_DICTIONARY_KEYS].sort());
      for (const key of FREE_MODAL_DICTIONARY_KEYS) {
        expect((dictionary[key] ?? '').trim()).not.toBe('');
      }
    }
  );

  it.each(NON_ENGLISH)('%s translates the copy', (code) => {
    const dictionary = dictionaries[code] as Record<string, string>;
    for (const key of FREE_MODAL_DICTIONARY_KEYS) {
      expect({ key, value: dictionary[key] }).not.toEqual({
        key,
        value: en[key],
      });
    }
  });

  it.each(SUPPORTED_LANGUAGE_CODES)(
    '%s keeps {price} once, only on the price line, and hard-codes no price',
    (code) => {
      const dictionary = dictionaries[code] as Record<string, string>;
      for (const key of FREE_MODAL_DICTIONARY_KEYS) {
        const value = dictionary[key] as string;
        expect(placeholders(value)).toEqual(
          PRICE_KEYS.includes(key) ? ['{price}'] : []
        );
        expect(value).not.toMatch(/[$€£¥]|(?<![A-Z])USD(?![A-Z])/);
      }
    }
  );

  it.each(SUPPORTED_LANGUAGE_CODES)(
    '%s states 100 alerts for PRO, 0 for Free and the 7-day trial',
    (code) => {
      const dictionary = dictionaries[code] as Record<string, string>;
      expect(dictionary['terminalAds.freeModal.pro_alerts']).toMatch(/100/);
      expect(dictionary['terminalAds.freeModal.free_alerts']).toMatch(/0/);
      expect(dictionary['terminalAds.freeModal.pro_tag']).toMatch(/7/);
      expect(dictionary['terminalAds.freeModal.description']).toMatch(/7/);
    }
  );

  it('keeps the lead Davin worded, in both English files', () => {
    for (const code of ['en-US', 'en-GB']) {
      expect(dictionaries[code]?.['terminalAds.freeModal.description']).toBe(
        'Your Free plan includes live XAUUSD charts with no time limit. You may click PRO upgrade for a 7-day free trial to continue your PRO experience as you had in the preview mode.'
      );
    }
  });
});
