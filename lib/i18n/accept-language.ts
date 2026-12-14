/**
 * Reading the browser's own language preference (the `Accept-Language` request
 * header) for a first-time visitor who has not chosen anything yet.
 *
 * Order of authority for a visitor's language (see `resolvePreferences`):
 * URL country prefix > their saved choice (cookie) > this header > the language
 * of the country their IP is in > the default. The header outranks the IP
 * because it is what the visitor set up on purpose: a Thai resident whose
 * browser is in English reads English, and someone abroad keeps their own.
 *
 * Also derives the date and time format from the same tag with `Intl`, so
 * those follow the browser's locale rather than a table kept by this app.
 *
 * Pure: no `next/headers`, no browser globals (it runs in the root layout and
 * in tests).
 *
 * @module lib/i18n/accept-language
 */

import { SUPPORTED_LANGUAGE_CODES } from './languages';

export interface AcceptedLanguage {
  /** The app language code (one of `SUPPORTED_LANGUAGES`), e.g. `pt-BR`. */
  language: string;
  /** The browser's own tag it came from, e.g. `en-AU`. Feeds `formatsForTag`. */
  tag: string;
}

const SUPPORTED_BY_LOWERCASE = new Map(
  SUPPORTED_LANGUAGE_CODES.map((code) => [code.toLowerCase(), code])
);

/** English regions that read American English; any other `en-XX` reads UK English. */
const AMERICAN_ENGLISH_REGIONS = new Set(['us', 'ca', 'ph', 'pr']);

const TRADITIONAL_CHINESE_REGIONS = new Set(['tw', 'hk', 'mo']);

/** `Accept-Language` tags in the order the browser prefers them. */
export function parseAcceptLanguage(header?: string | null): string[] {
  if (!header) return [];
  return header
    .split(',')
    .map((part, index) => {
      const [rawTag = '', ...params] = part.trim().split(';');
      const tag = rawTag.trim();
      let quality = 1;
      for (const param of params) {
        const [key, value] = param.trim().split('=');
        if (key?.trim().toLowerCase() === 'q') {
          const parsed = Number(value);
          quality = Number.isFinite(parsed) ? parsed : 0;
        }
      }
      return { tag, quality, index };
    })
    .filter(({ tag, quality }) => tag && tag !== '*' && quality > 0)
    .sort((a, b) => b.quality - a.quality || a.index - b.index)
    .map(({ tag }) => tag);
}

/** The app language a browser tag maps to, or null when the app has none. */
export function languageForTag(tag: string): string | null {
  const lower = tag.toLowerCase().replace(/_/g, '-');
  const exact = SUPPORTED_BY_LOWERCASE.get(lower);
  if (exact) return exact;

  const [base = '', ...rest] = lower.split('-');
  const region = rest.find((part) => part.length === 2);
  const script = rest.find((part) => part.length === 4);

  switch (base) {
    case 'en':
      return !region || AMERICAN_ENGLISH_REGIONS.has(region)
        ? 'en-US'
        : 'en-GB';
    case 'zh':
      return script === 'hant' ||
        (region && TRADITIONAL_CHINESE_REGIONS.has(region))
        ? 'zh-TW'
        : 'zh';
    case 'pt':
      return region === 'br' ? 'pt-BR' : 'pt';
    case 'ms':
      return 'ms-MY';
    default:
      return SUPPORTED_BY_LOWERCASE.get(base) ?? null;
  }
}

/** The first of the browser's languages that the app can show, if any. */
export function languageFromAcceptLanguage(
  header?: string | null
): AcceptedLanguage | null {
  for (const tag of parseAcceptLanguage(header)) {
    const language = languageForTag(tag);
    if (language) return { language, tag };
  }
  return null;
}

export type DateOrder = 'MDY' | 'DMY' | 'YMD';
export type HourStyle = '12h' | '24h';

/**
 * The date order and 12/24-hour clock `Intl` uses for a browser tag
 * (`en-US` -> MDY, 12h; `en-GB` -> DMY, 24h; `ja` -> YMD, 24h). Null when the
 * runtime does not know the tag.
 */
export function formatsForTag(
  tag: string
): { dateFormat: DateOrder; timeFormat: HourStyle } | null {
  try {
    const parts = new Intl.DateTimeFormat(tag, {
      timeZone: 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(Date.UTC(2001, 10, 23));
    const order = parts
      .map((part) => part.type)
      .filter((type) => type === 'day' || type === 'month' || type === 'year');
    const first = order[0];
    const dateFormat: DateOrder =
      first === 'year' ? 'YMD' : first === 'month' ? 'MDY' : 'DMY';

    // `hourCycle` is in the runtime's ResolvedDateTimeFormatOptions but not in every TS lib.
    const hourCycle = (
      new Intl.DateTimeFormat(tag, {
        hour: 'numeric',
      }).resolvedOptions() as { hourCycle?: string }
    ).hourCycle;
    const timeFormat: HourStyle =
      hourCycle === 'h11' || hourCycle === 'h12' ? '12h' : '24h';

    return { dateFormat, timeFormat };
  } catch {
    return null;
  }
}
