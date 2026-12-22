/**
 * The admin triage queue of View Bonus claims (View Bonus v2 M2): the list, the Retry of the AI
 * pre-screen, and the drift check of a batch approval. It reads claims and their AI reviews; the
 * only rows it writes are reviews and the audit log. Money decisions stay in money-service.
 *
 * Server only.
 */

import 'server-only';

import { Prisma } from '.prisma/non-market-client';

import { prisma } from '@/lib/db/prisma';

import { AdminApiError } from './admin-api';
import { RESELLER_ADMIN_ACTION, writeResellerAudit } from './audit';
import { AI_REVIEW_STALE_AFTER_MS } from './evidence-config';
import { isAiVideoReviewEnabled } from './evidence-gates';
import { isYouTubeApiEnabled } from './youtube-config';

export const QUEUE_LANES = [
  'GREEN',
  'AMBER',
  'RED',
  'PENDING',
  'MANUAL',
] as const;
export type QueueLane = (typeof QUEUE_LANES)[number];

const OPEN_STATUSES = ['SUBMITTED', 'UNDER_REVIEW'];
/** One page of the queue, oldest first; the rest appears as these are decided. */
const QUEUE_SIZE = 200;

const QUEUE_SELECT = {
  id: true,
  resellerId: true,
  status: true,
  createdAt: true,
  evidenceType: true,
  retentionPurgedAt: true,
  bonusGeoMode: true,
  reportedOrganicViews: true,
  verifiedOrganicViews: true,
  targetGeoSharePct: true,
  botCheckPassed: true,
  ratePer1kUsd: true,
  capUsd: true,
  reseller: { select: { partnerHandle: true } },
  videoSubmission: {
    select: { title: true, platform: true, publishedUrl: true },
  },
  contract: { select: { contractNumber: true, minGeoSharePct: true } },
  aiReview: {
    select: {
      status: true,
      triageLane: true,
      attempts: true,
      confidence: true,
      extractedViews: true,
      extractedGeoPct: true,
      analysisJson: true,
      errorCode: true,
      modelName: true,
      verificationSource: true,
      apiStatus: true,
      apiOrganicViews: true,
      apiTargetGeoSharePct: true,
      apiPaidViewsDetected: true,
      apiPublishedAt: true,
      apiErrorCode: true,
    },
  },
} as const;

type Row = Prisma.ResellerViewBonusClaimGetPayload<{
  select: typeof QUEUE_SELECT;
}>;

/** Image claims are reviewed by hand; a video claim sits in PENDING until its review ends. */
export function laneOf(row: {
  evidenceType: string;
  aiReview: { status: string; triageLane: string | null } | null;
}): QueueLane {
  if (row.evidenceType !== 'VIDEO') return 'MANUAL';
  const lane = row.aiReview?.triageLane;
  if (
    (row.aiReview?.status === 'DONE' || row.aiReview?.status === 'FAILED') &&
    (lane === 'GREEN' || lane === 'AMBER' || lane === 'RED')
  ) {
    return lane;
  }
  return 'PENDING';
}

function reasonsOf(json: unknown): string[] {
  const reasons = (json as { reasons?: unknown } | null)?.reasons;
  return Array.isArray(reasons)
    ? reasons.filter((r): r is string => typeof r === 'string')
    : [];
}

/**
 * The figures an approval is made on: the API's where it verified the video (authoritative for
 * YouTube Shorts), otherwise what the model read from the recording.
 */
function countedFigures<G extends { toString(): string }>(review: {
  apiStatus?: string;
  apiOrganicViews?: number | null;
  apiTargetGeoSharePct?: G | null;
  extractedViews: number | null;
  extractedGeoPct: G | null;
}): { views: number | null; geoPct: G | null; fromApi: boolean } {
  return review.apiStatus === 'VERIFIED'
    ? {
        views: review.apiOrganicViews ?? null,
        geoPct: review.apiTargetGeoSharePct ?? null,
        fromApi: true,
      }
    : {
        views: review.extractedViews,
        geoPct: review.extractedGeoPct,
        fromApi: false,
      };
}

/** How far the recording is from the API's organic views, in percent (+ = shows more). */
function viewsGapPct(
  extracted: number | null,
  api: number | null
): number | null {
  if (extracted === null || api === null) return null;
  return Math.round(((extracted - api) * 1000) / Math.max(api, 1)) / 10;
}

function apiSummary(review: NonNullable<Row['aiReview']>) {
  if (!review.apiStatus || review.apiStatus === 'NOT_APPLICABLE') return null;
  return {
    status: review.apiStatus,
    source: review.verificationSource,
    organicViews: review.apiOrganicViews,
    targetGeoSharePct: review.apiTargetGeoSharePct?.toString() ?? null,
    paidViewsDetected: review.apiPaidViewsDetected,
    publishedAt: review.apiPublishedAt?.toISOString() ?? null,
    errorCode: review.apiErrorCode,
    viewsGapPct: viewsGapPct(review.extractedViews, review.apiOrganicViews),
  };
}

function toItem(row: Row) {
  const review = row.aiReview;
  return {
    claimId: row.id,
    resellerId: row.resellerId,
    partnerHandle: row.reseller.partnerHandle,
    contractNumber: row.contract.contractNumber,
    videoTitle: row.videoSubmission.title,
    platform: row.videoSubmission.platform,
    publishedUrl: row.videoSubmission.publishedUrl,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    evidenceType: row.evidenceType,
    hasEvidence: row.retentionPurgedAt === null,
    bonusGeoMode: row.bonusGeoMode,
    minGeoSharePct: row.contract.minGeoSharePct.toString(),
    ratePer1kUsd: row.ratePer1kUsd.toString(),
    capUsd: row.capUsd.toString(),
    reportedOrganicViews: row.reportedOrganicViews,
    lane: laneOf(row),
    api: review ? apiSummary(review) : null,
    figures: review
      ? (() => {
          const counted = countedFigures(review);
          return {
            views: counted.views,
            geoPct: counted.geoPct?.toString() ?? null,
            fromApi: counted.fromApi,
          };
        })()
      : null,
    ai: review
      ? {
          status: review.status,
          attempts: review.attempts,
          confidence: review.confidence?.toString() ?? null,
          extractedViews: review.extractedViews,
          extractedGeoPct: review.extractedGeoPct?.toString() ?? null,
          reasons: reasonsOf(review.analysisJson),
          errorCode: review.errorCode,
          modelName: review.modelName,
        }
      : null,
  };
}

export type BonusQueueItem = ReturnType<typeof toItem>;

export async function listBonusQueue(
  lane: QueueLane | null = null
): Promise<{ items: BonusQueueItem[]; counts: Record<QueueLane, number> }> {
  const rows = await prisma.resellerViewBonusClaim.findMany({
    where: { status: { in: [...OPEN_STATUSES] } },
    select: QUEUE_SELECT,
    orderBy: { createdAt: 'asc' },
    take: QUEUE_SIZE,
  });
  const items = rows.map(toItem);
  const counts: Record<QueueLane, number> = {
    GREEN: 0,
    AMBER: 0,
    RED: 0,
    PENDING: 0,
    MANUAL: 0,
  };
  for (const item of items) counts[item.lane] += 1;
  return {
    items: lane ? items.filter((i) => i.lane === lane) : items,
    counts,
  };
}

/**
 * "Retry AI Pre-Screen": puts the claim's review back to QUEUED with a fresh attempt count and
 * clears the old verdict. The caller runs the job after the response. Refused while a run is live.
 */
export async function retryBonusAiReview(
  claimId: string,
  adminId: string,
  ipAddress: string | null,
  now: Date = new Date()
): Promise<{ claimId: string; status: 'QUEUED' }> {
  const off = (): AdminApiError =>
    new AdminApiError(
      503,
      'AI_REVIEW_DISABLED',
      'The AI pre-screen is switched off; review the recording by hand'
    );
  // with the AI off a Retry still re-runs the YouTube API check of a Shorts claim
  const aiEnabled = isAiVideoReviewEnabled();
  if (!aiEnabled && !isYouTubeApiEnabled()) throw off();
  const claim = await prisma.resellerViewBonusClaim.findUnique({
    where: { id: claimId },
    select: {
      id: true,
      resellerId: true,
      status: true,
      evidenceType: true,
      retentionPurgedAt: true,
      videoSubmission: { select: { platform: true } },
      aiReview: { select: { status: true, updatedAt: true } },
    },
  });
  if (!claim) {
    throw new AdminApiError(404, 'NOT_FOUND', 'Bonus claim not found');
  }
  if (!aiEnabled && claim.videoSubmission.platform !== 'YOUTUBE_SHORTS') {
    throw off();
  }
  if (
    claim.evidenceType !== 'VIDEO' ||
    claim.retentionPurgedAt !== null ||
    !OPEN_STATUSES.includes(claim.status)
  ) {
    throw new AdminApiError(
      422,
      'AI_REVIEW_NOT_APPLICABLE',
      'Only an undecided claim with a recording can be pre-screened again'
    );
  }
  const review = claim.aiReview;
  if (
    review?.status === 'PROCESSING' &&
    now.getTime() - review.updatedAt.getTime() < AI_REVIEW_STALE_AFTER_MS
  ) {
    throw new AdminApiError(
      409,
      'AI_REVIEW_IN_PROGRESS',
      'The pre-screen is still running'
    );
  }

  const fresh = {
    status: 'QUEUED',
    attempts: 0,
    triageLane: null,
    confidence: null,
    extractedViews: null,
    extractedGeoPct: null,
    analysisJson: Prisma.DbNull,
    errorCode: null,
    startedAt: null,
    completedAt: null,
    verificationSource: 'VIDEO_AI',
    apiStatus: 'NOT_APPLICABLE',
    apiVideoId: null,
    apiPublishedAt: null,
    apiOrganicViews: null,
    apiTargetGeoSharePct: null,
    apiPaidViewsDetected: null,
    apiVerifiedAt: null,
    apiErrorCode: null,
  };
  await prisma.resellerBonusAiReview.upsert({
    where: { claimId },
    create: { claimId, status: 'QUEUED' },
    update: fresh,
  });
  await writeResellerAudit(prisma, {
    resellerId: claim.resellerId,
    actorId: adminId,
    action: RESELLER_ADMIN_ACTION.BONUS_AI_RETRIED,
    entityType: 'ResellerViewBonusClaim',
    entityId: claimId,
    ipAddress,
  });
  return { claimId, status: 'QUEUED' };
}

export interface BatchRow {
  claimId: string;
  expectedViews: number;
  expectedTargetGeoSharePct?: number;
  expectedBotCheckPassed: boolean;
}

const hundredths = (value: { toString(): string } | number): number =>
  Math.round(Number(value.toString()) * 100);

/**
 * The half of the drift check only the monolith can make (money-service never sees the AI table):
 * a batch approval takes GREEN recording claims only, with exactly the figures the review still
 * holds. Everything else comes back in \`skipped\`; the rest goes to money-service.
 */
export async function checkBatchAgainstReviews(rows: BatchRow[]): Promise<{
  forward: BatchRow[];
  skipped: Array<{ claimId: string; code: string }>;
}> {
  const claims = await prisma.resellerViewBonusClaim.findMany({
    where: { id: { in: rows.map((r) => r.claimId) } },
    select: {
      id: true,
      evidenceType: true,
      bonusGeoMode: true,
      aiReview: {
        select: {
          status: true,
          triageLane: true,
          extractedViews: true,
          extractedGeoPct: true,
          apiStatus: true,
          apiOrganicViews: true,
          apiTargetGeoSharePct: true,
        },
      },
    },
  });
  const byId = new Map(claims.map((c) => [c.id, c]));
  const forward: BatchRow[] = [];
  const skipped: Array<{ claimId: string; code: string }> = [];

  for (const row of rows) {
    const claim = byId.get(row.claimId);
    const skip = (code: string): void => {
      skipped.push({ claimId: row.claimId, code });
    };
    if (!claim) {
      skip('NOT_FOUND');
      continue;
    }
    const review = claim.aiReview;
    if (
      claim.evidenceType !== 'VIDEO' ||
      review?.status !== 'DONE' ||
      review.triageLane !== 'GREEN'
    ) {
      skip('NOT_GREEN');
      continue;
    }
    const geoRequired = claim.bonusGeoMode !== 'VIEWS_ONLY';
    const counted = countedFigures(review);
    const storedGeo = counted.geoPct;
    const geoDiffers =
      row.expectedTargetGeoSharePct === undefined
        ? geoRequired
        : storedGeo === null ||
          hundredths(storedGeo) !== hundredths(row.expectedTargetGeoSharePct);
    if (counted.views !== row.expectedViews || geoDiffers) {
      skip('AI_VALUES_CHANGED');
      continue;
    }
    forward.push(row);
  }
  return { forward, skipped };
}
