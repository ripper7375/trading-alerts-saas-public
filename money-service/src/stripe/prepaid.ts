/**
 * Provider-neutral prepaid plans (WP-P1).
 *
 * A prepaid plan buys a period that ends at `Subscription.expiresAt`; nothing
 * renews it. dLocal was the only one, marked by `dLocalPaymentId`. Bank
 * transfer and Skrill follow, marked by `Subscription.billingProvider`, with
 * the provider's own reference in `Subscription.prepaidReference`.
 *
 * The rules that decide "is this row a prepaid plan" live here once, so the
 * reminder cron, the downgrade cron, the billing page and the stacked expiry
 * cannot drift apart:
 *
 * - A row with a `dLocalPaymentId` is DLOCAL, exactly as before WP-P1.
 * - A row with a bank-transfer or Skrill `billingProvider` is prepaid only
 *   while it holds no Stripe subscription. A live card subscription renews by
 *   itself and must never be downgraded by the prepaid cron.
 * - A card checkout clears every prepaid column (`clearedPrepaidFields`), so
 *   a customer who moves from a prepaid plan to a card plan is not read as
 *   prepaid afterwards.
 *
 * Imports `./plan-cadence` only, which sits next to this file in both
 * services: byte copy of money-service/src/stripe/prepaid.ts; a test fails on
 * any difference.
 *
 * @module lib/billing/prepaid
 */

import { addCalendarMonths } from './plan-cadence';

export type PrepaidProvider =
  | 'DLOCAL'
  | 'BANK_TRANSFER'
  | 'SKRILL'
  | 'RESELLER_CODE'
  | 'RESELLER_COMP'
  | 'REMITTANCE_AGENT';

/**
 * Every provider whose plans are prepaid, dLocal first. `RESELLER_CODE` is a
 * redeemed reseller pass; `RESELLER_COMP` is a reseller partner's complimentary
 * PRO for the contract term; `REMITTANCE_AGENT` is a pass paid in local money
 * to a remittance agent. All end at `expiresAt` and nothing renews them, so the
 * downgrade cron must expire them like any other prepaid plan.
 */
export const PREPAID_PROVIDERS: readonly PrepaidProvider[] = [
  'DLOCAL',
  'BANK_TRANSFER',
  'SKRILL',
  'RESELLER_CODE',
  'RESELLER_COMP',
  'REMITTANCE_AGENT',
];

/** The prepaid providers marked by `billingProvider` rather than by dLocalPaymentId. */
const MARKED_PROVIDERS = [
  'BANK_TRANSFER',
  'SKRILL',
  'RESELLER_CODE',
  'RESELLER_COMP',
  'REMITTANCE_AGENT',
] as const;

/**
 * The marked providers a CUSTOMER is told about (renewal reminders). A partner's
 * complimentary PRO is managed by its contract, never by a customer reminder.
 */
const CUSTOMER_MARKED_PROVIDERS = [
  'BANK_TRANSFER',
  'SKRILL',
  'RESELLER_CODE',
  'REMITTANCE_AGENT',
] as const;

/** Prepaid providers a customer is reminded about: every one except `RESELLER_COMP`. */
export const CUSTOMER_PREPAID_PROVIDERS: readonly PrepaidProvider[] = [
  'DLOCAL',
  ...CUSTOMER_MARKED_PROVIDERS,
];

export function isPrepaidProvider(value: unknown): value is PrepaidProvider {
  return (
    typeof value === 'string' &&
    (PREPAID_PROVIDERS as readonly string[]).includes(value)
  );
}

/**
 * The prepaid provider of a subscription row, or null when it is not a
 * prepaid plan (a card plan, an empty row).
 */
export function prepaidProviderOf(row: {
  dLocalPaymentId?: string | null;
  billingProvider?: string | null;
  stripeSubscriptionId?: string | null;
}): PrepaidProvider | null {
  if (row.dLocalPaymentId) return 'DLOCAL';
  if (row.stripeSubscriptionId) return null;
  if (
    (MARKED_PROVIDERS as readonly string[]).includes(row.billingProvider ?? '')
  ) {
    return row.billingProvider as PrepaidProvider;
  }
  return null;
}

/**
 * True when a Stripe invoice must not touch this row (D-2): it holds a prepaid
 * pass, not a card subscription, and Stripe never bills a pass.
 *
 * - An ACTIVE pass is protected from every invoice. The end date is not read:
 *   a pass that ran out and that the daily downgrade job has not reached yet is
 *   still a pass.
 * - A closed pass still takes an invoice that names a Stripe subscription: the
 *   first invoice of a returning customer can arrive before the checkout event.
 * - An invoice that names no subscription never opens a card plan, so no pass,
 *   open or closed, takes it.
 */
export function isNonStripePrepaidRow(
  row:
    | {
        status?: string | null;
        dLocalPaymentId?: string | null;
        billingProvider?: string | null;
        stripeSubscriptionId?: string | null;
      }
    | null
    | undefined,
  invoiceSubscriptionId: string | null
): boolean {
  if (!row || row.stripeSubscriptionId) return false;
  if (prepaidProviderOf(row) === null) return false;
  return invoiceSubscriptionId === null || row.status === 'ACTIVE';
}

/**
 * The `where` fragment both crons add to their own conditions: the rows
 * `prepaidProviderOf` calls prepaid. A new object on every call.
 */
export function prepaidRowsWhere(): {
  OR: Array<
    | { dLocalPaymentId: { not: null } }
    | {
        billingProvider: { in: string[] };
        stripeSubscriptionId: null;
      }
  >;
} {
  return {
    OR: [
      { dLocalPaymentId: { not: null } },
      {
        billingProvider: { in: [...MARKED_PROVIDERS] },
        stripeSubscriptionId: null,
      },
    ],
  };
}

/**
 * Like `prepaidRowsWhere`, for the queries that message the CUSTOMER (renewal
 * reminders): the same rows without `RESELLER_COMP`, a partner's complimentary
 * plan that the contract ends, not a reminder. The downgrade cron keeps using
 * `prepaidRowsWhere` so a comp plan still expires.
 */
export function customerPrepaidRowsWhere(): {
  OR: Array<
    | { dLocalPaymentId: { not: null } }
    | {
        billingProvider: { in: string[] };
        stripeSubscriptionId: null;
      }
  >;
} {
  return {
    OR: [
      { dLocalPaymentId: { not: null } },
      {
        billingProvider: { in: [...CUSTOMER_MARKED_PROVIDERS] },
        stripeSubscriptionId: null,
      },
    ],
  };
}

/**
 * What a card checkout writes onto the subscription row so that no prepaid
 * marker survives it.
 */
export function clearedPrepaidFields(): {
  billingProvider: null;
  prepaidReference: null;
  dLocalPaymentId: null;
  dLocalPaymentMethod: null;
  dLocalCountry: null;
  dLocalCurrency: null;
} {
  return {
    billingProvider: null,
    prepaidReference: null,
    dLocalPaymentId: null,
    dLocalPaymentMethod: null,
    dLocalCountry: null,
    dLocalCurrency: null,
  };
}

/**
 * `max(now, current expiry)` plus `months` calendar months (clamped to the end
 * of the month). The month-based twin of dLocal's day-based `stackedExpiry`:
 * a customer who pays again before the plan ends keeps the time left. A
 * missing or unreadable current expiry counts as already over.
 */
export function stackedExpiryByMonths(
  currentExpiresAt: Date | string | null | undefined,
  months: number,
  now: number = Date.now()
): Date {
  const current = currentExpiresAt ? new Date(currentExpiresAt).getTime() : 0;
  const start = Math.max(now, Number.isNaN(current) ? 0 : current);
  return addCalendarMonths(new Date(start), months);
}
