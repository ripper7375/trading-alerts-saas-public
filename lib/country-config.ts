import type { FxRateMetadata } from '@/lib/fx/rate-contract';

export interface CountryConfig {
  code: string;
  name: string;
  flag: string;
  language: string;
  currency: string;
  symbol: string;
  timezone: string;
  dateFormat: 'DMY' | 'MDY' | 'YMD';
  timeFormat: '12h' | '24h';
  exchangeRate: number;
}

export const SUPPORTED_COUNTRIES: Record<string, CountryConfig> = {
  gb: {
    code: 'GB',
    name: 'United Kingdom',
    flag: '🇬🇧',
    language: 'en-GB',
    currency: 'GBP',
    symbol: '£',
    timezone: 'Europe/London',
    dateFormat: 'DMY',
    timeFormat: '24h',
    exchangeRate: 0.78,
  },
  in: {
    code: 'IN',
    name: 'India',
    flag: '🇮🇳',
    language: 'hi',
    currency: 'INR',
    symbol: '₹',
    timezone: 'Asia/Kolkata',
    dateFormat: 'DMY',
    timeFormat: '12h',
    exchangeRate: 83.5,
  },
  ng: {
    code: 'NG',
    name: 'Nigeria',
    flag: '🇳🇬',
    language: 'en-US',
    currency: 'NGN',
    symbol: '₦',
    timezone: 'Africa/Lagos',
    dateFormat: 'DMY',
    timeFormat: '24h',
    exchangeRate: 1500,
  },
  pk: {
    code: 'PK',
    name: 'Pakistan',
    flag: '🇵🇰',
    language: 'ur',
    currency: 'PKR',
    symbol: 'Rs',
    timezone: 'Asia/Karachi',
    dateFormat: 'DMY',
    timeFormat: '12h',
    exchangeRate: 278,
  },
  vn: {
    code: 'VN',
    name: 'Vietnam',
    flag: '🇻🇳',
    language: 'vi',
    currency: 'VND',
    symbol: '₫',
    timezone: 'Asia/Ho_Chi_Minh',
    dateFormat: 'DMY',
    timeFormat: '24h',
    exchangeRate: 25400,
  },
  id: {
    code: 'ID',
    name: 'Indonesia',
    flag: '🇮🇩',
    language: 'id',
    currency: 'IDR',
    symbol: 'Rp',
    timezone: 'Asia/Jakarta',
    dateFormat: 'DMY',
    timeFormat: '24h',
    exchangeRate: 15800,
  },
  th: {
    code: 'TH',
    name: 'Thailand',
    flag: '🇹🇭',
    language: 'th',
    currency: 'THB',
    symbol: '฿',
    timezone: 'Asia/Bangkok',
    dateFormat: 'DMY',
    timeFormat: '24h',
    exchangeRate: 35.0,
  },
  za: {
    code: 'ZA',
    name: 'South Africa',
    flag: '🇿🇦',
    language: 'en-US',
    currency: 'ZAR',
    symbol: 'R',
    timezone: 'Africa/Johannesburg',
    dateFormat: 'DMY',
    timeFormat: '24h',
    exchangeRate: 18.5,
  },
  tr: {
    code: 'TR',
    name: 'Turkey',
    flag: '🇹🇷',
    language: 'tr',
    currency: 'TRY',
    symbol: '₺',
    timezone: 'Europe/Istanbul',
    dateFormat: 'DMY',
    timeFormat: '24h',
    exchangeRate: 32.5,
  },
  us: {
    code: 'US',
    name: 'United States',
    flag: '🇺🇸',
    language: 'en-US',
    currency: 'USD',
    symbol: '$',
    timezone: 'America/New_York',
    dateFormat: 'MDY',
    timeFormat: '12h',
    exchangeRate: 1.0,
  },
  eu: {
    code: 'EU',
    name: 'Eurozone',
    flag: '🇪🇺',
    language: 'de',
    currency: 'EUR',
    symbol: '€',
    timezone: 'Europe/Berlin',
    dateFormat: 'DMY',
    timeFormat: '24h',
    exchangeRate: 0.92,
  },
  jp: {
    code: 'JP',
    name: 'Japan',
    flag: '🇯🇵',
    language: 'ja',
    currency: 'JPY',
    symbol: '¥',
    timezone: 'Asia/Tokyo',
    dateFormat: 'YMD',
    timeFormat: '24h',
    exchangeRate: 155,
  },
  ae: {
    code: 'AE',
    name: 'United Arab Emirates',
    flag: '🇦🇪',
    language: 'ar',
    currency: 'AED',
    symbol: 'AED',
    timezone: 'Asia/Dubai',
    dateFormat: 'DMY',
    timeFormat: '12h',
    exchangeRate: 3.67,
  },
  fr: {
    code: 'FR',
    name: 'France',
    flag: '🇫🇷',
    language: 'fr',
    currency: 'EUR',
    symbol: '€',
    timezone: 'Europe/Paris',
    dateFormat: 'DMY',
    timeFormat: '24h',
    exchangeRate: 0.92,
  },
  kr: {
    code: 'KR',
    name: 'South Korea',
    flag: '🇰🇷',
    language: 'ko',
    currency: 'KRW',
    symbol: '₩',
    timezone: 'Asia/Seoul',
    dateFormat: 'YMD',
    timeFormat: '24h',
    exchangeRate: 1350,
  },
  br: {
    code: 'BR',
    name: 'Brazil',
    flag: '🇧🇷',
    language: 'pt-BR',
    currency: 'BRL',
    symbol: 'R$',
    timezone: 'America/Sao_Paulo',
    dateFormat: 'DMY',
    timeFormat: '24h',
    exchangeRate: 5.65,
  },
  my: {
    code: 'MY',
    name: 'Malaysia',
    flag: '🇲🇾',
    language: 'ms-MY',
    currency: 'MYR',
    symbol: 'RM',
    timezone: 'Asia/Kuala_Lumpur',
    dateFormat: 'DMY',
    timeFormat: '24h',
    exchangeRate: 4.45,
  },
  ph: {
    code: 'PH',
    name: 'Philippines',
    flag: '🇵🇭',
    language: 'en-US',
    currency: 'PHP',
    symbol: '₱',
    timezone: 'Asia/Manila',
    dateFormat: 'MDY',
    timeFormat: '12h',
    exchangeRate: 64.25,
  },
  mx: {
    code: 'MX',
    name: 'Mexico',
    flag: '🇲🇽',
    language: 'es',
    currency: 'MXN',
    symbol: 'MX$',
    timezone: 'America/Mexico_City',
    dateFormat: 'DMY',
    timeFormat: '24h',
    exchangeRate: 20.0,
  },
  cl: {
    code: 'CL',
    name: 'Chile',
    flag: '🇨🇱',
    language: 'es',
    currency: 'CLP',
    symbol: 'CLP$',
    timezone: 'America/Santiago',
    dateFormat: 'DMY',
    timeFormat: '24h',
    exchangeRate: 1023,
  },
};

/**
 * What a visitor sees when nothing says otherwise (no country prefix, no saved
 * choice, no usable GeoIP country): American English and US dollars. USD is
 * the currency every charge is made in, so a visitor we cannot place never sees
 * a converted price in a currency of a country they may not be in.
 */
export const DEFAULT_COUNTRY: CountryConfig = SUPPORTED_COUNTRIES['us']!;

export function getCountryByCode(code?: string): CountryConfig {
  if (!code) return DEFAULT_COUNTRY;
  const lower = code.toLowerCase();
  return SUPPORTED_COUNTRIES[lower] || DEFAULT_COUNTRY;
}

/**
 * Units of `currency` per 1 USD. Keyed by currency, never by country: a user
 * can pick a display currency that differs from their country (Thai language
 * with GBP), and converting with the country's rate would print a baht amount
 * behind a pound sign. Countries sharing a currency (EU and FR, both EUR)
 * carry the same rate. Only currencies of a supported country are listed, so
 * every rate comes from a country config rather than a guess.
 */
export const CURRENCY_USD_RATES: Record<string, number> = Object.fromEntries(
  Object.values(SUPPORTED_COUNTRIES).map((c) => [c.currency, c.exchangeRate])
);

/** Whether `currency` can be displayed (it has a conversion rate). */
export function isSupportedCurrency(currency?: string | null): boolean {
  return !!currency && currency.toUpperCase() in CURRENCY_USD_RATES;
}

/**
 * Live USD display rates (lib/fx/usd-rates.ts getDisplayUsdRates()), passed
 * from the server to formatCurrencyAmount() and the browser's LocaleProvider.
 * Client-safe type; the fetching module is server-only.
 */
export interface DisplayUsdRates extends FxRateMetadata {
  /** Units per 1 USD for every display currency (fixed rate where no live one). */
  rates: Record<string, number>;
  /** 'live' from the rate API, 'fallback' when the fixed rates are in use. */
  source: 'live' | 'fallback';
  /** When the rates were fetched, ISO 8601. */
  fetchedAt: string;
}

/**
 * Fixed rate for a display currency; an unknown code gets no conversion (1.0).
 * Only the fallback: prices are shown at the live rate when one is known
 * (formatCurrencyAmount's `rates`).
 */
export function exchangeRateForCurrency(currency?: string): number {
  if (!currency) return 1.0;
  return CURRENCY_USD_RATES[currency.toUpperCase()] ?? 1.0;
}

/**
 * Converts a USD amount into the display currency and formats it. The rate
 * is derived from `currency` itself, so the figure and the symbol can never
 * disagree. A currency with no rate (one saved before it was withdrawn, such
 * as CNY) is shown as unconverted USD rather than as a USD figure behind a
 * foreign symbol. Framework-agnostic (no React/browser APIs) so it can run in
 * both `lib/context/locale-context.tsx`'s client `formatCurrency()` and Server
 * Components that resolve preferences via `getServerLocalePreferences()`.
 */
export function formatCurrencyAmount(
  amountInUSD: number,
  {
    currency,
    language,
    rates,
  }: {
    currency: string;
    language?: string;
    /** Live display rates (units per USD); the fixed rate fills any gap. */
    rates?: Record<string, number>;
  }
): string {
  // an unknown price must read as unknown, not as "NaN" or a number
  if (!Number.isFinite(amountInUSD)) return '—';
  const displayCurrency = isSupportedCurrency(currency || 'GBP')
    ? (currency || 'GBP').toUpperCase()
    : 'USD';
  try {
    const rate =
      rates?.[displayCurrency] ?? exchangeRateForCurrency(displayCurrency);
    const convertedAmount = amountInUSD * rate;
    const intlLocale = language === 'pt' ? 'pt-PT' : language || 'en-GB';
    return new Intl.NumberFormat(intlLocale, {
      style: 'currency',
      currency: displayCurrency,
      maximumFractionDigits: convertedAmount >= 1000 ? 0 : 2,
    }).format(convertedAmount);
  } catch {
    return `USD ${amountInUSD.toFixed(2)}`;
  }
}
