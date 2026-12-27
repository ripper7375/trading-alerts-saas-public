/**
 * Payout hold for affiliates whose profile is not ACTIVE: commissions are
 * kept, never cancelled, and become payable again on reactivation. Twin:
 * money-service/src/disbursement/affiliate-hold.ts (never a shared package).
 */

import 'server-only';

import type { PrismaClient } from '.prisma/non-market-client';

export const AFFILIATE_ON_HOLD_CODE = 'AFFILIATE_NOT_ACTIVE';
export const AFFILIATE_ON_HOLD_REASON =
  'Affiliate account is not active; the payout is on hold';

/** Prisma filter for commissions whose affiliate may be paid. */
export const PAYABLE_AFFILIATE = {
  affiliateProfile: { status: 'ACTIVE' as const },
};

interface BatchPayment {
  id: string;
  commissionId: string;
  commission: { affiliateProfile?: { status: string } | null };
}

/** Fails closed: a payment with no readable profile status is held. */
export function isAffiliatePayable(status: string | null | undefined): boolean {
  return status === 'ACTIVE';
}

export function heldPayments<T extends BatchPayment>(pending: T[]): T[] {
  return pending.filter(
    (txn) => !isAffiliatePayable(txn.commission.affiliateProfile?.status)
  );
}

/**
 * Takes held payments out of a batch before anything is sent. The row is
 * deleted, not failed: `commissionId` is unique, so a row left behind would
 * keep the commission out of every later batch.
 */
export async function releaseHeldPayments<T extends BatchPayment>(
  prisma: PrismaClient,
  batchId: string,
  pending: T[]
): Promise<{ payable: T[]; heldCount: number; remainingCount: number }> {
  const held = heldPayments(pending);
  if (held.length === 0) {
    return { payable: pending, heldCount: 0, remainingCount: pending.length };
  }

  const remainingCount = await prisma.$transaction(async (tx) => {
    await tx.disbursementTransaction.deleteMany({
      where: { id: { in: held.map((txn) => txn.id) }, status: 'PENDING' },
    });
    const remaining = await tx.disbursementTransaction.aggregate({
      where: { batchId },
      _count: true,
      _sum: { amount: true },
    });
    await tx.paymentBatch.update({
      where: { id: batchId },
      data: {
        paymentCount: remaining._count,
        totalAmount: remaining._sum.amount ?? 0,
      },
    });
    await tx.disbursementAuditLog.create({
      data: {
        batchId,
        action: 'transaction.released_hold',
        status: 'WARNING',
        details: {
          commissionIds: held.map((txn) => txn.commissionId),
          reason: AFFILIATE_ON_HOLD_REASON,
        },
      },
    });
    return remaining._count;
  });

  return {
    payable: pending.filter((txn) => !held.includes(txn)),
    heldCount: held.length,
    remainingCount,
  };
}
