/**
 * Which approved View Bonus claims go into this month's Wise batch (addendum §3.4 B), and the
 * one transaction that creates the batch, its items and the claim links.
 *
 * Every gate is checked BEFORE a claim is linked, so a held or rolled-over claim stays
 * `payoutItemId = null` and is picked up again next month with no other work:
 *   0. the reseller's profile is ACTIVE;
 *   1. tax document VERIFIED or NOT_REQUIRED;
 *   2. an ACTIVE Wise recipient, not inside the 72-hour hold after a change;
 *   3. no earlier transfer still `bounced_back` (its money is neither delivered nor refunded);
 *   4. the total reaches the contract's `bonusMinPayoutUsd`, unless the Final-Payout Sweep applies.
 *
 * money_svc cannot read ResellerVideoSubmission, so "every claim window has closed" is judged from
 * the contract: a video is published inside the term (publishedAt <= endDate), so no window closes
 * after endDate + window + grace, and no reject grace after the last rejection + 7 days. That is a
 * later or equal moment than the per-video answer: the sweep is never early.
 */

import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

import { logger } from '../../common/logger.util';
import { isOnPayoutHold } from '../../disbursement/payout-details-hold';
import { PrismaService } from '../../prisma/prisma.service';
import { centsToDecimalString, toCents } from '../reseller-admin.service';
import {
  BONUS_CLAIM_STATUS,
  CONTRACT_STATUS,
  RESELLER_TX_OPTIONS,
  SYSTEM_CRON_ACTOR,
  TAX_DOC_PAYABLE,
} from '../reseller.constants';
import { isResellerActive } from '../reseller-hold';

import { payoutPeriodFor } from './payout-period';
import {
  MONTHLY_PAYOUT_TERMS,
  PAYOUT_AUDIT_ACTION,
  PAYOUT_BATCH_STATUS,
  PAYOUT_HELD_REASON,
  PAYOUT_ITEM_STATUS,
  type PayoutHeldReason,
  WISE_BOUNCED_STATE,
  WISE_PAYOUT_METHOD,
} from './reseller-wise.constants';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Decision D14: a rejected claim may be filed again for this long after the rejection. */
const REJECT_GRACE_DAYS = 7;

export interface PlannedPayout {
  resellerId: string;
  userId: string;
  recipientId: string;
  amountCents: number;
  claimIds: string[];
  /** The minimum was waived because the reseller's contracts are over. */
  finalSweep: boolean;
}

export interface HeldPayout {
  resellerId: string;
  userId: string;
  reason: PayoutHeldReason;
  amountCents: number;
  claimCount: number;
}

export interface PayoutPlan {
  cutoff: Date;
  periodKey: string;
  payouts: PlannedPayout[];
  held: HeldPayout[];
}

export type CreatePayoutBatchResult =
  | {
      outcome: 'created';
      batchId: string;
      periodKey: string;
      items: number;
      totalUsd: string;
      held: HeldPayout[];
    }
  | { outcome: 'exists'; batchId: string; periodKey: string }
  | { outcome: 'empty'; periodKey: string; held: HeldPayout[] };

type Db = PrismaService | Prisma.TransactionClient;

function isDuplicate(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'P2002';
}

@Injectable()
export class ResellerPayoutPlannerService {
  constructor(private readonly prisma: PrismaService) {}

  async plan(
    now: Date = new Date(),
    db: Db = this.prisma
  ): Promise<PayoutPlan> {
    const { cutoff, periodKey } = payoutPeriodFor(now);
    const claims = await db.resellerViewBonusClaim.findMany({
      where: {
        status: BONUS_CLAIM_STATUS.APPROVED,
        payoutItemId: null,
        reviewedAt: { lt: cutoff },
        contract: { bonusPayoutTerms: MONTHLY_PAYOUT_TERMS },
        reseller: { payoutMethod: WISE_PAYOUT_METHOD },
      },
      orderBy: { reviewedAt: 'asc' },
      select: {
        id: true,
        resellerId: true,
        calculatedBonusUsd: true,
        contract: { select: { bonusMinPayoutUsd: true } },
      },
    });

    const byReseller = new Map<
      string,
      { claimIds: string[]; cents: number; minCents: number }
    >();
    for (const claim of claims) {
      if (claim.calculatedBonusUsd === null) continue;
      const group = byReseller.get(claim.resellerId) ?? {
        claimIds: [],
        cents: 0,
        minCents: Number.MAX_SAFE_INTEGER,
      };
      group.claimIds.push(claim.id);
      group.cents += toCents(claim.calculatedBonusUsd);
      // the lowest floor among the contracts involved: in doubt, pay rather than hold
      group.minCents = Math.min(
        group.minCents,
        toCents(claim.contract.bonusMinPayoutUsd)
      );
      byReseller.set(claim.resellerId, group);
    }

    const plan: PayoutPlan = { cutoff, periodKey, payouts: [], held: [] };

    for (const [resellerId, group] of byReseller) {
      if (group.cents <= 0) continue;
      const profile = await db.resellerProfile.findUnique({
        where: { id: resellerId },
        select: { userId: true, status: true, taxDocStatus: true },
      });
      if (!profile) continue;

      const hold = (reason: PayoutHeldReason): void => {
        plan.held.push({
          resellerId,
          userId: profile.userId,
          reason,
          amountCents: group.cents,
          claimCount: group.claimIds.length,
        });
      };

      if (!isResellerActive(profile.status)) {
        hold(PAYOUT_HELD_REASON.NOT_ACTIVE);
        continue;
      }
      if (
        !(TAX_DOC_PAYABLE as readonly string[]).includes(profile.taxDocStatus)
      ) {
        hold(PAYOUT_HELD_REASON.TAX_DOC);
        continue;
      }
      const recipient = await db.resellerWiseRecipient.findUnique({
        where: { resellerId },
        select: {
          id: true,
          status: true,
          wiseRecipientId: true,
          detailsChangedAt: true,
        },
      });
      if (
        !recipient ||
        recipient.status !== 'ACTIVE' ||
        !recipient.wiseRecipientId
      ) {
        hold(PAYOUT_HELD_REASON.NO_RECIPIENT);
        continue;
      }
      if (isOnPayoutHold(recipient.detailsChangedAt, now)) {
        hold(PAYOUT_HELD_REASON.BANK_CHANGE_72H);
        continue;
      }
      const bounced = await db.resellerWiseTransfer.findFirst({
        where: {
          currentState: WISE_BOUNCED_STATE,
          payoutItem: { resellerId },
        },
        select: { id: true },
      });
      if (bounced) {
        hold(PAYOUT_HELD_REASON.BOUNCE_UNRESOLVED);
        continue;
      }

      let finalSweep = false;
      if (group.cents < group.minCents) {
        finalSweep = await this.isFinalPayoutDue(resellerId, now, db);
        if (!finalSweep) {
          hold(PAYOUT_HELD_REASON.BELOW_MIN);
          continue;
        }
      }

      plan.payouts.push({
        resellerId,
        userId: profile.userId,
        recipientId: recipient.id,
        amountCents: group.cents,
        claimIds: group.claimIds,
        finalSweep,
      });
    }
    return plan;
  }

  /**
   * Decision D18: the reseller's contracts are over (EXPIRED / TERMINATED_CONVENIENCE, no ACTIVE
   * contract and no renewal that can still start) and no claim or reject window can still be open.
   */
  async isFinalPayoutDue(
    resellerId: string,
    now: Date,
    db: Db = this.prisma
  ): Promise<boolean> {
    const contracts = await db.resellerContract.findMany({
      where: {
        resellerId,
        status: {
          in: [
            CONTRACT_STATUS.ACTIVE,
            CONTRACT_STATUS.SCHEDULED,
            CONTRACT_STATUS.EXPIRED,
            CONTRACT_STATUS.TERMINATED_CONVENIENCE,
            CONTRACT_STATUS.TERMINATED_BREACH,
          ],
        },
      },
      select: {
        status: true,
        endDate: true,
        viewBonusWindowDays: true,
        viewBonusGraceDays: true,
        bonusPayoutTerms: true,
      },
    });
    if (
      contracts.some(
        (c) =>
          c.status === CONTRACT_STATUS.ACTIVE ||
          // a renewal whose term lapsed while its reseller was on hold never starts
          (c.status === CONTRACT_STATUS.SCHEDULED &&
            c.endDate.getTime() > now.getTime())
      )
    ) {
      return false;
    }
    // a SCHEDULED renewal left here never ran, so no claim window can come from it
    const monthly = contracts.filter(
      (c) =>
        c.status !== CONTRACT_STATUS.SCHEDULED &&
        c.bonusPayoutTerms === MONTHLY_PAYOUT_TERMS
    );
    const ended = monthly.some(
      (c) =>
        c.status === CONTRACT_STATUS.EXPIRED ||
        c.status === CONTRACT_STATUS.TERMINATED_CONVENIENCE
    );
    if (!ended) return false;
    for (const contract of monthly) {
      // no grace = no claim deadline: the window never closes, so never sweep
      if (contract.viewBonusGraceDays === null) return false;
      const closesBy =
        contract.endDate.getTime() +
        (contract.viewBonusWindowDays + contract.viewBonusGraceDays) * DAY_MS;
      if (now.getTime() <= closesBy) return false;
    }
    const rejected = await db.resellerViewBonusClaim.findFirst({
      where: {
        resellerId,
        status: BONUS_CLAIM_STATUS.REJECTED,
        reviewedAt: { not: null },
        contract: { bonusPayoutTerms: MONTHLY_PAYOUT_TERMS },
      },
      orderBy: { reviewedAt: 'desc' },
      select: { reviewedAt: true },
    });
    return !(
      rejected?.reviewedAt &&
      now.getTime() <=
        rejected.reviewedAt.getTime() + REJECT_GRACE_DAYS * DAY_MS
    );
  }

  /**
   * One batch per month: (method, periodKey) is unique in the database, so a second run (or a
   * second instance while Redis is down) finds or collides with the first and creates nothing.
   */
  async createBatch(input: {
    now?: Date;
    createdBy?: string;
  }): Promise<CreatePayoutBatchResult> {
    const now = input.now ?? new Date();
    const createdBy = input.createdBy ?? SYSTEM_CRON_ACTOR;
    const { periodKey } = payoutPeriodFor(now);

    const existing = await this.findBatch(periodKey);
    if (existing) {
      return { outcome: 'exists', batchId: existing.id, periodKey };
    }

    let plan: PayoutPlan;
    let created: { id: string; totalCents: number } | null;
    try {
      ({ plan, created } = await this.prisma.$transaction(async (tx) => {
        const planned = await this.plan(now, tx);
        if (planned.payouts.length === 0) {
          return { plan: planned, created: null };
        }
        const totalCents = planned.payouts.reduce(
          (sum, p) => sum + p.amountCents,
          0
        );
        const batch = await tx.resellerPayoutBatch.create({
          data: {
            batchNumber: `RSL-${WISE_PAYOUT_METHOD}-${periodKey}`,
            periodKey,
            method: WISE_PAYOUT_METHOD,
            status: PAYOUT_BATCH_STATUS.DRAFT,
            totalUsd: centsToDecimalString(totalCents),
            itemCount: planned.payouts.length,
            createdBy,
          },
        });
        for (const payout of planned.payouts) {
          const item = await tx.resellerPayoutItem.create({
            data: {
              batchId: batch.id,
              resellerId: payout.resellerId,
              resellerWiseRecipientId: payout.recipientId,
              payoutMethod: WISE_PAYOUT_METHOD,
              amountUsd: centsToDecimalString(payout.amountCents),
              claimIds: payout.claimIds,
              status: PAYOUT_ITEM_STATUS.PENDING,
            },
          });
          // conditional on still unlinked and APPROVED: a manual payment or rejection that won the
          // race rolls the whole batch back, and the next run plans without that claim
          const linked = await tx.resellerViewBonusClaim.updateMany({
            where: {
              id: { in: payout.claimIds },
              status: BONUS_CLAIM_STATUS.APPROVED,
              payoutItemId: null,
            },
            data: { payoutItemId: item.id },
          });
          if (linked.count !== payout.claimIds.length) {
            throw new Error('A claim changed while the payout batch was built');
          }
          await tx.resellerAuditLog.create({
            data: {
              resellerId: payout.resellerId,
              actorId: createdBy,
              actorRole:
                createdBy === SYSTEM_CRON_ACTOR ? 'SYSTEM_CRON' : 'ADMIN',
              action: PAYOUT_AUDIT_ACTION.BATCHED,
              entityType: 'ResellerPayoutItem',
              entityId: item.id,
              metadata: {
                periodKey,
                amountUsd: centsToDecimalString(payout.amountCents),
                claimCount: payout.claimIds.length,
                finalSweep: payout.finalSweep,
              },
            },
          });
        }
        return { plan: planned, created: { id: batch.id, totalCents } };
      }, RESELLER_TX_OPTIONS));
    } catch (error) {
      if (isDuplicate(error)) {
        const winner = await this.findBatch(periodKey);
        if (winner) {
          return { outcome: 'exists', batchId: winner.id, periodKey };
        }
      }
      throw error;
    }

    await this.recordHeld(plan);
    if (!created) {
      return { outcome: 'empty', periodKey, held: plan.held };
    }
    return {
      outcome: 'created',
      batchId: created.id,
      periodKey,
      items: plan.payouts.length,
      totalUsd: centsToDecimalString(created.totalCents),
      held: plan.held,
    };
  }

  private findBatch(periodKey: string): Promise<{ id: string } | null> {
    return this.prisma.resellerPayoutBatch.findUnique({
      where: {
        method_periodKey: { method: WISE_PAYOUT_METHOD, periodKey },
      },
      select: { id: true },
    });
  }

  /**
   * One audit row per held reseller, month and reason (the `ReminderSend` unique key dedupes a
   * rerun). Best effort: a failure here never undoes a created batch.
   */
  private async recordHeld(plan: PayoutPlan): Promise<void> {
    for (const held of plan.held) {
      try {
        await this.prisma.$transaction(async (tx) => {
          await tx.reminderSend.create({
            data: {
              userId: held.userId,
              kind: `RESELLER_PAYOUT_${held.reason}`,
              periodEndsAt: plan.cutoff,
            },
          });
          await tx.resellerAuditLog.create({
            data: {
              resellerId: held.resellerId,
              actorId: SYSTEM_CRON_ACTOR,
              actorRole: 'SYSTEM_CRON',
              action: PAYOUT_AUDIT_ACTION.HELD,
              entityType: 'ResellerProfile',
              entityId: held.resellerId,
              metadata: {
                reason: held.reason,
                periodKey: plan.periodKey,
                amountUsd: centsToDecimalString(held.amountCents),
                claimCount: held.claimCount,
              },
            },
          });
        }, RESELLER_TX_OPTIONS);
      } catch (error) {
        if (isDuplicate(error)) continue;
        logger.error('[reseller-payout] could not record a held payout', {
          resellerId: held.resellerId,
          reason: held.reason,
          error: error instanceof Error ? error.message : 'unknown',
        });
      }
    }
  }
}
