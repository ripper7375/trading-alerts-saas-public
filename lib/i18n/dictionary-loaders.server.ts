/**
 * The loaders for the server rendering of client components: the same
 * languages as `dictionary-loaders.browser.ts`, answered by `getDictionary()`
 * from the files on disk. An `import()` per language here would put every
 * dictionary into the server bundle a second time.
 *
 * `#dictionary-loaders` (package.json "imports") picks the file.
 *
 * @module lib/i18n/dictionary-loaders.server
 */

import type { DictionaryLoader } from '@/lib/i18n/dictionary-loaders.browser';
import { getDictionary } from '@/lib/i18n/get-dictionary';
import { SUPPORTED_LANGUAGE_CODES } from '@/lib/i18n/languages';

/** `client-dictionaries.ts` builds these two itself (base and overlay). */
const BUILT_IN = new Set(['en-GB', 'en-US']);

export const LOADERS: Record<string, DictionaryLoader> = Object.fromEntries(
  SUPPORTED_LANGUAGE_CODES.filter((code) => !BUILT_IN.has(code)).map((code) => [
    code,
    () => Promise.resolve({ default: getDictionary(code) }),
  ])
);
