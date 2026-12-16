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
 * Each contract and each code chunk is its own transaction, so one bad row never blocks the rest
 * and a failure rolls back only itself. Every figure comes from a stamped column, never a constant.
 */

import { Injectable } from '@nestjs/common';

import { logger } from '../common/logger.util';
import { PrismaService } from '../prisma/prisma.service';

import { ResellerCompService } from './reseller-comp.service';
import {
  CODE_STATUS,
  CONTRACT_STATUS,
  CONVENIENCE_NOTICE_DAYS,
  RESELLER_AUDIT_ACTION,
  RESELLER_TX_OPTIONS,
  SETTLEMENT_STATUS,
  SYSTEM_CRON_ACTOR,
} from './reseller.constants';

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
          const successor = await tx.resellerContract.findFirst({
            where: {
              resellerId: contract.resellerId,
              status: CONTRACT_STATUS.SCHEDULED,
              startDate: { lte: now },
              endDate: { gt: now },
            },
            orderBy: { startDate: 'asc' },
            select: { id: true, endDate: true },
          });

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
    logger.info('[reseller-cron] expire-reseller-contracts done', {
      ...result,
      errors: result.errors.length,
    });
    return result;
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
}
