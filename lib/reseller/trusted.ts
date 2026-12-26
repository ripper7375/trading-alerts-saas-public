/**
 * The raised unpaid-code ceiling for a trusted reseller, and the record an admin is shown before
 * raising it. The checks inform the decision; they are not enforced.
 *
 * @module lib/reseller/trusted
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';

import { RESELLER_ADMIN_ACTION } from './audit';
import { getResellerSettings } from './config';
import {
  PUNCTUALITY_CLAIM_SELECT,
  PUNCTUALITY_WINDOW_MS,
  onTimeShare,
} from './punctuality';

/** How many unpaid codes the reseller may hold on a contract: a raise never lowers it. */
export function effectiveUnpaidCap(
  contractCap: number,
  raised: number | null
): number {
  return Math.max(contractCap, raised ?? 0);
}

export interface TrustedEligibility {
  noStrikes: boolean;
  neverSuspended: boolean;
  noUpheldReport: boolean;
  /** Share of the last 90 days' claims paid inside the window; null under 5 claims. */
  onTimePct: number | null;
  onTimeOk: boolean;
  ratingCount: number;
  /** Two decimals, rounded down, so it never shows a minimum it does not reach; null without
   * reviews. */
  ratingAverage: number | null;
  /** Enough reviews and a high enough average; null while reviews are off. */
  ratingOk: boolean | null;
}

/** The unrounded average compared with the minimum. */
function ratingMeets(
  count: number,
  sum: number,
  minRating: number,
  minReviews: number
): boolean {
  return count >= minReviews && count > 0 && sum / count >= minRating;
}

export function ratingShown(count: number, sum: number): number | null {
  return count === 0 ? null : Math.floor((sum * 100) / count) / 100;
}

export async function trustedEligibility(
  resellerId: string,
  now: Date = new Date()
): Promise<TrustedEligibility> {
  const [profile, suspensions, upheld, claims, settings] = await Promise.all([
    prisma.resellerProfile.findUnique({
      where: { id: resellerId },
      select: { complianceStrikes: true, ratingCount: true, ratingSum: true },
    }),
    prisma.resellerAuditLog.count({
      where: { resellerId, action: RESELLER_ADMIN_ACTION.RESELLER_SUSPENDED },
    }),
    prisma.resellerCodeReport.count({
      where: { resellerId, status: 'UPHELD' },
    }),
    prisma.resellerCode.findMany({
      where: {
        resellerId,
        claimedAt: { gte: new Date(now.getTime() - PUNCTUALITY_WINDOW_MS) },
      },
      select: PUNCTUALITY_CLAIM_SELECT,
    }),
    getResellerSettings(),
  ]);

  const onTimePct = onTimeShare(claims, now);
  const min = settings.settings.trustedMinOnTimePct.value;

  const ratingCount = profile?.ratingCount ?? 0;
  const ratingSum = profile?.ratingSum ?? 0;
  const reviewsOn =
    settings.effectiveEnabled &&
    settings.settings.reviewsEnabled?.value === true;
  const minRating = settings.settings.trustedMinRating?.value ?? null;
  const minReviews = settings.settings.trustedMinReviews?.value ?? null;

  return {
    noStrikes: profile?.complianceStrikes === 0,
    neverSuspended: suspensions === 0,
    noUpheldReport: upheld === 0,
    onTimePct,
    onTimeOk: onTimePct !== null && min !== null && onTimePct >= min,
    ratingCount,
    ratingAverage: ratingShown(ratingCount, ratingSum),
    ratingOk:
      reviewsOn && minRating !== null && minReviews !== null
        ? ratingMeets(ratingCount, ratingSum, minRating, minReviews)
        : null,
  };
}
