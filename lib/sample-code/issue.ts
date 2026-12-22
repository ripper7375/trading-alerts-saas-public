/**
 * Issuing a batch of free sample codes (blueprint §6.2): one transaction that, for a reseller
 * holder, locks the profile row, checks the profile is ACTIVE with a running ACTIVE contract (a
 * profile stays ACTIVE after its contract ends) and that the unused-code cap holds, then creates
 * the batch, its codes (born ACTIVE) and the audit row.
 *
 * The audit row carries sequence labels only: never a code, and no free text a code could be
 * pasted into.
 *
 * @module lib/sample-code/issue
 */

import 'server-only';

import { Prisma } from '.prisma/non-market-client';

import { prisma } from '@/lib/db/prisma';
import { AdminApiError } from '@/lib/reseller/admin-api';
import {
  RESELLER_ADMIN_ACTION,
  writeResellerAudit,
} from '@/lib/reseller/audit';

import {
  generateBatchNumber,
  generateSampleCode,
  sequenceLabelFor,
  type SampleCodeHolder,
} from './code-generator';
import {
  SAMPLE_CODE_SETTING_KEY_LIST,
  resolveSampleCodeSettings,
} from './config';
import type { IssueSampleBatchInput } from './schemas';
import { serializeSampleBatch } from './serializers';
import type { SampleBatchDto } from './types';

const DAY_MS = 86_400_000;
const MAX_ATTEMPTS = 3;

export async function issueSampleBatch(
  input: IssueSampleBatchInput,
  adminId: string,
  ipAddress: string | null
): Promise<SampleBatchDto> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await issueOnce(input, adminId, ipAddress);
    } catch (error) {
      // a random code or batch number collided (astronomically rare): draw new ones
      if (
        (error as { code?: string }).code !== 'P2002' ||
        attempt >= MAX_ATTEMPTS
      ) {
        throw error;
      }
    }
  }
}

interface Holder {
  codeHolder: SampleCodeHolder;
  userId: string;
  resellerId: string | null;
  label: string;
}

/** The reseller holder, locked and checked. Issuers of one reseller queue behind the lock. */
async function lockReseller(
  tx: Prisma.TransactionClient,
  resellerId: string,
  now: Date
): Promise<Holder> {
  await tx.$queryRaw(
    Prisma.sql`SELECT "id" FROM "ResellerProfile" WHERE "id" = ${resellerId} FOR UPDATE`
  );
  const profile = await tx.resellerProfile.findUnique({
    where: { id: resellerId },
    select: { id: true, status: true, partnerHandle: true, userId: true },
  });
  if (!profile) {
    throw new AdminApiError(404, 'NOT_FOUND', 'Reseller not found');
  }
  if (profile.status !== 'ACTIVE') {
    throw new AdminApiError(
      409,
      'RESELLER_NOT_ACTIVE',
      'The reseller is not active'
    );
  }
  const contract = await tx.resellerContract.findFirst({
    where: { resellerId, status: 'ACTIVE', endDate: { gt: now } },
    select: { id: true },
  });
  if (!contract) {
    throw new AdminApiError(
      409,
      'CONTRACT_NOT_ACTIVE',
      'The reseller has no running contract'
    );
  }
  return {
    codeHolder: { type: 'RESELLER', handle: profile.partnerHandle },
    userId: profile.userId,
    resellerId,
    label: profile.partnerHandle,
  };
}

async function issueOnce(
  input: IssueSampleBatchInput,
  adminId: string,
  ipAddress: string | null
): Promise<SampleBatchDto> {
  return prisma.$transaction(
    async (tx) => {
      const now = new Date();
      const holder: Holder =
        input.holderType === 'RESELLER'
          ? await lockReseller(tx, input.resellerId as string, now)
          : {
              codeHolder: { type: 'ADMIN' },
              userId: adminId,
              resellerId: null,
              label: 'Me',
            };

      const { settings } = resolveSampleCodeSettings(
        await tx.systemConfig.findMany({
          where: { key: { in: SAMPLE_CODE_SETTING_KEY_LIST } },
          select: { key: true, value: true },
        }),
        process.env['SAMPLE_CODE_PROGRAM_ENABLED']
      );

      if (input.count > settings.maxBatchSize.value) {
        throw new AdminApiError(
          409,
          'BATCH_TOO_LARGE',
          `A batch holds at most ${settings.maxBatchSize.value} codes`,
          { requested: input.count, limit: settings.maxBatchSize.value }
        );
      }
      if (holder.resellerId) {
        const outstanding = await tx.sampleCode.count({
          where: {
            holderResellerId: holder.resellerId,
            status: 'ACTIVE',
            expiresAt: { gt: now },
          },
        });
        const limit = settings.maxOutstandingPerReseller.value;
        if (outstanding + input.count > limit) {
          throw new AdminApiError(
            409,
            'OUTSTANDING_CAP_EXCEEDED',
            `That would exceed the limit of ${limit} unused codes (${outstanding} outstanding)`,
            { outstanding, requested: input.count, limit }
          );
        }
      }

      const trialDays = settings.trialDays.value;
      const ttlDays = input.ttlDays ?? settings.ttlDays.value;
      const expiresAt = new Date(now.getTime() + ttlDays * DAY_MS);

      const batch = await tx.sampleCodeBatch.create({
        data: {
          batchNumber: generateBatchNumber(now),
          holderType: input.holderType,
          holderUserId: holder.userId,
          holderResellerId: holder.resellerId,
          codeCount: input.count,
          trialDays,
          expiresAt,
          campaign: input.campaign ?? null,
          note: input.note ?? null,
          createdBy: adminId,
        },
      });

      const seen = new Set<string>();
      const rows = Array.from({ length: input.count }, (_, index) => {
        let code = generateSampleCode(holder.codeHolder);
        while (seen.has(code)) code = generateSampleCode(holder.codeHolder);
        seen.add(code);
        return {
          code,
          sequenceLabel: sequenceLabelFor(batch.batchNumber, index),
          batchId: batch.id,
          holderType: input.holderType,
          holderUserId: holder.userId,
          holderResellerId: holder.resellerId,
          status: 'ACTIVE',
          trialDays,
          expiresAt,
        };
      });
      await tx.sampleCode.createMany({ data: rows });

      await writeResellerAudit(tx, {
        resellerId: holder.resellerId,
        actorId: adminId,
        action: RESELLER_ADMIN_ACTION.SAMPLE_BATCH_ISSUED,
        entityType: 'SampleCodeBatch',
        entityId: batch.id,
        metadata: {
          batchNumber: batch.batchNumber,
          holderType: input.holderType,
          count: input.count,
          trialDays,
          expiresAt: expiresAt.toISOString(),
          firstLabel: rows[0]?.sequenceLabel ?? null,
          lastLabel: rows[rows.length - 1]?.sequenceLabel ?? null,
        },
        ipAddress,
      });

      return serializeSampleBatch(
        batch,
        { available: input.count, redeemed: 0, expired: 0, revoked: 0 },
        { holderLabel: holder.label, issuedByLabel: 'Me' }
      );
    },
    { maxWait: 10_000, timeout: 20_000 }
  );
}
