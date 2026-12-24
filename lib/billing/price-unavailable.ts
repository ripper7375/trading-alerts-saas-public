/**
 * Raised when an amount to charge cannot be read from SystemConfig: the
 * database did not answer, or the row is missing or unreadable. Nothing is
 * charged then. A code default would take a wrong amount from a customer
 * without anyone noticing.
 *
 * @module lib/billing/price-unavailable
 */

/** What the customer is told. */
export const PRICE_UNAVAILABLE_MESSAGE =
  'We could not confirm the price, so you have not been charged. Please try again.';

export class PriceUnavailableError extends Error {
  constructor(key: string) {
    super(`SystemConfig ${key} is unavailable`);
    this.name = 'PriceUnavailableError';
  }
}

/** The 503 body the checkout surfaces show. */
export const PRICE_UNAVAILABLE_BODY = {
  error: PRICE_UNAVAILABLE_MESSAGE,
  message: PRICE_UNAVAILABLE_MESSAGE,
  code: 'PRICE_UNAVAILABLE',
} as const;
