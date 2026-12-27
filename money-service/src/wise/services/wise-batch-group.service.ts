/**
 * Wise Batch Group Service (Session 4A-W6, File 2/8)
 *
 * Creates and updates `WiseBatchGroup` through its lifecycle
 * (`NEW` → `COMPLETED`/`AWAITING_MANUAL_FUNDING` → `FUNDED`), per design
 * §6.2 steps 2-6 and `part19.5-wise-disbursement-openapi.yaml`'s
 * `/wise/batches/*` paths (frozen contract — "law").
 *
 * `markFunded` is the ONLY place in this file that sets `status = 'FUNDED'`.
 * It is idempotent (OpenAPI `mark-funded` description: "a second call is a
 * no-op") and — same as every other file in this session — it NEVER touches
 * `Commission.status` or `AffiliateProfile.balance`. Those move only when
 * Wise's `transfers#state-change` events reach 4A-W5's reducer.
 *
 * Cancelling releases the commissions for a later batch, and only once Wise
 * reports the group CANCELLED: while Wise may still pay a transfer, its
 * commission stays locked.
 */

import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { WiseBatchGroup, WiseBatchGroupStatus } from '@prisma/client';

import { PrismaService } from '../../prisma/prisma.service';
import type { PayInInstruction } from '../providers/provider-capabilities';
import { WiseApiClient } from '../wise-api.client';
import { WiseConfig } from '../wise.config';
import type { FundingMode } from '../providers/provider-capabilities';

interface WiseBatchGroupCreateResponse {
  id: string; // Wise batch-group UUID
  version: number;
}

interface WiseBatchGroupPatchResponse {
  id: string;
  version: number;
  status: string;
  payInDetails?: PayInInstruction[];
}

/** Local statuses from which a group can no longer be paid or funded. */
const CANCELLATION_STATUSES: WiseBatchGroupStatus[] = [
  'MARKED_FOR_CANCELLATION',
  'PROCESSING_CANCEL',
  'CANCELLED',
];

/** Transfer states in which no money has left: the only ones a cancel releases. */
const UNMOVED_TRANSFER_STATES = [
  'created',
  'incoming_payment_waiting',
  'cancelled',
];

function hasMoved(transfer: {
  currentState: string;
  balanceAppliedAt: Date | null;
}): boolean {
  return (
    transfer.balanceAppliedAt !== null ||
    !UNMOVED_TRANSFER_STATES.includes(transfer.currentState)
  );
}

function notCancellable(message: string): ConflictException {
  return new ConflictException({
    error: message,
    code: 'WISE_BATCH_NOT_CANCELLABLE',
  });
}

export interface MarkFundedInput {
  fundedAt: Date;
  fundedByUserId?: string;
  bankReference?: string;
  note?: string;
}

@Injectable()
export class WiseBatchGroupService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly wiseApiClient: WiseApiClient,
    private readonly wiseConfig: WiseConfig
  ) {}

  /** Idempotent per `PaymentBatch` — the OpenAPI's own 409 "a Wise batch
   * group already exists for this PaymentBatch" case is handled by simply
   * returning the existing row rather than erroring, matching design
   * §14.4's resumability requirement. */
  async getOrCreateForPaymentBatch(
    paymentBatchId: string,
    batchName: string,
    sourceCurrency: string
  ): Promise<WiseBatchGroup> {
    const existing = await this.prisma.wiseBatchGroup.findUnique({
      where: { paymentBatchId },
    });
    if (existing) return existing;

    const response =
      await this.wiseApiClient.request<WiseBatchGroupCreateResponse>(
        `/v3/profiles/${this.wiseConfig.profileId}/batch-groups`,
        { method: 'POST', body: { sourceCurrency, name: batchName } }
      );

    return this.prisma.wiseBatchGroup.create({
      data: {
        paymentBatchId,
        wiseBatchGroupId: response.id,
        wiseProfileId: this.wiseConfig.profileId,
        wiseVersion: response.version,
        wiseName: batchName,
        sourceCurrency,
        status: 'NEW',
      },
    });
  }

  async recordTransferAdded(id: string, sourceValue: number): Promise<void> {
    await this.prisma.wiseBatchGroup.update({
      where: { id },
      data: {
        transferCount: { increment: 1 },
        totalSourceAmount: { increment: sourceValue },
      },
    });
  }

  /** `NEW → COMPLETED` at Wise; local status becomes
   * `AWAITING_MANUAL_FUNDING` under `WISE_FUNDING_MODE=MANUAL` (design §6.2
   * step 4/5). Idempotent — returns the stored `payInDetails` unchanged if
   * already past `NEW`. */
  async completeBatch(
    batchGroup: WiseBatchGroup,
    fundingMode: FundingMode
  ): Promise<{ batchGroup: WiseBatchGroup; payInDetails: PayInInstruction[] }> {
    if (batchGroup.status !== 'NEW') {
      return {
        batchGroup,
        payInDetails:
          (batchGroup.payInDetails as unknown as PayInInstruction[]) ?? [],
      };
    }

    const response =
      await this.wiseApiClient.request<WiseBatchGroupPatchResponse>(
        `/v3/profiles/${this.wiseConfig.profileId}/batch-groups/${batchGroup.wiseBatchGroupId}`,
        {
          method: 'PATCH',
          body: { status: 'COMPLETED', version: batchGroup.wiseVersion },
        }
      );

    const payInDetails = response.payInDetails ?? [];

    const updated = await this.prisma.wiseBatchGroup.update({
      where: { id: batchGroup.id },
      data: {
        status:
          fundingMode === 'MANUAL' ? 'AWAITING_MANUAL_FUNDING' : 'COMPLETED',
        wiseVersion: response.version,
        payInDetails: payInDetails as unknown as Prisma.InputJsonValue,
        completedAt: new Date(),
      },
    });

    return { batchGroup: updated, payInDetails };
  }

  /** Idempotent human-funding assertion (OpenAPI `mark-funded`). Never
   * touches `Commission`/`AffiliateProfile` — see file header. */
  async markFunded(
    id: string,
    evidence: MarkFundedInput
  ): Promise<WiseBatchGroup> {
    const batchGroup = await this.prisma.wiseBatchGroup.findUniqueOrThrow({
      where: { id },
    });
    if (batchGroup.status === 'FUNDED') return batchGroup;
    if (CANCELLATION_STATUSES.includes(batchGroup.status)) {
      throw new ConflictException({
        error: 'A cancelled Wise batch group cannot be marked funded',
        code: 'WISE_BATCH_CANCELLED',
      });
    }

    return this.prisma.wiseBatchGroup.update({
      where: { id, status: { notIn: CANCELLATION_STATUSES } },
      data: {
        status: 'FUNDED',
        fundingSource: 'MANUAL_ADMIN',
        fundedAt: evidence.fundedAt,
        fundedByUserId: evidence.fundedByUserId,
        fundingEvidence: {
          bankReference: evidence.bankReference ?? null,
          note: evidence.note ?? null,
        } as unknown as Prisma.InputJsonValue,
      },
    });
  }

  /**
   * Only valid before funding (OpenAPI `cancel` description). Safe to call
   * again: a cancellation Wise had not finished is re-checked, not re-sent.
   */
  async cancelBatch(id: string): Promise<WiseBatchGroup> {
    const batchGroup = await this.prisma.wiseBatchGroup.findUniqueOrThrow({
      where: { id },
    });
    if (batchGroup.status === 'CANCELLED') return batchGroup;
    if (CANCELLATION_STATUSES.includes(batchGroup.status)) {
      return this.confirmCancellation(batchGroup);
    }
    if (batchGroup.status === 'FUNDED') {
      throw notCancellable('A funded Wise batch group cannot be cancelled');
    }
    const transfers = await this.prisma.wiseTransfer.findMany({
      where: { wiseBatchGroupId: id },
    });
    if (transfers.some(hasMoved)) {
      throw notCancellable(
        'A transfer of this batch is already moving at Wise'
      );
    }

    // Wise's version moves as transfers are added: read it, do not guess.
    let wiseGroup = await this.fetchWiseGroup(batchGroup);
    if (!(CANCELLATION_STATUSES as string[]).includes(wiseGroup.status)) {
      wiseGroup = await this.wiseApiClient.request<WiseBatchGroupPatchResponse>(
        this.wiseGroupPath(batchGroup),
        {
          method: 'PATCH',
          body: { status: 'CANCELLED', version: wiseGroup.version },
        }
      );
    }
    return this.recordCancellation(batchGroup, wiseGroup);
  }

  /** Asks Wise how far a cancellation has got; releases once it is done. */
  async confirmCancellation(
    batchGroup: WiseBatchGroup
  ): Promise<WiseBatchGroup> {
    return this.recordCancellation(
      batchGroup,
      await this.fetchWiseGroup(batchGroup)
    );
  }

  private wiseGroupPath(batchGroup: WiseBatchGroup): string {
    return `/v3/profiles/${this.wiseConfig.profileId}/batch-groups/${batchGroup.wiseBatchGroupId}`;
  }

  private fetchWiseGroup(
    batchGroup: WiseBatchGroup
  ): Promise<WiseBatchGroupPatchResponse> {
    return this.wiseApiClient.request<WiseBatchGroupPatchResponse>(
      this.wiseGroupPath(batchGroup)
    );
  }

  private async recordCancellation(
    batchGroup: WiseBatchGroup,
    wiseGroup: WiseBatchGroupPatchResponse
  ): Promise<WiseBatchGroup> {
    const data = {
      wiseVersion: wiseGroup.version,
      cancelledAt: batchGroup.cancelledAt ?? new Date(),
    };
    if (wiseGroup.status !== 'CANCELLED') {
      return this.prisma.wiseBatchGroup.update({
        where: { id: batchGroup.id },
        data: {
          ...data,
          status:
            wiseGroup.status === 'PROCESSING_CANCEL'
              ? 'PROCESSING_CANCEL'
              : 'MARKED_FOR_CANCELLATION',
        },
      });
    }

    return this.prisma.$transaction(async (tx) => {
      await this.releasePayments(tx, batchGroup);
      return tx.wiseBatchGroup.update({
        where: { id: batchGroup.id },
        data: { ...data, status: 'CANCELLED' },
      });
    });
  }

  /**
   * Frees the commissions of a group Wise has cancelled. The rows stay, with
   * their `WiseTransfer`, so a later Wise event still finds them.
   */
  private async releasePayments(
    tx: Prisma.TransactionClient,
    batchGroup: WiseBatchGroup
  ): Promise<void> {
    const transfers = await tx.wiseTransfer.findMany({
      where: { wiseBatchGroupId: batchGroup.id },
    });
    const moved = new Set(
      transfers.filter(hasMoved).map((t) => t.disbursementTransactionId)
    );
    const rows = await tx.disbursementTransaction.findMany({
      where: {
        batchId: batchGroup.paymentBatchId,
        commissionId: { not: null },
        status: { not: 'COMPLETED' },
      },
    });
    const releasable = rows.filter((row) => !moved.has(row.id));

    for (const row of releasable) {
      await tx.disbursementTransaction.updateMany({
        where: { id: row.id, commissionId: row.commissionId },
        data: {
          commissionId: null,
          releasedCommissionId: row.commissionId,
          status: 'CANCELLED',
          errorMessage: 'Wise batch cancelled',
        },
      });
    }

    if (releasable.length === rows.length && moved.size === 0) {
      await tx.paymentBatch.update({
        where: { id: batchGroup.paymentBatchId },
        data: {
          status: 'CANCELLED',
          failedAt: new Date(),
          errorMessage: 'Wise batch cancelled',
        },
      });
    }

    await tx.disbursementAuditLog.create({
      data: {
        batchId: batchGroup.paymentBatchId,
        action: 'batch.cancelled_released',
        status: moved.size === 0 ? 'INFO' : 'WARNING',
        details: {
          wiseBatchGroupId: batchGroup.wiseBatchGroupId,
          commissionIds: releasable.map((row) => row.commissionId),
          heldBackTransactionIds: [...moved],
        },
      },
    });
  }
}
