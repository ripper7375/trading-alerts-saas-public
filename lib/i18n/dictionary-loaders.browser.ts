/**
 * The browser's loaders: one literal `import()` per language, so the bundler
 * cuts one chunk for each and a language added to `SUPPORTED_LANGUAGES` without
 * an entry here is caught by `__tests__/lib/i18n/client-dictionaries.test.ts`.
 *
 * `#dictionary-loaders` (package.json "imports") picks this file for browser
 * builds and `dictionary-loaders.server.ts` for the server.
 *
 * @module lib/i18n/dictionary-loaders.browser
 */

export type DictionaryLoader = () => Promise<{
  default: Record<string, string>;
}>;

export const LOADERS: Record<string, DictionaryLoader> = {
  ar: () => import('@/lib/i18n/dictionaries/ar.json'),
  de: () => import('@/lib/i18n/dictionaries/de.json'),
  es: () => import('@/lib/i18n/dictionaries/es.json'),
  fr: () => import('@/lib/i18n/dictionaries/fr.json'),
  hi: () => import('@/lib/i18n/dictionaries/hi.json'),
  id: () => import('@/lib/i18n/dictionaries/id.json'),
  it: () => import('@/lib/i18n/dictionaries/it.json'),
  ja: () => import('@/lib/i18n/dictionaries/ja.json'),
  ko: () => import('@/lib/i18n/dictionaries/ko.json'),
  'ms-MY': () => import('@/lib/i18n/dictionaries/ms-MY.json'),
  pt: () => import('@/lib/i18n/dictionaries/pt.json'),
  'pt-BR': () => import('@/lib/i18n/dictionaries/pt-BR.json'),
  th: () => import('@/lib/i18n/dictionaries/th.json'),
  tr: () => import('@/lib/i18n/dictionaries/tr.json'),
  ur: () => import('@/lib/i18n/dictionaries/ur.json'),
  vi: () => import('@/lib/i18n/dictionaries/vi.json'),
  zh: () => import('@/lib/i18n/dictionaries/zh.json'),
  'zh-TW': () => import('@/lib/i18n/dictionaries/zh-TW.json'),
};
