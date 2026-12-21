/**
 * A card checkout was paid for an account that already holds PRO from another
 * plan (a second card subscription from another tab, or a bank transfer, a
 * reseller pass or a partner plan that arrived while the checkout page was
 * open). Applying it would erase the plan the account already holds (the
 * webhook clears its prepaid columns and overwrites the subscription row), or
 * leave two card subscriptions billing the same customer.
 *
 * So the account is left as it was and the new subscription is parked:
 *
 *   1. the NEW Stripe subscription is cancelled at once, so it never bills
 *      again (the existing plan is never touched);
 *   2. a HIGH fraud alert records the session, subscription and customer, so an
 *      admin can refund the one payment that was taken (a refund is a decision
 *      for a person: nothing here moves money back);
 *   3. the customer is told, in the app, that the payment is being reviewed.
 *
 * Never throws: a failure of any step is logged and the others still run, so the
 * webhook answers Stripe and is not retried into the same conflict.
 *
 * Server only. money-service has its own copy in
 * `stripe-webhook.service.ts` (`parkDuplicateCardPayment`).
 *
 * @module lib/stripe/duplicate-card-payment
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';
import { logger } from '@/lib/logger';
import { cancelSubscription } from '@/lib/stripe/stripe';
import type { HeldPlanKind } from '@/lib/billing/held-plan';

export const DUPLICATE_PRO_PAYMENT_PATTERN = 'DUPLICATE_PRO_PAYMENT';

export interface DuplicateCardPaymentInput {
  userId: string;
  sessionId: string;
  subscriptionId: string;
  customerId: string;
  /** The plan the account already holds. */
  held: HeldPlanKind;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error';
}

export async function parkDuplicateCardPayment(
  input: DuplicateCardPaymentInput
): Promise<{ cancelled: boolean }> {
  const { userId, sessionId, subscriptionId, customerId, held } = input;

  let cancelled = false;
  try {
    await cancelSubscription(subscriptionId);
    cancelled = true;
  } catch (error) {
    logger.error('[Webhook] Could not cancel a duplicate PRO subscription', {
      userId,
      subscriptionId,
      error: messageOf(error),
    });
  }

  try {
    await prisma.fraudAlert.create({
      data: {
        userId,
        pattern: DUPLICATE_PRO_PAYMENT_PATTERN,
        severity: 'HIGH',
        description: cancelled
          ? `A card checkout was paid while the account already holds a ${held} PRO plan. The new subscription was cancelled; refund the payment.`
          : `A card checkout was paid while the account already holds a ${held} PRO plan. The new subscription could NOT be cancelled: cancel it in Stripe and refund the payment.`,
        additionalData: {
          sessionId,
          subscriptionId,
          customerId,
          held,
          cancelled,
        },
      },
    });
  } catch (error) {
    logger.error('[Webhook] Could not record a duplicate PRO payment alert', {
      userId,
      sessionId,
      error: messageOf(error),
    });
  }

  try {
    await prisma.notification.create({
      data: {
        userId,
        type: 'SUBSCRIPTION',
        title: 'Duplicate payment detected',
        body: 'We received a PRO payment while your account already had an active plan. Your existing plan is unchanged and the new subscription will not bill you again. Our team is reviewing the payment.',
        priority: 'HIGH',
        link: '/settings/billing',
      },
    });
  } catch (error) {
    logger.error('[Webhook] Could not notify a duplicate PRO payment', {
      userId,
      error: messageOf(error),
    });
  }

  logger.error('[Webhook] Duplicate PRO payment parked', {
    userId,
    sessionId,
    subscriptionId,
    held,
    cancelled,
  });
  return { cancelled };
}
