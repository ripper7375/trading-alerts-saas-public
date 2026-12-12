/**
 * The admin's price for the private monthly offer: SystemConfig `private_monthly_offer_price`.
 * Separate from the public prices (`affiliate_*`), never returned by a public route, and copied
 * onto each offer when it is sent.
 *
 * @module lib/offers/offer-config
 */

import { prisma } from '@/lib/db/prisma';

import {
  DEFAULT_OFFER_PRICE_USD,
  OFFER_PRICE_KEY,
  offerPriceOf,
} from './offer-rules';

/** The configured price, or the default when the key is missing or not a positive number. */
export async function getOfferPriceUsd(): Promise<number> {
  try {
    const row = await prisma.systemConfig.findUnique({
      where: { key: OFFER_PRICE_KEY },
      select: { value: true },
    });
    return offerPriceOf(row?.value) ?? DEFAULT_OFFER_PRICE_USD;
  } catch (error) {
    console.error(
      '[Offer] Could not read the offer price, using default:',
      error
    );
    return DEFAULT_OFFER_PRICE_USD;
  }
}
