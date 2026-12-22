/**
 * Pre-publish video review, Spark / Partnership Ads codes and strikes (Milestone 4, design 5.3.C,
 * Clauses 5.1, 6 and 7), behind `/api/admin/resellers/[id]/videos` and the ad-code reveal route.
 *
 * Lifecycle (every edge is a conditional `updateMany`, `count === 1`, with its audit row in the
 * same transaction; the Postgres CHECKs of the Milestone 1 migration back each rule up):
 *
 *   DRAFT_SUBMITTED | CHANGES_REQUESTED --review--> APPROVED | CHANGES_REQUESTED | REJECTED
 *   APPROVED --publish--> PUBLISHED          (publishedAt inside the contract term and >= reviewedAt)
 *   APPROVED | PUBLISHED --set_ad_codes-->   (AES-256-GCM, never stored or returned in plaintext)
 *   any live status --strike--> COMPLIANCE_STRIKE   (+1 on the reseller's strike counter)
 *
 * `prePublishApproved` becomes true ONLY when all 7 compliance checks are true (design C-04).
 *
 * This is one of the two files (with `serializers.ts`) that name the ad-code ciphertext columns,
 * and the only one that decrypts them, in `revealAdCode` alone: an explicit, audited, `no-store`
 * action. `ResellerVideoSubmission` is NOT granted to `money_svc`, so the plaintext never leaves
 * this service. The codes are never logged and never put in an audit row.
 */

import 'server-only';

import {
  decryptPaymentDetails,
  encryptPaymentDetails,
} from '@/lib/affiliate/payment-details-crypto';
import { prisma } from '@/lib/db/prisma';

import { AdminApiError } from './admin-api';
import type { PatchVideoInput, SubmitVideoInput } from './admin-schemas';
import { VIDEO_CHECK_KEYS } from './admin-schemas';
import { RESELLER_ADMIN_ACTION, writeResellerAudit } from './audit';
import { RESELLER_VIDEO_SELECT, serializeResellerVideo } from './serializers';
import { stringList } from './bonus-terms';
import { parsePublishedPost } from './urls';

const DAY_MS = 86_400_000;
/** Clock skew allowed for a date an admin typed "just now". */
const SKEW_MS = 5 * 60_000;

/** Spark Ads / Partnership Ads authorization codes are valid 30 to 60 days (Clause 6.2). */
export const AD_CODE_MIN_DAYS = 30;
export const AD_CODE_MAX_DAYS = 60;
/** A day of slack on either bound (time zones, a code issued late in the day). */
export const AD_CODE_TOLERANCE_DAYS = 1;

const REVIEWABLE = ['DRAFT_SUBMITTED', 'CHANGES_REQUESTED'] as const;
const STRIKEABLE = [
  'DRAFT_SUBMITTED',
  'CHANGES_REQUESTED',
  'APPROVED',
  'PUBLISHED',
] as const;

export type ResellerVideoDto = ReturnType<typeof serializeResellerVideo>;

/**
 * Why `publishedAt` is not acceptable, or null. It must be after the review (the
 * `ResellerVideoSubmission_published_approved_chk` rule), inside the contract term, and not in the
 * future. Pure, exported for the tests.
 */
export function publishWindowError(input: {
  publishedAt: Date;
  reviewedAt: Date;
  startDate: Date;
  endDate: Date;
  now: Date;
}): { code: string; message: string } | null {
  const at = input.publishedAt.getTime();
  if (Number.isNaN(at)) {
    return { code: 'INVALID_INPUT', message: 'The publish date is not valid' };
  }
  if (at > input.now.getTime() + SKEW_MS) {
    return {
      code: 'PUBLISH_DATE_IN_FUTURE',
      message: 'The publish date cannot be in the future',
    };
  }
  if (at < input.reviewedAt.getTime()) {
    return {
      code: 'PUBLISHED_BEFORE_APPROVAL',
      message: 'The video cannot be published before it was approved',
    };
  }
  if (at < input.startDate.getTime() || at > input.endDate.getTime()) {
    return {
      code: 'PUBLISHED_OUTSIDE_CONTRACT',
      message: 'The publish date is outside the contract term',
    };
  }
  return null;
}

/**
 * Why an ad-code expiry is not acceptable, or null: it must be in the future and at most 60 days
 * out; when the admin also states when the code was requested, the whole validity must be 30 to 60
 * days (with a day of tolerance). Pure, exported for the tests.
 */
export function adCodeWindowError(input: {
  expiresAt: Date;
  requestedAt: Date | null;
  now: Date;
}): string | null {
  const expires = input.expiresAt.getTime();
  const now = input.now.getTime();
  if (Number.isNaN(expires)) return 'The expiry date is not valid';
  if (expires <= now) return 'The code has already expired';
  if (expires - now > (AD_CODE_MAX_DAYS + AD_CODE_TOLERANCE_DAYS) * DAY_MS) {
    return `The code cannot be valid for more than ${AD_CODE_MAX_DAYS} days`;
  }
  if (input.requestedAt) {
    const requested = input.requestedAt.getTime();
    if (requested > now + SKEW_MS)
      return 'The request date cannot be in the future';
    const validity = (expires - requested) / DAY_MS;
    if (
      validity < AD_CODE_MIN_DAYS - AD_CODE_TOLERANCE_DAYS ||
      validity > AD_CODE_MAX_DAYS + AD_CODE_TOLERANCE_DAYS
    ) {
      return `A code is valid for ${AD_CODE_MIN_DAYS} to ${AD_CODE_MAX_DAYS} days from its request`;
    }
  }
  return null;
}

async function loadVideoDto(
  tx: Pick<typeof prisma, 'resellerVideoSubmission'>,
  id: string
): Promise<ResellerVideoDto> {
  const row = await tx.resellerVideoSubmission.findUniqueOrThrow({
    where: { id },
    select: RESELLER_VIDEO_SELECT,
  });
  return serializeResellerVideo(row);
}

/** Registers a draft video for review. The reseller must be ACTIVE with a live, in-term contract. */
export async function submitVideo(
  resellerId: string,
  input: SubmitVideoInput,
  adminId: string,
  ipAddress: string | null,
  actorRole: 'ADMIN' | 'RESELLER' = 'ADMIN'
): Promise<ResellerVideoDto> {
  return prisma.$transaction(async (tx) => {
    const now = new Date();
    const profile = await tx.resellerProfile.findUnique({
      where: { id: resellerId },
      select: { id: true, status: true },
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
    const contract = await tx.resellerContract.findFirst({
      where: {
        resellerId,
        status: 'ACTIVE',
        startDate: { lte: now },
        endDate: { gt: now },
      },
      select: { id: true, allowedPlatforms: true },
    });
    if (!contract) {
      throw new AdminApiError(
        409,
        'CONTRACT_NOT_ACTIVE',
        'The reseller has no active contract in term'
      );
    }
    if (!stringList(contract.allowedPlatforms).includes(input.platform)) {
      throw new AdminApiError(
        422,
        'PLATFORM_NOT_ALLOWED_BY_CONTRACT',
        'The contract does not cover videos on this platform'
      );
    }

    const created = await tx.resellerVideoSubmission.create({
      data: {
        resellerId,
        contractId: contract.id,
        platform: input.platform,
        title: input.title,
        captionText: input.captionText ?? null,
        draftUrl: input.draftUrl,
        status: 'DRAFT_SUBMITTED',
      },
      select: { id: true },
    });
    await writeResellerAudit(tx, {
      resellerId,
      actorId: adminId,
      actorRole,
      action: RESELLER_ADMIN_ACTION.VIDEO_SUBMITTED,
      entityType: 'ResellerVideoSubmission',
      entityId: created.id,
      metadata: { platform: input.platform, contractId: contract.id },
      ipAddress,
    });
    return loadVideoDto(tx, created.id);
  });
}

export async function patchVideo(
  resellerId: string,
  input: PatchVideoInput,
  adminId: string,
  ipAddress: string | null,
  actorRole: 'ADMIN' | 'RESELLER' = 'ADMIN'
): Promise<ResellerVideoDto> {
  switch (input.action) {
    case 'review':
      return reviewVideo(resellerId, input, adminId, ipAddress);
    case 'publish':
      return publishVideo(resellerId, input, adminId, ipAddress, actorRole);
    case 'set_ad_codes':
      return setAdCodes(resellerId, input, adminId, ipAddress, actorRole);
    case 'strike':
      return strikeVideo(resellerId, input, adminId, ipAddress);
  }
}

async function ownedVideo<T extends { id: string; resellerId: string } | null>(
  video: T,
  resellerId: string
): Promise<NonNullable<T>> {
  if (!video || video.resellerId !== resellerId) {
    throw new AdminApiError(404, 'NOT_FOUND', 'Video not found');
  }
  return video as NonNullable<T>;
}

type ReviewInput = Extract<PatchVideoInput, { action: 'review' }>;

async function reviewVideo(
  resellerId: string,
  input: ReviewInput,
  adminId: string,
  ipAddress: string | null
): Promise<ResellerVideoDto> {
  return prisma.$transaction(async (tx) => {
    const video = await ownedVideo(
      await tx.resellerVideoSubmission.findUnique({
        where: { id: input.videoId },
        select: {
          id: true,
          resellerId: true,
          status: true,
          platform: true,
        },
      }),
      resellerId
    );
    if (!(REVIEWABLE as readonly string[]).includes(video.status)) {
      throw new AdminApiError(
        409,
        'VIDEO_NOT_REVIEWABLE',
        'Only a submitted draft or a draft with requested changes can be reviewed'
      );
    }

    const checksPassed = VIDEO_CHECK_KEYS.filter((key) => input[key] === true);
    const approve = input.decision === 'APPROVE';
    if (approve && checksPassed.length !== VIDEO_CHECK_KEYS.length) {
      throw new AdminApiError(
        422,
        'CHECKS_INCOMPLETE',
        'All 7 compliance checks must pass before a video is approved'
      );
    }
    // X posts can be text or images, which never earn a View Bonus
    const isX = video.platform === 'X';
    if (approve && isX && input.checkXVideoPost !== true) {
      throw new AdminApiError(
        422,
        'X_VIDEO_CHECK_REQUIRED',
        'Confirm that this X post is a video before approving it'
      );
    }
    const status = approve
      ? 'APPROVED'
      : input.decision === 'REJECT'
        ? 'REJECTED'
        : 'CHANGES_REQUESTED';

    const moved = await tx.resellerVideoSubmission.updateMany({
      where: { id: video.id, status: { in: [...REVIEWABLE] } },
      data: {
        status,
        prePublishApproved: approve,
        checkEducationalFraming: input.checkEducationalFraming,
        checkNoProfitGuarantee: input.checkNoProfitGuarantee,
        checkNoExactSlCalls: input.checkNoExactSlCalls,
        checkNoFakeBalancesOrAi: input.checkNoFakeBalancesOrAi,
        checkCommercialDisclosed: input.checkCommercialDisclosed,
        checkAge18PlusTargeted: input.checkAge18PlusTargeted,
        checkUtmLinkPlaced: input.checkUtmLinkPlaced,
        reviewedBy: adminId,
        reviewedAt: new Date(),
        reviewNotes: input.reviewNotes ?? null,
      },
    });
    if (moved.count !== 1) {
      throw new AdminApiError(
        409,
        'VIDEO_NOT_REVIEWABLE',
        'The video was changed by someone else'
      );
    }
    await writeResellerAudit(tx, {
      resellerId,
      actorId: adminId,
      action: RESELLER_ADMIN_ACTION.VIDEO_REVIEWED,
      entityType: 'ResellerVideoSubmission',
      entityId: video.id,
      metadata: {
        decision: input.decision,
        status,
        checksPassed: checksPassed.length,
        ...(isX ? { checkXVideoPost: input.checkXVideoPost === true } : {}),
      },
      ipAddress,
    });
    return loadVideoDto(tx, video.id);
  });
}

type PublishInput = Extract<PatchVideoInput, { action: 'publish' }>;

const PUBLISHED_URL_MESSAGE = {
  HOST_NOT_ALLOWED: 'The link must be a post on the platform of this video',
  NO_POST_ID:
    'Paste the full link of the post (not a short or share link), so the post can be identified',
} as const;

async function publishVideo(
  resellerId: string,
  input: PublishInput,
  adminId: string,
  ipAddress: string | null,
  actorRole: 'ADMIN' | 'RESELLER' = 'ADMIN'
): Promise<ResellerVideoDto> {
  try {
    return await publishVideoTx(
      resellerId,
      input,
      adminId,
      ipAddress,
      actorRole
    );
  } catch (error) {
    // the only unique index a publish can hit: one live submission per post
    if ((error as { code?: string }).code === 'P2002') {
      throw new AdminApiError(
        409,
        'DUPLICATE_PUBLISHED_POST',
        'This post was already submitted for another video'
      );
    }
    throw error;
  }
}

async function publishVideoTx(
  resellerId: string,
  input: PublishInput,
  adminId: string,
  ipAddress: string | null,
  actorRole: 'ADMIN' | 'RESELLER'
): Promise<ResellerVideoDto> {
  return prisma.$transaction(async (tx) => {
    const video = await ownedVideo(
      await tx.resellerVideoSubmission.findUnique({
        where: { id: input.videoId },
        select: {
          id: true,
          resellerId: true,
          status: true,
          platform: true,
          prePublishApproved: true,
          reviewedAt: true,
          contract: {
            select: { id: true, status: true, startDate: true, endDate: true },
          },
        },
      }),
      resellerId
    );
    if (
      video.status !== 'APPROVED' ||
      !video.prePublishApproved ||
      video.reviewedAt === null
    ) {
      throw new AdminApiError(
        409,
        'VIDEO_NOT_APPROVED',
        'Only a pre-publish approved video can be marked published'
      );
    }
    if (video.contract.status !== 'ACTIVE') {
      throw new AdminApiError(
        409,
        'CONTRACT_NOT_ACTIVE',
        'The contract is not active'
      );
    }
    const problem = publishWindowError({
      publishedAt: input.publishedAt,
      reviewedAt: video.reviewedAt,
      startDate: video.contract.startDate,
      endDate: video.contract.endDate,
      now: new Date(),
    });
    if (problem) {
      throw new AdminApiError(422, problem.code, problem.message);
    }
    const post = parsePublishedPost(video.platform, input.publishedUrl);
    if (!post.ok) {
      throw new AdminApiError(
        422,
        post.reason === 'HOST_NOT_ALLOWED'
          ? 'PUBLISHED_URL_HOST_NOT_ALLOWED'
          : 'PUBLISHED_URL_NOT_CANONICAL',
        PUBLISHED_URL_MESSAGE[post.reason],
        { field: 'publishedUrl' }
      );
    }

    const moved = await tx.resellerVideoSubmission.updateMany({
      where: { id: video.id, status: 'APPROVED', prePublishApproved: true },
      data: {
        status: 'PUBLISHED',
        publishedUrl: input.publishedUrl,
        publishedAt: input.publishedAt,
        canonicalPostId: post.canonicalPostId,
      },
    });
    if (moved.count !== 1) {
      throw new AdminApiError(
        409,
        'VIDEO_NOT_APPROVED',
        'The video was changed by someone else'
      );
    }
    await writeResellerAudit(tx, {
      resellerId,
      actorId: adminId,
      actorRole,
      action: RESELLER_ADMIN_ACTION.VIDEO_PUBLISHED,
      entityType: 'ResellerVideoSubmission',
      entityId: video.id,
      metadata: {
        publishedAt: input.publishedAt.toISOString(),
        canonicalPostId: post.canonicalPostId,
      },
      ipAddress,
    });
    return loadVideoDto(tx, video.id);
  });
}

type AdCodesInput = Extract<PatchVideoInput, { action: 'set_ad_codes' }>;

async function setAdCodes(
  resellerId: string,
  input: AdCodesInput,
  adminId: string,
  ipAddress: string | null,
  actorRole: 'ADMIN' | 'RESELLER' = 'ADMIN'
): Promise<ResellerVideoDto> {
  return prisma.$transaction(async (tx) => {
    const now = new Date();
    const video = await ownedVideo(
      await tx.resellerVideoSubmission.findUnique({
        where: { id: input.videoId },
        select: { id: true, resellerId: true, status: true },
      }),
      resellerId
    );
    if (video.status !== 'APPROVED' && video.status !== 'PUBLISHED') {
      throw new AdminApiError(
        409,
        'VIDEO_NOT_APPROVED',
        'Ad codes can only be stored for an approved or published video'
      );
    }

    const data: {
      sparkAdsAuthCodeEncrypted?: string;
      sparkAdsRequestedAt?: Date;
      sparkAdsExpiresAt?: Date;
      metaPartnershipCodeEncrypted?: string;
      metaPartnershipExpiresAt?: Date;
    } = {};
    const kinds: string[] = [];

    if (input.sparkAdsAuthCode !== undefined && input.sparkAdsExpiresAt) {
      const problem = adCodeWindowError({
        expiresAt: input.sparkAdsExpiresAt,
        requestedAt: input.sparkAdsRequestedAt ?? null,
        now,
      });
      if (problem) {
        throw new AdminApiError(422, 'AD_CODE_EXPIRY_INVALID', problem, {
          field: 'sparkAdsExpiresAt',
        });
      }
      data.sparkAdsAuthCodeEncrypted = encryptPaymentDetails({
        code: input.sparkAdsAuthCode,
      });
      data.sparkAdsRequestedAt = input.sparkAdsRequestedAt ?? now;
      data.sparkAdsExpiresAt = input.sparkAdsExpiresAt;
      kinds.push('SPARK');
    }
    if (
      input.metaPartnershipCode !== undefined &&
      input.metaPartnershipExpiresAt
    ) {
      const problem = adCodeWindowError({
        expiresAt: input.metaPartnershipExpiresAt,
        requestedAt: null,
        now,
      });
      if (problem) {
        throw new AdminApiError(422, 'AD_CODE_EXPIRY_INVALID', problem, {
          field: 'metaPartnershipExpiresAt',
        });
      }
      data.metaPartnershipCodeEncrypted = encryptPaymentDetails({
        code: input.metaPartnershipCode,
      });
      data.metaPartnershipExpiresAt = input.metaPartnershipExpiresAt;
      kinds.push('META_PARTNERSHIP');
    }
    if (kinds.length === 0) {
      throw new AdminApiError(400, 'INVALID_INPUT', 'No ad code to store');
    }

    const moved = await tx.resellerVideoSubmission.updateMany({
      where: { id: video.id, status: { in: ['APPROVED', 'PUBLISHED'] } },
      data,
    });
    if (moved.count !== 1) {
      throw new AdminApiError(
        409,
        'VIDEO_NOT_APPROVED',
        'The video was changed by someone else'
      );
    }
    await writeResellerAudit(tx, {
      resellerId,
      actorId: adminId,
      actorRole,
      action: RESELLER_ADMIN_ACTION.AD_CODE_SUBMITTED,
      entityType: 'ResellerVideoSubmission',
      entityId: video.id,
      // never the code itself
      metadata: {
        kinds,
        ...(data.sparkAdsExpiresAt
          ? { sparkAdsExpiresAt: data.sparkAdsExpiresAt.toISOString() }
          : {}),
        ...(data.metaPartnershipExpiresAt
          ? {
              metaPartnershipExpiresAt:
                data.metaPartnershipExpiresAt.toISOString(),
            }
          : {}),
      },
      ipAddress,
    });
    return loadVideoDto(tx, video.id);
  });
}

type StrikeInput = Extract<PatchVideoInput, { action: 'strike' }>;

/** Marks the video COMPLIANCE_STRIKE and adds one to the reseller's counter, atomically. */
async function strikeVideo(
  resellerId: string,
  input: StrikeInput,
  adminId: string,
  ipAddress: string | null
): Promise<ResellerVideoDto> {
  return prisma.$transaction(async (tx) => {
    const video = await ownedVideo(
      await tx.resellerVideoSubmission.findUnique({
        where: { id: input.videoId },
        select: { id: true, resellerId: true, status: true },
      }),
      resellerId
    );
    if (!(STRIKEABLE as readonly string[]).includes(video.status)) {
      throw new AdminApiError(
        409,
        'VIDEO_NOT_STRIKEABLE',
        'This video already ended its review'
      );
    }
    const moved = await tx.resellerVideoSubmission.updateMany({
      where: { id: video.id, status: { in: [...STRIKEABLE] } },
      data: { status: 'COMPLIANCE_STRIKE', reviewNotes: input.reason },
    });
    if (moved.count !== 1) {
      throw new AdminApiError(
        409,
        'VIDEO_NOT_STRIKEABLE',
        'The video was changed by someone else'
      );
    }
    const profile = await tx.resellerProfile.update({
      where: { id: resellerId },
      data: { complianceStrikes: { increment: 1 } },
      select: { complianceStrikes: true },
    });
    await writeResellerAudit(tx, {
      resellerId,
      actorId: adminId,
      action: RESELLER_ADMIN_ACTION.VIDEO_STRIKE,
      entityType: 'ResellerVideoSubmission',
      entityId: video.id,
      metadata: {
        reason: input.reason,
        strikesAfter: profile.complianceStrikes,
      },
      ipAddress,
    });
    return loadVideoDto(tx, video.id);
  });
}

export type AdCodeKind = 'SPARK' | 'META_PARTNERSHIP';

/**
 * Returns ONE ad authorization code in plaintext to an admin who asked for it explicitly. The
 * audit row (`AD_CODE_REVEALED`, naming only the kind) is written after the value is decrypted and
 * BEFORE it is returned: if the audit cannot be written, the admin gets nothing. The route answers
 * `Cache-Control: no-store`, and the value is not logged.
 */
export async function revealAdCode(input: {
  videoId: string;
  kind: AdCodeKind;
  adminId: string;
  ipAddress: string | null;
}): Promise<{ kind: AdCodeKind; code: string; expiresAt: string | null }> {
  const row = await prisma.resellerVideoSubmission.findUnique({
    where: { id: input.videoId },
    select: {
      id: true,
      resellerId: true,
      sparkAdsAuthCodeEncrypted: true,
      sparkAdsExpiresAt: true,
      metaPartnershipCodeEncrypted: true,
      metaPartnershipExpiresAt: true,
    },
  });
  if (!row) throw new AdminApiError(404, 'NOT_FOUND', 'Video not found');

  const spark = input.kind === 'SPARK';
  const blob = spark
    ? row.sparkAdsAuthCodeEncrypted
    : row.metaPartnershipCodeEncrypted;
  const expiresAt = spark
    ? row.sparkAdsExpiresAt
    : row.metaPartnershipExpiresAt;
  if (blob === null) {
    throw new AdminApiError(
      404,
      'NO_AD_CODE',
      'No code is stored for this video'
    );
  }
  if (expiresAt !== null && expiresAt.getTime() <= Date.now()) {
    throw new AdminApiError(410, 'AD_CODE_EXPIRED', 'This code has expired');
  }

  let code: string;
  try {
    const value = decryptPaymentDetails(blob);
    const inner =
      value !== null && typeof value === 'object'
        ? (value as Record<string, unknown>)['code']
        : undefined;
    if (typeof inner !== 'string' || inner.length === 0) {
      throw new Error('unreadable');
    }
    code = inner;
  } catch {
    throw new AdminApiError(
      500,
      'AD_CODE_UNREADABLE',
      'The stored code could not be read'
    );
  }

  await writeResellerAudit(prisma, {
    resellerId: row.resellerId,
    actorId: input.adminId,
    action: RESELLER_ADMIN_ACTION.AD_CODE_REVEALED,
    entityType: 'ResellerVideoSubmission',
    entityId: row.id,
    metadata: { kind: input.kind },
    ipAddress: input.ipAddress,
  });
  return {
    kind: input.kind,
    code,
    expiresAt: expiresAt?.toISOString() ?? null,
  };
}

/** Videos of one reseller, newest first (a DTO list; no ciphertext, no key). */
export async function listResellerVideos(
  resellerId: string
): Promise<ResellerVideoDto[]> {
  const rows = await prisma.resellerVideoSubmission.findMany({
    where: { resellerId },
    orderBy: { createdAt: 'desc' },
    take: 100,
    select: RESELLER_VIDEO_SELECT,
  });
  return rows.map(serializeResellerVideo);
}

/**
 * Retention (Clause 6.2, Milestone 4): clears an ad authorization code once its own expiry has
 * passed. The expiry timestamp stays (it records when the code lapsed); the ciphertext does not.
 * Write-only: nothing is read or decrypted. Returns how many codes were cleared, per kind.
 */
export async function purgeExpiredAdCodes(
  now: Date
): Promise<{ spark: number; metaPartnership: number }> {
  const spark = await prisma.resellerVideoSubmission.updateMany({
    where: {
      sparkAdsAuthCodeEncrypted: { not: null },
      sparkAdsExpiresAt: { lte: now },
    },
    data: { sparkAdsAuthCodeEncrypted: null },
  });
  const meta = await prisma.resellerVideoSubmission.updateMany({
    where: {
      metaPartnershipCodeEncrypted: { not: null },
      metaPartnershipExpiresAt: { lte: now },
    },
    data: { metaPartnershipCodeEncrypted: null },
  });
  return { spark: spark.count, metaPartnership: meta.count };
}
