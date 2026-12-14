/**
 * Server-Side GeoIP Locale Resolution
 *
 * Resolves a guest/new user's locale bundle from edge-injected GeoIP
 * headers (`cf-ipcountry` on Cloudflare, `x-vercel-ip-country` on Vercel)
 * so the very first server render already reflects their country instead
 * of always defaulting to `en-US`/USD and flipping after client-side
 * hydration (the FOUC-equivalent gap described in the language/timezone/
 * regional-format hand-off spec, §4).
 *
 * Mirrors the per-country bundle in `seed-code/trading-conversational-ai-ui-
 * pages-increment/lib/country-config.ts` (client-side reference), but is
 * keyed by the REAL ISO 3166-1 alpha-2 codes a GeoIP header actually sends
 * — that source file's `eu` row is a synthetic UI prefix, never a value
 * either header will contain, so Eurozone member codes are mapped to it
 * individually below.
 */

import type { DateFormat, TimeFormat } from './defaults';

export interface GeoLocaleBundle {
  countryCode: string;
  language: string;
  timezone: string;
  dateFormat: DateFormat;
  timeFormat: TimeFormat;
  currency: string;
}

/**
 * One Eurozone member's bundle. The currency is the euro and the formats are
 * the continental ones; what differs is the language and the timezone. The
 * language is the member's own when the app has a dictionary for it (German,
 * Spanish, Portuguese, French) and UK English otherwise, so a visitor from
 * Madrid is not shown German just because Germany is the largest euro market.
 */
function euroMember(language: string, timezone: string): GeoLocaleBundle {
  return {
    countryCode: 'EU',
    language,
    timezone,
    dateFormat: 'DMY',
    timeFormat: '24h',
    currency: 'EUR',
  };
}

/**
 * Eurozone members by ISO alpha-2 code. `FR` and `IT` are deliberately absent:
 * each has its own explicit bundle in `GEO_COUNTRY_TO_LOCALE` below.
 */
const EUROZONE_MEMBERS: Record<string, GeoLocaleBundle> = {
  DE: euroMember('de', 'Europe/Berlin'),
  AT: euroMember('de', 'Europe/Vienna'),
  ES: euroMember('es', 'Europe/Madrid'),
  PT: euroMember('pt', 'Europe/Lisbon'),
  LU: euroMember('fr', 'Europe/Luxembourg'),
  NL: euroMember('en-GB', 'Europe/Amsterdam'),
  BE: euroMember('en-GB', 'Europe/Brussels'),
  IE: euroMember('en-GB', 'Europe/Dublin'),
  FI: euroMember('en-GB', 'Europe/Helsinki'),
  GR: euroMember('en-GB', 'Europe/Athens'),
  SK: euroMember('en-GB', 'Europe/Bratislava'),
  SI: euroMember('en-GB', 'Europe/Ljubljana'),
  EE: euroMember('en-GB', 'Europe/Tallinn'),
  LV: euroMember('en-GB', 'Europe/Riga'),
  LT: euroMember('en-GB', 'Europe/Vilnius'),
  CY: euroMember('en-GB', 'Asia/Nicosia'),
  MT: euroMember('en-GB', 'Europe/Malta'),
  HR: euroMember('en-GB', 'Europe/Zagreb'),
};

const GEO_COUNTRY_TO_LOCALE: Record<string, GeoLocaleBundle> = {
  GB: {
    countryCode: 'GB',
    language: 'en-GB',
    timezone: 'Europe/London',
    dateFormat: 'DMY',
    timeFormat: '24h',
    currency: 'GBP',
  },
  IN: {
    countryCode: 'IN',
    language: 'hi',
    timezone: 'Asia/Kolkata',
    dateFormat: 'DMY',
    timeFormat: '12h',
    currency: 'INR',
  },
  NG: {
    countryCode: 'NG',
    language: 'en-US',
    timezone: 'Africa/Lagos',
    dateFormat: 'DMY',
    timeFormat: '24h',
    currency: 'NGN',
  },
  PK: {
    countryCode: 'PK',
    language: 'ur',
    timezone: 'Asia/Karachi',
    dateFormat: 'DMY',
    timeFormat: '12h',
    currency: 'PKR',
  },
  VN: {
    countryCode: 'VN',
    language: 'vi',
    timezone: 'Asia/Ho_Chi_Minh',
    dateFormat: 'DMY',
    timeFormat: '24h',
    currency: 'VND',
  },
  ID: {
    countryCode: 'ID',
    language: 'id',
    timezone: 'Asia/Jakarta',
    dateFormat: 'DMY',
    timeFormat: '24h',
    currency: 'IDR',
  },
  TH: {
    countryCode: 'TH',
    language: 'th',
    timezone: 'Asia/Bangkok',
    dateFormat: 'DMY',
    timeFormat: '24h',
    currency: 'THB',
  },
  ZA: {
    countryCode: 'ZA',
    language: 'en-US',
    timezone: 'Africa/Johannesburg',
    dateFormat: 'DMY',
    timeFormat: '24h',
    currency: 'ZAR',
  },
  TR: {
    countryCode: 'TR',
    language: 'tr',
    timezone: 'Europe/Istanbul',
    dateFormat: 'DMY',
    timeFormat: '24h',
    currency: 'TRY',
  },
  US: {
    countryCode: 'US',
    language: 'en-US',
    timezone: 'America/New_York',
    dateFormat: 'MDY',
    timeFormat: '12h',
    currency: 'USD',
  },
  JP: {
    countryCode: 'JP',
    language: 'ja',
    timezone: 'Asia/Tokyo',
    dateFormat: 'YMD',
    timeFormat: '24h',
    currency: 'JPY',
  },
  AE: {
    countryCode: 'AE',
    language: 'ar',
    timezone: 'Asia/Dubai',
    dateFormat: 'DMY',
    timeFormat: '12h',
    currency: 'AED',
  },
  FR: {
    countryCode: 'FR',
    language: 'fr',
    timezone: 'Europe/Paris',
    dateFormat: 'DMY',
    timeFormat: '24h',
    currency: 'EUR',
  },
  KR: {
    countryCode: 'KR',
    language: 'ko',
    timezone: 'Asia/Seoul',
    dateFormat: 'YMD',
    timeFormat: '24h',
    currency: 'KRW',
  },
  BR: {
    countryCode: 'BR',
    language: 'pt-BR',
    timezone: 'America/Sao_Paulo',
    dateFormat: 'DMY',
    timeFormat: '24h',
    currency: 'BRL',
  },
  MY: {
    countryCode: 'MY',
    language: 'ms-MY',
    timezone: 'Asia/Kuala_Lumpur',
    dateFormat: 'DMY',
    timeFormat: '24h',
    currency: 'MYR',
  },
  // Italy has no SUPPORTED_COUNTRIES row of its own (policy §4.A), so it keeps
  // the Eurozone `countryCode: 'EU'` but resolves to the Italian language.
  IT: {
    countryCode: 'EU',
    language: 'it',
    timezone: 'Europe/Rome',
    dateFormat: 'DMY',
    timeFormat: '24h',
    currency: 'EUR',
  },
};

Object.assign(GEO_COUNTRY_TO_LOCALE, EUROZONE_MEMBERS);

/**
 * Resolve a raw ISO 3166-1 alpha-2 country code (as sent by `cf-ipcountry`/
 * `x-vercel-ip-country`) to a locale bundle. Returns null for an unknown or
 * unsupported country (e.g. `XX`, the value Cloudflare sends for
 * non-geolocatable requests) — callers fall back to the app default.
 */
export function resolveLocaleFromCountryHeader(
  rawCountryCode?: string | null
): GeoLocaleBundle | null {
  if (!rawCountryCode) return null;
  return GEO_COUNTRY_TO_LOCALE[rawCountryCode.toUpperCase()] ?? null;
}

/**
 * Extracts the GeoIP country header value from a request, checking
 * Cloudflare's `cf-ipcountry` first, then Vercel's `x-vercel-ip-country`
 * (matches the precedence the hand-off spec's §6.B names explicitly).
 */
export function extractGeoCountryHeader(request: {
  headers: { get(name: string): string | null };
}): string | null {
  return (
    request.headers.get('cf-ipcountry') ||
    request.headers.get('x-vercel-ip-country') ||
    null
  );
}
