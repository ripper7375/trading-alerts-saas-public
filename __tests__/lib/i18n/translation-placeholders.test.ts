/**
 * @jest-environment node
 *
 * What a translation must keep from the English, in every dictionary:
 *  - the same placeholders, as often (a number written out in words stops following the admin's
 *    setting: Arabic said "the seven days" after trial days became adjustable);
 *  - `{plural}` is the English "s" the code appends, once: a non-Latin translation must not use
 *    it, or the screen shows that "s" after a Thai word;
 *  - the headings this branch renamed to DavinTrade are translated.
 */
import fs from 'node:fs';
import path from 'node:path';

const DIR = path.join(process.cwd(), 'lib', 'i18n', 'dictionaries');
const read = (locale: string): Record<string, string> =>
  JSON.parse(fs.readFileSync(path.join(DIR, `${locale}.json`), 'utf8'));

const english = read('en-US');
const locales = fs
  .readdirSync(DIR)
  .map((name) => name.replace(/\.json$/, ''))
  .filter((locale) => !locale.startsWith('en'));

const placeholders = (text: string): string =>
  (text.match(/\{[A-Za-z0-9_]+\}/g) ?? [])
    .filter((name) => name !== '{plural}')
    .sort()
    .join(' ');
const plurals = (text: string): number => text.split('{plural}').length - 1;
/** Any letter outside the Latin blocks: Arabic, Devanagari, Thai, CJK, Hangul. */
const NON_LATIN =
  /[\u0600-\u06ff\u0900-\u097f\u0e00-\u0e7f\u3040-\u9fff\uac00-\ud7af]/;

describe.each(locales)('%s translations', (locale) => {
  const entries = Object.entries(read(locale)).filter(
    ([key]) => english[key] !== undefined
  );

  it('keeps every placeholder of the English, as often', () => {
    const broken = entries
      .filter(
        ([key, value]) => placeholders(value) !== placeholders(english[key]!)
      )
      .map(([key]) => key);
    expect(broken).toEqual([]);
  });

  it('never shows the English plural "s" where it does not belong', () => {
    const broken = entries
      .filter(
        ([key, value]) =>
          plurals(value) > plurals(english[key]!) ||
          (plurals(value) > 0 && NON_LATIN.test(value))
      )
      .map(([key]) => key);
    expect(broken).toEqual([]);
  });

  it('translates the "Why Partner with DavinTrade?" heading', () => {
    const key = 'affiliate.resources.why_partner';
    expect(read(locale)[key]).not.toBe(english[key]);
  });
});
