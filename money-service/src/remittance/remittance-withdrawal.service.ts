/**
 * Agent withdrawals of excess float (Milestone 3).
 *
 *     REQUESTED ──> APPROVED ──> PAID
 *          └───────────┴───────> REJECTED  (the float returns)
 *
 * The amount leaves FLOAT the moment it is asked for (`WITHDRAWAL_RESERVE`), so it can never be
 * reserved for an order as well. Money already reserved for orders sits in PENDING and is not
 * reachable. The transfer itself is made by hand outside the app; `mark-paid` records its hash or
 * reference.
 *
 * The account must be ACTIVE at the request, at approval and at mark-paid. The agent steps up with
 * a TOTP code to ask; an admin steps up to approve, to mark paid and to see the destination.
 *
 * Only the float is withdrawable. Releasing the locked deposit after a termination
 * (`CLAWBACK_RELEASE`) needs the dispute checks of a later milestone and has no route here.
 *
 * @module remittance/remittance-withdrawal.service
 */

import { BadRequestException, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

import { PrismaService } from '../prisma/prisma.service';

import {
  assertAgentAccountActive,
  assertNotOwnAccount,
  conflict,
  notFound,
  type Tx,
  withBalanceRefusal,
  writeAudit,
  ZERO,
} from './remittance-common';
import {
  decryptRemittanceDetails,
  encryptRemittanceDetails,
} from './remittance-details-crypto';
import { lockWallet, postLedger } from './remittance-ledger';
import type {
  WithdrawalMarkPaid,
  WithdrawalRequest,
} from './remittance.schemas';
import { TRON_TX_HASH } from './remittance.schemas';
import { isValidTronAddress } from './tron-address';

/** A withdrawal without its encrypted destination. */
const WITHDRAWAL_VIEW = {
  id: true,
  agentId: true,
  bucketSource: true,
  requestedUsdt: true,
  feeUsdt: true,
  netSentUsdt: true,
  rail: true,
  network: true,
  status: true,
  txHashOrRef: true,
  approvedBy: true,
  approvedAt: true,
  paidAt: true,
  rejectReason: true,
  createdAt: true,
} as const;

/** Agents in these states may still be paid their float. */
const PAYABLE_AGENT_STATUSES = ['ACTIVE', 'TERMINATING'];

interface Destination {
  rail: string;
  network: string | null;
  destination: string;
}

@Injectable()
export class RemittanceWithdrawalService {
  constructor(private readonly prisma: PrismaService) {}

  list(status?: string) {
    return this.prisma.remittanceAgentWithdrawal.findMany({
      where: status ? { status } : {},
      select: WITHDRAWAL_VIEW,
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async request(
    agent: { id: string; userId: string },
    input: WithdrawalRequest
  ) {
    if (input.rail === 'USDT') {
      if (input.network !== 'TRC20') {
        throw conflict(
          'REMITTANCE_NETWORK_NOT_SUPPORTED',
          'USDT withdrawals are sent on TRC-20 only'
        );
      }
      if (!isValidTronAddress(input.destination)) {
        throw new BadRequestException({
          error: 'Not a valid TRON address',
          code: 'REMITTANCE_INVALID_DESTINATION',
        });
      }
    }

    const destination: Destination = {
      rail: input.rail,
      network: input.network ?? null,
      destination: input.destination,
    };
    const destinationEncrypted = encryptRemittanceDetails(destination);
    const amount = new Prisma.Decimal(input.amountUsdt);

    return withBalanceRefusal(() =>
      this.prisma.$transaction(async (tx) => {
        // The wallet first (lock order), then the checks against what is current.
        await lockWallet(tx, agent.id);
        await assertAgentAccountActive(tx, agent.userId);
        const profile = await tx.remittanceAgent.findUnique({
          where: { id: agent.id },
          select: {
            status: true,
            country: { select: { allowedSettlementRails: true } },
          },
        });
        if (!profile || profile.status !== 'ACTIVE') {
          throw conflict(
            'REMITTANCE_AGENT_STATUS_CONFLICT',
            'Your agent account is not active'
          );
        }
        if (!profile.country.allowedSettlementRails.includes(input.rail)) {
          throw conflict(
            'REMITTANCE_RAIL_NOT_ALLOWED',
            'This rail is not open in your country'
          );
        }

        const withdrawal = await tx.remittanceAgentWithdrawal.create({
          data: {
            agentId: agent.id,
            bucketSource: 'FLOAT',
            requestedUsdt: amount,
            feeUsdt: ZERO,
            rail: input.rail,
            network: input.network ?? null,
            destinationEncrypted,
            status: 'REQUESTED',
          },
          select: WITHDRAWAL_VIEW,
        });
        await postLedger(tx, {
          agentId: agent.id,
          entryType: 'WITHDRAWAL_RESERVE',
          entityId: withdrawal.id,
          withdrawalId: withdrawal.id,
          actorType: 'AGENT',
          actorId: agent.userId,
          lines: [{ bucket: 'FLOAT', delta: amount.negated() }],
        });
        await writeAudit(tx, {
          actorRole: 'AGENT',
          actorId: agent.userId,
          action: 'WITHDRAWAL_REQUESTED',
          entityType: 'RemittanceAgentWithdrawal',
          entityId: withdrawal.id,
          after: { requestedUsdt: amount.toString(), rail: input.rail },
        });
        return withdrawal;
      })
    );
  }

  /** The row, its agent, and the refusal of an admin's own account. */
  private async loadForDecision(tx: Tx, adminId: string, id: string) {
    const withdrawal = await tx.remittanceAgentWithdrawal.findUnique({
      where: { id },
      include: { agent: { select: { userId: true, status: true } } },
    });
    if (!withdrawal) throw notFound('Withdrawal');
    assertNotOwnAccount(adminId, withdrawal.agent.userId);
    return withdrawal;
  }

  /** Conditional on the status: two admins cannot both move it. */
  private async move(
    tx: Tx,
    id: string,
    from: string[],
    data: Prisma.RemittanceAgentWithdrawalUpdateManyMutationInput
  ) {
    const moved = await tx.remittanceAgentWithdrawal.updateMany({
      where: { id, status: { in: from } },
      data,
    });
    if (moved.count === 0) {
      throw conflict(
        'REMITTANCE_WITHDRAWAL_STATUS_CONFLICT',
        'This withdrawal is no longer waiting for that step'
      );
    }
  }

  private async view(tx: Tx, id: string) {
    return tx.remittanceAgentWithdrawal.findUnique({
      where: { id },
      select: WITHDRAWAL_VIEW,
    });
  }

  async approve(adminId: string, id: string) {
    return this.prisma.$transaction(async (tx) => {
      const withdrawal = await this.loadForDecision(tx, adminId, id);
      await assertAgentAccountActive(tx, withdrawal.agent.userId);
      if (!PAYABLE_AGENT_STATUSES.includes(withdrawal.agent.status)) {
        throw conflict(
          'REMITTANCE_AGENT_STATUS_CONFLICT',
          `The agent is ${withdrawal.agent.status}`
        );
      }
      await this.move(tx, id, ['REQUESTED'], {
        status: 'APPROVED',
        approvedBy: adminId,
        approvedAt: new Date(),
      });
      await writeAudit(tx, {
        actorRole: 'ADMIN',
        actorId: adminId,
        action: 'WITHDRAWAL_APPROVED',
        entityType: 'RemittanceAgentWithdrawal',
        entityId: id,
        before: { status: withdrawal.status },
        after: { status: 'APPROVED' },
      });
      return this.view(tx, id);
    });
  }

  async markPaid(adminId: string, id: string, input: WithdrawalMarkPaid) {
    return this.prisma.$transaction(async (tx) => {
      const withdrawal = await this.loadForDecision(tx, adminId, id);
      await assertAgentAccountActive(tx, withdrawal.agent.userId);

      if (withdrawal.rail === 'USDT' && !TRON_TX_HASH.test(input.txHashOrRef)) {
        throw new BadRequestException({
          error: 'A TRON transaction hash is 64 hex characters',
          code: 'INVALID_INPUT',
        });
      }
      const used = await tx.remittanceAgentWithdrawal.count({
        where: { txHashOrRef: input.txHashOrRef, id: { not: id } },
      });
      if (used > 0) {
        throw conflict(
          'REMITTANCE_REFERENCE_ALREADY_USED',
          'This transfer is already recorded for another withdrawal'
        );
      }
      const fee = new Prisma.Decimal(input.feeUsdt);
      if (!fee.lessThan(withdrawal.requestedUsdt)) {
        throw new BadRequestException({
          error: 'The fee must be below the amount',
          code: 'INVALID_INPUT',
        });
      }

      await this.move(tx, id, ['APPROVED'], {
        status: 'PAID',
        txHashOrRef: input.txHashOrRef,
        feeUsdt: fee,
        netSentUsdt: withdrawal.requestedUsdt.minus(fee),
        paidAt: new Date(),
      });
      await postLedger(tx, {
        agentId: withdrawal.agentId,
        entryType: 'WITHDRAWAL_PAID',
        entityId: id,
        withdrawalId: id,
        actorType: 'ADMIN',
        actorId: adminId,
        lines: [{ bucket: 'MEMO', delta: new Prisma.Decimal(0) }],
      });
      await writeAudit(tx, {
        actorRole: 'ADMIN',
        actorId: adminId,
        action: 'WITHDRAWAL_PAID',
        entityType: 'RemittanceAgentWithdrawal',
        entityId: id,
        before: { status: withdrawal.status },
        after: { status: 'PAID', txHashOrRef: input.txHashOrRef },
      });
      return this.view(tx, id);
    });
  }

  async reject(adminId: string, id: string, reason: string) {
    return this.prisma.$transaction(async (tx) => {
      const withdrawal = await this.loadForDecision(tx, adminId, id);
      await this.move(tx, id, ['REQUESTED', 'APPROVED'], {
        status: 'REJECTED',
        rejectReason: reason,
      });
      await postLedger(tx, {
        agentId: withdrawal.agentId,
        entryType: 'WITHDRAWAL_CANCELLED',
        entityId: id,
        withdrawalId: id,
        actorType: 'ADMIN',
        actorId: adminId,
        reason,
        lines: [{ bucket: 'FLOAT', delta: withdrawal.requestedUsdt }],
      });
      await writeAudit(tx, {
        actorRole: 'ADMIN',
        actorId: adminId,
        action: 'WITHDRAWAL_REJECTED',
        entityType: 'RemittanceAgentWithdrawal',
        entityId: id,
        reason,
        before: { status: withdrawal.status },
        after: { status: 'REJECTED' },
      });
      return this.view(tx, id);
    });
  }

  /** Where to send the money. Not cached anywhere; every look is on the audit log. */
  async reveal(adminId: string, id: string, reason: string) {
    return this.prisma.$transaction(async (tx) => {
      const withdrawal = await this.loadForDecision(tx, adminId, id);
      if (!['REQUESTED', 'APPROVED'].includes(withdrawal.status)) {
        throw conflict(
          'REMITTANCE_WITHDRAWAL_STATUS_CONFLICT',
          'This withdrawal is closed'
        );
      }
      await writeAudit(tx, {
        actorRole: 'ADMIN',
        actorId: adminId,
        action: 'WITHDRAWAL_DESTINATION_REVEALED',
        entityType: 'RemittanceAgentWithdrawal',
        entityId: id,
        reason,
      });
      return {
        id,
        ...(decryptRemittanceDetails(
          withdrawal.destinationEncrypted
        ) as Destination),
      };
    });
  }
}
