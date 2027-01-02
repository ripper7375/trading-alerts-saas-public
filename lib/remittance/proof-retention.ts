/**
 * Deleting raw payment proofs (Remittance Agent M4c, design rev 5.3, section 11.3).
 *
 * `remittance_proof_retention_days` after the final decision on an order, the stored file is
 * deleted and its key set to null. The proof row (hashes, flags, reference) and the slip
 * fingerprints stay: they are what later proofs are compared with. An order with an open dispute
 * or appeal, or whose appeal window is still open, keeps its file. With the setting unset or
 * unreadable nothing is deleted (fail-closed).
 *
 * The object goes first and the key second, so a failed delete is tried again on the next run.
 *
 * @module lib/remittance/proof-retention
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';
import { getRemittanceSettings } from '@/lib/remittance/config';
import { deleteObject, remittanceStorageConfigured } from '@/lib/storage/r2';

const DAY_MS = 24 * 60 * 60 * 1000;
/** Most files one run deletes; the next run takes the rest. */
export const PROOF_RETENTION_BATCH = 200;

const OPEN_DISPUTE_STATUSES = [
  'OPEN',
  'UNDER_INVESTIGATION',
  'FROZEN_INCONCLUSIVE',
];

export type ProofRetentionResult =
  | { status: 'RETENTION_UNSET' }
  | { status: 'STORAGE_UNSET' }
  | { status: 'DONE'; deleted: number; failed: number };

export async function runProofRetention(
  now: Date = new Date()
): Promise<ProofRetentionResult> {
  const { proofRetentionDays } = await getRemittanceSettings();
  const days = proofRetentionDays.value;
  if (days === null) return { status: 'RETENTION_UNSET' };
  if (!remittanceStorageConfigured()) return { status: 'STORAGE_UNSET' };

  const cutoff = new Date(now.getTime() - Number(days) * DAY_MS);
  const proofs = await prisma.remittancePaymentProof.findMany({
    where: {
      r2Key: { not: null },
      order: {
        // The three final states that have a proof. `updatedAt`: nothing changes them afterwards.
        OR: [
          { status: 'CONFIRMED', confirmedAt: { lte: cutoff } },
          { status: 'REJECTED', updatedAt: { lte: cutoff } },
          { status: 'APPEAL_REVOKED', updatedAt: { lte: cutoff } },
        ],
        AND: [
          {
            OR: [
              { appealDeadlineAt: null },
              { appealDeadlineAt: { lte: now } },
            ],
          },
        ],
        appeals: { none: { status: { in: OPEN_DISPUTE_STATUSES } } },
      },
    },
    orderBy: { createdAt: 'asc' },
    take: PROOF_RETENTION_BATCH,
    select: { id: true, r2Key: true },
  });

  let deleted = 0;
  let failed = 0;
  for (const proof of proofs) {
    const key = proof.r2Key;
    if (!key) continue;
    try {
      await deleteObject(key, { store: 'remittance' });
      await prisma.remittancePaymentProof.updateMany({
        where: { id: proof.id, r2Key: key },
        data: { r2Key: null },
      });
      deleted += 1;
    } catch (error) {
      failed += 1;
      console.error('[remittance] a proof was not deleted', {
        proofId: proof.id,
        error: error instanceof Error ? error.name : 'unknown',
      });
    }
  }
  return { status: 'DONE', deleted, failed };
}
