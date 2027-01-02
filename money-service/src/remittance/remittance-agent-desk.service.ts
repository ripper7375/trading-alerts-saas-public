/**
 * What an agent reads and sets on their own desk (Milestone 4a): availability, the assigned open
 * tickets and the three-bucket wallet. The agent id always comes from RemittanceAgentGuard.
 * Tickets carry no customer identity.
 *
 * @module remittance/remittance-agent-desk.service
 */

import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';

import { notFound, writeAudit } from './remittance-common';
import { rebaseOnReturn } from './remittance-drr';
import { isWithinOperatingHours } from './remittance-hours';
import { lockAgents, lockCountryQueue, runRemittanceTx } from './remittance-tx';
import type { AvailabilityUpdate } from './remittance.schemas';

/** Most tickets one read answers (an agent's ticket cap is far below it). */
const QUEUE_PAGE = 100;

const AVAILABILITY = {
  isOnline: true,
  acceptsOffHours: true,
  slaPaused: true,
  adminPaused: true,
  timezone: true,
  operatingHoursJson: true,
  holidaysJson: true,
} as const;

type AvailabilityRow = Prisma.RemittanceAgentGetPayload<{
  select: typeof AVAILABILITY;
}>;

function availabilityView(row: AvailabilityRow, now: Date) {
  return {
    isOnline: row.isOnline,
    acceptsOffHours: row.acceptsOffHours,
    slaPaused: row.slaPaused,
    adminPaused: row.adminPaused,
    timezone: row.timezone,
    operatingHours: row.operatingHoursJson,
    holidays: row.holidaysJson,
    withinOperatingHours: isWithinOperatingHours(
      row.operatingHoursJson,
      row.holidaysJson,
      row.timezone,
      now
    ),
  };
}

@Injectable()
export class RemittanceAgentDeskService {
  constructor(private readonly prisma: PrismaService) {}

  async availability(agentId: string, now: Date = new Date()) {
    const row = await this.prisma.remittanceAgent.findUnique({
      where: { id: agentId },
      select: AVAILABILITY,
    });
    if (!row) throw notFound('Agent');
    return availabilityView(row, now);
  }

  /** Going online again drops a turn saved up while away (design section 4.2, rule 4). */
  async updateAvailability(
    agent: { id: string; userId: string },
    input: AvailabilityUpdate,
    now: Date = new Date()
  ) {
    const owner = await this.prisma.remittanceAgent.findUnique({
      where: { id: agent.id },
      select: { countryCode: true },
    });
    if (!owner) throw notFound('Agent');

    const row = await runRemittanceTx(this.prisma, async (tx) => {
      await lockCountryQueue(tx, owner.countryCode);
      await lockAgents(tx, [agent.id]);
      const before = await tx.remittanceAgent.findUnique({
        where: { id: agent.id },
        select: { isOnline: true, fairnessDeficitUsd: true },
      });
      if (!before) throw notFound('Agent');

      const updated = await tx.remittanceAgent.update({
        where: { id: agent.id },
        data: {
          isOnline: input.isOnline,
          acceptsOffHours: input.acceptsOffHours,
          operatingHoursJson: input.operatingHours as
            | Prisma.InputJsonObject
            | undefined,
          holidaysJson: input.holidays,
          ...(input.isOnline === true && !before.isOnline
            ? {
                fairnessDeficitUsd: rebaseOnReturn(
                  new Prisma.Decimal(before.fairnessDeficitUsd)
                ),
              }
            : {}),
        },
        select: AVAILABILITY,
      });
      await writeAudit(tx, {
        actorRole: 'AGENT',
        actorId: agent.userId,
        action: 'AVAILABILITY_UPDATED',
        entityType: 'RemittanceAgent',
        entityId: agent.id,
        after: JSON.parse(JSON.stringify(input)) as Prisma.InputJsonObject,
      });
      return updated;
    });
    return availabilityView(row, now);
  }

  /** Every ticket still holding a reserve or in dispute, oldest first, and the wallet. */
  async queue(agentId: string) {
    const orders = await this.prisma.remittanceOrder.findMany({
      where: {
        assignedAgentId: agentId,
        OR: [{ reserveState: 'HELD' }, { status: 'DISPUTED' }],
      },
      orderBy: { createdAt: 'asc' },
      take: QUEUE_PAGE,
      select: {
        reference: true,
        status: true,
        localCurrency: true,
        localAmountQuoted: true,
        agentSettlementDebitUsdt: true,
        createdAt: true,
        paymentExpiresAt: true,
        slaDeadlineAt: true,
        pendingClearingUntil: true,
        assignedRailAccount: {
          select: {
            railCode: true,
            bankOrWalletName: true,
            displayLabelMasked: true,
          },
        },
      },
    });
    return {
      tickets: orders.map((order) => ({
        reference: order.reference,
        status: order.status,
        currency: order.localCurrency,
        localAmount: order.localAmountQuoted.toString(),
        settlementDebitUsdt: order.agentSettlementDebitUsdt.toString(),
        createdAt: order.createdAt.toISOString(),
        paymentExpiresAt: order.paymentExpiresAt.toISOString(),
        slaDeadlineAt: order.slaDeadlineAt?.toISOString() ?? null,
        pendingClearingUntil: order.pendingClearingUntil?.toISOString() ?? null,
        account: order.assignedRailAccount,
      })),
      wallet: await this.wallet(agentId),
    };
  }

  async wallet(agentId: string) {
    const agent = await this.prisma.remittanceAgent.findUnique({
      where: { id: agentId },
      select: {
        replenishThresholdUsdt: true,
        wallet: {
          select: {
            lockedDepositUsdt: true,
            availableFloatUsdt: true,
            pendingReservedUsdt: true,
            updatedAt: true,
          },
        },
      },
    });
    if (!agent?.wallet) throw notFound('Wallet');
    const { wallet } = agent;
    return {
      lockedDepositUsdt: wallet.lockedDepositUsdt.toString(),
      availableFloatUsdt: wallet.availableFloatUsdt.toString(),
      pendingReservedUsdt: wallet.pendingReservedUsdt.toString(),
      replenishThresholdUsdt: agent.replenishThresholdUsdt.toString(),
      belowReplenishThreshold: new Prisma.Decimal(
        wallet.availableFloatUsdt
      ).lessThan(agent.replenishThresholdUsdt),
      updatedAt: wallet.updatedAt.toISOString(),
    };
  }
}
