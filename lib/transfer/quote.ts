/**
 * The baht amount of a transfer order (WP-B2, decision D3): the USD price from
 * SystemConfig times the LIVE USD->THB rate, rounded UP to a whole baht. A
 * fallback or fixed rate table is refused (`NO_LIVE_RATE`): quoting from a
 * stale rate could under-collect, and the customer is about to pay exactly
 * this number.
 *
 * Pure: the caller passes the table (`getUsdRateTable({ fresh: true })`).
 *
 * @module lib/transfer/quote
 */

export interface RateTableLike {
  source: 'live' | 'fallback';
  provider?: 'currencybeacon' | 'frankfurter' | 'fixed';
  fetchedAt: string;
  rateUpdatedAt?: string | null;
  rates: Record<string, number>;
}

export type ThbQuote =
  | { ok: true; amountThb: number; fxRate: number; fxAsOf: string }
  | { ok: false; reason: 'NO_LIVE_RATE' };

/**
 * `usd * thbPerUsd` rounded up to a whole baht. The product is rounded to six
 * decimals first, so floating-point noise (3344.0000000000005) cannot push an
 * exact amount up by a baht.
 */
export function thbAmountFor(priceUsd: number, thbPerUsd: number): number {
  if (!Number.isFinite(priceUsd) || priceUsd <= 0) {
    throw new Error('thbAmountFor: the USD price must be a positive number');
  }
  if (!Number.isFinite(thbPerUsd) || thbPerUsd <= 0) {
    throw new Error(
      'thbAmountFor: the USD->THB rate must be a positive number'
    );
  }
  return Math.ceil(Number((priceUsd * thbPerUsd).toFixed(6)));
}

export function quoteThb(priceUsd: number, table: RateTableLike): ThbQuote {
  const rate = table.rates['THB'];
  if (
    table.source !== 'live' ||
    table.provider === 'fixed' ||
    typeof rate !== 'number' ||
    !Number.isFinite(rate) ||
    rate <= 0
  ) {
    return { ok: false, reason: 'NO_LIVE_RATE' };
  }
  return {
    ok: true,
    amountThb: thbAmountFor(priceUsd, rate),
    fxRate: rate,
    fxAsOf: table.rateUpdatedAt ?? table.fetchedAt,
  };
}
