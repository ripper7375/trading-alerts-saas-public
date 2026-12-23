/**
 * Turns the user's tier, subscription row and trial grant into a countdown
 * snapshot (design doc §4.4). Two things are ever ACTIVE, both a code turning
 * into time: a Reseller-code plan, and a running free-sample trial (D-4). A
 * card plan or any other prepaid plan cannot be topped up with a code, and a
 * LINE or card trial started from no code, so none of them has a meter.
 *
 * Display-only (AD-14): nothing may gate access on the result.
 *
 * @module lib/billing/pro-countdown/resolve
 */
import { prepaidProviderOf } from '@/lib/billing/prepaid';
import { currentExpiryOf } from '@/lib/dlocal/stacked-expiry';
import { EXPIRING_WINDOW_HOURS } from '@/lib/stripe/subscription-actions';
import { TRIAL_CHECK_SCHEDULE, nextPlanCheckAfter } from './plan-check';
import type { ProCountdownAnomaly, ProCountdownSnapshot } from './types';

/** `TrialGrant.path` of a trial started by redeeming a free sample code. */
export const SAMPLE_TRIAL_PATH = 'sample_code';

/**
 * Mirrors money-service `expireNoCardTrials`: a bank-transfer slip in review
 * keeps PRO until this long after it was submitted.
 */
export const PENDING_SLIP_GRACE_HOURS = 24;

export interface ResolveInput {
  user: { tier: string; trialStatus?: string | null } | null;
  subscription: {
    status: string | null;
    billingProvider: string | null;
    dLocalPaymentId: string | null;
    stripeSubscriptionId: string | null;
    expiresAt: Date | string | null;
  } | null;
  /** The user's trial grant. Only used when there is no subscription row. */
  trial?: { path: string; endsAt: Date | string | null } | null;
  /** `submittedAt` of the newest bank-transfer slip still in review. */
  pendingSlipSubmittedAt?: Date | string | null;
  nowMs: number;
}

export interface ResolveOutput {
  snapshot: ProCountdownSnapshot;
  anomaly: ProCountdownAnomaly | null;
}

const HOUR_MS = 3_600_000;

/**
 * A PRO user with a running trial and no subscription row: the only case in
 * which the trial grant can matter, so the only case worth reading it.
 */
export function isUnpaidTrial(
  user: ResolveInput['user'],
  subscription: ResolveInput['subscription']
): boolean {
  return user?.tier === 'PRO' && !subscription && user.trialStatus === 'ACTIVE';
}

function toDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function resolveProCountdown(
  input: ResolveInput,
  schedule?: readonly string[]
): ResolveOutput {
  const serverNow = new Date(input.nowMs).toISOString();
  const none = (anomaly: ProCountdownAnomaly | null): ResolveOutput => ({
    snapshot: {
      version: 1,
      serverNow,
      state: 'NONE',
      endsAt: null,
      expiringAt: null,
      accessEndsAt: null,
    },
    anomaly,
  });

  const active = (end: Date, accessEndsAtMs: number): ResolveOutput => ({
    snapshot: {
      version: 1,
      serverNow,
      state: 'ACTIVE',
      endsAt: end.toISOString(),
      expiringAt: new Date(
        end.getTime() - EXPIRING_WINDOW_HOURS * HOUR_MS
      ).toISOString(),
      accessEndsAt: new Date(accessEndsAtMs).toISOString(),
    },
    anomaly: null,
  });

  const { user, subscription } = input;
  if (!user || user.tier !== 'PRO') return none(null);

  if (!subscription) {
    const { trial } = input;
    if (!isUnpaidTrial(user, subscription)) return none(null);
    if (trial?.path !== SAMPLE_TRIAL_PATH) return none(null);
    // The grant's end, which is what a Reseller pass stacks on.
    const trialEnd = toDate(trial.endsAt);
    if (!trialEnd) return none(null);
    const slip = toDate(input.pendingSlipSubmittedAt);
    const heldUntilMs = slip
      ? Math.max(
          trialEnd.getTime(),
          slip.getTime() + PENDING_SLIP_GRACE_HOURS * HOUR_MS
        )
      : trialEnd.getTime();
    return active(
      trialEnd,
      nextPlanCheckAfter(heldUntilMs, TRIAL_CHECK_SCHEDULE)
    );
  }

  if (prepaidProviderOf(subscription) !== 'RESELLER_CODE') return none(null);

  const end = currentExpiryOf(subscription);
  if (!end) {
    return none(
      subscription.status !== 'ACTIVE'
        ? 'CODE_PLAN_NOT_ACTIVE'
        : 'CODE_PLAN_NO_END_DATE'
    );
  }

  return active(end, nextPlanCheckAfter(end.getTime(), schedule));
}
