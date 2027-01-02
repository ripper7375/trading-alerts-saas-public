/**
 * What the console reads of the review rows `operation-service` writes to the audit log (order
 * UB-7d1). A row that is not one is left out. Pure.
 */

import type { Prisma } from '.prisma/non-market-client';

import { BAN_REVIEW_VERDICTS, type BanReviewVerdict } from './types';

export const REVIEW_ACTION = 'SIGNALS_REVIEWED';

export interface StoredReview {
  userId: string;
  verdict: BanReviewVerdict;
  ruleIds: string[];
  /** The time of the newest signal the review covered. */
  upTo: Date;
  note: string;
}

export function storedReviewOf(
  detail: Prisma.JsonValue | undefined
): StoredReview | null {
  if (!detail || typeof detail !== 'object' || Array.isArray(detail)) {
    return null;
  }
  const { userId, verdict, ruleIds, upTo, note } = detail;
  const known = BAN_REVIEW_VERDICTS.find((value) => value === verdict);
  const time = typeof upTo === 'string' ? new Date(upTo) : null;
  if (typeof userId !== 'string' || !known || !time) return null;
  if (Number.isNaN(time.getTime())) return null;
  return {
    userId,
    verdict: known,
    ruleIds: Array.isArray(ruleIds)
      ? ruleIds.filter((id): id is string => typeof id === 'string')
      : [],
    upTo: time,
    note: typeof note === 'string' ? note : '',
  };
}

/** For each account, the time of the newest signal any of its reviews covered. */
export function reviewedUpTo(
  rows: Array<{ detail: Prisma.JsonValue }>
): Map<string, Date> {
  const newest = new Map<string, Date>();
  for (const { detail } of rows) {
    const review = storedReviewOf(detail);
    if (!review) continue;
    const before = newest.get(review.userId);
    if (!before || before < review.upTo) {
      newest.set(review.userId, review.upTo);
    }
  }
  return newest;
}
