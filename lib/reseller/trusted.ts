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

const HOUR_MS = 3_600_000;
const WINDOW_MS = 90 * 24 * HOUR_MS;
const MIN_CLAIMS = 5;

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
}

export async function trustedEligibility(
  resellerId: string,
  now: Date = new Date()
): Promise<TrustedEligibility> {
  const [profile, suspensions, upheld, claims, settings] = await Promise.all([
    prisma.resellerProfile.findUnique({
      where: { id: resellerId },
      select: { complianceStrikes: true },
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
        claimedAt: { gte: new Date(now.getTime() - WINDOW_MS) },
      },
      select: {
        claimedAt: true,
        contract: { select: { remittanceSlaHours: true } },
        settlement: { select: { paidAt: true } },
      },
    }),
    getResellerSettings(),
  ]);

  // Only claims whose window has closed say anything about punctuality.
  let due = 0;
  let onTime = 0;
  for (const claim of claims) {
    if (!claim.claimedAt) continue;
    const deadline =
      claim.claimedAt.getTime() + claim.contract.remittanceSlaHours * HOUR_MS;
    if (deadline > now.getTime()) continue;
    due += 1;
    const paidAt = claim.settlement?.paidAt;
    if (paidAt && paidAt.getTime() <= deadline) onTime += 1;
  }
  const onTimePct = due < MIN_CLAIMS ? null : Math.floor((onTime * 100) / due);
  const min = settings.settings.trustedMinOnTimePct.value;

  return {
    noStrikes: profile?.complianceStrikes === 0,
    neverSuspended: suspensions === 0,
    noUpheldReport: upheld === 0,
    onTimePct,
    onTimeOk: onTimePct !== null && min !== null && onTimePct >= min,
  };
}
