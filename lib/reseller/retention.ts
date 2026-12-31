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
 *  - View Bonus v2 M2: a screen recording (`evidenceType` VIDEO) follows the same 90-day rule, in
 *    the dedicated evidence bucket. The AI review's model output (`analysisJson`) is cleared with
 *    it (`purgedAt`). A recording uploaded but never filed as a claim is deleted after 24 hours.
 *  - Spark Ads / Partnership Ads codes are nulled once their own expiry has passed.
 *  - View Bonus v2 M3: YouTube connections end on breach, termination or account deletion (token
 *    wiped), are re-verified before 30 days, and API figures are never kept longer than that
 *    (`youtube-connection-ops.ts`). The 90-day evidence purge clears them too.
 *  - The encrypted payout details are cleared 90 days after a TERMINATED reseller's final close.
 *  - Reviews and recorded failed codes of deleted accounts are removed (`review-retention.ts`).
 *
 *  - Reseller applications (Milestone 6c), 90 days after a REJECTED decision: the three KYC files
 *    are deleted, then the encrypted personal data, the file keys, the two keyed hashes, the masked
 *    phone, the messaging handles and the admin notes are cleared and `piiPurgedAt` is set. What
 *    stays: the account e-mail, country, channel links, the public wallet address, the file
 *    SHA-256 values (so the same file is still recognised) and the decision with its reason.
 *    An APPROVED application follows the partnership's contract lifecycle and is not purged here
 *    (retention period to be confirmed by Thai counsel).
 *  - A KYC file uploaded but never submitted is deleted after 24 hours.
 *  - Free sample codes (M5, decision D-3 / P-2): the keyed hashes of the redeemer's address and
 *    device (`SampleCode.redeemerIpHash`, `redeemerDeviceHash`) and the link check's values
 *    (`redeemerFpHash`, `redeemerOsFamily`, `redeemerIpPrefixHash`) are nulled 90 days after the
 *    redemption. The `VerifiedIdentity` e-mail hash stays for good, so one address still cannot
 *    take a second sample.
 *
 * Signed contracts, tax documents and the financial ledger are kept 7 years and never touched here.
 * Server only (holds the R2 credentials).
 */

import 'server-only';

import { Prisma } from '.prisma/non-market-client';

import { prisma } from '@/lib/db/prisma';

import { UPLOAD_TTL_MS } from './application-ops';
import { parseChecklist } from './application-scoring';
import { RESELLER_ADMIN_ACTION, writeResellerAudit } from './audit';
import { EVIDENCE_UPLOAD_PURGE_AFTER_MS } from './evidence-config';
import { purgeTerminatedPayoutDetails } from './profile-ops';
import { purgeDeletedReviewers } from './review-retention';
import {
  RESELLER_PREFIXES,
  ResellerStorageKeyError,
  deleteResellerObject,
} from './storage';
import { purgeExpiredAdCodes } from './video-ops';
import { maintainYouTubeConnections } from './youtube-connection-ops';

export const RESELLER_RETENTION_DAYS = 90;
const DAY_MS = 86_400_000;
/** One run's worth; the rest is taken the next day. */
const BATCH = 200;

export interface ResellerRetentionResult {
  slipsDeleted: number;
  slipsFailed: number;
  problemSlipsDeleted: number;
  problemSlipsFailed: number;
  screenshotsDeleted: number;
  screenshotsFailed: number;
  aiReviewsPurged: number;
  evidenceUploadsDeleted: number;
  evidenceUploadsFailed: number;
  adCodesPurged: number;
  youtubeDisconnected: number;
  payoutDetailsPurged: number;
  applicationsPurged: number;
  applicationsFailed: number;
  kycUploadsDeleted: number;
  ipsCleared: number;
  ipPurge: 'done' | 'refused' | 'failed';
  sampleHashesPurged: number;
  sampleHashesFailed: number;
  reviewsDeleted: number;
  attemptsDeleted: number;
}

export async function runResellerRetention(
  now: Date = new Date()
): Promise<ResellerRetentionResult> {
  const cutoff = new Date(now.getTime() - RESELLER_RETENTION_DAYS * DAY_MS);
  const result: ResellerRetentionResult = {
    slipsDeleted: 0,
    slipsFailed: 0,
    problemSlipsDeleted: 0,
    problemSlipsFailed: 0,
    screenshotsDeleted: 0,
    screenshotsFailed: 0,
    aiReviewsPurged: 0,
    evidenceUploadsDeleted: 0,
    evidenceUploadsFailed: 0,
    adCodesPurged: 0,
    youtubeDisconnected: 0,
    payoutDetailsPurged: 0,
    applicationsPurged: 0,
    applicationsFailed: 0,
    kycUploadsDeleted: 0,
    ipsCleared: 0,
    ipPurge: 'done',
    sampleHashesPurged: 0,
    sampleHashesFailed: 0,
    reviewsDeleted: 0,
    attemptsDeleted: 0,
  };

  // First, and on its own: not every step below catches its own error, and none of them may keep
  // these hashes alive.
  await purgeSampleHashes(cutoff, result);

  try {
    Object.assign(result, await purgeDeletedReviewers());
  } catch (error) {
    console.error('[reseller-retention] could not remove deleted reviews', {
      kind: error instanceof Error ? error.name : 'unknown',
    });
  }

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

  try {
    await purgeDeletedBuyersCases(now, result);
    await purgeProblemSlips(now, cutoff, result);
  } catch (error) {
    console.error('[reseller-retention] could not purge problem slips', {
      kind: error instanceof Error ? error.name : 'unknown',
    });
  }

  await purgeAnalyticsScreenshots(now, cutoff, result);

  try {
    await purgeAiReviews(now, result);
  } catch (error) {
    console.error('[reseller-retention] could not purge AI reviews', {
      kind: error instanceof Error ? error.name : 'unknown',
    });
  }

  try {
    await purgeUnclaimedEvidence(now, result);
  } catch (error) {
    console.error('[reseller-retention] could not purge unused recordings', {
      kind: error instanceof Error ? error.name : 'unknown',
    });
  }

  try {
    const youtube = await maintainYouTubeConnections(now);
    result.youtubeDisconnected = youtube.disconnected;
  } catch (error) {
    console.error('[reseller-retention] could not maintain YouTube links', {
      kind: error instanceof Error ? error.name : 'unknown',
    });
  }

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
    await purgeRejectedApplications(now, cutoff, result);
    await purgeAbandonedUploads(now, result);
  } catch (error) {
    console.error('[reseller-retention] could not purge applications', {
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

/** The redeemer's address and device values of free sample codes, oldest redemption first. */
async function purgeSampleHashes(
  cutoff: Date,
  result: ResellerRetentionResult
): Promise<void> {
  let due = 0;
  try {
    const rows = await prisma.sampleCode.findMany({
      where: {
        redeemedAt: { lte: cutoff },
        OR: [
          { redeemerIpHash: { not: null } },
          { redeemerDeviceHash: { not: null } },
          { redeemerFpHash: { not: null } },
          { redeemerOsFamily: { not: null } },
          { redeemerIpPrefixHash: { not: null } },
        ],
      },
      select: { id: true },
      orderBy: { redeemedAt: 'asc' },
      take: BATCH,
    });
    due = rows.length;
    if (due === 0) return;
    const cleared = await prisma.sampleCode.updateMany({
      where: {
        id: { in: rows.map((row) => row.id) },
        redeemedAt: { lte: cutoff },
      },
      data: {
        redeemerIpHash: null,
        redeemerDeviceHash: null,
        redeemerFpHash: null,
        redeemerOsFamily: null,
        redeemerIpPrefixHash: null,
      },
    });
    result.sampleHashesPurged = cleared.count;
  } catch (error) {
    // at least one, so a failed read is visible in the cron's answer
    result.sampleHashesFailed = due || 1;
    console.error('[reseller-retention] could not purge sample hashes', {
      kind: error instanceof Error ? error.name : 'unknown',
    });
  }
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
    select: { id: true, screenshotKey: true, evidenceType: true },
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
          prefix:
            claim.evidenceType === 'VIDEO'
              ? RESELLER_PREFIXES.evidence
              : RESELLER_PREFIXES.analytics,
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

/**
 * The model output of every claim whose evidence was purged (R15). Run after the file purge, so it
 * also catches a review left behind by an earlier failed run.
 */
async function purgeAiReviews(
  now: Date,
  result: ResellerRetentionResult
): Promise<void> {
  const purged = await prisma.resellerBonusAiReview.updateMany({
    where: { purgedAt: null, claim: { retentionPurgedAt: { not: null } } },
    data: {
      analysisJson: Prisma.DbNull,
      purgedAt: now,
      // M3: the API figures go with the reading; the decision record stays
      apiVideoId: null,
      apiPublishedAt: null,
      apiOrganicViews: null,
      apiTargetGeoSharePct: null,
      apiPaidViewsDetected: null,
    },
  });
  result.aiReviewsPurged = purged.count;
}

/**
 * Recordings uploaded (or announced) but never filed as a claim, after 24 hours. Only keys this
 * database recorded are deleted; deleting a key that was never written is not an error.
 */
async function purgeUnclaimedEvidence(
  now: Date,
  result: ResellerRetentionResult
): Promise<void> {
  const uploads = await prisma.resellerBonusEvidenceUpload.findMany({
    where: {
      consumedAt: null,
      createdAt: {
        lte: new Date(now.getTime() - EVIDENCE_UPLOAD_PURGE_AFTER_MS),
      },
    },
    select: { id: true, objectKey: true },
    orderBy: { createdAt: 'asc' },
    take: BATCH,
  });
  for (const upload of uploads) {
    try {
      await deleteResellerObject({
        key: upload.objectKey,
        prefix: RESELLER_PREFIXES.evidence,
      });
      await prisma.resellerBonusEvidenceUpload.deleteMany({
        where: { id: upload.id, consumedAt: null },
      });
      result.evidenceUploadsDeleted += 1;
    } catch {
      result.evidenceUploadsFailed += 1;
      console.error(
        '[reseller-retention] could not delete an unused recording',
        {
          uploadId: upload.id,
        }
      );
    }
  }
}

/** Marks a messaging handle that was cleared by the purge (the columns are NOT NULL). */
export const PURGED_HANDLE = '[purged]';

const KYC_DOCUMENTS = [
  ['idDocKey', RESELLER_PREFIXES.kycId],
  ['bankBookKey', RESELLER_PREFIXES.kycBank],
  ['proofOfAddressKey', RESELLER_PREFIXES.kycPoa],
] as const;

/** Rejected applications past the retention period (files first, as for the slips). */
async function purgeRejectedApplications(
  now: Date,
  cutoff: Date,
  result: ResellerRetentionResult
): Promise<void> {
  const rows = await prisma.resellerApplication.findMany({
    where: {
      status: 'REJECTED',
      reviewedAt: { lte: cutoff },
      piiPurgedAt: null,
    },
    orderBy: { reviewedAt: 'asc' },
    take: BATCH,
  });

  for (const row of rows) {
    try {
      for (const [column, prefix] of KYC_DOCUMENTS) {
        const key = row[column];
        if (key) await deleteResellerObject({ key, prefix });
      }
      const checklist = parseChecklist(row.verificationChecklist);
      for (const entry of Object.values(checklist)) delete entry.note;
      await prisma.$transaction(async (tx) => {
        await tx.resellerApplication.update({
          where: { id: row.id },
          data: {
            personalInfoEncrypted: null,
            phoneMasked: null,
            idNumberHmac: null,
            bankAccountHmac: null,
            idDocKey: null,
            bankBookKey: null,
            proofOfAddressKey: null,
            messagingHandle: PURGED_HANDLE,
            secondaryMessagingHandle: null,
            publicContactHandle: null,
            phoneVerificationNote: null,
            decisionNote: null,
            verificationChecklist: checklist,
            piiPurgedAt: now,
          },
        });
        await writeResellerAudit(tx, {
          resellerId: null,
          actorId: 'reseller-retention',
          actorRole: 'SYSTEM_CRON',
          action: RESELLER_ADMIN_ACTION.APPLICATION_PII_PURGED,
          entityType: 'ResellerApplication',
          entityId: row.id,
        });
      });
      result.applicationsPurged += 1;
    } catch (error) {
      result.applicationsFailed += 1;
      console.error('[reseller-retention] could not purge an application', {
        applicationId: row.id,
        kind:
          error instanceof ResellerStorageKeyError
            ? 'key-outside-prefix'
            : 'storage',
      });
    }
  }
}

const UPLOAD_PREFIXES: Record<string, (typeof KYC_DOCUMENTS)[number][1]> = {
  ID: RESELLER_PREFIXES.kycId,
  BANK: RESELLER_PREFIXES.kycBank,
  POA: RESELLER_PREFIXES.kycPoa,
};

/** Files that no application ever referred to. Only keys this database recorded are deleted. */
async function purgeAbandonedUploads(
  now: Date,
  result: ResellerRetentionResult
): Promise<void> {
  const uploads = await prisma.resellerApplicationUpload.findMany({
    where: { createdAt: { lte: new Date(now.getTime() - UPLOAD_TTL_MS) } },
    orderBy: { createdAt: 'asc' },
    take: BATCH,
  });
  for (const upload of uploads) {
    const prefix = UPLOAD_PREFIXES[upload.kind];
    if (!prefix) continue;
    try {
      await deleteResellerObject({ key: upload.objectKey, prefix });
      await prisma.resellerApplicationUpload.deleteMany({
        where: { id: upload.id },
      });
      result.kycUploadsDeleted += 1;
    } catch {
      console.error('[reseller-retention] could not delete an unused upload', {
        uploadId: upload.id,
      });
    }
  }
}

/** A buyer's slips: the image goes 90 days after the case closed, the SHA-256 stays. */
async function purgeProblemSlips(
  now: Date,
  cutoff: Date,
  result: ResellerRetentionResult
): Promise<void> {
  const cases = await prisma.resellerProblemCase.findMany({
    where: {
      slipKey: { not: null },
      OR: [
        {
          status: { in: ['RESOLVED', 'GRANTED', 'REJECTED'] },
          OR: [{ decidedAt: { lte: cutoff } }, { resolvedAt: { lte: cutoff } }],
        },
        // abandoned: never appealed, long after it could have been
        {
          status: 'OPEN',
          slipUploadedAt: { lte: cutoff },
          appealFrom: { lte: cutoff },
        },
      ],
    },
    select: { id: true, slipKey: true },
    take: BATCH,
  });

  for (const row of cases) {
    const key = row.slipKey;
    if (!key) continue;
    try {
      // The object first: a key kept after a failure is tried again tomorrow.
      await deleteResellerObject({
        key,
        prefix: RESELLER_PREFIXES.problemSlips,
      });
      await prisma.resellerProblemCase.updateMany({
        where: { id: row.id, slipKey: key },
        data: { slipKey: null, slipPurgedAt: now },
      });
      result.problemSlipsDeleted += 1;
    } catch (error) {
      result.problemSlipsFailed += 1;
      console.error('[reseller-retention] could not purge a problem slip', {
        caseId: row.id,
        kind:
          error instanceof ResellerStorageKeyError
            ? 'key-outside-prefix'
            : 'storage',
      });
    }
  }
}

/**
 * A deleted account keeps its cases as records of money owed, without the slip or the words the
 * buyer wrote. "Deleted" is `User.deletedAt`, as for reviews.
 */
async function purgeDeletedBuyersCases(
  now: Date,
  result: ResellerRetentionResult
): Promise<void> {
  const due = await prisma.$queryRaw<
    Array<{ id: string; slipKey: string | null }>
  >`SELECT c."id", c."slipKey" FROM "ResellerProblemCase" c JOIN "User" u ON u."id" = c."buyerUserId" WHERE u."deletedAt" IS NOT NULL AND (c."slipKey" IS NOT NULL OR c."appealMessage" IS NOT NULL) LIMIT ${BATCH}`;

  for (const row of due) {
    try {
      if (row.slipKey) {
        await deleteResellerObject({
          key: row.slipKey,
          prefix: RESELLER_PREFIXES.problemSlips,
        });
        result.problemSlipsDeleted += 1;
      }
      await prisma.resellerProblemCase.updateMany({
        where: { id: row.id },
        data: { slipKey: null, slipPurgedAt: now, appealMessage: null },
      });
    } catch (error) {
      result.problemSlipsFailed += 1;
      console.error('[reseller-retention] could not purge a deleted account', {
        caseId: row.id,
        kind: error instanceof Error ? error.name : 'unknown',
      });
    }
  }
}
