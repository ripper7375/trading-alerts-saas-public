/**
 * View Bonus claims, the monolith half (Milestone 4, design 5.3.C, Clauses 5.2 and 5.3; View
 * Bonus v2 M1: claim deadline, per-contract video cap and the geo mode stamp; M2: the screen
 * recording of a `VIDEO_RECORDING` contract).
 *
 * `submitBonusClaim` records a claim: it validates the video and the window FIRST, stores the
 * Audience Analytics screenshot under `reseller-analytics/<videoId>/<sha16>.<ext>`, and inserts a
 * `SUBMITTED` claim stamped with the CONTRACT's rate and cap (never a constant) and the geo mode
 * that applies to the video's platform. The contract's `maxBonusVideosPerContract` is counted under
 * a row lock on the contract, so two claims cannot both take the last slot. It decides and
 * pays nothing: the Step-Up decision (`APPROVE`, `PAY`, `REJECT`, with the integer-cent bonus, the
 * geo / bot gate and the W-8BEN gate) runs in money-service, which the PATCH route forwards to with
 * no local fallback. `signBonusScreenshot` is the audited viewer (60 seconds for a screenshot,
 * 10 minutes for a recording).
 *
 * A recording is filed in two steps: `createEvidenceUpload` records an upload intent and hands the
 * browser a presigned PUT into the dedicated evidence bucket; `commitVideoBonusClaim` checks what
 * actually arrived (size, container magic bytes, a server-computed SHA-256) before the claim exists.
 */

import 'server-only';

import { createHash, randomUUID } from 'crypto';

import { Prisma } from '.prisma/non-market-client';

import { prisma } from '@/lib/db/prisma';

import { AdminApiError } from './admin-api';
import type { SubmitBonusClaimInput } from './admin-schemas';
import { RESELLER_ADMIN_ACTION, writeResellerAudit } from './audit';
import { claimWindow, effectiveClaimGeoMode } from './bonus-terms';
import {
  EVIDENCE_PUT_URL_TTL_SECONDS,
  EVIDENCE_VIEW_URL_TTL_SECONDS,
  MAX_EVIDENCE_VIDEO_BYTES,
  type EvidenceVideoContentType,
} from './evidence-config';
import { isVideoEvidenceEnabled } from './evidence-gates';
import {
  EVIDENCE_HEADER_BYTES,
  checkEvidenceVideo,
  extensionOfVideoType,
} from './evidence-video';
import {
  RESELLER_BONUS_CLAIM_SELECT,
  serializeResellerBonusClaim,
} from './serializers';
import {
  RESELLER_PREFIXES,
  analyticsKey,
  checkSlipImage,
  deleteResellerObject,
  evidenceKey,
  headEvidence,
  putResellerObject,
  readEvidenceRange,
  signEvidenceUpload,
  signResellerObject,
  slipSha256,
  streamEvidence,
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
    'That screenshot or recording was already used for another bonus claim',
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

/** Who is filing: an admin, or the reseller (then only their own videos exist). */
export interface ClaimActor {
  role: 'ADMIN' | 'RESELLER';
  resellerId?: string;
}

/**
 * The video with what the claim rules need, or the refusal a claim on it would get: 404 (unknown,
 * or another reseller's), not published, contract closed, claim window not open or over. It says
 * nothing about an open claim or the cap (`insertClaim` decides those under the row lock).
 */
async function loadClaimableVideo(
  videoId: string,
  actor: ClaimActor,
  now: Date
) {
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
          bonusEvidenceMode: true,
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
  return { ...video, publishedAt: video.publishedAt };
}

type ClaimableVideo = Awaited<ReturnType<typeof loadClaimableVideo>>;

/** What differs between a screenshot claim and a recording claim. */
interface ClaimEvidence {
  data: {
    analyticsCapturedAt: Date;
    screenshotKey: string;
    screenshotSha256: string;
    reportedOrganicViews: number | null;
    evidenceType?: 'VIDEO';
    evidenceMime?: string;
    evidenceBytes?: number;
  };
  auditMetadata: Record<string, string | number>;
}

const capReachedError = (max: number): AdminApiError =>
  new AdminApiError(
    422,
    'BONUS_CONTRACT_CAP_REACHED',
    `This contract pays a View Bonus on at most ${max} videos`,
    { maxBonusVideosPerContract: max }
  );

/**
 * The checks and the insert of one claim, inside the caller's transaction: one claim per video,
 * one use per evidence hash, the contract's video cap under a row lock, then the claim (with the
 * CONTRACT's stamped rate, cap and geo mode) and its audit row.
 */
async function insertClaim(
  tx: Prisma.TransactionClient,
  video: ClaimableVideo,
  evidence: ClaimEvidence,
  audit: { actorId: string; role: ClaimActor['role']; ipAddress: string | null }
) {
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
    where: {
      screenshotSha256: evidence.data.screenshotSha256,
      status: { not: 'REJECTED' },
    },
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
      where: { contractId: video.contract.id, status: { not: 'REJECTED' } },
    });
    if (used >= maxVideos) throw capReachedError(maxVideos);
  }

  const created = await tx.resellerViewBonusClaim.create({
    data: {
      videoSubmissionId: video.id,
      resellerId: video.resellerId,
      contractId: video.contract.id,
      ...evidence.data,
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
    actorId: audit.actorId,
    actorRole: audit.role,
    action: RESELLER_ADMIN_ACTION.BONUS_CLAIM_SUBMITTED,
    entityType: 'ResellerViewBonusClaim',
    entityId: created.id,
    metadata: { videoSubmissionId: video.id, ...evidence.auditMetadata },
    ipAddress: audit.ipAddress,
  });
  return created;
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
  actor: ClaimActor = { role: 'ADMIN' }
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
  const video = await loadClaimableVideo(videoId, actor, now);
  if (video.contract.bonusEvidenceMode === 'VIDEO_RECORDING') {
    throw new AdminApiError(
      422,
      'EVIDENCE_MODE_VIDEO_REQUIRED',
      'This contract asks for a screen recording, not a screenshot'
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
      (tx) =>
        insertClaim(
          tx,
          video,
          {
            data: {
              analyticsCapturedAt: input.analyticsCapturedAt,
              screenshotKey: key,
              screenshotSha256: sha256,
              reportedOrganicViews: input.reportedOrganicViews,
            },
            auditMetadata: {
              reportedOrganicViews: input.reportedOrganicViews,
            },
          },
          { actorId: adminId, role: actor.role, ipAddress }
        ),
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
    throw claimError(error);
  }
}

/** A `P2002` race becomes the same 409 the up-front check gives. */
function claimError(error: unknown): unknown {
  const conflict = claimConflictOf(error);
  return conflict
    ? new AdminApiError(409, conflict, CONFLICT_MESSAGE[conflict])
    : error;
}

// ─── Screen recording (View Bonus v2 M2) ────────────────────────────────────

function assertVideoEvidenceOn(): void {
  if (!isVideoEvidenceEnabled()) {
    throw new AdminApiError(
      503,
      'VIDEO_EVIDENCE_DISABLED',
      'Screen-recording upload is not available yet'
    );
  }
}

function assertRecordingContract(video: ClaimableVideo): void {
  if (video.contract.bonusEvidenceMode !== 'VIDEO_RECORDING') {
    throw new AdminApiError(
      422,
      'EVIDENCE_MODE_IMAGE_REQUIRED',
      'This contract asks for a screenshot, not a screen recording'
    );
  }
}

export interface EvidenceUploadTicket {
  uploadId: string;
  url: string;
  method: 'PUT';
  /** The headers the browser MUST send with the PUT (they are part of the signature). */
  headers: Record<string, string>;
  expiresInSeconds: number;
}

/**
 * Step 1: checks the reseller may still claim on this video (the cap and open-claim answers are
 * advisory here; the commit decides them under the row lock), records the intent and signs a PUT
 * for exactly the declared type and size.
 */
export async function createEvidenceUpload(
  videoId: string,
  input: { contentType: EvidenceVideoContentType; bytes: number },
  actor: ClaimActor & { resellerId: string }
): Promise<EvidenceUploadTicket> {
  assertVideoEvidenceOn();
  if (input.bytes > MAX_EVIDENCE_VIDEO_BYTES) {
    throw new AdminApiError(
      413,
      'FILE_TOO_LARGE',
      'The recording is too large',
      { maxBytes: MAX_EVIDENCE_VIDEO_BYTES }
    );
  }
  const now = new Date();
  const video = await loadClaimableVideo(videoId, actor, now);
  assertRecordingContract(video);
  if (video.bonusClaims.some((c) => c.status !== 'REJECTED')) {
    throw new AdminApiError(
      409,
      'CLAIM_ALREADY_OPEN',
      CONFLICT_MESSAGE.CLAIM_ALREADY_OPEN
    );
  }
  const maxVideos = video.contract.maxBonusVideosPerContract;
  if (maxVideos !== null) {
    const used = await prisma.resellerViewBonusClaim.count({
      where: { contractId: video.contract.id, status: { not: 'REJECTED' } },
    });
    if (used >= maxVideos) throw capReachedError(maxVideos);
  }

  const key = evidenceKey(
    video.id,
    randomUUID(),
    extensionOfVideoType(input.contentType)
  );
  const url = await signEvidenceUpload({
    key,
    contentType: input.contentType,
    contentLength: input.bytes,
    expiresInSeconds: EVIDENCE_PUT_URL_TTL_SECONDS,
  });
  const intent = await prisma.resellerBonusEvidenceUpload.create({
    data: {
      resellerId: video.resellerId,
      videoSubmissionId: video.id,
      objectKey: key,
      contentType: input.contentType,
      declaredBytes: input.bytes,
      expiresAt: new Date(now.getTime() + EVIDENCE_PUT_URL_TTL_SECONDS * 1000),
    },
    select: { id: true },
  });
  return {
    uploadId: intent.id,
    url,
    method: 'PUT',
    headers: { 'Content-Type': input.contentType, 'If-None-Match': '*' },
    expiresInSeconds: EVIDENCE_PUT_URL_TTL_SECONDS,
  };
}

/** SHA-256 and length of a stored object, read as a stream (flat memory, never the client's word). */
async function hashEvidence(
  key: string
): Promise<{ sha256: string; bytes: number }> {
  const hash = createHash('sha256');
  let bytes = 0;
  for await (const chunk of await streamEvidence(key)) {
    bytes += chunk.byteLength;
    if (bytes > MAX_EVIDENCE_VIDEO_BYTES) break;
    hash.update(chunk);
  }
  return { sha256: hash.digest('hex'), bytes };
}

/** A recording that will never back a claim is removed at once (the intent stays for the cron). */
const dropEvidence = (key: string): Promise<void> =>
  deleteResellerObject({ key, prefix: RESELLER_PREFIXES.evidence }).catch(
    () => undefined
  );

/**
 * Step 2: turns an uploaded recording into a claim. Ownership of an unconsumed intent, the same
 * claim rules, the object's real size, its container magic bytes and a streamed SHA-256; then one
 * transaction consumes the intent, inserts the claim (no typed views: `analyticsCapturedAt` is now)
 * and queues the AI review. The caller schedules the review job after the response.
 */
export async function commitVideoBonusClaim(
  videoId: string,
  uploadId: string,
  userId: string,
  ipAddress: string | null,
  actor: ClaimActor & { resellerId: string }
): Promise<ResellerBonusClaimDto> {
  assertVideoEvidenceOn();
  const intent = await prisma.resellerBonusEvidenceUpload.findUnique({
    where: { id: uploadId },
  });
  if (
    !intent ||
    intent.resellerId !== actor.resellerId ||
    intent.videoSubmissionId !== videoId
  ) {
    throw new AdminApiError(404, 'UPLOAD_NOT_FOUND', 'Upload not found');
  }
  if (intent.consumedAt !== null) {
    throw new AdminApiError(
      409,
      'UPLOAD_ALREADY_USED',
      'That upload already filed a claim'
    );
  }
  const now = new Date();
  const video = await loadClaimableVideo(videoId, actor, now);
  assertRecordingContract(video);

  const key = intent.objectKey;
  const stored = await headEvidence(key);
  if (!stored) {
    throw new AdminApiError(
      409,
      'UPLOAD_INCOMPLETE',
      'The recording has not finished uploading'
    );
  }
  if (
    stored.contentLength !== intent.declaredBytes ||
    stored.contentLength > MAX_EVIDENCE_VIDEO_BYTES
  ) {
    await dropEvidence(key);
    throw new AdminApiError(
      422,
      'UPLOAD_SIZE_MISMATCH',
      'The uploaded file does not have the announced size'
    );
  }
  const container = checkEvidenceVideo(
    await readEvidenceRange(key, 0, EVIDENCE_HEADER_BYTES - 1)
  );
  if (!container.ok) {
    await dropEvidence(key);
    throw new AdminApiError(
      422,
      'NOT_A_VIDEO',
      'The recording must be an MP4, MOV or WebM video'
    );
  }
  const { sha256, bytes } = await hashEvidence(key);
  if (bytes !== stored.contentLength) {
    throw new AdminApiError(
      409,
      'UPLOAD_INCOMPLETE',
      'The recording could not be read completely. Please try again'
    );
  }

  try {
    const claim = await prisma.$transaction(
      async (tx) => {
        const consumed = await tx.resellerBonusEvidenceUpload.updateMany({
          where: { id: intent.id, consumedAt: null },
          data: { consumedAt: now },
        });
        if (consumed.count !== 1) {
          throw new AdminApiError(
            409,
            'UPLOAD_ALREADY_USED',
            'That upload already filed a claim'
          );
        }
        const created = await insertClaim(
          tx,
          video,
          {
            data: {
              analyticsCapturedAt: now,
              screenshotKey: key,
              screenshotSha256: sha256,
              reportedOrganicViews: null,
              evidenceType: 'VIDEO',
              evidenceMime: container.contentType,
              evidenceBytes: bytes,
            },
            auditMetadata: { evidenceType: 'VIDEO', evidenceBytes: bytes },
          },
          { actorId: userId, role: actor.role, ipAddress }
        );
        await tx.resellerBonusAiReview.create({
          data: { claimId: created.id, status: 'QUEUED' },
        });
        return created;
      },
      { maxWait: 5_000, timeout: 20_000 }
    );
    return serializeResellerBonusClaim(claim);
  } catch (error) {
    const refusal = claimError(error);
    // A duplicate recording can never be filed: the object is this intent's alone.
    if (
      refusal instanceof AdminApiError &&
      refusal.code === 'DUPLICATE_ANALYTICS_SCREENSHOT'
    ) {
      await dropEvidence(key);
    }
    throw refusal;
  }
}

/** Where a claim's recording lives, for the AI review worker. `null` when there is none. */
export async function loadEvidenceForReview(
  claimId: string
): Promise<{ key: string; mime: string; bytes: number } | null> {
  const claim = await prisma.resellerViewBonusClaim.findUnique({
    where: { id: claimId },
    select: {
      evidenceType: true,
      evidenceMime: true,
      evidenceBytes: true,
      screenshotKey: true,
    },
  });
  if (!claim || claim.evidenceType !== 'VIDEO' || !claim.screenshotKey) {
    return null;
  }
  return {
    key: claim.screenshotKey,
    mime: claim.evidenceMime ?? 'video/mp4',
    bytes: claim.evidenceBytes ?? 0,
  };
}

/**
 * A short-lived presigned URL of the claim's evidence, with an `ANALYTICS_VIEWED` audit row:
 * 60 seconds for a screenshot, 10 minutes for a recording.
 */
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
      evidenceType: true,
    },
  });
  if (!claim)
    throw new AdminApiError(404, 'NOT_FOUND', 'Bonus claim not found');
  if (!claim.screenshotKey) {
    throw new AdminApiError(
      claim.retentionPurgedAt ? 410 : 404,
      claim.retentionPurgedAt ? 'SCREENSHOT_PURGED' : 'NO_SCREENSHOT',
      claim.retentionPurgedAt
        ? 'The evidence was deleted after the 90-day retention period'
        : 'This claim has no screenshot'
    );
  }
  const isVideo = claim.evidenceType === 'VIDEO';
  const url = await signResellerObject({
    key: claim.screenshotKey,
    ...(isVideo
      ? {
          prefix: RESELLER_PREFIXES.evidence,
          expiresInSeconds: EVIDENCE_VIEW_URL_TTL_SECONDS,
        }
      : { prefix: RESELLER_PREFIXES.analytics }),
  });
  await writeResellerAudit(prisma, {
    resellerId: claim.resellerId,
    actorId: adminId,
    action: RESELLER_ADMIN_ACTION.ANALYTICS_VIEWED,
    entityType: 'ResellerViewBonusClaim',
    entityId: claim.id,
    ipAddress,
  });
  return {
    url,
    expiresInSeconds: isVideo ? EVIDENCE_VIEW_URL_TTL_SECONDS : 60,
  };
}
