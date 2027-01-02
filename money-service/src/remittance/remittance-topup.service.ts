/**
 * Agent top-ups (Milestone 3): an agent reports a transfer to the treasury, an admin verifies it,
 * and only then is the wallet credited.
 *
 *     SUBMITTED ──> CONFIRMED  (credits LOCKED and/or FLOAT)
 *         │  └────> KYT_HOLD ──> CONFIRMED | REJECTED
 *         └───────> REJECTED
 *
 * One transfer funds one balance once: the database's unique index on (rail, network or '',
 * reference without case) refuses a second report of the same transfer (409
 * `REMITTANCE_TOPUP_DUPLICATE`), and a top-up is confirmed only from the status read in the same
 * transaction.
 *
 * Where the money goes is decided here from the settings, never by the agent. Only what has a
 * configured destination is accepted: USDT on TRC-20 (the treasury TRON address) and Wise
 * Business. Direct Thai bank top-ups have no destination setting yet and are refused.
 *
 * @module remittance/remittance-topup.service
 */

import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { isUniqueConstraintError } from '../common/prisma-errors.util';
import { PrismaService } from '../prisma/prisma.service';

import {
  assertNotOwnAccount,
  conflict,
  newReference,
  notFound,
  withBalanceRefusal,
  writeAudit,
  ZERO,
} from './remittance-common';
import { RemittanceConfigService } from './remittance-config.service';
import { postLedger, type LedgerLine } from './remittance-ledger';
import type { TopupConfirm, TopupSubmit } from './remittance.schemas';

/** TRON blocks after which a transfer is solidified (design section 6.4). */
export const TRC20_MIN_CONFIRMATIONS = 19;

const OPEN_STATUSES = ['SUBMITTED', 'VERIFYING', 'KYT_HOLD'];

@Injectable()
export class RemittanceTopupService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: RemittanceConfigService
  ) {}

  list(status?: string) {
    return this.prisma.remittanceAgentTopup.findMany({
      where: status ? { status } : {},
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async submit(agent: { id: string; userId: string }, input: TopupSubmit) {
    const profile = await this.prisma.remittanceAgent.findUnique({
      where: { id: agent.id },
      select: {
        country: {
          select: { allowedSettlementRails: true, minTopupBatchUsd: true },
        },
      },
    });
    if (!profile) throw notFound('Agent');
    const { allowedSettlementRails, minTopupBatchUsd } = profile.country;

    if (!allowedSettlementRails.includes(input.rail)) {
      throw conflict(
        'REMITTANCE_RAIL_NOT_ALLOWED',
        'This rail is not open in your country'
      );
    }
    if (input.rail === 'TH_BANK_DIRECT') {
      throw conflict(
        'REMITTANCE_RAIL_NOT_AVAILABLE',
        'Direct bank top-ups are not available yet'
      );
    }
    if (input.rail === 'USDT' && input.network !== 'TRC20') {
      throw conflict(
        'REMITTANCE_NETWORK_NOT_SUPPORTED',
        'USDT top-ups are received on TRC-20 only'
      );
    }
    if (new Prisma.Decimal(input.expectedUsdValue).lessThan(minTopupBatchUsd)) {
      throw conflict(
        'REMITTANCE_BELOW_MINIMUM_BATCH',
        'The amount is below the minimum top-up',
        { minimumUsd: minTopupBatchUsd.toString() }
      );
    }
    const destinationAddressOrRef = await this.config.requireSetting(
      input.rail === 'USDT'
        ? 'treasuryTronAddress'
        : 'treasuryWiseInstructionsRef'
    );

    try {
      return await this.prisma.$transaction(async (tx) => {
        const topup = await tx.remittanceAgentTopup.create({
          data: {
            agentId: agent.id,
            batchReference: newReference('RTU'),
            rail: input.rail,
            network: input.network ?? null,
            txHashOrProviderRef: input.txHashOrProviderRef,
            sourceAddressOrAccount: input.sourceAddressOrAccount,
            destinationAddressOrRef,
            expectedUsdValue: input.expectedUsdValue,
            localAmountSent: input.localAmountSent,
            localCurrency: input.localCurrency,
            transferFeeUsd: ZERO,
            allocatedToLockedUsdt: ZERO,
            allocatedToFloatUsdt: ZERO,
            kytStatus: input.rail === 'USDT' ? 'PENDING' : 'NOT_REQUIRED',
            status: 'SUBMITTED',
          },
        });
        await writeAudit(tx, {
          actorRole: 'AGENT',
          actorId: agent.userId,
          action: 'TOPUP_SUBMITTED',
          entityType: 'RemittanceAgentTopup',
          entityId: topup.id,
          after: { rail: input.rail, expectedUsdValue: input.expectedUsdValue },
        });
        return topup;
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw conflict(
          'REMITTANCE_TOPUP_DUPLICATE',
          'This transfer has already been reported'
        );
      }
      throw error;
    }
  }

  async confirm(adminId: string, topupId: string, input: TopupConfirm) {
    return withBalanceRefusal(() =>
      this.prisma.$transaction(async (tx) => {
        const topup = await tx.remittanceAgentTopup.findUnique({
          where: { id: topupId },
          include: { agent: { select: { userId: true } } },
        });
        if (!topup) throw notFound('Top-up');
        assertNotOwnAccount(adminId, topup.agent.userId);
        if (!OPEN_STATUSES.includes(topup.status)) {
          throw conflict(
            'REMITTANCE_TOPUP_STATUS_CONFLICT',
            `This top-up is already ${topup.status}`
          );
        }

        const isUsdt = topup.rail === 'USDT';
        if (isUsdt !== (input.kytResult !== undefined)) {
          throw new BadRequestException({
            error: 'A USDT top-up, and no other, needs the KYT result',
            code: 'INVALID_INPUT',
          });
        }

        /** Conditional on the status read above: two admins cannot both move it. */
        const move = async (
          data: Prisma.RemittanceAgentTopupUpdateManyMutationInput
        ) => {
          const moved = await tx.remittanceAgentTopup.updateMany({
            where: { id: topupId, status: topup.status },
            data,
          });
          if (moved.count === 0) {
            throw conflict(
              'REMITTANCE_TOPUP_STATUS_CONFLICT',
              'The top-up changed in the meantime'
            );
          }
        };
        const audit = (action: string, after: Prisma.InputJsonObject) =>
          writeAudit(tx, {
            actorRole: 'ADMIN',
            actorId: adminId,
            action,
            entityType: 'RemittanceAgentTopup',
            entityId: topupId,
            reason: input.note,
            before: { status: topup.status },
            after,
          });

        if (input.kytResult === 'FLAGGED') {
          await move({ status: 'KYT_HOLD', kytStatus: 'FLAGGED' });
          await audit('TOPUP_KYT_HOLD', { status: 'KYT_HOLD' });
          return tx.remittanceAgentTopup.findUnique({ where: { id: topupId } });
        }

        const confirmed =
          input.confirmations !== undefined &&
          input.confirmations >= TRC20_MIN_CONFIRMATIONS;
        if (isUsdt && !confirmed) {
          throw conflict(
            'REMITTANCE_NOT_ENOUGH_CONFIRMATIONS',
            `A TRON transfer needs ${TRC20_MIN_CONFIRMATIONS} confirmations`
          );
        }

        const net = new Prisma.Decimal(input.netReceivedUsdt);
        const locked = new Prisma.Decimal(input.allocatedToLockedUsdt);
        const float = new Prisma.Decimal(input.allocatedToFloatUsdt);
        if (!locked.plus(float).equals(net)) {
          throw new BadRequestException({
            error: 'The two allocations must add up to the amount received',
            code: 'REMITTANCE_ALLOCATION_MISMATCH',
          });
        }

        await move({
          status: 'CONFIRMED',
          netReceivedUsdt: net,
          allocatedToLockedUsdt: locked,
          allocatedToFloatUsdt: float,
          transferFeeUsd: input.transferFeeUsd,
          appliedFxRate: input.appliedFxRate,
          confirmations: input.confirmations,
          kytStatus: isUsdt ? 'CLEAN' : 'NOT_REQUIRED',
          varianceUsd: net.minus(topup.expectedUsdValue).toDecimalPlaces(2),
          verifiedBy: adminId,
          verifiedAt: new Date(),
        });

        const lines: LedgerLine[] = [];
        if (!locked.isZero()) lines.push({ bucket: 'LOCKED', delta: locked });
        if (!float.isZero()) lines.push({ bucket: 'FLOAT', delta: float });
        await postLedger(tx, {
          agentId: topup.agentId,
          entryType: 'TOPUP_CREDIT',
          entityId: topupId,
          topupId,
          actorType: 'ADMIN',
          actorId: adminId,
          reason: input.note,
          lines,
        });
        await audit('TOPUP_CONFIRMED', {
          status: 'CONFIRMED',
          netReceivedUsdt: net.toString(),
          allocatedToLockedUsdt: locked.toString(),
          allocatedToFloatUsdt: float.toString(),
        });
        return tx.remittanceAgentTopup.findUnique({ where: { id: topupId } });
      })
    );
  }

  async reject(adminId: string, topupId: string, reason: string) {
    return this.prisma.$transaction(async (tx) => {
      const topup = await tx.remittanceAgentTopup.findUnique({
        where: { id: topupId },
        include: { agent: { select: { userId: true } } },
      });
      if (!topup) throw notFound('Top-up');
      assertNotOwnAccount(adminId, topup.agent.userId);
      const moved = await tx.remittanceAgentTopup.updateMany({
        where: { id: topupId, status: { in: OPEN_STATUSES } },
        data: {
          status: 'REJECTED',
          verifiedBy: adminId,
          verifiedAt: new Date(),
        },
      });
      if (moved.count === 0) {
        throw conflict(
          'REMITTANCE_TOPUP_STATUS_CONFLICT',
          `This top-up is already ${topup.status}`
        );
      }
      await writeAudit(tx, {
        actorRole: 'ADMIN',
        actorId: adminId,
        action: 'TOPUP_REJECTED',
        entityType: 'RemittanceAgentTopup',
        entityId: topupId,
        reason,
        before: { status: topup.status },
        after: { status: 'REJECTED' },
      });
      return tx.remittanceAgentTopup.findUnique({ where: { id: topupId } });
    });
  }
}
