/**
 * The PRO billing cadences, in one table.
 *
 * Import-free on purpose: the web app, the money-service and the client all read
 * the same facts, and a byte-copy test (`__tests__/lib/billing/plan-cadence.test.ts`)
 * keeps this file identical to money-service/src/stripe/plan-cadence.ts.
 *
 * `MONTHLY` stays in the table because existing subscribers keep it; whether a
 * cadence may be SOLD today is a separate question (the `PRICING_V2_ENABLED`
 * flag, WP-A2), not a property of the cadence.
 *
 * The price of each cadence is never written here: `configKey` names the
 * SystemConfig row that holds it.
 *
 * @module lib/billing/plan-cadence
 */

/** The `billingPeriod` words used by the checkout and plan-change APIs. */
export type PlanPeriod = 'monthly' | 'four_month' | 'yearly';

/** The values of `Subscription.planType` that a Stripe subscription can have. */
export type CardPlanType = 'MONTHLY' | 'FOUR_MONTH' | 'YEARLY';

/** The unit of a Stripe recurring price. */
export type RecurringUnit = 'month' | 'year';

export interface PlanCadence {
  period: PlanPeriod;
  planType: CardPlanType;
  /** Stripe `recurring.interval`. */
  interval: RecurringUnit;
  /** Stripe `recurring.interval_count`. */
  intervalCount: number;
  /** Months of PRO one paid period covers. */
  months: number;
  /** SystemConfig key of the list price of one period, in USD. */
  configKey: string;
}

export const PLAN_CADENCES: readonly PlanCadence[] = [
  {
    period: 'monthly',
    planType: 'MONTHLY',
    interval: 'month',
    intervalCount: 1,
    months: 1,
    configKey: 'affiliate_base_price',
  },
  {
    period: 'four_month',
    planType: 'FOUR_MONTH',
    interval: 'month',
    intervalCount: 4,
    months: 4,
    configKey: 'affiliate_four_month_price',
  },
  {
    period: 'yearly',
    planType: 'YEARLY',
    interval: 'year',
    intervalCount: 1,
    months: 12,
    configKey: 'affiliate_annual_price',
  },
];

/** The cadence of a Stripe recurring price; null for anything that is not a PRO cadence. */
export function cadenceForRecurring(
  interval: string | null | undefined,
  intervalCount: number | null | undefined = 1
): PlanCadence | null {
  const count = intervalCount ?? 1;
  return (
    PLAN_CADENCES.find(
      (c) => c.interval === interval && c.intervalCount === count
    ) ?? null
  );
}

/** `Subscription.planType` for a Stripe recurring price, null when it is not a PRO cadence. */
export function planTypeForRecurring(
  interval: string | null | undefined,
  intervalCount: number | null | undefined = 1
): CardPlanType | null {
  return cadenceForRecurring(interval, intervalCount)?.planType ?? null;
}

/** The cadence of a `billingPeriod` word; null when unknown. */
export function cadenceForPeriod(
  period: string | null | undefined
): PlanCadence | null {
  return PLAN_CADENCES.find((c) => c.period === period) ?? null;
}

/** The cadence of a stored `Subscription.planType`; null for `THREE_DAY` and unknown values. */
export function cadenceForPlanType(
  planType: string | null | undefined
): PlanCadence | null {
  return PLAN_CADENCES.find((c) => c.planType === planType) ?? null;
}

/**
 * The billing period a checkout request may buy, or null when it may not.
 *
 * Flag off (`PRICING_V2_ENABLED` unset): today's rule, `yearly` or else
 * `monthly`; a four-month request is not honoured. Flag on: `four_month` and
 * `yearly` only. `monthly`, `three_day`, a missing or an unknown period are not
 * sold (the caller answers `400 PLAN_NOT_AVAILABLE`).
 */
export function resolveCheckoutPeriod(
  requested: unknown,
  pricingV2: boolean
): PlanPeriod | null {
  if (!pricingV2) return requested === 'yearly' ? 'yearly' : 'monthly';
  return requested === 'four_month' || requested === 'yearly'
    ? requested
    : null;
}

/**
 * `date` moved forward by whole calendar months, clamped to the last day of the
 * target month (31 Oct + 4 months is 28 or 29 Feb, never 3 Mar).
 */
export function addCalendarMonths(date: Date, months: number): Date {
  const result = new Date(date.getTime());
  const day = result.getUTCDate();
  result.setUTCDate(1);
  result.setUTCMonth(result.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)
  ).getUTCDate();
  result.setUTCDate(Math.min(day, lastDay));
  return result;
}
