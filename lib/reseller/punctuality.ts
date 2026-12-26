/**
 * Was a reseller's payment for a registered code on time? "Late" is judged on the reseller, not on
 * the admin (D4): a payment submitted inside the remittance window and not yet decided counts
 * neither way. `paidAt` is typed by the confirming admin (from the slip) or stamped by Stripe.
 *
 * @module lib/reseller/punctuality
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';

const HOUR_MS = 3_600_000;
/** The share is worked out over the claims of the last 90 days. */
export const PUNCTUALITY_WINDOW_MS = 90 * 24 * HOUR_MS;
/** Fewer closed windows than this say nothing about a reseller. */
export const PUNCTUALITY_MIN_CLAIMS = 5;

export interface PunctualitySettlement {
  status: string;
  cutoffBatchDate: Date | null;
  /** When the payment was submitted (never the reseller-typed `remittedAt`). */
  createdAt: Date;
  paidAt: Date | null;
}

export interface PunctualityClaim {
  claimedAt: Date | null;
  contract: { remittanceSlaHours: number };
  settlement: PunctualitySettlement | null;
}

export function remittanceDeadline(
  claimedAt: Date,
  remittanceSlaHours: number
): Date {
  return new Date(claimedAt.getTime() + remittanceSlaHours * HOUR_MS);
}

/**
 * A payment the admin still has to decide. A card checkout opened and not paid is not one: the
 * money service stamps no batch on it.
 */
export function isAwaitingDecision(
  settlement: PunctualitySettlement | null
): boolean {
  if (!settlement) return false;
  return (
    settlement.status === 'NEEDS_REVIEW' ||
    (settlement.status === 'PENDING_VERIFICATION' &&
      settlement.cutoffBatchDate !== null)
  );
}

/** What one payment says about punctuality, once the remittance window is known. */
export function paymentTiming(
  settlement: PunctualitySettlement | null,
  deadline: Date
): 'IN_TIME' | 'LATE' | 'UNDECIDED' | 'NONE' {
  if (settlement?.paidAt) {
    return settlement.paidAt <= deadline ? 'IN_TIME' : 'LATE';
  }
  if (settlement && isAwaitingDecision(settlement)) {
    return settlement.createdAt <= deadline ? 'UNDECIDED' : 'LATE';
  }
  return 'NONE';
}

/** Percentage (rounded down) of claims paid in time; null under 5 that are due and decided. */
export function onTimeShare(
  claims: PunctualityClaim[],
  now: Date
): number | null {
  let due = 0;
  let onTime = 0;
  for (const claim of claims) {
    if (!claim.claimedAt) continue;
    const deadline = remittanceDeadline(
      claim.claimedAt,
      claim.contract.remittanceSlaHours
    );
    // Only claims whose window has closed say anything about punctuality.
    if (deadline > now) continue;
    const timing = paymentTiming(claim.settlement, deadline);
    if (timing === 'UNDECIDED') continue;
    due += 1;
    if (timing === 'IN_TIME') onTime += 1;
  }
  return due < PUNCTUALITY_MIN_CLAIMS ? null : Math.floor((onTime * 100) / due);
}

export const PUNCTUALITY_CLAIM_SELECT = {
  claimedAt: true,
  contract: { select: { remittanceSlaHours: true } },
  settlement: {
    select: {
      status: true,
      cutoffBatchDate: true,
      createdAt: true,
      paidAt: true,
    },
  },
} as const;

/** The share for each handle (null when there is too little to say). */
export async function onTimeShareByHandle(
  handles: string[],
  now: Date = new Date()
): Promise<Map<string, number | null>> {
  if (handles.length === 0) return new Map();
  const rows = await prisma.resellerCode.findMany({
    where: {
      reseller: { partnerHandle: { in: handles } },
      claimedAt: { gte: new Date(now.getTime() - PUNCTUALITY_WINDOW_MS) },
    },
    select: {
      ...PUNCTUALITY_CLAIM_SELECT,
      reseller: { select: { partnerHandle: true } },
    },
  });

  const byHandle = new Map<string, PunctualityClaim[]>();
  for (const row of rows) {
    const list = byHandle.get(row.reseller.partnerHandle) ?? [];
    list.push(row);
    byHandle.set(row.reseller.partnerHandle, list);
  }
  return new Map(
    handles.map((handle) => [
      handle,
      onTimeShare(byHandle.get(handle) ?? [], now),
    ])
  );
}
