/**
 * Removes the reviews of deleted accounts, and their recorded failed codes (D15, D24). Run by the
 * daily reseller retention job, so it happens within a day of a deletion completing, whatever the
 * switches say. Claim data and code reports are kept as dispute records (D19).
 *
 * "Deleted" is `User.deletedAt`: an account only deactivated (the 24 h grace) keeps its review.
 *
 * @module lib/reseller/review-retention
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';

import { lockResellerForReviews, recomputeRating } from './reviews';

/** One run's worth; the rest is taken the next day. */
const BATCH = 200;

export async function purgeDeletedReviewers(): Promise<{
  reviewsDeleted: number;
  attemptsDeleted: number;
}> {
  const due = await prisma.$queryRaw<
    Array<{ id: string; resellerId: string }>
  >`SELECT r."id", r."resellerId" FROM "ResellerReview" r JOIN "User" u ON u."id" = r."authorUserId" WHERE u."deletedAt" IS NOT NULL LIMIT ${BATCH}`;

  const byReseller = new Map<string, string[]>();
  for (const row of due) {
    const ids = byReseller.get(row.resellerId) ?? [];
    ids.push(row.id);
    byReseller.set(row.resellerId, ids);
  }

  let reviewsDeleted = 0;
  for (const [resellerId, ids] of byReseller) {
    reviewsDeleted += await prisma.$transaction(async (tx) => {
      await lockResellerForReviews(tx, resellerId);
      const removed = await tx.resellerReview.deleteMany({
        where: { id: { in: ids } },
      });
      await recomputeRating(tx, resellerId);
      return removed.count;
    });
  }

  const attemptsDeleted =
    await prisma.$executeRaw`DELETE FROM "ResellerCodeAttempt" a USING "User" u WHERE u."id" = a."userId" AND u."deletedAt" IS NOT NULL`;

  return { reviewsDeleted, attemptsDeleted };
}
