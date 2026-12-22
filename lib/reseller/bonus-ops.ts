/**
 * View Bonus claims, the monolith half (Milestone 4, design 5.3.C, Clauses 5.2 and 5.3; View
 * Bonus v2 M1: claim deadline, per-contract video cap and the geo mode stamp).
 *
 * `submitBonusClaim` records a claim: it validates the video and the window FIRST, stores the
 * Audience Analytics screenshot under `reseller-analytics/<videoId>/<sha16>.<ext>`, and inserts a
 * `SUBMITTED` claim stamped with the CONTRACT's rate and cap (never a constant) and the geo mode
 * that applies to the video's platform. The contract's `maxBonusVideosPerContract` is counted under
 * a row lock on the contract, so two claims cannot both take the last slot. It decides and
 * pays nothing: the Step-Up decision (`APPROVE`, `PAY`, `REJECT`, with the integer-cent bonus, the
 * geo / bot gate and the W-8BEN gate) runs in money-service, which the PATCH route forwards to with
 * no local fallback. `signBonusScreenshot` is the audited 60-second viewer.
 */

import 'server-only';

import { Prisma } from '.prisma/non-market-client';

import { prisma } from '@/lib/db/prisma';

import { AdminApiError } from './admin-api';
import type { SubmitBonusClaimInput } from './admin-schemas';
import { RESELLER_ADMIN_ACTION, writeResellerAudit } from './audit';
import { claimWindow, effectiveClaimGeoMode } from './bonus-terms';
import {
  RESELLER_BONUS_CLAIM_SELECT,
  serializeResellerBonusClaim,
} from './serializers';
import {
  RESELLER_PREFIXES,
  analyticsKey,
  checkSlipImage,
  deleteResellerObject,
  putResellerObject,
  signResellerObject,
  slipSha256,
} from './storage';

const SKEW_MS = 5 * 60_000;

/** A claim can still be filed after these contract statuses (design L10): the video was published in term. */
const CLAIMABLE_CONTRACT_STATUSES = [
  'ACTIVE',
  'EXPIRED',
  'TERMINATED_CONVENIENCE',
] as const;

export type ResellerBonusClaimDto = ReturnType<
  typeof serializeResellerBonusClaim
>;

/** Which unique rule a Prisma `P2002` on a claim broke (the hash index, or the one-per-video index). */
export function claimConflictOf(
  error: unknown
): 'DUPLICATE_ANALYTICS_SCREENSHOT' | 'CLAIM_ALREADY_OPEN' | null {
  const e = error as { code?: string; meta?: unknown } | null;
  if (e?.code !== 'P2002') return null;
  const where = JSON.stringify(e.meta ?? {});
  return /screenshotSha256/i.test(where)
    ? 'DUPLICATE_ANALYTICS_SCREENSHOT'
    : 'CLAIM_ALREADY_OPEN';
}

const CONFLICT_MESSAGE = {
  DUPLICATE_ANALYTICS_SCREENSHOT:
    'That screenshot was already used for another bonus claim',
  CLAIM_ALREADY_OPEN:
    'This video already has a bonus claim that was not rejected',
} as const;

/** Every claim of one reseller, newest first (no R2 key, no screenshot hash). */
export async function listBonusClaims(
  resellerId: string
): Promise<ResellerBonusClaimDto[]> {
  const rows = await prisma.resellerViewBonusClaim.findMany({
    where: { resellerId },
    orderBy: { createdAt: 'desc' },
    take: 100,
    select: RESELLER_BONUS_CLAIM_SELECT,
  });
  return rows.map(serializeResellerBonusClaim);
}

export async function submitBonusClaim(
  videoId: string,
  input: SubmitBonusClaimInput,
  screenshot: Uint8Array | null,
  adminId: string,
  ipAddress: string | null,
  /**
   * Milestone 5 self-serve: `{ role: 'RESELLER', resellerId }` makes a video that belongs to
   * another reseller a 404 (checked before anything is stored) and signs the audit row as the
   * reseller. The admin route passes nothing.
   */
  actor: { role: 'ADMIN' | 'RESELLER'; resellerId?: string } = {
    role: 'ADMIN',
  }
): Promise<ResellerBonusClaimDto> {
  if (!screenshot) {
    throw new AdminApiError(
      400,
      'SCREENSHOT_REQUIRED',
      'Attach the Day-30 Audience Analytics screenshot'
    );
  }
  const check = checkSlipImage(screenshot);
  if (!check.ok) {
    throw new AdminApiError(
      check.reason === 'TOO_LARGE' ? 413 : 400,
      check.reason === 'TOO_LARGE' ? 'FILE_TOO_LARGE' : 'NOT_AN_IMAGE',
      check.reason === 'TOO_LARGE'
        ? 'The screenshot is larger than 4 MB'
        : 'The screenshot must be a JPEG, PNG or WebP image'
    );
  }
  const sha256 = slipSha256(screenshot);

  const now = new Date();
  const video = await prisma.resellerVideoSubmission.findUnique({
    where: { id: videoId },
    select: {
      id: true,
      resellerId: true,
      status: true,
      prePublishApproved: true,
      publishedAt: true,
      platform: true,
      contract: {
        select: {
          id: true,
          status: true,
          viewBonusRatePer1kUsd: true,
          viewBonusCapUsd: true,
          viewBonusWindowDays: true,
          viewBonusGraceDays: true,
          maxBonusVideosPerContract: true,
          bonusGeoMode: true,
          bonusGeoPlatforms: true,
        },
      },
      bonusClaims: { select: { status: true, reviewedAt: true } },
    },
  });
  if (
    !video ||
    (actor.resellerId !== undefined && video.resellerId !== actor.resellerId)
  ) {
    throw new AdminApiError(404, 'NOT_FOUND', 'Video not found');
  }
  if (
    !video.prePublishApproved ||
    video.publishedAt === null ||
    video.status !== 'PUBLISHED'
  ) {
    throw new AdminApiError(
      422,
      'VIDEO_NOT_ELIGIBLE',
      'Only a pre-publish approved, published video can earn a View Bonus'
    );
  }
  if (
    !(CLAIMABLE_CONTRACT_STATUSES as readonly string[]).includes(
      video.contract.status
    )
  ) {
    throw new AdminApiError(
      422,
      'CONTRACT_NOT_CLAIMABLE',
      'The contract no longer allows new bonus claims'
    );
  }
  const { opensAt, closesAt } = claimWindow({
    publishedAt: video.publishedAt,
    windowDays: video.contract.viewBonusWindowDays,
    graceDays: video.contract.viewBonusGraceDays,
    priorClaims: video.bonusClaims,
  });
  if (now.getTime() < opensAt.getTime()) {
    throw new AdminApiError(
      422,
      'BONUS_WINDOW_NOT_ELAPSED',
      `The Day-${video.contract.viewBonusWindowDays} window has not elapsed yet`,
      { claimOpensAt: opensAt.toISOString() }
    );
  }
  // a video that already has a claim that stands answers CLAIM_ALREADY_OPEN below, not "expired"
  if (
    closesAt !== null &&
    now.getTime() > closesAt.getTime() &&
    video.bonusClaims.every((c) => c.status === 'REJECTED')
  ) {
    throw new AdminApiError(
      422,
      'BONUS_CLAIM_WINDOW_EXPIRED',
      'The claim period for this video has ended',
      { claimClosesAt: closesAt.toISOString() }
    );
  }
  if (
    input.analyticsCapturedAt.getTime() > now.getTime() + SKEW_MS ||
    input.analyticsCapturedAt.getTime() < video.publishedAt.getTime()
  ) {
    throw new AdminApiError(
      422,
      'ANALYTICS_DATE_INVALID',
      'The screenshot date must be after the video was published and not in the future'
    );
  }

  const key = analyticsKey(video.id, screenshot, check.extension);
  await putResellerObject({
    key,
    prefix: RESELLER_PREFIXES.analytics,
    body: screenshot,
    contentType: check.contentType,
  });

  try {
    const claim = await prisma.$transaction(
      async (tx) => {
        const open = await tx.resellerViewBonusClaim.findFirst({
          where: { videoSubmissionId: video.id, status: { not: 'REJECTED' } },
          select: { id: true },
        });
        if (open) {
          throw new AdminApiError(
            409,
            'CLAIM_ALREADY_OPEN',
            CONFLICT_MESSAGE.CLAIM_ALREADY_OPEN
          );
        }
        const reused = await tx.resellerViewBonusClaim.findFirst({
          where: { screenshotSha256: sha256, status: { not: 'REJECTED' } },
          select: { id: true },
        });
        if (reused) {
          throw new AdminApiError(
            409,
            'DUPLICATE_ANALYTICS_SCREENSHOT',
            CONFLICT_MESSAGE.DUPLICATE_ANALYTICS_SCREENSHOT
          );
        }

        const maxVideos = video.contract.maxBonusVideosPerContract;
        if (maxVideos !== null) {
          // Serialize claims of this contract: two cannot both take the last slot.
          await tx.$queryRaw(
            Prisma.sql`SELECT "id" FROM "ResellerContract" WHERE "id" = ${video.contract.id} FOR UPDATE`
          );
          const used = await tx.resellerViewBonusClaim.count({
            where: {
              contractId: video.contract.id,
              status: { not: 'REJECTED' },
            },
          });
          if (used >= maxVideos) {
            throw new AdminApiError(
              422,
              'BONUS_CONTRACT_CAP_REACHED',
              `This contract pays a View Bonus on at most ${maxVideos} videos`,
              { maxBonusVideosPerContract: maxVideos }
            );
          }
        }

        const created = await tx.resellerViewBonusClaim.create({
          data: {
            videoSubmissionId: video.id,
            resellerId: video.resellerId,
            contractId: video.contract.id,
            analyticsCapturedAt: input.analyticsCapturedAt,
            screenshotKey: key,
            screenshotSha256: sha256,
            reportedOrganicViews: input.reportedOrganicViews,
            // the contract's own stamped figures, copied as they are
            ratePer1kUsd: video.contract.viewBonusRatePer1kUsd,
            capUsd: video.contract.viewBonusCapUsd,
            bonusGeoMode: effectiveClaimGeoMode(video.contract, video.platform),
            status: 'SUBMITTED',
          },
          select: RESELLER_BONUS_CLAIM_SELECT,
        });
        await writeResellerAudit(tx, {
          resellerId: video.resellerId,
          actorId: adminId,
          actorRole: actor.role,
          action: RESELLER_ADMIN_ACTION.BONUS_CLAIM_SUBMITTED,
          entityType: 'ResellerViewBonusClaim',
          entityId: created.id,
          metadata: {
            videoSubmissionId: video.id,
            reportedOrganicViews: input.reportedOrganicViews,
          },
          ipAddress,
        });
        return created;
      },
      { maxWait: 5_000, timeout: 20_000 }
    );
    return serializeResellerBonusClaim(claim);
  } catch (error) {
    // Content-addressed key: only remove the object if no claim row points at it (a REJECTED
    // earlier claim of the same video may share it).
    const stillReferenced = await prisma.resellerViewBonusClaim
      .count({ where: { screenshotKey: key } })
      .catch(() => 1);
    if (stillReferenced === 0) {
      await deleteResellerObject({
        key,
        prefix: RESELLER_PREFIXES.analytics,
      }).catch(() => undefined);
    }
    const conflict = claimConflictOf(error);
    if (conflict) {
      throw new AdminApiError(409, conflict, CONFLICT_MESSAGE[conflict]);
    }
    throw error;
  }
}

/** A 60-second presigned URL of the claim's screenshot, with an `ANALYTICS_VIEWED` audit row. */
export async function signBonusScreenshot(
  claimId: string,
  adminId: string,
  ipAddress: string | null
): Promise<{ url: string; expiresInSeconds: number }> {
  const claim = await prisma.resellerViewBonusClaim.findUnique({
    where: { id: claimId },
    select: {
      id: true,
      resellerId: true,
      screenshotKey: true,
      retentionPurgedAt: true,
    },
  });
  if (!claim)
    throw new AdminApiError(404, 'NOT_FOUND', 'Bonus claim not found');
  if (!claim.screenshotKey) {
    throw new AdminApiError(
      claim.retentionPurgedAt ? 410 : 404,
      claim.retentionPurgedAt ? 'SCREENSHOT_PURGED' : 'NO_SCREENSHOT',
      claim.retentionPurgedAt
        ? 'The screenshot was deleted after the 90-day retention period'
        : 'This claim has no screenshot'
    );
  }
  const url = await signResellerObject({
    key: claim.screenshotKey,
    prefix: RESELLER_PREFIXES.analytics,
  });
  await writeResellerAudit(prisma, {
    resellerId: claim.resellerId,
    actorId: adminId,
    action: RESELLER_ADMIN_ACTION.ANALYTICS_VIEWED,
    entityType: 'ResellerViewBonusClaim',
    entityId: claim.id,
    ipAddress,
  });
  return { url, expiresInSeconds: 60 };
}
