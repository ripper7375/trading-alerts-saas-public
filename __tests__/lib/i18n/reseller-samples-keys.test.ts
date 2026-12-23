/**
 * The reseller portal's "Free samples" texts (M5) exist in every dictionary, are translated in the
 * non-English ones, keep the placeholders of the English text, and are exactly the keys the portal
 * asks for.
 */

import fs from 'fs';
import path from 'path';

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

const KEYS = Object.keys(english)
  .filter(
    (k) => k.startsWith('reseller.samples.') || k === 'reseller.tab.samples'
  )
  .sort();

const SOURCES = [
  'components/reseller/dashboard/samples-tab.tsx',
  'components/reseller/dashboard/reseller-dashboard.tsx',
];

it('has one dictionary row for every key the portal asks for, and no unused row', () => {
  const asked = new Map<string, string>();
  for (const file of SOURCES) {
    const source = fs.readFileSync(path.join(process.cwd(), file), 'utf8');
    for (const match of source.matchAll(
      /'(reseller\.(?:samples\.[\w.]+|tab\.samples))',\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")/g
    )) {
      asked.set(match[1]!, (match[2] ?? match[3])!.replace(/\\'/g, "'"));
    }
  }
  expect([...asked.keys()].sort()).toEqual(KEYS);
  // the English fallback in the component is the English dictionary text
  for (const [key, fallback] of asked) {
    expect([key, english[key]]).toEqual([key, fallback]);
  }
});

it('covers all 20 dictionaries', () => {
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
    expect(KEYS.filter((key) => dictionary[key] === english[key])).toEqual([]);
  }
);

it('tells the reseller the codes are free and must never be sold', () => {
  expect(english['reseller.samples.reminder']).toMatch(/free.*never sell/i);
});
