/**
 * @jest-environment node
 *
 * The browser's base dictionary is en-GB without the entries it does not need
 * (scripts/i18n-build-client-base.js): a key that is its own English text, and a
 * dotted key whose English is already the `t()` fallback in the source. The
 * rule it has to keep: every `t()` answers exactly what it answered with the
 * whole of en-GB.
 *
 * @module __tests__/lib/i18n/client-base-dictionary.test
 */

import { gzipSync } from 'zlib';

import generated from '@/lib/i18n/generated/en-GB.client.json';
import enGB from '@/lib/i18n/dictionaries/en-GB.json';
import enUS from '@/lib/i18n/dictionaries/en-US.json';
import {
  BASE_DICTIONARY,
  peekDictionary,
} from '@/lib/i18n/client-dictionaries';
import { translate } from '@/lib/i18n/translate';

const {
  buildClientBase,
  scanSource,
  readSources,
  serialise,
} = require('../../../scripts/i18n-build-client-base.js');

const COMMAND = 'node scripts/i18n-build-client-base.js';

type Dictionary = Record<string, string>;

/** What the generator keeps of `dictionary`, given one source file. */
function build(dictionary: Dictionary, source: string): string[] {
  const usage = scanSource([{ name: 'fixture.tsx', text: source }]);
  return Object.keys(buildClientBase(dictionary, usage));
}

describe('which entries the generator leaves out', () => {
  it('a key that is its own English text', () => {
    expect(build({ 'Sign In': 'Sign In' }, `t('Sign In')`)).toEqual([]);
  });

  it('a dotted key whose English is the fallback in the source', () => {
    expect(build({ 'nav.home': 'Home' }, `t('nav.home', 'Home')`)).toEqual([]);
  });

  it('keeps a key whose value differs from the key and from the fallback', () => {
    expect(
      build(
        { 'nav.home': 'Start', Colour: 'Color' },
        `t('nav.home', 'Home'); t('Colour')`
      )
    ).toEqual(['nav.home', 'Colour']);
  });

  it('keeps a key that another entry would answer for once it was gone', () => {
    // t('Affiliates') would find "affiliates" through the normalised lookup.
    expect(
      build(
        { Affiliates: 'Affiliates', affiliates: 'affiliates' },
        `t('Affiliates')`
      )
    ).toEqual(['Affiliates', 'affiliates']);
  });

  it('keeps a key that is already in normalised form', () => {
    // It is what t('Codes') finds, so removing it would change that answer.
    expect(build({ codes: 'codes' }, `t('Codes')`)).toEqual(['codes']);
  });

  it('keeps a key that is called with a different or computed fallback', () => {
    expect(
      build(
        { 'Expand Sidebar': 'Expand Sidebar', 'Log Out': 'Log Out' },
        `t('Expand Sidebar', 'Show sidebar'); t('Log Out', label)`
      )
    ).toEqual(['Expand Sidebar', 'Log Out']);
  });

  it.each([
    ['without a fallback', `t('nav.home', 'Home'); t('nav.home')`],
    ['as data', `t('nav.home', 'Home'); const item = { key: 'nav.home' };`],
    ['as a JSX attribute', `t('nav.home', 'Home'); <T k="nav.home" />`],
  ])('keeps a dotted key that is also referenced %s', (_, source) => {
    expect(build({ 'nav.home': 'Home' }, source)).toEqual(['nav.home']);
  });

  it.each([
    ['a template', 't(`nav.item_${id}`)'],
    ['a concatenation', `t('nav.item_' + id)`],
    ['a namespace held in a variable', `const ns = 'nav.'; t(ns + id)`],
    ['a template that starts with a variable', 't(`${ns}.item_a`)'],
  ])('keeps the dotted keys that %s can reach', (_, dynamic) => {
    expect(
      build({ 'nav.item_a': 'A' }, `t('nav.item_a', 'A'); ${dynamic}`)
    ).toEqual(['nav.item_a']);
  });
});

describe('the generated base dictionary', () => {
  const full = enGB as Dictionary;
  const usage = scanSource(readSources());

  it(`matches what the generator writes (regenerate with: ${COMMAND})`, () => {
    expect(serialise(buildClientBase(full, usage))).toBe(serialise(generated));
  });

  it('is what the browser loads', () => {
    expect(BASE_DICTIONARY).toBe(generated);
  });

  it('stays small: it is in every visitor’s first load', () => {
    // 28 KB when this was written; the whole of en-GB was 108 KB.
    const size = gzipSync(JSON.stringify(generated), { level: 9 }).length;
    expect(size).toBeLessThan(45_000);
  });

  it.each([
    ['en-GB', full],
    ['en-US', enUS as Dictionary],
  ])(
    'answers every t() and string in the source as the whole %s dictionary does',
    (language, whole) => {
      const client = peekDictionary(language) as Dictionary;
      const differences: string[] = [];
      for (const { key, fallback } of usage.calls) {
        if (
          translate(client, key, fallback) !== translate(whole, key, fallback)
        ) {
          differences.push(`t(${JSON.stringify(key)})`);
        }
      }
      // A literal with no fallback of its own may reach t() through a variable.
      for (const text of usage.references) {
        if (translate(client, text) !== translate(whole, text)) {
          differences.push(JSON.stringify(text));
        }
      }
      expect(differences).toEqual([]);
    }
  );
});
