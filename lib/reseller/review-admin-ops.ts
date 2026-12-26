/**
 * Admin moderation of reviews (Stage 2, spec 5.2). A review is hidden only for personal data,
 * abuse, off-topic content or proven fakery, with a logged reason; never for being negative. Every
 * decision runs under the reseller row lock, recomputes the rating and writes an audit row that
 * holds the reason but never the text. There is no admin delete.
 *
 * @module lib/reseller/review-admin-ops
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';

import { AdminApiError } from './admin-api';
import { RESELLER_ADMIN_ACTION, writeResellerAudit } from './audit';
import type { ReviewReason } from './review-text';
import {
  type ReviewStatus,
  lockResellerForReviews,
  notifyResellerOfReview,
  recomputeRating,
} from './reviews';

export type ReviewDecision =
  | { action: 'APPROVE' }
  | { action: 'HIDE'; reason: ReviewReason; note: string }
  | { action: 'RESTORE' }
  | { action: 'DISMISS_REPORT' };

export type ReviewQueue = 'HELD' | 'REPORTED' | 'HIDDEN';

export interface AdminReviewDto {
  id: string;
  partnerHandle: string;
  rating: number;
  body: string | null;
  status: ReviewStatus;
  authorEmail: string | null;
  reportReason: ReviewReason | null;
  reportNote: string | null;
  hiddenReason: ReviewReason | null;
  hiddenNote: string | null;
  createdAt: string;
  /** Set when the review rests on a failed code: one code passed around shows as many accounts. */
  failedCode: {
    answer: 'UNAVAILABLE' | 'USED';
    codeStatus: string;
    accounts: number;
  } | null;
}

const QUEUE_LIMIT = 200;

const REPORTED = { reportedAt: { not: null }, status: { not: 'DELETED' } };

const QUEUE_WHERE = {
  HELD: { status: 'HELD' },
  REPORTED,
  HIDDEN: { status: 'HIDDEN' },
} as const;

/** Held or reported: what is waiting for the admin. */
export async function countOpenReviews(): Promise<number> {
  return prisma.resellerReview.count({
    where: {
      OR: [{ status: 'HELD' }, { reportedAt: { not: null } }],
      status: { not: 'DELETED' },
    },
  });
}

/** How each failed code answered its author, and how many accounts tried it. */
async function failedCodes(
  rows: Array<{ authorUserId: string; codeId: string; basis: string }>
): Promise<Map<string, AdminReviewDto['failedCode']>> {
  const failed = rows.filter((row) => row.basis === 'FAILED_CODE');
  const found = new Map<string, AdminReviewDto['failedCode']>();
  if (failed.length === 0) return found;
  const codeIds = [...new Set(failed.map((row) => row.codeId))];
  const [attempts, codes] = await Promise.all([
    prisma.resellerCodeAttempt.findMany({
      where: { codeId: { in: codeIds } },
      select: { userId: true, codeId: true, answer: true },
    }),
    prisma.resellerCode.findMany({
      where: { id: { in: codeIds } },
      select: { id: true, status: true },
    }),
  ]);
  for (const row of failed) {
    const tries = attempts.filter((a) => a.codeId === row.codeId);
    const own = tries.find((a) => a.userId === row.authorUserId);
    if (!own) continue;
    found.set(`${row.authorUserId}:${row.codeId}`, {
      answer: own.answer as 'UNAVAILABLE' | 'USED',
      codeStatus: codes.find((c) => c.id === row.codeId)?.status ?? 'UNKNOWN',
      accounts: tries.length,
    });
  }
  return found;
}

export async function listReviewsForAdmin(
  filter: ReviewQueue
): Promise<AdminReviewDto[]> {
  const rows = await prisma.resellerReview.findMany({
    where: QUEUE_WHERE[filter],
    // the oldest waits longest
    orderBy: { createdAt: 'asc' },
    take: QUEUE_LIMIT,
  });
  if (rows.length === 0) return [];
  const [resellers, authors, failed] = await Promise.all([
    prisma.resellerProfile.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.resellerId))] } },
      select: { id: true, partnerHandle: true },
    }),
    prisma.user.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.authorUserId))] } },
      select: { id: true, email: true },
    }),
    failedCodes(rows),
  ]);
  const handles = new Map(resellers.map((r) => [r.id, r.partnerHandle]));
  const emails = new Map(authors.map((u) => [u.id, u.email]));
  return rows.map((row) => ({
    id: row.id,
    partnerHandle: handles.get(row.resellerId) ?? '',
    rating: row.rating,
    body: row.body,
    status: row.status as ReviewStatus,
    authorEmail: emails.get(row.authorUserId) ?? null,
    reportReason: (row.reportReason ?? null) as ReviewReason | null,
    reportNote: row.reportNote ?? null,
    hiddenReason: (row.hiddenReason ?? null) as ReviewReason | null,
    hiddenNote: row.hiddenNote ?? null,
    createdAt: row.createdAt.toISOString(),
    failedCode: failed.get(`${row.authorUserId}:${row.codeId}`) ?? null,
  }));
}

const NO_REPORT = { reportedAt: null, reportReason: null, reportNote: null };

/** What a decision writes, or null when the review is not in a state that allows it. */
function changeFor(
  decision: ReviewDecision,
  review: { status: string; reportedAt: Date | null },
  adminId: string
) {
  switch (decision.action) {
    case 'APPROVE':
      return review.status === 'HELD'
        ? {
            action: RESELLER_ADMIN_ACTION.REVIEW_APPROVED,
            data: { status: 'PUBLISHED' },
          }
        : null;
    case 'HIDE':
      return review.status === 'HELD' || review.status === 'PUBLISHED'
        ? {
            action: RESELLER_ADMIN_ACTION.REVIEW_HIDDEN,
            data: {
              status: 'HIDDEN',
              hiddenBy: adminId,
              hiddenAt: new Date(),
              hiddenReason: decision.reason,
              hiddenNote: decision.note,
              ...NO_REPORT,
            },
            metadata: { reason: decision.reason },
          }
        : null;
    case 'RESTORE':
      // `hiddenAt` stays: a once hidden review is held again if its author edits it (D9).
      return review.status === 'HIDDEN'
        ? {
            action: RESELLER_ADMIN_ACTION.REVIEW_RESTORED,
            data: { status: 'PUBLISHED' },
          }
        : null;
    case 'DISMISS_REPORT':
      return review.reportedAt !== null && review.status !== 'DELETED'
        ? {
            action: RESELLER_ADMIN_ACTION.REVIEW_REPORT_DISMISSED,
            data: NO_REPORT,
          }
        : null;
  }
}

export async function decideReview(
  reviewId: string,
  decision: ReviewDecision,
  adminId: string,
  ip: string | null
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const found = await tx.resellerReview.findUnique({
      where: { id: reviewId },
      select: { resellerId: true },
    });
    if (!found) {
      throw new AdminApiError(404, 'NOT_FOUND', 'Review not found');
    }
    const { resellerId } = found;
    await lockResellerForReviews(tx, resellerId);
    // Read again under the lock: the author may have changed it meanwhile.
    const review = await tx.resellerReview.findUnique({
      where: { id: reviewId },
      select: { status: true, reportedAt: true },
    });
    const change = review ? changeFor(decision, review, adminId) : null;
    if (!change) {
      throw new AdminApiError(
        409,
        'INVALID_STATE',
        'The review has changed; reload the list'
      );
    }
    await tx.resellerReview.update({
      where: { id: reviewId },
      data: change.data,
    });
    await recomputeRating(tx, resellerId);
    await writeResellerAudit(tx, {
      resellerId,
      actorId: adminId,
      action: change.action,
      entityType: 'ResellerReview',
      entityId: reviewId,
      ...('metadata' in change && { metadata: change.metadata }),
      ipAddress: ip,
    });
    if (decision.action === 'APPROVE') {
      const reseller = await tx.resellerProfile.findUnique({
        where: { id: resellerId },
        select: { userId: true },
      });
      if (reseller) await notifyResellerOfReview(tx, reseller.userId);
    }
  });
}
