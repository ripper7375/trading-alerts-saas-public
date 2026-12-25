/**
 * Activating claimed codes (claim on redeem, Stage 1). A buyer registered the code before the
 * reseller paid; once the payment is confirmed the code is ACTIVE and this runs the ordinary
 * redemption for the claimant. PRO days count from that moment.
 *
 * Called after an admin confirms a settlement, when the buyer opens a page, and by a daily job.
 * Running it twice is harmless: the redemption claims the code atomically. It follows the program
 * master switch but not `reseller_claim_enabled`: a registered code that was paid for must still
 * activate after claiming is switched off.
 *
 * @module lib/reseller/activation
 */

import 'server-only';

import type { Prisma } from '.prisma/non-market-client';

import { prisma } from '@/lib/db/prisma';

import { getResellerSettings } from './config';
import {
  REDEEM_TRANSACTION_TIMEOUT_MS,
  type RedeemErrorCode,
  redeemInTransaction,
} from './redeem';

export type ActivationResult =
  | { outcome: 'ACTIVATED' }
  /** Not paid yet, not claimed, or already redeemed. */
  | { outcome: 'NOT_READY' }
  /** Paid, but the buyer's account cannot take it now. The claim stays. */
  | { outcome: 'BLOCKED'; reason: RedeemErrorCode };

export interface ActivationTally {
  activated: number;
  blocked: number;
}

export async function activateClaimedCode(
  codeId: string,
  now: Date = new Date()
): Promise<ActivationResult> {
  const settings = await getResellerSettings();
  if (!settings.effectiveEnabled) return { outcome: 'NOT_READY' };

  const code = await prisma.resellerCode.findUnique({
    where: { id: codeId },
    select: {
      id: true,
      status: true,
      claimedByUserId: true,
      claimedCountry: true,
    },
  });
  if (!code || code.status !== 'ACTIVE' || !code.claimedByUserId) {
    return { outcome: 'NOT_READY' };
  }
  const userId = code.claimedByUserId;

  const result = await prisma.$transaction(
    (tx) =>
      redeemInTransaction(tx, {
        userId,
        rawCode: undefined,
        ip: null,
        country: code.claimedCountry,
        now,
        codeId,
        claimantOnly: true,
      }),
    { timeout: REDEEM_TRANSACTION_TIMEOUT_MS }
  );
  if (result.ok) return { outcome: 'ACTIVATED' };
  if (result.code === 'CODE_ALREADY_REDEEMED') return { outcome: 'NOT_READY' };

  await announceBlocked(codeId, userId, now);
  return { outcome: 'BLOCKED', reason: result.code };
}

/** One in-app notice per claim, however often the activation is tried. */
async function announceBlocked(
  codeId: string,
  userId: string,
  now: Date
): Promise<void> {
  const first = await prisma.resellerCode.updateMany({
    where: { id: codeId, status: 'ACTIVE', claimBlockedNotifiedAt: null },
    data: { claimBlockedNotifiedAt: now },
  });
  if (first.count !== 1) return;
  // English in-app notice only, like the "pass activated" one: no price, no code.
  await prisma.notification.create({
    data: {
      userId,
      type: 'SUBSCRIPTION',
      title: 'PRO pass not yet activated',
      body: 'Your code is paid but could not be activated. Enter it again when your current plan has ended.',
      priority: 'HIGH',
      link: '/redeem',
    },
  });
}

async function activateWhere(
  where: Prisma.ResellerCodeWhereInput,
  take?: number
): Promise<ActivationTally> {
  const codes = await prisma.resellerCode.findMany({
    where,
    select: { id: true },
    // Claims never found blocked go first, so blocked ones cannot starve a limited run.
    orderBy: [
      { claimBlockedNotifiedAt: { sort: 'asc', nulls: 'first' } },
      { claimedAt: 'asc' },
    ],
    ...(take === undefined ? {} : { take }),
  });
  const tally: ActivationTally = { activated: 0, blocked: 0 };
  for (const { id } of codes) {
    try {
      const { outcome } = await activateClaimedCode(id);
      if (outcome === 'ACTIVATED') tally.activated += 1;
      if (outcome === 'BLOCKED') tally.blocked += 1;
    } catch (error) {
      console.error('[reseller-claim] activation failed', {
        codeId: id,
        error: error instanceof Error ? error.name : 'unknown error',
      });
    }
  }
  return tally;
}

const DUE: Prisma.ResellerCodeWhereInput = {
  status: 'ACTIVE',
  claimedByUserId: { not: null },
};

export function activateClaimsForSettlement(
  settlementId: string
): Promise<ActivationTally> {
  return activateWhere({ ...DUE, settlementId });
}

export function activateClaimsForUser(
  userId: string
): Promise<ActivationTally> {
  return activateWhere({ status: 'ACTIVE', claimedByUserId: userId });
}

export function activateDueClaims(limit = 200): Promise<ActivationTally> {
  return activateWhere(DUE, limit);
}
