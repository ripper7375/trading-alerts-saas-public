/**
 * Reseller code inventory behind `/api/admin/resellers/[id]/batches`, `/codes` and
 * `/codes/[codeId]/revoke` (Milestone 3, design 5.1, 7.1).
 *
 * Issuing is the monolith's job only (money-service has no INSERT on `ResellerCode`). A batch is
 * 5..10 codes, born PENDING_PAYMENT (the `reseller_code_guard` trigger refuses anything else),
 * bounded by the contract's `maxUnpaidCodes`, and issued only while `contract.status === 'ACTIVE'
 * && contract.endDate > now` (cron lag protection, B-10).
 */

import 'server-only';

import { Prisma } from '.prisma/non-market-client';

import { prisma } from '@/lib/db/prisma';

import { AdminApiError } from './admin-api';
import type {
  IssueBatchInputType,
  RevokeCodeInputType,
} from './inventory-types';
import { RESELLER_ADMIN_ACTION, writeResellerAudit } from './audit';
import { generateResellerCode } from './code-generator';
import { getResellerSettings } from './config';
import { serializeResellerCode } from './serializers';
import { effectiveUnpaidCap } from './trusted';
import { toCsv } from './urls';

const DAY_MS = 86_400_000;
const CSV_ROW_LIMIT = 5000;

export async function issueBatch(
  resellerId: string,
  input: IssueBatchInputType,
  adminId: string,
  ipAddress: string | null
) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      return await issueBatchOnce(resellerId, input, adminId, ipAddress);
    } catch (error) {
      // a random code collided with an existing one (astronomically rare): draw new codes
      if ((error as { code?: string }).code === 'P2002' && attempt < 2)
        continue;
      throw error;
    }
  }
  throw new AdminApiError(409, 'DUPLICATE', 'Could not allocate unique codes');
}

async function issueBatchOnce(
  resellerId: string,
  input: IssueBatchInputType,
  adminId: string,
  ipAddress: string | null
) {
  return prisma.$transaction(
    async (tx) => {
      // Serialize issuers of this reseller: the unpaid-stock cap and the sequence counter.
      await tx.$queryRaw(
        Prisma.sql`SELECT "id" FROM "ResellerProfile" WHERE "id" = ${resellerId} FOR UPDATE`
      );
      const profile = await tx.resellerProfile.findUnique({
        where: { id: resellerId },
        select: {
          id: true,
          status: true,
          partnerHandle: true,
          raisedUnpaidCap: true,
          publicListing: {
            select: {
              isPublished: true,
              publicContactChannel: true,
              publicContactHandle: true,
            },
          },
        },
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
      // An accepted appeal the reseller has not paid back stops new stock.
      const debts = await tx.resellerProblemCase.count({
        where: { resellerId, debtUsd: { not: null }, debtSettledAt: null },
      });
      if (debts > 0) {
        throw new AdminApiError(
          409,
          'RESELLER_HAS_UNPAID_DEBT',
          'The reseller owes DavinTrade for an accepted appeal'
        );
      }

      const now = new Date();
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

      // A buyer who registers a code is told to reach the reseller: there must be a way.
      const { settings } = await getResellerSettings(tx);
      const listing = profile.publicListing;
      if (
        settings.claimEnabled.value === true &&
        !(
          listing?.isPublished &&
          listing.publicContactChannel &&
          listing.publicContactHandle
        )
      ) {
        throw new AdminApiError(
          409,
          'PUBLIC_CONTACT_REQUIRED',
          'Publish a contact channel and handle for this reseller before issuing codes'
        );
      }

      const unpaid = await tx.resellerCode.count({
        where: { contractId: contract.id, status: 'PENDING_PAYMENT' },
      });
      const limit = effectiveUnpaidCap(
        contract.maxUnpaidCodes,
        profile.raisedUnpaidCap
      );
      if (unpaid + input.count > limit) {
        throw new AdminApiError(
          409,
          'MAX_UNPAID_EXCEEDED',
          'That would exceed the unpaid-code limit of this reseller',
          { unpaid, requested: input.count, limit }
        );
      }

      const batchNumber =
        (await tx.resellerCodeBatch.count({
          where: { contractId: contract.id },
        })) + 1;
      const batch = await tx.resellerCodeBatch.create({
        data: {
          resellerId,
          contractId: contract.id,
          batchLabel: `BATCH-${String(batchNumber).padStart(2, '0')}`,
          codeCount: input.count,
          issuedBy: adminId,
          notes: input.notes ?? null,
        },
      });

      const advanced = await tx.resellerProfile.update({
        where: { id: resellerId },
        data: { nextCodeSequence: { increment: input.count } },
        select: { nextCodeSequence: true },
      });
      const first = advanced.nextCodeSequence - input.count + 1;
      const pendingExpiresAt = new Date(
        now.getTime() + contract.pendingCodeTtlDays * DAY_MS
      );

      const seen = new Set<string>();
      const rows = Array.from({ length: input.count }, (_, i) => {
        let code = generateResellerCode(profile.partnerHandle);
        while (seen.has(code))
          code = generateResellerCode(profile.partnerHandle);
        seen.add(code);
        return {
          code,
          sequenceLabel: `${profile.partnerHandle}-${String(first + i).padStart(3, '0')}`,
          resellerId,
          contractId: contract.id,
          batchId: batch.id,
          status: 'PENDING_PAYMENT',
          durationDays: contract.codeDurationDays,
          pendingExpiresAt,
        };
      });
      await tx.resellerCode.createMany({ data: rows });

      await writeResellerAudit(tx, {
        resellerId,
        actorId: adminId,
        action: RESELLER_ADMIN_ACTION.BATCH_ISSUED,
        entityType: 'ResellerCodeBatch',
        entityId: batch.id,
        // sequence labels only: never a plaintext code in the audit trail
        metadata: {
          contractId: contract.id,
          count: input.count,
          firstLabel: rows[0]?.sequenceLabel ?? null,
          lastLabel: rows[rows.length - 1]?.sequenceLabel ?? null,
        },
        ipAddress,
      });

      const created = await tx.resellerCode.findMany({
        where: { batchId: batch.id },
        orderBy: { sequenceLabel: 'asc' },
      });
      return {
        batch: {
          id: batch.id,
          batchLabel: batch.batchLabel,
          codeCount: batch.codeCount,
          contractId: contract.id,
          createdAt: batch.createdAt.toISOString(),
        },
        codes: created.map(serializeResellerCode),
      };
    },
    { maxWait: 5_000, timeout: 20_000 }
  );
}

export interface CodeListFilter {
  status?: string;
  contractId?: string;
  batchId?: string;
}

const CODE_STATUSES = [
  'PENDING_PAYMENT',
  'ACTIVE',
  'REDEEMED',
  'REVOKED',
  'EXPIRED',
];

export function parseCodeFilter(url: URL): CodeListFilter {
  const status = url.searchParams.get('status') ?? undefined;
  const contractId = url.searchParams.get('contractId') ?? undefined;
  const batchId = url.searchParams.get('batchId') ?? undefined;
  if (status !== undefined && !CODE_STATUSES.includes(status)) {
    throw new AdminApiError(400, 'INVALID_INPUT', 'Unknown status filter');
  }
  return {
    ...(status ? { status } : {}),
    ...(contractId ? { contractId } : {}),
    ...(batchId ? { batchId } : {}),
  };
}

export async function listCodes(
  resellerId: string,
  filter: CodeListFilter,
  page: number,
  pageSize: number
) {
  const where: Prisma.ResellerCodeWhereInput = { resellerId, ...filter };
  const [total, rows] = await Promise.all([
    prisma.resellerCode.count({ where }),
    prisma.resellerCode.findMany({
      where,
      // the record-payment form loads one page of unpaid codes: waiting buyers come first
      orderBy: [
        ...(filter.status === 'PENDING_PAYMENT'
          ? [{ claimedAt: { sort: 'asc' as const, nulls: 'last' as const } }]
          : []),
        { createdAt: 'desc' },
        { sequenceLabel: 'asc' },
      ],
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);
  return {
    codes: rows.map(serializeResellerCode),
    pagination: {
      page,
      pageSize,
      total,
      pages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

/** The CSV of a reseller's codes (default: the PENDING_PAYMENT stock) and its audit row. */
export async function exportCodesCsv(
  resellerId: string,
  filter: CodeListFilter,
  adminId: string,
  ipAddress: string | null
): Promise<string> {
  const effective: CodeListFilter = {
    ...filter,
    status: filter.status ?? 'PENDING_PAYMENT',
  };
  const rows = await prisma.resellerCode.findMany({
    where: { resellerId, ...effective },
    orderBy: [{ createdAt: 'asc' }, { sequenceLabel: 'asc' }],
    take: CSV_ROW_LIMIT,
  });
  await writeResellerAudit(prisma, {
    resellerId,
    actorId: adminId,
    action: RESELLER_ADMIN_ACTION.CODES_EXPORTED,
    entityType: 'ResellerProfile',
    entityId: resellerId,
    metadata: { count: rows.length, status: effective.status ?? null },
    ipAddress,
  });
  return toCsv(
    ['sequence_label', 'code', 'status', 'duration_days', 'pending_expires_at'],
    rows.map((r) => [
      r.sequenceLabel,
      r.code,
      r.status,
      r.durationDays,
      r.pendingExpiresAt,
    ])
  );
}

/**
 * Takes a buyer's registration off a code (they used the wrong account), so it can be registered
 * again. A redeemed code keeps its history.
 */
export async function releaseClaim(
  codeId: string,
  reason: string,
  adminId: string,
  ipAddress: string | null
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const code = await tx.resellerCode.findUnique({
      where: { id: codeId },
      select: {
        id: true,
        resellerId: true,
        status: true,
        sequenceLabel: true,
        claimedByUserId: true,
      },
    });
    if (!code) throw new AdminApiError(404, 'NOT_FOUND', 'Code not found');
    if (
      !code.claimedByUserId ||
      (code.status !== 'PENDING_PAYMENT' && code.status !== 'ACTIVE')
    ) {
      throw new AdminApiError(
        409,
        'NOT_CLAIMED',
        'This code has no registration that can be released'
      );
    }
    const released = await tx.resellerCode.updateMany({
      where: {
        id: codeId,
        claimedByUserId: code.claimedByUserId,
        status: code.status,
      },
      data: {
        claimedByUserId: null,
        claimedAt: null,
        claimedCountry: null,
        claimBlockedNotifiedAt: null,
        claimClosedNotifiedAt: null,
      },
    });
    if (released.count !== 1) {
      throw new AdminApiError(409, 'INVALID_STATE', 'The code changed');
    }
    await writeResellerAudit(tx, {
      resellerId: code.resellerId,
      actorId: adminId,
      action: RESELLER_ADMIN_ACTION.CLAIM_RELEASED,
      entityType: 'ResellerCode',
      entityId: codeId,
      metadata: { sequenceLabel: code.sequenceLabel, reason },
      ipAddress,
    });
  });
}

export async function revokeCode(
  codeId: string,
  input: RevokeCodeInputType,
  adminId: string,
  ipAddress: string | null
) {
  return prisma.$transaction(async (tx) => {
    const code = await tx.resellerCode.findUnique({
      where: { id: codeId },
      select: {
        id: true,
        resellerId: true,
        status: true,
        sequenceLabel: true,
        settlement: { select: { status: true } },
      },
    });
    if (!code) throw new AdminApiError(404, 'NOT_FOUND', 'Code not found');

    if (code.status === 'ACTIVE') {
      if (input.basis === 'UNPAID_STOCK') {
        throw new AdminApiError(
          409,
          'ACTIVE_CODE_NEEDS_BASIS',
          'A paid code can only be revoked for a verified defect or fraud'
        );
      }
    } else if (code.status !== 'PENDING_PAYMENT') {
      throw new AdminApiError(
        409,
        'INVALID_STATE',
        'Only an unpaid or paid, unredeemed code can be revoked'
      );
    }
    if (
      code.settlement &&
      ['PENDING_VERIFICATION', 'NEEDS_REVIEW'].includes(
        code.settlement.status
      ) &&
      code.status === 'PENDING_PAYMENT'
    ) {
      throw new AdminApiError(
        409,
        'CODE_IN_OPEN_SETTLEMENT',
        'Reject the open settlement that holds this code first'
      );
    }

    const moved = await tx.resellerCode.updateMany({
      where: { id: codeId, status: code.status },
      data: {
        status: 'REVOKED',
        revokedAt: new Date(),
        revokedBy: adminId,
        revokeReason: input.reason,
      },
    });
    if (moved.count !== 1) {
      throw new AdminApiError(
        409,
        'INVALID_STATE',
        'The code changed; reload and retry'
      );
    }
    await writeResellerAudit(tx, {
      resellerId: code.resellerId,
      actorId: adminId,
      action: RESELLER_ADMIN_ACTION.CODE_REVOKED,
      entityType: 'ResellerCode',
      entityId: codeId,
      metadata: {
        sequenceLabel: code.sequenceLabel,
        from: code.status,
        basis: input.basis,
      },
      ipAddress,
    });
    return { id: codeId, status: 'REVOKED' as const };
  });
}

const SOLD_AT_FUTURE_SKEW_MS = 5 * 60_000;
const SOLD_AT_MAX_AGE_DAYS = 90;
const REPORT_SOLD_MAX_CODES = 50;

export interface ReportCodesSoldInput {
  resellerId: string;
  /** Optional narrowing: every listed code must belong to this contract. */
  contractId?: string;
  codeIds: string[];
  /** When the money was collected from the end user; defaults to now. */
  soldAt?: Date;
  actorId: string;
  actorRole: 'ADMIN' | 'RESELLER';
  ipAddress: string | null;
  /** Test seam for the clock. */
  now?: Date;
}

/**
 * Stamps `ResellerCode.soldReportedAt` on unpaid stock: the reseller (or an admin on the
 * reseller's behalf) reports that the codes were sold and the end user's money collected. That
 * stamp is the anchor of the remittance SLA (Agreement 9.4): the watchlist and the
 * `reseller-sla-alerts` cron flag a code still unpaid `remittanceSlaHours` after it.
 *
 * All-or-nothing: every code must belong to the reseller (a non-owner learns nothing: 404), be
 * PENDING_PAYMENT and not reported yet (409), or nothing changes. `soldReportedAt` is not a sealed
 * column of `reseller_code_guard`, so the update is legal exactly while the code is unpaid. The
 * audit row carries sequence labels only, never a plaintext code.
 */
export async function reportCodesSold(input: ReportCodesSoldInput) {
  const now = input.now ?? new Date();
  const { resellerId, actorId, actorRole } = input;

  const unique = [...new Set(input.codeIds)];
  if (
    unique.length !== input.codeIds.length ||
    unique.length < 1 ||
    unique.length > REPORT_SOLD_MAX_CODES
  ) {
    throw new AdminApiError(
      400,
      'INVALID_INPUT',
      `Report 1 to ${REPORT_SOLD_MAX_CODES} distinct codes`
    );
  }

  const soldAt = input.soldAt ?? now;
  if (Number.isNaN(soldAt.getTime())) {
    throw new AdminApiError(400, 'INVALID_SOLD_AT', 'The date is not valid');
  }
  if (soldAt.getTime() > now.getTime() + SOLD_AT_FUTURE_SKEW_MS) {
    throw new AdminApiError(
      400,
      'INVALID_SOLD_AT',
      'The collection date cannot be in the future'
    );
  }
  if (soldAt.getTime() < now.getTime() - SOLD_AT_MAX_AGE_DAYS * DAY_MS) {
    throw new AdminApiError(
      400,
      'INVALID_SOLD_AT',
      `The collection date cannot be more than ${SOLD_AT_MAX_AGE_DAYS} days ago`
    );
  }

  return prisma.$transaction(async (tx) => {
    const profile = await tx.resellerProfile.findUnique({
      where: { id: resellerId },
      select: { id: true, status: true },
    });
    if (!profile)
      throw new AdminApiError(404, 'NOT_FOUND', 'Reseller not found');
    if (actorRole === 'RESELLER' && profile.status !== 'ACTIVE') {
      throw new AdminApiError(
        409,
        'RESELLER_NOT_ACTIVE',
        'The reseller is not active'
      );
    }

    const rows = await tx.resellerCode.findMany({
      where: {
        id: { in: unique },
        resellerId,
        ...(input.contractId ? { contractId: input.contractId } : {}),
      },
      select: {
        id: true,
        sequenceLabel: true,
        status: true,
        soldReportedAt: true,
        contract: { select: { startDate: true } },
      },
    });
    // a code of another reseller (or none at all) looks exactly like a missing one
    if (rows.length !== unique.length) {
      throw new AdminApiError(404, 'NOT_FOUND', 'Code not found');
    }
    if (rows.some((r) => r.status !== 'PENDING_PAYMENT')) {
      throw new AdminApiError(
        409,
        'INVALID_STATE',
        'Only unpaid codes can be reported as sold'
      );
    }
    if (rows.some((r) => r.soldReportedAt !== null)) {
      throw new AdminApiError(
        409,
        'ALREADY_REPORTED',
        'A sale of one of these codes was already reported'
      );
    }
    if (rows.some((r) => soldAt.getTime() < r.contract.startDate.getTime())) {
      throw new AdminApiError(
        400,
        'INVALID_SOLD_AT',
        'The collection date is before the contract started'
      );
    }

    const moved = await tx.resellerCode.updateMany({
      where: {
        id: { in: unique },
        resellerId,
        status: 'PENDING_PAYMENT',
        soldReportedAt: null,
      },
      data: { soldReportedAt: soldAt },
    });
    if (moved.count !== unique.length) {
      // a concurrent change: the throw rolls the transaction back
      throw new AdminApiError(
        409,
        'INVALID_STATE',
        'The codes changed; reload and retry'
      );
    }

    const sequenceLabels = rows.map((r) => r.sequenceLabel).sort();
    await writeResellerAudit(tx, {
      resellerId,
      actorId,
      actorRole,
      action: RESELLER_ADMIN_ACTION.CODES_REPORTED_SOLD,
      entityType: 'ResellerProfile',
      entityId: resellerId,
      // sequence labels only: never a plaintext code in the audit trail
      metadata: {
        count: unique.length,
        sequenceLabels,
        soldAt: soldAt.toISOString(),
      },
      ipAddress: input.ipAddress,
    });

    return {
      reported: unique.length,
      soldReportedAt: soldAt.toISOString(),
      sequenceLabels,
    };
  });
}
