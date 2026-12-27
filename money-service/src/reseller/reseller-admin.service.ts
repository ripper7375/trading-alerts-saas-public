/**
 * Privileged Reseller mutations (Milestone 3, design 5.3.B / 5.3.D, H-05, H-09, L9).
 *
 * Settlement confirm (unlock), settlement refund (Clause 4.2), breach termination (Clause 9.4)
 * and the payout-details reveal run HERE, behind JwtAuthGuard + AdminGuard + StepUpGuard, and
 * nowhere else: the monolith validates the body and forwards, with no local fallback.
 *
 * Every multi-row change is one interactive transaction. A conditional `updateMany` guards each
 * status edge (`count === 1`), the unlock asserts `count === settlement.codeCount` and rolls the
 * whole confirm back on a mismatch, and the database triggers of the Milestone 1 migration
 * (reseller_settlement_guard, reseller_code_guard, reseller_contract_guard) refuse anything this
 * code gets wrong. Money is compared in integer cents.
 */

import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';

import { logger } from '../common/logger.util';
import {
  PaymentDetailsCryptoError,
  PaymentDetailsKeyError,
  decryptPaymentDetails,
} from '../common/payment-details-crypto';
import { PrismaService } from '../prisma/prisma.service';

import { ResellerCompService } from './reseller-comp.service';
import {
  BONUS_CLAIM_STATUS,
  CODE_STATUS,
  CONTRACT_STATUS,
  MIN_REFUND_EVIDENCE_CHARS,
  RESELLER_AUDIT_ACTION,
  RESELLER_TX_OPTIONS,
  type RefundReason,
  SETTLEMENT_STATUS,
} from './reseller.constants';
import { isResellerActive, resellerOnHold } from './reseller-hold';
import { isValidTronAddress } from './tron-address';

/** Whole cents of a Prisma Decimal / number / numeric string (exact for 2-decimal amounts). */
export function toCents(value: { toString(): string } | number): number {
  return Math.round(Number(value.toString()) * 100);
}

/** `1234` -> `'12.34'`, the string Prisma accepts for a Decimal(10,2) column. */
export function centsToDecimalString(cents: number): string {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

export interface ConfirmSettlementInput {
  settlementId: string;
  adminId: string;
  expectedUnitPriceUsd: number;
  amountReceivedUsd: number;
  paidAt: Date;
  receivedCurrency: string;
  /** Recorded for the tax export only. */
  valueThb?: number;
}

export interface RefundSettlementInput {
  settlementId: string;
  adminId: string;
  reason: RefundReason;
  refundNotes: string;
}

export interface TerminateBreachInput {
  contractId: string;
  adminId: string;
  reason: string;
  /** Fraud override: also revoke funded, still-unredeemed ACTIVE codes (Clause 9.5). */
  revokeUnredeemedActive: boolean;
}

@Injectable()
export class ResellerAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly comp: ResellerCompService
  ) {}

  /**
   * PENDING_VERIFICATION -> CONFIRMED and PENDING_PAYMENT -> ACTIVE for the bound codes, atomically.
   */
  async confirmSettlement(input: ConfirmSettlementInput): Promise<{
    settlementId: string;
    status: 'CONFIRMED';
    unlockedCodes: number;
  }> {
    const now = new Date();

    return this.prisma.$transaction(async (tx) => {
      const settlement = await tx.resellerSettlement.findUnique({
        where: { id: input.settlementId },
      });
      if (!settlement) {
        throw new NotFoundException({ error: 'Settlement not found' });
      }
      if (settlement.status !== SETTLEMENT_STATUS.PENDING_VERIFICATION) {
        throw new ConflictException({
          error: 'Only a settlement waiting for verification can be confirmed',
          code: 'SETTLEMENT_NOT_PENDING',
        });
      }

      // Unlocking would hand a reseller on hold new codes to sell: the settlement stays waiting.
      const profile = await tx.resellerProfile.findUnique({
        where: { id: settlement.resellerId },
        select: { status: true },
      });
      if (!isResellerActive(profile?.status)) {
        throw resellerOnHold(
          'The reseller account is not active; the settlement is not confirmed'
        );
      }

      const contract = await tx.resellerContract.findUnique({
        where: { id: settlement.contractId },
      });
      if (
        !contract ||
        contract.resellerId !== settlement.resellerId ||
        contract.status !== CONTRACT_STATUS.ACTIVE ||
        contract.endDate.getTime() <= now.getTime()
      ) {
        throw new ConflictException({
          error: 'The contract is not active',
          code: 'CONTRACT_NOT_ACTIVE',
        });
      }

      // The operator saw this unit price on screen; the contract and the stamped settlement must
      // still say the same (CONTRACT_LOCKED only, so all three are equal unless something moved).
      const expectedCents = toCents(input.expectedUnitPriceUsd);
      if (
        expectedCents !== toCents(contract.wholesalePriceUsd) ||
        expectedCents !== toCents(settlement.unitWholesalePriceUsd)
      ) {
        throw new ConflictException({
          error: 'The unit price changed since this settlement was opened',
          code: 'PRICE_CHANGED',
        });
      }

      // Zero shortfall waiver (Decision 5): the cash received must cover the whole total.
      const receivedCents = toCents(input.amountReceivedUsd);
      if (receivedCents < toCents(settlement.totalAmountUsd)) {
        throw new UnprocessableEntityException({
          error: 'The amount received is below the amount due',
          code: 'UNDERPAID',
        });
      }

      // The anti-replay anchor the CHECK constraint also requires.
      if (
        !settlement.externalTransactionRef &&
        !settlement.proofSlipSha256 &&
        !settlement.stripeCheckoutSessionId
      ) {
        throw new UnprocessableEntityException({
          error: 'The settlement has no payment reference or proof slip',
          code: 'NO_PAYMENT_EVIDENCE',
        });
      }

      const confirmed = await tx.resellerSettlement.updateMany({
        where: {
          id: settlement.id,
          status: SETTLEMENT_STATUS.PENDING_VERIFICATION,
        },
        data: {
          status: SETTLEMENT_STATUS.CONFIRMED,
          amountReceivedUsd: centsToDecimalString(receivedCents),
          receivedCurrency: input.receivedCurrency,
          ...(input.valueThb === undefined
            ? {}
            : { valueThb: input.valueThb.toFixed(2) }),
          paidAt: input.paidAt,
          verifiedBy: input.adminId,
          verifiedAt: now,
        },
      });
      if (confirmed.count !== 1) {
        throw new ConflictException({
          error: 'The settlement was changed by someone else',
          code: 'SETTLEMENT_NOT_PENDING',
        });
      }

      const unlocked = await tx.resellerCode.updateMany({
        where: {
          settlementId: settlement.id,
          contractId: contract.id,
          resellerId: contract.resellerId,
          status: CODE_STATUS.PENDING_PAYMENT,
        },
        data: {
          status: CODE_STATUS.ACTIVE,
          settledWholesalePriceUsd: settlement.unitWholesalePriceUsd,
          retailReferencePriceUsd: contract.retailPriceUsd,
          unlockedAt: now,
          unlockedBy: input.adminId,
        },
      });
      if (unlocked.count !== settlement.codeCount) {
        // Throwing rolls the CONFIRMED update back with it.
        throw new ConflictException({
          error:
            'The bound codes are no longer all waiting for payment; nothing was unlocked',
          code: 'UNLOCK_COUNT_MISMATCH',
        });
      }

      await tx.resellerAuditLog.create({
        data: {
          resellerId: settlement.resellerId,
          actorId: input.adminId,
          actorRole: 'ADMIN',
          action: RESELLER_AUDIT_ACTION.SETTLEMENT_CONFIRMED,
          entityType: 'ResellerSettlement',
          entityId: settlement.id,
          metadata: {
            reference: settlement.reference,
            contractId: contract.id,
            codeCount: settlement.codeCount,
            unlockedCodes: unlocked.count,
            totalAmountUsd: settlement.totalAmountUsd.toString(),
            amountReceivedUsd: centsToDecimalString(receivedCents),
            receivedCurrency: input.receivedCurrency,
          },
        },
      });

      return {
        settlementId: settlement.id,
        status: 'CONFIRMED' as const,
        unlockedCodes: unlocked.count,
      };
    }, RESELLER_TX_OPTIONS);
  }

  /** Clause 4.2: CONFIRMED -> REFUNDED, still-ACTIVE codes -> REVOKED. */
  async refundSettlement(input: RefundSettlementInput): Promise<{
    settlementId: string;
    status: 'REFUNDED';
    revokedCodes: number;
    redeemedCodesKept: number;
  }> {
    const now = new Date();

    return this.prisma.$transaction(async (tx) => {
      const settlement = await tx.resellerSettlement.findUnique({
        where: { id: input.settlementId },
      });
      if (!settlement) {
        throw new NotFoundException({ error: 'Settlement not found' });
      }
      if (settlement.status !== SETTLEMENT_STATUS.CONFIRMED) {
        throw new ConflictException({
          error: 'Only a confirmed settlement can be refunded',
          code: 'SETTLEMENT_NOT_CONFIRMED',
        });
      }

      const redeemed = await tx.resellerCode.count({
        where: {
          settlementId: settlement.id,
          status: CODE_STATUS.REDEEMED,
        },
      });
      if (redeemed > 0) {
        if (input.reason !== 'TECHNICAL_DEFECT') {
          throw new ConflictException({
            error: 'Some covered codes are already redeemed',
            code: 'CODES_ALREADY_REDEEMED',
          });
        }
        if (input.refundNotes.trim().length < MIN_REFUND_EVIDENCE_CHARS) {
          throw new UnprocessableEntityException({
            error: 'A refund after redemption needs the evidence in the notes',
            code: 'REFUND_EVIDENCE_REQUIRED',
          });
        }
      }

      const refunded = await tx.resellerSettlement.updateMany({
        where: { id: settlement.id, status: SETTLEMENT_STATUS.CONFIRMED },
        data: {
          status: SETTLEMENT_STATUS.REFUNDED,
          refundedAt: now,
          refundedBy: input.adminId,
          refundReason: input.reason,
          refundNotes: input.refundNotes,
        },
      });
      if (refunded.count !== 1) {
        throw new ConflictException({
          error: 'The settlement was changed by someone else',
          code: 'SETTLEMENT_NOT_CONFIRMED',
        });
      }

      const revoked = await tx.resellerCode.updateMany({
        where: { settlementId: settlement.id, status: CODE_STATUS.ACTIVE },
        data: {
          status: CODE_STATUS.REVOKED,
          revokedAt: now,
          revokedBy: input.adminId,
          revokeReason: `SETTLEMENT_REFUNDED:${input.reason}`,
        },
      });

      await tx.resellerAuditLog.create({
        data: {
          resellerId: settlement.resellerId,
          actorId: input.adminId,
          actorRole: 'ADMIN',
          action: RESELLER_AUDIT_ACTION.SETTLEMENT_REFUNDED,
          entityType: 'ResellerSettlement',
          entityId: settlement.id,
          metadata: {
            reference: settlement.reference,
            reason: input.reason,
            revokedCodes: revoked.count,
            redeemedCodesKept: redeemed,
          },
        },
      });

      return {
        settlementId: settlement.id,
        status: 'REFUNDED' as const,
        revokedCodes: revoked.count,
        redeemedCodesKept: redeemed,
      };
    }, RESELLER_TX_OPTIONS);
  }

  /**
   * Clause 9.4: immediate TERMINATED_BREACH. Unfunded stock is revoked, REDEEMED users and funded
   * ACTIVE codes stay (unless the fraud override is set), and the creator's comp PRO plan ends.
   * Unpaid View Bonus claims (SUBMITTED / APPROVED) are held in UNDER_REVIEW for an admin decision
   * (design L10, Milestone 4); a PAID or REJECTED claim is final and untouched.
   */
  async terminateForBreach(input: TerminateBreachInput): Promise<{
    contractId: string;
    status: 'TERMINATED_BREACH';
    revokedPendingCodes: number;
    revokedActiveCodes: number;
    settlementsFlagged: number;
    bonusClaimsHeld: number;
    /** APPROVED claims left in a monthly payout batch (View Bonus v2 M4). */
    bonusClaimsInPayout: number;
    compRevoked: boolean;
  }> {
    const now = new Date();

    return this.prisma.$transaction(async (tx) => {
      const contract = await tx.resellerContract.findUnique({
        where: { id: input.contractId },
        select: {
          id: true,
          resellerId: true,
          status: true,
          reseller: { select: { userId: true } },
        },
      });
      if (!contract) {
        throw new NotFoundException({ error: 'Contract not found' });
      }
      if (
        contract.status !== CONTRACT_STATUS.ACTIVE &&
        contract.status !== CONTRACT_STATUS.SCHEDULED
      ) {
        throw new ConflictException({
          error: 'Only an active or scheduled contract can be terminated',
          code: 'CONTRACT_NOT_TERMINABLE',
        });
      }

      const terminated = await tx.resellerContract.updateMany({
        where: {
          id: contract.id,
          status: { in: [CONTRACT_STATUS.ACTIVE, CONTRACT_STATUS.SCHEDULED] },
        },
        data: {
          status: CONTRACT_STATUS.TERMINATED_BREACH,
          terminatedAt: now,
          terminatedBy: input.adminId,
          terminationReason: input.reason,
        },
      });
      if (terminated.count !== 1) {
        throw new ConflictException({
          error: 'The contract was changed by someone else',
          code: 'CONTRACT_NOT_TERMINABLE',
        });
      }

      const revokeReason = 'CONTRACT_TERMINATED_BREACH';
      const pending = await tx.resellerCode.updateMany({
        where: {
          contractId: contract.id,
          status: CODE_STATUS.PENDING_PAYMENT,
        },
        data: {
          status: CODE_STATUS.REVOKED,
          revokedAt: now,
          revokedBy: input.adminId,
          revokeReason,
        },
      });

      let activeRevoked = 0;
      if (input.revokeUnredeemedActive) {
        const active = await tx.resellerCode.updateMany({
          where: { contractId: contract.id, status: CODE_STATUS.ACTIVE },
          data: {
            status: CODE_STATUS.REVOKED,
            revokedAt: now,
            revokedBy: input.adminId,
            revokeReason: `${revokeReason}:FRAUD_OVERRIDE`,
          },
        });
        activeRevoked = active.count;
      }

      // A remittance still waiting for verification can no longer unlock anything: park it for
      // an admin to reject or refund by hand, instead of leaving a confirm that cannot succeed.
      const flagged = await tx.resellerSettlement.updateMany({
        where: {
          contractId: contract.id,
          status: SETTLEMENT_STATUS.PENDING_VERIFICATION,
        },
        data: {
          status: SETTLEMENT_STATUS.NEEDS_REVIEW,
          needsReviewReason: revokeReason,
        },
      });

      // Design L10: unpaid bonus claims wait for an admin decision (APPROVE / PAY / REJECT all
      // start from UNDER_REVIEW); a PAID or REJECTED claim is final. A claim in an in-flight
      // monthly payout item stays as it is (View Bonus v2 M4): its money may already be moving,
      // and Wise's webhook settles or releases it. Cancel the batch first to pull it back.
      const held = await tx.resellerViewBonusClaim.updateMany({
        where: {
          contractId: contract.id,
          status: {
            in: [BONUS_CLAIM_STATUS.SUBMITTED, BONUS_CLAIM_STATUS.APPROVED],
          },
          payoutItemId: null,
        },
        data: { status: BONUS_CLAIM_STATUS.UNDER_REVIEW },
      });
      const inPayout = await tx.resellerViewBonusClaim.count({
        where: {
          contractId: contract.id,
          status: BONUS_CLAIM_STATUS.APPROVED,
          payoutItemId: { not: null },
        },
      });

      const compRevoked = await this.comp.revokeInTransaction(
        tx,
        {
          userId: contract.reseller.userId,
          contractId: contract.id,
          reason: 'CONTRACT_TERMINATED_BREACH',
        },
        now
      );

      await tx.resellerAuditLog.create({
        data: {
          resellerId: contract.resellerId,
          actorId: input.adminId,
          actorRole: 'ADMIN',
          action: RESELLER_AUDIT_ACTION.CONTRACT_TERMINATED_BREACH,
          entityType: 'ResellerContract',
          entityId: contract.id,
          metadata: {
            reason: input.reason,
            revokedPendingCodes: pending.count,
            revokedActiveCodes: activeRevoked,
            fraudOverride: input.revokeUnredeemedActive,
            settlementsFlagged: flagged.count,
            bonusClaimsHeld: held.count,
            bonusClaimsInPayout: inPayout,
            compRevoked,
          },
        },
      });

      return {
        contractId: contract.id,
        status: 'TERMINATED_BREACH' as const,
        revokedPendingCodes: pending.count,
        revokedActiveCodes: activeRevoked,
        settlementsFlagged: flagged.count,
        bonusClaimsHeld: held.count,
        bonusClaimsInPayout: inPayout,
        compRevoked,
      };
    }, RESELLER_TX_OPTIONS);
  }

  /**
   * Decrypts a reseller's payout details for ONE admin who just passed the step-up. The audit row
   * is written before the plaintext leaves: if it cannot be written, nothing is revealed. The
   * plaintext is never logged and never cached (this route carries no idempotency interceptor).
   */
  async revealPayoutDetails(input: {
    resellerId: string;
    adminId: string;
  }): Promise<{ payoutMethod: string; details: unknown }> {
    const profile = await this.prisma.resellerProfile.findUnique({
      where: { id: input.resellerId },
      select: {
        id: true,
        payoutMethod: true,
        payoutDetailsEncrypted: true,
      },
    });
    if (!profile) {
      throw new NotFoundException({ error: 'Reseller not found' });
    }
    if (!profile.payoutDetailsEncrypted) {
      throw new NotFoundException({
        error: 'This reseller has no payout details on file',
        code: 'NO_PAYOUT_DETAILS',
      });
    }

    let details: unknown;
    try {
      details = decryptPaymentDetails(profile.payoutDetailsEncrypted);
    } catch (error) {
      // Never carries the key or the value; the class name is enough to tell the two apart.
      logger.error('[reseller] payout details could not be read', {
        resellerId: profile.id,
        cause:
          error instanceof PaymentDetailsKeyError ||
          error instanceof PaymentDetailsCryptoError
            ? error.name
            : 'unknown',
      });
      throw new InternalServerErrorException({
        error: 'The payout details could not be read',
        code: 'PAYOUT_DETAILS_UNREADABLE',
      });
    }

    try {
      await this.prisma.resellerAuditLog.create({
        data: {
          resellerId: profile.id,
          actorId: input.adminId,
          actorRole: 'ADMIN',
          action: RESELLER_AUDIT_ACTION.PAYOUT_DETAILS_REVEALED,
          entityType: 'ResellerProfile',
          entityId: profile.id,
          metadata: { payoutMethod: profile.payoutMethod },
        },
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      logger.error('[reseller] payout reveal audit row failed', {
        resellerId: profile.id,
      });
      throw new InternalServerErrorException({
        error: 'The reveal could not be recorded, so nothing was shown',
        code: 'AUDIT_WRITE_FAILED',
      });
    }

    return { payoutMethod: profile.payoutMethod, details };
  }

  /**
   * Sets (or, with `null`, clears) the TRC-20 wallet the View Bonus is paid to. Runs behind the
   * Step-Up, because a swapped wallet redirects real USDT. The change and its audit row are one
   * transaction, so a wallet never changes unrecorded. The audit row says THAT the wallet changed
   * and whether it was cleared, never the address. Re-sending the stored value changes nothing and
   * writes nothing. The caller has already checked the address; this method checks it again.
   */
  async setPayoutWallet(input: {
    resellerId: string;
    adminId: string;
    payoutWalletTrc20: string | null;
  }): Promise<{ resellerId: string; changed: boolean; cleared: boolean }> {
    if (input.payoutWalletTrc20 !== null) {
      if (!isValidTronAddress(input.payoutWalletTrc20)) {
        throw new BadRequestException({
          error: 'Not a valid TRC-20 address',
          code: 'INVALID_TRON_ADDRESS',
        });
      }
    }

    return this.prisma.$transaction(async (tx) => {
      const profile = await tx.resellerProfile.findUnique({
        where: { id: input.resellerId },
        select: { id: true, payoutWalletTrc20: true },
      });
      if (!profile) {
        throw new NotFoundException({ error: 'Reseller not found' });
      }

      const previous = profile.payoutWalletTrc20 ?? null;
      const cleared = input.payoutWalletTrc20 === null;
      if (previous === input.payoutWalletTrc20) {
        return { resellerId: profile.id, changed: false, cleared };
      }

      await tx.resellerProfile.update({
        where: { id: profile.id },
        data: { payoutWalletTrc20: input.payoutWalletTrc20 },
        select: { id: true },
      });
      await tx.resellerAuditLog.create({
        data: {
          resellerId: profile.id,
          actorId: input.adminId,
          actorRole: 'ADMIN',
          action: RESELLER_AUDIT_ACTION.PAYOUT_WALLET_UPDATED,
          entityType: 'ResellerProfile',
          entityId: profile.id,
          metadata: { cleared, hadPrevious: previous !== null },
        },
      });
      return { resellerId: profile.id, changed: true, cleared };
    }, RESELLER_TX_OPTIONS);
  }
}
