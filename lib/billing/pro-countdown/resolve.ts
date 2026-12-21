/**
 * Turns the user's tier and subscription row into a countdown snapshot
 * (design doc §4.4). Only a Reseller-code plan is ever ACTIVE: a card plan or
 * any other prepaid plan cannot be topped up with a code, so it has no meter.
 *
 * Display-only (AD-14): nothing may gate access on the result.
 *
 * @module lib/billing/pro-countdown/resolve
 */
import { prepaidProviderOf } from '@/lib/billing/prepaid';
import { currentExpiryOf } from '@/lib/dlocal/stacked-expiry';
import { EXPIRING_WINDOW_HOURS } from '@/lib/stripe/subscription-actions';
import { nextPlanCheckAfter } from './plan-check';
import type { ProCountdownAnomaly, ProCountdownSnapshot } from './types';

export interface ResolveInput {
  user: { tier: string } | null;
  subscription: {
    status: string | null;
    billingProvider: string | null;
    dLocalPaymentId: string | null;
    stripeSubscriptionId: string | null;
    expiresAt: Date | string | null;
  } | null;
  nowMs: number;
}

export interface ResolveOutput {
  snapshot: ProCountdownSnapshot;
  anomaly: ProCountdownAnomaly | null;
}

const HOUR_MS = 3_600_000;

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

  const { user, subscription } = input;
  if (!user || user.tier !== 'PRO' || !subscription) return none(null);
  if (prepaidProviderOf(subscription) !== 'RESELLER_CODE') return none(null);

  const end = currentExpiryOf(subscription);
  if (!end) {
    return none(
      subscription.status !== 'ACTIVE'
        ? 'CODE_PLAN_NOT_ACTIVE'
        : 'CODE_PLAN_NO_END_DATE'
    );
  }

  const endMs = end.getTime();
  return {
    snapshot: {
      version: 1,
      serverNow,
      state: 'ACTIVE',
      endsAt: end.toISOString(),
      expiringAt: new Date(
        endMs - EXPIRING_WINDOW_HOURS * HOUR_MS
      ).toISOString(),
      accessEndsAt: new Date(nextPlanCheckAfter(endMs, schedule)).toISOString(),
    },
    anomaly: null,
  };
}
