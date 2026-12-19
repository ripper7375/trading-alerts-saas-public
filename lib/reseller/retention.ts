/**
 * Reseller retention (Milestone 3, design 8, C-07, H-10), run daily by `/api/cron/reseller-retention`.
 *
 *  - Payment slip images are deleted 90 days after the settlement's DECISION (confirmed, rejected
 *    or refunded; `verifiedAt` records the decision, `refundedAt` a later refund). The R2 object
 *    goes first, then `proofSlipKey` is nulled and `retentionPurgedAt` set; the SHA-256 stays, so
 *    the same image still cannot pay a second settlement.
 *  - `ResellerAuditLog.ipAddress` is nulled 90 days after the row was written. The append-only
 *    trigger allows only that change (migration 20261216020000_reseller_audit_ip_retention); until
 *    it is applied the database refuses and this job reports `ipPurge: 'refused'` instead of failing.
 *
 *  - Day-30 analytics screenshots (Milestone 4) are deleted 90 days after the claim's decision
 *    (PAID or REJECTED; `paidAt`, else `reviewedAt`). Same order as the slips: the R2 object first,
 *    then `screenshotKey` is nulled and `retentionPurgedAt` set; the SHA-256 stays. An object a
 *    newer claim of the same video still points at (the key is content-addressed) is left alone.
 *  - Spark Ads / Partnership Ads codes are nulled once their own expiry has passed.
 *  - The encrypted payout details are cleared 90 days after a TERMINATED reseller's final close.
 *
 * Signed contracts, tax documents and the financial ledger are kept 7 years and never touched here.
 * Server only (holds the R2 credentials).
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';

import { purgeTerminatedPayoutDetails } from './profile-ops';
import {
  RESELLER_PREFIXES,
  ResellerStorageKeyError,
  deleteResellerObject,
} from './storage';
import { purgeExpiredAdCodes } from './video-ops';

export const RESELLER_RETENTION_DAYS = 90;
const DAY_MS = 86_400_000;
/** One run's worth; the rest is taken the next day. */
const BATCH = 200;

export interface ResellerRetentionResult {
  slipsDeleted: number;
  slipsFailed: number;
  screenshotsDeleted: number;
  screenshotsFailed: number;
  adCodesPurged: number;
  payoutDetailsPurged: number;
  ipsCleared: number;
  ipPurge: 'done' | 'refused' | 'failed';
}

export async function runResellerRetention(
  now: Date = new Date()
): Promise<ResellerRetentionResult> {
  const cutoff = new Date(now.getTime() - RESELLER_RETENTION_DAYS * DAY_MS);
  const result: ResellerRetentionResult = {
    slipsDeleted: 0,
    slipsFailed: 0,
    screenshotsDeleted: 0,
    screenshotsFailed: 0,
    adCodesPurged: 0,
    payoutDetailsPurged: 0,
    ipsCleared: 0,
    ipPurge: 'done',
  };

  const settlements = await prisma.resellerSettlement.findMany({
    where: {
      proofSlipKey: { not: null },
      retentionPurgedAt: null,
      status: { in: ['CONFIRMED', 'REJECTED', 'REFUNDED'] },
      AND: [
        { verifiedAt: { lte: cutoff } },
        { OR: [{ refundedAt: null }, { refundedAt: { lte: cutoff } }] },
      ],
    },
    select: { id: true, proofSlipKey: true },
    orderBy: { verifiedAt: 'asc' },
    take: BATCH,
  });

  for (const settlement of settlements) {
    const key = settlement.proofSlipKey;
    if (!key) continue;
    try {
      // The object first: a key kept after a failure is tried again tomorrow, while a key
      // forgotten first would leave the image behind for good.
      await deleteResellerObject({ key, prefix: RESELLER_PREFIXES.slips });
      await prisma.resellerSettlement.updateMany({
        where: { id: settlement.id, proofSlipKey: key },
        data: { proofSlipKey: null, retentionPurgedAt: now },
      });
      result.slipsDeleted += 1;
    } catch (error) {
      result.slipsFailed += 1;
      console.error('[reseller-retention] could not purge a slip', {
        settlementId: settlement.id,
        kind:
          error instanceof ResellerStorageKeyError
            ? 'key-outside-prefix'
            : 'storage',
      });
    }
  }

  await purgeAnalyticsScreenshots(now, cutoff, result);

  try {
    const codes = await purgeExpiredAdCodes(now);
    result.adCodesPurged = codes.spark + codes.metaPartnership;
  } catch (error) {
    console.error('[reseller-retention] could not purge expired ad codes', {
      kind: error instanceof Error ? error.name : 'unknown',
    });
  }

  try {
    result.payoutDetailsPurged = await purgeTerminatedPayoutDetails(cutoff);
  } catch (error) {
    console.error('[reseller-retention] could not purge payout details', {
      kind: error instanceof Error ? error.name : 'unknown',
    });
  }

  try {
    const cleared = await prisma.resellerAuditLog.updateMany({
      where: { ipAddress: { not: null }, createdAt: { lte: cutoff } },
      data: { ipAddress: null },
    });
    result.ipsCleared = cleared.count;
  } catch (error) {
    // `restrict_violation` from reseller_audit_append_only until the retention migration is applied.
    const text = error instanceof Error ? error.message : '';
    result.ipPurge = /append-only|restrict_violation/i.test(text)
      ? 'refused'
      : 'failed';
    console.error('[reseller-retention] could not clear audit addresses', {
      ipPurge: result.ipPurge,
    });
  }

  return result;
}

/**
 * Day-30 screenshots of decided claims (Milestone 4). The decision date is `paidAt` for a PAID
 * claim and `reviewedAt` for a REJECTED one (`COALESCE(paidAt, reviewedAt)`).
 */
async function purgeAnalyticsScreenshots(
  now: Date,
  cutoff: Date,
  result: ResellerRetentionResult
): Promise<void> {
  const claims = await prisma.resellerViewBonusClaim.findMany({
    where: {
      screenshotKey: { not: null },
      retentionPurgedAt: null,
      OR: [
        { status: 'PAID', paidAt: { lte: cutoff } },
        { status: 'REJECTED', reviewedAt: { lte: cutoff } },
      ],
    },
    select: { id: true, screenshotKey: true },
    orderBy: { createdAt: 'asc' },
    take: BATCH,
  });

  for (const claim of claims) {
    const key = claim.screenshotKey;
    if (!key) continue;
    try {
      // The key is content-addressed (`<videoId>/<sha16>`): a resubmitted claim of the same video
      // can share it. Keep the object while a claim that is not yet due still needs it.
      const stillNeeded = await prisma.resellerViewBonusClaim.count({
        where: {
          screenshotKey: key,
          id: { not: claim.id },
          retentionPurgedAt: null,
          OR: [
            { status: { in: ['SUBMITTED', 'UNDER_REVIEW', 'APPROVED'] } },
            { status: 'PAID', paidAt: { gt: cutoff } },
            { status: 'REJECTED', reviewedAt: { gt: cutoff } },
          ],
        },
      });
      if (stillNeeded === 0) {
        await deleteResellerObject({
          key,
          prefix: RESELLER_PREFIXES.analytics,
        });
      }
      await prisma.resellerViewBonusClaim.updateMany({
        where: { id: claim.id, screenshotKey: key },
        data: { screenshotKey: null, retentionPurgedAt: now },
      });
      result.screenshotsDeleted += 1;
    } catch (error) {
      result.screenshotsFailed += 1;
      console.error('[reseller-retention] could not purge a screenshot', {
        claimId: claim.id,
        kind:
          error instanceof ResellerStorageKeyError
            ? 'key-outside-prefix'
            : 'storage',
      });
    }
  }
}
