/**
 * The plans a visitor may buy, and what to show for them (WP-A3).
 *
 * Pure and import-free, so every pricing surface reads the same answer from the
 * server's `/api/config/affiliate` (`publicPlans`, `fourMonthPrice`) instead of
 * keeping a flag of its own. With the server flag off the answer is today's:
 * monthly and yearly, and the yearly saving is measured against twelve months.
 * With it on the plans are four-month and yearly, and the saving is measured
 * against three four-month periods.
 *
 * @module lib/billing/public-plans
 */

export type PublicPeriod = 'monthly' | 'four_month' | 'yearly';

export interface PublicPlansInput {
  /** The server's list; absent (loading, or an older server) means today's plans. */
  publicPlans?: readonly PublicPeriod[] | null;
  /** SystemConfig monthly price (kept for existing monthly subscribers). */
  regularPrice: number;
  /** SystemConfig four-month price; absent while loading. */
  fourMonthPrice?: number | null;
  annualPrice: number;
}

export interface PublicPlans {
  /** The periods to offer, in display order. */
  periods: PublicPeriod[];
  /** True when four-month and yearly are the plans (the server flag is on). */
  pricingV2: boolean;
  /** The period to preselect. */
  defaultPeriod: PublicPeriod;
  /** Price charged for one period, USD. */
  priceOf: (period: PublicPeriod) => number;
  /** Price per month of one period, USD. */
  perMonthOf: (period: PublicPeriod) => number;
  /**
   * Percent the yearly plan saves against the plan(s) it replaces, rounded,
   * never negative: against 12 months at the monthly price, or against three
   * four-month periods when four-month is the plan on sale.
   */
  yearlySavingsPercent: number;
}

const LEGACY_PERIODS: PublicPeriod[] = ['monthly', 'yearly'];
const MONTHS: Record<PublicPeriod, number> = {
  monthly: 1,
  four_month: 4,
  yearly: 12,
};

function savings(price: number, reference: number): number {
  return reference > 0
    ? Math.max(0, Math.round((1 - price / reference) * 100))
    : 0;
}

export function buildPublicPlans(input: PublicPlansInput): PublicPlans {
  const periods =
    input.publicPlans && input.publicPlans.length > 0
      ? [...input.publicPlans]
      : [...LEGACY_PERIODS];
  const pricingV2 = periods.includes('four_month');
  const fourMonthPrice = input.fourMonthPrice ?? 0;

  const priceOf = (period: PublicPeriod): number =>
    period === 'yearly'
      ? input.annualPrice
      : period === 'four_month'
        ? fourMonthPrice
        : input.regularPrice;

  return {
    periods,
    pricingV2,
    defaultPeriod: pricingV2 ? 'four_month' : 'monthly',
    priceOf,
    perMonthOf: (period) => priceOf(period) / MONTHS[period],
    yearlySavingsPercent: pricingV2
      ? savings(input.annualPrice, fourMonthPrice * 3)
      : savings(input.annualPrice, input.regularPrice * 12),
  };
}

/** The `billingPeriod` word of a `?billing=` link, when it is one of the three. */
export function periodFromQuery(value: string | null): PublicPeriod | null {
  return value === 'monthly' || value === 'four_month' || value === 'yearly'
    ? value
    : null;
}
