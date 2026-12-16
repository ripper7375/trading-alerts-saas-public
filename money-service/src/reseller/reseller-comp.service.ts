/**
 * The complimentary Creator PRO plan (`Subscription.billingProvider = 'RESELLER_COMP'`) of a
 * reseller partner: revoke it when its contract ends, or re-point it to a renewal contract
 * (design 5.3.A step 4 and 5.3.D, B-10).
 *
 * Both helpers run INSIDE the caller's transaction and are conditional (`updateMany` keyed on the
 * provider, the contract id and `ACTIVE`): a creator who has since taken a paid Stripe plan, or
 * whose comp row already moved on, is left alone. The tier drops to FREE only when exactly one
 * comp row was cancelled, so a paid subscription is never downgraded by a contract ending.
 */

import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { OutboxService } from '../outbox/outbox.service';

import { RESELLER_COMP_PROVIDER } from './reseller.constants';

export interface RevokeCompInput {
  /** `ResellerProfile.userId` (the creator's account). */
  userId: string;
  /** The contract whose id the comp row carries in `prepaidReference`. */
  contractId: string;
  /** Outbox `payload.reason`: why the PRO plan ended. */
  reason: string;
}

export interface RepointCompInput {
  userId: string;
  fromContractId: string;
  toContractId: string;
  /** The renewal contract's `endDate`: the comp plan's new `expiresAt`. */
  toEndDate: Date;
}

@Injectable()
export class ResellerCompService {
  constructor(private readonly outbox: OutboxService) {}

  /**
   * Cancels the creator's comp plan for `contractId` and drops the tier to FREE, stamping
   * `compProRevokedAt` on the contract and queueing `TIER_DOWNGRADED` in the same transaction.
   * Returns true only when exactly one comp row was cancelled.
   */
  async revokeInTransaction(
    tx: Prisma.TransactionClient,
    input: RevokeCompInput,
    now: Date
  ): Promise<boolean> {
    const comp = await tx.subscription.findFirst({
      where: {
        userId: input.userId,
        billingProvider: RESELLER_COMP_PROVIDER,
        prepaidReference: input.contractId,
        status: 'ACTIVE',
      },
      select: { id: true },
    });
    if (!comp) return false;

    const revoked = await tx.subscription.updateMany({
      where: {
        id: comp.id,
        userId: input.userId,
        billingProvider: RESELLER_COMP_PROVIDER,
        prepaidReference: input.contractId,
        status: 'ACTIVE',
      },
      data: { status: 'CANCELED' },
    });
    if (revoked.count !== 1) return false;

    await tx.user.update({
      where: { id: input.userId },
      data: { tier: 'FREE' },
    });
    await tx.resellerContract.update({
      where: { id: input.contractId },
      data: { compProRevokedAt: now },
    });
    await this.outbox.recordInTransaction(tx, {
      aggregateType: 'User',
      aggregateId: input.userId,
      eventType: 'TIER_DOWNGRADED',
      payload: {
        tier: 'FREE',
        subscriptionId: comp.id,
        reason: input.reason,
      },
    });
    return true;
  }

  /**
   * Moves the comp plan from the ending contract to its renewal without a gap (no revoke, no
   * outbox event: the creator stays PRO). Returns true when exactly one comp row moved.
   */
  async repointInTransaction(
    tx: Prisma.TransactionClient,
    input: RepointCompInput
  ): Promise<boolean> {
    const moved = await tx.subscription.updateMany({
      where: {
        userId: input.userId,
        billingProvider: RESELLER_COMP_PROVIDER,
        prepaidReference: input.fromContractId,
        status: 'ACTIVE',
      },
      data: {
        prepaidReference: input.toContractId,
        expiresAt: input.toEndDate,
      },
    });
    return moved.count === 1;
  }
}
