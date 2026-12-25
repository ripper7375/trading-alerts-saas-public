/**
 * Who may rate a reseller, and with how many stars (Stage 2, spec 5.1).
 *
 * | The customer's code of this reseller                          | Result            |
 * | ------------------------------------------------------------- | ----------------- |
 * | redeemed by them                                              | 1 to 5            |
 * | claim closed, or not paid within the window                   | 1 to 3            |
 * | a genuine code of theirs that could not be used               | 1 to 3, held      |
 * | claimed, still inside the window or being checked             | not yet           |
 *
 * The best result across all of the customer's codes counts. Free sample codes are not reseller
 * codes, and the reseller's own account never counts.
 *
 * @module lib/reseller/review-eligibility
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';

import { claimStateOf } from './claims';
import {
  type PunctualitySettlement,
  paymentTiming,
  remittanceDeadline,
} from './punctuality';

export interface BuyerCodeRow {
  id: string;
  status: string;
  redeemedByUserId: string | null;
  claimedByUserId: string | null;
  claimedAt: Date | null;
  claimedCountry: string | null;
  redeemerCountry: string | null;
  pendingExpiresAt: Date;
  contract: { status: string; endDate: Date; remittanceSlaHours: number };
  settlement: PunctualitySettlement | null;
}

export type ReviewEligibility =
  | {
      allowed: true;
      maxStars: 3 | 5;
      /** true = the review waits for the admin (it rests on a code that could not be used). */
      held: boolean;
      codeId: string;
      country: string | null;
    }
  | {
      allowed: false;
      reason: 'NOT_A_BUYER' | 'TOO_EARLY';
      openFrom: Date | null;
    };

type CodeVerdict =
  | { kind: 'FULL' }
  | { kind: 'CAPPED' }
  | { kind: 'TOO_EARLY'; openFrom: Date | null }
  | { kind: 'NONE' };

/** What one code of the customer allows. */
function judgeCode(
  code: BuyerCodeRow,
  userId: string,
  resellerStatus: string,
  now: Date
): CodeVerdict {
  if (code.redeemedByUserId === userId) return { kind: 'FULL' };
  if (code.claimedByUserId !== userId || !code.claimedAt) {
    return { kind: 'NONE' };
  }
  const timing = claimStateOf({
    codeStatus: code.status,
    resellerStatus,
    settlement: code.settlement,
    pendingExpiresAt: code.pendingExpiresAt,
    contract: code.contract,
    now,
  });
  if (timing.state === 'CLOSED') return { kind: 'CAPPED' };

  const deadline = remittanceDeadline(
    code.claimedAt,
    code.contract.remittanceSlaHours
  );
  switch (paymentTiming(code.settlement, deadline)) {
    case 'LATE':
      return { kind: 'CAPPED' };
    case 'IN_TIME':
    case 'UNDECIDED':
      return { kind: 'TOO_EARLY', openFrom: null };
    case 'NONE':
      // An ACTIVE code is paid, whatever the settlement row says.
      if (code.status === 'ACTIVE')
        return { kind: 'TOO_EARLY', openFrom: null };
      return deadline <= now
        ? { kind: 'CAPPED' }
        : { kind: 'TOO_EARLY', openFrom: deadline };
  }
}

export function eligibilityFrom(input: {
  userId: string;
  reseller: { userId: string; status: string };
  codes: BuyerCodeRow[];
  attempts: Array<{ codeId: string; country: string | null }>;
  now: Date;
}): ReviewEligibility {
  const { userId, reseller, codes, attempts, now } = input;
  const notABuyer: ReviewEligibility = {
    allowed: false,
    reason: 'NOT_A_BUYER',
    openFrom: null,
  };
  if (userId === reseller.userId) return notABuyer;

  const judged = codes.map((code) => ({
    code,
    verdict: judgeCode(code, userId, reseller.status, now),
  }));
  const allow = (code: BuyerCodeRow, maxStars: 3 | 5): ReviewEligibility => ({
    allowed: true,
    maxStars,
    held: false,
    codeId: code.id,
    country: code.claimedCountry ?? code.redeemerCountry,
  });

  const full = judged.find((j) => j.verdict.kind === 'FULL');
  if (full) return allow(full.code, 5);
  const capped = judged.find((j) => j.verdict.kind === 'CAPPED');
  if (capped) return allow(capped.code, 3);

  const attempt = attempts[0];
  if (attempt) {
    return {
      allowed: true,
      maxStars: 3,
      held: true,
      codeId: attempt.codeId,
      country: attempt.country,
    };
  }

  const waiting = judged.flatMap((j) =>
    j.verdict.kind === 'TOO_EARLY' ? [j.verdict.openFrom] : []
  );
  if (waiting.length === 0) return notABuyer;
  const times = waiting.flatMap((t) => (t ? [t.getTime()] : []));
  return {
    allowed: false,
    reason: 'TOO_EARLY',
    openFrom: times.length > 0 ? new Date(Math.min(...times)) : null,
  };
}

export async function reviewEligibility(
  userId: string,
  resellerId: string,
  now: Date = new Date()
): Promise<ReviewEligibility> {
  const [reseller, codes, attempts] = await Promise.all([
    prisma.resellerProfile.findUnique({
      where: { id: resellerId },
      select: { userId: true, status: true },
    }),
    prisma.resellerCode.findMany({
      where: {
        resellerId,
        OR: [{ redeemedByUserId: userId }, { claimedByUserId: userId }],
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        status: true,
        redeemedByUserId: true,
        claimedByUserId: true,
        claimedAt: true,
        claimedCountry: true,
        redeemerCountry: true,
        pendingExpiresAt: true,
        contract: {
          select: { status: true, endDate: true, remittanceSlaHours: true },
        },
        settlement: {
          select: {
            status: true,
            cutoffBatchDate: true,
            createdAt: true,
            paidAt: true,
          },
        },
      },
    }),
    prisma.resellerCodeAttempt.findMany({
      where: { userId, resellerId },
      orderBy: { createdAt: 'desc' },
      select: { codeId: true, country: true },
    }),
  ]);
  if (!reseller) {
    return { allowed: false, reason: 'NOT_A_BUYER', openFrom: null };
  }
  return eligibilityFrom({ userId, reseller, codes, attempts, now });
}
