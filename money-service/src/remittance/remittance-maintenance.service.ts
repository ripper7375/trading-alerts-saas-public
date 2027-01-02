/**
 * The two jobs that keep the remittance books right (Milestone 4a). Both may run twice: ending an
 * order checks its state under the locks, and reconciliation only reads unless the books disagree.
 *
 * @module remittance/remittance-maintenance.service
 */

import { Injectable } from '@nestjs/common';

import { logger } from '../common/logger.util';
import { PrismaService } from '../prisma/prisma.service';

import { ledgerDrift, lockWallet } from './remittance-ledger';
import { expireOrderInTx } from './remittance-release';
import { lockAgents, runRemittanceTx } from './remittance-tx';

/** Most orders one run ends; the next run, a minute later, takes the rest. */
const EXPIRY_BATCH = 100;

export interface ExpiryResult {
  expired: number;
  failed: number;
}

export interface ReconciliationResult {
  checked: number;
  drifted: string[];
  failed: number;
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : 'Unknown error';

@Injectable()
export class RemittanceMaintenanceService {
  constructor(private readonly prisma: PrismaService) {}

  /** Ends every unpaid order whose payment time has run out. One failure stops only that order. */
  async expireDueOrders(now: Date = new Date()): Promise<ExpiryResult> {
    const due = await this.prisma.remittanceOrder.findMany({
      where: { status: 'WAITING_PAYMENT', paymentExpiresAt: { lte: now } },
      orderBy: { paymentExpiresAt: 'asc' },
      take: EXPIRY_BATCH,
      select: { id: true, userId: true, countryCode: true, reference: true },
    });
    const result: ExpiryResult = { expired: 0, failed: 0 };
    for (const order of due) {
      try {
        const ended = await runRemittanceTx(this.prisma, (tx) =>
          expireOrderInTx(tx, order, { cause: 'PAYMENT_TTL', now })
        );
        if (ended) result.expired += 1;
      } catch (error) {
        result.failed += 1;
        logger.error('[Remittance] could not expire an order', {
          reference: order.reference,
          error: messageOf(error),
        });
      }
    }
    return result;
  }

  /**
   * Compares every wallet with the sum of its ledger rows, with the wallet locked so that no
   * posting is half done. An agent whose books disagree is paused (no new orders) until an
   * administrator has looked; nothing is corrected by itself.
   */
  async reconcileLedgers(
    now: Date = new Date()
  ): Promise<ReconciliationResult> {
    const wallets = await this.prisma.remittanceAgentWallet.findMany({
      select: { agentId: true },
      orderBy: { agentId: 'asc' },
    });
    const result: ReconciliationResult = {
      checked: 0,
      drifted: [],
      failed: 0,
    };
    for (const { agentId } of wallets) {
      try {
        const drift = await runRemittanceTx(this.prisma, async (tx) => {
          await lockWallet(tx, agentId);
          const found = await ledgerDrift(tx, agentId);
          if (found.length === 0) {
            await tx.remittanceAgentWallet.update({
              where: { agentId },
              data: { lastReconciledAt: now },
            });
            return found;
          }
          await lockAgents(tx, [agentId]);
          await tx.remittanceAgent.update({
            where: { id: agentId },
            data: { adminPaused: true },
          });
          await tx.remittanceAuditLog.create({
            data: {
              actorRole: 'SYSTEM_CRON',
              action: 'LEDGER_DRIFT_PAUSED',
              entityType: 'RemittanceAgent',
              entityId: agentId,
              reason: 'the wallet differs from the sum of its ledger',
              afterJson: { drift: found },
            },
          });
          return found;
        });
        result.checked += 1;
        if (drift.length > 0) {
          result.drifted.push(agentId);
          logger.error('[Remittance] LEDGER DRIFT, agent paused', {
            agentId,
            drift,
          });
        }
      } catch (error) {
        result.failed += 1;
        logger.error('[Remittance] could not reconcile an agent', {
          agentId,
          error: messageOf(error),
        });
      }
    }
    return result;
  }
}
