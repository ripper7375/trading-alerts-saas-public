/**
 * Wise Transfer State Reducer (Session 4A-W5, File 2/8)
 *
 * The state-machine reducer that executes atomic transfer-state transitions
 * and balance mutations, per design §5.3 (at-most-once accounting guards)
 * and §5.4 (out-of-order delivery and dedupe). This is the ONLY service in
 * the codebase authorized to set `Commission.status = 'PAID'` (Hard
 * Invariant #4 / REDUCER EXCLUSIVITY INVARIANT) — payout creation (4A-W6)
 * drafts transfers but must never touch `Commission.status` or
 * `AffiliateProfile.balance`.
 *
 * Two independent guards, per design §5.4: the CALLER (the webhook
 * controller) dedupes on `WiseWebhookEvent.deliveryId` before a job is ever
 * enqueued; THIS reducer separately guards on `WiseTransfer.balanceAppliedAt`
 * / `balanceRevertedAt` so a reconciliation-cron-synthesised event (or any
 * other path that reaches this method more than once for the same
 * transfer) still can't double-apply or double-revert a balance.
 *
 * Every write for one event commits in ONE transaction. The ordering guard
 * reads `WiseTransfer.lastEventOccurredAt`, so if that column committed ahead
 * of the commission change, a retry of a half-failed attempt would be skipped
 * as `stale-order` and the commission would never be settled.
 */

import { Injectable } from '@nestjs/common';
import type { Prisma, WiseWebhookEvent } from '@prisma/client';

import { logger } from '../../common/logger.util';
import { PrismaService } from '../../prisma/prisma.service';
import type {
  WiseTransferStateChangeData,
  WiseWebhookEnvelope,
} from '../wise.types';

import { WiseStateMapper } from './wise-state.mapper';

@Injectable()
export class WiseTransferStateReducer {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stateMapper: WiseStateMapper
  ) {}

  async reduceTransferEvent(event: WiseWebhookEvent): Promise<void> {
    const envelope = event.payload as unknown as WiseWebhookEnvelope;
    const data = envelope?.data as WiseTransferStateChangeData | undefined;

    if (!data?.resource?.id || !data.current_state || !data.occurred_at) {
      logger.error(
        'Wise transfer state-change event is missing required fields, skipping',
        { webhookEventId: event.id }
      );
      await this.markSkipped(this.prisma, event.id, 'malformed-payload');
      return;
    }

    const wiseTransferId = String(data.resource.id);
    const occurredAt = new Date(data.occurred_at);

    const wiseTransfer = await this.prisma.wiseTransfer.findUnique({
      where: { wiseTransferId },
    });

    if (!wiseTransfer) {
      logger.warn('Wise transfer state-change event for unknown transfer', {
        webhookEventId: event.id,
        wiseTransferId,
      });
      await this.markSkipped(this.prisma, event.id, 'transfer-not-found');
      return;
    }

    // Ordering guard (Hard Invariant #2 / design §5.4): events may arrive
    // out of order over the wire. `charged_back` legitimately following any
    // earlier state is still handled correctly here — it's a NEWER event,
    // not a stale one, so the guard lets it through regardless of what
    // `current_state` it carries.
    if (
      wiseTransfer.lastEventOccurredAt &&
      occurredAt.getTime() <= wiseTransfer.lastEventOccurredAt.getTime()
    ) {
      logger.warn(
        'Wise transfer state-change event is stale (occurred_at <= lastEventOccurredAt), skipping mutation',
        {
          webhookEventId: event.id,
          wiseTransferId,
          occurredAt: occurredAt.toISOString(),
          lastEventOccurredAt: wiseTransfer.lastEventOccurredAt.toISOString(),
        }
      );
      await this.markSkipped(this.prisma, event.id, 'stale-order');
      return;
    }

    const mapping = this.stateMapper.mapTransferState(data.current_state);

    // A cancelled batch released this row's commission, which may already be
    // in another batch: it is never paid from here.
    const payout = await this.prisma.disbursementTransaction.findUnique({
      where: { id: wiseTransfer.disbursementTransactionId },
    });
    const released = Boolean(payout?.releasedCommissionId);
    const releasedButMoving =
      released &&
      (mapping.disbursementStatus === 'PROCESSING' ||
        mapping.disbursementStatus === 'COMPLETED');

    await this.prisma.$transaction(async (tx) => {
      await tx.wiseTransfer.update({
        where: { id: wiseTransfer.id },
        data: {
          previousState: wiseTransfer.currentState,
          currentState: data.current_state,
          lastEventOccurredAt: occurredAt,
          ...(mapping.setHasActiveIssues || releasedButMoving
            ? { hasActiveIssues: true }
            : {}),
        },
      });

      // A released row stays CANCELLED unless Wise reports the money as sent
      if (
        mapping.disbursementStatus &&
        (!released || mapping.disbursementStatus === 'COMPLETED')
      ) {
        await tx.disbursementTransaction.update({
          where: { id: wiseTransfer.disbursementTransactionId },
          data: {
            status: mapping.disbursementStatus,
            ...(mapping.disbursementStatus === 'COMPLETED'
              ? { completedAt: occurredAt }
              : {}),
            ...(mapping.disbursementStatus === 'FAILED' ||
            mapping.disbursementStatus === 'CANCELLED'
              ? { failedAt: occurredAt }
              : {}),
          },
        });
      }

      if (released) {
        // no commission is linked: nothing to pay or revert
      } else if (mapping.commissionAction === 'MARK_PAID') {
        await this.applyCommissionPaid(tx, wiseTransfer.id, occurredAt);
      } else if (mapping.commissionAction === 'REVERT_IF_PAID') {
        await this.revertCommissionIfPaid(tx, wiseTransfer.id);
      }

      if (mapping.skippedReason) {
        await this.markSkipped(tx, event.id, mapping.skippedReason);
      } else {
        await this.markProcessed(tx, event.id);
      }
    });

    if (releasedButMoving) {
      logger.error(
        'Wise is moving a transfer whose batch was cancelled and released; check it is not paid twice',
        {
          wiseTransferId,
          currentState: data.current_state,
          releasedCommissionId: payout?.releasedCommissionId,
        }
      );
    }

    if (mapping.alert) {
      logger.error('Wise transfer needs admin attention', {
        wiseTransferId,
        currentState: data.current_state,
      });
    }
  }

  /**
   * Pending → paid, exactly once. Guarded by `balanceAppliedAt IS NULL`
   * (design §5.3) so a duplicate `outgoing_payment_sent` delivery — even
   * one that reaches this method via a different `deliveryId` than the
   * first, e.g. a future reconciliation-cron replay — is a no-op past the
   * `updateMany` lock.
   */
  private async applyCommissionPaid(
    tx: Prisma.TransactionClient,
    wiseTransferId: string,
    paidAt: Date
  ): Promise<void> {
    const guard = await tx.wiseTransfer.updateMany({
      where: { id: wiseTransferId, balanceAppliedAt: null },
      data: { balanceAppliedAt: new Date() },
    });
    if (guard.count === 0) return;

    const transfer = await tx.wiseTransfer.findUniqueOrThrow({
      where: { id: wiseTransferId },
    });

    const disbursement = await tx.disbursementTransaction.update({
      where: { id: transfer.disbursementTransactionId },
      data: { status: 'COMPLETED', completedAt: paidAt },
    });

    // the caller skips released rows; this also stops a release that raced it
    if (!disbursement.commissionId) {
      throw new Error('Payout row was released while Wise reported it paid');
    }
    const commission = await tx.commission.update({
      where: { id: disbursement.commissionId },
      data: { status: 'PAID', paidAt },
    });

    await tx.affiliateProfile.update({
      where: { id: commission.affiliateProfileId },
      data: {
        pendingCommissions: { decrement: commission.commissionAmount },
        paidCommissions: { increment: commission.commissionAmount },
      },
    });
  }

  /**
   * Paid → pending, exactly once, and ONLY if it was actually paid. Guarded
   * by `balanceAppliedAt IS NOT NULL AND balanceRevertedAt IS NULL` — the
   * `NOT NULL` half is what makes "revert if it was PAID" (§5.2's wording
   * for `cancelled`/`charged_back`) correct: a `cancelled` event on a
   * transfer that never reached `outgoing_payment_sent` matches
   * `balanceRevertedAt: null` trivially, so without the `balanceAppliedAt`
   * check this would incorrectly move a still-PENDING/APPROVED commission
   * or double-restore a balance that was never decremented.
   *
   * Reverts to `Commission.status = 'APPROVED'` (design §5.2: "revert PAID
   * → APPROVED, clear paidAt") — NOT `'FAILED'`, which is not a valid
   * `CommissionStatus` member (see this order's Deviations).
   */
  private async revertCommissionIfPaid(
    tx: Prisma.TransactionClient,
    wiseTransferId: string
  ): Promise<void> {
    const guard = await tx.wiseTransfer.updateMany({
      where: {
        id: wiseTransferId,
        balanceAppliedAt: { not: null },
        balanceRevertedAt: null,
      },
      data: { balanceRevertedAt: new Date() },
    });
    if (guard.count === 0) return;

    const transfer = await tx.wiseTransfer.findUniqueOrThrow({
      where: { id: wiseTransferId },
    });

    const disbursement = await tx.disbursementTransaction.findUniqueOrThrow({
      where: { id: transfer.disbursementTransactionId },
    });

    if (!disbursement.commissionId) {
      throw new Error('A paid payout row must keep its commission');
    }
    const commission = await tx.commission.update({
      where: { id: disbursement.commissionId },
      data: { status: 'APPROVED', paidAt: null },
    });

    await tx.affiliateProfile.update({
      where: { id: commission.affiliateProfileId },
      data: {
        pendingCommissions: { increment: commission.commissionAmount },
        paidCommissions: { decrement: commission.commissionAmount },
      },
    });
  }

  private async markProcessed(
    db: Prisma.TransactionClient,
    webhookEventId: string
  ): Promise<void> {
    await db.wiseWebhookEvent.update({
      where: { id: webhookEventId },
      data: { processed: true, processedAt: new Date() },
    });
  }

  private async markSkipped(
    db: Prisma.TransactionClient,
    webhookEventId: string,
    reason: string
  ): Promise<void> {
    await db.wiseWebhookEvent.update({
      where: { id: webhookEventId },
      data: { processed: true, processedAt: new Date(), skippedReason: reason },
    });
  }
}
