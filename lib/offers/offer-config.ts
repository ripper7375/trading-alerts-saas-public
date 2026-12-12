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
  DEFAULT_OFFER_VALID_DAYS,
  OFFER_PRICE_KEY,
  offerPriceOf,
} from './offer-rules';

/** SystemConfig key: how the offer reaches people, `MANUAL` (an admin presses send) or `AUTO`. */
export const OFFER_MODE_KEY = 'private_offer_send_mode';

/** SystemConfig key: how many days an automatically sent offer stays open. */
export const OFFER_AUTO_DAYS_KEY = 'private_offer_auto_valid_days';

export type OfferSendMode = 'MANUAL' | 'AUTO';

/** Bounds of the automatic offer's life: it must end before the next run, 15 days or less away. */
export const MIN_AUTO_VALID_DAYS = 1;
export const MAX_AUTO_VALID_DAYS = 14;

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

async function readValue(key: string): Promise<string | null> {
  try {
    const row = await prisma.systemConfig.findUnique({
      where: { key },
      select: { value: true },
    });
    return row?.value ?? null;
  } catch (error) {
    console.error(`[Offer] Could not read ${key}:`, error);
    return null;
  }
}

/** How offers are sent. Anything but `AUTO` (a missing key, a typo) is `MANUAL`: never send by surprise. */
export async function getOfferSendMode(): Promise<OfferSendMode> {
  return (await readValue(OFFER_MODE_KEY)) === 'AUTO' ? 'AUTO' : 'MANUAL';
}

/** The life of an automatic offer in days, kept inside its bounds. */
export async function getAutoValidDays(): Promise<number> {
  const n = Math.floor(Number(await readValue(OFFER_AUTO_DAYS_KEY)));
  if (!Number.isFinite(n) || n < 1) return DEFAULT_OFFER_VALID_DAYS;
  return Math.min(MAX_AUTO_VALID_DAYS, Math.max(MIN_AUTO_VALID_DAYS, n));
}

export interface OfferSettingMeta {
  valueType: 'number' | 'string';
  description: string;
}

/**
 * Writes one offer setting to SystemConfig and a history row, as the other admin settings do.
 * Returns false (and writes nothing) when the value is already what is stored.
 */
export async function saveOfferSetting(
  key: string,
  oldValue: string,
  newValue: string,
  meta: OfferSettingMeta,
  admin: { id: string; email: string },
  reason?: string
): Promise<boolean> {
  if (oldValue === newValue) return false;
  await prisma.systemConfig.upsert({
    where: { key },
    create: {
      key,
      value: newValue,
      valueType: meta.valueType,
      category: 'offers',
      description: meta.description,
      updatedBy: admin.id,
    },
    update: { value: newValue, updatedBy: admin.id },
  });
  await prisma.systemConfigHistory.create({
    data: {
      configKey: key,
      oldValue,
      newValue,
      changedBy: admin.email,
      reason,
    },
  });
  return true;
}
