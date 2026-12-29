/**
 * What a ban case remembers about billing, kept in `priorStatuses.billing` (order UB-3e §4, §7).
 * The wanted Stripe state follows from the case; only what cannot be read from it is stored.
 */

/**
 * `pending`: Stripe may not match the case yet. `scheduled`: renewal is stopped and the cancel is
 * due when the undo window ends. `by_hand`: a person has to act in Stripe.
 */
export type BillingStatus = 'pending' | 'scheduled' | 'synced' | 'by_hand';

export type BillingNote =
  | 'SCHEDULE'
  | 'CUSTOM_CANCEL'
  | 'AUTOMATION_OFF'
  | 'NO_STRIPE_KEY'
  | 'STRIPE_ERROR';

export interface BillingState {
  subscriptionId: string;
  /** True from Pause until Resume or an unban. */
  pauseWanted: boolean;
  /** `cancel_at_period_end` as it was before a terminate set it; null while untouched. */
  priorCancelAtPeriodEnd: boolean | null;
  status: BillingStatus;
  note: BillingNote | null;
  /** Failed attempts in a row. */
  failures: number;
}

export function newBilling(
  subscriptionId: string,
  status: BillingStatus = 'synced'
): BillingState {
  return {
    subscriptionId,
    pauseWanted: false,
    priorCancelAtPeriodEnd: null,
    status,
    note: null,
    failures: 0,
  };
}

/** The case changed: whatever Stripe holds has to be looked at again. */
export function markPending(billing: BillingState): BillingState {
  return { ...billing, status: 'pending', note: null, failures: 0 };
}

/** What a terminate records. Undefined when there is nothing that could renew. */
export function billingForTerminate(
  existing: BillingState | undefined,
  subscription: {
    status: string;
    stripeSubscriptionId: string | null;
  } | null
): BillingState | undefined {
  const id = subscription?.stripeSubscriptionId;
  if (!id || subscription.status === 'CANCELED') {
    return existing && markPending(existing);
  }
  return markPending({
    ...(existing ?? newBilling(id)),
    subscriptionId: id,
  });
}
