/**
 * Which PRO plan a subscription row holds right now, and whether a NEW payment
 * may land on it without throwing value away.
 *
 * A payment that arrives while the account already holds PRO is only safe when
 * the days already held are kept (a prepaid plan stacks: `stackedExpiry`). Two
 * kinds of plan cannot be stacked, so a second payment is wasted or, worse,
 * billed twice:
 *
 *   - CARD: a live Stripe subscription renews on its own; a transfer or a
 *     second card checkout on top bills the customer twice for the same period.
 *   - PARTNER_COMP: a partner's complimentary plan is not a purchase and
 *     `currentExpiryOf` deliberately ignores it, so a payment would start now
 *     and overlap time the partner already has for free.
 *
 * A card checkout is stricter: it also overwrites a PREPAID row (the webhook
 * clears the prepaid columns), which throws the remaining prepaid days away.
 *
 * A trial is not a held plan. A user can subscribe before the trial ends, and
 * the days left must not be lost: the transfer and code paths stack their days
 * after the trial, and a card checkout starts billing when the trial ends
 * (`trialEndForCheckout`).
 *
 * No imports: byte copy of money-service/src/stripe/held-plan.ts; a test fails
 * on any difference.
 *
 * @module lib/billing/held-plan
 */

/** Statuses of a card subscription that is alive or owes money. */
export const LIVE_CARD_STATUSES: readonly string[] = [
  'ACTIVE',
  'TRIALING',
  'PAST_DUE',
  'UNPAID',
];

/** Providers whose plan is a prepaid purchase (a dLocal payment id counts too). */
const PREPAID_PROVIDERS: readonly string[] = [
  'BANK_TRANSFER',
  'SKRILL',
  'RESELLER_CODE',
  'REMITTANCE_AGENT',
];

export type HeldPlanKind = 'CARD' | 'PARTNER_COMP' | 'PREPAID';

export interface HeldPlanRow {
  status?: string | null;
  stripeSubscriptionId?: string | null;
  dLocalPaymentId?: string | null;
  billingProvider?: string | null;
  expiresAt?: Date | string | null;
}

function expiryMs(value: Date | string | null | undefined): number | null {
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isNaN(ms) ? null : ms;
}

/**
 * The kind of plan the row holds at `now`, or null when it holds none.
 *
 * - CARD: a Stripe subscription whose status is live. A cancelled-at-period-end
 *   plan stays ACTIVE until Stripe ends it, so it counts. Once the status is
 *   CANCELED the access is over: the row may still carry a date months ahead
 *   (`stripeCurrentPeriodEnd`), which is not paid time (see the dead-card case in
 *   lib/transfer/review.ts and `currentExpiryOf`).
 * - PARTNER_COMP / PREPAID: an ACTIVE row whose end is ahead; no end date counts
 *   as running (the same reading `redeemResellerCode` uses).
 */
export function heldPlanKindOf(
  row: HeldPlanRow | null | undefined,
  now: number = Date.now()
): HeldPlanKind | null {
  if (!row) return null;
  const end = expiryMs(row.expiresAt);
  const status = row.status ?? '';

  if (row.stripeSubscriptionId && LIVE_CARD_STATUSES.includes(status)) {
    return 'CARD';
  }

  if (status !== 'ACTIVE') return null;
  const running = end === null || end > now;
  if (!running) return null;

  if (row.billingProvider === 'RESELLER_COMP') return 'PARTNER_COMP';
  if (
    row.dLocalPaymentId ||
    PREPAID_PROVIDERS.includes(row.billingProvider ?? '')
  ) {
    return 'PREPAID';
  }
  return null;
}

/** The columns of `User` that say whether a trial is running. */
export interface TrialRow {
  trialStatus?: string | null;
  trialEndDate?: Date | string | null;
}

/**
 * When the running trial ends, or null when none is running. A trial is running
 * while `trialStatus` is ACTIVE and its end is ahead; a card checkout, a
 * transfer or a code converts it (`trialStatus` becomes CONVERTED), so a user
 * who has already subscribed has no running trial.
 */
export function runningTrialEndOf(
  row: TrialRow | null | undefined,
  now: number = Date.now()
): Date | null {
  if (!row || row.trialStatus !== 'ACTIVE') return null;
  const end = expiryMs(row.trialEndDate);
  return end !== null && end > now ? new Date(end) : null;
}

/**
 * Stripe Checkout refuses a `subscription_data.trial_end` less than two days
 * ahead, so a few minutes are added to it for the time the request takes.
 */
export const CHECKOUT_MIN_TRIAL_LEAD_MS =
  2 * 24 * 60 * 60 * 1000 + 10 * 60 * 1000;

/**
 * The `trial_end` to put on a card checkout for a user whose trial is still
 * running, so the first charge falls on the day the trial ends and no trial day
 * is paid for twice. Null when there is no running trial, or it ends too soon
 * for Stripe Checkout to hold the charge back (the customer is then charged at
 * once, and loses less than two days of trial).
 */
export function trialEndForCheckout(
  trialEnd: Date | null | undefined,
  now: number = Date.now()
): Date | null {
  if (!trialEnd) return null;
  return trialEnd.getTime() - now >= CHECKOUT_MIN_TRIAL_LEAD_MS
    ? trialEnd
    : null;
}

/**
 * A bank transfer (or any prepaid payment) must not be taken while the account
 * holds a plan that cannot be stacked.
 */
export function blocksPrepaidPayment(kind: HeldPlanKind | null): boolean {
  return kind === 'CARD' || kind === 'PARTNER_COMP';
}

/**
 * A card checkout that has just been paid, against what the account already
 * holds. Returns the plan the payment would destroy or duplicate, or null when
 * the payment is safe to apply.
 *
 * The one card subscription that is not a conflict is the one being delivered
 * again: a replayed webhook finds its own subscription id on the row.
 */
export function cardCheckoutConflictOf(
  row: HeldPlanRow | null | undefined,
  newSubscriptionId: string,
  now: number = Date.now()
): HeldPlanKind | null {
  if (row?.stripeSubscriptionId === newSubscriptionId) return null;
  return heldPlanKindOf(row, now);
}
