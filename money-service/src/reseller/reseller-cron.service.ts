/**
 * Reseller contract crons (Milestone 3, design 5.3.D, H-05, H-10, B-10, B-11).
 *
 *  - `expire-reseller-contracts` (00:30 UTC): finalizes ACTIVE contracts whose `endDate` has
 *    passed (EXPIRED) or whose 7-day convenience notice has run out (TERMINATED_CONVENIENCE);
 *    revokes the unfunded PENDING_PAYMENT stock; hands over to a SCHEDULED renewal that is due
 *    (re-pointing the creator's comp PRO plan without a gap) or, with no renewal, revokes the
 *    comp plan conditionally; and starts the 7-day notice for a contract whose owner deleted
 *    their account (H-10).
 *  - `expire-pending-reseller-codes` (00:45 UTC): reclaims stale, never-funded PENDING_PAYMENT
 *    codes past `pendingExpiresAt`. A funded ACTIVE code never expires (Clause 4.2).
 *
 *  - `reseller-sla-alerts` (08:00 UTC, Milestone 4): flags three SLA breaches to the operator through
 *    a `ReminderSend` dedupe row plus a `ResellerAuditLog` `SLA_ALERT_TRIGGERED` row (no outbox
 *    event: operation-service handles no reseller alert type): unpaid codes past the remittance SLA,
 *    APPROVED View Bonus claims due within 2 business days or overdue, ACTIVE contracts ending in
 *    7 days or less with no renewal scheduled. View Bonus v2 M4, while
 *    `RESELLER_WISE_PAYOUT_ENABLED` is on: a monthly payout batch not funded as its 10th nears, and
 *    Wise transfers with active issues or no progress for 72 hours after funding.
 *  - `create-reseller-bonus-payout-batch` (5th, 02:00 UTC, View Bonus v2 M4): the monthly Wise
 *    batch (ResellerPayoutPlannerService), skipped while the feature is off or payouts are paused.
 *
 * Each contract and each code chunk is its own transaction, so one bad row never blocks the rest
 * and a failure rolls back only itself. Every figure comes from a stamped column, never a constant.
 */

import { Injectable } from '@nestjs/common';

import { logger } from '../common/logger.util';
import { DisbursementSettingsService } from '../disbursement/disbursement-settings.service';
import { PrismaService } from '../prisma/prisma.service';

import { addBusinessDaysUtc } from './business-days';
import { ResellerCompService } from './reseller-comp.service';
import type { CreatePayoutBatchResult } from './wise-payout/reseller-payout-planner.service';
import {
  BONUS_CLAIM_STATUS,
  CODE_STATUS,
  CONTRACT_STATUS,
  CONVENIENCE_NOTICE_DAYS,
  RESELLER_AUDIT_ACTION,
  RESELLER_TX_OPTIONS,
  SETTLEMENT_STATUS,
  SLA_ALERT_KIND,
  SLA_BATCH_LEAD_DAYS,
  SLA_BONUS_LEAD_BUSINESS_DAYS,
  SLA_CONTRACT_EXPIRY_DAYS,
  SLA_WISE_STUCK_HOURS,
  SYSTEM_CRON_ACTOR,
} from './reseller.constants';
import { isResellerActive, RESELLER_PROFILE_ACTIVE } from './reseller-hold';
import { payoutDeadlineForPeriod } from './wise-payout/payout-period';
import { ResellerPayoutPlannerService } from './wise-payout/reseller-payout-planner.service';
import {
  PAYOUT_BATCH_STATUS,
  PAYOUT_ITEM_STATUS,
  isResellerWisePayoutEnabled,
} from './wise-payout/reseller-wise.constants';

const CONTRACT_BATCH = 200;
const CODE_CHUNK = 500;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface ExpireResellerContractsResult {
  processed: number;
  expired: number;
  terminatedConvenience: number;
  renewalsActivated: number;
  compRevoked: number;
  pendingCodesRevoked: number;
  deletedOwnerNoticesServed: number;
  errors: string[];
}

export interface ExpirePendingResellerCodesResult {
  expired: number;
  contracts: number;
  errors: string[];
}

export interface ResellerSlaAlertsResult {
  remittanceAlerts: number;
  bonusDueSoonAlerts: number;
  bonusOverdueAlerts: number;
  contractExpiryAlerts: number;
  payoutBatchAlerts: number;
  wiseTransferAlerts: number;
  alreadyAlerted: number;
  errors: string[];
}

export type CreateResellerPayoutBatchResult =
  | { outcome: 'disabled' | 'paused' }
  | CreatePayoutBatchResult;

/** Rows one run examines per check; the rest is taken the next day (alerts are idempotent). */
const SLA_SCAN_LIMIT = 500;

function isDuplicate(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'P2002';
}

@Injectable()
export class ResellerCronService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly comp: ResellerCompService
  ) {}

  async expireResellerContracts(
    now: Date = new Date()
  ): Promise<ExpireResellerContractsResult> {
    const result: ExpireResellerContractsResult = {
      processed: 0,
      expired: 0,
      terminatedConvenience: 0,
      renewalsActivated: 0,
      compRevoked: 0,
      pendingCodesRevoked: 0,
      deletedOwnerNoticesServed: 0,
      errors: [],
    };

    const due = await this.prisma.resellerContract.findMany({
      where: {
        status: CONTRACT_STATUS.ACTIVE,
        OR: [
          { endDate: { lte: now } },
          { terminationEffectiveAt: { lte: now } },
        ],
      },
      orderBy: { endDate: 'asc' },
      take: CONTRACT_BATCH,
      select: {
        id: true,
        resellerId: true,
        endDate: true,
        terminationEffectiveAt: true,
        reseller: { select: { userId: true } },
      },
    });

    for (const contract of due) {
      result.processed += 1;
      try {
        // The earlier of the two ends the contract; a notice that ran out first is a convenience
        // termination, otherwise it simply reached its end date.
        const convenience =
          contract.terminationEffectiveAt !== null &&
          contract.terminationEffectiveAt.getTime() <= now.getTime() &&
          contract.terminationEffectiveAt.getTime() <=
            contract.endDate.getTime();
        const finalStatus = convenience
          ? CONTRACT_STATUS.TERMINATED_CONVENIENCE
          : CONTRACT_STATUS.EXPIRED;

        const outcome = await this.prisma.$transaction(async (tx) => {
          const moved = await tx.resellerContract.updateMany({
            where: { id: contract.id, status: CONTRACT_STATUS.ACTIVE },
            data: {
              status: finalStatus,
              ...(convenience
                ? { terminatedAt: now, terminatedBy: SYSTEM_CRON_ACTOR }
                : {}),
            },
          });
          if (moved.count !== 1) return null; // someone else got there first

          const revoked = await tx.resellerCode.updateMany({
            where: {
              contractId: contract.id,
              status: CODE_STATUS.PENDING_PAYMENT,
            },
            data: {
              status: CODE_STATUS.REVOKED,
              revokedAt: now,
              revokedBy: SYSTEM_CRON_ACTOR,
              revokeReason: `CONTRACT_${finalStatus}`,
            },
          });
          // A remittance that can no longer unlock anything is parked for an admin.
          await tx.resellerSettlement.updateMany({
            where: {
              contractId: contract.id,
              status: SETTLEMENT_STATUS.PENDING_VERIFICATION,
            },
            data: {
              status: SETTLEMENT_STATUS.NEEDS_REVIEW,
              needsReviewReason: `CONTRACT_${finalStatus}`,
            },
          });

          // A renewal that is due takes over; otherwise the comp plan ends with the contract.
          // A reseller on hold gets no new term: the renewal stays SCHEDULED until reactivation.
          const profile = await tx.resellerProfile.findUnique({
            where: { id: contract.resellerId },
            select: { status: true },
          });
          const successor = isResellerActive(profile?.status)
            ? await tx.resellerContract.findFirst({
                where: {
                  resellerId: contract.resellerId,
                  status: CONTRACT_STATUS.SCHEDULED,
                  startDate: { lte: now },
                  endDate: { gt: now },
                },
                orderBy: { startDate: 'asc' },
                select: { id: true, endDate: true },
              })
            : null;

          let renewalActivated = false;
          let compRevoked = false;
          if (successor) {
            const activated = await tx.resellerContract.updateMany({
              where: { id: successor.id, status: CONTRACT_STATUS.SCHEDULED },
              data: {
                status: CONTRACT_STATUS.ACTIVE,
                activatedAt: now,
                activatedBy: SYSTEM_CRON_ACTOR,
              },
            });
            renewalActivated = activated.count === 1;
            if (renewalActivated) {
              const moved = await this.comp.repointInTransaction(tx, {
                userId: contract.reseller.userId,
                fromContractId: contract.id,
                toContractId: successor.id,
                toEndDate: successor.endDate,
              });
              if (moved) {
                await tx.resellerContract.update({
                  where: { id: successor.id },
                  data: { compProGrantedAt: now },
                });
              }
            }
          }
          if (!renewalActivated) {
            compRevoked = await this.comp.revokeInTransaction(
              tx,
              {
                userId: contract.reseller.userId,
                contractId: contract.id,
                reason:
                  finalStatus === CONTRACT_STATUS.EXPIRED
                    ? 'RESELLER_CONTRACT_EXPIRED'
                    : 'RESELLER_CONTRACT_TERMINATED',
              },
              now
            );
          }

          await tx.resellerAuditLog.create({
            data: {
              resellerId: contract.resellerId,
              actorId: SYSTEM_CRON_ACTOR,
              actorRole: 'SYSTEM_CRON',
              action: convenience
                ? RESELLER_AUDIT_ACTION.CONTRACT_TERMINATED_CONVENIENCE
                : RESELLER_AUDIT_ACTION.CONTRACT_EXPIRED,
              entityType: 'ResellerContract',
              entityId: contract.id,
              metadata: {
                finalStatus,
                revokedPendingCodes: revoked.count,
                compRevoked,
                renewalContractId: renewalActivated ? successor?.id : null,
              },
            },
          });
          if (renewalActivated && successor) {
            await tx.resellerAuditLog.create({
              data: {
                resellerId: contract.resellerId,
                actorId: SYSTEM_CRON_ACTOR,
                actorRole: 'SYSTEM_CRON',
                action: RESELLER_AUDIT_ACTION.CONTRACT_RENEWAL_ACTIVATED,
                entityType: 'ResellerContract',
                entityId: successor.id,
                metadata: { replacedContractId: contract.id },
              },
            });
          }

          return {
            revokedPending: revoked.count,
            renewalActivated,
            compRevoked,
          };
        }, RESELLER_TX_OPTIONS);

        if (!outcome) continue;
        if (convenience) result.terminatedConvenience += 1;
        else result.expired += 1;
        result.pendingCodesRevoked += outcome.revokedPending;
        if (outcome.renewalActivated) result.renewalsActivated += 1;
        if (outcome.compRevoked) result.compRevoked += 1;
      } catch (error) {
        const message = error instanceof Error ? error.message : 'unknown';
        logger.error('[reseller-cron] contract could not be finalized', {
          contractId: contract.id,
          error: message,
        });
        result.errors.push(`${contract.id}: ${message}`);
      }
    }

    await this.serveNoticeForDeletedOwners(now, result);
    await this.activateWaitingRenewals(now, result);
    logger.info('[reseller-cron] expire-reseller-contracts done', {
      ...result,
      errors: result.errors.length,
    });
    return result;
  }

  /**
   * A renewal that fell due while its reseller was on hold is still SCHEDULED, and nothing above
   * will start it: its predecessor is already finished. Start it once the reseller is ACTIVE again,
   * unless its own term is over. The comp plan ended with the predecessor, so it is given back.
   */
  private async activateWaitingRenewals(
    now: Date,
    result: ExpireResellerContractsResult
  ): Promise<void> {
    try {
      const waiting = await this.prisma.resellerContract.findMany({
        where: {
          status: CONTRACT_STATUS.SCHEDULED,
          startDate: { lte: now },
          endDate: { gt: now },
          reseller: { status: RESELLER_PROFILE_ACTIVE },
        },
        orderBy: { startDate: 'asc' },
        take: CONTRACT_BATCH,
        select: {
          id: true,
          resellerId: true,
          endDate: true,
          renewedFromContractId: true,
          reseller: { select: { userId: true } },
        },
      });

      for (const contract of waiting) {
        try {
          if (await this.activateWaitingRenewal(contract, now)) {
            result.renewalsActivated += 1;
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : 'unknown';
          logger.error('[reseller-cron] renewal could not be started', {
            contractId: contract.id,
            error: message,
          });
          result.errors.push(`${contract.id}: ${message}`);
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'unknown';
      logger.error('[reseller-cron] waiting-renewal scan failed', {
        error: message,
      });
      result.errors.push(`waiting-renewal scan: ${message}`);
    }
  }

  private activateWaitingRenewal(
    contract: {
      id: string;
      resellerId: string;
      endDate: Date;
      renewedFromContractId: string | null;
      reseller: { userId: string };
    },
    now: Date
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const profile = await tx.resellerProfile.findUnique({
        where: { id: contract.resellerId },
        select: { status: true },
      });
      if (!isResellerActive(profile?.status)) return false;

      // only a renewal whose predecessor ran out in the normal way: never after a breach
      const predecessor = contract.renewedFromContractId
        ? await tx.resellerContract.findUnique({
            where: { id: contract.renewedFromContractId },
            select: { status: true },
          })
        : null;
      if (
        predecessor?.status !== CONTRACT_STATUS.EXPIRED &&
        predecessor?.status !== CONTRACT_STATUS.TERMINATED_CONVENIENCE
      ) {
        return false;
      }
      const running = await tx.resellerContract.count({
        where: {
          resellerId: contract.resellerId,
          status: CONTRACT_STATUS.ACTIVE,
        },
      });
      if (running > 0) return false;

      const moved = await tx.resellerContract.updateMany({
        where: { id: contract.id, status: CONTRACT_STATUS.SCHEDULED },
        data: {
          status: CONTRACT_STATUS.ACTIVE,
          activatedAt: now,
          activatedBy: SYSTEM_CRON_ACTOR,
        },
      });
      if (moved.count !== 1) return false;

      const granted = await this.comp.grantInTransaction(
        tx,
        {
          userId: contract.reseller.userId,
          contractId: contract.id,
          endDate: contract.endDate,
        },
        now
      );
      if (granted) {
        await tx.resellerContract.update({
          where: { id: contract.id },
          data: { compProGrantedAt: now },
        });
      }
      await tx.resellerAuditLog.create({
        data: {
          resellerId: contract.resellerId,
          actorId: SYSTEM_CRON_ACTOR,
          actorRole: 'SYSTEM_CRON',
          action: RESELLER_AUDIT_ACTION.CONTRACT_RENEWAL_ACTIVATED,
          entityType: 'ResellerContract',
          entityId: contract.id,
          metadata: {
            replacedContractId: contract.renewedFromContractId,
            startedLate: true,
            compGranted: granted,
          },
        },
      });
      return true;
    }, RESELLER_TX_OPTIONS);
  }

  /**
   * H-10: an ACTIVE contract whose owner soft-deleted their account (the deletion guard normally
   * refuses it, but an admin or a legal erasure can still do it). The database requires a 7-day
   * notice before TERMINATED_CONVENIENCE (ResellerContract_convenience_notice_chk), so the cron
   * serves that notice on the owner's behalf; the normal path above finalizes it 7 days later.
   */
  private async serveNoticeForDeletedOwners(
    now: Date,
    result: ExpireResellerContractsResult
  ): Promise<void> {
    try {
      const open = await this.prisma.resellerContract.findMany({
        where: {
          status: CONTRACT_STATUS.ACTIVE,
          terminationNoticeAt: null,
        },
        take: CONTRACT_BATCH * 2,
        select: {
          id: true,
          resellerId: true,
          reseller: { select: { userId: true } },
        },
      });
      if (open.length === 0) return;

      const deletedOwners = await this.prisma.user.findMany({
        where: {
          id: { in: open.map((c) => c.reseller.userId) },
          deletedAt: { not: null },
        },
        select: { id: true },
      });
      const deleted = new Set(deletedOwners.map((u) => u.id));

      for (const contract of open) {
        if (!deleted.has(contract.reseller.userId)) continue;
        try {
          const served = await this.prisma.$transaction(async (tx) => {
            const moved = await tx.resellerContract.updateMany({
              where: {
                id: contract.id,
                status: CONTRACT_STATUS.ACTIVE,
                terminationNoticeAt: null,
              },
              data: {
                terminationNoticeAt: now,
                terminationEffectiveAt: new Date(
                  now.getTime() + CONVENIENCE_NOTICE_DAYS * DAY_MS
                ),
                terminatingParty: 'RESELLER',
                terminationReason: 'ACCOUNT_DELETED',
              },
            });
            if (moved.count !== 1) return false;
            await tx.resellerAuditLog.create({
              data: {
                resellerId: contract.resellerId,
                actorId: SYSTEM_CRON_ACTOR,
                actorRole: 'SYSTEM_CRON',
                action:
                  RESELLER_AUDIT_ACTION.CONTRACT_NOTICE_SERVED_ACCOUNT_DELETED,
                entityType: 'ResellerContract',
                entityId: contract.id,
                metadata: { noticeDays: CONVENIENCE_NOTICE_DAYS },
              },
            });
            return true;
          }, RESELLER_TX_OPTIONS);
          if (served) result.deletedOwnerNoticesServed += 1;
        } catch (error) {
          result.errors.push(
            `${contract.id}: ${error instanceof Error ? error.message : 'unknown'}`
          );
        }
      }
    } catch (error) {
      result.errors.push(
        `deleted-owner scan: ${error instanceof Error ? error.message : 'unknown'}`
      );
    }
  }

  async expirePendingResellerCodes(
    now: Date = new Date()
  ): Promise<ExpirePendingResellerCodesResult> {
    const result: ExpirePendingResellerCodesResult = {
      expired: 0,
      contracts: 0,
      errors: [],
    };
    const contractsSeen = new Set<string>();

    // Loop in chunks until nothing stale is left (bounded so a runaway never spins).
    for (let round = 0; round < 100; round += 1) {
      // Never-funded stock only: a code bound to a settlement waiting for verification is in
      // flight (cash may already be on its way), so it is left for the confirm or the reject.
      const stale = await this.prisma.resellerCode.findMany({
        where: {
          status: CODE_STATUS.PENDING_PAYMENT,
          settlementId: null,
          pendingExpiresAt: { lte: now },
        },
        orderBy: { pendingExpiresAt: 'asc' },
        take: CODE_CHUNK,
        select: {
          id: true,
          resellerId: true,
          contractId: true,
          sequenceLabel: true,
        },
      });
      if (stale.length === 0) break;

      try {
        const expiredCount = await this.prisma.$transaction(async (tx) => {
          const moved = await tx.resellerCode.updateMany({
            where: {
              id: { in: stale.map((c) => c.id) },
              status: CODE_STATUS.PENDING_PAYMENT,
              settlementId: null,
              pendingExpiresAt: { lte: now },
            },
            data: { status: CODE_STATUS.EXPIRED, expiredAt: now },
          });

          // One audit row per contract, listing sequence labels only (never a plaintext code).
          const byContract = new Map<
            string,
            { resellerId: string; labels: string[] }
          >();
          for (const code of stale) {
            const entry = byContract.get(code.contractId) ?? {
              resellerId: code.resellerId,
              labels: [],
            };
            entry.labels.push(code.sequenceLabel);
            byContract.set(code.contractId, entry);
          }
          await tx.resellerAuditLog.createMany({
            data: [...byContract.entries()].map(([contractId, entry]) => ({
              resellerId: entry.resellerId,
              actorId: SYSTEM_CRON_ACTOR,
              actorRole: 'SYSTEM_CRON',
              action: RESELLER_AUDIT_ACTION.CODES_EXPIRED,
              entityType: 'ResellerContract',
              entityId: contractId,
              metadata: {
                count: entry.labels.length,
                sequenceLabels: entry.labels.slice(0, 50),
              },
            })),
          });
          for (const id of byContract.keys()) contractsSeen.add(id);
          return moved.count;
        }, RESELLER_TX_OPTIONS);
        result.expired += expiredCount;
        // A chunk that moved nothing would repeat forever: stop and report.
        if (expiredCount === 0) break;
      } catch (error) {
        const message = error instanceof Error ? error.message : 'unknown';
        logger.error('[reseller-cron] stale code chunk failed', {
          error: message,
        });
        result.errors.push(message);
        break;
      }
      if (stale.length < CODE_CHUNK) break;
    }

    result.contracts = contractsSeen.size;
    logger.info('[reseller-cron] expire-pending-reseller-codes done', {
      expired: result.expired,
      contracts: result.contracts,
      errors: result.errors.length,
    });
    return result;
  }

  /**
   * `reseller-sla-alerts` (design 5.3.D, Milestone 4). Each alert is one transaction holding the
   * dedupe row (`ReminderSend`, unique on user + kind + the deadline it is about) and the audit row
   * the operator reads in the reseller's Audit Trail; a retried or doubled run alerts nothing twice.
   * Every window comes from a stamped column (`remittanceSlaHours`, `payoutDueAt`, `endDate`).
   */
  async resellerSlaAlerts(
    now: Date = new Date()
  ): Promise<ResellerSlaAlertsResult> {
    const result: ResellerSlaAlertsResult = {
      remittanceAlerts: 0,
      bonusDueSoonAlerts: 0,
      bonusOverdueAlerts: 0,
      contractExpiryAlerts: 0,
      payoutBatchAlerts: 0,
      wiseTransferAlerts: 0,
      alreadyAlerted: 0,
      errors: [],
    };

    const alert = async (input: {
      userId: string;
      resellerId: string;
      kind: string;
      deadline: Date;
      entityType: string;
      entityId: string;
      metadata: Record<string, string | number | boolean | null>;
    }): Promise<boolean> => {
      try {
        await this.prisma.$transaction(async (tx) => {
          await tx.reminderSend.create({
            data: {
              userId: input.userId,
              kind: input.kind,
              periodEndsAt: input.deadline,
            },
          });
          await tx.resellerAuditLog.create({
            data: {
              resellerId: input.resellerId,
              actorId: SYSTEM_CRON_ACTOR,
              actorRole: 'SYSTEM_CRON',
              action: RESELLER_AUDIT_ACTION.SLA_ALERT_TRIGGERED,
              entityType: input.entityType,
              entityId: input.entityId,
              metadata: {
                kind: input.kind,
                deadline: input.deadline.toISOString(),
                ...input.metadata,
              },
            },
          });
        }, RESELLER_TX_OPTIONS);
        return true;
      } catch (error) {
        if (isDuplicate(error)) {
          result.alreadyAlerted += 1;
          return false;
        }
        const message = error instanceof Error ? error.message : 'unknown';
        logger.error('[reseller-sla] alert could not be recorded', {
          kind: input.kind,
          entityId: input.entityId,
          error: message,
        });
        result.errors.push(`${input.kind}:${input.entityId}: ${message}`);
        return false;
      }
    };

    // 1. Remittance SLA: stock reported sold but still unpaid after `remittanceSlaHours`.
    try {
      const unpaid = await this.prisma.resellerCode.findMany({
        where: {
          status: CODE_STATUS.PENDING_PAYMENT,
          soldReportedAt: { not: null, lte: now },
          contract: { status: CONTRACT_STATUS.ACTIVE },
        },
        orderBy: { soldReportedAt: 'asc' },
        take: SLA_SCAN_LIMIT,
        select: {
          id: true,
          resellerId: true,
          contractId: true,
          sequenceLabel: true,
          soldReportedAt: true,
          contract: { select: { remittanceSlaHours: true } },
          reseller: { select: { userId: true } },
        },
      });
      for (const code of unpaid) {
        if (!code.soldReportedAt) continue;
        const deadline = new Date(
          code.soldReportedAt.getTime() +
            code.contract.remittanceSlaHours * 3_600_000
        );
        if (deadline.getTime() > now.getTime()) continue;
        const sent = await alert({
          userId: code.reseller.userId,
          resellerId: code.resellerId,
          kind: SLA_ALERT_KIND.REMITTANCE,
          deadline,
          entityType: 'ResellerCode',
          entityId: code.id,
          metadata: {
            sequenceLabel: code.sequenceLabel,
            contractId: code.contractId,
            slaHours: code.contract.remittanceSlaHours,
            overdueHours: Math.floor(
              (now.getTime() - deadline.getTime()) / 3_600_000
            ),
          },
        });
        if (sent) result.remittanceAlerts += 1;
      }
    } catch (error) {
      result.errors.push(
        `remittance: ${error instanceof Error ? error.message : 'unknown'}`
      );
    }

    // 2. Bonus payout SLA (Clause 5.3): APPROVED claims due soon, then again once overdue.
    try {
      const dueBefore = addBusinessDaysUtc(now, SLA_BONUS_LEAD_BUSINESS_DAYS);
      const claims = await this.prisma.resellerViewBonusClaim.findMany({
        where: {
          status: BONUS_CLAIM_STATUS.APPROVED,
          payoutDueAt: { not: null, lte: dueBefore },
        },
        orderBy: { payoutDueAt: 'asc' },
        take: SLA_SCAN_LIMIT,
        select: {
          id: true,
          resellerId: true,
          contractId: true,
          payoutDueAt: true,
          reseller: { select: { userId: true } },
        },
      });
      for (const claim of claims) {
        if (!claim.payoutDueAt) continue;
        const overdue = claim.payoutDueAt.getTime() <= now.getTime();
        const sent = await alert({
          userId: claim.reseller.userId,
          resellerId: claim.resellerId,
          kind: overdue
            ? SLA_ALERT_KIND.BONUS_PAYOUT_OVERDUE
            : SLA_ALERT_KIND.BONUS_PAYOUT,
          deadline: claim.payoutDueAt,
          entityType: 'ResellerViewBonusClaim',
          entityId: claim.id,
          metadata: { contractId: claim.contractId, overdue },
        });
        if (sent) {
          if (overdue) result.bonusOverdueAlerts += 1;
          else result.bonusDueSoonAlerts += 1;
        }
      }
    } catch (error) {
      result.errors.push(
        `bonus: ${error instanceof Error ? error.message : 'unknown'}`
      );
    }

    // 3. Contracts ending within the window with no renewal scheduled.
    try {
      const endingBefore = new Date(
        now.getTime() + SLA_CONTRACT_EXPIRY_DAYS * DAY_MS
      );
      const ending = await this.prisma.resellerContract.findMany({
        where: {
          status: CONTRACT_STATUS.ACTIVE,
          endDate: { gt: now, lte: endingBefore },
        },
        orderBy: { endDate: 'asc' },
        take: SLA_SCAN_LIMIT,
        select: {
          id: true,
          resellerId: true,
          contractNumber: true,
          endDate: true,
          reseller: { select: { userId: true } },
        },
      });
      for (const contract of ending) {
        const renewal = await this.prisma.resellerContract.findFirst({
          where: {
            resellerId: contract.resellerId,
            status: CONTRACT_STATUS.SCHEDULED,
          },
          select: { id: true },
        });
        if (renewal) continue;
        const sent = await alert({
          userId: contract.reseller.userId,
          resellerId: contract.resellerId,
          kind: SLA_ALERT_KIND.CONTRACT_EXPIRY,
          deadline: contract.endDate,
          entityType: 'ResellerContract',
          entityId: contract.id,
          metadata: {
            contractNumber: contract.contractNumber,
            daysLeft: Math.ceil(
              (contract.endDate.getTime() - now.getTime()) / DAY_MS
            ),
          },
        });
        if (sent) result.contractExpiryAlerts += 1;
      }
    } catch (error) {
      result.errors.push(
        `contracts: ${error instanceof Error ? error.message : 'unknown'}`
      );
    }

    // 4 and 5. The monthly Wise payout (View Bonus v2 M4), only while the feature is on.
    if (isResellerWisePayoutEnabled()) {
      try {
        const lead = SLA_BATCH_LEAD_DAYS * DAY_MS;
        const open = await this.prisma.resellerPayoutBatch.findMany({
          where: {
            status: {
              in: [
                PAYOUT_BATCH_STATUS.DRAFT,
                PAYOUT_BATCH_STATUS.NEW,
                PAYOUT_BATCH_STATUS.AWAITING_MANUAL_FUNDING,
              ],
            },
          },
          take: SLA_SCAN_LIMIT,
          select: {
            id: true,
            periodKey: true,
            status: true,
            items: {
              select: {
                id: true,
                resellerId: true,
                reseller: { select: { userId: true } },
              },
            },
          },
        });
        for (const batch of open) {
          const deadline = payoutDeadlineForPeriod(batch.periodKey);
          if (deadline.getTime() - lead > now.getTime()) continue;
          for (const item of batch.items) {
            const sent = await alert({
              userId: item.reseller.userId,
              resellerId: item.resellerId,
              kind: SLA_ALERT_KIND.PAYOUT_BATCH_OVERDUE,
              deadline,
              entityType: 'ResellerPayoutItem',
              entityId: item.id,
              metadata: { batchId: batch.id, batchStatus: batch.status },
            });
            if (sent) result.payoutBatchAlerts += 1;
          }
        }
      } catch (error) {
        result.errors.push(
          `payout-batch: ${error instanceof Error ? error.message : 'unknown'}`
        );
      }

      try {
        const stuckBefore = new Date(
          now.getTime() - SLA_WISE_STUCK_HOURS * 3_600_000
        );
        const stuck = await this.prisma.resellerPayoutItem.findMany({
          where: {
            status: PAYOUT_ITEM_STATUS.PROCESSING,
            OR: [
              { updatedAt: { lte: stuckBefore } },
              { transfer: { hasActiveIssues: true } },
            ],
          },
          take: SLA_SCAN_LIMIT,
          select: {
            id: true,
            resellerId: true,
            createdAt: true,
            reseller: { select: { userId: true } },
          },
        });
        for (const item of stuck) {
          const sent = await alert({
            userId: item.reseller.userId,
            resellerId: item.resellerId,
            kind: SLA_ALERT_KIND.WISE_TRANSFER_STUCK,
            deadline: item.createdAt,
            entityType: 'ResellerPayoutItem',
            entityId: item.id,
            metadata: { stuckHours: SLA_WISE_STUCK_HOURS },
          });
          if (sent) result.wiseTransferAlerts += 1;
        }
      } catch (error) {
        result.errors.push(
          `wise-transfer: ${error instanceof Error ? error.message : 'unknown'}`
        );
      }
    }

    logger.info('[reseller-cron] reseller-sla-alerts done', {
      ...result,
      errors: result.errors.length,
    });
    return result;
  }

  /**
   * `create-reseller-bonus-payout-batch`: the monthly Wise batch. Nothing while the feature is off
   * or while payouts are paused (the one switch for Affiliate and reseller payouts). A rerun in the
   * same month answers `exists`.
   */
  async createResellerBonusPayoutBatch(
    now: Date = new Date()
  ): Promise<CreateResellerPayoutBatchResult> {
    if (!isResellerWisePayoutEnabled()) {
      return { outcome: 'disabled' };
    }
    const settings = await new DisbursementSettingsService(this.prisma).get();
    if (!settings.effectiveEnabled) {
      logger.warn('[reseller-cron] payout batch skipped: payouts are paused');
      return { outcome: 'paused' };
    }
    const result = await new ResellerPayoutPlannerService(
      this.prisma
    ).createBatch({ now });
    logger.info('[reseller-cron] create-reseller-bonus-payout-batch done', {
      outcome: result.outcome,
      periodKey: result.periodKey,
      ...(result.outcome === 'exists' ? {} : { held: result.held.length }),
    });
    return result;
  }
}
