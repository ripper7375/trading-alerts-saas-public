/**
 * Affiliate Dynamic Configuration (Database-backed)
 *
 * Server-only functions that fetch affiliate program configuration from
 * SystemConfig, allowing admins to change discount/commission/pricing
 * values without a code deployment.
 *
 * Split out of lib/affiliate/constants.ts (F22, Session 2-4 follow-up):
 * these functions import the Prisma singleton, which pulls in
 * @prisma/adapter-pg → pg → Node's `dns` module. constants.ts is imported
 * by 'use client' pages for its plain AFFILIATE_CONFIG object — having the
 * Prisma import in the same file tainted the whole module for any client
 * bundle that touched it, breaking `npm run build`
 * (`app/affiliate/register/page.tsx` → constants.ts → this code).
 * Server-only code must live in its own file so client components can
 * import the plain constants without pulling in a server-only dependency
 * chain.
 *
 * @module lib/affiliate/db
 */

import { PriceUnavailableError } from '@/lib/billing/price-unavailable';
import 'server-only';

import { prisma } from '@/lib/db/prisma';

import { AFFILIATE_CONFIG, type DynamicAffiliateConfig } from './constants';

/**
 * Fetch current affiliate configuration from SystemConfig database.
 *
 * Use this function in backend code (API routes, cron jobs, webhooks)
 * to get the current discount and commission percentages.
 *
 * For frontend code, use the useAffiliateConfig hook instead.
 *
 * @returns Current affiliate configuration from database
 *
 * @example
 * ```typescript
 * // In an API route or cron job:
 * const config = await getAffiliateConfigFromDB();
 *
 * const discountAmount = price * (config.discountPercent / 100);
 * const netRevenue = price - discountAmount;
 * const commission = netRevenue * (config.commissionPercent / 100);
 * ```
 */
export async function getAffiliateConfigFromDB(): Promise<DynamicAffiliateConfig> {
  try {
    const configs = await prisma.systemConfig.findMany({
      where: {
        key: {
          in: [
            'affiliate_discount_percent',
            'affiliate_commission_percent',
            'affiliate_codes_per_month',
            'affiliate_base_price',
            'affiliate_three_day_price',
            'affiliate_annual_price',
            'affiliate_four_month_price',
          ],
        },
      },
    });

    const configMap: Record<string, string> = {};
    for (const config of configs) {
      configMap[config.key] = config.value;
    }

    return {
      discountPercent: parseFloat(
        configMap['affiliate_discount_percent'] || '20.0'
      ),
      commissionPercent: parseFloat(
        configMap['affiliate_commission_percent'] || '20.0'
      ),
      codesPerMonth: parseInt(
        configMap['affiliate_codes_per_month'] || '15',
        10
      ),
      // NaN with no row: a price is never assumed (charges use the strict
      // getters, which refuse)
      basePriceUsd: parseFloat(configMap['affiliate_base_price'] ?? ''),
      threeDayPriceUsd: parseFloat(
        configMap['affiliate_three_day_price'] ?? ''
      ),
      annualPriceUsd: parseFloat(configMap['affiliate_annual_price'] ?? ''),
      fourMonthPriceUsd: parseFloat(
        configMap['affiliate_four_month_price'] ?? ''
      ),
    };
  } catch (error) {
    console.error(
      '[AffiliateConfig] Failed to fetch config from DB, using defaults:',
      error
    );
    // Return defaults on error
    return {
      discountPercent: AFFILIATE_CONFIG.DISCOUNT_PERCENT,
      commissionPercent: AFFILIATE_CONFIG.COMMISSION_PERCENT,
      codesPerMonth: AFFILIATE_CONFIG.CODES_PER_MONTH,
      basePriceUsd: Number.NaN,
      threeDayPriceUsd: Number.NaN,
      annualPriceUsd: Number.NaN,
      fourMonthPriceUsd: Number.NaN,
    };
  }
}

/**
 * One figure that decides what a customer pays. Unlike
 * `getAffiliateConfigFromDB()` (reports and displays), it never falls back to a
 * code default.
 *
 * @throws PriceUnavailableError when the database does not answer, or the row
 * is missing or not a number inside `accepts`
 */
async function chargeFigure(
  key: string,
  accepts: (value: number) => boolean
): Promise<number> {
  let value: number;
  try {
    const rows = await prisma.systemConfig.findMany({
      where: { key: { in: [key] } },
    });
    value = parseFloat(rows.find((row) => row.key === key)?.value ?? '');
  } catch (error) {
    console.error(`[AffiliateConfig] Failed to read ${key}:`, error);
    throw new PriceUnavailableError(key);
  }
  if (!Number.isFinite(value) || !accepts(value)) {
    console.error(`[AffiliateConfig] ${key} is missing or invalid`);
    throw new PriceUnavailableError(key);
  }
  return value;
}

const isPrice = (value: number): boolean => value > 0;
const isPercent = (value: number): boolean => value >= 0 && value <= 100;

/**
 * Get discount percent from SystemConfig
 * @returns Current discount percentage
 */
export async function getDiscountPercent(): Promise<number> {
  return chargeFigure('affiliate_discount_percent', isPercent);
}

/**
 * Get commission percent from SystemConfig
 * @returns Current commission percentage
 */
export async function getCommissionPercent(): Promise<number> {
  const config = await getAffiliateConfigFromDB();
  return config.commissionPercent;
}

/**
 * Get codes per month from SystemConfig
 * @returns Current codes per month value
 */
export async function getCodesPerMonth(): Promise<number> {
  const config = await getAffiliateConfigFromDB();
  return config.codesPerMonth;
}

/**
 * Get base price from SystemConfig
 * @returns Current base price in USD
 *
 * @example
 * ```typescript
 * // In an API route or webhook:
 * const basePrice = await getBasePriceUsd();
 * console.log(`Current PRO price: $${basePrice}`);
 * ```
 */
export async function getBasePriceUsd(): Promise<number> {
  return chargeFigure('affiliate_base_price', isPrice);
}

/**
 * Get 3-day trial price from SystemConfig
 * @returns Current 3-day trial price in USD
 *
 * @example
 * ```typescript
 * // In an API route or webhook:
 * const threeDayPrice = await getThreeDayPriceUsd();
 * console.log(`Current 3-day trial price: $${threeDayPrice}`);
 * ```
 */
export async function getThreeDayPriceUsd(): Promise<number> {
  return chargeFigure('affiliate_three_day_price', isPrice);
}

/**
 * Get the annual PRO price from SystemConfig (`affiliate_annual_price`)
 * @returns Current annual price in USD, billed once a year
 */
export async function getAnnualPriceUsd(): Promise<number> {
  return chargeFigure('affiliate_annual_price', isPrice);
}

/**
 * Get the four-month PRO price from SystemConfig (`affiliate_four_month_price`)
 * @returns Current four-month price in USD, billed once every four months
 */
export async function getFourMonthPriceUsd(): Promise<number> {
  return chargeFigure('affiliate_four_month_price', isPrice);
}
