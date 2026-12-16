/**
 * Approving, rejecting and refunding a Thai bank transfer (WP-B3). This is the
 * one place where a customer's money becomes access, and each function is a
 * single database transaction guarded by a conditional update, so a double
 * click, two admins or a retry grants (or takes back) exactly once.
 *
 * Approval:
 * - amount received must cover the order (underpaid is refused; overpaid is
 *   approved and the difference returned for the admin to refund by hand);
 * - the bank's transaction reference is required and unique;
 * - a LIVE card subscription blocks it (never billed twice);
 * - the new period starts at the latest of now, the trial end and the current
 *   prepaid expiry, in calendar months, so paying early loses no days;
 * - a transfer made before the trial ended earns one extra month, once per user
 *   (judged by when the money moved, not when the admin clicked);
 * - the subscription row becomes a BANK_TRANSFER prepaid plan. A DEAD card
 *   subscription id and any dLocal marker are cleared: left in place, the
 *   prepaid crons (which skip rows holding a Stripe id) would never end the
 *   plan. The plan said "Stripe fields untouched"; that would have made a
 *   lapsed card customer PRO for ever.
 *
 * Refund: takes back the months that order bought. Access ends only when
 * nothing paid for is left, and a customer who has since moved to a card plan
 * is not touched.
 *
 * Server only.
 *
 * @module lib/transfer/review
 */

import {
  addCalendarMonths,
  cadenceForPlanType,
} from '@/lib/billing/plan-cadence';
import { clearedPrepaidFields } from '@/lib/billing/prepaid';
import { prisma } from '@/lib/db/prisma';
import { currentExpiryOf } from '@/lib/dlocal/stacked-expiry';

const LIVE_CARD_STATUSES = ['ACTIVE', 'TRIALING', 'PAST_DUE', 'UNPAID'];
/** Orders an admin may still decide: a slip in review, or money that arrived late. */
const OPEN_FOR_DECISION = ['PENDING_REVIEW', 'EXPIRED'];
const MAX_REASON = 500;
/** Clock skew allowed between the admin's entry and the server. */
const FUTURE_SLACK_MS = 5 * 60 * 1000;

type Refusal =
  | 'NOT_FOUND'
  | 'NOT_PENDING'
  | 'UNDERPAID'
  | 'BANK_REFERENCE_USED'
  | 'LIVE_CARD_SUBSCRIPTION'
  | 'INVALID_INPUT';

export type ApproveResult =
  | {
      ok: true;
      periodEndsAt: Date;
      bonusMonths: number;
      differenceThb: number;
    }
  | { ok: false; reason: Refusal };

export type RejectResult = { ok: true } | { ok: false; reason: Refusal };

export type RefundResult =
  | { ok: true; accessEnded: boolean }
  | { ok: false; reason: Refusal };

/** Thrown inside a transaction so it rolls back. */
class Refused extends Error {
  constructor(readonly reason: Refusal) {
    super(`transfer review refused: ${reason}`);
  }
}

async function run<T>(
  work: () => Promise<T>
): Promise<T | { ok: false; reason: Refusal }> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof Refused) return { ok: false, reason: error.reason };
    if ((error as { code?: unknown } | null)?.code === 'P2002') {
      return { ok: false, reason: 'BANK_REFERENCE_USED' };
    }
    throw error;
  }
}

export async function approveTransfer(input: {
  orderId: string;
  adminId: string;
  bankReference: string;
  amountReceivedThb: number;
  transferredAt: Date;
  now?: Date;
}): Promise<ApproveResult> {
  const now = input.now ?? new Date();
  const bankReference = input.bankReference.trim();
  const transferred = input.transferredAt.getTime();
  if (
    bankReference === '' ||
    !Number.isInteger(input.amountReceivedThb) ||
    input.amountReceivedThb <= 0 ||
    Number.isNaN(transferred) ||
    transferred > now.getTime() + FUTURE_SLACK_MS
  ) {
    return { ok: false, reason: 'INVALID_INPUT' };
  }

  return run(() =>
    prisma.$transaction(async (tx) => {
      const order = await tx.transferOrder.findUnique({
        where: { id: input.orderId },
      });
      if (!order) throw new Refused('NOT_FOUND');
      if (!OPEN_FOR_DECISION.includes(order.status)) {
        throw new Refused('NOT_PENDING');
      }
      if (input.amountReceivedThb < order.amountThb) {
        throw new Refused('UNDERPAID');
      }
      const cadence = cadenceForPlanType(order.planType);
      if (!cadence) throw new Refused('INVALID_INPUT');

      const subscription = await tx.subscription.findUnique({
        where: { userId: order.userId },
      });
      if (
        subscription?.stripeSubscriptionId &&
        LIVE_CARD_STATUSES.includes(subscription.status)
      ) {
        throw new Refused('LIVE_CARD_SUBSCRIPTION');
      }

      const trial = await tx.trialGrant.findUnique({
        where: { userId: order.userId },
        select: { endsAt: true },
      });
      const trialEnd = trial?.endsAt ?? null;

      let bonusMonths = 0;
      if (trialEnd && transferred < trialEnd.getTime()) {
        const earlier = await tx.transferOrder.findFirst({
          where: {
            userId: order.userId,
            id: { not: order.id },
            bonusMonths: { gt: 0 },
            status: { in: ['APPROVED', 'REFUNDED'] },
          },
          select: { id: true },
        });
        if (!earlier) bonusMonths = 1;
      }

      const current = currentExpiryOf(subscription);
      const start = new Date(
        Math.max(
          now.getTime(),
          trialEnd?.getTime() ?? 0,
          current?.getTime() ?? 0
        )
      );
      const periodEndsAt = addCalendarMonths(
        start,
        cadence.months + bonusMonths
      );

      const moved = await tx.transferOrder.updateMany({
        where: { id: order.id, status: { in: OPEN_FOR_DECISION } },
        data: {
          status: 'APPROVED',
          bankReference,
          amountReceivedThb: input.amountReceivedThb,
          transferredAt: input.transferredAt,
          approvedAt: now,
          approvedBy: input.adminId,
          bonusMonths,
        },
      });
      if (moved.count !== 1) throw new Refused('NOT_PENDING');

      const payment = await tx.payment.create({
        data: {
          userId: order.userId,
          provider: 'BANK_TRANSFER',
          providerPaymentId: order.reference,
          providerStatus: 'APPROVED',
          amount: input.amountReceivedThb,
          amountUSD: order.priceUsd,
          currency: 'THB',
          country: order.country,
          paymentMethod: 'PROMPTPAY',
          planType: order.planType,
          status: 'COMPLETED',
          paidAt: input.transferredAt,
        },
      });

      const plan = {
        ...clearedPrepaidFields(),
        status: 'ACTIVE' as const,
        planType: order.planType,
        amountUsd: order.priceUsd,
        billingProvider: 'BANK_TRANSFER',
        prepaidReference: order.reference,
        expiresAt: periodEndsAt,
        renewalReminderSent: false,
        // A dead card subscription (checked above: none is live) must not stay.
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
      });
      await tx.payment.update({
        where: { id: payment.id },
        data: { subscriptionId: row.id },
      });

      const user = await tx.user.findUnique({
        where: { id: order.userId },
        select: { trialStatus: true },
      });
      await tx.user.update({
        where: { id: order.userId },
        data: {
          tier: 'PRO',
          hasUsedFreeTrial: true,
          // An active no-card trial is converted: the expiry job leaves it alone.
          ...(user?.trialStatus === 'ACTIVE' && {
            trialStatus: 'CONVERTED' as const,
            trialConvertedAt: now,
          }),
        },
      });

      await tx.outboxEvent.create({
        data: {
          aggregateType: 'User',
          aggregateId: order.userId,
          eventType: 'TIER_UPGRADED',
          payload: {
            tier: 'PRO',
            provider: 'BANK_TRANSFER',
            billingPeriod: cadence.period,
            priceUsd: order.priceUsd,
          },
        },
      });
      await tx.notification.create({
        data: {
          userId: order.userId,
          type: 'SUBSCRIPTION',
          title: 'Payment confirmed',
          body: `Your payment for order ${order.reference} is confirmed. PRO is active.`,
          priority: 'HIGH',
        },
      });

      return {
        ok: true as const,
        periodEndsAt,
        bonusMonths,
        differenceThb: input.amountReceivedThb - order.amountThb,
      };
    })
  );
}

export async function rejectTransfer(input: {
  orderId: string;
  adminId: string;
  reason: string;
  now?: Date;
}): Promise<RejectResult> {
  const reason = input.reason.trim();
  if (reason === '' || reason.length > MAX_REASON) {
    return { ok: false, reason: 'INVALID_INPUT' };
  }

  return run(() =>
    prisma.$transaction(async (tx) => {
      const order = await tx.transferOrder.findUnique({
        where: { id: input.orderId },
      });
      if (!order) throw new Refused('NOT_FOUND');

      const moved = await tx.transferOrder.updateMany({
        where: { id: order.id, status: { in: OPEN_FOR_DECISION } },
        data: {
          status: 'REJECTED',
          rejectReason: reason,
          approvedBy: input.adminId,
        },
      });
      if (moved.count !== 1) throw new Refused('NOT_PENDING');

      await tx.notification.create({
        data: {
          userId: order.userId,
          type: 'SUBSCRIPTION',
          title: 'Payment not confirmed',
          body: `We could not confirm the payment for order ${order.reference}. Please contact support.`,
          priority: 'HIGH',
        },
      });
      return { ok: true as const };
    })
  );
}

export async function refundTransfer(input: {
  orderId: string;
  adminId: string;
  now?: Date;
}): Promise<RefundResult> {
  const now = input.now ?? new Date();

  return run(() =>
    prisma.$transaction(async (tx) => {
      const order = await tx.transferOrder.findUnique({
        where: { id: input.orderId },
      });
      if (!order) throw new Refused('NOT_FOUND');

      const moved = await tx.transferOrder.updateMany({
        where: { id: order.id, status: 'APPROVED' },
        data: { status: 'REFUNDED', refundedAt: now },
      });
      if (moved.count !== 1) throw new Refused('NOT_PENDING');

      await tx.payment.updateMany({
        where: {
          providerPaymentId: order.reference,
          provider: 'BANK_TRANSFER',
        },
        data: { status: 'REFUNDED', refundedAt: now },
      });

      const subscription = await tx.subscription.findUnique({
        where: { userId: order.userId },
      });
      // Only a transfer plan is shortened: a customer who has since moved to a
      // card plan keeps it.
      if (
        !subscription ||
        subscription.billingProvider !== 'BANK_TRANSFER' ||
        subscription.stripeSubscriptionId ||
        !subscription.expiresAt
      ) {
        return { ok: true as const, accessEnded: false };
      }

      const cadence = cadenceForPlanType(order.planType);
      const bought = (cadence?.months ?? 0) + order.bonusMonths;
      const remaining = addCalendarMonths(subscription.expiresAt, -bought);

      if (remaining.getTime() > now.getTime()) {
        await tx.subscription.update({
          where: { userId: order.userId },
          data: { expiresAt: remaining },
        });
        return { ok: true as const, accessEnded: false };
      }

      await tx.subscription.update({
        where: { userId: order.userId },
        data: { status: 'CANCELED', expiresAt: now },
      });
      await tx.user.update({
        where: { id: order.userId },
        data: { tier: 'FREE' },
      });
      await tx.outboxEvent.create({
        data: {
          aggregateType: 'User',
          aggregateId: order.userId,
          eventType: 'TIER_DOWNGRADED',
          payload: { tier: 'FREE', reason: 'REFUNDED' },
        },
      });
      await tx.notification.create({
        data: {
          userId: order.userId,
          type: 'SUBSCRIPTION',
          title: 'Payment refunded',
          body: `Your payment for order ${order.reference} was refunded and PRO has ended.`,
          priority: 'HIGH',
        },
      });
      return { ok: true as const, accessEnded: true };
    })
  );
}
