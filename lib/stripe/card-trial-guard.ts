/**
 * One free trial per payment card.
 *
 * The 7-day card trial is granted per account, so a new e-mail address with the
 * same card would get a new trial every time. When a trial checkout completes
 * this reads the card's Stripe fingerprint (the same for every use of one card,
 * across accounts), and:
 *
 * - a card never seen in a trial is remembered (a `VerifiedIdentity` row,
 *   provider `CARD`, holding only a hash) and the trial stands;
 * - a card that already had a trial, on another account, ends the trial now: the
 *   subscription's `trial_end` is set to now, so Stripe takes the first payment
 *   at once, and an alert is left for the admin (a household sharing one card is
 *   charged and can be refunded there).
 *
 * It never fails the webhook: anything it cannot do (no fingerprint yet, Stripe
 * unreachable) leaves the trial as it was and says so in the log. The row is
 * unique on the hash, so two checkouts with one card at the same moment cannot
 * both win.
 *
 * Server only.
 *
 * @module lib/stripe/card-trial-guard
 */

import 'server-only';

import { createHash } from 'crypto';

import type Stripe from 'stripe';

import { prisma } from '@/lib/db/prisma';
import {
  getCustomerPaymentMethods,
  getStripeClient,
} from '@/lib/stripe/stripe';

/** `VerifiedIdentity.provider` of a card; the LINE trial uses `LINE`. */
export const CARD_IDENTITY_PROVIDER = 'CARD';

/** `FraudAlert.pattern` of a card that already had a trial. */
export const CARD_TRIAL_REUSE_PATTERN = 'CARD_TRIAL_REUSE';

export type CardTrialDecision =
  | { outcome: 'FIRST_USE' }
  | { outcome: 'SAME_ACCOUNT' }
  | { outcome: 'REUSED'; previousUserId: string | null }
  | { outcome: 'UNKNOWN' };

/** What is stored for a card: a hash with its own prefix, never the fingerprint itself. */
export function hashCardFingerprint(fingerprint: string): string {
  return createHash('sha256').update(`card-fp:v1:${fingerprint}`).digest('hex');
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 'P2002'
  );
}

function fingerprintOf(
  method: Stripe.PaymentMethod | string | null | undefined
): string | null {
  if (!method || typeof method === 'string') return null;
  return method.card?.fingerprint ?? null;
}

/**
 * The fingerprint of the card behind a subscription: the subscription's own
 * default payment method, else the customer's default, else the customer's
 * first card. Null when Stripe has none to give.
 */
export async function cardFingerprintOfSubscription(
  subscriptionId: string,
  customerId: string
): Promise<string | null> {
  const stripe = getStripeClient();

  const subscription = await stripe.subscriptions.retrieve(subscriptionId, {
    expand: ['default_payment_method'],
  });
  const own = fingerprintOf(subscription.default_payment_method);
  if (own) return own;

  const customer = await stripe.customers.retrieve(customerId, {
    expand: ['invoice_settings.default_payment_method'],
  });
  if (!customer.deleted) {
    const fromCustomer = fingerprintOf(
      customer.invoice_settings?.default_payment_method
    );
    if (fromCustomer) return fromCustomer;
  }

  for (const method of await getCustomerPaymentMethods(customerId)) {
    const found = fingerprintOf(method);
    if (found) return found;
  }
  return null;
}

/**
 * Remember the card for `userId`, or say that another account already had a
 * trial with it. A card first seen by this very account is not a reuse (a
 * replayed webhook).
 */
export async function claimCardForTrial(
  userId: string,
  fingerprint: string
): Promise<CardTrialDecision> {
  const subjectHash = hashCardFingerprint(fingerprint);

  const decide = (existing: { userId: string | null }): CardTrialDecision =>
    existing.userId === userId
      ? { outcome: 'SAME_ACCOUNT' }
      : { outcome: 'REUSED', previousUserId: existing.userId };

  const known = await prisma.verifiedIdentity.findUnique({
    where: { subjectHash },
    select: { userId: true },
  });
  if (known) return decide(known);

  try {
    await prisma.verifiedIdentity.create({
      data: { provider: CARD_IDENTITY_PROVIDER, subjectHash, userId },
    });
    return { outcome: 'FIRST_USE' };
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    // Another checkout with the same card won the race a moment ago.
    const winner = await prisma.verifiedIdentity.findUnique({
      where: { subjectHash },
      select: { userId: true },
    });
    return winner ? decide(winner) : { outcome: 'UNKNOWN' };
  }
}

export interface CardTrialCheckInput {
  userId: string;
  subscriptionId: string;
  customerId: string;
}

export interface CardTrialCheckResult {
  /** False when this card already had a trial: the trial was ended. */
  trialStands: boolean;
  decision: CardTrialDecision;
}

/**
 * The check the checkout webhook runs for a session that carries the trial.
 * Never throws.
 */
export async function enforceOneTrialPerCard(
  input: CardTrialCheckInput
): Promise<CardTrialCheckResult> {
  const stands = (decision: CardTrialDecision): CardTrialCheckResult => ({
    trialStands: true,
    decision,
  });

  let decision: CardTrialDecision;
  try {
    const fingerprint = await cardFingerprintOfSubscription(
      input.subscriptionId,
      input.customerId
    );
    if (!fingerprint) {
      console.warn(
        '[Webhook] Card trial: no card fingerprint to check, trial left as it was'
      );
      return stands({ outcome: 'UNKNOWN' });
    }
    decision = await claimCardForTrial(input.userId, fingerprint);
  } catch (error) {
    console.error('[Webhook] Card trial: could not check the card:', error);
    return stands({ outcome: 'UNKNOWN' });
  }

  if (decision.outcome !== 'REUSED') return stands(decision);

  // The card had a trial already: end this one now, so the first payment is
  // taken at once. A failure here is left for the admin through the alert.
  let ended = false;
  try {
    await getStripeClient().subscriptions.update(input.subscriptionId, {
      trial_end: 'now',
    });
    ended = true;
  } catch (error) {
    console.error(
      '[Webhook] Card trial: could not end the repeated trial:',
      error
    );
  }

  try {
    const alreadyAlerted = await prisma.fraudAlert.findFirst({
      where: { userId: input.userId, pattern: CARD_TRIAL_REUSE_PATTERN },
      select: { id: true },
    });
    if (!alreadyAlerted) {
      await prisma.fraudAlert.create({
        data: {
          userId: input.userId,
          pattern: CARD_TRIAL_REUSE_PATTERN,
          severity: 'MEDIUM',
          description: ended
            ? 'This card already had a free trial on another account. The trial was ended and the first payment was taken at once.'
            : 'This card already had a free trial on another account. The trial could NOT be ended automatically: end it in Stripe if it should not stand.',
          paymentMethod: 'card',
          additionalData: {
            subscriptionId: input.subscriptionId,
            previousUserId: decision.previousUserId,
            trialEnded: ended,
          },
        },
      });
    }
  } catch (error) {
    console.error('[Webhook] Card trial: could not record the alert:', error);
  }

  return { trialStands: !ended, decision };
}
