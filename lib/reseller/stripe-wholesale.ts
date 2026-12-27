/**
 * Lockstep Stripe webhook handling for wholesale (reseller) Checkout payments, the monolith half
 * (Milestone 5, design 5.3.E, H-18).
 *
 * `lib/stripe/webhook-handlers.ts` (the LIVE webhook) hands every `checkout.session.completed`
 * whose metadata says `kind: 'reseller_wholesale'`, and every `charge.refunded` /
 * `charge.dispute.created` whose PaymentIntent belongs to a settlement, to this module.
 * money-service's `StripeWebhookService` runs the SAME rules in
 * `money-service/src/reseller/reseller-stripe-settlement.service.ts`; the scenario file
 * `__tests__/lib/reseller/stripe-wholesale-scenarios.json` is driven through both and the parity
 * suite fails when either side drifts (the two copies of the file must be byte-identical).
 *
 * Every write is one `updateMany` guard so a redelivery or a race is a clean no-op, never a 500
 * (a 500 would start a Stripe retry storm):
 *  - paid + USD + `amount_total` equal to the settlement total, else NEEDS_REVIEW (`AMOUNT_MISMATCH`);
 *  - PENDING_VERIFICATION -> CONFIRMED and PENDING_PAYMENT -> ACTIVE in ONE transaction; a short
 *    unlock rolls it all back and the settlement goes to NEEDS_REVIEW (`CODE_COUNT_MISMATCH`) in a
 *    second one (`reseller_settlement_guard` allows PENDING_VERIFICATION -> NEEDS_REVIEW only,
 *    never CONFIRMED -> NEEDS_REVIEW);
 *  - a full refund CONFIRMED -> REFUNDED and a dispute both revoke the still-ACTIVE codes; the
 *    trigger refuses CONFIRMED -> NEEDS_REVIEW, so a disputed settlement keeps CONFIRMED and is
 *    flagged `needsReviewReason = 'STRIPE_DISPUTE'` plus its audit row;
 *  - REDEEMED codes are never touched.
 */

import 'server-only';

import type { Prisma } from '.prisma/non-market-client';
import type Stripe from 'stripe';

import { prisma } from '@/lib/db/prisma';

/** `metadata.kind` of a wholesale Checkout Session (repeated in money-service; the parity suite checks both). */
export const RESELLER_WHOLESALE_KIND = 'reseller_wholesale';

const STRIPE_CHECKOUT_METHOD = 'STRIPE_CHECKOUT';
const WEBHOOK_ACTOR_ID = 'WEBHOOK:STRIPE';
const WEBHOOK_ACTOR_ROLE = 'WEBHOOK';

const SETTLEMENT = {
  PENDING_VERIFICATION: 'PENDING_VERIFICATION',
  CONFIRMED: 'CONFIRMED',
  REJECTED: 'REJECTED',
  REFUNDED: 'REFUNDED',
  NEEDS_REVIEW: 'NEEDS_REVIEW',
} as const;

const CODE = {
  PENDING_PAYMENT: 'PENDING_PAYMENT',
  ACTIVE: 'ACTIVE',
  REDEEMED: 'REDEEMED',
  REVOKED: 'REVOKED',
} as const;

const AUDIT = {
  SETTLEMENT_CONFIRMED: 'SETTLEMENT_CONFIRMED',
  SETTLEMENT_REFUNDED: 'SETTLEMENT_REFUNDED',
  SETTLEMENT_NEEDS_REVIEW: 'SETTLEMENT_NEEDS_REVIEW',
  SETTLEMENT_DISPUTED: 'SETTLEMENT_DISPUTED',
  SETTLEMENT_PARTIAL_REFUND: 'SETTLEMENT_PARTIAL_REFUND',
  SETTLEMENT_CHECKOUT_RELEASED: 'SETTLEMENT_CHECKOUT_RELEASED',
} as const;

const TX_OPTIONS = { maxWait: 5_000, timeout: 20_000 } as const;

export type WholesaleCheckoutOutcome =
  | 'CONFIRMED'
  | 'NEEDS_REVIEW'
  | 'DUPLICATE'
  | 'IGNORED';

export type StripeReversalKind = 'REFUND' | 'DISPUTE';

export interface StripeReversalInput {
  paymentIntentId: string;
  kind: StripeReversalKind;
  /** REFUND only: false for a partial refund (audited, nothing revoked). */
  fullRefund: boolean;
  /** The Stripe charge or dispute id, for the audit row. */
  eventObjectId: string;
}

/** The slice of the Prisma client this module uses (the parity suite passes an in-memory one). */
export type WholesaleDb = Pick<
  Prisma.TransactionClient,
  | 'resellerSettlement'
  | 'resellerCode'
  | 'resellerContract'
  | 'resellerProfile'
  | 'resellerAuditLog'
> & {
  $transaction: <T>(
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
    options?: { maxWait?: number; timeout?: number }
  ) => Promise<T>;
};

type SettlementRow = Prisma.ResellerSettlementGetPayload<object>;

/** Thrown inside the confirm transaction to roll it back and open the review path. */
class ReviewNeeded extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

/** Whole cents of a Prisma Decimal / number / numeric string (exact for 2-decimal amounts). */
const toCents = (value: { toString(): string } | number): number =>
  Math.round(Number(value.toString()) * 100);

/** `1234` -> `'12.34'`, the string Prisma accepts for a Decimal(10,2) column. */
const centsToDecimalString = (cents: number): string =>
  `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;

const idOf = (
  value: string | { id: string } | null | undefined
): string | null => (typeof value === 'string' ? value : (value?.id ?? null));

async function audit(
  tx: Prisma.TransactionClient,
  settlement: { id: string; resellerId: string; reference: string },
  action: string,
  metadata: Prisma.InputJsonObject
): Promise<void> {
  await tx.resellerAuditLog.create({
    data: {
      resellerId: settlement.resellerId,
      actorId: WEBHOOK_ACTOR_ID,
      actorRole: WEBHOOK_ACTOR_ROLE,
      action,
      entityType: 'ResellerSettlement',
      entityId: settlement.id,
      metadata: { reference: settlement.reference, ...metadata },
    },
  });
}

/** `checkout.session.completed` of a `kind: 'reseller_wholesale'` session. Never throws on a business mismatch. */
export async function handleWholesaleCheckoutCompleted(
  session: Stripe.Checkout.Session,
  db: WholesaleDb = prisma as unknown as WholesaleDb
): Promise<WholesaleCheckoutOutcome> {
  const settlementId = session.metadata?.['settlementId'];
  if (!settlementId) {
    console.error('[Webhook] Wholesale session without settlementId');
    return 'IGNORED';
  }
  if (session.mode !== 'payment' || session.subscription) {
    console.error('[Webhook] Wholesale session is not a one-time payment', {
      settlementId,
    });
    return 'IGNORED';
  }
  if (session.payment_status !== 'paid') {
    // Card only: a completed session is paid. Anything else waits for a later event.
    console.log('[Webhook] Wholesale session not paid yet', { settlementId });
    return 'IGNORED';
  }

  const settlement = await db.resellerSettlement.findUnique({
    where: { id: settlementId },
  });
  if (!settlement) {
    console.error('[Webhook] Wholesale settlement not found', { settlementId });
    return 'IGNORED';
  }
  if (
    settlement.paymentMethod !== STRIPE_CHECKOUT_METHOD ||
    (settlement.stripeCheckoutSessionId &&
      settlement.stripeCheckoutSessionId !== session.id)
  ) {
    console.error('[Webhook] Wholesale session does not match its settlement', {
      settlementId,
    });
    return 'IGNORED';
  }
  if (settlement.status !== SETTLEMENT.PENDING_VERIFICATION) {
    return 'DUPLICATE';
  }

  const paymentIntentId = idOf(session.payment_intent);
  if (
    session.currency !== 'usd' ||
    session.amount_total !== toCents(settlement.totalAmountUsd)
  ) {
    return sendToReview(db, settlement, session, paymentIntentId, {
      reason: 'AMOUNT_MISMATCH',
    });
  }

  try {
    return await confirmAndUnlock(db, settlement, session, paymentIntentId);
  } catch (error) {
    if (error instanceof ReviewNeeded) {
      return sendToReview(db, settlement, session, paymentIntentId, {
        reason: error.reason,
      });
    }
    throw error;
  }
}

async function confirmAndUnlock(
  db: WholesaleDb,
  settlement: SettlementRow,
  session: Stripe.Checkout.Session,
  paymentIntentId: string | null
): Promise<WholesaleCheckoutOutcome> {
  const now = new Date();
  const received = centsToDecimalString(session.amount_total ?? 0);

  return db.$transaction(async (tx) => {
    // a checkout opened before the hold can still be paid
    const profile = await tx.resellerProfile.findUnique({
      where: { id: settlement.resellerId },
      select: { status: true },
    });
    if (profile?.status !== 'ACTIVE') {
      throw new ReviewNeeded('RESELLER_NOT_ACTIVE');
    }

    const contract = await tx.resellerContract.findUnique({
      where: { id: settlement.contractId },
    });
    if (
      !contract ||
      contract.resellerId !== settlement.resellerId ||
      contract.status !== 'ACTIVE' ||
      contract.endDate.getTime() <= now.getTime()
    ) {
      throw new ReviewNeeded('CONTRACT_NOT_ACTIVE');
    }

    const claimed = await tx.resellerSettlement.updateMany({
      where: { id: settlement.id, status: SETTLEMENT.PENDING_VERIFICATION },
      data: {
        status: SETTLEMENT.CONFIRMED,
        amountReceivedUsd: received,
        receivedCurrency: 'USD',
        receivedAmountMinor: session.amount_total,
        externalTransactionRef: session.id,
        stripeCheckoutSessionId: session.id,
        stripePaymentIntentId: paymentIntentId,
        paidAt: now,
        verifiedAt: now,
        verifiedBy: WEBHOOK_ACTOR_ID,
      },
    });
    if (claimed.count !== 1) return 'DUPLICATE' as const;

    const unlocked = await tx.resellerCode.updateMany({
      where: {
        settlementId: settlement.id,
        contractId: contract.id,
        resellerId: contract.resellerId,
        status: CODE.PENDING_PAYMENT,
      },
      data: {
        status: CODE.ACTIVE,
        settledWholesalePriceUsd: settlement.unitWholesalePriceUsd,
        retailReferencePriceUsd: contract.retailPriceUsd,
        unlockedAt: now,
        unlockedBy: WEBHOOK_ACTOR_ID,
      },
    });
    if (unlocked.count !== settlement.codeCount) {
      // Rolls the CONFIRMED claim back with it; the review path opens in its own transaction.
      throw new ReviewNeeded('CODE_COUNT_MISMATCH');
    }

    await audit(tx, settlement, AUDIT.SETTLEMENT_CONFIRMED, {
      checkoutSessionId: session.id,
      codeCount: settlement.codeCount,
      unlockedCodes: unlocked.count,
      amountReceivedUsd: received,
    });
    return 'CONFIRMED' as const;
  }, TX_OPTIONS);
}

/** PENDING_VERIFICATION -> NEEDS_REVIEW with the payment ids recorded, and an alert row. */
async function sendToReview(
  db: WholesaleDb,
  settlement: SettlementRow,
  session: Stripe.Checkout.Session,
  paymentIntentId: string | null,
  why: { reason: string }
): Promise<WholesaleCheckoutOutcome> {
  const now = new Date();
  const usd = session.currency === 'usd' && session.amount_total !== null;

  return db.$transaction(async (tx) => {
    const moved = await tx.resellerSettlement.updateMany({
      where: { id: settlement.id, status: SETTLEMENT.PENDING_VERIFICATION },
      data: {
        status: SETTLEMENT.NEEDS_REVIEW,
        needsReviewReason: why.reason,
        externalTransactionRef: session.id,
        stripeCheckoutSessionId: session.id,
        stripePaymentIntentId: paymentIntentId,
        receivedCurrency: session.currency?.toUpperCase() ?? null,
        receivedAmountMinor: session.amount_total,
        ...(usd
          ? { amountReceivedUsd: centsToDecimalString(session.amount_total!) }
          : {}),
        paidAt: now,
      },
    });
    if (moved.count !== 1) return 'DUPLICATE' as const;

    await audit(tx, settlement, AUDIT.SETTLEMENT_NEEDS_REVIEW, {
      reason: why.reason,
      checkoutSessionId: session.id,
      expectedCents: toCents(settlement.totalAmountUsd),
      receivedCents: session.amount_total,
      receivedCurrency: session.currency,
      codeCount: settlement.codeCount,
    });
    console.error('[Webhook] Wholesale payment needs review', {
      settlementId: settlement.id,
      reason: why.reason,
    });
    return 'NEEDS_REVIEW' as const;
  }, TX_OPTIONS);
}

/**
 * `charge.refunded` / `charge.dispute.created`: true when the PaymentIntent belongs to a wholesale
 * settlement (the caller then skips the customer / affiliate clawback), false when it does not.
 */
export async function applyStripeReversal(
  input: StripeReversalInput,
  db: WholesaleDb = prisma as unknown as WholesaleDb
): Promise<boolean> {
  const settlement = await db.resellerSettlement.findUnique({
    where: { stripePaymentIntentId: input.paymentIntentId },
  });
  if (!settlement) return false;

  const now = new Date();
  const revokeReason =
    input.kind === 'REFUND' ? 'STRIPE_REFUND' : 'STRIPE_DISPUTE';

  await db.$transaction(async (tx) => {
    if (input.kind === 'REFUND' && !input.fullRefund) {
      await audit(tx, settlement, AUDIT.SETTLEMENT_PARTIAL_REFUND, {
        chargeId: input.eventObjectId,
      });
      return;
    }

    if (settlement.status === SETTLEMENT.CONFIRMED) {
      if (input.kind === 'REFUND') {
        const moved = await tx.resellerSettlement.updateMany({
          where: { id: settlement.id, status: SETTLEMENT.CONFIRMED },
          data: {
            status: SETTLEMENT.REFUNDED,
            refundedAt: now,
            refundedBy: WEBHOOK_ACTOR_ID,
            refundReason: revokeReason,
            refundNotes: `Refund recorded from Stripe charge ${input.eventObjectId}`,
          },
        });
        if (moved.count !== 1) return;
      } else {
        // CONFIRMED -> NEEDS_REVIEW is not a legal edge (reseller_settlement_guard): flag only.
        await tx.resellerSettlement.updateMany({
          where: { id: settlement.id, status: SETTLEMENT.CONFIRMED },
          data: { needsReviewReason: 'STRIPE_DISPUTE' },
        });
      }
      const revoked = await tx.resellerCode.updateMany({
        where: { settlementId: settlement.id, status: CODE.ACTIVE },
        data: {
          status: CODE.REVOKED,
          revokedAt: now,
          revokedBy: WEBHOOK_ACTOR_ID,
          revokeReason,
        },
      });
      const redeemed = await tx.resellerCode.count({
        where: { settlementId: settlement.id, status: CODE.REDEEMED },
      });
      await audit(
        tx,
        settlement,
        input.kind === 'REFUND'
          ? AUDIT.SETTLEMENT_REFUNDED
          : AUDIT.SETTLEMENT_DISPUTED,
        {
          stripeObjectId: input.eventObjectId,
          revokedCodes: revoked.count,
          redeemedCodesKept: redeemed,
        }
      );
      return;
    }

    if (
      settlement.status === SETTLEMENT.PENDING_VERIFICATION ||
      settlement.status === SETTLEMENT.NEEDS_REVIEW
    ) {
      // Paid, never unlocked, and now reversed: close it and free its codes for a new payment.
      const moved = await tx.resellerSettlement.updateMany({
        where: {
          id: settlement.id,
          status: {
            in: [SETTLEMENT.PENDING_VERIFICATION, SETTLEMENT.NEEDS_REVIEW],
          },
        },
        data: {
          status: SETTLEMENT.REJECTED,
          rejectReason: revokeReason,
          verifiedAt: now,
          verifiedBy: WEBHOOK_ACTOR_ID,
        },
      });
      if (moved.count !== 1) return;
      const released = await tx.resellerCode.updateMany({
        where: { settlementId: settlement.id, status: CODE.PENDING_PAYMENT },
        data: { settlementId: null },
      });
      await audit(tx, settlement, AUDIT.SETTLEMENT_CHECKOUT_RELEASED, {
        reason: revokeReason,
        stripeObjectId: input.eventObjectId,
        releasedCodes: released.count,
      });
    }
    // REFUNDED / REJECTED: already closed, nothing to do (idempotent).
  }, TX_OPTIONS);
  return true;
}
