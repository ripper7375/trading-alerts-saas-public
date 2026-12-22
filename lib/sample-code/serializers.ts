/**
 * Database rows to admin DTOs. Fields are picked one by one so that hashes and the redeemer's
 * user id can never leak by spreading a row.
 *
 * @module lib/sample-code/serializers
 */

import 'server-only';

import type { SampleCode, SampleCodeBatch } from '.prisma/non-market-client';

import type {
  SampleBatchDto,
  SampleCodeCounts,
  SampleCodeDto,
  SampleCodeHolderType,
  SampleCodeStatus,
} from './types';

export function deriveStatus(
  row: { status: string; expiresAt: Date },
  now: Date
): SampleCodeStatus {
  if (row.status === 'ACTIVE' && row.expiresAt.getTime() <= now.getTime()) {
    return 'EXPIRED';
  }
  return row.status as SampleCodeStatus;
}

export function serializeSampleCode(row: SampleCode, now: Date): SampleCodeDto {
  return {
    id: row.id,
    sequenceLabel: row.sequenceLabel,
    code: row.code,
    batchId: row.batchId,
    holderType: row.holderType as SampleCodeHolderType,
    holderResellerId: row.holderResellerId,
    status: deriveStatus(row, now),
    trialDays: row.trialDays,
    expiresAt: row.expiresAt.toISOString(),
    handedOutAt: row.handedOutAt?.toISOString() ?? null,
    handedOutNote: row.handedOutNote ?? null,
    redeemedAt: row.redeemedAt?.toISOString() ?? null,
    redeemerCountry: row.redeemerCountry ?? null,
    revokedAt: row.revokedAt?.toISOString() ?? null,
    revokeReason: row.revokeReason ?? null,
  };
}

export function serializeSampleBatch(
  batch: Omit<SampleCodeBatch, 'createdBy' | 'holderUserId'>,
  counts: SampleCodeCounts,
  labels: { holderLabel: string; issuedByLabel: string }
): SampleBatchDto {
  return {
    id: batch.id,
    batchNumber: batch.batchNumber,
    holderType: batch.holderType as SampleCodeHolderType,
    holderResellerId: batch.holderResellerId ?? null,
    holderLabel: labels.holderLabel,
    issuedByLabel: labels.issuedByLabel,
    codeCount: batch.codeCount,
    trialDays: batch.trialDays,
    expiresAt: batch.expiresAt.toISOString(),
    campaign: batch.campaign ?? null,
    note: batch.note ?? null,
    createdAt: batch.createdAt.toISOString(),
    counts,
  };
}
