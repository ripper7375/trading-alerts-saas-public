/**
 * The webhook side of the reseller's monthly Wise payouts (addendum §3.4 C). The only code that
 * marks a batched claim PAID, and the only code that takes that back.
 *
 * The webhook processor asks it first: `handle()` answers false for a transfer that is not a
 * reseller's (including every Affiliate transfer), and the Affiliate reducer then runs as before.
 *
 * Everything one event changes (transfer, item, claims, audit rows, the event's own processed
 * flag) commits in ONE transaction, so a failed job is retried as a whole (review R8). The
 * ordering guard is `occurredAt > lastEventOccurredAt`, taken with a compare-and-set.
 *
 *   outgoing_payment_sent                      -> PAID (once, by `paidAppliedAt`)
 *   bounced_back                               -> a paid item is reversed (claims back to APPROVED)
 *   funds_refunded | charged_back | cancelled  -> reversed if paid, otherwise the claims released
 *   outgoing_payment_sent after a reversal     -> Wise delivered after all: PAID again
 *
 * A bounced transfer is unresolved (Wise may still deliver it), so the planner holds the reseller
 * out of new batches and manual PAY is refused while any transfer of theirs is `bounced_back`.
 */

import { Injectable } from '@nestjs/common';
import type { Prisma, WiseWebhookEvent } from '@prisma/client';

import { logger } from '../../common/logger.util';
import { PrismaService } from '../../prisma/prisma.service';
import { WiseStateMapper } from '../../wise/services/wise-state.mapper';
import type {
  WisePayoutFailureData,
  WiseTransferStateChangeData,
  WiseWebhookEnvelope,
} from '../../wise/wise.types';
import {
  BONUS_CLAIM_STATUS,
  RESELLER_AUDIT_ACTION,
  RESELLER_TX_OPTIONS,
} from '../reseller.constants';

import {
  PAYOUT_AUDIT_ACTION,
  PAYOUT_ITEM_STATUS,
  WISE_BOUNCED_STATE,
  WISE_PAYOUT_METHOD,
  WISE_WEBHOOK_ACTOR,
} from './reseller-wise.constants';

type Tx = Prisma.TransactionClient;

interface TransferRow {
  id: string;
  payoutItemId: string;
  wiseTransferId: string;
  currentState: string;
  lastEventOccurredAt: Date | null;
  stateHistory: Prisma.JsonValue | null;
  payoutItem: {
    id: string;
    resellerId: string;
    status: string;
    claimIds: Prisma.JsonValue;
  };
}

/** The item's final word for each reversing state. */
const REVERSED_ITEM_STATUS: Record<string, string> = {
  bounced_back: PAYOUT_ITEM_STATUS.REVERSED,
  charged_back: PAYOUT_ITEM_STATUS.REVERSED,
  funds_refunded: PAYOUT_ITEM_STATUS.FAILED,
  cancelled: PAYOUT_ITEM_STATUS.CANCELLED,
};

const PROGRESS_STATES = new Set([
  'incoming_payment_initiated',
  'processing',
  'funds_converted',
]);

const claimIdsOf = (value: Prisma.JsonValue): string[] =>
  Array.isArray(value)
    ? value.filter((v): v is string => typeof v === 'string')
    : [];

@Injectable()
export class ResellerWiseReducer {
  constructor(
    private readonly prisma: PrismaService,
    private readonly stateMapper: WiseStateMapper
  ) {}

  /** True when the event belonged to a reseller transfer and has been dealt with. */
  async handle(event: WiseWebhookEvent): Promise<boolean> {
    const envelope = event.payload as unknown as WiseWebhookEnvelope;
    if (event.eventType === 'transfers#state-change') {
      const data = envelope?.data as WiseTransferStateChangeData | undefined;
      // a malformed event is the Affiliate reducer's to mark, as before
      if (!data?.resource?.id || !data.current_state || !data.occurred_at) {
        return false;
      }
      const wiseTransferId = String(data.resource.id);
      if (!(await this.find(wiseTransferId))) return false;
      await this.applyState(event, wiseTransferId, data);
      return true;
    }
    if (event.eventType === 'transfers#payout-failure') {
      const data = envelope?.data as WisePayoutFailureData | undefined;
      if (!data?.transfer_id || !data.failure_reason_code) return false;
      const transfer = await this.find(String(data.transfer_id));
      if (!transfer) return false;
      await this.prisma.$transaction(async (tx) => {
        await tx.resellerWiseTransfer.update({
          where: { id: transfer.id },
          data: {
            payoutFailureCode: data.failure_reason_code,
            payoutFailureDescription: data.failure_description ?? null,
            hasActiveIssues: true,
          },
        });
        await this.markProcessed(tx, event.id);
      }, RESELLER_TX_OPTIONS);
      logger.error('Reseller Wise transfer payout failure', {
        wiseTransferId: transfer.wiseTransferId,
        failureReasonCode: data.failure_reason_code,
      });
      return true;
    }
    return false;
  }

  /** Affiliate transfers win: the reseller table is only read for ids they do not know. */
  private async find(wiseTransferId: string): Promise<{
    id: string;
    wiseTransferId: string;
  } | null> {
    const affiliate = await this.prisma.wiseTransfer.findUnique({
      where: { wiseTransferId },
      select: { id: true },
    });
    if (affiliate) return null;
    return this.prisma.resellerWiseTransfer.findUnique({
      where: { wiseTransferId },
      select: { id: true, wiseTransferId: true },
    });
  }

  private async applyState(
    event: WiseWebhookEvent,
    wiseTransferId: string,
    data: WiseTransferStateChangeData
  ): Promise<void> {
    const state = data.current_state;
    const occurredAt = new Date(data.occurred_at);
    const mapping = this.stateMapper.mapTransferState(state);
    let alert = mapping.alert;

    await this.prisma.$transaction(async (tx) => {
      const transfer = (await tx.resellerWiseTransfer.findUnique({
        where: { wiseTransferId },
        include: {
          payoutItem: {
            select: {
              id: true,
              resellerId: true,
              status: true,
              claimIds: true,
            },
          },
        },
      })) as TransferRow | null;
      if (!transfer) {
        await this.markSkipped(tx, event.id, 'transfer-not-found');
        return;
      }
      if (
        transfer.lastEventOccurredAt &&
        occurredAt.getTime() <= transfer.lastEventOccurredAt.getTime()
      ) {
        await this.markSkipped(tx, event.id, 'stale-order');
        return;
      }
      const history = Array.isArray(transfer.stateHistory)
        ? transfer.stateHistory
        : [];
      // compare-and-set: a concurrent event for the same transfer makes this one retry
      const moved = await tx.resellerWiseTransfer.updateMany({
        where: {
          id: transfer.id,
          lastEventOccurredAt: transfer.lastEventOccurredAt,
        },
        data: {
          previousState: transfer.currentState,
          currentState: state,
          lastEventOccurredAt: occurredAt,
          stateHistory: [
            ...history,
            {
              state,
              occurredAt: occurredAt.toISOString(),
              deliveryId: event.deliveryId,
            },
          ] as Prisma.InputJsonValue,
          ...(mapping.setHasActiveIssues ? { hasActiveIssues: true } : {}),
        },
      });
      if (moved.count !== 1) {
        throw new Error('Reseller Wise transfer changed concurrently; retry');
      }

      if (mapping.skippedReason) {
        await this.markSkipped(tx, event.id, mapping.skippedReason);
        return;
      }

      if (state === 'outgoing_payment_sent') {
        alert = (await this.applyPaid(tx, transfer, occurredAt)) || alert;
      } else if (REVERSED_ITEM_STATUS[state]) {
        await this.applyReversal(tx, transfer, state, occurredAt);
      } else if (PROGRESS_STATES.has(state)) {
        await tx.resellerPayoutItem.updateMany({
          where: {
            id: transfer.payoutItemId,
            status: PAYOUT_ITEM_STATUS.PENDING,
          },
          data: { status: PAYOUT_ITEM_STATUS.PROCESSING },
        });
      }
      await this.markProcessed(tx, event.id);
    }, RESELLER_TX_OPTIONS);

    if (alert) {
      logger.error('Reseller Wise transfer needs admin attention', {
        wiseTransferId,
        currentState: state,
      });
    }
  }

  /**
   * Pays the item's claims once. Returns true when some of them could not be marked paid (they
   * were paid or changed elsewhere after being released): a person must look, money may have left
   * twice.
   */
  private async applyPaid(
    tx: Tx,
    transfer: TransferRow,
    paidAt: Date
  ): Promise<boolean> {
    const first = await tx.resellerWiseTransfer.updateMany({
      where: { id: transfer.id, paidAppliedAt: null },
      data: { paidAppliedAt: paidAt },
    });
    if (first.count === 0) {
      // already paid once: only a re-delivery after a reversal applies again
      const again = await tx.resellerWiseTransfer.updateMany({
        where: { id: transfer.id, paidRevertedAt: { not: null } },
        data: { paidRevertedAt: null },
      });
      if (again.count === 0) return false;
    }

    const reference = transfer.wiseTransferId;
    const item = transfer.payoutItem;
    await tx.resellerPayoutItem.update({
      where: { id: item.id },
      data: {
        status: PAYOUT_ITEM_STATUS.PAID,
        payoutReference: reference,
        paidAt,
        failureReason: null,
      },
    });

    const claimIds = claimIdsOf(item.claimIds);
    const payable = await tx.resellerViewBonusClaim.findMany({
      where: {
        id: { in: claimIds },
        status: BONUS_CLAIM_STATUS.APPROVED,
        OR: [{ payoutItemId: item.id }, { payoutItemId: null }],
      },
      select: {
        id: true,
        videoSubmissionId: true,
        calculatedBonusUsd: true,
      },
    });
    const paid = await tx.resellerViewBonusClaim.updateMany({
      where: {
        id: { in: payable.map((c) => c.id) },
        status: BONUS_CLAIM_STATUS.APPROVED,
      },
      data: {
        payoutItemId: item.id,
        status: BONUS_CLAIM_STATUS.PAID,
        payoutMethod: WISE_PAYOUT_METHOD,
        payoutReference: reference,
        paidAt,
        paidBy: WISE_WEBHOOK_ACTOR,
      },
    });
    for (const claim of payable) {
      await this.audit(
        tx,
        item.resellerId,
        RESELLER_AUDIT_ACTION.BONUS_CLAIM_PAID,
        'ResellerViewBonusClaim',
        claim.id,
        {
          videoSubmissionId: claim.videoSubmissionId,
          payoutMethod: WISE_PAYOUT_METHOD,
          payoutReference: reference,
          paidAt: paidAt.toISOString(),
          calculatedBonusUsd: String(claim.calculatedBonusUsd),
          payoutItemId: item.id,
        }
      );
    }

    if (paid.count === claimIds.length) return false;
    await tx.resellerWiseTransfer.update({
      where: { id: transfer.id },
      data: { hasActiveIssues: true },
    });
    await this.audit(
      tx,
      item.resellerId,
      PAYOUT_AUDIT_ACTION.MISMATCH,
      'ResellerPayoutItem',
      item.id,
      { expectedClaims: claimIds.length, paidClaims: paid.count }
    );
    return true;
  }

  private async applyReversal(
    tx: Tx,
    transfer: TransferRow,
    state: string,
    at: Date
  ): Promise<void> {
    const item = transfer.payoutItem;
    const itemStatus = REVERSED_ITEM_STATUS[state] as string;
    const reverted = await tx.resellerWiseTransfer.updateMany({
      where: {
        id: transfer.id,
        paidAppliedAt: { not: null },
        paidRevertedAt: null,
      },
      data: { paidRevertedAt: at },
    });

    if (reverted.count === 1) {
      const claims = await tx.resellerViewBonusClaim.findMany({
        where: { payoutItemId: item.id, status: BONUS_CLAIM_STATUS.PAID },
        select: { id: true, videoSubmissionId: true },
      });
      await tx.resellerViewBonusClaim.updateMany({
        where: { id: { in: claims.map((c) => c.id) } },
        data: {
          status: BONUS_CLAIM_STATUS.APPROVED,
          payoutItemId: null,
          payoutMethod: null,
          payoutReference: null,
          paidAt: null,
          paidBy: null,
        },
      });
      await tx.resellerPayoutItem.update({
        where: { id: item.id },
        data: {
          status: itemStatus,
          paidAt: null,
          failureReason: `Wise: ${state}`,
        },
      });
      for (const claim of claims) {
        await this.audit(
          tx,
          item.resellerId,
          PAYOUT_AUDIT_ACTION.REVERSED,
          'ResellerViewBonusClaim',
          claim.id,
          {
            videoSubmissionId: claim.videoSubmissionId,
            wiseState: state,
            payoutReference: transfer.wiseTransferId,
            payoutItemId: item.id,
          }
        );
      }
      return;
    }

    const current = await tx.resellerWiseTransfer.findUnique({
      where: { id: transfer.id },
      select: { paidAppliedAt: true },
    });
    if (current?.paidAppliedAt) {
      // already reversed; a later terminal state only settles the item's label
      if (state !== WISE_BOUNCED_STATE) {
        await tx.resellerPayoutItem.update({
          where: { id: item.id },
          data: { status: itemStatus, failureReason: `Wise: ${state}` },
        });
      }
      return;
    }
    // never paid. A bounce is not final; the claims stay with the transfer until Wise says more.
    if (state === WISE_BOUNCED_STATE) return;
    const released = await tx.resellerViewBonusClaim.updateMany({
      where: { payoutItemId: item.id, status: BONUS_CLAIM_STATUS.APPROVED },
      data: { payoutItemId: null },
    });
    await tx.resellerPayoutItem.update({
      where: { id: item.id },
      data: { status: itemStatus, failureReason: `Wise: ${state}` },
    });
    await this.audit(
      tx,
      item.resellerId,
      PAYOUT_AUDIT_ACTION.RELEASED,
      'ResellerPayoutItem',
      item.id,
      { status: itemStatus, wiseState: state, releasedClaims: released.count }
    );
  }

  private async audit(
    tx: Tx,
    resellerId: string,
    action: string,
    entityType: string,
    entityId: string,
    metadata: Record<string, string | number | boolean | null>
  ): Promise<void> {
    await tx.resellerAuditLog.create({
      data: {
        resellerId,
        actorId: WISE_WEBHOOK_ACTOR,
        actorRole: 'WEBHOOK',
        action,
        entityType,
        entityId,
        metadata,
      },
    });
  }

  private async markProcessed(tx: Tx, webhookEventId: string): Promise<void> {
    await tx.wiseWebhookEvent.update({
      where: { id: webhookEventId },
      data: { processed: true, processedAt: new Date() },
    });
  }

  private async markSkipped(
    tx: Tx,
    webhookEventId: string,
    reason: string
  ): Promise<void> {
    await tx.wiseWebhookEvent.update({
      where: { id: webhookEventId },
      data: { processed: true, processedAt: new Date(), skippedReason: reason },
    });
  }
}
