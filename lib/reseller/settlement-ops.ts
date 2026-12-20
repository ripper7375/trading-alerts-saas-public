/**
 * Wholesale settlements, the monolith half (Milestone 3, design 5.3.B, C-10).
 *
 * `createSettlement` is step 1 of the two-step unlock: it records the remittance evidence (an
 * optional slip image under `reseller-slips/` and / or an external transaction reference; for USDT
 * the TXID and the sending wallet), stamps the 10:00 ICT activation batch (Milestone 6a),
 * the contract's unit price and total, and BINDS the chosen PENDING_PAYMENT codes to the new
 * settlement. It spends no Step-Up token and unlocks nothing. Confirm and refund (step 2) run in
 * money-service behind the Step-Up guard; `rejectSettlement` is also here (it moves no money).
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';

import { AdminApiError } from './admin-api';
import type { z } from 'zod';
import type { createSettlementSchema } from './admin-schemas';
import { RESELLER_ADMIN_ACTION, writeResellerAudit } from './audit';
import { RESELLER_CODE_ALPHABET } from './code-generator';
import { computeIctCutoffBatch } from './cutoff';
import { serializeResellerSettlement } from './serializers';
import {
  RESELLER_PREFIXES,
  checkSlipImage,
  deleteResellerObject,
  putResellerObject,
  slipKey,
  slipSha256,
} from './storage';
import {
  SOURCE_WALLET_MISMATCH,
  TRC20_NETWORK,
  USDT_TRC20_METHOD,
} from './usdt';
import { randomInt } from 'crypto';

export type CreateSettlementInput = z.infer<typeof createSettlementSchema>;

export interface CreateSettlementOptions {
  /** Who is acting (default: an admin). */
  actorRole?: 'RESELLER';
  remittedAt?: Date;
}

function newReference(): string {
  let suffix = '';
  for (let i = 0; i < 10; i += 1) {
    suffix += RESELLER_CODE_ALPHABET.charAt(
      randomInt(RESELLER_CODE_ALPHABET.length)
    );
  }
  return `RS${suffix}`;
}

const toCents = (value: { toString(): string }): number =>
  Math.round(Number(value.toString()) * 100);

const centsString = (cents: number): string =>
  `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;

export async function createSettlement(
  resellerId: string,
  input: CreateSettlementInput,
  slip: Uint8Array | null,
  actorId: string,
  ipAddress: string | null,
  options: CreateSettlementOptions = {}
) {
  if (!slip && !input.externalTransactionRef) {
    throw new AdminApiError(
      400,
      'PAYMENT_EVIDENCE_REQUIRED',
      'Attach the payment slip or enter the transaction reference'
    );
  }

  let slipInfo: {
    contentType: string;
    extension: string;
    sha256: string;
  } | null = null;
  if (slip) {
    const check = checkSlipImage(slip);
    if (!check.ok) {
      throw new AdminApiError(
        check.reason === 'TOO_LARGE' ? 413 : 400,
        check.reason === 'TOO_LARGE' ? 'FILE_TOO_LARGE' : 'NOT_AN_IMAGE',
        check.reason === 'TOO_LARGE'
          ? 'The slip is larger than 4 MB'
          : 'The slip must be a JPEG, PNG or WebP image'
      );
    }
    slipInfo = {
      contentType: check.contentType,
      extension: check.extension,
      sha256: slipSha256(slip),
    };
  }

  const uniqueIds = [...new Set(input.codeIds)];
  if (uniqueIds.length !== input.codeIds.length) {
    throw new AdminApiError(400, 'INVALID_INPUT', 'A code is listed twice');
  }

  const reference = newReference();
  const key =
    slip && slipInfo ? slipKey(reference, slip, slipInfo.extension) : null;
  if (slip && slipInfo && key) {
    await putResellerObject({
      key,
      prefix: RESELLER_PREFIXES.slips,
      body: slip,
      contentType: slipInfo.contentType,
    });
  }

  try {
    const row = await prisma.$transaction(
      async (tx) => {
        const now = new Date();
        const profile = await tx.resellerProfile.findUnique({
          where: { id: resellerId },
          select: { id: true, status: true, registeredTronWallet: true },
        });
        if (!profile)
          throw new AdminApiError(404, 'NOT_FOUND', 'Reseller not found');
        if (profile.status !== 'ACTIVE') {
          throw new AdminApiError(
            409,
            'RESELLER_NOT_ACTIVE',
            'The reseller is not active'
          );
        }
        const contract = await tx.resellerContract.findUnique({
          where: { id: input.contractId },
        });
        if (!contract || contract.resellerId !== resellerId) {
          throw new AdminApiError(404, 'NOT_FOUND', 'Contract not found');
        }
        if (
          contract.status !== 'ACTIVE' ||
          contract.endDate.getTime() <= now.getTime()
        ) {
          throw new AdminApiError(
            409,
            'CONTRACT_NOT_ACTIVE',
            'The contract is not active'
          );
        }

        const available = await tx.resellerCode.count({
          where: {
            id: { in: uniqueIds },
            resellerId,
            contractId: contract.id,
            status: 'PENDING_PAYMENT',
            settlementId: null,
            pendingExpiresAt: { gt: now },
          },
        });
        if (available !== uniqueIds.length) {
          throw new AdminApiError(
            409,
            'CODES_NOT_AVAILABLE',
            'Some codes are not unpaid stock of this contract, or are already on a settlement'
          );
        }

        const unitCents = toCents(contract.wholesalePriceUsd);
        const isUsdt = input.paymentMethod === USDT_TRC20_METHOD;
        const sourceAddress = isUsdt ? (input.sourceAddress ?? null) : null;
        const walletMismatch = Boolean(
          sourceAddress &&
            profile.registeredTronWallet &&
            sourceAddress !== profile.registeredTronWallet
        );
        const settlement = await tx.resellerSettlement.create({
          data: {
            reference,
            resellerId,
            contractId: contract.id,
            paymentMethod: input.paymentMethod,
            externalTransactionRef: input.externalTransactionRef ?? null,
            cryptoNetwork: isUsdt ? TRC20_NETWORK : null,
            txSourceAddress: sourceAddress,
            needsReviewReason: walletMismatch ? SOURCE_WALLET_MISMATCH : null,
            remittedAt: options.remittedAt ?? null,
            cutoffBatchDate: computeIctCutoffBatch(now),
            codeCount: uniqueIds.length,
            unitWholesalePriceUsd: contract.wholesalePriceUsd,
            totalAmountUsd: centsString(unitCents * uniqueIds.length),
            currency: 'USD',
            priceSource: 'CONTRACT_LOCKED',
            priceResolvedAt: now,
            status: 'PENDING_VERIFICATION',
            proofSlipKey: key,
            proofSlipSha256: slipInfo?.sha256 ?? null,
            notes: input.notes ?? null,
          },
        });

        const bound = await tx.resellerCode.updateMany({
          where: {
            id: { in: uniqueIds },
            resellerId,
            contractId: contract.id,
            status: 'PENDING_PAYMENT',
            settlementId: null,
          },
          data: { settlementId: settlement.id },
        });
        if (bound.count !== uniqueIds.length) {
          throw new AdminApiError(
            409,
            'CODES_NOT_AVAILABLE',
            'The codes changed while the settlement was being created'
          );
        }

        await writeResellerAudit(tx, {
          resellerId,
          actorId,
          ...(options.actorRole ? { actorRole: options.actorRole } : {}),
          action: RESELLER_ADMIN_ACTION.SETTLEMENT_CREATED,
          entityType: 'ResellerSettlement',
          entityId: settlement.id,
          metadata: {
            reference,
            codeCount: uniqueIds.length,
            paymentMethod: input.paymentMethod,
            withSlip: slipInfo !== null,
            ...(walletMismatch ? { warning: SOURCE_WALLET_MISMATCH } : {}),
          },
          ipAddress,
        });
        return settlement;
      },
      { maxWait: 5_000, timeout: 20_000 }
    );
    return serializeResellerSettlement(row);
  } catch (error) {
    if (key) {
      await deleteResellerObject({
        key,
        prefix: RESELLER_PREFIXES.slips,
      }).catch(() => undefined);
    }
    if ((error as { code?: string }).code === 'P2002') {
      throw new AdminApiError(
        409,
        'DUPLICATE_PAYMENT_PROOF',
        'That transaction reference or slip was already used on another settlement'
      );
    }
    throw error;
  }
}

/** How far back a reseller may date a transfer they submit. */
const REMITTED_AT_MAX_AGE_MS = 90 * 86_400_000;
const CLOCK_SKEW_MS = 5 * 60_000;

/**
 * The reseller's own USDT submission (Milestone 6a): the same write as the admin's, against the
 * reseller's ACTIVE contract, with the TXID as the evidence. It unlocks nothing: the admin still
 * checks the transfer on chain and confirms with Step-Up. `resellerId` comes from the session.
 */
export async function submitUsdtSettlement(args: {
  resellerId: string;
  actorId: string;
  codeIds: string[];
  txid: string;
  sourceAddress?: string;
  remittedAt?: Date;
  ipAddress: string | null;
}) {
  const now = Date.now();
  if (
    args.remittedAt &&
    (args.remittedAt.getTime() > now + CLOCK_SKEW_MS ||
      args.remittedAt.getTime() < now - REMITTED_AT_MAX_AGE_MS)
  ) {
    throw new AdminApiError(
      400,
      'INVALID_REMITTED_AT',
      'The transfer date must be in the last 90 days'
    );
  }
  const contract = await prisma.resellerContract.findFirst({
    where: { resellerId: args.resellerId, status: 'ACTIVE' },
    select: { id: true },
  });
  if (!contract) {
    throw new AdminApiError(
      409,
      'CONTRACT_NOT_ACTIVE',
      'The contract is not active'
    );
  }
  return createSettlement(
    args.resellerId,
    {
      contractId: contract.id,
      paymentMethod: USDT_TRC20_METHOD,
      externalTransactionRef: args.txid,
      codeIds: args.codeIds,
      ...(args.sourceAddress ? { sourceAddress: args.sourceAddress } : {}),
    },
    null,
    args.actorId,
    args.ipAddress,
    {
      actorRole: 'RESELLER',
      ...(args.remittedAt ? { remittedAt: args.remittedAt } : {}),
    }
  );
}

/**
 * Marks a settlement REJECTED and releases its codes (`settlementId = null`) so they can be bound
 * to a corrected resubmission; the partial unique indexes ignore REJECTED rows. `verifiedAt` /
 * `verifiedBy` record the DECISION (the 90-day slip retention counts from it).
 */
export async function rejectSettlement(
  settlementId: string,
  reason: string,
  adminId: string,
  ipAddress: string | null
) {
  return prisma.$transaction(async (tx) => {
    const settlement = await tx.resellerSettlement.findUnique({
      where: { id: settlementId },
      select: { id: true, resellerId: true, status: true, reference: true },
    });
    if (!settlement)
      throw new AdminApiError(404, 'NOT_FOUND', 'Settlement not found');
    if (!['PENDING_VERIFICATION', 'NEEDS_REVIEW'].includes(settlement.status)) {
      throw new AdminApiError(
        409,
        'SETTLEMENT_NOT_PENDING',
        'Only an open settlement can be rejected'
      );
    }
    const now = new Date();
    const moved = await tx.resellerSettlement.updateMany({
      where: {
        id: settlementId,
        status: { in: ['PENDING_VERIFICATION', 'NEEDS_REVIEW'] },
      },
      data: {
        status: 'REJECTED',
        rejectReason: reason,
        verifiedBy: adminId,
        verifiedAt: now,
      },
    });
    if (moved.count !== 1) {
      throw new AdminApiError(
        409,
        'SETTLEMENT_NOT_PENDING',
        'The settlement changed'
      );
    }
    const released = await tx.resellerCode.updateMany({
      where: { settlementId, status: 'PENDING_PAYMENT' },
      data: { settlementId: null },
    });
    await writeResellerAudit(tx, {
      resellerId: settlement.resellerId,
      actorId: adminId,
      action: RESELLER_ADMIN_ACTION.SETTLEMENT_REJECTED,
      entityType: 'ResellerSettlement',
      entityId: settlementId,
      metadata: {
        reference: settlement.reference,
        releasedCodes: released.count,
      },
      ipAddress,
    });
    return {
      id: settlementId,
      status: 'REJECTED' as const,
      releasedCodes: released.count,
    };
  });
}
