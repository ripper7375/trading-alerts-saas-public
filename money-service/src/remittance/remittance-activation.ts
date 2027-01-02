/**
 * Turns a confirmed order into PRO time (design rev 5.3, section 3.3 step 8): the `Payment` row,
 * the subscription and the user. Runs inside the settlement transaction, which holds the customer's
 * User lock, so nothing can change the subscription between the read and the write.
 *
 * The pass stacks on what the customer already holds (`currentExpiryOf` counts a reseller-code
 * pass) and on a running trial, so no day is lost. The row is written as a bank-transfer approval
 * writes it: every other prepaid marker and every Stripe column is cleared, because a leftover
 * `stripeSubscriptionId` would hide the pass from the downgrade job.
 *
 * Only the retail price is written here: never the fee or the agent's settlement debit.
 *
 * @module remittance/remittance-activation
 */

import { Prisma } from '@prisma/client';

import { currentExpiryOf, stackedExpiry } from '../dlocal/stacked-expiry';
import { runningTrialEndOf } from '../stripe/held-plan';
import { clearedPrepaidFields } from '../stripe/prepaid';

export const REMITTANCE_PROVIDER = 'REMITTANCE_AGENT';
export const REMITTANCE_PLAN_TYPE = 'MONTHLY';

export interface ActivationOrder {
  reference: string;
  userId: string;
  countryCode: string;
  localCurrency: string;
  localAmountQuoted: Prisma.Decimal;
  /** What the agent found in the account, when it differed from the quote. */
  actualReceivedLocal: Prisma.Decimal | null;
  retailPriceUsd: Prisma.Decimal;
  subscriptionDurationDays: number;
  railCode: string;
}

export interface Activation {
  expiresAt: Date;
  /** The end of the prepaid pass this one stacked on, if any (an appeal rollback reads it). */
  previousExpiresAt: Date | null;
  subscriptionId: string;
}

export async function activatePassInTx(
  tx: Prisma.TransactionClient,
  order: ActivationOrder,
  now: Date
): Promise<Activation> {
  const subscription = await tx.subscription.findUnique({
    where: { userId: order.userId },
  });
  const user = await tx.user.findUnique({
    where: { id: order.userId },
    select: { trialStatus: true, trialEndDate: true },
  });
  if (!user) throw new Error('the customer of this order is gone');

  const previous = currentExpiryOf(subscription);
  const trialEnd = runningTrialEndOf(user, now.getTime());
  // The later of the two, if either: the new period starts after it.
  const ends = [previous, trialEnd].filter((end): end is Date => end !== null);
  const expiresAt = stackedExpiry(
    ends.length > 0
      ? new Date(Math.max(...ends.map((end) => end.getTime())))
      : null,
    order.subscriptionDurationDays,
    now.getTime()
  );

  const payment = await tx.payment.create({
    data: {
      userId: order.userId,
      provider: REMITTANCE_PROVIDER,
      providerPaymentId: order.reference,
      providerStatus: 'CONFIRMED',
      amount: order.actualReceivedLocal ?? order.localAmountQuoted,
      amountUSD: order.retailPriceUsd,
      currency: order.localCurrency,
      country: order.countryCode,
      paymentMethod: order.railCode,
      planType: REMITTANCE_PLAN_TYPE,
      duration: order.subscriptionDurationDays,
      status: 'COMPLETED',
      paidAt: now,
    },
    select: { id: true },
  });

  const plan = {
    ...clearedPrepaidFields(),
    status: 'ACTIVE' as const,
    planType: REMITTANCE_PLAN_TYPE,
    amountUsd: order.retailPriceUsd.toNumber(),
    billingProvider: REMITTANCE_PROVIDER,
    prepaidReference: order.reference,
    expiresAt,
    renewalReminderSent: false,
    stripeSubscriptionId: null,
    stripePriceId: null,
    stripeCurrentPeriodEnd: null,
    stripeScheduleId: null,
    cancelAtPeriodEnd: false,
    cancelRequestedAt: null,
    cancellationReason: null,
    pendingPlanType: null,
    pendingPlanEffectiveAt: null,
  };
  const row = await tx.subscription.upsert({
    where: { userId: order.userId },
    update: plan,
    create: { userId: order.userId, ...plan },
    select: { id: true },
  });
  await tx.payment.update({
    where: { id: payment.id },
    data: { subscriptionId: row.id },
  });

  await tx.user.update({
    where: { id: order.userId },
    data: {
      tier: 'PRO',
      hasUsedFreeTrial: true,
      ...(user.trialStatus === 'ACTIVE' && {
        trialStatus: 'CONVERTED' as const,
        trialConvertedAt: now,
      }),
    },
    select: { id: true },
  });

  return { expiresAt, previousExpiresAt: previous, subscriptionId: row.id };
}
