/**
 * Admin reads and changes behind `/api/admin/sample-codes/**`: batch history, code search, the
 * audited CSV export, revoking and marking handed out. `EXPIRED` is derived, never stored, and is
 * a final state: a code past `expiresAt` is neither revoked nor counted as available.
 *
 * Audit rows carry labels and counts only, never a code.
 *
 * @module lib/sample-code/admin-ops
 */

import 'server-only';

import type { Prisma } from '.prisma/non-market-client';

import { prisma } from '@/lib/db/prisma';
import { AdminApiError } from '@/lib/reseller/admin-api';
import {
  RESELLER_ADMIN_ACTION,
  writeResellerAudit,
} from '@/lib/reseller/audit';
import { cell } from '@/lib/transfer/admin';

import { redactCodes } from './code-generator';
import { getSampleCodeSettings } from './config';
import type { SampleCodeSearch } from './schemas';
import {
  deriveStatus,
  serializeSampleBatch,
  serializeSampleCode,
} from './serializers';
import type {
  SampleBatchListDto,
  SampleCodeCounts,
  SampleCodeDto,
  SampleCodeListDto,
  SampleHolderListDto,
} from './types';

interface Paging {
  page: number;
  pageSize: number;
}

const paginationOf = ({ page, pageSize }: Paging, total: number) => ({
  page,
  pageSize,
  total,
  pages: Math.max(1, Math.ceil(total / pageSize)),
});

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// BATCH HISTORY
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/** Stored status counts to the derived ones: `expired` comes out of `ACTIVE`. */
function countsOf(
  byStatus: Array<{ status: string; _count: { _all: number } }>,
  expired: number
): SampleCodeCounts {
  const of = (status: string): number =>
    byStatus
      .filter((row) => row.status === status)
      .reduce((sum, row) => sum + row._count._all, 0);
  return {
    available: Math.max(0, of('ACTIVE') - expired),
    redeemed: of('REDEEMED'),
    expired,
    revoked: of('REVOKED'),
  };
}

export async function listBatches(
  paging: Paging,
  filter: { holderType?: 'ADMIN' | 'RESELLER'; resellerId?: string } = {}
): Promise<SampleBatchListDto> {
  const now = new Date();
  const where: Prisma.SampleCodeBatchWhereInput = {
    ...(filter.holderType ? { holderType: filter.holderType } : {}),
    ...(filter.resellerId ? { holderResellerId: filter.resellerId } : {}),
  };
  const [batches, total] = await Promise.all([
    prisma.sampleCodeBatch.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: (paging.page - 1) * paging.pageSize,
      take: paging.pageSize,
    }),
    prisma.sampleCodeBatch.count({ where }),
  ]);
  const ids = batches.map((batch) => batch.id);
  const expiredWhere = { status: 'ACTIVE', expiresAt: { lte: now } };

  const perBatch = await prisma.sampleCode.groupBy({
    by: ['batchId', 'status'],
    where: { batchId: { in: ids } },
    _count: { _all: true },
  });
  const expiredPerBatch = await prisma.sampleCode.groupBy({
    by: ['batchId'],
    where: { batchId: { in: ids }, ...expiredWhere },
    _count: { _all: true },
  });
  const overall = await prisma.sampleCode.groupBy({
    by: ['status'],
    _count: { _all: true },
  });
  const overallExpired = await prisma.sampleCode.count({ where: expiredWhere });

  const resellers = await prisma.resellerProfile.findMany({
    where: {
      id: {
        in: batches.flatMap((b) =>
          b.holderResellerId ? [b.holderResellerId] : []
        ),
      },
    },
    select: { id: true, partnerHandle: true },
  });
  const users = await prisma.user.findMany({
    where: {
      id: { in: batches.flatMap((b) => [b.createdBy, b.holderUserId]) },
    },
    select: { id: true, name: true, email: true },
  });
  const handles = new Map(resellers.map((r) => [r.id, r.partnerHandle]));
  const names = new Map(users.map((u) => [u.id, u.name || u.email || u.id]));

  return {
    batches: batches.map((batch) => {
      const expired =
        expiredPerBatch.find((row) => row.batchId === batch.id)?._count._all ??
        0;
      return serializeSampleBatch(
        batch,
        countsOf(
          perBatch.filter((row) => row.batchId === batch.id),
          expired
        ),
        {
          holderLabel: batch.holderResellerId
            ? (handles.get(batch.holderResellerId) ?? batch.holderResellerId)
            : (names.get(batch.holderUserId) ?? batch.holderUserId),
          issuedByLabel: names.get(batch.createdBy) ?? batch.createdBy,
        }
      );
    }),
    pagination: paginationOf(paging, total),
    totals: {
      issued: overall.reduce((sum, row) => sum + row._count._all, 0),
      ...countsOf(overall, overallExpired),
    },
  };
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// CODE SEARCH
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

function searchWhere(
  search: SampleCodeSearch,
  adminId: string,
  now: Date
): Prisma.SampleCodeWhereInput {
  const status = search.status;
  return {
    ...(search.holderType ? { holderType: search.holderType } : {}),
    ...(search.resellerId ? { holderResellerId: search.resellerId } : {}),
    // "mine" wins over a holder filter sent with it
    ...(search.mine ? { holderType: 'ADMIN', holderUserId: adminId } : {}),
    ...(search.batchId ? { batchId: search.batchId } : {}),
    ...(search.last4 ? { code: { endsWith: search.last4 } } : {}),
    ...(status === 'ACTIVE'
      ? { status: 'ACTIVE', expiresAt: { gt: now } }
      : status === 'EXPIRED'
        ? { status: 'ACTIVE', expiresAt: { lte: now } }
        : status
          ? { status }
          : {}),
  };
}

export async function searchCodes(
  search: SampleCodeSearch,
  adminId: string,
  paging: Paging
): Promise<SampleCodeListDto> {
  const now = new Date();
  const where = searchWhere(search, adminId, now);
  const [codes, total] = await Promise.all([
    prisma.sampleCode.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }, { sequenceLabel: 'asc' }],
      skip: (paging.page - 1) * paging.pageSize,
      take: paging.pageSize,
    }),
    prisma.sampleCode.count({ where }),
  ]);
  return {
    codes: codes.map((code) => serializeSampleCode(code, now)),
    pagination: paginationOf(paging, total),
  };
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// ISSUE FORM
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/**
 * Resellers who may be issued codes now (ACTIVE profile, running contract) with their unused
 * count against the cap, plus the settings the issue form needs. Issuing checks all of it again.
 */
export async function listHolders(): Promise<SampleHolderListDto> {
  const now = new Date();
  const resolved = await getSampleCodeSettings();
  const resellers = await prisma.resellerProfile.findMany({
    where: {
      status: 'ACTIVE',
      contracts: { some: { status: 'ACTIVE', endDate: { gt: now } } },
    },
    select: { id: true, partnerHandle: true, fullLegalName: true },
    orderBy: { partnerHandle: 'asc' },
  });
  const unused = await prisma.sampleCode.groupBy({
    by: ['holderResellerId'],
    where: {
      holderResellerId: { in: resellers.map((r) => r.id) },
      status: 'ACTIVE',
      expiresAt: { gt: now },
    },
    _count: { _all: true },
  });
  const outstanding = new Map(
    unused.map((row) => [row.holderResellerId, row._count._all])
  );
  const { settings } = resolved;
  return {
    holders: resellers.map((r) => ({
      resellerId: r.id,
      partnerHandle: r.partnerHandle,
      fullLegalName: r.fullLegalName,
      outstanding: outstanding.get(r.id) ?? 0,
      cap: settings.maxOutstandingPerReseller.value,
    })),
    program: {
      enabled: resolved.effectiveEnabled,
      envKillSwitch: resolved.envKillSwitch,
    },
    limits: {
      maxBatchSize: settings.maxBatchSize.value,
      ttlDays: settings.ttlDays.value,
      trialDays: settings.trialDays.value,
    },
  };
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// EXPORT
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

const CSV_HEADER = [
  'batch_number',
  'label',
  'code',
  'status',
  'trial_days',
  'expires_at',
  'handed_out_at',
  'handed_out_note',
  'redeemed_at',
  'campaign',
];

/** The batch as CSV (at most `sample_code_max_batch_size` rows), recorded before it is returned. */
export async function exportBatchCsv(
  batchId: string,
  adminId: string,
  ipAddress: string | null
): Promise<{ filename: string; csv: string }> {
  return prisma.$transaction(async (tx) => {
    const batch = await tx.sampleCodeBatch.findUnique({
      where: { id: batchId },
      select: {
        id: true,
        batchNumber: true,
        holderResellerId: true,
        campaign: true,
      },
    });
    if (!batch) throw new AdminApiError(404, 'NOT_FOUND', 'Batch not found');
    const codes = await tx.sampleCode.findMany({
      where: { batchId },
      orderBy: { sequenceLabel: 'asc' },
    });
    const now = new Date();
    const lines = codes.map((code) =>
      [
        batch.batchNumber,
        code.sequenceLabel,
        code.code,
        deriveStatus(code, now),
        code.trialDays,
        code.expiresAt,
        code.handedOutAt,
        code.handedOutNote,
        code.redeemedAt,
        batch.campaign,
      ]
        .map(cell)
        .join(',')
    );
    await writeResellerAudit(tx, {
      resellerId: batch.holderResellerId,
      actorId: adminId,
      action: RESELLER_ADMIN_ACTION.SAMPLE_CODES_EXPORTED,
      entityType: 'SampleCodeBatch',
      entityId: batch.id,
      metadata: { batchNumber: batch.batchNumber, count: codes.length },
      ipAddress,
    });
    return {
      filename: `${batch.batchNumber}.csv`,
      csv: [CSV_HEADER.join(','), ...lines].join('\r\n') + '\r\n',
    };
  });
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// REVOKE AND HAND OUT
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

export async function revokeSampleCode(
  codeId: string,
  reason: string,
  adminId: string,
  ipAddress: string | null
): Promise<SampleCodeDto> {
  return prisma.$transaction(async (tx) => {
    const code = await tx.sampleCode.findUnique({ where: { id: codeId } });
    if (!code) throw new AdminApiError(404, 'NOT_FOUND', 'Code not found');
    const now = new Date();
    // the condition is in the write: a code redeemed a moment ago stays redeemed
    const changed = await tx.sampleCode.updateMany({
      where: { id: codeId, status: 'ACTIVE', expiresAt: { gt: now } },
      data: {
        status: 'REVOKED',
        revokedAt: now,
        revokedBy: adminId,
        revokeReason: reason,
      },
    });
    if (changed.count === 0) {
      throw new AdminApiError(
        409,
        'CODE_NOT_REVOCABLE',
        'Only an unused, unexpired code can be revoked'
      );
    }
    await writeResellerAudit(tx, {
      resellerId: code.holderResellerId,
      actorId: adminId,
      action: RESELLER_ADMIN_ACTION.SAMPLE_CODE_REVOKED,
      entityType: 'SampleCode',
      entityId: code.id,
      metadata: { label: code.sequenceLabel, reason: redactCodes(reason) },
      ipAddress,
    });
    return serializeSampleCode(
      {
        ...code,
        status: 'REVOKED',
        revokedAt: now,
        revokedBy: adminId,
        revokeReason: reason,
      },
      now
    );
  });
}

export async function revokeUnusedInBatch(
  batchId: string,
  reason: string,
  adminId: string,
  ipAddress: string | null
): Promise<{ revoked: number }> {
  return prisma.$transaction(async (tx) => {
    const batch = await tx.sampleCodeBatch.findUnique({
      where: { id: batchId },
      select: { id: true, batchNumber: true, holderResellerId: true },
    });
    if (!batch) throw new AdminApiError(404, 'NOT_FOUND', 'Batch not found');
    const now = new Date();
    const { count } = await tx.sampleCode.updateMany({
      where: { batchId, status: 'ACTIVE', expiresAt: { gt: now } },
      data: {
        status: 'REVOKED',
        revokedAt: now,
        revokedBy: adminId,
        revokeReason: reason,
      },
    });
    if (count > 0) {
      await writeResellerAudit(tx, {
        resellerId: batch.holderResellerId,
        actorId: adminId,
        action: RESELLER_ADMIN_ACTION.SAMPLE_CODE_REVOKED,
        entityType: 'SampleCodeBatch',
        entityId: batch.id,
        metadata: {
          batchNumber: batch.batchNumber,
          count,
          reason: redactCodes(reason),
        },
        ipAddress,
      });
    }
    return { revoked: count };
  });
}

/** Marks a code the signed-in admin holds as given to someone. Anyone else's answers 404. */
export async function markHandedOut(
  codeId: string,
  note: string | undefined,
  adminId: string,
  ipAddress: string | null
): Promise<SampleCodeDto> {
  return prisma.$transaction(async (tx) => {
    const code = await tx.sampleCode.findUnique({ where: { id: codeId } });
    if (!code || code.holderType !== 'ADMIN' || code.holderUserId !== adminId) {
      throw new AdminApiError(404, 'NOT_FOUND', 'Code not found');
    }
    if (code.status === 'REVOKED') {
      throw new AdminApiError(409, 'CODE_REVOKED', 'That code was revoked');
    }
    const now = new Date();
    const updated = await tx.sampleCode.update({
      where: { id: codeId },
      data: {
        handedOutAt: code.handedOutAt ?? now,
        ...(note === undefined ? {} : { handedOutNote: note || null }),
      },
    });
    await writeResellerAudit(tx, {
      resellerId: null,
      actorId: adminId,
      action: RESELLER_ADMIN_ACTION.SAMPLE_CODE_HANDED_OUT,
      entityType: 'SampleCode',
      entityId: code.id,
      metadata: { label: code.sequenceLabel },
      ipAddress,
    });
    return serializeSampleCode(updated, now);
  });
}
