/**
 * Customer ratings and reviews of resellers (Stage 2, spec 5).
 *
 * One review per customer and reseller. A comment with contact details or a link, a review that
 * rests on a code that could not be used, and any version of a review an admin once hid wait for
 * the admin (D8, D9, D21). The rating totals live on `ResellerProfile` and are recomputed under a
 * lock on that row with every change (D2).
 *
 * @module lib/reseller/reviews
 */

import 'server-only';

import type { Prisma } from '.prisma/non-market-client';

import { prisma } from '@/lib/db/prisma';

import { AdminApiError } from './admin-api';
import { isResellerReviewsEnabled } from './config';
import {
  DIRECTORY_PROFILE_SELECT,
  type DirectoryItem,
  RATING_MIN_REVIEWS,
  buildDirectoryItem,
  ratingAverageOf,
} from './directory';
import { onTimeShareByHandle } from './punctuality';
import { reviewEligibility } from './review-eligibility';
import {
  REVIEW_MAX_LENGTH,
  cleanReviewText,
  hasContactDetails,
  maskDisplayName,
} from './review-text';

export const REVIEWS_PAGE_SIZE = 10;
/** How many invitations to rate are worth showing at once. */
const PROMPT_LIMIT = 10;
/** The shape of a partner handle, as in `/reseller/directory/<handle>`. */
const HANDLE = /^[A-Z0-9]{2,12}$/;

/** A rating of 1 to 3 stars says why, in at least this many characters (D20). */
export const REVIEW_COMMENT_MIN = 10;

export type ReviewStatus = 'PUBLISHED' | 'HELD' | 'HIDDEN' | 'DELETED';

export interface MyReviewDto {
  rating: number;
  body: string | null;
  status: Exclude<ReviewStatus, 'DELETED'>;
  replyBody: string | null;
  updatedAt: string;
}

export function myReviewDto(row: {
  rating: number;
  body: string | null;
  status: string;
  replyBody: string | null;
  updatedAt: Date;
}): MyReviewDto {
  return {
    rating: row.rating,
    body: row.body,
    status: row.status as MyReviewDto['status'],
    replyBody: row.replyBody,
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Serialises every change to one reseller's reviews, so the totals cannot drift. */
export async function lockResellerForReviews(
  tx: Prisma.TransactionClient,
  resellerId: string
): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "ResellerProfile" WHERE "id" = ${resellerId} FOR UPDATE`;
}

/** Count, sum and sort rank of the PUBLISHED reviews. Call under `lockResellerForReviews`. */
export async function recomputeRating(
  tx: Prisma.TransactionClient,
  resellerId: string
): Promise<void> {
  const totals = await tx.resellerReview.aggregate({
    where: { resellerId, status: 'PUBLISHED' },
    _count: { _all: true },
    _sum: { rating: true },
  });
  const ratingCount = totals._count._all;
  const ratingSum = totals._sum.rating ?? 0;
  await tx.resellerProfile.update({
    where: { id: resellerId },
    data: {
      ratingCount,
      ratingSum,
      ratingRank:
        ratingCount >= RATING_MIN_REVIEWS
          ? Math.round((ratingSum * 100) / ratingCount)
          : 0,
    },
  });
}

/** In-app notices are English, as in Stage 1. */
export async function notifyAdmins(
  tx: Prisma.TransactionClient,
  title: string,
  body: string
): Promise<void> {
  const admins = await tx.user.findMany({
    where: { role: 'ADMIN' },
    select: { id: true },
  });
  await tx.notification.createMany({
    data: admins.map((admin) => ({
      userId: admin.id,
      type: 'SYSTEM' as const,
      title,
      body,
      link: '/admin/resellers/reviews',
    })),
  });
}

export async function notifyResellerOfReview(
  tx: Prisma.TransactionClient,
  resellerUserId: string
): Promise<void> {
  await tx.notification.createMany({
    data: [
      {
        userId: resellerUserId,
        type: 'SYSTEM' as const,
        title: 'New customer review',
        body: 'A customer rated you. You can read it and reply in your dashboard.',
        link: '/reseller/dashboard',
      },
    ],
  });
}

export async function saveMyReview(
  input: {
    userId: string;
    resellerId: string;
    rating: number;
    body: string | null;
  },
  now: Date = new Date()
): Promise<MyReviewDto> {
  const { userId, resellerId, rating } = input;

  const eligibility = await reviewEligibility(userId, resellerId, now);
  if (!eligibility.allowed) {
    throw eligibility.reason === 'TOO_EARLY'
      ? new AdminApiError(409, 'TOO_EARLY', 'You cannot rate this reseller yet')
      : new AdminApiError(
          403,
          'NOT_A_BUYER',
          'Only customers of this reseller can rate them'
        );
  }
  if (rating > eligibility.maxStars) {
    throw new AdminApiError(
      422,
      'TOO_MANY_STARS',
      `You can give up to ${eligibility.maxStars} stars`
    );
  }
  const body = input.body === null ? null : cleanReviewText(input.body);
  const length = body === null ? 0 : [...body].length;
  if (length > REVIEW_MAX_LENGTH) {
    throw new AdminApiError(400, 'INVALID_INPUT', 'The comment is too long');
  }
  if (rating <= 3 && length < REVIEW_COMMENT_MIN) {
    throw new AdminApiError(
      422,
      'COMMENT_REQUIRED',
      `Say why in at least ${REVIEW_COMMENT_MIN} characters`
    );
  }

  const author = await prisma.user.findUnique({
    where: { id: userId },
    select: { name: true },
  });

  return prisma.$transaction(async (tx) => {
    await lockResellerForReviews(tx, resellerId);
    const key = {
      resellerId_authorUserId: { resellerId, authorUserId: userId },
    };
    const existing = await tx.resellerReview.findUnique({ where: key });

    const held =
      eligibility.held ||
      Boolean(existing?.hiddenAt) ||
      (body !== null && hasContactDetails(body));
    const status: ReviewStatus = held ? 'HELD' : 'PUBLISHED';
    const data = {
      codeId: eligibility.codeId,
      rating,
      body,
      status,
      basis: eligibility.held ? 'FAILED_CODE' : 'BUYER',
      authorDisplay: maskDisplayName(author?.name ?? null),
      authorCountry: eligibility.country,
    };

    const row = !existing
      ? await tx.resellerReview.create({
          data: { resellerId, authorUserId: userId, createdAt: now, ...data },
        })
      : await tx.resellerReview.update({
          where: key,
          data:
            existing.status === 'DELETED'
              ? {
                  ...data,
                  createdAt: now,
                  replyBody: null,
                  repliedAt: null,
                  reportedAt: null,
                  reportReason: null,
                  reportNote: null,
                }
              : data,
        });
    await recomputeRating(tx, resellerId);

    if (existing?.status !== status) {
      const reseller = await tx.resellerProfile.findUnique({
        where: { id: resellerId },
        select: { userId: true, partnerHandle: true },
      });
      if (reseller && status === 'HELD') {
        await notifyAdmins(
          tx,
          'Review waiting for approval',
          `A customer review of @${reseller.partnerHandle} is waiting for your decision.`
        );
      } else if (reseller) {
        await notifyResellerOfReview(tx, reseller.userId);
      }
    }
    return myReviewDto(row);
  });
}

/** The author may delete at any time (D14). That an admin once hid it is remembered (D9). */
export async function deleteMyReview(
  userId: string,
  resellerId: string
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await lockResellerForReviews(tx, resellerId);
    const key = {
      resellerId_authorUserId: { resellerId, authorUserId: userId },
    };
    const existing = await tx.resellerReview.findUnique({
      where: key,
      select: { status: true },
    });
    if (!existing || existing.status === 'DELETED') return;
    await tx.resellerReview.update({
      where: key,
      data: {
        status: 'DELETED',
        body: null,
        replyBody: null,
        repliedAt: null,
        reportedAt: null,
        reportReason: null,
        reportNote: null,
      },
    });
    await recomputeRating(tx, resellerId);
  });
}

/** The reseller a partner handle names, whatever its status (D13), or 404. */
export async function resellerIdForHandle(handle: string): Promise<string> {
  const partnerHandle = handle.replace(/^@+/, '').trim().toUpperCase();
  const reseller = HANDLE.test(partnerHandle)
    ? await prisma.resellerProfile.findUnique({
        where: { partnerHandle },
        select: { id: true },
      })
    : null;
  if (!reseller) {
    throw new AdminApiError(404, 'NOT_FOUND', 'Reseller not found');
  }
  return reseller.id;
}

export type MyReviewState = { review: MyReviewDto | null } & (
  | { allowed: true; maxStars: 3 | 5; held: boolean }
  | {
      allowed: false;
      reason: 'NOT_A_BUYER' | 'TOO_EARLY';
      openFrom: string | null;
    }
);

/** What this customer may do about one reseller, and their review of it. */
export async function getMyReviewState(
  userId: string,
  resellerId: string,
  now: Date = new Date()
): Promise<MyReviewState> {
  const [eligibility, row] = await Promise.all([
    reviewEligibility(userId, resellerId, now),
    prisma.resellerReview.findUnique({
      where: {
        resellerId_authorUserId: { resellerId, authorUserId: userId },
      },
    }),
  ]);
  const review = row && row.status !== 'DELETED' ? myReviewDto(row) : null;
  return eligibility.allowed
    ? {
        allowed: true,
        maxStars: eligibility.maxStars,
        held: eligibility.held,
        review,
      }
    : {
        allowed: false,
        reason: eligibility.reason,
        openFrom: eligibility.openFrom?.toISOString() ?? null,
        review,
      };
}

/**
 * The resellers the customer is asked to rate: those they may rate and have not answered (a deleted
 * review counts as an answer).
 */
export async function listReviewPrompts(
  userId: string,
  now: Date = new Date()
): Promise<Array<{ partnerHandle: string }>> {
  const [codes, attempts, answered] = await Promise.all([
    prisma.resellerCode.findMany({
      where: {
        OR: [{ redeemedByUserId: userId }, { claimedByUserId: userId }],
      },
      select: { resellerId: true },
    }),
    prisma.resellerCodeAttempt.findMany({
      where: { userId },
      select: { resellerId: true },
    }),
    prisma.resellerReview.findMany({
      where: { authorUserId: userId },
      select: { resellerId: true },
    }),
  ]);
  const done = new Set(answered.map((row) => row.resellerId));
  const open = [
    ...new Set([...codes, ...attempts].map((row) => row.resellerId)),
  ]
    .filter((id) => !done.has(id))
    .slice(0, PROMPT_LIMIT);

  const eligible = (
    await Promise.all(
      open.map(async (id) =>
        (await reviewEligibility(userId, id, now)).allowed ? id : null
      )
    )
  ).filter((id): id is string => id !== null);
  if (eligible.length === 0) return [];

  const rows = await prisma.resellerProfile.findMany({
    where: { id: { in: eligible } },
    select: { partnerHandle: true },
    orderBy: { partnerHandle: 'asc' },
  });
  return rows.map((row) => ({ partnerHandle: row.partnerHandle }));
}

/** A review as anybody may see it: nothing that leads back to the account or the code. */
export interface PublicReviewDto {
  authorDisplay: string | null;
  authorCountry: string | null;
  /** `YYYY-MM` (UTC) of when it was written; never an exact time. */
  month: string;
  /** Whether the author has a redeemed code of this reseller today (D6). */
  activated: boolean;
  rating: number;
  body: string | null;
  replyBody: string | null;
}

/** The columns a public or reseller-facing review is built from. */
export const REVIEW_PUBLIC_SELECT = {
  id: true,
  authorUserId: true,
  authorDisplay: true,
  authorCountry: true,
  createdAt: true,
  rating: true,
  body: true,
  replyBody: true,
  reportedAt: true,
} satisfies Prisma.ResellerReviewSelect;

type ReviewRow = Prisma.ResellerReviewGetPayload<{
  select: typeof REVIEW_PUBLIC_SELECT;
}>;

/** The rows as DTOs, in order; "Activated" is worked out now, from the codes. */
export async function toPublicReviews(
  resellerId: string,
  rows: ReviewRow[]
): Promise<PublicReviewDto[]> {
  const activated = new Set(
    rows.length === 0
      ? []
      : (
          await prisma.resellerCode.findMany({
            where: {
              resellerId,
              redeemedByUserId: { in: rows.map((row) => row.authorUserId) },
            },
            select: { redeemedByUserId: true },
          })
        ).map((code) => code.redeemedByUserId)
  );
  return rows.map((row) => ({
    authorDisplay: row.authorDisplay,
    authorCountry: row.authorCountry,
    month: row.createdAt.toISOString().slice(0, 7),
    activated: activated.has(row.authorUserId),
    rating: row.rating,
    body: row.body,
    replyBody: row.replyBody,
  }));
}

/** One page of a reseller's published reviews, newest first. */
export async function findPublishedReviews(
  resellerId: string,
  page: number
): Promise<{ rows: ReviewRow[]; page: number; totalPages: number }> {
  const where = { resellerId, status: 'PUBLISHED' };
  const current = Number.isInteger(page) && page > 1 ? page : 1;
  const [total, rows] = await Promise.all([
    prisma.resellerReview.count({ where }),
    prisma.resellerReview.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (current - 1) * REVIEWS_PAGE_SIZE,
      take: REVIEWS_PAGE_SIZE,
      select: REVIEW_PUBLIC_SELECT,
    }),
  ]);
  return {
    rows,
    page: current,
    totalPages: Math.max(1, Math.ceil(total / REVIEWS_PAGE_SIZE)),
  };
}

/**
 * The reviews page of one partner handle. Reviews are listed only for a verified, listed reseller
 * while reviews are on; `item` is what the directory itself would show (null: unknown handle).
 */
export async function getPublicReviewPage(
  handle: string,
  page: number,
  now: Date = new Date()
): Promise<{
  item: DirectoryItem | null;
  reviews: PublicReviewDto[];
  page: number;
  totalPages: number;
}> {
  const nothing = { item: null, reviews: [], page: 1, totalPages: 1 };
  const partnerHandle = handle.replace(/^@+/, '').trim().toUpperCase();
  if (!HANDLE.test(partnerHandle)) return nothing;
  const row = await prisma.resellerProfile.findFirst({
    where: { partnerHandle },
    select: { ...DIRECTORY_PROFILE_SELECT, id: true },
  });
  if (!row) return nothing;

  const reviewsOn = await isResellerReviewsEnabled();
  const share = reviewsOn
    ? (await onTimeShareByHandle([partnerHandle], now)).get(partnerHandle)
    : undefined;
  const item = buildDirectoryItem(
    row,
    now,
    reviewsOn ? { paidOnTimePct: share ?? null } : undefined
  );
  if (item === null) return nothing;
  // The rating fields are only ever set for a verified, published partner.
  if (item.ratingCount === undefined) {
    return { ...nothing, item };
  }

  const published = await findPublishedReviews(row.id, page);
  return {
    item,
    reviews: await toPublicReviews(row.id, published.rows),
    page: published.page,
    totalPages: published.totalPages,
  };
}

//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
// THE RESELLER'S SIDE (the portal; the reseller comes from the session)
//━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━

/** The only grounds to report or hide a review: there is none for "negative". */
export const REVIEW_REASONS = [
  'PERSONAL_DATA',
  'ABUSE',
  'OFF_TOPIC',
  'FAKE',
] as const;
export type ReviewReason = (typeof REVIEW_REASONS)[number];

export interface PortalReviewDto extends PublicReviewDto {
  id: string;
  /** A report of this review is waiting for the admin. */
  reported: boolean;
}

async function toPortalReviews(
  resellerId: string,
  rows: ReviewRow[]
): Promise<PortalReviewDto[]> {
  const published = await toPublicReviews(resellerId, rows);
  return published.map((review, index) => ({
    ...review,
    id: rows[index]!.id,
    reported: rows[index]!.reportedAt !== null,
  }));
}

export async function listReviewsForReseller(
  resellerId: string,
  page: number
): Promise<{
  reviews: PortalReviewDto[];
  page: number;
  totalPages: number;
}> {
  const found = await findPublishedReviews(resellerId, page);
  return {
    reviews: await toPortalReviews(resellerId, found.rows),
    page: found.page,
    totalPages: found.totalPages,
  };
}

/** The reseller's own count and average (from 3 reviews), as the directory shows them. */
export async function getRatingSummary(
  resellerId: string
): Promise<{ ratingCount: number; ratingAverage: number | null }> {
  const profile = await prisma.resellerProfile.findUnique({
    where: { id: resellerId },
    select: { ratingCount: true, ratingSum: true },
  });
  const ratingCount = profile?.ratingCount ?? 0;
  return {
    ratingCount,
    ratingAverage: ratingAverageOf(ratingCount, profile?.ratingSum ?? 0),
  };
}

/** A published review of this reseller, or 404 (which confirms nothing about other reviews). */
async function ownPublishedReview(
  resellerId: string,
  reviewId: string
): Promise<ReviewRow> {
  const row = await prisma.resellerReview.findFirst({
    where: { id: reviewId, resellerId, status: 'PUBLISHED' },
    select: REVIEW_PUBLIC_SELECT,
  });
  if (!row) throw new AdminApiError(404, 'NOT_FOUND', 'Review not found');
  return row;
}

/** One reply per review; `null` (or nothing left after cleaning) removes it. */
export async function setReviewReply(
  resellerId: string,
  reviewId: string,
  body: string | null
): Promise<PortalReviewDto> {
  await ownPublishedReview(resellerId, reviewId);
  const reply = body === null ? null : cleanReviewText(body);
  if (reply !== null && [...reply].length > REVIEW_MAX_LENGTH) {
    throw new AdminApiError(400, 'INVALID_INPUT', 'The reply is too long');
  }
  // A customer's comment with contact details is held; a reply with them is refused (D8).
  if (reply !== null && hasContactDetails(reply)) {
    throw new AdminApiError(
      422,
      'REPLY_HAS_CONTACT',
      'Replies cannot contain links, phone numbers, e-mail addresses or chat handles'
    );
  }
  const row = await prisma.resellerReview.update({
    where: { id: reviewId },
    data: { replyBody: reply, repliedAt: reply === null ? null : new Date() },
    select: REVIEW_PUBLIC_SELECT,
  });
  return (await toPortalReviews(resellerId, [row]))[0]!;
}

/** Asks the admin to look. Nothing public changes; a second report while one is open is ignored. */
export async function reportReview(
  resellerId: string,
  reviewId: string,
  reason: ReviewReason,
  note: string | null
): Promise<PortalReviewDto> {
  const row = await ownPublishedReview(resellerId, reviewId);
  const reportedAt = new Date();
  await prisma.$transaction(async (tx) => {
    const filed = await tx.resellerReview.updateMany({
      where: { id: reviewId, reportedAt: null },
      data: { reportedAt, reportReason: reason, reportNote: note },
    });
    if (filed.count !== 1) return;
    await notifyAdmins(
      tx,
      'Review reported by a reseller',
      'A reseller reported a customer review. See the review queue.'
    );
  });
  return (await toPortalReviews(resellerId, [{ ...row, reportedAt }]))[0]!;
}
