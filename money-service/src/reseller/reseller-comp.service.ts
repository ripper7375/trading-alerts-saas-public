/**
 * The complimentary Creator PRO plan (`Subscription.billingProvider = 'RESELLER_COMP'`) of a
 * reseller partner: revoke it when its contract ends, re-point it to a renewal contract, or give it
 * back when a renewal starts after it had ended (design 5.3.A step 4 and 5.3.D, B-10).
 *
 * Every helper runs INSIDE the caller's transaction. Revoke and re-point are conditional
 * (`updateMany` keyed on the provider, the contract id and `ACTIVE`): a creator who has since taken
 * a paid Stripe plan, or whose comp row already moved on, is left alone. The tier drops to FREE only when exactly one
 * comp row was cancelled, so a paid subscription is never downgraded by a contract ending.
 */

import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { OutboxService } from '../outbox/outbox.service';
import { clearedPrepaidFields } from '../stripe/prepaid';

import { RESELLER_COMP_PROVIDER } from './reseller.constants';

export interface RevokeCompInput {
  /** `ResellerProfile.userId` (the creator's account). */
  userId: string;
  /** The contract whose id the comp row carries in `prepaidReference`. */
  contractId: string;
  /** Outbox `payload.reason`: why the PRO plan ended. */
  reason: string;
}

export interface GrantCompInput {
  userId: string;
  /** The contract that starts now: the comp row's `prepaidReference`. */
  contractId: string;
  /** Its `endDate`: the comp plan's `expiresAt`. */
  endDate: Date;
}

const LIVE_STRIPE_STATUSES = ['ACTIVE', 'TRIALING', 'PAST_DUE', 'UNPAID'];

/** A plan of the creator's own, which the comp plan must not replace (lib/reseller/contract-ops). */
function hasLivePlanOfTheirOwn(
  row: {
    stripeSubscriptionId: string | null;
    status: string;
    expiresAt: Date | null;
    billingProvider: string | null;
  },
  now: Date
): boolean {
  const unexpired =
    row.expiresAt !== null && row.expiresAt.getTime() > now.getTime();
  if (row.stripeSubscriptionId !== null) {
    if (LIVE_STRIPE_STATUSES.includes(row.status) || unexpired) return true;
  }
  return (
    row.billingProvider !== null &&
    row.billingProvider !== RESELLER_COMP_PROVIDER &&
    row.status === 'ACTIVE' &&
    unexpired
  );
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
   * Gives the creator the comp plan of a contract that starts after their earlier one had ended
   * (no outbox event, as at activation by an admin). Returns false, writing nothing, when they have
   * a live plan of their own.
   */
  async grantInTransaction(
    tx: Prisma.TransactionClient,
    input: GrantCompInput,
    now: Date
  ): Promise<boolean> {
    const own = await tx.subscription.findUnique({
      where: { userId: input.userId },
      select: {
        stripeSubscriptionId: true,
        status: true,
        expiresAt: true,
        billingProvider: true,
      },
    });
    if (own && hasLivePlanOfTheirOwn(own, now)) return false;

    const plan = {
      ...clearedPrepaidFields(),
      billingProvider: RESELLER_COMP_PROVIDER,
      prepaidReference: input.contractId,
      planType: 'MONTHLY' as const,
      amountUsd: 0,
      status: 'ACTIVE' as const,
      expiresAt: input.endDate,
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
    await tx.subscription.upsert({
      where: { userId: input.userId },
      update: plan,
      create: { userId: input.userId, ...plan },
      select: { id: true },
    });
    await tx.user.update({
      where: { id: input.userId },
      data: { tier: 'PRO' },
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
