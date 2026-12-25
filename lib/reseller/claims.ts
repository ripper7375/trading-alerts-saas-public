/**
 * A buyer's registered codes and what to tell them (claim on redeem, Stage 1).
 *
 * The activation time is never a promise the system cannot keep: it is the 10:00 ICT batch of a
 * payment already submitted, or, while nothing is submitted, the batch that would apply if the
 * reseller paid before its 09:00 cutoff.
 *
 * @module lib/reseller/claims
 */

import 'server-only';

import { prisma } from '@/lib/db/prisma';

import { codeLast4 } from './redeem';
import {
  ACTIVATION_HOUR_ICT,
  CUTOFF_HOUR_ICT,
  computeIctCutoffBatch,
} from './cutoff';
import { payableUntil } from './payable';
import type { SellerCard } from './directory';
import { sellerCardForCode } from './seller-card';

export type ClaimState =
  | 'AWAITING_PAYMENT'
  | 'CHECKING'
  | 'DELAYED'
  | 'BLOCKED'
  | 'CLOSED';

export interface ClaimTiming {
  state: ClaimState;
  /** When it can activate. */
  expectedAt: Date | null;
  /** AWAITING_PAYMENT only: the reseller's cutoff for that time. */
  payBy: Date | null;
}

export interface ClaimStatusDto {
  codeId: string;
  codeLast4: string;
  state: ClaimState;
  expectedAt: string | null;
  payBy: string | null;
  seller: SellerCard | null;
}

const HOUR_MS = 3_600_000;
/** How long a cancelled or expired claim keeps being shown to the buyer. */
const CLOSED_SHOWN_MS = 30 * 24 * HOUR_MS;
const CLAIM_LIST_LIMIT = 20;

const only = (state: ClaimState): ClaimTiming => ({
  state,
  expectedAt: null,
  payBy: null,
});

export function claimStateOf(input: {
  codeStatus: string;
  resellerStatus: string;
  settlement: { status: string; cutoffBatchDate: Date | null } | null;
  pendingExpiresAt: Date;
  contract: { status: string; endDate: Date };
  now: Date;
}): ClaimTiming {
  const { codeStatus, settlement, now } = input;
  if (codeStatus === 'ACTIVE') return only('BLOCKED'); // paid, not yet activated
  if (codeStatus !== 'PENDING_PAYMENT') return only('CLOSED');
  if (input.resellerStatus !== 'ACTIVE') return only('CLOSED');

  // No payment submitted: nothing bound, a rejected one, or a card checkout opened and not paid
  // (the money service stamps no batch on it).
  if (
    !settlement ||
    settlement.status === 'REJECTED' ||
    (settlement.status === 'PENDING_VERIFICATION' &&
      settlement.cutoffBatchDate === null)
  ) {
    const deadline = payableUntil(input);
    if (deadline <= now.getTime()) return only('CLOSED');
    const expectedAt = computeIctCutoffBatch(now);
    const lead = (ACTIVATION_HOUR_ICT - CUTOFF_HOUR_ICT) * HOUR_MS;
    return {
      state: 'AWAITING_PAYMENT',
      expectedAt,
      // never a time after the code can no longer be paid for
      payBy: new Date(Math.min(expectedAt.getTime() - lead, deadline)),
    };
  }
  const batch = settlement.cutoffBatchDate;
  if (
    settlement.status === 'PENDING_VERIFICATION' &&
    batch !== null &&
    batch.getTime() > now.getTime()
  ) {
    return { state: 'CHECKING', expectedAt: batch, payBy: null };
  }
  return only('DELAYED');
}

/** The signed-in buyer's waiting claims, and cancelled ones from the last 30 days. */
export async function listClaimsForUser(
  userId: string,
  now: Date = new Date()
): Promise<ClaimStatusDto[]> {
  const since = new Date(now.getTime() - CLOSED_SHOWN_MS);
  const rows = await prisma.resellerCode.findMany({
    where: {
      claimedByUserId: userId,
      OR: [
        { status: { in: ['PENDING_PAYMENT', 'ACTIVE'] } },
        { status: 'REVOKED', revokedAt: { gte: since } },
        { status: 'EXPIRED', expiredAt: { gte: since } },
      ],
    },
    orderBy: { claimedAt: 'desc' },
    take: CLAIM_LIST_LIMIT,
    select: {
      id: true,
      code: true,
      status: true,
      resellerId: true,
      reseller: { select: { status: true } },
      settlement: { select: { status: true, cutoffBatchDate: true } },
      pendingExpiresAt: true,
      contract: { select: { status: true, endDate: true } },
    },
  });

  return Promise.all(
    rows.map(async (row) => {
      const timing = claimStateOf({
        codeStatus: row.status,
        resellerStatus: row.reseller.status,
        settlement: row.settlement,
        pendingExpiresAt: row.pendingExpiresAt,
        contract: row.contract,
        now,
      });
      return {
        codeId: row.id,
        codeLast4: codeLast4(row.code),
        state: timing.state,
        expectedAt: timing.expectedAt?.toISOString() ?? null,
        payBy: timing.payBy?.toISOString() ?? null,
        seller: await sellerCardForCode(row.resellerId, now),
      };
    })
  );
}
