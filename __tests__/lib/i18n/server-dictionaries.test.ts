/**
 * @jest-environment node
 *
 * The server holds one copy of each dictionary: the JSON file itself.
 *
 * Before, Next.js bundled every dictionary twice into the function that serves
 * the pages (once for Server Components through `get-dictionary.ts`, once for
 * the server rendering of client components through the per-language
 * `import()`), 17.7 MB in all on 2026-12-27.
 */
import fs from 'fs';
import path from 'path';

import { getDictionary } from '@/lib/i18n/get-dictionary';
import { SUPPORTED_LANGUAGE_CODES } from '@/lib/i18n/languages';

const ROOT = path.resolve(__dirname, '..', '..', '..');
const read = (file: string): string =>
  fs.readFileSync(path.join(ROOT, file), 'utf8');

describe('getDictionary', () => {
  it.each(SUPPORTED_LANGUAGE_CODES)('answers %s with its file', (code) => {
    expect(getDictionary(code)).toEqual(
      JSON.parse(read(`lib/i18n/dictionaries/${code}.json`))
    );
  });

  // The language can come from a cookie: it must never name a path or a
  // property every object has.
  it.each([
    'xx',
    '',
    '../../../package',
    'en-GB/../th',
    '__proto__',
    'constructor',
  ])('answers %j with English (UK)', (code) => {
    expect(getDictionary(code)).toBe(getDictionary('en-GB'));
  });

  it('reads a language once', () => {
    expect(getDictionary('th')).toBe(getDictionary('th'));
  });

  it('bundles no dictionary', () => {
    expect(read('lib/i18n/get-dictionary.ts')).not.toMatch(
      /(from |import\()['"][^'"]*dictionaries\//
    );
  });
});

describe('the loaders behind the client dictionaries', () => {
  it('give the server the same languages as the browser', async () => {
    const server = await import('@/lib/i18n/dictionary-loaders.server');
    const browser = await import('@/lib/i18n/dictionary-loaders.browser');

    expect(Object.keys(server.LOADERS).sort()).toEqual(
      Object.keys(browser.LOADERS).sort()
    );
  });

  it('answer on the server with what getDictionary holds', async () => {
    const { LOADERS } = await import('@/lib/i18n/dictionary-loaders.server');

    expect((await LOADERS.th!()).default).toBe(getDictionary('th'));
  });

  it('are chosen by where the code runs', () => {
    const { imports } = JSON.parse(read('package.json'));

    expect(imports?.['#dictionary-loaders']).toEqual({
      browser: './lib/i18n/dictionary-loaders.browser.ts',
      default: './lib/i18n/dictionary-loaders.server.ts',
    });
    expect(read('lib/i18n/client-dictionaries.ts')).toContain(
      "from '#dictionary-loaders'"
    );
  });
});
