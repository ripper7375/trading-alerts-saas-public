/**
 * The admin's lifecycle of one reseller payout batch (addendum §3.4):
 *
 *   DRAFT --prepare--> NEW --complete--> AWAITING_MANUAL_FUNDING --mark-funded--> FUNDED
 *   DRAFT | NEW | AWAITING_MANUAL_FUNDING --cancel--> CANCELLED (claims released)
 *
 * Wise cancels a batch group in its own time. A batch with a group becomes CANCELLED, and its claims
 * are released, only once Wise reports the group CANCELLED. Until then the batch keeps its status,
 * `cancelledAt` holds when the cancellation was requested, every other step is refused, and the
 * admin presses Cancel again. (A `cancelled` webhook for one transfer still releases that item.)
 *
 * Funding stays MANUAL (F37, Thailand). Nothing here marks a claim PAID: only Wise's
 * `outgoing_payment_sent` does (ResellerWiseReducer).
 *
 * Releasing a claim is allowed only when nothing can exist at Wise for its item: no transfer row,
 * or a row Wise refused outright. A row still holding the placeholder id may or may not exist at
 * Wise, so it blocks `complete` until `prepare` is run again and resolves it.
 */

import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { logger } from '../../common/logger.util';
import {
  isOnPayoutHold,
  payoutHoldUntil,
} from '../../disbursement/payout-details-hold';
import { PrismaService } from '../../prisma/prisma.service';
import type { PayInInstruction } from '../../wise/providers/provider-capabilities';
import { WiseQuoteService } from '../../wise/services/wise-quote.service';
import { WiseApiClient } from '../../wise/wise-api.client';
import { WiseConfig } from '../../wise/wise.config';
import { centsToDecimalString, toCents } from '../reseller-admin.service';
import {
  BONUS_CLAIM_STATUS,
  RESELLER_TX_OPTIONS,
  TAX_DOC_PAYABLE,
} from '../reseller.constants';
import {
  countHeldResellers,
  isResellerActive,
  resellerOnHold,
} from '../reseller-hold';

import {
  PAYOUT_AUDIT_ACTION,
  PAYOUT_BATCH_STATUS,
  PAYOUT_ITEM_STATUS,
  PAYOUT_SOURCE_CURRENCY,
  WISE_GROUP_CANCELLED,
  WISE_GROUP_CANCELLING,
  WISE_TRANSFER_REJECTED_STATE,
  WISE_UNMOVED_STATES,
} from './reseller-wise.constants';
import {
  ResellerWiseTransferService,
  isPlaceholderTransfer,
} from './reseller-wise-transfer.service';

export interface PayoutFailure {
  resellerId: string;
  reason: string;
}

export interface MarkResellerBatchFundedInput {
  fundedAt: Date;
  adminId: string;
  bankReference?: string;
  note?: string;
}

interface WiseBatchGroupResponse {
  id: string;
  version?: number;
  status?: string;
  payInDetails?: PayInInstruction[];
}

const OPEN_BATCH_STATUSES: string[] = [
  PAYOUT_BATCH_STATUS.DRAFT,
  PAYOUT_BATCH_STATUS.NEW,
  PAYOUT_BATCH_STATUS.AWAITING_MANUAL_FUNDING,
];

const itemsWithTransfer = {
  items: {
    orderBy: { createdAt: 'asc' as const },
    include: { transfer: true },
  },
};

function conflict(code: string, error: string): ConflictException {
  return new ConflictException({ error, code });
}

function cancelPending(): ConflictException {
  return conflict(
    'PAYOUT_BATCH_CANCEL_PENDING',
    'Wise has not finished cancelling this batch. Press Cancel again later to release it.'
  );
}

/** Refuses a step on a batch whose cancellation was requested and is not confirmed yet. */
function assertNotCancelling(batch: {
  status: string;
  cancelledAt: Date | null;
}): void {
  if (batch.status !== PAYOUT_BATCH_STATUS.CANCELLED && batch.cancelledAt) {
    throw cancelPending();
  }
}

@Injectable()
export class ResellerWiseBatchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly wiseApiClient: WiseApiClient,
    private readonly wiseConfig: WiseConfig,
    private readonly quotes: WiseQuoteService,
    private readonly transfers: ResellerWiseTransferService
  ) {}

  async list(page: number, pageSize: number) {
    const [items, total] = await Promise.all([
      this.prisma.resellerPayoutBatch.findMany({
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.resellerPayoutBatch.count(),
    ]);
    return { items: items.map((batch) => this.toSummary(batch)), total };
  }

  async partnerHandles(resellerIds: string[]): Promise<Map<string, string>> {
    const resellers = await this.prisma.resellerProfile.findMany({
      where: { id: { in: resellerIds } },
      select: { id: true, partnerHandle: true },
    });
    return new Map(resellers.map((r) => [r.id, r.partnerHandle]));
  }

  async detail(batchId: string) {
    const batch = await this.load(batchId);
    const handles = await this.partnerHandles(
      batch.items.map((i) => i.resellerId)
    );
    return {
      ...this.toSummary(batch),
      payInDetails: batch.payInDetails ?? null,
      items: batch.items.map((item) => ({
        id: item.id,
        resellerId: item.resellerId,
        partnerHandle: handles.get(item.resellerId) ?? null,
        amountUsd: String(item.amountUsd),
        claimCount: Array.isArray(item.claimIds) ? item.claimIds.length : 0,
        status: item.status,
        failureReason: item.failureReason,
        payoutReference: item.payoutReference,
        paidAt: item.paidAt,
        transfer: item.transfer
          ? {
              wiseTransferId: isPlaceholderTransfer(item.transfer)
                ? null
                : item.transfer.wiseTransferId,
              currentState: item.transfer.currentState,
              targetCurrency: item.transfer.targetCurrency,
              targetValue: String(item.transfer.targetValue),
              feeAmount: String(item.transfer.feeAmount),
              hasActiveIssues: item.transfer.hasActiveIssues,
              payoutFailureCode: item.transfer.payoutFailureCode,
            }
          : null,
      })),
    };
  }

  /** Drafts one Wise transfer per pending item. Safe to repeat: drafted items are left alone. */
  async prepare(batchId: string): Promise<{
    batch: Awaited<ReturnType<ResellerWiseBatchService['detail']>>;
    failures: PayoutFailure[];
  }> {
    let batch = await this.load(batchId);
    if (
      batch.status !== PAYOUT_BATCH_STATUS.DRAFT &&
      batch.status !== PAYOUT_BATCH_STATUS.NEW
    ) {
      throw conflict(
        'PAYOUT_BATCH_STATE_INVALID',
        'Only a draft batch can be prepared'
      );
    }
    assertNotCancelling(batch);

    if (!batch.wiseBatchGroupId) {
      const group = await this.wiseApiClient.request<WiseBatchGroupResponse>(
        `/v3/profiles/${this.wiseConfig.profileId}/batch-groups`,
        {
          method: 'POST',
          body: {
            sourceCurrency: PAYOUT_SOURCE_CURRENCY,
            name: batch.batchNumber,
          },
        }
      );
      await this.prisma.resellerPayoutBatch.updateMany({
        where: { id: batch.id, wiseBatchGroupId: null },
        data: {
          wiseBatchGroupId: group.id,
          wiseVersion: group.version ?? null,
          status: PAYOUT_BATCH_STATUS.NEW,
        },
      });
      batch = await this.load(batchId);
    }
    const wiseBatchGroupId = batch.wiseBatchGroupId as string;

    const failures: PayoutFailure[] = [];
    for (const item of batch.items) {
      if (item.status !== PAYOUT_ITEM_STATUS.PENDING) continue;
      if (item.transfer && !isPlaceholderTransfer(item.transfer)) continue;
      try {
        await this.draftItem(item, batch.periodKey, wiseBatchGroupId);
        await this.prisma.resellerPayoutItem.update({
          where: { id: item.id },
          data: { failureReason: null },
        });
      } catch (error) {
        const reason = error instanceof Error ? error.message : 'Unknown error';
        failures.push({ resellerId: item.resellerId, reason });
        await this.prisma.resellerPayoutItem.update({
          where: { id: item.id },
          data: { failureReason: reason.slice(0, 500) },
        });
        logger.warn('[reseller-payout] could not draft a transfer', {
          batchId,
          payoutItemId: item.id,
          reason,
        });
      }
    }
    return { batch: await this.detail(batchId), failures };
  }

  private async draftItem(
    item: {
      id: string;
      resellerId: string;
      amountUsd: Prisma.Decimal;
    },
    periodKey: string,
    wiseBatchGroupId: string
  ): Promise<void> {
    // the gates of the cron, again: days may have passed since the batch was built
    const profile = await this.prisma.resellerProfile.findUnique({
      where: { id: item.resellerId },
      select: { status: true, taxDocStatus: true },
    });
    if (profile && !isResellerActive(profile.status)) {
      throw new Error('The reseller account is not active');
    }
    if (
      !profile ||
      !(TAX_DOC_PAYABLE as readonly string[]).includes(profile.taxDocStatus)
    ) {
      throw new Error('The tax document is not verified');
    }
    const recipient = await this.prisma.resellerWiseRecipient.findUnique({
      where: { resellerId: item.resellerId },
    });
    if (
      !recipient ||
      recipient.status !== 'ACTIVE' ||
      !recipient.wiseRecipientId
    ) {
      throw new Error('No active Wise recipient');
    }
    if (isOnPayoutHold(recipient.detailsChangedAt, new Date())) {
      throw new Error(
        `Recipient details changed recently; held until ${payoutHoldUntil(recipient.detailsChangedAt as Date).toISOString()}`
      );
    }

    const amount = Number(item.amountUsd);
    const quote = await this.quotes.createQuote({
      sourceCurrency: PAYOUT_SOURCE_CURRENCY,
      targetCurrency: recipient.targetCurrency,
      // as the Affiliate path (F38/F47): USD->USD fixes what arrives, otherwise what is sent
      ...(recipient.targetCurrency === PAYOUT_SOURCE_CURRENCY
        ? { targetAmount: amount }
        : { sourceAmount: amount }),
      targetAccountId: recipient.wiseRecipientId,
    });
    await this.transfers.createBatchGroupTransfer({
      payoutItemId: item.id,
      resellerWiseRecipientId: recipient.id,
      wiseBatchGroupId,
      targetAccountId: recipient.wiseRecipientId,
      reference: `DavinTrade bonus ${periodKey}`,
      quote,
    });
  }

  /** Finalises the Wise batch group for manual funding. Idempotent once completed. */
  async complete(batchId: string, adminId: string) {
    const batch = await this.load(batchId);
    assertNotCancelling(batch);
    if (
      batch.status === PAYOUT_BATCH_STATUS.AWAITING_MANUAL_FUNDING ||
      batch.status === PAYOUT_BATCH_STATUS.FUNDED
    ) {
      return this.detail(batchId);
    }
    if (batch.status !== PAYOUT_BATCH_STATUS.NEW || !batch.wiseBatchGroupId) {
      throw conflict(
        'PAYOUT_BATCH_STATE_INVALID',
        'Prepare the batch before completing it'
      );
    }

    const pending = batch.items.filter(
      (i) => i.status === PAYOUT_ITEM_STATUS.PENDING
    );
    const unresolved = pending.filter(
      (i) =>
        i.transfer &&
        isPlaceholderTransfer(i.transfer) &&
        i.transfer.currentState !== WISE_TRANSFER_REJECTED_STATE
    );
    if (unresolved.length > 0) {
      throw conflict(
        'PAYOUT_TRANSFER_UNRESOLVED',
        'A transfer may exist at Wise without its id; run prepare again first'
      );
    }
    const drafted = pending.filter(
      (i) => i.transfer && !isPlaceholderTransfer(i.transfer)
    );
    if (drafted.length === 0) {
      throw conflict(
        'PAYOUT_BATCH_EMPTY',
        'No transfer has been drafted; prepare the batch or cancel it'
      );
    }
    // a drafted transfer cannot be taken out of its batch group, so the whole batch waits
    await this.assertNoHeldReseller(
      drafted,
      'A reseller in this batch is not active; cancel the batch'
    );
    const notDrafted = pending.filter((i) => !drafted.includes(i));

    const version = await this.currentVersion(
      batch.wiseBatchGroupId,
      batch.wiseVersion
    );
    const response = await this.wiseApiClient.request<WiseBatchGroupResponse>(
      `/v3/profiles/${this.wiseConfig.profileId}/batch-groups/${batch.wiseBatchGroupId}`,
      { method: 'PATCH', body: { status: 'COMPLETED', version } }
    );

    const totalCents = drafted.reduce(
      (sum, i) => sum + toCents(i.amountUsd),
      0
    );
    await this.prisma.$transaction(async (tx) => {
      for (const item of notDrafted) {
        await this.releaseItem(
          tx,
          item,
          PAYOUT_ITEM_STATUS.CANCELLED,
          item.failureReason ?? 'Not drafted when the batch was completed',
          adminId
        );
      }
      const moved = await tx.resellerPayoutBatch.updateMany({
        where: {
          id: batch.id,
          status: PAYOUT_BATCH_STATUS.NEW,
          cancelledAt: null,
        },
        data: {
          status: PAYOUT_BATCH_STATUS.AWAITING_MANUAL_FUNDING,
          wiseVersion: response.version ?? version,
          payInDetails: (response.payInDetails ??
            []) as unknown as Prisma.InputJsonValue,
          completedAt: new Date(),
          itemCount: drafted.length,
          totalUsd: centsToDecimalString(totalCents),
        },
      });
      if (moved.count !== 1) {
        throw conflict(
          'PAYOUT_BATCH_STATE_INVALID',
          'The batch was changed by someone else'
        );
      }
    }, RESELLER_TX_OPTIONS);
    return this.detail(batchId);
  }

  /** The admin's statement that the money was sent to Wise. Idempotent. */
  async markFunded(batchId: string, input: MarkResellerBatchFundedInput) {
    const batch = await this.load(batchId);
    assertNotCancelling(batch);
    if (batch.status === PAYOUT_BATCH_STATUS.FUNDED) {
      return this.detail(batchId);
    }
    if (batch.status !== PAYOUT_BATCH_STATUS.AWAITING_MANUAL_FUNDING) {
      throw conflict(
        'PAYOUT_BATCH_STATE_INVALID',
        'Only a completed batch waiting for funding can be marked funded'
      );
    }
    await this.assertNoHeldReseller(
      batch.items.filter((i) => i.status === PAYOUT_ITEM_STATUS.PENDING),
      'A reseller in this batch is not active. Do not send the money; cancel the batch'
    );
    await this.prisma.$transaction(async (tx) => {
      const moved = await tx.resellerPayoutBatch.updateMany({
        where: {
          id: batch.id,
          status: PAYOUT_BATCH_STATUS.AWAITING_MANUAL_FUNDING,
          cancelledAt: null,
        },
        data: {
          status: PAYOUT_BATCH_STATUS.FUNDED,
          fundingSource: 'MANUAL_ADMIN',
          fundedAt: input.fundedAt,
          fundedByUserId: input.adminId,
          fundingEvidence: {
            bankReference: input.bankReference ?? null,
            note: input.note ?? null,
          } as unknown as Prisma.InputJsonValue,
        },
      });
      if (moved.count !== 1) return;
      await tx.resellerPayoutItem.updateMany({
        where: { batchId: batch.id, status: PAYOUT_ITEM_STATUS.PENDING },
        data: { status: PAYOUT_ITEM_STATUS.PROCESSING },
      });
    }, RESELLER_TX_OPTIONS);
    return this.detail(batchId);
  }

  /** Only before funding, and only while no transfer has moved. */
  async cancel(batchId: string, adminId: string) {
    const batch = await this.load(batchId);
    if (batch.status === PAYOUT_BATCH_STATUS.CANCELLED) {
      return this.detail(batchId);
    }
    if (!OPEN_BATCH_STATUSES.includes(batch.status)) {
      throw conflict(
        'PAYOUT_BATCH_STATE_INVALID',
        'A funded batch cannot be cancelled'
      );
    }
    // a FAILED or CANCELLED item is already released; a PENDING one may only have an unmoved
    // transfer; anything else means money is, or was, on its way
    const moving = batch.items.some(
      (i) =>
        i.status === PAYOUT_ITEM_STATUS.PROCESSING ||
        i.status === PAYOUT_ITEM_STATUS.PAID ||
        i.status === PAYOUT_ITEM_STATUS.REVERSED ||
        (i.status === PAYOUT_ITEM_STATUS.PENDING &&
          i.transfer !== null &&
          (i.transfer.paidAppliedAt !== null ||
            !WISE_UNMOVED_STATES.includes(i.transfer.currentState)))
    );
    if (moving) {
      throw conflict(
        'PAYOUT_BATCH_IN_FLIGHT',
        'A transfer of this batch is already moving at Wise'
      );
    }

    if (batch.wiseBatchGroupId) {
      await this.cancelGroupAtWise(
        batch.id,
        batch.wiseBatchGroupId,
        batch.wiseVersion
      );
    }

    await this.prisma.$transaction(async (tx) => {
      const moved = await tx.resellerPayoutBatch.updateMany({
        where: { id: batch.id, status: { in: OPEN_BATCH_STATUSES } },
        data: {
          status: PAYOUT_BATCH_STATUS.CANCELLED,
          cancelledAt: batch.cancelledAt ?? new Date(),
        },
      });
      if (moved.count !== 1) {
        throw conflict(
          'PAYOUT_BATCH_STATE_INVALID',
          'The batch was changed by someone else'
        );
      }
      for (const item of batch.items) {
        if (item.status !== PAYOUT_ITEM_STATUS.PENDING) continue;
        await this.releaseItem(
          tx,
          item,
          PAYOUT_ITEM_STATUS.CANCELLED,
          'Batch cancelled',
          adminId
        );
      }
    }, RESELLER_TX_OPTIONS);
    return this.detail(batchId);
  }

  /**
   * Returns only when Wise reports the group CANCELLED, so the caller may release. Otherwise it
   * records that the cancellation was requested and throws. The group is read first: a cancellation
   * already under way (or done) is not asked for again, even if its answer never reached us.
   */
  private async cancelGroupAtWise(
    batchId: string,
    wiseBatchGroupId: string,
    storedVersion: number | null
  ): Promise<void> {
    let group = await this.readGroup(wiseBatchGroupId);
    if (
      group?.status !== WISE_GROUP_CANCELLED &&
      !WISE_GROUP_CANCELLING.includes(group?.status ?? '')
    ) {
      group = await this.wiseApiClient.request<WiseBatchGroupResponse>(
        `/v3/profiles/${this.wiseConfig.profileId}/batch-groups/${wiseBatchGroupId}`,
        {
          method: 'PATCH',
          body: {
            status: WISE_GROUP_CANCELLED,
            version: group?.version ?? storedVersion ?? 0,
          },
        }
      );
    }
    if (group?.status === WISE_GROUP_CANCELLED) return;

    await this.prisma.resellerPayoutBatch.updateMany({
      where: {
        id: batchId,
        status: { in: OPEN_BATCH_STATUSES },
        cancelledAt: null,
      },
      data: { cancelledAt: new Date() },
    });
    throw cancelPending();
  }

  private readGroup(wiseBatchGroupId: string): Promise<WiseBatchGroupResponse> {
    return this.wiseApiClient.request<WiseBatchGroupResponse>(
      `/v3/profiles/${this.wiseConfig.profileId}/batch-groups/${wiseBatchGroupId}`
    );
  }

  /** Wise's optimistic-concurrency version moves as transfers are added: read it, do not guess. */
  private async currentVersion(
    wiseBatchGroupId: string,
    stored: number | null
  ): Promise<number> {
    const group = await this.readGroup(wiseBatchGroupId);
    return group?.version ?? stored ?? 0;
  }

  private async assertNoHeldReseller(
    items: { resellerId: string }[],
    message: string
  ): Promise<void> {
    const held = await countHeldResellers(
      this.prisma,
      items.map((i) => i.resellerId)
    );
    if (held > 0) throw resellerOnHold(message);
  }

  /** The item is over and its claims are free for a later batch (they stay APPROVED). */
  private async releaseItem(
    tx: Prisma.TransactionClient,
    item: { id: string; resellerId: string },
    status: string,
    failureReason: string,
    adminId: string
  ): Promise<void> {
    const released = await tx.resellerViewBonusClaim.updateMany({
      where: { payoutItemId: item.id, status: BONUS_CLAIM_STATUS.APPROVED },
      data: { payoutItemId: null },
    });
    await tx.resellerPayoutItem.update({
      where: { id: item.id },
      data: { status, failureReason: failureReason.slice(0, 500) },
    });
    await tx.resellerAuditLog.create({
      data: {
        resellerId: item.resellerId,
        actorId: adminId,
        actorRole: 'ADMIN',
        action: PAYOUT_AUDIT_ACTION.RELEASED,
        entityType: 'ResellerPayoutItem',
        entityId: item.id,
        metadata: { status, releasedClaims: released.count },
      },
    });
  }

  private async load(batchId: string) {
    const batch = await this.prisma.resellerPayoutBatch.findUnique({
      where: { id: batchId },
      include: itemsWithTransfer,
    });
    if (!batch) {
      throw new NotFoundException({ error: 'Payout batch not found' });
    }
    return batch;
  }

  private toSummary(batch: {
    id: string;
    batchNumber: string;
    periodKey: string;
    method: string;
    status: string;
    totalUsd: unknown;
    itemCount: number;
    fundedAt: Date | null;
    completedAt: Date | null;
    cancelledAt: Date | null;
    createdAt: Date;
  }) {
    return {
      id: batch.id,
      batchNumber: batch.batchNumber,
      periodKey: batch.periodKey,
      method: batch.method,
      status: batch.status,
      totalUsd: String(batch.totalUsd),
      itemCount: batch.itemCount,
      fundedAt: batch.fundedAt,
      completedAt: batch.completedAt,
      cancelledAt: batch.cancelledAt,
      createdAt: batch.createdAt,
    };
  }
}
