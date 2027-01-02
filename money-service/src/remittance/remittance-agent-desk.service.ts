/**
 * What an agent reads and sets on their own desk (Milestones 4a and 4c): availability, the assigned
 * open tickets with their proof facts, the three-bucket wallet, the receiving accounts and the
 * funding history. The agent id always comes from RemittanceAgentGuard. Tickets carry no customer
 * identity, and no account number or wallet address leaves in full.
 *
 * @module remittance/remittance-agent-desk.service
 */

import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';

import { notFound, writeAudit } from './remittance-common';
import { RemittanceConfigService } from './remittance-config.service';
import { rebaseOnReturn } from './remittance-drr';
import { isWithinOperatingHours } from './remittance-hours';
import { lockAgents, lockCountryQueue, runRemittanceTx } from './remittance-tx';
import type { AvailabilityUpdate } from './remittance.schemas';

/** Most tickets one read answers (an agent's ticket cap is far below it). */
const QUEUE_PAGE = 100;
/** Most top-ups and withdrawals shown on the desk, newest first. */
const HISTORY_PAGE = 20;

interface ProofRow {
  referenceIdRaw: string;
  declaredPaidAt: Date;
  isLateProof: boolean;
  isDuplicateSuspect: boolean;
  riskTier: string | null;
  forensicFlagsJson: unknown;
  r2Key: string | null;
}

/** What the agent needs to find the transfer, and why a proof may not be what it says. */
export function proofFacts(proof: ProofRow | undefined) {
  if (!proof) return null;
  const flags = (proof.forensicFlagsJson ?? {}) as Record<string, unknown>;
  return {
    referenceId: proof.referenceIdRaw,
    declaredPaidAt: proof.declaredPaidAt.toISOString(),
    isLateProof: proof.isLateProof,
    isDuplicate: proof.isDuplicateSuspect,
    riskTier: proof.riskTier,
    editorSoftware: flags['editorTag'] === true,
    paidBeforeOrder: flags['declaredBeforeOrder'] === true,
    /** The stored file is deleted some time after the decision. */
    hasFile: proof.r2Key !== null,
  };
}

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
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: RemittanceConfigService
  ) {}

  async availability(agentId: string, now: Date = new Date()) {
    const row = await this.prisma.remittanceAgent.findUnique({
      where: { id: agentId },
      select: {
        ...AVAILABILITY,
        countryCode: true,
        country: { select: { slaOperatingSeconds: true } },
      },
    });
    if (!row) throw notFound('Agent');
    const { countryCode, country, ...availability } = row;
    return {
      ...availabilityView(availability, now),
      countryCode,
      /** Open-hours time the agent has to answer a proof (the dashboard warning states it). */
      slaOperatingSeconds: country.slaOperatingSeconds,
    };
  }

  /** The agent's receiving accounts, numbers masked, and the rails of their country. */
  async railAccounts(agentId: string) {
    const agent = await this.prisma.remittanceAgent.findUnique({
      where: { id: agentId },
      select: {
        country: { select: { railRulesJson: true } },
        railAccounts: {
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            railCode: true,
            bankOrWalletName: true,
            holderNameLegal: true,
            displayLabelMasked: true,
            status: true,
          },
        },
      },
    });
    if (!agent) throw notFound('Agent');
    const rules = agent.country.railRulesJson;
    return {
      accounts: agent.railAccounts,
      railCodes:
        rules && typeof rules === 'object' && !Array.isArray(rules)
          ? Object.keys(rules)
          : [],
    };
  }

  /** Where to send a top-up, and the latest top-ups and withdrawals (no address, no destination). */
  async funding(agentId: string) {
    const agent = await this.prisma.remittanceAgent.findUnique({
      where: { id: agentId },
      select: {
        country: {
          select: { allowedSettlementRails: true, minTopupBatchUsd: true },
        },
      },
    });
    if (!agent) throw notFound('Agent');
    const [settings, topups, withdrawals] = await Promise.all([
      this.config.getSettings(),
      this.prisma.remittanceAgentTopup.findMany({
        where: { agentId },
        orderBy: { createdAt: 'desc' },
        take: HISTORY_PAGE,
        select: {
          batchReference: true,
          rail: true,
          status: true,
          expectedUsdValue: true,
          netReceivedUsdt: true,
          createdAt: true,
        },
      }),
      this.prisma.remittanceAgentWithdrawal.findMany({
        where: { agentId },
        orderBy: { createdAt: 'desc' },
        take: HISTORY_PAGE,
        select: {
          id: true,
          rail: true,
          status: true,
          requestedUsdt: true,
          createdAt: true,
        },
      }),
    ]);
    const rails = agent.country.allowedSettlementRails;
    return {
      rails,
      minTopupUsd: agent.country.minTopupBatchUsd.toString(),
      // A destination is shown only for a rail this country may use; unset reads as unavailable.
      tronAddress: rails.includes('USDT')
        ? settings.treasuryTronAddress.value
        : null,
      wiseInstructions: rails.includes('WISE_BUSINESS')
        ? settings.treasuryWiseInstructionsRef.value
        : null,
      topups: topups.map((row) => ({
        reference: row.batchReference,
        rail: row.rail,
        status: row.status,
        expectedUsd: row.expectedUsdValue.toString(),
        receivedUsdt: row.netReceivedUsdt?.toString() ?? null,
        createdAt: row.createdAt.toISOString(),
      })),
      withdrawals: withdrawals.map((row) => ({
        id: row.id,
        rail: row.rail,
        status: row.status,
        amountUsdt: row.requestedUsdt.toString(),
        createdAt: row.createdAt.toISOString(),
      })),
    };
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
        reserveState: true,
        uniqueCodeOffset: true,
        actualReceivedLocal: true,
        assignedRailAccount: {
          select: {
            railCode: true,
            bankOrWalletName: true,
            displayLabelMasked: true,
          },
        },
        proofs: {
          orderBy: { createdAt: 'desc' },
          take: 1,
          select: {
            referenceIdRaw: true,
            declaredPaidAt: true,
            isLateProof: true,
            isDuplicateSuspect: true,
            riskTier: true,
            forensicFlagsJson: true,
            r2Key: true,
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
        /** HELD: the float is still reserved. A late proof's is already released. */
        reserveState: order.reserveState,
        uniqueCode: order.uniqueCodeOffset,
        actualReceivedLocal: order.actualReceivedLocal?.toString() ?? null,
        proof: proofFacts(order.proofs[0]),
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
