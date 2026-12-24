/**
 * The free-sample texts (M2: `/redeem`, the no-card trial banner) exist in every
 * dictionary, are translated in the non-English ones, keep the placeholders of
 * the English text, and never promise that free days carry over to a card.
 */

import fs from 'fs';
import path from 'path';

import { SUPPORTED_LANGUAGES } from '@/lib/i18n/languages';

const KEYS = [
  'redeem.title',
  'redeem.subtitle',
  'redeem.signin_prompt',
  'redeem.code_label',
  'redeem.sample.notice',
  'redeem.sample.success_body',
  'redeem.carried_days',
  'redeem.pending_prompt',
  'redeem.resume.message',
  'redeem.resume.action',
  'redeem.error.sample_disabled',
  'redeem.error.already_pro',
  'redeem.error.trial_used',
  'redeem.error.not_eligible',
  'redeem.error.sample_limit',
  'billing.redeem_pro_code',
  'billing.see_plans',
  'billing.trial_reseller_contact',
];

const DIR = path.join(process.cwd(), 'lib/i18n/dictionaries');
const load = (locale: string): Record<string, string> =>
  JSON.parse(
    fs
      .readFileSync(path.join(DIR, `${locale}.json`), 'utf8')
      .replace(/^\uFEFF/, '')
  ) as Record<string, string>;

const placeholders = (text: string): string[] =>
  (text.match(/\{[a-zA-Z]+\}/g) ?? []).sort();

const english = load('en-US');
const locales = fs
  .readdirSync(DIR)
  .filter((f) => f.endsWith('.json'))
  .map((f) => f.replace(/\.json$/, ''));

describe('free sample texts', () => {
  it('covers every dictionary there is', () => {
    expect(locales.sort()).toEqual(
      SUPPORTED_LANGUAGES.map((l) => l.code).sort()
    );
    expect(locales).toHaveLength(20);
  });

  it.each(locales)('%s has every key with the same placeholders', (locale) => {
    const dictionary = load(locale);
    for (const key of KEYS) {
      expect([key, Boolean(dictionary[key]?.trim())]).toEqual([key, true]);
      expect([key, placeholders(dictionary[key]!)]).toEqual([
        key,
        placeholders(english[key]!),
      ]);
    }
  });

  it.each(locales.filter((l) => !l.startsWith('en-')))(
    '%s is translated, not copied from English',
    (locale) => {
      const dictionary = load(locale);
      const copied = KEYS.filter((key) => dictionary[key] === english[key]);
      expect(copied).toEqual([]);
    }
  );

  it('promises nothing about free days and a card', () => {
    for (const key of KEYS) {
      expect(english[key]).not.toMatch(/card subscription|card payment/i);
    }
    expect(english['redeem.sample.notice']).not.toMatch(/\d/);
  });
});
