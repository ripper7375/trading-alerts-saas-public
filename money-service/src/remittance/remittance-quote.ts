/**
 * Remittance Agent quote rules: the money-service copy of the SHARED block in
 * lib/remittance/quote.ts (money-service code is hand-synced, never a shared package).
 * Import-free, so the root suite can import it without NestJS.
 * __tests__/lib/remittance/quote.test.ts fails on any difference.
 *
 * @module remittance/remittance-quote
 */

// SHARED-BEGIN (byte-identical in lib/remittance/quote.ts and money-service/src/remittance)

/**
 * Currencies paid in whole units: IDR and VND have no minor unit in use on
 * their bank rails; CLP, JPY and KRW have none at all. THB is charged in
 * whole baht here as on the Thai bank-transfer lane (lib/transfer/quote.ts).
 */
export const ZERO_DECIMAL_CURRENCIES: readonly string[] = [
  'IDR',
  'VND',
  'CLP',
  'JPY',
  'KRW',
  'THB',
];

/**
 * Currencies paid to the cent. With the list above this covers the whole rate
 * table; a currency in neither list is refused, never guessed.
 */
export const TWO_DECIMAL_CURRENCIES: readonly string[] = [
  'USD',
  'GBP',
  'EUR',
  'INR',
  'NGN',
  'PKR',
  'ZAR',
  'TRY',
  'AED',
  'BRL',
  'MYR',
  'PHP',
  'MXN',
];

export interface RemittanceRateTable {
  source: 'live' | 'fallback';
  provider?: 'currencybeacon' | 'frankfurter' | 'fixed';
  fetchedAt: string;
  rateUpdatedAt?: string | null;
  rates: Record<string, number>;
}

export type LocalQuote =
  | {
      ok: true;
      currency: string;
      localAmount: number;
      fxRate: number;
      fxAsOf: string;
    }
  | { ok: false; reason: 'NO_LIVE_RATE' };

function decimalsFor(currency: string): 0 | 2 {
  if (ZERO_DECIMAL_CURRENCIES.includes(currency)) return 0;
  if (TWO_DECIMAL_CURRENCIES.includes(currency)) return 2;
  throw new Error(`Unsupported local currency: ${currency}`);
}

const isPositive = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

/**
 * `usd * unitsPerUsd` rounded up to the currency's precision. The product is
 * rounded to six decimals first, so floating-point noise (3344.0000000000005)
 * cannot push an exact amount up by one unit.
 */
export function localAmountFor(
  priceUsd: number,
  unitsPerUsd: number,
  currency: string
): number {
  const factor = 10 ** decimalsFor(currency);
  if (!isPositive(priceUsd)) {
    throw new Error('localAmountFor: the USD price must be a positive number');
  }
  if (!isPositive(unitsPerUsd)) {
    throw new Error('localAmountFor: the rate must be a positive number');
  }
  const product = Number((priceUsd * unitsPerUsd).toFixed(6));
  // A whole unit has nothing to scale, so it is the same arithmetic as thbAmountFor.
  if (factor === 1) return Math.ceil(product);
  return Math.ceil(Number((product * factor).toFixed(4))) / factor;
}

/** Quote a USD total in `currency`, from a live rate only. */
export function quoteLocalAmount(
  priceUsd: number,
  currency: string,
  table: RemittanceRateTable
): LocalQuote {
  decimalsFor(currency);
  const rate = table.rates[currency];
  if (
    table.source !== 'live' ||
    table.provider !== 'currencybeacon' ||
    !isPositive(rate)
  ) {
    return { ok: false, reason: 'NO_LIVE_RATE' };
  }
  return {
    ok: true,
    currency,
    localAmount: localAmountFor(priceUsd, rate, currency),
    fxRate: rate,
    fxAsOf: table.rateUpdatedAt ?? table.fetchedAt,
  };
}

// SHARED-END
