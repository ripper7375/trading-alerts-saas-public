/**
 * The server flag behind the private monthly offer. Off by default: with it unset no offer can be
 * sent, shown, opened or bought, and the checkout ignores an `offerId`.
 *
 * Read in each service from its own environment, so it must be set on the web app AND on the
 * money-service. Import-free; a byte-copy test keeps money-service/src/stripe/offer-flag.ts identical.
 *
 * @module lib/offers/offer-flag
 */

/** True only for the exact value `true` of `PRIVATE_OFFER_ENABLED`. */
export function isPrivateOfferEnabled(
  env: Readonly<Record<string, string | undefined>> = process.env
): boolean {
  return env['PRIVATE_OFFER_ENABLED'] === 'true';
}
