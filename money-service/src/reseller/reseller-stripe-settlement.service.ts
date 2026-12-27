/**
 * Lockstep Stripe webhook handling for wholesale (reseller) Checkout payments
 * (Milestone 5, design 5.3.E, H-18).
 *
 * `StripeWebhookService` hands every `checkout.session.completed` whose metadata says
 * `kind: 'reseller_wholesale'`, and every `charge.refunded` / `charge.dispute.created` whose
 * PaymentIntent belongs to a settlement, to this service. The monolith's live webhook
 * (`lib/stripe/webhook-handlers.ts` -> `lib/reseller/stripe-wholesale.ts`) runs the SAME rules;
 * `__tests__/lib/reseller/stripe-wholesale-parity.test.ts` and this module's spec drive the same
 * scenario file through both and fail when they drift.
 *
 * Rules (each is one `updateMany` guard so a redelivery or a race is a clean no-op, never a 500
 * that would start a Stripe retry storm):
 *  - paid + USD + `amount_total` equal to the settlement total, else the settlement goes to
 *    NEEDS_REVIEW (`AMOUNT_MISMATCH`) with the payment ids recorded;
 *  - a reseller whose profile is not ACTIVE gets nothing unlocked: NEEDS_REVIEW
 *    (`RESELLER_NOT_ACTIVE`), for an operator to refund in Stripe;
 *  - PENDING_VERIFICATION -> CONFIRMED and PENDING_PAYMENT -> ACTIVE in ONE transaction; a short
 *    unlock rolls the whole transaction back and the settlement goes to NEEDS_REVIEW
 *    (`CODE_COUNT_MISMATCH`) in a second one. The database trigger only allows
 *    PENDING_VERIFICATION -> NEEDS_REVIEW (never CONFIRMED -> NEEDS_REVIEW), which is why the
 *    mismatch cannot simply be written after the claim.
 *  - a full refund CONFIRMED -> REFUNDED and revokes the still-ACTIVE codes; a dispute revokes
 *    them too. The trigger refuses CONFIRMED -> NEEDS_REVIEW, so a disputed settlement keeps
 *    CONFIRMED and is flagged with `needsReviewReason = 'STRIPE_DISPUTE'` plus its audit row.
 *  - REDEEMED codes are never touched (the subscription they granted is not clawed back here).
 */

import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type Stripe from 'stripe';

import { logger } from '../common/logger.util';
import { PrismaService } from '../prisma/prisma.service';

import { centsToDecimalString, toCents } from './reseller-admin.service';
import {
  CODE_STATUS,
  CONTRACT_STATUS,
  RESELLER_AUDIT_ACTION,
  RESELLER_TX_OPTIONS,
  SETTLEMENT_STATUS,
  STRIPE_CHECKOUT_METHOD,
  WEBHOOK_ACTOR_ID,
  WEBHOOK_ACTOR_ROLE,
} from './reseller.constants';
import { isResellerActive } from './reseller-hold';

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

/** Thrown inside the confirm transaction to roll it back and open the review path. */
class ReviewNeeded extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

const idOf = (
  value: string | { id: string } | null | undefined
): string | null => (typeof value === 'string' ? value : (value?.id ?? null));

@Injectable()
export class ResellerStripeSettlementService {
  constructor(private readonly prisma: PrismaService) {}

  /** `checkout.session.completed` of a `kind: 'reseller_wholesale'` session. Never throws on a business mismatch. */
  async handleWholesaleCheckoutCompleted(
    session: Stripe.Checkout.Session
  ): Promise<WholesaleCheckoutOutcome> {
    const settlementId = session.metadata?.['settlementId'];
    if (!settlementId) {
      logger.error('[Webhook] Wholesale session without settlementId');
      return 'IGNORED';
    }
    if (session.mode !== 'payment' || session.subscription) {
      logger.error('[Webhook] Wholesale session is not a one-time payment', {
        settlementId,
      });
      return 'IGNORED';
    }
    if (session.payment_status !== 'paid') {
      // Card only: a completed session is paid. Anything else waits for a later event.
      logger.info('[Webhook] Wholesale session not paid yet', { settlementId });
      return 'IGNORED';
    }

    const settlement = await this.prisma.resellerSettlement.findUnique({
      where: { id: settlementId },
    });
    if (!settlement) {
      logger.error('[Webhook] Wholesale settlement not found', {
        settlementId,
      });
      return 'IGNORED';
    }
    if (
      settlement.paymentMethod !== STRIPE_CHECKOUT_METHOD ||
      (settlement.stripeCheckoutSessionId &&
        settlement.stripeCheckoutSessionId !== session.id)
    ) {
      logger.error(
        '[Webhook] Wholesale session does not match its settlement',
        {
          settlementId,
        }
      );
      return 'IGNORED';
    }
    if (settlement.status !== SETTLEMENT_STATUS.PENDING_VERIFICATION) {
      return 'DUPLICATE';
    }

    const paymentIntentId = idOf(session.payment_intent);
    if (
      session.currency !== 'usd' ||
      session.amount_total !== toCents(settlement.totalAmountUsd)
    ) {
      return this.sendToReview(settlement, session, paymentIntentId, {
        reason: 'AMOUNT_MISMATCH',
      });
    }

    try {
      return await this.confirmAndUnlock(settlement, session, paymentIntentId);
    } catch (error) {
      if (error instanceof ReviewNeeded) {
        return this.sendToReview(settlement, session, paymentIntentId, {
          reason: error.reason,
        });
      }
      throw error;
    }
  }

  private async confirmAndUnlock(
    settlement: Prisma.ResellerSettlementGetPayload<object>,
    session: Stripe.Checkout.Session,
    paymentIntentId: string | null
  ): Promise<WholesaleCheckoutOutcome> {
    const now = new Date();
    const received = centsToDecimalString(session.amount_total ?? 0);

    return this.prisma.$transaction(async (tx) => {
      // a checkout opened before the hold can still be paid
      const profile = await tx.resellerProfile.findUnique({
        where: { id: settlement.resellerId },
        select: { status: true },
      });
      if (!isResellerActive(profile?.status)) {
        throw new ReviewNeeded('RESELLER_NOT_ACTIVE');
      }

      const contract = await tx.resellerContract.findUnique({
        where: { id: settlement.contractId },
      });
      if (
        !contract ||
        contract.resellerId !== settlement.resellerId ||
        contract.status !== CONTRACT_STATUS.ACTIVE ||
        contract.endDate.getTime() <= now.getTime()
      ) {
        throw new ReviewNeeded('CONTRACT_NOT_ACTIVE');
      }

      const claimed = await tx.resellerSettlement.updateMany({
        where: {
          id: settlement.id,
          status: SETTLEMENT_STATUS.PENDING_VERIFICATION,
        },
        data: {
          status: SETTLEMENT_STATUS.CONFIRMED,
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
          status: CODE_STATUS.PENDING_PAYMENT,
        },
        data: {
          status: CODE_STATUS.ACTIVE,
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

      await this.audit(
        tx,
        settlement,
        RESELLER_AUDIT_ACTION.SETTLEMENT_CONFIRMED,
        {
          checkoutSessionId: session.id,
          codeCount: settlement.codeCount,
          unlockedCodes: unlocked.count,
          amountReceivedUsd: received,
        }
      );
      return 'CONFIRMED' as const;
    }, RESELLER_TX_OPTIONS);
  }

  /** PENDING_VERIFICATION -> NEEDS_REVIEW with the payment ids recorded, and an alert row. */
  private async sendToReview(
    settlement: Prisma.ResellerSettlementGetPayload<object>,
    session: Stripe.Checkout.Session,
    paymentIntentId: string | null,
    why: { reason: string }
  ): Promise<WholesaleCheckoutOutcome> {
    const now = new Date();
    const usd = session.currency === 'usd' && session.amount_total !== null;

    return this.prisma.$transaction(async (tx) => {
      const moved = await tx.resellerSettlement.updateMany({
        where: {
          id: settlement.id,
          status: SETTLEMENT_STATUS.PENDING_VERIFICATION,
        },
        data: {
          status: SETTLEMENT_STATUS.NEEDS_REVIEW,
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

      await this.audit(
        tx,
        settlement,
        RESELLER_AUDIT_ACTION.SETTLEMENT_NEEDS_REVIEW,
        {
          reason: why.reason,
          checkoutSessionId: session.id,
          expectedCents: toCents(settlement.totalAmountUsd),
          receivedCents: session.amount_total,
          receivedCurrency: session.currency,
          codeCount: settlement.codeCount,
        }
      );
      logger.error('[Webhook] Wholesale payment needs review', {
        settlementId: settlement.id,
        reason: why.reason,
      });
      return 'NEEDS_REVIEW' as const;
    }, RESELLER_TX_OPTIONS);
  }

  /**
   * `charge.refunded` / `charge.dispute.created`: true when the PaymentIntent belongs to a
   * wholesale settlement (the caller then skips the customer / affiliate clawback), false when it
   * does not.
   */
  async applyStripeReversal(input: StripeReversalInput): Promise<boolean> {
    const settlement = await this.prisma.resellerSettlement.findUnique({
      where: { stripePaymentIntentId: input.paymentIntentId },
    });
    if (!settlement) return false;

    const now = new Date();
    const revokeReason =
      input.kind === 'REFUND' ? 'STRIPE_REFUND' : 'STRIPE_DISPUTE';

    await this.prisma.$transaction(async (tx) => {
      if (input.kind === 'REFUND' && !input.fullRefund) {
        await this.audit(
          tx,
          settlement,
          RESELLER_AUDIT_ACTION.SETTLEMENT_PARTIAL_REFUND,
          { chargeId: input.eventObjectId }
        );
        return;
      }

      if (settlement.status === SETTLEMENT_STATUS.CONFIRMED) {
        if (input.kind === 'REFUND') {
          const moved = await tx.resellerSettlement.updateMany({
            where: { id: settlement.id, status: SETTLEMENT_STATUS.CONFIRMED },
            data: {
              status: SETTLEMENT_STATUS.REFUNDED,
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
            where: { id: settlement.id, status: SETTLEMENT_STATUS.CONFIRMED },
            data: { needsReviewReason: 'STRIPE_DISPUTE' },
          });
        }
        const revoked = await tx.resellerCode.updateMany({
          where: {
            settlementId: settlement.id,
            status: CODE_STATUS.ACTIVE,
          },
          data: {
            status: CODE_STATUS.REVOKED,
            revokedAt: now,
            revokedBy: WEBHOOK_ACTOR_ID,
            revokeReason,
          },
        });
        const redeemed = await tx.resellerCode.count({
          where: {
            settlementId: settlement.id,
            status: CODE_STATUS.REDEEMED,
          },
        });
        await this.audit(
          tx,
          settlement,
          input.kind === 'REFUND'
            ? RESELLER_AUDIT_ACTION.SETTLEMENT_REFUNDED
            : RESELLER_AUDIT_ACTION.SETTLEMENT_DISPUTED,
          {
            stripeObjectId: input.eventObjectId,
            revokedCodes: revoked.count,
            redeemedCodesKept: redeemed,
          }
        );
        return;
      }

      if (
        settlement.status === SETTLEMENT_STATUS.PENDING_VERIFICATION ||
        settlement.status === SETTLEMENT_STATUS.NEEDS_REVIEW
      ) {
        // Paid, never unlocked, and now reversed: close it and free its codes for a new payment.
        const moved = await tx.resellerSettlement.updateMany({
          where: {
            id: settlement.id,
            status: {
              in: [
                SETTLEMENT_STATUS.PENDING_VERIFICATION,
                SETTLEMENT_STATUS.NEEDS_REVIEW,
              ],
            },
          },
          data: {
            status: SETTLEMENT_STATUS.REJECTED,
            rejectReason: revokeReason,
            verifiedAt: now,
            verifiedBy: WEBHOOK_ACTOR_ID,
          },
        });
        if (moved.count !== 1) return;
        const released = await tx.resellerCode.updateMany({
          where: {
            settlementId: settlement.id,
            status: CODE_STATUS.PENDING_PAYMENT,
          },
          data: { settlementId: null },
        });
        await this.audit(
          tx,
          settlement,
          RESELLER_AUDIT_ACTION.SETTLEMENT_CHECKOUT_RELEASED,
          {
            reason: revokeReason,
            stripeObjectId: input.eventObjectId,
            releasedCodes: released.count,
          }
        );
      }
      // REFUNDED / REJECTED: already closed, nothing to do (idempotent).
    }, RESELLER_TX_OPTIONS);
    return true;
  }

  private async audit(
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
}
